import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import {
  MainRenderer,
  TimingTimeline,
  parseSimaiChart,
  type Chart,
  type ChartDifficulty,
} from "../vendor/maimai-chart-engine/src/index";
import { fetchCoverBuffer, fetchMusicAudio, fetchSimaiChart } from "./assets";
import { CHANNELS, SAMPLE_RATE, renderMixedClipAudio } from "./audio";
import { buildVideoEncoderArgs, type ResolvedVideoEncoder, type VideoEncoderId } from "./ffmpeg-encoder";
import { ensureFontsLoaded } from "./fonts";
import { selectHighlightWindow, type ClipWindow } from "./highlight";
import { buildClipStaticBackdrop, drawClipForeground } from "./layout";
import { installCanvasShims } from "./shim";
import { loadSkinPack } from "./skin-loader";
import { computeActiveButtonLeds, renderCabinetButtonLeds } from "./skin-renderer";
import type { LoadedSkin, SkinCanvasContext, SkinSource } from "./skin-types";
import {
  DEFAULT_THEME,
  type B50Entry,
  type B50RenderSettings,
  type B50ThemeConfig,
  type B50User,
} from "./types";

export interface RenderClipResult {
  outputPath: string;
  usedChart: boolean;
  usedMusic: boolean;
  clipDurationSec: number;
  frames: number;
  elapsedMs: number;
  fpsAchieved: number;
  musicStartSec: number;
  encoder: ResolvedVideoEncoder;
  skinId: string;
}

export async function renderSingleClip(opts: {
  assetRoot: string;
  entry: B50Entry;
  user: B50User;
  settings: B50RenderSettings;
  theme?: B50ThemeConfig;
  skin?: SkinSource;
  loadedSkin?: LoadedSkin;
  orderIndex: number;
  totalCount: number;
  outputPath: string;
  preset?: string;
  encoder?: VideoEncoderId | string;
  hwaccel?: string;
  ffmpegThreads?: number;
}): Promise<RenderClipResult> {
  const t0 = Date.now();
  installCanvasShims(opts.assetRoot);
  ensureFontsLoaded();

  const { width, height, fps } = opts.settings;
  const clipDurationSec =
    typeof opts.entry.clipDurationSec === "number" && opts.entry.clipDurationSec > 1
      ? opts.entry.clipDurationSec
      : opts.settings.clipDurationSec;
  const hiSpeed =
    typeof opts.entry.hiSpeed === "number" && opts.entry.hiSpeed > 0
      ? opts.entry.hiSpeed
      : opts.settings.hiSpeed;
  const theme = { ...DEFAULT_THEME, ...(opts.theme ?? {}) };

  await mkdir(dirname(opts.outputPath), { recursive: true });

  // 1. Fetch chart, music, cover, and skin pack concurrently
  const [simaiText, musicPath, coverBuf, loadedSkin] = await Promise.all([
    fetchSimaiChart(opts.entry.lxnsChartId),
    fetchMusicAudio(opts.entry.lxnsMusicId),
    fetchCoverBuffer(opts.entry),
    opts.loadedSkin
      ? Promise.resolve(opts.loadedSkin)
      : loadSkinPack({ assetRoot: opts.assetRoot, skin: opts.skin, theme }),
  ]);

  // 2. Parse simai chart (chartIndex 0..4 => Simai ChartDifficulty 2..6)
  let chart: Chart | null = null;
  if (simaiText) {
    const simaiDiff = (opts.entry.chartIndex + 2) as ChartDifficulty;
    try {
      chart = parseSimaiChart(simaiText, simaiDiff);
    } catch (err) {
      console.warn(
        `[Chart] Failed to parse simai for ${opts.entry.title} (id=${opts.entry.lxnsChartId}, diff=${simaiDiff}): ${(err as Error).message}`,
      );
    }
  }

  // 3. Pick highlight climax window (using exact Lxns leadInMs / firstMs / musicOffsetMs math)
  const musicOffsetMs = opts.settings.musicOffsetMs ?? 0;
  const clipWindow: ClipWindow = chart
    ? selectHighlightWindow(chart, clipDurationSec, opts.entry.clipStartSec, musicOffsetMs)
    : {
        startChartMs: 0,
        endChartMs: clipDurationSec * 1000,
        musicStartSec: opts.entry.clipStartSec ?? 30,
        leadInMs: 0,
        firstMs: 0,
        musicOffsetMs,
      };

  // 4. Mix audio (original music + hit sounds) to temp PCM file
  const tempPcmPath = join(dirname(opts.outputPath), `.tmp_${opts.orderIndex}_${process.pid}_${Date.now()}.pcm`);
  await renderMixedClipAudio({
    assetRoot: opts.assetRoot,
    musicPath,
    chart,
    window: clipWindow,
    durationSec: clipDurationSec,
    musicVolume: opts.settings.musicVolume,
    sfxVolume: opts.settings.sfxVolume,
    fadeSec: opts.settings.audioFadeSec,
    soundOffsetMs: opts.settings.soundOffsetMs ?? 0,
    outputPcmPath: tempPcmPath,
  });

  // 5. Render static backdrop + left score card + comment box once via Skin Pack v1
  const { canvas: bgCanvas, metrics } = await buildClipStaticBackdrop(
    opts.entry,
    opts.user,
    opts.orderIndex,
    opts.totalCount,
    coverBuf,
    width,
    height,
    theme,
    loadedSkin,
  );

  // 6. Setup offscreen MainRenderer on its own square canvas
  const chartCanvas = createCanvas(metrics.chartSize, metrics.chartSize);
  let renderer: MainRenderer | null = null;
  let timeline: TimingTimeline | null = null;

  if (chart) {
    renderer = new MainRenderer(chartCanvas as unknown as HTMLCanvasElement, {
      sensorImagePath: join(opts.assetRoot, "assets", "chart", "sensor.webp"),
      showStatistics: false,
    });
    renderer.resizeToSize(metrics.chartSize, 1);
    renderer.setHiSpeed(hiSpeed);
    renderer.setAlwaysKeepHiSpeed(false);
    renderer.setSlideDelay(0);
    renderer.setPlaybackSpeed(1);
    renderer.setSlideRotation(true);
    renderer.setMirrorMode(opts.settings.mirrorMode ?? "none");
    renderer.setJudgmentLineDesign("sensor");
    renderer.setPinkSlideStart(opts.settings.pinkSlideStart ?? false);
    renderer.setHighlightExNotes(opts.settings.highlightExNotes ?? true);
    renderer.setNormalColorBreakSlide(false);
    renderer.setShowFireworks(opts.settings.showFireworks ?? true);
    renderer.setShowHitEffect(opts.settings.showHitEffect ?? true);
    timeline = new TimingTimeline(chart.bpm, chart.bpmEvents);
  }

  // 7. Spawn FFmpeg receiving raw RGBA frames on stdin + mixed stereo f32le audio
  const { encoder: resolvedEncoder, args: videoEncoderArgs } = buildVideoEncoderArgs({
    encoder: opts.encoder ?? opts.hwaccel,
    preset: opts.preset ?? "veryfast",
    ffmpegThreads: opts.ffmpegThreads,
  });

  const ffmpegArgs = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgba",
    "-s",
    `${width}x${height}`,
    "-r",
    String(fps),
    "-i",
    "pipe:0",
    "-f",
    "f32le",
    "-ar",
    String(SAMPLE_RATE),
    "-ac",
    String(CHANNELS),
    "-i",
    tempPcmPath,
    ...videoEncoderArgs,
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    "-shortest",
    opts.outputPath,
  ];

  const ffmpeg = spawn("ffmpeg", ffmpegArgs, { stdio: ["pipe", "ignore", "pipe"] });
  const stderrChunks: Buffer[] = [];
  ffmpeg.stderr.on("data", (d: Buffer) => stderrChunks.push(d));

  const exitPromise = new Promise<void>((resolve, reject) => {
    ffmpeg.on("error", reject);
    ffmpeg.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}: ${Buffer.concat(stderrChunks).toString("utf8")}`));
    });
  });

  // 8. Frame rendering loop (zero disk intermediate frames)
  const frameCanvas = createCanvas(width, height);
  const frameCtx = frameCanvas.getContext("2d");
  const totalFrames = Math.round(clipDurationSec * fps);
  const stageCx = metrics.chartX + metrics.chartSize / 2;
  const stageCy = metrics.chartY + metrics.chartSize / 2;
  const stageClipR = metrics.chartSize * 0.495;

  try {
    for (let f = 0; f < totalFrames; f++) {
      const progress = f / Math.max(1, totalFrames - 1);
      frameCtx.drawImage(bgCanvas, 0, 0);

      if (chart && renderer && timeline) {
        const currentMs = clipWindow.startChartMs + (f * 1000) / fps;
        const currentBeats = timeline.beatFromMs(currentMs);
        renderer.renderFrame(chart, currentBeats, 4);

        frameCtx.save();
        if (metrics.clipCircle) {
          frameCtx.beginPath();
          frameCtx.arc(stageCx, stageCy, stageClipR, 0, Math.PI * 2);
          frameCtx.clip();
        }
        frameCtx.drawImage(chartCanvas, metrics.chartX, metrics.chartY);
        frameCtx.restore();

        // Synchronized real-time warm yellow 8-button arcade LED hit glow
        const leds = computeActiveButtonLeds(chart, currentMs, opts.settings.mirrorMode ?? "none");
        renderCabinetButtonLeds(frameCtx as unknown as SkinCanvasContext, metrics, loadedSkin, leds);
      }

      // Per-frame foreground overlays: stage ring, stage_bezel.png, frame_overlay.png, progress bar
      drawClipForeground(frameCtx, {
        width,
        height,
        progress,
        section: opts.entry.section,
        theme,
        skin: loadedSkin,
        drawStageRing: Boolean(chart),
      });

      const rawRgba = frameCanvas.data();
      if (!ffmpeg.stdin.write(rawRgba)) {
        await once(ffmpeg.stdin, "drain");
      }
    }
    ffmpeg.stdin.end();
    await exitPromise;
  } finally {
    await unlink(tempPcmPath).catch(() => {});
  }

  const elapsedMs = Date.now() - t0;
  return {
    outputPath: opts.outputPath,
    usedChart: Boolean(chart),
    usedMusic: Boolean(musicPath),
    clipDurationSec,
    frames: totalFrames,
    elapsedMs,
    fpsAchieved: Number(((totalFrames / elapsedMs) * 1000).toFixed(1)),
    musicStartSec: Number(clipWindow.musicStartSec.toFixed(2)),
    encoder: resolvedEncoder,
    skinId: loadedSkin.manifest.id,
  };
}

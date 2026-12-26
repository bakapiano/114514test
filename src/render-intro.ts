import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createCanvas, loadImage, type Image } from "@napi-rs/canvas";
import { fetchCoverBuffer } from "./assets";
import { CHANNELS, renderSlideBgmPcm, SAMPLE_RATE, writeSilentPcm } from "./audio";
import { buildTransitionKeyframeArgs, buildVideoEncoderArgs, type VideoEncoderId } from "./ffmpeg-encoder";
import { ensureFontsLoaded } from "./fonts";
import { buildSlideFrameCanvas } from "./layout";
import { loadSkinPack } from "./skin-loader";
import type { LoadedSkin } from "./skin-types";
import {
  buildUnifiedTimeline,
  resolveSlideBgmKind,
  type B50Data,
  type SlideCardConfig,
} from "./types";

async function renderSingleSlideMp4(opts: {
  data: B50Data;
  covers: Map<number, Image>;
  outputPath: string;
  durationSec: number;
  slide?: SlideCardConfig;
  kind: "op" | "ed";
  preset?: string;
  encoder?: VideoEncoderId | string;
  hwaccel?: string;
  loadedSkin?: LoadedSkin;
  bgmPath?: string | null;
}): Promise<void> {
  const { width, height, fps } = opts.data.settings;
  await mkdir(dirname(opts.outputPath), { recursive: true });

  const staticSlide = await buildSlideFrameCanvas(
    opts.data,
    opts.covers,
    width,
    height,
    opts.slide,
    opts.kind,
    opts.loadedSkin,
  );
  const tempPcmPath = join(dirname(opts.outputPath), `.tmp_slide_${process.pid}_${Date.now()}.pcm`);
  if (opts.bgmPath) {
    await renderSlideBgmPcm({
      bgmPath: opts.bgmPath,
      durationSec: opts.durationSec,
      volume: opts.data.settings.musicVolume ?? 0.78,
      fadeInSec: 0.35,
      fadeOutSec: 0.55,
      outputPcmPath: tempPcmPath,
    });
  } else {
    await writeSilentPcm(tempPcmPath, opts.durationSec);
  }

  const { args: videoEncoderArgs } = buildVideoEncoderArgs({
    encoder: opts.encoder ?? opts.hwaccel,
    preset: opts.preset ?? "veryfast",
  });
  const transitionKeyframeArgs = buildTransitionKeyframeArgs(
    opts.durationSec,
    opts.data.settings.transitionDurationSec,
  );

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
    ...transitionKeyframeArgs,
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
      else reject(new Error(`ffmpeg slide failed (${code}): ${Buffer.concat(stderrChunks).toString("utf8")}`));
    });
  });

  const frameCanvas = createCanvas(width, height);
  const ctx = frameCanvas.getContext("2d");
  const totalFrames = Math.round(opts.durationSec * fps);
  const fadeFrames = Math.min(Math.floor(totalFrames / 3), Math.round(0.6 * fps));

  try {
    for (let f = 0; f < totalFrames; f++) {
      ctx.fillStyle = "#080c17";
      ctx.fillRect(0, 0, width, height);

      let alpha = 1;
      if (f < fadeFrames) alpha = f / Math.max(1, fadeFrames);
      else if (f >= totalFrames - fadeFrames) alpha = (totalFrames - 1 - f) / Math.max(1, fadeFrames);

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.drawImage(staticSlide, 0, 0);
      ctx.restore();

      const raw = frameCanvas.data();
      if (!ffmpeg.stdin.write(raw)) {
        await once(ffmpeg.stdin, "drain");
      }
    }
    ffmpeg.stdin.end();
    await exitPromise;
  } finally {
    await unlink(tempPcmPath).catch(() => {});
  }
}

export async function renderIntroAndOutroClips(opts: {
  data: B50Data;
  outDir: string;
  assetRoot?: string;
  preset?: string;
  encoder?: VideoEncoderId | string;
  hwaccel?: string;
  loadedSkin?: LoadedSkin;
}): Promise<string[]> {
  const timeline = buildUnifiedTimeline(opts.data);
  const slideItems = timeline.filter(
    (item): item is Extract<(typeof timeline)[number], { kind: "slide" }> => item.kind === "slide",
  );

  // Zero slides in timeline -> nothing to render (no automatic hardcoded default OP!)
  if (slideItems.length === 0) {
    return [];
  }

  ensureFontsLoaded();
  const loadedSkin =
    opts.loadedSkin ??
    (await loadSkinPack({
      assetRoot: opts.assetRoot ?? process.cwd(),
      skin: opts.data.skin,
      theme: opts.data.theme,
    }));

  // Only fetch 50-jacket mosaic covers for custom "classic" skins that use them on slides
  const covers = new Map<number, Image>();
  if (loadedSkin.manifest.layoutPreset !== "maigen" && loadedSkin.manifest.layoutPreset !== "scorehub") {
    const entries = [...opts.data.b15, ...opts.data.b35];
    const queue = [...entries];
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        while (queue.length) {
          const entry = queue.shift()!;
          if (covers.has(entry.lxnsMusicId)) continue;
          const buf = await fetchCoverBuffer(entry);
          if (!buf) continue;
          try {
            covers.set(entry.lxnsMusicId, await loadImage(buf));
          } catch {
            // ignore bad cover
          }
        }
      }),
    );
  }

  const outputs: string[] = [];
  const renderedFiles = new Set<string>();
  for (let timelineIndex = 0; timelineIndex < timeline.length; timelineIndex++) {
    const item = timeline[timelineIndex];
    if (item.kind !== "slide") continue;
    if (renderedFiles.has(item.slideFileName)) continue;
    renderedFiles.add(item.slideFileName);
    const out = join(opts.outDir, item.slideFileName);
    const bgmKind = resolveSlideBgmKind(item.slide, timelineIndex, timeline.length);
    const bgmPath = bgmKind === "none" ? null : loadedSkin.assets.slideAudio?.[bgmKind] ?? null;
    await renderSingleSlideMp4({
      data: opts.data,
      covers,
      outputPath: out,
      durationSec: Math.max(1, item.slide.durationSec || 5),
      slide: item.slide,
      kind: bgmKind === "ending" ? "ed" : "op",
      preset: opts.preset,
      encoder: opts.encoder,
      hwaccel: opts.hwaccel,
      loadedSkin,
      bgmPath,
    });
    outputs.push(out);
  }

  return outputs;
}

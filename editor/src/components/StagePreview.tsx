import { useEffect, useMemo, useRef, useState } from "react";
import {
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Video,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  ANSWER_SOUND_BASE_OFFSET_MS,
  AudioManager,
  MainRenderer,
  TimingTimeline,
  parseSimaiChart,
  prepareAudioEvents,
  type Chart,
  type ChartDifficulty,
  type PreparedAudioEvent,
} from "@engine";
import {
  computeDensityProfile,
  getLeadInMs,
  selectHighlightWindow,
  type DensityProfile,
} from "@shared-highlight";
import type { B50Data, B50Entry, SlideCardConfig } from "@shared-types";
import {
  getSkinStageMetrics,
  renderClipBackdrop,
  renderClipForeground,
  renderSlideFrame,
} from "@skin-renderer";
import type { SkinLoadedAssets, SkinManifest } from "@skin-types";
import type { StudioAdapter } from "../adapter";
import {
  getMusicAudioUrl,
  loadCoverImageCached,
  loadSimaiCached,
  pickRecorderMimeType,
} from "../preview-cache";

export interface StagePreviewProps {
  adapter: StudioAdapter;
  data: B50Data;
  activeEntry: B50Entry | null;
  orderIndex: number;
  totalVisible: number;
  previewSlide: { kind: "op" | "ed"; slide: SlideCardConfig | null } | null;
  skinManifest: SkinManifest;
  skinAssets: SkinLoadedAssets;
  skinVersion: number;
  onChangeClipStart: (sec: number | undefined) => void;
}

const CANVAS_W = 1280;
const CANVAS_H = 720;

export function StagePreview({
  adapter,
  data,
  activeEntry,
  orderIndex,
  totalVisible,
  previewSlide,
  skinManifest,
  skinAssets,
  skinVersion,
  onChangeClipStart,
}: StagePreviewProps) {
  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<MainRenderer | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioMgrRef = useRef<AudioManager | null>(null);
  const preparedEventsRef = useRef<PreparedAudioEvent[]>([]);
  const coverImgRef = useRef<HTMLImageElement | null>(null);
  const waveformRef = useRef<HTMLDivElement | null>(null);

  const [chart, setChart] = useState<Chart | null>(null);
  const [density, setDensity] = useState<DensityProfile | null>(null);
  const [statusText, setStatusText] = useState<string>("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [sfxEnabled, setSfxEnabled] = useState(true);
  const [playOffsetSec, setPlayOffsetSec] = useState(0);
  const [coverVersion, setCoverVersion] = useState(0);
  const draggingRef = useRef(false);

  // Pure-frontend single-clip MediaRecorder state
  const [isRecording, setIsRecording] = useState(false);
  const [recordPct, setRecordPct] = useState(0);
  const [recordNotice, setRecordNotice] = useState("");
  const cancelRecordRef = useRef<(() => void) | null>(null);

  const clipDurationSec = useMemo(() => {
    if (activeEntry?.clipDurationSec && activeEntry.clipDurationSec > 1) {
      return activeEntry.clipDurationSec;
    }
    return data.settings.clipDurationSec || 12;
  }, [activeEntry?.clipDurationSec, data.settings.clipDurationSec]);

  const clipWindow = useMemo(() => {
    if (!chart) return null;
    return selectHighlightWindow(chart, clipDurationSec, activeEntry?.clipStartSec);
  }, [chart, clipDurationSec, activeEntry?.clipStartSec]);

  const timeline = useMemo(() => {
    if (!chart) return null;
    return new TimingTimeline(chart.bpm, chart.bpmEvents);
  }, [chart]);

  // Cancel any active browser recording when switching songs or unmounting
  useEffect(() => {
    return () => {
      cancelRecordRef.current?.();
    };
  }, [activeEntry?.lxnsChartId, activeEntry?.chartIndex]);

  // 1. Load simai chart & cover image whenever activeEntry changes
  useEffect(() => {
    setIsPlaying(false);
    setPlayOffsetSec(0);
    if (audioElRef.current) {
      audioElRef.current.pause();
    }
    audioMgrRef.current?.reset(undefined, true);

    if (!activeEntry || previewSlide) {
      setChart(null);
      setDensity(null);
      setStatusText("");
      return;
    }

    let cancelled = false;
    setStatusText("加载谱面与曲绘中...");

    // Load jacket image via shared CORS-safe proxy cache
    loadCoverImageCached(adapter, activeEntry.lxnsMusicId, activeEntry.musicId).then((img) => {
      if (!cancelled) {
        coverImgRef.current = img;
        setCoverVersion((v) => v + 1);
      }
    });

    // Load simai chart
    loadSimaiCached(activeEntry.lxnsChartId).then((simaiText) => {
      if (cancelled) return;
      if (!simaiText) {
        setChart(null);
        setDensity(null);
        setStatusText("暂无在线谱面（将使用曲绘卡片降级渲染）");
        return;
      }
      try {
        const diff = (activeEntry.chartIndex + 2) as ChartDifficulty;
        const parsed = parseSimaiChart(simaiText, diff);
        setChart(parsed);
        setDensity(computeDensityProfile(parsed, 1.0));
        preparedEventsRef.current = prepareAudioEvents(parsed.notes);
        setStatusText(`已加载谱面 · ${parsed.notes.length} notes · BPM ${parsed.bpm}`);
      } catch (err) {
        setChart(null);
        setDensity(null);
        setStatusText(`谱面解析失败: ${(err as Error).message}`);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    adapter,
    activeEntry?.lxnsChartId,
    activeEntry?.chartIndex,
    activeEntry?.lxnsMusicId,
    activeEntry?.musicId,
    previewSlide,
  ]);

  // 2. Rebuild cached static backdrop canvas via isomorphic skin-renderer
  useEffect(() => {
    if (!bgCanvasRef.current) {
      bgCanvasRef.current = document.createElement("canvas");
      bgCanvasRef.current.width = CANVAS_W;
      bgCanvasRef.current.height = CANVAS_H;
    }
    const bgCtx = bgCanvasRef.current.getContext("2d");
    if (!bgCtx) return;

    if (previewSlide) {
      renderSlideFrame(bgCtx, {
        data,
        width: CANVAS_W,
        height: CANVAS_H,
        manifest: skinManifest,
        assets: skinAssets,
        slide: previewSlide.slide,
        kind: previewSlide.kind,
      });
      const mainCtx = mainCanvasRef.current?.getContext("2d");
      if (mainCtx) mainCtx.drawImage(bgCanvasRef.current, 0, 0);
      return;
    }

    if (!activeEntry) return;
    renderClipBackdrop(bgCtx, {
      entry: activeEntry,
      user: data.user,
      orderIndex,
      totalCount: totalVisible,
      coverImg: coverImgRef.current,
      width: CANVAS_W,
      height: CANVAS_H,
      manifest: skinManifest,
      assets: skinAssets,
      theme: data.theme,
    });
  }, [
    data,
    activeEntry,
    orderIndex,
    totalVisible,
    previewSlide,
    coverVersion,
    skinManifest,
    skinAssets,
    skinVersion,
  ]);

  // 3. Configure MainRenderer whenever settings or skin change
  useEffect(() => {
    if (!activeEntry || previewSlide) return;
    const m = getSkinStageMetrics(skinManifest, CANVAS_W, CANVAS_H, activeEntry.section, data.theme);
    if (!chartCanvasRef.current) {
      chartCanvasRef.current = document.createElement("canvas");
    }
    if (!rendererRef.current) {
      const sensorUrl = `${import.meta.env.BASE_URL.replace(/\/+$/, "")}/assets/maimai/chart/sensor.webp`;
      rendererRef.current = new MainRenderer(chartCanvasRef.current, {
        sensorImagePath: sensorUrl,
        showStatistics: false,
      });
    }
    const r = rendererRef.current;
    r.resizeToSize(m.chartSize, 1);
    r.setHiSpeed(activeEntry.hiSpeed ?? data.settings.hiSpeed);
    r.setAlwaysKeepHiSpeed(false);
    r.setSlideDelay(0);
    r.setPlaybackSpeed(1);
    r.setSlideRotation(true);
    r.setMirrorMode(data.settings.mirrorMode ?? "none");
    r.setJudgmentLineDesign("sensor");
    r.setPinkSlideStart(data.settings.pinkSlideStart ?? false);
    r.setHighlightExNotes(data.settings.highlightExNotes ?? true);
    r.setNormalColorBreakSlide(false);
    r.setShowFireworks(data.settings.showFireworks ?? true);
    r.setShowHitEffect(data.settings.showHitEffect ?? true);
  }, [activeEntry, previewSlide, data.settings, data.theme, skinManifest, skinVersion]);

  // Helper: draw one preview frame at `offsetSec` inside clip
  const drawFrameAt = (offsetSec: number) => {
    const mainCtx = mainCanvasRef.current?.getContext("2d");
    const bgCanvas = bgCanvasRef.current;
    if (!mainCtx || !bgCanvas) return;

    mainCtx.drawImage(bgCanvas, 0, 0);
    if (previewSlide || !activeEntry) return;

    const m = getSkinStageMetrics(skinManifest, CANVAS_W, CANVAS_H, activeEntry.section, data.theme);
    if (chart && rendererRef.current && timeline && clipWindow && chartCanvasRef.current) {
      const chartMs = clipWindow.startChartMs + offsetSec * 1000;
      const beats = timeline.beatFromMs(chartMs);
      rendererRef.current.renderFrame(chart, beats, 4);

      const cx = m.chartX + m.chartSize / 2;
      const cy = m.chartY + m.chartSize / 2;
      const clipR = m.chartSize * 0.495;
      mainCtx.save();
      mainCtx.beginPath();
      if (m.clipCircle) {
        mainCtx.arc(cx, cy, clipR, 0, Math.PI * 2);
      } else {
        mainCtx.rect(m.chartX, m.chartY, m.chartSize, m.chartSize);
      }
      mainCtx.clip();
      mainCtx.drawImage(chartCanvasRef.current, m.chartX, m.chartY, m.chartSize, m.chartSize);
      mainCtx.restore();
    }

    const progress = Math.max(0, Math.min(1, offsetSec / Math.max(0.1, clipDurationSec)));
    renderClipForeground(mainCtx, {
      manifest: skinManifest,
      assets: skinAssets,
      width: CANVAS_W,
      height: CANVAS_H,
      progress,
      section: activeEntry.section,
      theme: data.theme,
      drawStageRing: true,
    });
  };

  // Re-draw static preview frame when paused & not recording
  useEffect(() => {
    if (!isPlaying && !isRecording) {
      drawFrameAt(playOffsetSec);
    }
  });

  // 4. Playback loop (synced to <audio> element + optional AudioManager hit sounds)
  useEffect(() => {
    if (!isPlaying || isRecording || !activeEntry || !clipWindow || previewSlide) return;

    const audioEl = audioElRef.current;
    let rafId = 0;
    let startWall = performance.now() - playOffsetSec * 1000;
    let disposed = false;

    const startAudio = async () => {
      if (sfxEnabled) {
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioContext();
        }
        if (audioCtxRef.current.state === "suspended") {
          await audioCtxRef.current.resume().catch(() => {});
        }
        if (!audioMgrRef.current) {
          const mgr = new AudioManager({
            audioContext: audioCtxRef.current,
            outputNode: audioCtxRef.current.destination,
            initialVolume: data.settings.sfxVolume * 0.65,
            initialTimingOffset: ANSWER_SOUND_BASE_OFFSET_MS,
          });
          await mgr.init();
          mgr.setEnabled(true);
          mgr.setJudgeVolume(data.settings.sfxVolume * 0.9);
          audioMgrRef.current = mgr;
        } else {
          audioMgrRef.current.setEnabled(true);
          audioMgrRef.current.setVolume(data.settings.sfxVolume * 0.65);
          audioMgrRef.current.setJudgeVolume(data.settings.sfxVolume * 0.9);
        }
        audioMgrRef.current.reset(clipWindow.startChartMs + playOffsetSec * 1000, true);
      }

      if (audioEl && !disposed) {
        audioEl.volume = Math.max(0, Math.min(1, data.settings.musicVolume));
        const targetAudioSec = Math.max(0, clipWindow.musicStartSec + playOffsetSec);
        try {
          if (Math.abs(audioEl.currentTime - targetAudioSec) > 0.15) {
            audioEl.currentTime = targetAudioSec;
          }
          await audioEl.play();
        } catch {
          // Audio autoplay / network fallback: visual preview continues cleanly
        }
      }
    };

    void startAudio();

    const tick = (now: number) => {
      if (disposed) return;
      let offsetSec: number;
      if (audioEl && !audioEl.paused && Number.isFinite(audioEl.currentTime)) {
        offsetSec = audioEl.currentTime - clipWindow.musicStartSec;
      } else {
        offsetSec = (now - startWall) / 1000;
      }

      if (offsetSec >= clipDurationSec) {
        offsetSec = 0;
        startWall = now;
        if (audioEl) {
          audioEl.currentTime = Math.max(0, clipWindow.musicStartSec);
        }
        audioMgrRef.current?.reset(clipWindow.startChartMs, true);
      }

      const clampedOffset = Math.max(0, offsetSec);
      setPlayOffsetSec(clampedOffset);
      drawFrameAt(clampedOffset);

      if (sfxEnabled && audioMgrRef.current && audioCtxRef.current && preparedEventsRef.current.length > 0) {
        const currentChartMs = clipWindow.startChartMs + clampedOffset * 1000;
        audioMgrRef.current.schedule(preparedEventsRef.current, currentChartMs, 1);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      audioEl?.pause();
      audioMgrRef.current?.reset(undefined, true);
    };
  }, [
    isPlaying,
    isRecording,
    activeEntry?.lxnsChartId,
    clipWindow?.startChartMs,
    clipDurationSec,
    sfxEnabled,
    previewSlide,
    skinManifest,
    skinAssets,
    skinVersion,
  ]);

  // Pure-frontend single-clip MediaRecorder export (zero server, zero FFmpeg)
  const handleBrowserRecordClip = async () => {
    const canvas = mainCanvasRef.current;
    if (!canvas || !activeEntry || isRecording) return;

    let mimeChoice: { mimeType: string; ext: string };
    try {
      mimeChoice = pickRecorderMimeType();
    } catch (err) {
      setRecordNotice((err as Error).message);
      return;
    }

    setIsPlaying(false);
    setIsRecording(true);
    setRecordPct(0);
    setRecordNotice("正在准备浏览器录制...");

    let cancelled = false;
    let rafId = 0;
    let recorder: MediaRecorder | null = null;
    let recAudioCtx: AudioContext | null = null;
    let recAudioEl: HTMLAudioElement | null = null;
    let recAudioMgr: AudioManager | null = null;

    const cleanup = () => {
      cancelAnimationFrame(rafId);
      if (recAudioEl) {
        recAudioEl.pause();
        recAudioEl.src = "";
      }
      recAudioMgr?.reset(undefined, true);
      if (recAudioCtx) {
        void recAudioCtx.close().catch(() => {});
      }
      cancelRecordRef.current = null;
      setIsRecording(false);
    };

    cancelRecordRef.current = () => {
      cancelled = true;
      if (recorder && recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
      cleanup();
      setRecordNotice("已取消浏览器试看录制");
    };

    try {
      const videoStream = canvas.captureStream(30);
      const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

      const musicStartSec = clipWindow?.musicStartSec ?? activeEntry.clipStartSec ?? 0;
      const startChartMs = clipWindow?.startChartMs ?? 0;

      // Setup isolated AudioContext + MediaStreamAudioDestinationNode to capture music + hit SFX
      try {
        recAudioCtx = new AudioContext();
        if (recAudioCtx.state === "suspended") {
          await recAudioCtx.resume().catch(() => {});
        }
        const dest = recAudioCtx.createMediaStreamDestination();

        // Mix MP3 into recorded stream
        recAudioEl = new Audio();
        recAudioEl.crossOrigin = "anonymous";
        recAudioEl.preload = "auto";
        recAudioEl.src = getMusicAudioUrl(activeEntry.lxnsMusicId);
        const musicGain = recAudioCtx.createGain();
        musicGain.gain.value = Math.max(0, Math.min(1, data.settings.musicVolume ?? 0.78));
        const srcNode = recAudioCtx.createMediaElementSource(recAudioEl);
        srcNode.connect(musicGain);
        musicGain.connect(dest);
        musicGain.connect(recAudioCtx.destination);

        // Mix 11-sound hit SFX into recorded stream if enabled
        if (sfxEnabled) {
          recAudioMgr = new AudioManager({
            audioContext: recAudioCtx,
            outputNode: dest,
            initialVolume: (data.settings.sfxVolume ?? 0.42) * 0.65,
            initialTimingOffset: ANSWER_SOUND_BASE_OFFSET_MS,
          });
          await recAudioMgr.init();
          recAudioMgr.setEnabled(true);
          recAudioMgr.setJudgeVolume((data.settings.sfxVolume ?? 0.42) * 0.9);
          recAudioMgr.reset(startChartMs, true);
        }

        const audioTracks = dest.stream.getAudioTracks();
        if (audioTracks.length > 0) {
          tracks.push(audioTracks[0]);
        }
      } catch {
        // Fallback cleanly to video-only recording if AudioContext/CORS fails
      }

      if (cancelled) return;

      const combinedStream = new MediaStream(tracks);
      const chunks: BlobPart[] = [];
      recorder = new MediaRecorder(
        combinedStream,
        mimeChoice.mimeType
          ? { mimeType: mimeChoice.mimeType, videoBitsPerSecond: 4_500_000 }
          : { videoBitsPerSecond: 4_500_000 },
      );

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder!.onstop = () => {
          resolve(new Blob(chunks, { type: mimeChoice.mimeType || "video/webm" }));
        };
      });

      drawFrameAt(0);
      recorder.start(250);
      setRecordNotice(`正在实时录制 ${clipDurationSec}s 试看片段...`);

      if (recAudioEl) {
        try {
          recAudioEl.currentTime = Math.max(0, musicStartSec);
          await recAudioEl.play();
        } catch {
          // continue visual recording even if MP3 fails
        }
      }

      const startWall = performance.now();

      const tickRec = (now: number) => {
        if (cancelled) return;
        let offsetSec: number;
        if (
          recAudioEl &&
          !recAudioEl.paused &&
          Number.isFinite(recAudioEl.currentTime) &&
          recAudioEl.currentTime >= musicStartSec - 0.1
        ) {
          offsetSec = recAudioEl.currentTime - musicStartSec;
        } else {
          offsetSec = (now - startWall) / 1000;
        }

        const clamped = Math.max(0, Math.min(clipDurationSec, offsetSec));
        setPlayOffsetSec(clamped);
        setRecordPct(Math.round((clamped / Math.max(0.1, clipDurationSec)) * 100));
        drawFrameAt(clamped);

        if (sfxEnabled && recAudioMgr && preparedEventsRef.current.length > 0) {
          recAudioMgr.schedule(preparedEventsRef.current, startChartMs + clamped * 1000, 1);
        }

        if (offsetSec >= clipDurationSec) {
          if (recorder && recorder.state !== "inactive") {
            recorder.stop();
          }
          return;
        }
        rafId = requestAnimationFrame(tickRec);
      };

      rafId = requestAnimationFrame(tickRec);
      const outBlob = await donePromise;
      if (cancelled) return;

      const url = URL.createObjectURL(outBlob);
      const a = document.createElement("a");
      const safeTitle = activeEntry.title.replace(/[\\/:*?"<>|]/g, "_").slice(0, 32);
      a.href = url;
      a.download = `preview_${activeEntry.section}_${activeEntry.rank}_${safeTitle}.${mimeChoice.ext}`;
      a.click();
      URL.revokeObjectURL(url);

      cleanup();
      setRecordPct(100);
      setRecordNotice(
        `✅ 试看片段已导出 (${(outBlob.size / 1048576).toFixed(1)} MB · .${mimeChoice.ext})`,
      );
      window.setTimeout(() => setRecordNotice(""), 5000);
    } catch (err) {
      cleanup();
      setRecordNotice(`浏览器录制失败: ${(err as Error).message}`);
    }
  };

  // Waveform click/drag to scrub clipStartSec
  const applyWaveformPointer = (clientX: number) => {
    if (!waveformRef.current || !density) return;
    const rect = waveformRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const maxStart = Math.max(0, density.totalDurationSec - clipDurationSec);
    const nextSec = Number(Math.min(maxStart, ratio * density.totalDurationSec).toFixed(1));
    onChangeClipStart(nextSec);
    setPlayOffsetSec(0);
  };

  const leadInInfo = chart ? `Lead-in ${(getLeadInMs(chart.bpm) / 1000).toFixed(2)}s` : "";
  const clipStartAudioSec = clipWindow?.musicStartSec ?? activeEntry?.clipStartSec ?? 0;
  const totalSec = density?.totalDurationSec ?? 120;
  const winLeftPct = Math.min(100, (clipStartAudioSec / Math.max(1, totalSec)) * 100);
  const winWidthPct = Math.min(100 - winLeftPct, (clipDurationSec / Math.max(1, totalSec)) * 100);
  const playheadPct = Math.min(100, ((clipStartAudioSec + playOffsetSec) / Math.max(1, totalSec)) * 100);

  return (
    <div className="stage-column">
      <div className="canvas-wrapper">
        <canvas ref={mainCanvasRef} width={CANVAS_W} height={CANVAS_H} className="stage-canvas" />
        {statusText && !previewSlide && <div className="stage-overlay-status">{statusText}</div>}
      </div>

      {activeEntry && !previewSlide && (
        <>
          <audio
            ref={audioElRef}
            preload="metadata"
            crossOrigin="anonymous"
            src={getMusicAudioUrl(activeEntry.lxnsMusicId)}
          />

          <div className="timeline-panel">
            <div className="transport-row">
              <div className="transport-left">
                <button
                  className="btn btn-primary"
                  disabled={isRecording}
                  onClick={() => setIsPlaying((p) => !p)}
                  title="播放 / 暂停当前片段预览"
                >
                  {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                  {isPlaying ? "暂停预览" : "播放片段"}
                </button>
                <button
                  className="btn"
                  disabled={isRecording}
                  onClick={() => {
                    setPlayOffsetSec(0);
                    if (audioElRef.current && clipWindow) {
                      audioElRef.current.currentTime = Math.max(0, clipWindow.musicStartSec);
                    }
                  }}
                  title="回到片段开头"
                >
                  <RotateCcw size={13} />
                  重播
                </button>
                <button
                  className={`btn ${sfxEnabled ? "" : "btn-ghost"}`}
                  disabled={isRecording}
                  onClick={() => setSfxEnabled((v) => !v)}
                  title="开关打击音预览"
                >
                  {sfxEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                  打击音 {sfxEnabled ? "开" : "关"}
                </button>
                {!isRecording ? (
                  <button
                    className="btn btn-sm"
                    onClick={() => void handleBrowserRecordClip()}
                    title="纯浏览器实时录制当前单曲试看视频（无需服务器或 FFmpeg）"
                  >
                    <Video size={13} />
                    浏览器导出试看片段
                  </button>
                ) : (
                  <button
                    className="btn btn-sm btn-accent"
                    onClick={() => cancelRecordRef.current?.()}
                    title="停止并取消当前录制"
                  >
                    <Square size={12} />
                    录制中 {recordPct}% (取消)
                  </button>
                )}
              </div>

              <div className="transport-right">
                <span className="time-readout">
                  {clipStartAudioSec.toFixed(1)}s → {(clipStartAudioSec + clipDurationSec).toFixed(1)}s (
                  {playOffsetSec.toFixed(1)}s / {clipDurationSec}s)
                </span>
                <button
                  className="btn btn-sm"
                  disabled={isRecording || activeEntry.clipStartSec === undefined}
                  onClick={() => {
                    onChangeClipStart(undefined);
                    setPlayOffsetSec(0);
                  }}
                  title="恢复按 Note 密度自动选择的高潮起点"
                >
                  <Sparkles size={12} />
                  自动高潮
                </button>
              </div>
            </div>

            {recordNotice && (
              <div style={{ fontSize: 11, color: "var(--accent)", padding: "0 2px" }}>
                {recordNotice}
              </div>
            )}

            <div
              ref={waveformRef}
              className="waveform-box"
              onMouseDown={(e) => {
                if (isRecording) return;
                draggingRef.current = true;
                applyWaveformPointer(e.clientX);
              }}
              onMouseMove={(e) => {
                if (draggingRef.current && !isRecording) applyWaveformPointer(e.clientX);
              }}
              onMouseUp={() => {
                draggingRef.current = false;
              }}
              onMouseLeave={() => {
                draggingRef.current = false;
              }}
            >
              <div className="waveform-bars">
                {(density?.buckets ?? new Array(80).fill(1)).map((val, idx) => {
                  const sec = idx * (density?.bucketSec ?? 1);
                  const inClip = sec >= clipStartAudioSec && sec <= clipStartAudioSec + clipDurationSec;
                  const hPct = density ? Math.max(6, Math.round((val / density.maxDensity) * 100)) : 20;
                  return (
                    <div
                      key={idx}
                      className={`waveform-bar ${inClip ? "in-clip" : ""}`}
                      style={{ height: `${hPct}%` }}
                    />
                  );
                })}
              </div>
              <div
                className="waveform-window"
                style={{ left: `${winLeftPct}%`, width: `${winWidthPct}%` }}
              />
              <div className="waveform-playhead" style={{ left: `${playheadPct}%` }} />
            </div>

            <div className="waveform-hint">
              <span>点击或拖动 Note 密度波形条即可修改本曲截取起点（蓝色框为当前 {clipDurationSec}s 片段）</span>
              <span>
                {activeEntry.clipStartSec !== undefined ? "手动选段" : "自动高潮推荐"}
                {leadInInfo ? ` · ${leadInInfo}` : ""}
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

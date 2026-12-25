import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Loader2,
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
  chartMsToMusicSec,
  computeDensityProfile,
  getLeadInMs,
  musicSecToChartMs,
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
  WebAudioMusicPlayer,
  acquireSharedAudioManager,
  getActiveWebAudioMusicSourceCount,
  getAudioContextOutputTime,
  getCachedMusicAudioBuffer,
  getSharedAudioContext,
  loadCoverImageCached,
  loadMusicAudioBuffer,
  loadSimaiCached,
  pickRecorderMimeType,
  resetSharedAudioManager,
  updateSharedAudioManagerVolume,
  warmHitSoundHttpCache,
} from "../preview-cache";
import { Button } from "./ui/button";

declare global {
  interface Window {
    __B50_STAGE_DEBUG__?: {
      clipStartSec: number;
      dragStartSec: number | null;
      isDragging: boolean;
      isPlaying: boolean;
      isBuffering: boolean;
      playOffsetSec: number;
      audioCurrentTime: number;
      audioPlaying: boolean;
      audioVolume: number;
      audioContextState: string;
      activeMusicSources: number;
      playSessionId: number;
      commitCount: number;
      clockSource: "webaudio" | "raf";
    };
  }
}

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
  compact?: boolean;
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
  compact = false,
  onChangeClipStart,
}: StagePreviewProps) {
  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<MainRenderer | null>(null);
  const musicPlayerRef = useRef<WebAudioMusicPlayer | null>(null);
  const preparedEventsRef = useRef<PreparedAudioEvent[]>([]);
  const coverImgRef = useRef<HTMLImageElement | null>(null);
  const waveformRef = useRef<HTMLDivElement | null>(null);

  if (!musicPlayerRef.current) {
    musicPlayerRef.current = new WebAudioMusicPlayer();
  }

  const [chart, setChart] = useState<Chart | null>(null);
  const [density, setDensity] = useState<DensityProfile | null>(null);
  const [statusText, setStatusText] = useState<string>("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [sfxEnabled, setSfxEnabled] = useState(true);
  const [playOffsetSec, setPlayOffsetSec] = useState(0);
  const [coverVersion, setCoverVersion] = useState(0);

  // Local drag state + monotonic playSessionId + live clock telemetry
  const [dragStartSec, setDragStartSec] = useState<number | null>(null);
  const isDraggingRef = useRef(false);
  const dragStartSecRef = useRef<number | null>(null);
  const wasPlayingBeforeDragRef = useRef(false);
  const dragPreviewRafRef = useRef<number>(0);
  const playSessionIdRef = useRef(0);
  const playAbortRef = useRef<AbortController | null>(null);
  const commitCountRef = useRef(0);
  const liveChartMsRef = useRef(0);
  const liveMusicTimeRef = useRef(0);
  const clockSourceRef = useRef<"webaudio" | "raf">("raf");

  // Pure-frontend single-clip MediaRecorder state
  const [isRecording, setIsRecording] = useState(false);
  const [recordPct, setRecordPct] = useState(0);
  const [recordNotice, setRecordNotice] = useState("");
  const cancelRecordRef = useRef<(() => void) | null>(null);

  const musicOffsetMs = data.settings.musicOffsetMs ?? 0;
  const musicOffsetMsRef = useRef(musicOffsetMs);
  musicOffsetMsRef.current = musicOffsetMs;

  const musicVolRef = useRef(data.settings.musicVolume);
  musicVolRef.current = data.settings.musicVolume;
  const sfxVolRef = useRef(data.settings.sfxVolume);
  sfxVolRef.current = data.settings.sfxVolume;

  // Warm HTTP cache for all 11 hit-sound .wav files + sensor.webp in background on mount
  useEffect(() => {
    warmHitSoundHttpCache();
    return () => {
      musicPlayerRef.current?.dispose();
    };
  }, []);

  // Live volume updates NEVER restart or interrupt playback
  useEffect(() => {
    musicPlayerRef.current?.setVolume(data.settings.musicVolume);
  }, [data.settings.musicVolume]);

  useEffect(() => {
    updateSharedAudioManagerVolume(data.settings.sfxVolume);
  }, [data.settings.sfxVolume]);

  const clipDurationSec = useMemo(() => {
    if (activeEntry?.clipDurationSec && activeEntry.clipDurationSec > 1) {
      return activeEntry.clipDurationSec;
    }
    return data.settings.clipDurationSec || 12;
  }, [activeEntry?.clipDurationSec, data.settings.clipDurationSec]);

  const effectiveStartOverride = dragStartSec !== null ? dragStartSec : activeEntry?.clipStartSec;

  const clipWindow = useMemo(() => {
    if (!chart) return null;
    return selectHighlightWindow(chart, clipDurationSec, effectiveStartOverride, musicOffsetMs);
  }, [chart, clipDurationSec, effectiveStartOverride, musicOffsetMs]);

  const timeline = useMemo(() => {
    if (!chart) return null;
    return new TimingTimeline(chart.bpm, chart.bpmEvents);
  }, [chart]);

  const stopPlaybackSync = useCallback(() => {
    playSessionIdRef.current += 1;
    playAbortRef.current?.abort();
    playAbortRef.current = null;
    setIsBuffering(false);
    musicPlayerRef.current?.stop(true);
    resetSharedAudioManager(undefined);
  }, []);

  useEffect(() => {
    return () => {
      cancelRecordRef.current?.();
      cancelAnimationFrame(dragPreviewRafRef.current);
      stopPlaybackSync();
    };
  }, [activeEntry?.lxnsChartId, activeEntry?.chartIndex, stopPlaybackSync]);

  // 1. Load simai chart, cover image, AND eagerly prefetch+decode MP3 AudioBuffer in background!
  useEffect(() => {
    stopPlaybackSync();
    setIsPlaying(false);
    setPlayOffsetSec(0);
    setDragStartSec(null);
    dragStartSecRef.current = null;
    isDraggingRef.current = false;

    if (!activeEntry || previewSlide) {
      setChart(null);
      setDensity(null);
      setStatusText("");
      return;
    }

    let cancelled = false;
    setStatusText("加载谱面与音频中...");

    // Background fetch & decode AudioBuffer immediately so first Play click starts in <5ms!
    void loadMusicAudioBuffer(activeEntry.lxnsMusicId);

    loadCoverImageCached(adapter, activeEntry.lxnsMusicId, activeEntry.musicId).then((img) => {
      if (!cancelled) {
        coverImgRef.current = img;
        setCoverVersion((v) => v + 1);
      }
    });

    loadSimaiCached(activeEntry.lxnsChartId).then((simaiText) => {
      if (cancelled) return;
      if (!simaiText) {
        setChart(null);
        setDensity(null);
        setStatusText("暂无在线谱面（曲绘降级渲染）");
        return;
      }
      try {
        const diff = (activeEntry.chartIndex + 2) as ChartDifficulty;
        const parsed = parseSimaiChart(simaiText, diff);
        setChart(parsed);
        setDensity(computeDensityProfile(parsed, 1.0, musicOffsetMsRef.current));
        preparedEventsRef.current = prepareAudioEvents(parsed.notes);
        setStatusText(`${parsed.notes.length} notes · BPM ${parsed.bpm}`);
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
    stopPlaybackSync,
  ]);

  // 2. Rebuild cached static backdrop canvas (visual-only — NEVER touches audio!)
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

  // 3. Configure MainRenderer & warm sprite caches (visual-only — NEVER touches audio!)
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
  const drawFrameAt = useCallback(
    (offsetSec: number, overrideStartChartMs?: number) => {
      const mainCtx = mainCanvasRef.current?.getContext("2d");
      const bgCanvas = bgCanvasRef.current;
      if (!mainCtx || !bgCanvas) return;

      mainCtx.drawImage(bgCanvas, 0, 0);
      if (previewSlide || !activeEntry) return;

      const m = getSkinStageMetrics(
        skinManifest,
        CANVAS_W,
        CANVAS_H,
        activeEntry.section,
        data.theme,
      );
      const baseChartMs = overrideStartChartMs ?? clipWindow?.startChartMs;
      if (
        chart &&
        rendererRef.current &&
        timeline &&
        baseChartMs !== undefined &&
        chartCanvasRef.current
      ) {
        const chartMs = baseChartMs + offsetSec * 1000;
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
    },
    [
      previewSlide,
      activeEntry,
      skinManifest,
      skinAssets,
      data.theme,
      chart,
      timeline,
      clipWindow?.startChartMs,
      clipDurationSec,
    ],
  );

  // Ref decouples visual/skin redraws from playback useEffect lifecycle (Fixes #86 completely!)
  const drawFrameAtRef = useRef(drawFrameAt);
  drawFrameAtRef.current = drawFrameAt;

  // Re-draw static preview frame when paused / dragging & not recording (also warms MainRenderer on chart load)
  useEffect(() => {
    if (!isPlaying && !isRecording) {
      drawFrameAtRef.current(dragStartSec !== null ? 0 : playOffsetSec);
    }
  });

  // Expose debug telemetry for Playwright E2E verification
  useEffect(() => {
    const player = musicPlayerRef.current;
    const ctx = getSharedAudioContext();
    window.__B50_STAGE_DEBUG__ = {
      clipStartSec: clipWindow?.musicStartSec ?? activeEntry?.clipStartSec ?? 0,
      dragStartSec,
      isDragging: isDraggingRef.current,
      isPlaying,
      isBuffering,
      playOffsetSec,
      audioCurrentTime: liveMusicTimeRef.current,
      audioPlaying: Boolean(player?.isPlaying),
      audioVolume: player?.volume ?? 0,
      audioContextState: ctx.state,
      activeMusicSources: getActiveWebAudioMusicSourceCount(),
      playSessionId: playSessionIdRef.current,
      commitCount: commitCountRef.current,
      clockSource: clockSourceRef.current,
    };
  });

  // 4. Sample-accurate Web Audio Playback Loop (exact Lxns clock math, 100% decoupled from skin state!)
  useEffect(() => {
    if (
      !isPlaying ||
      isRecording ||
      dragStartSec !== null ||
      !activeEntry ||
      !clipWindow ||
      previewSlide
    ) {
      setIsBuffering(false);
      return;
    }

    const sessionId = ++playSessionIdRef.current;
    playAbortRef.current?.abort();
    const ac = new AbortController();
    playAbortRef.current = ac;

    const player = musicPlayerRef.current!;
    let rafId = 0;
    let disposed = false;
    const isCurrent = () => !disposed && !ac.signal.aborted && playSessionIdRef.current === sessionId;

    const startPlayback = async () => {
      const startOffset = Math.max(0, Math.min(clipDurationSec - 0.05, playOffsetSec));
      const initialChartMs = clipWindow.startChartMs + startOffset * 1000;
      liveChartMsRef.current = initialChartMs;

      // Canonical Lxns conversion (shared verbatim with offline renderer in src/highlight.ts)
      const calcMusicSec = (chartMs: number) =>
        chartMsToMusicSec(chartMs, clipWindow.leadInMs, clipWindow.firstMs, clipWindow.musicOffsetMs);
      const calcChartMs = (musicSec: number) =>
        musicSecToChartMs(musicSec, clipWindow.leadInMs, clipWindow.firstMs, clipWindow.musicOffsetMs);

      // Non-blocking hit-sound AudioManager init in parallel — NEVER blocks music start!
      let activeAudioMgr: AudioManager | null = null;
      let hitSoundsReady = false;
      if (sfxEnabled) {
        const acquired = acquireSharedAudioManager(sfxVolRef.current, (mgr) => {
          if (!isCurrent()) return;
          activeAudioMgr = mgr;
          hitSoundsReady = true;
          mgr.reset(liveChartMsRef.current, true);
        });
        activeAudioMgr = acquired.mgr;
        hitSoundsReady = acquired.ready;
      }

      // Use already-decoded AudioBuffer from RAM if ready (instant <5ms!), else fetch & decode
      let audioBuffer = getCachedMusicAudioBuffer(activeEntry.lxnsMusicId);
      if (!audioBuffer) {
        setIsBuffering(true);
        audioBuffer = await loadMusicAudioBuffer(activeEntry.lxnsMusicId);
        if (!isCurrent()) return;
      }

      let audioStarted = false;
      const targetMusicSec = calcMusicSec(initialChartMs);
      liveMusicTimeRef.current = targetMusicSec;

      if (audioBuffer && isCurrent()) {
        audioStarted = await player.startAt(audioBuffer, targetMusicSec, {
          volume: musicVolRef.current,
          fadeInSec: 0.015,
        });
        if (!isCurrent()) {
          player.stop(true);
          return;
        }
      }

      setIsBuffering(false);
      clockSourceRef.current = audioStarted ? "webaudio" : "raf";

      if (sfxEnabled && activeAudioMgr && hitSoundsReady) {
        activeAudioMgr.reset(initialChartMs, true);
      }

      const audioCtx = getSharedAudioContext();
      let lastOffset = startOffset;
      let fallbackWallStart = performance.now() - startOffset * 1000;

      const tick = (now: number) => {
        if (!isCurrent()) return;

        const outputTime = getAudioContextOutputTime(audioCtx);
        let offsetSec: number;

        if (audioStarted && player.isPlaying) {
          if (player.isAudibleAt(outputTime)) {
            const musicSec = player.getMusicTimeSec(outputTime);
            liveMusicTimeRef.current = musicSec;
            const currentChartMs = calcChartMs(musicSec);
            const rawOffset = (currentChartMs - clipWindow.startChartMs) / 1000;
            // Strictly monotonic within clip (prevents micro-jitter snapbacks)
            offsetSec = Math.max(lastOffset, rawOffset);
          } else {
            // Exact Lxns three-state handoff: hold playhead cleanly during 25ms hardware lead-in!
            offsetSec = lastOffset;
          }
        } else {
          offsetSec = Math.max(lastOffset, (now - fallbackWallStart) / 1000);
          liveMusicTimeRef.current = calcMusicSec(clipWindow.startChartMs + offsetSec * 1000);
        }

        if (offsetSec >= clipDurationSec) {
          offsetSec = 0;
          lastOffset = 0;
          fallbackWallStart = now;
          const loopChartMs = clipWindow.startChartMs;
          liveChartMsRef.current = loopChartMs;
          const loopMusicSec = calcMusicSec(loopChartMs);
          liveMusicTimeRef.current = loopMusicSec;
          if (activeAudioMgr && hitSoundsReady) {
            activeAudioMgr.reset(loopChartMs, true);
          }
          if (audioBuffer) {
            void player.startAt(audioBuffer, loopMusicSec, {
              volume: musicVolRef.current,
              fadeInSec: 0.015,
            });
          }
        } else {
          lastOffset = Math.max(0, offsetSec);
        }

        const clampedOffset = Math.max(0, offsetSec);
        const currentChartMs = clipWindow.startChartMs + clampedOffset * 1000;
        liveChartMsRef.current = currentChartMs;
        setPlayOffsetSec(clampedOffset);
        drawFrameAtRef.current(clampedOffset);

        if (
          sfxEnabled &&
          activeAudioMgr &&
          hitSoundsReady &&
          preparedEventsRef.current.length > 0 &&
          (!audioStarted || player.isAudibleAt(outputTime))
        ) {
          activeAudioMgr.schedule(preparedEventsRef.current, currentChartMs, 1, 1500, outputTime);
        }

        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
    };

    void startPlayback();

    return () => {
      disposed = true;
      ac.abort();
      cancelAnimationFrame(rafId);
      setIsBuffering(false);
      player.stop(true);
      resetSharedAudioManager(undefined);
    };
  }, [
    isPlaying,
    isRecording,
    dragStartSec,
    activeEntry?.lxnsChartId,
    activeEntry?.lxnsMusicId,
    clipWindow?.startChartMs,
    clipWindow?.leadInMs,
    clipWindow?.firstMs,
    clipWindow?.musicOffsetMs,
    clipDurationSec,
    sfxEnabled,
    previewSlide,
  ]);

  // Pointer-event scrubbing on waveform (ZERO React data churn / ZERO audio restart during drag)
  const computeSecFromClientX = useCallback(
    (clientX: number): number | null => {
      if (!waveformRef.current) return null;
      const rect = waveformRef.current.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const total = density?.totalDurationSec ?? 120;
      const maxStart = Math.max(0, total - clipDurationSec);
      return Number(Math.min(maxStart, ratio * total).toFixed(1));
    },
    [density?.totalDurationSec, clipDurationSec],
  );

  const scheduleDragPreviewFrame = useCallback(
    (sec: number) => {
      cancelAnimationFrame(dragPreviewRafRef.current);
      dragPreviewRafRef.current = requestAnimationFrame(() => {
        if (!chart) return;
        const win = selectHighlightWindow(chart, clipDurationSec, sec, musicOffsetMsRef.current);
        drawFrameAtRef.current(0, win.startChartMs);
      });
    },
    [chart, clipDurationSec],
  );

  const handleWaveformPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isRecording) return;
    const sec = computeSecFromClientX(e.clientX);
    if (sec === null) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    isDraggingRef.current = true;
    wasPlayingBeforeDragRef.current = isPlaying;

    stopPlaybackSync();
    if (isPlaying) {
      setIsPlaying(false);
    }

    dragStartSecRef.current = sec;
    setDragStartSec(sec);
    setPlayOffsetSec(0);
    scheduleDragPreviewFrame(sec);
  };

  const handleWaveformPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current || isRecording) return;
    const sec = computeSecFromClientX(e.clientX);
    if (sec === null || sec === dragStartSecRef.current) return;
    dragStartSecRef.current = sec;
    setDragStartSec(sec);
    scheduleDragPreviewFrame(sec);
  };

  const finishWaveformDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    const finalSec = dragStartSecRef.current;
    dragStartSecRef.current = null;
    setDragStartSec(null);
    setPlayOffsetSec(0);

    if (finalSec !== null) {
      commitCountRef.current += 1;
      onChangeClipStart(finalSec);
    }

    if (wasPlayingBeforeDragRef.current) {
      wasPlayingBeforeDragRef.current = false;
      setIsPlaying(true);
    }
  };

  // Pure-frontend single-clip MediaRecorder export (uses Web Audio AudioBufferSourceNode directly!)
  const handleBrowserRecordClip = async () => {
    const canvas = mainCanvasRef.current;
    if (!canvas || !activeEntry || !clipWindow || isRecording) return;

    let mimeChoice: { mimeType: string; ext: string };
    try {
      mimeChoice = pickRecorderMimeType();
    } catch (err) {
      setRecordNotice((err as Error).message);
      return;
    }

    stopPlaybackSync();
    setIsPlaying(false);
    setIsRecording(true);
    setRecordPct(0);
    setRecordNotice("准备浏览器录制...");

    let cancelled = false;
    let rafId = 0;
    let recorder: MediaRecorder | null = null;
    let recAudioCtx: AudioContext | null = null;
    let recSource: AudioBufferSourceNode | null = null;
    let recAudioMgr: AudioManager | null = null;

    const cleanup = () => {
      cancelAnimationFrame(rafId);
      try {
        recSource?.stop();
      } catch {
        // ignore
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
      setRecordNotice("已取消录制");
    };

    try {
      const videoStream = canvas.captureStream(30);
      const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

      const musicStartSec = chartMsToMusicSec(
        clipWindow.startChartMs,
        clipWindow.leadInMs,
        clipWindow.firstMs,
        clipWindow.musicOffsetMs,
      );
      const startChartMs = clipWindow.startChartMs;

      const audioBuffer = await loadMusicAudioBuffer(activeEntry.lxnsMusicId);
      if (cancelled) return;

      try {
        recAudioCtx = new AudioContext();
        if (recAudioCtx.state === "suspended") {
          await recAudioCtx.resume().catch(() => {});
        }
        const dest = recAudioCtx.createMediaStreamDestination();

        if (audioBuffer) {
          // Re-create buffer on recording AudioContext cleanly
          const cloned = recAudioCtx.createBuffer(
            audioBuffer.numberOfChannels,
            audioBuffer.length,
            audioBuffer.sampleRate,
          );
          for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
            cloned.copyToChannel(audioBuffer.getChannelData(ch), ch);
          }
          recSource = recAudioCtx.createBufferSource();
          recSource.buffer = cloned;
          const musicGain = recAudioCtx.createGain();
          musicGain.gain.value = Math.max(0, Math.min(1, musicVolRef.current));
          recSource.connect(musicGain);
          musicGain.connect(dest);
          musicGain.connect(recAudioCtx.destination);
        }

        if (sfxEnabled) {
          recAudioMgr = new AudioManager({
            audioContext: recAudioCtx,
            outputNode: dest,
            initialVolume: (sfxVolRef.current ?? 0.42) * 0.65,
            initialTimingOffset: ANSWER_SOUND_BASE_OFFSET_MS,
          });
          await recAudioMgr.init();
          recAudioMgr.setEnabled(true);
          recAudioMgr.setJudgeVolume((sfxVolRef.current ?? 0.42) * 0.9);
          recAudioMgr.reset(startChartMs, true);
        }

        const audioTracks = dest.stream.getAudioTracks();
        if (audioTracks.length > 0) {
          tracks.push(audioTracks[0]);
        }
      } catch {
        // video-only fallback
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

      drawFrameAtRef.current(0);
      recorder.start(250);
      setRecordNotice(`正在录制 ${clipDurationSec}s 试看片段...`);

      const recStartCtxTime = recAudioCtx ? recAudioCtx.currentTime + 0.025 : 0;
      if (recSource && recAudioCtx) {
        const when = musicStartSec < 0 ? recStartCtxTime + -musicStartSec : recStartCtxTime;
        const off = musicStartSec < 0 ? 0 : Math.max(0, musicStartSec);
        recSource.start(when, off);
      }
      const startWall = performance.now();

      const tickRec = (now: number) => {
        if (cancelled) return;
        const offsetSec =
          recAudioCtx && recSource
            ? Math.max(0, getAudioContextOutputTime(recAudioCtx) - recStartCtxTime)
            : (now - startWall) / 1000;

        const clamped = Math.max(0, Math.min(clipDurationSec, offsetSec));
        setPlayOffsetSec(clamped);
        setRecordPct(Math.round((clamped / Math.max(0.1, clipDurationSec)) * 100));
        drawFrameAtRef.current(clamped);

        if (sfxEnabled && recAudioMgr && preparedEventsRef.current.length > 0) {
          const outT = recAudioCtx ? getAudioContextOutputTime(recAudioCtx) : undefined;
          recAudioMgr.schedule(preparedEventsRef.current, startChartMs + clamped * 1000, 1, 1500, outT);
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
        `试看片段已导出 (${(outBlob.size / 1048576).toFixed(1)} MB · .${mimeChoice.ext})`,
      );
      window.setTimeout(() => setRecordNotice(""), 5000);
    } catch (err) {
      cleanup();
      setRecordNotice(`浏览器录制失败: ${(err as Error).message}`);
    }
  };

  const leadInInfo = chart ? `Lead-in ${(getLeadInMs(chart.bpm) / 1000).toFixed(2)}s` : "";
  const clipStartAudioSec =
    dragStartSec !== null
      ? dragStartSec
      : (clipWindow?.musicStartSec ?? activeEntry?.clipStartSec ?? 0);
  const totalSec = density?.totalDurationSec ?? 120;
  const winLeftPct = Math.min(100, (clipStartAudioSec / Math.max(1, totalSec)) * 100);
  const winWidthPct = Math.min(100 - winLeftPct, (clipDurationSec / Math.max(1, totalSec)) * 100);
  const playheadPct = Math.min(
    100,
    ((clipStartAudioSec + (dragStartSec !== null ? 0 : playOffsetSec)) / Math.max(1, totalSec)) *
      100,
  );

  return (
    <div
      className={
        compact
          ? "flex flex-col gap-2 bg-card p-3 border-b border-border shrink-0"
          : "flex flex-1 flex-col items-center justify-center gap-3.5 bg-background p-4 lg:p-5 min-w-0 min-h-0 overflow-y-auto"
      }
    >
      {/* 16:9 Live Preview Canvas */}
      <div
        className={
          compact
            ? "relative w-full aspect-video rounded-lg overflow-hidden bg-black border border-border shadow-md"
            : "relative w-full max-w-[960px] aspect-video rounded-xl overflow-hidden bg-black border border-[var(--border-strong)] shadow-2xl"
        }
      >
        <canvas ref={mainCanvasRef} width={CANVAS_W} height={CANVAS_H} className="block w-full h-full" />
        {statusText && !previewSlide && (
          <div className="pointer-events-none absolute right-2.5 top-2.5 rounded-md border border-white/15 bg-black/75 px-2 py-1 text-[11px] font-medium text-zinc-200 backdrop-blur-xs">
            {statusText}
          </div>
        )}
      </div>

      {/* Transport + Scrubbable Waveform (Web Audio synced) */}
      {activeEntry && !previewSlide && (
        <div
          className={
            compact
              ? "flex flex-col gap-2"
              : "w-full max-w-[960px] rounded-xl border border-border bg-card px-3.5 py-2.5 flex flex-col gap-2.5"
          }
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Button
                variant="default"
                size={compact ? "sm" : "default"}
                disabled={isRecording}
                onClick={() => setIsPlaying((p) => !p)}
                data-testid="stage-play-btn"
              >
                {isBuffering ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                {isBuffering
                  ? "缓冲中..."
                  : isPlaying
                    ? "暂停"
                    : compact
                      ? "播放"
                      : `播放 ${clipDurationSec}s 片段`}
              </Button>

              <Button
                variant="secondary"
                size="sm"
                disabled={isRecording}
                onClick={() => {
                  stopPlaybackSync();
                  setPlayOffsetSec(0);
                  if (isPlaying) {
                    setIsPlaying(false);
                    window.setTimeout(() => setIsPlaying(true), 0);
                  }
                }}
                title="回到片段开头"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {!compact && "重播"}
              </Button>

              <Button
                variant={sfxEnabled ? "secondary" : "ghost"}
                size="sm"
                disabled={isRecording}
                onClick={() => setSfxEnabled((v) => !v)}
                title="开关打击音预览"
              >
                {sfxEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                {!compact && (sfxEnabled ? "打击音 开" : "打击音 关")}
              </Button>

              {!compact &&
                (!isRecording ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleBrowserRecordClip()}
                    title="纯浏览器录制当前单曲试看片段（无需服务器或 FFmpeg）"
                  >
                    <Video className="h-3.5 w-3.5" />
                    浏览器导出试看片段
                  </Button>
                ) : (
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => cancelRecordRef.current?.()}
                  >
                    <Square className="h-3 w-3" />
                    录制中 {recordPct}% (取消)
                  </Button>
                ))}
            </div>

            <div className="flex items-center gap-2">
              <span
                className="rounded-md bg-secondary px-2 py-1 font-mono text-[11px] font-semibold text-foreground tabular-nums"
                data-testid="stage-time-readout"
              >
                {clipStartAudioSec.toFixed(1)}s → {(clipStartAudioSec + clipDurationSec).toFixed(1)}s
                {!compact && ` (${playOffsetSec.toFixed(1)}s / ${clipDurationSec}s)`}
              </span>
              {!compact && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isRecording || activeEntry.clipStartSec === undefined}
                  onClick={() => {
                    onChangeClipStart(undefined);
                    setPlayOffsetSec(0);
                  }}
                  title="恢复按 Note 密度自动选择的高潮起点"
                >
                  <Sparkles className="h-3 w-3" />
                  自动高潮
                </Button>
              )}
            </div>
          </div>

          {recordNotice && (
            <div className="text-[11px] font-medium text-sky-500">{recordNotice}</div>
          )}

          {/* Pointer-Captured Scrubbable Waveform */}
          <div
            ref={waveformRef}
            data-testid="stage-waveform"
            className={`relative w-full ${compact ? "h-11" : "h-14"} rounded-lg bg-background border border-border overflow-hidden cursor-ew-resize select-none touch-none`}
            onPointerDown={handleWaveformPointerDown}
            onPointerMove={handleWaveformPointerMove}
            onPointerUp={finishWaveformDrag}
            onPointerCancel={finishWaveformDrag}
          >
            <div className="flex h-full w-full items-end gap-[1.5px] px-1.5 pt-2 pb-1">
              {(density?.buckets ?? new Array(80).fill(1)).map((val, idx) => {
                const sec = idx * (density?.bucketSec ?? 1);
                const inClip = sec >= clipStartAudioSec && sec <= clipStartAudioSec + clipDurationSec;
                const hPct = density ? Math.max(8, Math.round((val / density.maxDensity) * 100)) : 20;
                return (
                  <div
                    key={idx}
                    className={`flex-1 rounded-t-[2px] ${
                      inClip ? "bg-sky-400" : "bg-[var(--track)] opacity-80"
                    }`}
                    style={{ height: `${hPct}%` }}
                  />
                );
              })}
            </div>
            <div
              className="pointer-events-none absolute top-0 bottom-0 bg-sky-400/15 border-l-2 border-r-2 border-sky-400"
              style={{ left: `${winLeftPct}%`, width: `${winWidthPct}%` }}
            />
            <div
              className="pointer-events-none absolute top-0 bottom-0 w-[2px] bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.75)]"
              style={{ left: `${playheadPct}%` }}
            />
          </div>

          {!compact && (
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Web Audio 硬件时钟同步 · 拖动蓝色区间即时定位，切换皮肤不断音</span>
              <span>
                {dragStartSec !== null
                  ? `拖动中 ${dragStartSec.toFixed(1)}s`
                  : activeEntry.clipStartSec !== undefined
                    ? "手动选段"
                    : "自动高潮推荐"}
                {leadInInfo ? ` · ${leadInInfo}` : ""}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AudioLines,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import {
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
  musicSecToChartMs,
  selectHighlightWindow,
  type DensityProfile,
} from "@shared-highlight";
import type { B50Data, B50Entry, SlideCardConfig } from "@shared-types";
import {
  computeActiveButtonLeds,
  getSkinStageMetrics,
  renderCabinetButtonLeds,
  renderClipBackdrop,
  renderClipForeground,
  renderSlideFrame,
} from "@skin-renderer";
import type { SkinLoadedAssets, SkinManifest } from "@skin-types";
import type { StudioAdapter } from "../adapter";
import {
  PreviewAudioPlayer,
  acquireSharedAudioManager,
  getActiveWebAudioMusicSourceCount,
  getAudioContextOutputTime,
  getSharedAudioContext,
  loadAudioBufferFromUrl,
  loadCoverImageCached,
  loadSimaiCached,
  resetSharedAudioManager,
  resolveSkinSlideAudioUrl,
  updateSharedAudioManagerVolume,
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
      clockSource: "webaudio-m4a" | "webaudio-mp3" | "slide-bgm" | "raf";
      slideBgmKind?: "opening" | "ending" | "none";
      slideBgmUrl?: string | null;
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
  slideBgmKind?: "opening" | "ending" | "none";
  skinManifest: SkinManifest;
  skinAssets: SkinLoadedAssets;
  skinVersion: number;
  compact?: boolean;
  onChangeClipStart: (sec: number | undefined) => void;
  onPlayingChange?: (playing: boolean) => void;
}

const CANVAS_W = 1280;
const CANVAS_H = 720;

function formatTimecode(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${String(mins).padStart(2, "0")}:${String(whole).padStart(2, "0")}.${tenths}`;
}

export const StagePreview = memo(function StagePreview({
  adapter,
  data,
  activeEntry,
  orderIndex,
  totalVisible,
  previewSlide,
  slideBgmKind = "opening",
  skinManifest,
  skinAssets,
  skinVersion,
  compact = false,
  onChangeClipStart,
  onPlayingChange,
}: StagePreviewProps) {
  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<MainRenderer | null>(null);
  const musicPlayerRef = useRef<PreviewAudioPlayer | null>(null);
  const preparedEventsRef = useRef<PreparedAudioEvent[]>([]);
  const coverImgRef = useRef<HTMLImageElement | null>(null);
  const waveformRef = useRef<HTMLDivElement | null>(null);

  if (!musicPlayerRef.current) {
    musicPlayerRef.current = new PreviewAudioPlayer();
  }

  const [chart, setChart] = useState<Chart | null>(null);
  const [density, setDensity] = useState<DensityProfile | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const sfxEnabled = true;

  useEffect(() => {
    onPlayingChange?.(isPlaying);
  }, [isPlaying, onPlayingChange]);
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
  const clockSourceRef = useRef<"webaudio-m4a" | "webaudio-mp3" | "slide-bgm" | "raf">("raf");

  const musicOffsetMs = data.settings.musicOffsetMs ?? 0;
  const musicOffsetMsRef = useRef(musicOffsetMs);
  musicOffsetMsRef.current = musicOffsetMs;

  const musicVolRef = useRef(data.settings.musicVolume);
  musicVolRef.current = data.settings.musicVolume;
  const sfxVolRef = useRef(data.settings.sfxVolume);
  sfxVolRef.current = data.settings.sfxVolume;

  // Dispose audio player on unmount (hit sounds load lazily on first Play click)
  useEffect(() => {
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

  const slideDurationSec = useMemo(
    () => Math.max(1, previewSlide?.slide?.durationSec || 5),
    [previewSlide?.slide?.durationSec],
  );

  const activeSlideBgmUrl = useMemo(
    () => (previewSlide ? resolveSkinSlideAudioUrl(skinManifest, slideBgmKind) : null),
    [previewSlide, skinManifest, slideBgmKind],
  );

  // Preload active text slide's BGM in background when viewing a slide
  useEffect(() => {
    if (!previewSlide || !activeSlideBgmUrl) return;
    const ac = new AbortController();
    void loadAudioBufferFromUrl(activeSlideBgmUrl, ac.signal);
    return () => ac.abort();
  }, [previewSlide, activeSlideBgmUrl]);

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
      cancelAnimationFrame(dragPreviewRafRef.current);
      stopPlaybackSync();
    };
  }, [activeEntry?.lxnsChartId, activeEntry?.chartIndex, stopPlaybackSync]);

  const previewSlideId = previewSlide ? (previewSlide.slide?.id ?? previewSlide.kind) : null;

  // 1. Load simai chart, cover image, AND eagerly prefetch+decode audio in background!
  useEffect(() => {
    stopPlaybackSync();
    setIsPlaying(false);
    setPlayOffsetSec(0);
    setDragStartSec(null);
    dragStartSecRef.current = null;
    isDraggingRef.current = false;

    if (!activeEntry || previewSlideId) {
      setChart(null);
      setDensity(null);
      return;
    }

    let cancelled = false;
    const prefetchAc = new AbortController();

    // Prefetch & decode M4A (or MP3 fallback on 404) into 6-song AudioBuffer LRU
    void musicPlayerRef.current?.prepare(adapter, activeEntry.lxnsMusicId, prefetchAc.signal);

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
        return;
      }
      try {
        const diff = (activeEntry.chartIndex + 2) as ChartDifficulty;
        const parsed = parseSimaiChart(simaiText, diff);
        setChart(parsed);
        setDensity(computeDensityProfile(parsed, 1.0, musicOffsetMsRef.current));
        preparedEventsRef.current = prepareAudioEvents(parsed.notes);
      } catch {
        setChart(null);
        setDensity(null);
      }
    });

    return () => {
      cancelled = true;
      prefetchAc.abort();
    };
  }, [
    adapter,
    activeEntry?.lxnsChartId,
    activeEntry?.chartIndex,
    activeEntry?.lxnsMusicId,
    activeEntry?.musicId,
    previewSlideId,
    stopPlaybackSync,
  ]);

  const lastChartSizeRef = useRef<number>(0);
  const staticRedrawRafRef = useRef<number>(0);
  const [backdropVersion, setBackdropVersion] = useState(0);

  // 2. Rebuild cached static backdrop canvas coalesced onto rAF (visual-only — NEVER blocks typing or touches audio!)
  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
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
        setBackdropVersion((v) => v + 1);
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
      setBackdropVersion((v) => v + 1);
    });
    return () => cancelAnimationFrame(rafId);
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

  // 3. Configure MainRenderer & warm sprite caches ONLY when renderer-relevant primitives change (NEVER on text edits!)
  const activeSection = activeEntry?.section;
  const activeHiSpeed = activeEntry?.hiSpeed;
  const isSlidePreviewMode = Boolean(previewSlide);
  const globalHiSpeed = data.settings.hiSpeed;
  const mirrorMode = data.settings.mirrorMode ?? "none";
  const pinkSlideStart = data.settings.pinkSlideStart ?? false;
  const highlightExNotes = data.settings.highlightExNotes ?? true;
  const showFireworks = data.settings.showFireworks ?? true;
  const showHitEffect = data.settings.showHitEffect ?? true;
  const themePreset = data.theme?.preset;

  useEffect(() => {
    if (!activeSection || isSlidePreviewMode) return;
    const m = getSkinStageMetrics(skinManifest, CANVAS_W, CANVAS_H, activeSection, data.theme);
    if (!chartCanvasRef.current) {
      chartCanvasRef.current = document.createElement("canvas");
    }
    if (!rendererRef.current) {
      const sensorUrl = `${import.meta.env.BASE_URL.replace(/\/+$/, "")}/assets/maimai/chart/sensor.webp`;
      rendererRef.current = new MainRenderer(chartCanvasRef.current, {
        sensorImagePath: sensorUrl,
        showStatistics: false,
      });
      lastChartSizeRef.current = 0;
    }
    const r = rendererRef.current;
    if (lastChartSizeRef.current !== m.chartSize) {
      r.resizeToSize(m.chartSize, 1);
      lastChartSizeRef.current = m.chartSize;
    }
    r.setHiSpeed(activeHiSpeed ?? globalHiSpeed);
    r.setAlwaysKeepHiSpeed(false);
    r.setSlideDelay(0);
    r.setPlaybackSpeed(1);
    r.setSlideRotation(true);
    r.setMirrorMode(mirrorMode);
    r.setJudgmentLineDesign("sensor");
    r.setPinkSlideStart(pinkSlideStart);
    r.setHighlightExNotes(highlightExNotes);
    r.setNormalColorBreakSlide(false);
    r.setShowFireworks(showFireworks);
    r.setShowHitEffect(showHitEffect);
  }, [
    activeSection,
    activeHiSpeed,
    isSlidePreviewMode,
    globalHiSpeed,
    mirrorMode,
    pinkSlideStart,
    highlightExNotes,
    showFireworks,
    showHitEffect,
    themePreset,
    skinManifest,
    skinVersion,
  ]);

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

        renderCabinetButtonLeds(
          mainCtx,
          m,
          skinManifest,
          computeActiveButtonLeds(chart, chartMs, data.settings.mirrorMode),
        );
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
      data.settings.mirrorMode,
      chart,
      timeline,
      clipWindow?.startChartMs,
      clipDurationSec,
    ],
  );

  // Ref decouples visual/skin redraws from playback useEffect lifecycle (Fixes #86 completely!)
  const drawFrameAtRef = useRef(drawFrameAt);
  drawFrameAtRef.current = drawFrameAt;

  // Re-draw static preview frame coalesced on rAF ONLY when visual inputs change (never blocks typing!)
  useEffect(() => {
    if (isPlaying) return;
    cancelAnimationFrame(staticRedrawRafRef.current);
    staticRedrawRafRef.current = requestAnimationFrame(() => {
      drawFrameAtRef.current(dragStartSec !== null ? 0 : playOffsetSec);
    });
    return () => cancelAnimationFrame(staticRedrawRafRef.current);
  }, [
    isPlaying,
    dragStartSec,
    playOffsetSec,
    backdropVersion,
    chart,
    timeline,
    clipWindow?.startChartMs,
    clipDurationSec,
    skinManifest,
    skinAssets,
    skinVersion,
    activeHiSpeed,
    globalHiSpeed,
    mirrorMode,
    pinkSlideStart,
    highlightExNotes,
    showFireworks,
    showHitEffect,
  ]);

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
      slideBgmKind: previewSlide ? slideBgmKind : undefined,
      slideBgmUrl: previewSlide ? activeSlideBgmUrl : undefined,
    };
  });

  // 4. Sample-accurate Web Audio Playback Loop (exact Lxns clock math, 100% decoupled from skin state!)
  useEffect(() => {
    if (
      !isPlaying ||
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

      // Unified sample-accurate WebAudio playback: 96k M4A first -> seamless MP3 fallback on 404
      let audioStarted = false;
      let activeMode: "webaudio-m4a" | "webaudio-mp3" | "slide-bgm" | "raf" = "raf";
      const targetMusicSec = calcMusicSec(initialChartMs);
      liveMusicTimeRef.current = targetMusicSec;

      if (isCurrent()) {
        setIsBuffering(true);
        const startRes = await player.startAt(adapter, activeEntry.lxnsMusicId, targetMusicSec, {
          volume: musicVolRef.current,
          fadeInSec: 0.015,
          signal: ac.signal,
        });
        if (!isCurrent()) {
          player.stop(true);
          return;
        }
        audioStarted = startRes.started;
        activeMode =
          startRes.started && startRes.mode !== "none" ? startRes.mode : "raf";
      }

      setIsBuffering(false);
      clockSourceRef.current = activeMode;

      if (sfxEnabled && activeAudioMgr && hitSoundsReady) {
        activeAudioMgr.reset(initialChartMs, true);
      }

      const audioCtx = getSharedAudioContext();
      let lastOffset = startOffset;
      let fallbackWallStart = performance.now() - startOffset * 1000;
      let loopRestarting = false;

      const tick = (now: number) => {
        if (!isCurrent()) return;

        const outputTime = getAudioContextOutputTime(audioCtx);
        let offsetSec: number;

        if (audioStarted && player.isPlaying && !loopRestarting) {
          if (player.isAudibleAt(outputTime)) {
            const musicSec = player.getMusicTimeSec(outputTime);
            liveMusicTimeRef.current = musicSec;
            const currentChartMs = calcChartMs(musicSec);
            const rawOffset = (currentChartMs - clipWindow.startChartMs) / 1000;
            offsetSec = Math.max(lastOffset, rawOffset);
          } else {
            offsetSec = lastOffset;
          }
        } else if (loopRestarting) {
          offsetSec = 0;
        } else {
          offsetSec = Math.max(lastOffset, (now - fallbackWallStart) / 1000);
          liveMusicTimeRef.current = calcMusicSec(clipWindow.startChartMs + offsetSec * 1000);
        }

        if (offsetSec >= clipDurationSec && !loopRestarting) {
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
          if (audioStarted) {
            loopRestarting = true;
            void player
              .startAt(adapter, activeEntry.lxnsMusicId, loopMusicSec, {
                volume: musicVolRef.current,
                fadeInSec: 0.015,
                signal: ac.signal,
              })
              .then((res) => {
                if (!isCurrent()) return;
                audioStarted = res.started;
                clockSourceRef.current =
                  res.started && res.mode !== "none" ? res.mode : "raf";
                loopRestarting = false;
                if (activeAudioMgr && hitSoundsReady) {
                  activeAudioMgr.reset(loopChartMs, true);
                }
              });
          }
        } else if (!loopRestarting) {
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
    adapter,
    isPlaying,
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

  // 4b. Dedicated Text Slide BGM Playback Loop (reacts immediately to skin & slide.bgm changes!)
  useEffect(() => {
    if (!isPlaying || !previewSlide) return;

    const sessionId = ++playSessionIdRef.current;
    playAbortRef.current?.abort();
    const ac = new AbortController();
    playAbortRef.current = ac;

    const player = musicPlayerRef.current!;
    let rafId = 0;
    let disposed = false;
    const isCurrent = () => !disposed && !ac.signal.aborted && playSessionIdRef.current === sessionId;

    const startSlidePlayback = async () => {
      const dur = Math.max(1, slideDurationSec);
      const startOffset = Math.max(0, Math.min(dur - 0.05, playOffsetSec));
      let audioStarted = false;

      if (activeSlideBgmUrl && isCurrent()) {
        setIsBuffering(true);
        const startRes = await player.startUrl(activeSlideBgmUrl, startOffset, {
          volume: musicVolRef.current,
          loop: true,
          fadeInSec: 0.35,
          fadeOutSec: 0.55,
          clipDurationSec: Math.max(0.2, dur - startOffset),
          signal: ac.signal,
        });
        if (!isCurrent()) {
          player.stop(true);
          return;
        }
        audioStarted = startRes.started;
      }

      setIsBuffering(false);
      clockSourceRef.current = audioStarted ? "slide-bgm" : "raf";

      const audioCtx = getSharedAudioContext();
      let lastOffset = startOffset;
      let fallbackWallStart = performance.now() - startOffset * 1000;
      let loopRestarting = false;

      const tick = (now: number) => {
        if (!isCurrent()) return;
        const outputTime = getAudioContextOutputTime(audioCtx);
        let offsetSec: number;

        if (audioStarted && player.isPlaying && !loopRestarting) {
          if (player.isAudibleAt(outputTime)) {
            const musicSec = player.getMusicTimeSec(outputTime);
            liveMusicTimeRef.current = musicSec;
            offsetSec = Math.max(lastOffset, musicSec);
          } else {
            offsetSec = lastOffset;
          }
        } else if (loopRestarting) {
          offsetSec = 0;
        } else {
          offsetSec = Math.max(lastOffset, (now - fallbackWallStart) / 1000);
          liveMusicTimeRef.current = offsetSec;
        }

        if (offsetSec >= dur && !loopRestarting) {
          offsetSec = 0;
          lastOffset = 0;
          fallbackWallStart = now;
          liveMusicTimeRef.current = 0;
          if (activeSlideBgmUrl) {
            loopRestarting = true;
            void player
              .startUrl(activeSlideBgmUrl, 0, {
                volume: musicVolRef.current,
                loop: true,
                fadeInSec: 0.35,
                fadeOutSec: 0.55,
                clipDurationSec: dur,
                signal: ac.signal,
              })
              .then((res) => {
                if (!isCurrent()) return;
                audioStarted = res.started;
                clockSourceRef.current = res.started ? "slide-bgm" : "raf";
                loopRestarting = false;
              });
          }
        } else if (!loopRestarting) {
          lastOffset = Math.max(0, offsetSec);
        }

        const clampedOffset = Math.max(0, offsetSec);
        setPlayOffsetSec(clampedOffset);
        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
    };

    void startSlidePlayback();

    return () => {
      disposed = true;
      ac.abort();
      cancelAnimationFrame(rafId);
      setIsBuffering(false);
      player.stop(true);
    };
  }, [
    isPlaying,
    previewSlide?.slide?.id,
    slideDurationSec,
    activeSlideBgmUrl,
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
    if (!isDraggingRef.current) return;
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

  const rulerTicks = useMemo(() => {
    const count = 6;
    const step = totalSec / count;
    return Array.from({ length: count + 1 }, (_, i) => ({
      pct: (i / count) * 100,
      label: formatTimecode(i * step).slice(0, 5),
    }));
  }, [totalSec]);

  if (compact) {
    return (
      <div
        data-tour="stage-preview"
        className="flex flex-col gap-2 bg-card p-3 border-b border-border shrink-0"
      >
        <div className="relative flex w-full max-h-[42dvh] items-center justify-center rounded-md overflow-hidden bg-black border border-border">
          <canvas
            ref={mainCanvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            className="block max-h-[42dvh] max-w-full aspect-video"
          />
        </div>

        {previewSlide && (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Button
                variant="default"
                size="sm"
                className="min-w-[74px] justify-center"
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
                {isPlaying ? "暂停" : "播放"}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  stopPlaybackSync();
                  setPlayOffsetSec(0);
                  if (isPlaying) {
                    setIsPlaying(false);
                    window.setTimeout(() => setIsPlaying(true), 0);
                  }
                }}
                title="回到开头"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            </div>
            <span className="font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
              {formatTimecode(playOffsetSec)} / {formatTimecode(slideDurationSec)}
            </span>
          </div>
        )}

        {activeEntry && !previewSlide && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Button
                  variant="default"
                  size="sm"
                  className="min-w-[74px] justify-center"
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
                  {isPlaying ? "暂停" : "播放"}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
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
                </Button>
              </div>
              <span
                className="font-mono text-[11px] font-semibold text-muted-foreground tabular-nums"
                data-testid="stage-time-readout"
              >
                {clipStartAudioSec.toFixed(1)}s → {(clipStartAudioSec + clipDurationSec).toFixed(1)}s
              </span>
            </div>

            <div
              ref={waveformRef}
              data-testid="stage-waveform"
              data-tour="clip-track"
              className="relative w-full h-11 rounded-md bg-background border border-border overflow-hidden cursor-ew-resize select-none touch-none"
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
          </div>
        )}
      </div>
    );
  }

  const isSongStage = Boolean(activeEntry && !previewSlide);

  return (
    <main
      className="flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden bg-background"
      data-testid="nle-center-workspace"
    >
      {/* Top Pane: CapCut / NLE Video Monitor (+ Docked Transport Bar for songs only) */}
      <section
        className="flex flex-1 flex-col min-h-0 overflow-hidden"
        data-testid="nle-monitor-pane"
        data-tour="stage-preview"
      >
        <div className="flex flex-1 min-h-0 items-center justify-center overflow-hidden bg-zinc-100/80 dark:bg-[#0d0e11] p-3 lg:p-4">
          <canvas
            ref={mainCanvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            className="max-h-full max-w-full aspect-video rounded-[4px] bg-black border border-black/15 dark:border-white/10 shadow-xl"
          />
        </div>

        {/* Docked Monitor Transport Footer (songs + text slides) */}
        {(isSongStage || Boolean(previewSlide)) && (
          <div
            className="flex h-11 shrink-0 items-center justify-between gap-3 border-t border-border bg-card px-4"
            data-testid="nle-transport-bar"
          >
            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                variant="default"
                size="sm"
                className="h-7 w-[74px] px-0 justify-center border border-transparent"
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
                {isPlaying ? "暂停" : "播放"}
              </Button>

              <Button
                variant="secondary"
                size="sm"
                className="h-7 w-[74px] px-0 justify-center border border-border"
                data-testid="stage-restart-btn"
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
                重播
              </Button>
            </div>

            <div
              className="flex items-center gap-1.5 font-mono text-xs tabular-nums shrink-0"
              data-testid="nle-timecode"
            >
              <span className="font-semibold text-sky-500">
                {formatTimecode(dragStartSec !== null ? 0 : playOffsetSec)}
              </span>
              <span className="text-muted-foreground/60">/</span>
              <span className="text-muted-foreground">
                {formatTimecode(previewSlide ? slideDurationSec : clipDurationSec)}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Bottom Pane: Flush NLE Track & Waveform Area (songs only) */}
      {isSongStage && activeEntry && (
        <section
          className="flex h-[156px] shrink-0 flex-col border-t border-border bg-background"
          data-testid="nle-track-pane"
          data-tour="clip-track"
        >
          <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border/70 bg-card/60 px-4">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                <AudioLines className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                谱面片段
              </span>
              <span
                className="rounded-[4px] bg-secondary px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground tabular-nums"
                data-testid="stage-time-readout"
              >
                {clipStartAudioSec.toFixed(1)}s → {(clipStartAudioSec + clipDurationSec).toFixed(1)}s
              </span>
            </div>

            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11px]"
              disabled={activeEntry.clipStartSec === undefined}
              onClick={() => {
                onChangeClipStart(undefined);
                setPlayOffsetSec(0);
              }}
              title="恢复按 Note 密度自动选择的裁剪起点"
            >
              <Sparkles className="h-3 w-3" />
              自动裁剪
            </Button>
          </div>

          <div className="flex flex-1 min-h-0 flex-col justify-center bg-zinc-50/70 dark:bg-[#0f1014] px-4 py-2.5">
            <div className="flex flex-col gap-1.5 h-full">
              {/* Subtle NLE Time Ruler */}
              <div className="relative h-3.5 shrink-0 select-none">
                {rulerTicks.map((t, i) => (
                  <span
                    key={i}
                    className={`absolute top-0 font-mono text-[10px] leading-none text-muted-foreground/70 tabular-nums ${
                      i === 0
                        ? "left-0"
                        : i === rulerTicks.length - 1
                          ? "right-0"
                          : "-translate-x-1/2"
                    }`}
                    style={
                      i > 0 && i < rulerTicks.length - 1 ? { left: `${t.pct}%` } : undefined
                    }
                  >
                    {t.label}
                  </span>
                ))}
              </div>

              {/* Flush Interactive Scrubbable Waveform Lane */}
              <div
                ref={waveformRef}
                data-testid="stage-waveform"
                className="relative flex-1 min-h-[68px] w-full rounded-[4px] bg-card border border-border overflow-hidden cursor-ew-resize select-none touch-none"
                onPointerDown={handleWaveformPointerDown}
                onPointerMove={handleWaveformPointerMove}
                onPointerUp={finishWaveformDrag}
                onPointerCancel={finishWaveformDrag}
              >
                <div className="flex h-full w-full items-end gap-[1.5px] px-1.5 pt-2.5 pb-1.5">
                  {(density?.buckets ?? new Array(80).fill(1)).map((val, idx) => {
                    const sec = idx * (density?.bucketSec ?? 1);
                    const inClip =
                      sec >= clipStartAudioSec && sec <= clipStartAudioSec + clipDurationSec;
                    const hPct = density
                      ? Math.max(8, Math.round((val / density.maxDensity) * 100))
                      : 20;
                    return (
                      <div
                        key={idx}
                        className={`flex-1 rounded-t-[2px] ${
                          inClip ? "bg-sky-500 dark:bg-sky-400" : "bg-[var(--track)] opacity-75"
                        }`}
                        style={{ height: `${hPct}%` }}
                      />
                    );
                  })}
                </div>
                <div
                  className="pointer-events-none absolute top-0 bottom-0 bg-sky-500/15 border-l-2 border-r-2 border-sky-500 dark:border-sky-400"
                  style={{ left: `${winLeftPct}%`, width: `${winWidthPct}%` }}
                />
                <div
                  className="pointer-events-none absolute top-0 bottom-0 w-[2px] bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.75)]"
                  style={{ left: `${playheadPct}%` }}
                />
              </div>
            </div>
          </div>
        </section>
      )}
    </main>
  );
});

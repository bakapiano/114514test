import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  FastForward,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { AudioManager, MainRenderer, TimingTimeline } from "@engine";
import {
  chartMsToMusicSec,
  musicSecToChartMs,
  selectHighlightWindow,
} from "@shared-highlight";
import {
  buildPlaybackOrder,
  type B50Data,
  type B50Entry,
  type SlideCardConfig,
} from "@shared-types";
import {
  getSkinStageMetrics,
  renderClipBackdrop,
  renderClipForeground,
  renderSlideFrame,
} from "@skin-renderer";
import type { SkinDrawableImage, SkinLoadedAssets, SkinManifest } from "@skin-types";
import type { StudioAdapter } from "../adapter";
import {
  WebAudioMusicPlayer,
  acquireSharedAudioManager,
  getActiveWebAudioMusicSourceCount,
  getAudioContextOutputTime,
  getCachedCoverImage,
  getCachedMusicAudioBuffer,
  getSharedAudioContext,
  loadCoverImageCached,
  loadMusicAudioBuffer,
  loadParsedChartCached,
  resetSharedAudioManager,
  type ParsedChartBundle,
} from "../preview-cache";
import { Button } from "./ui/button";

declare global {
  interface Window {
    __B50_SEQUENCE_DEBUG__?: {
      currentIndex: number;
      itemId: string;
      itemKind: string;
      isPlaying: boolean;
      isPreparing: boolean;
      offsetSec: number;
      audioCurrentTime: number;
      audioPlaying: boolean;
      activeMusicSources: number;
      targetMusicStartSec: number;
      transitionId: number;
      totalItems: number;
    };
  }
}

const PREVIEW_W = 1920;
const PREVIEW_H = 1080;

type SequenceItem =
  | {
      id: string;
      kind: "op-default" | "op-slide" | "ed-slide";
      label: string;
      subLabel: string;
      slide: SlideCardConfig | null;
      slideKind: "op" | "ed";
      fullDurationSec: number;
      quickDurationSec: number;
    }
  | {
      id: string;
      kind: "song";
      label: string;
      subLabel: string;
      entry: B50Entry;
      orderIndex: number;
      totalSongs: number;
      fullDurationSec: number;
      quickDurationSec: number;
    };

export interface SequencePreviewModalProps {
  adapter: StudioAdapter;
  data: B50Data;
  skinManifest: SkinManifest;
  skinAssets: SkinLoadedAssets;
  skinVersion: number;
  onClose: () => void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function SequencePreviewModal({
  adapter,
  data,
  skinManifest,
  skinAssets,
  skinVersion,
  onClose,
}: SequencePreviewModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<MainRenderer | null>(null);
  const musicPlayerRef = useRef<WebAudioMusicPlayer | null>(null);

  if (!musicPlayerRef.current) {
    musicPlayerRef.current = new WebAudioMusicPlayer();
  }

  const transitionIdRef = useRef(0);
  const transitionAbortRef = useRef<AbortController | null>(null);
  const rafRef = useRef<number>(0);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isPreparing, setIsPreparing] = useState(false);
  const [quickMode, setQuickMode] = useState(false);
  const [sfxEnabled, setSfxEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [itemOffsetSec, setItemOffsetSec] = useState(0);
  const [loadingMsg, setLoadingMsg] = useState("准备成片预览...");
  const [nextPrefetchState, setNextPrefetchState] = useState<string>("");
  const [screenshotHint, setScreenshotHint] = useState("");
  const [mosaicVersion, setMosaicVersion] = useState(0);

  const itemOffsetRef = useRef(0);
  const targetMusicStartRef = useRef(0);
  const liveChartMsRef = useRef(0);
  const liveMusicTimeRef = useRef(0);
  const mosaicCoversRef = useRef<Map<number, SkinDrawableImage>>(new Map());
  const activeBundleRef = useRef<ParsedChartBundle | null>(null);
  const activeCoverRef = useRef<HTMLImageElement | null>(null);

  const musicOffsetMs = data.settings.musicOffsetMs ?? 0;
  const musicOffsetMsRef = useRef(musicOffsetMs);
  musicOffsetMsRef.current = musicOffsetMs;

  const items = useMemo<SequenceItem[]>(() => {
    const list: SequenceItem[] = [];
    const opSlides = data.opSlides ?? [];
    if (opSlides.length > 0) {
      opSlides.forEach((slide, i) => {
        list.push({
          id: `op_${i}`,
          kind: "op-slide",
          label: `OP #${i + 1} ${slide.title || "片头"}`,
          subLabel: "片头幻灯片",
          slide,
          slideKind: "op",
          fullDurationSec: Math.max(2, slide.durationSec || 5),
          quickDurationSec: 2.5,
        });
      });
    } else {
      list.push({
        id: "op_default",
        kind: "op-default",
        label: `OP ${data.user.displayName} B50 总览`,
        subLabel: "开场 50 曲绘墙",
        slide: null,
        slideKind: "op",
        fullDurationSec: Math.max(2, data.settings.introDurationSec || 5),
        quickDurationSec: 2.5,
      });
    }

    const playback = buildPlaybackOrder(data);
    for (const p of playback) {
      const dur =
        p.entry.clipDurationSec && p.entry.clipDurationSec > 1
          ? p.entry.clipDurationSec
          : data.settings.clipDurationSec || 12;
      list.push({
        id: `song_${p.orderIndex}_${p.entry.musicId}_${p.entry.chartIndex}`,
        kind: "song",
        label: `${p.entry.section.toUpperCase()} #${p.entry.rank} ${p.entry.title}`,
        subLabel: `${p.entry.score} / Rating ${p.entry.rating}`,
        entry: p.entry,
        orderIndex: p.orderIndex,
        totalSongs: playback.length,
        fullDurationSec: dur,
        quickDurationSec: Math.min(4, dur),
      });
    }

    const edSlides = data.edSlides ?? [];
    edSlides.forEach((slide, i) => {
      list.push({
        id: `ed_${i}`,
        kind: "ed-slide",
        label: `ED #${i + 1} ${slide.title || "片尾"}`,
        subLabel: "片尾幻灯片",
        slide,
        slideKind: "ed",
        fullDurationSec: Math.max(2, slide.durationSec || 5),
        quickDurationSec: 2.5,
      });
    });

    return list;
  }, [data]);

  const itemDurations = useMemo(
    () => items.map((it) => (quickMode ? it.quickDurationSec : it.fullDurationSec)),
    [items, quickMode],
  );

  const cumulativeStarts = useMemo(() => {
    const arr: number[] = [];
    let acc = 0;
    for (const d of itemDurations) {
      arr.push(acc);
      acc += d;
    }
    return arr;
  }, [itemDurations]);

  const totalDurationSec = useMemo(
    () => itemDurations.reduce((a, b) => a + b, 0),
    [itemDurations],
  );

  const safeIndex = Math.min(currentIndex, Math.max(0, items.length - 1));
  const currentItem = items[safeIndex];
  const currentDurSec = itemDurations[safeIndex] ?? 5;

  const haltActivePlayback = useCallback(() => {
    transitionIdRef.current += 1;
    transitionAbortRef.current?.abort();
    transitionAbortRef.current = null;
    cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    musicPlayerRef.current?.stop(true);
    resetSharedAudioManager(undefined);
  }, []);

  const jumpToIndex = useCallback(
    (nextIdx: number, autoPlay?: boolean) => {
      const clamped = Math.max(0, Math.min(items.length - 1, nextIdx));
      haltActivePlayback();
      itemOffsetRef.current = 0;
      setItemOffsetSec(0);
      setCurrentIndex(clamped);
      if (autoPlay !== undefined) setIsPlaying(autoPlay);
    },
    [haltActivePlayback, items.length],
  );

  useEffect(() => {
    return () => {
      haltActivePlayback();
      musicPlayerRef.current?.dispose();
    };
  }, [haltActivePlayback]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) {
        onClose();
      } else if (e.key === " ") {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === "ArrowRight") {
        jumpToIndex(safeIndex + 1);
      } else if (e.key === "ArrowLeft") {
        jumpToIndex(safeIndex - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [jumpToIndex, safeIndex, onClose]);

  // Progressive 50-jacket mosaic loading for default OP slide
  useEffect(() => {
    if (currentItem?.kind !== "op-default") return;
    let cancelled = false;
    const entries = [...data.b15, ...data.b35].slice(0, 50);

    const loadBatch = async () => {
      let loaded = 0;
      const concurrency = 6;
      let cursor = 0;
      const worker = async () => {
        while (!cancelled && cursor < entries.length) {
          const e = entries[cursor++];
          const img = await loadCoverImageCached(adapter, e.lxnsMusicId, e.musicId);
          if (img && !cancelled) {
            mosaicCoversRef.current.set(e.lxnsMusicId, img);
            loaded += 1;
            if (loaded % 6 === 0 || loaded === entries.length) {
              setMosaicVersion((v) => v + 1);
            }
          }
        }
      };
      await Promise.all(Array.from({ length: concurrency }, () => worker()));
      if (!cancelled) setMosaicVersion((v) => v + 1);
    };
    void loadBatch();
    return () => {
      cancelled = true;
    };
  }, [adapter, currentItem?.kind, data.b15, data.b35]);

  // Smart lookahead preloader: prefetches & decodes next song's chart + cover + AudioBuffer!
  useEffect(() => {
    const nextItem = items[safeIndex + 1];
    if (!nextItem || nextItem.kind !== "song") {
      setNextPrefetchState("");
      return;
    }
    let cancelled = false;
    setNextPrefetchState(`预加载下一首：${nextItem.entry.title}`);

    Promise.all([
      loadParsedChartCached(nextItem.entry.lxnsChartId, nextItem.entry.chartIndex),
      loadCoverImageCached(adapter, nextItem.entry.lxnsMusicId, nextItem.entry.musicId),
      loadMusicAudioBuffer(nextItem.entry.lxnsMusicId),
    ]).then(() => {
      if (!cancelled) {
        setNextPrefetchState(`下一首已就绪：${nextItem.entry.title}`);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [adapter, items, safeIndex]);

  const drawBackdropAndConfigureRenderer = useCallback(
    (item: SequenceItem, cover: HTMLImageElement | null) => {
      if (!bgCanvasRef.current) {
        bgCanvasRef.current = document.createElement("canvas");
        bgCanvasRef.current.width = PREVIEW_W;
        bgCanvasRef.current.height = PREVIEW_H;
      }
      const bgCtx = bgCanvasRef.current.getContext("2d");
      if (!bgCtx) return;

      if (item.kind !== "song") {
        renderSlideFrame(bgCtx, {
          data,
          width: PREVIEW_W,
          height: PREVIEW_H,
          manifest: skinManifest,
          assets: skinAssets,
          covers: item.kind === "op-default" ? mosaicCoversRef.current : null,
          slide: item.slide,
          kind: item.slideKind,
        });
        return;
      }

      renderClipBackdrop(bgCtx, {
        entry: item.entry,
        user: data.user,
        orderIndex: item.orderIndex,
        totalCount: item.totalSongs,
        coverImg: cover,
        width: PREVIEW_W,
        height: PREVIEW_H,
        manifest: skinManifest,
        assets: skinAssets,
        theme: data.theme,
      });

      const m = getSkinStageMetrics(
        skinManifest,
        PREVIEW_W,
        PREVIEW_H,
        item.entry.section,
        data.theme,
      );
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
      r.setHiSpeed(item.entry.hiSpeed ?? data.settings.hiSpeed);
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
    },
    [data, skinManifest, skinAssets],
  );

  const drawFrame = useCallback(
    (
      item: SequenceItem,
      durSec: number,
      offsetSec: number,
      bundle: ParsedChartBundle | null,
      timeline: TimingTimeline | null,
      startChartMs: number,
    ) => {
      const mainCtx = mainCanvasRef.current?.getContext("2d");
      const bgCanvas = bgCanvasRef.current;
      if (!mainCtx || !bgCanvas) return;

      mainCtx.drawImage(bgCanvas, 0, 0);

      if (item.kind === "song") {
        const m = getSkinStageMetrics(
          skinManifest,
          PREVIEW_W,
          PREVIEW_H,
          item.entry.section,
          data.theme,
        );
        if (bundle && rendererRef.current && timeline && chartCanvasRef.current) {
          const chartMs = startChartMs + offsetSec * 1000;
          const beats = timeline.beatFromMs(chartMs);
          rendererRef.current.renderFrame(bundle.chart, beats, 4);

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

        const progress = Math.max(0, Math.min(1, offsetSec / Math.max(0.1, durSec)));
        renderClipForeground(mainCtx, {
          manifest: skinManifest,
          assets: skinAssets,
          width: PREVIEW_W,
          height: PREVIEW_H,
          progress,
          section: item.entry.section,
          theme: data.theme,
          drawStageRing: true,
        });
      }

      const fadeSec = Math.min(data.settings.audioFadeSec ?? 0.6, durSec * 0.25, 0.7);
      if (fadeSec > 0.05) {
        let fadeAlpha = 0;
        if (offsetSec < fadeSec) {
          fadeAlpha = 1 - offsetSec / fadeSec;
        } else if (offsetSec > durSec - fadeSec) {
          fadeAlpha = (offsetSec - (durSec - fadeSec)) / fadeSec;
        }
        if (fadeAlpha > 0.01) {
          mainCtx.save();
          mainCtx.fillStyle = `rgba(0, 0, 0, ${Math.min(1, Math.max(0, fadeAlpha)).toFixed(3)})`;
          mainCtx.fillRect(0, 0, PREVIEW_W, PREVIEW_H);
          mainCtx.restore();
        }
      }
    },
    [data.settings.audioFadeSec, data.theme, skinManifest, skinAssets],
  );

  const drawBackdropRef = useRef(drawBackdropAndConfigureRenderer);
  drawBackdropRef.current = drawBackdropAndConfigureRenderer;
  const drawFrameRef = useRef(drawFrame);
  drawFrameRef.current = drawFrame;

  // Visual-only refresh for mosaic / skin updates (never tears down Web Audio playback!)
  useEffect(() => {
    if (!currentItem) return;
    drawBackdropRef.current(currentItem, currentItem.kind === "song" ? activeCoverRef.current : null);
    if (!isPlaying) {
      const bundle = currentItem.kind === "song" ? activeBundleRef.current : null;
      const timeline = bundle ? new TimingTimeline(bundle.chart.bpm, bundle.chart.bpmEvents) : null;
      const clipWin =
        currentItem.kind === "song" && bundle
          ? selectHighlightWindow(
              bundle.chart,
              currentDurSec,
              currentItem.entry.clipStartSec,
              musicOffsetMsRef.current,
            )
          : null;
      drawFrameRef.current(
        currentItem,
        currentDurSec,
        itemOffsetRef.current,
        bundle,
        timeline,
        clipWin?.startChartMs ?? 0,
      );
    }
  }, [mosaicVersion, skinVersion, skinManifest, skinAssets, currentItem, currentDurSec, isPlaying]);

  useEffect(() => {
    window.__B50_SEQUENCE_DEBUG__ = {
      currentIndex: safeIndex,
      itemId: currentItem?.id ?? "",
      itemKind: currentItem?.kind ?? "",
      isPlaying,
      isPreparing,
      offsetSec: itemOffsetSec,
      audioCurrentTime: liveMusicTimeRef.current,
      audioPlaying: Boolean(musicPlayerRef.current?.isPlaying),
      activeMusicSources: getActiveWebAudioMusicSourceCount(),
      targetMusicStartSec: targetMusicStartRef.current,
      transitionId: transitionIdRef.current,
      totalItems: items.length,
    };
  });

  // Main unified Web Audio transition & playback state machine (strict monotonic transitionId)
  useEffect(() => {
    if (!currentItem) return;

    haltActivePlayback();
    const myTransitionId = transitionIdRef.current;
    const ac = new AbortController();
    transitionAbortRef.current = ac;
    const player = musicPlayerRef.current!;
    const isStillValid = () => !ac.signal.aborted && transitionIdRef.current === myTransitionId;

    const runTransition = async () => {
      const startOffset = Math.max(0, Math.min(currentDurSec - 0.05, itemOffsetRef.current));
      let bundle: ParsedChartBundle | null = null;
      let cover: HTMLImageElement | null = null;
      let audioBuffer: AudioBuffer | null = null;

      if (currentItem.kind === "song") {
        const cachedBuf = getCachedMusicAudioBuffer(currentItem.entry.lxnsMusicId);
        if (!cachedBuf) setIsPreparing(true);
        setLoadingMsg("加载谱面与音频...");
        cover = getCachedCoverImage(currentItem.entry.lxnsMusicId);
        drawBackdropRef.current(currentItem, cover);
        drawFrameRef.current(currentItem, currentDurSec, startOffset, null, null, 0);

        const [loadedBundle, loadedCover, loadedBuf] = await Promise.all([
          loadParsedChartCached(currentItem.entry.lxnsChartId, currentItem.entry.chartIndex),
          loadCoverImageCached(adapter, currentItem.entry.lxnsMusicId, currentItem.entry.musicId),
          loadMusicAudioBuffer(currentItem.entry.lxnsMusicId),
        ]);
        if (!isStillValid()) return;
        bundle = loadedBundle;
        cover = loadedCover;
        audioBuffer = loadedBuf;
        activeBundleRef.current = bundle;
        activeCoverRef.current = cover;
        setLoadingMsg(bundle ? "" : "暂无在线谱面（曲绘降级）");
      } else {
        activeBundleRef.current = null;
        activeCoverRef.current = null;
        targetMusicStartRef.current = 0;
        liveMusicTimeRef.current = 0;
        setLoadingMsg("");
      }

      drawBackdropRef.current(currentItem, cover);

      const clipWin =
        currentItem.kind === "song" && bundle
          ? selectHighlightWindow(
              bundle.chart,
              currentDurSec,
              currentItem.entry.clipStartSec,
              musicOffsetMsRef.current,
            )
          : null;
      const timeline = bundle ? new TimingTimeline(bundle.chart.bpm, bundle.chart.bpmEvents) : null;
      const startChartMs = clipWin?.startChartMs ?? 0;
      const leadInMs = clipWin?.leadInMs ?? 0;
      const firstMs = clipWin?.firstMs ?? 0;
      const musicStartSec =
        currentItem.kind === "song"
          ? clipWin
            ? chartMsToMusicSec(
                clipWin.startChartMs,
                leadInMs,
                firstMs,
                clipWin.musicOffsetMs,
              )
            : currentItem.entry.clipStartSec ?? 0
          : 0;
      targetMusicStartRef.current = musicStartSec;

      drawFrameRef.current(currentItem, currentDurSec, startOffset, bundle, timeline, startChartMs);

      if (!isPlaying) {
        setIsPreparing(false);
        return;
      }

      const baseMusicVol = Math.max(0, Math.min(1, data.settings.musicVolume ?? 0.78));
      const fadeSec = Math.min(data.settings.audioFadeSec ?? 0.6, currentDurSec * 0.25, 0.7);
      let audioStarted = false;
      let activeAudioMgr: AudioManager | null = null;
      let hitSoundsReady = false;

      if (currentItem.kind === "song") {
        const initialChartMs = startChartMs + startOffset * 1000;
        liveChartMsRef.current = initialChartMs;

        if (sfxEnabled) {
          const acquired = acquireSharedAudioManager(data.settings.sfxVolume ?? 0.42, (mgr) => {
            if (!isStillValid()) return;
            activeAudioMgr = mgr;
            hitSoundsReady = true;
            mgr.reset(liveChartMsRef.current, true);
          });
          activeAudioMgr = acquired.mgr;
          hitSoundsReady = acquired.ready;
        }

        if (audioBuffer && isStillValid()) {
          const seekMusicSec = musicStartSec + startOffset;
          liveMusicTimeRef.current = seekMusicSec;
          audioStarted = await player.startAt(audioBuffer, seekMusicSec, {
            volume: baseMusicVol,
            fadeInSec: startOffset < fadeSec ? fadeSec : 0.015,
            fadeOutSec: fadeSec,
            clipDurationSec: Math.max(0.2, currentDurSec - startOffset),
          });
          if (!isStillValid()) {
            player.stop(true);
            return;
          }
        }
      }

      setIsPreparing(false);

      if (currentItem.kind === "song" && sfxEnabled && activeAudioMgr && hitSoundsReady) {
        activeAudioMgr.reset(startChartMs + startOffset * 1000, true);
      }

      const audioCtx = getSharedAudioContext();
      let lastOffset = startOffset;
      const startWall = performance.now() - startOffset * 1000;

      const tick = (now: number) => {
        if (!isStillValid()) return;

        const outputTime = getAudioContextOutputTime(audioCtx);
        let offsetSec: number;

        if (currentItem.kind === "song" && audioStarted && player.isPlaying) {
          if (player.isAudibleAt(outputTime)) {
            const musicSec = player.getMusicTimeSec(outputTime);
            liveMusicTimeRef.current = musicSec;
            const rawChartMs = clipWin
              ? musicSecToChartMs(musicSec, leadInMs, firstMs, clipWin.musicOffsetMs)
              : startChartMs + (musicSec - musicStartSec) * 1000;
            const rawOffset = (rawChartMs - startChartMs) / 1000;
            offsetSec = Math.max(lastOffset, rawOffset);
          } else {
            offsetSec = lastOffset;
          }
        } else {
          offsetSec = Math.max(lastOffset, (now - startWall) / 1000);
          if (currentItem.kind === "song") {
            liveMusicTimeRef.current = musicStartSec + offsetSec;
          }
        }

        if (offsetSec >= currentDurSec) {
          player.stop(true);
          resetSharedAudioManager(undefined);
          if (safeIndex + 1 < items.length) {
            itemOffsetRef.current = 0;
            setItemOffsetSec(0);
            setCurrentIndex(safeIndex + 1);
          } else {
            itemOffsetRef.current = currentDurSec;
            setItemOffsetSec(currentDurSec);
            setIsPlaying(false);
            drawFrameRef.current(currentItem, currentDurSec, currentDurSec, bundle, timeline, startChartMs);
          }
          return;
        }

        const clamped = Math.max(0, offsetSec);
        lastOffset = clamped;
        itemOffsetRef.current = clamped;
        const currentChartMs = startChartMs + clamped * 1000;
        liveChartMsRef.current = currentChartMs;

        setItemOffsetSec(clamped);
        drawFrameRef.current(currentItem, currentDurSec, clamped, bundle, timeline, startChartMs);

        if (
          currentItem.kind === "song" &&
          sfxEnabled &&
          activeAudioMgr &&
          hitSoundsReady &&
          bundle &&
          bundle.preparedEvents.length > 0 &&
          (!audioStarted || player.isAudibleAt(outputTime))
        ) {
          activeAudioMgr.schedule(bundle.preparedEvents, currentChartMs, 1, 1500, outputTime);
        }

        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    };

    void runTransition();

    return () => {
      ac.abort();
      cancelAnimationFrame(rafRef.current);
      player.stop(true);
      resetSharedAudioManager(undefined);
    };
  }, [
    adapter,
    currentItem,
    currentDurSec,
    isPlaying,
    safeIndex,
    items.length,
    sfxEnabled,
    data.settings.musicVolume,
    data.settings.sfxVolume,
    data.settings.audioFadeSec,
    haltActivePlayback,
  ]);

  const handleToggleFullscreen = async () => {
    if (!containerRef.current) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await containerRef.current.requestFullscreen();
      }
    } catch {
      // ignore
    }
  };

  const handleScreenshotPng = () => {
    const canvas = mainCanvasRef.current;
    if (!canvas) return;
    try {
      canvas.toBlob((blob) => {
        if (!blob) {
          setScreenshotHint("截图失败（当前封面可能触发跨域保护）");
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const safeName = (currentItem?.id || "frame").replace(/[^a-zA-Z0-9_-]/g, "_");
        a.href = url;
        a.download = `b50-1080p-${safeName}.png`;
        a.click();
        URL.revokeObjectURL(url);
        setScreenshotHint("已保存 1920×1080 PNG");
        window.setTimeout(() => setScreenshotHint(""), 2500);
      }, "image/png");
    } catch {
      setScreenshotHint("截图受跨域限制");
    }
  };

  const globalElapsedSec = (cumulativeStarts[safeIndex] ?? 0) + Math.min(itemOffsetSec, currentDurSec);

  return (
    <div
      ref={containerRef}
      data-testid="sequence-preview-modal"
      className="fixed inset-0 z-50 flex flex-col gap-2.5 bg-zinc-950 p-3 sm:p-4 text-zinc-100"
    >
      {/* Top Cinema Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-zinc-900 px-2 py-0.5 text-[11px] font-semibold text-zinc-200">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            成片预览 1080p60
          </span>
          <strong
            className="max-w-[340px] truncate text-sm font-semibold text-white"
            data-testid="seq-current-title"
          >
            {currentItem?.label}
          </strong>
          <span className="text-xs text-zinc-400 hidden sm:inline">{currentItem?.subLabel}</span>
          {(isPreparing || loadingMsg) && (
            <span className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300">
              {isPreparing && <Loader2 className="h-3 w-3 animate-spin" />}
              {loadingMsg || "缓冲切换中..."}
            </span>
          )}
          {!isPreparing && !loadingMsg && nextPrefetchState && (
            <span className="hidden md:inline-flex rounded-md border border-white/10 bg-zinc-900/80 px-2 py-0.5 text-[11px] text-zinc-400">
              {nextPrefetchState}
            </span>
          )}
          {screenshotHint && (
            <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-400">
              {screenshotHint}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant={quickMode ? "default" : "secondary"}
            size="sm"
            onClick={() => {
              itemOffsetRef.current = 0;
              setItemOffsetSec(0);
              setQuickMode((v) => !v);
            }}
            data-testid="seq-quick-mode-btn"
          >
            <FastForward className="h-3.5 w-3.5" />
            {quickMode ? "快速速览 (4s/首)" : `完整时长 (${data.settings.clipDurationSec}s/首)`}
          </Button>
          <Button variant="secondary" size="sm" onClick={handleScreenshotPng}>
            <Camera className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">截图 PNG</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={handleToggleFullscreen}>
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{isFullscreen ? "退出全屏" : "全屏"}</span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              haltActivePlayback();
              onClose();
            }}
            data-testid="seq-close-btn"
            aria-label="关闭预览"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Center 16:9 1920x1080 Stage */}
      <div className="flex flex-1 min-h-0 items-center justify-center overflow-hidden">
        <canvas
          ref={mainCanvasRef}
          width={PREVIEW_W}
          height={PREVIEW_H}
          className="max-h-full max-w-full aspect-video rounded-xl border border-white/15 bg-black shadow-2xl cursor-pointer"
          onClick={() => setIsPlaying((p) => !p)}
        />
      </div>

      {/* Bottom Transport & Scrubbable Sequence Bar */}
      <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-zinc-900/95 px-3.5 py-2.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              disabled={safeIndex <= 0}
              onClick={() => jumpToIndex(safeIndex - 1)}
              data-testid="seq-prev-btn"
            >
              <SkipBack className="h-3.5 w-3.5" />
              上一首
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={() => {
                if (!isPlaying && safeIndex === items.length - 1 && itemOffsetSec >= currentDurSec - 0.05) {
                  jumpToIndex(0, true);
                } else {
                  setIsPlaying((p) => !p);
                }
              }}
              data-testid="seq-play-btn"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {isPlaying ? "暂停" : "播放"}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={safeIndex >= items.length - 1}
              onClick={() => jumpToIndex(safeIndex + 1)}
              data-testid="seq-next-btn"
            >
              下一首
              <SkipForward className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant={sfxEnabled ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setSfxEnabled((v) => !v)}
            >
              {sfxEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">打击音 {sfxEnabled ? "开" : "关"}</span>
            </Button>
          </div>

          <div
            className="flex items-center gap-2.5 rounded-md bg-zinc-950 border border-white/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-zinc-200 tabular-nums"
            data-testid="seq-readout"
          >
            <span>
              {safeIndex + 1} / {items.length}
            </span>
            <span>
              本段 {itemOffsetSec.toFixed(1)}s / {currentDurSec.toFixed(1)}s
            </span>
            <span>
              总计 {formatClock(globalElapsedSec)} / {formatClock(totalDurationSec)}
            </span>
          </div>
        </div>

        <div
          className="flex h-4 w-full items-stretch gap-[2px] rounded-md border border-white/10 bg-zinc-950 p-[2px]"
          data-testid="seq-timeline"
        >
          {items.map((it, idx) => {
            const dur = itemDurations[idx] ?? 1;
            const widthPct = (dur / Math.max(0.1, totalDurationSec)) * 100;
            const isActive = idx === safeIndex;
            const isPast = idx < safeIndex;
            const fillColor =
              it.kind === "song"
                ? it.entry.section === "b15"
                  ? "bg-sky-400"
                  : "bg-pink-400"
                : it.kind === "ed-slide"
                  ? "bg-violet-400"
                  : "bg-amber-400";
            const fillPct = isPast
              ? 100
              : isActive
                ? Math.max(0, Math.min(100, (itemOffsetSec / Math.max(0.1, dur)) * 100))
                : 0;

            return (
              <button
                key={it.id}
                type="button"
                data-testid={`seq-seg-${idx}`}
                className={`relative min-w-[3px] overflow-hidden rounded-[2px] bg-zinc-800 cursor-pointer transition-transform hover:scale-y-125 ${
                  isActive ? "ring-1 ring-white z-10" : ""
                }`}
                style={{ width: `${widthPct}%` }}
                title={`${idx + 1}. ${it.label} (${dur.toFixed(1)}s)`}
                onClick={() => jumpToIndex(idx, true)}
              >
                <span className={`block h-full ${fillColor}`} style={{ width: `${fillPct}%` }} />
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
          <span className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-[2px] bg-amber-400" /> OP
            </span>
            <span className="inline-flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-[2px] bg-pink-400" /> OLD B35
            </span>
            <span className="inline-flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-[2px] bg-sky-400" /> NEW B15
            </span>
            <span className="inline-flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-[2px] bg-violet-400" /> ED
            </span>
          </span>
          <span className="hidden sm:inline">
            Web Audio 硬件时钟同步 / 点击任意分段秒跳 / Space 暂停播放 / ← → 切歌
          </span>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  FastForward,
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
import {
  ANSWER_SOUND_BASE_OFFSET_MS,
  AudioManager,
  MainRenderer,
  TimingTimeline,
} from "@engine";
import { selectHighlightWindow } from "@shared-highlight";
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
  getCachedCoverImage,
  getMusicAudioUrl,
  loadCoverImageCached,
  loadParsedChartCached,
  type ParsedChartBundle,
} from "../preview-cache";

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

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const preloadAudioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioMgrRef = useRef<AudioManager | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [quickMode, setQuickMode] = useState(false);
  const [sfxEnabled, setSfxEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [itemOffsetSec, setItemOffsetSec] = useState(0);
  const [loadingMsg, setLoadingMsg] = useState("准备成片预览...");
  const [nextPrefetchState, setNextPrefetchState] = useState<string>("");
  const [screenshotHint, setScreenshotHint] = useState("");
  const [mosaicVersion, setMosaicVersion] = useState(0);

  const mosaicCoversRef = useRef<Map<number, SkinDrawableImage>>(new Map());
  const activeBundleRef = useRef<ParsedChartBundle | null>(null);
  const activeCoverRef = useRef<HTMLImageElement | null>(null);

  // Build exact final video sequence: OP -> B35 (#35..#1) -> B15 (#15..#1) -> ED
  const items = useMemo<SequenceItem[]>(() => {
    const list: SequenceItem[] = [];
    const opSlides = data.opSlides ?? [];
    if (opSlides.length > 0) {
      opSlides.forEach((slide, i) => {
        list.push({
          id: `op_${i}`,
          kind: "op-slide",
          label: `OP #${i + 1} · ${slide.title || "片头"}`,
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
        label: `OP · ${data.user.displayName} B50 总览`,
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
        label: `${p.entry.section.toUpperCase()} #${p.entry.rank} · ${p.entry.title}`,
        subLabel: `${p.entry.score} · Rating ${p.entry.rating}`,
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
        label: `ED #${i + 1} · ${slide.title || "片尾"}`,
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

  // Track fullscreen changes
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // Keyboard shortcuts (Space, Left, Right, Escape)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) {
        onClose();
      } else if (e.key === " ") {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === "ArrowRight") {
        setCurrentIndex((i) => Math.min(items.length - 1, i + 1));
        setItemOffsetSec(0);
      } else if (e.key === "ArrowLeft") {
        setCurrentIndex((i) => Math.max(0, i - 1));
        setItemOffsetSec(0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [items.length, onClose]);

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

  // Lookahead preloader for item[safeIndex + 1]
  useEffect(() => {
    const nextItem = items[safeIndex + 1];
    if (!nextItem || nextItem.kind !== "song") {
      setNextPrefetchState("");
      return;
    }
    let cancelled = false;
    setNextPrefetchState(`预加载下一首：${nextItem.entry.title}...`);

    // Warm next MP3 via hidden preload audio element
    if (preloadAudioElRef.current) {
      const nextUrl = getMusicAudioUrl(nextItem.entry.lxnsMusicId);
      if (preloadAudioElRef.current.src !== nextUrl) {
        preloadAudioElRef.current.src = nextUrl;
        preloadAudioElRef.current.load();
      }
    }

    Promise.all([
      loadParsedChartCached(nextItem.entry.lxnsChartId, nextItem.entry.chartIndex),
      loadCoverImageCached(adapter, nextItem.entry.lxnsMusicId, nextItem.entry.musicId),
    ]).then(() => {
      if (!cancelled) {
        setNextPrefetchState(`下一首已就绪：${nextItem.entry.title}`);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [adapter, items, safeIndex]);

  // Render static backdrop whenever item, cover, or skin changes
  const [assetReadyTick, setAssetReadyTick] = useState(0);

  useEffect(() => {
    if (!currentItem) return;
    let cancelled = false;

    if (currentItem.kind !== "song") {
      activeBundleRef.current = null;
      activeCoverRef.current = null;
      setLoadingMsg("");
      setAssetReadyTick((v) => v + 1);
      return;
    }

    const cachedCover = getCachedCoverImage(currentItem.entry.lxnsMusicId);
    activeCoverRef.current = cachedCover;
    setLoadingMsg("加载谱面与音频中...");

    Promise.all([
      loadParsedChartCached(currentItem.entry.lxnsChartId, currentItem.entry.chartIndex),
      loadCoverImageCached(adapter, currentItem.entry.lxnsMusicId, currentItem.entry.musicId),
    ]).then(([bundle, cover]) => {
      if (cancelled) return;
      activeBundleRef.current = bundle;
      activeCoverRef.current = cover;
      setLoadingMsg(bundle ? "" : "暂无在线谱面（曲绘降级展示）");
      setAssetReadyTick((v) => v + 1);
    });

    return () => {
      cancelled = true;
    };
  }, [adapter, currentItem]);

  // Rebuild cached 1920x1080 static backdrop canvas
  useEffect(() => {
    if (!currentItem) return;
    if (!bgCanvasRef.current) {
      bgCanvasRef.current = document.createElement("canvas");
      bgCanvasRef.current.width = PREVIEW_W;
      bgCanvasRef.current.height = PREVIEW_H;
    }
    const bgCtx = bgCanvasRef.current.getContext("2d");
    if (!bgCtx) return;

    if (currentItem.kind !== "song") {
      renderSlideFrame(bgCtx, {
        data,
        width: PREVIEW_W,
        height: PREVIEW_H,
        manifest: skinManifest,
        assets: skinAssets,
        covers: currentItem.kind === "op-default" ? mosaicCoversRef.current : null,
        slide: currentItem.slide,
        kind: currentItem.slideKind,
      });
      return;
    }

    renderClipBackdrop(bgCtx, {
      entry: currentItem.entry,
      user: data.user,
      orderIndex: currentItem.orderIndex,
      totalCount: currentItem.totalSongs,
      coverImg: activeCoverRef.current,
      width: PREVIEW_W,
      height: PREVIEW_H,
      manifest: skinManifest,
      assets: skinAssets,
      theme: data.theme,
    });
  }, [currentItem, data, skinManifest, skinAssets, skinVersion, assetReadyTick, mosaicVersion]);

  // Configure MainRenderer for active song
  useEffect(() => {
    if (!currentItem || currentItem.kind !== "song") return;
    const m = getSkinStageMetrics(
      skinManifest,
      PREVIEW_W,
      PREVIEW_H,
      currentItem.entry.section,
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
    r.setHiSpeed(currentItem.entry.hiSpeed ?? data.settings.hiSpeed);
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
  }, [currentItem, data.settings, data.theme, skinManifest, skinVersion]);

  // Draw one frame at offsetSec inside currentItem (with smooth head/tail fade)
  const drawFrame = (
    offsetSec: number,
    timeline: TimingTimeline | null,
    startChartMs: number,
  ) => {
    const mainCtx = mainCanvasRef.current?.getContext("2d");
    const bgCanvas = bgCanvasRef.current;
    if (!mainCtx || !bgCanvas || !currentItem) return;

    mainCtx.drawImage(bgCanvas, 0, 0);

    if (currentItem.kind === "song") {
      const m = getSkinStageMetrics(
        skinManifest,
        PREVIEW_W,
        PREVIEW_H,
        currentItem.entry.section,
        data.theme,
      );
      const bundle = activeBundleRef.current;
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

      const progress = Math.max(0, Math.min(1, offsetSec / Math.max(0.1, currentDurSec)));
      renderClipForeground(mainCtx, {
        manifest: skinManifest,
        assets: skinAssets,
        width: PREVIEW_W,
        height: PREVIEW_H,
        progress,
        section: currentItem.entry.section,
        theme: data.theme,
        drawStageRing: true,
      });
    }

    // Smooth visual fade-in / fade-out transition
    const fadeSec = Math.min(data.settings.audioFadeSec ?? 0.6, currentDurSec * 0.25, 0.7);
    if (fadeSec > 0.05) {
      let fadeAlpha = 0;
      if (offsetSec < fadeSec) {
        fadeAlpha = 1 - offsetSec / fadeSec;
      } else if (offsetSec > currentDurSec - fadeSec) {
        fadeAlpha = (offsetSec - (currentDurSec - fadeSec)) / fadeSec;
      }
      if (fadeAlpha > 0.01) {
        mainCtx.save();
        mainCtx.fillStyle = `rgba(0, 0, 0, ${Math.min(1, Math.max(0, fadeAlpha)).toFixed(3)})`;
        mainCtx.fillRect(0, 0, PREVIEW_W, PREVIEW_H);
        mainCtx.restore();
      }
    }
  };

  // Playback loop
  useEffect(() => {
    if (!currentItem) return;

    const bundle = currentItem.kind === "song" ? activeBundleRef.current : null;
    const clipWin =
      currentItem.kind === "song" && bundle
        ? selectHighlightWindow(bundle.chart, currentDurSec, currentItem.entry.clipStartSec)
        : null;
    const timeline = bundle ? new TimingTimeline(bundle.chart.bpm, bundle.chart.bpmEvents) : null;
    const startChartMs = clipWin?.startChartMs ?? 0;
    const musicStartSec =
      clipWin?.musicStartSec ?? (currentItem.kind === "song" ? currentItem.entry.clipStartSec ?? 0 : 0);

    if (!isPlaying) {
      drawFrame(itemOffsetSec, timeline, startChartMs);
      audioElRef.current?.pause();
      audioMgrRef.current?.reset(undefined, true);
      return;
    }

    let disposed = false;
    let rafId = 0;
    const startWall = performance.now() - itemOffsetSec * 1000;
    const audioEl = audioElRef.current;
    const baseMusicVol = Math.max(0, Math.min(1, data.settings.musicVolume ?? 0.78));
    const fadeSec = Math.min(data.settings.audioFadeSec ?? 0.6, currentDurSec * 0.25, 0.7);

    const startAudio = async () => {
      if (currentItem.kind !== "song") {
        audioEl?.pause();
        audioMgrRef.current?.reset(undefined, true);
        return;
      }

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
            initialVolume: (data.settings.sfxVolume ?? 0.42) * 0.65,
            initialTimingOffset: ANSWER_SOUND_BASE_OFFSET_MS,
          });
          await mgr.init();
          mgr.setEnabled(true);
          mgr.setJudgeVolume((data.settings.sfxVolume ?? 0.42) * 0.9);
          audioMgrRef.current = mgr;
        } else {
          audioMgrRef.current.setEnabled(true);
          audioMgrRef.current.setVolume((data.settings.sfxVolume ?? 0.42) * 0.65);
          audioMgrRef.current.setJudgeVolume((data.settings.sfxVolume ?? 0.42) * 0.9);
        }
        audioMgrRef.current.reset(startChartMs + itemOffsetSec * 1000, true);
      }

      if (audioEl && !disposed) {
        const targetSrc = getMusicAudioUrl(currentItem.entry.lxnsMusicId);
        if (audioEl.src !== targetSrc) {
          audioEl.src = targetSrc;
        }
        audioEl.volume = fadeSec > 0.05 && itemOffsetSec < fadeSec ? 0.05 : baseMusicVol;
        const targetSec = Math.max(0, musicStartSec + itemOffsetSec);
        try {
          if (Math.abs(audioEl.currentTime - targetSec) > 0.2) {
            audioEl.currentTime = targetSec;
          }
          await audioEl.play();
        } catch {
          // Visual playback continues smoothly if browser blocks audio
        }
      }
    };

    void startAudio();

    const tick = (now: number) => {
      if (disposed) return;

      let offsetSec: number;
      if (
        currentItem.kind === "song" &&
        audioEl &&
        !audioEl.paused &&
        Number.isFinite(audioEl.currentTime) &&
        audioEl.currentTime >= musicStartSec - 0.1
      ) {
        offsetSec = audioEl.currentTime - musicStartSec;
      } else {
        offsetSec = (now - startWall) / 1000;
      }

      if (offsetSec >= currentDurSec) {
        audioEl?.pause();
        audioMgrRef.current?.reset(undefined, true);
        if (safeIndex + 1 < items.length) {
          setCurrentIndex(safeIndex + 1);
          setItemOffsetSec(0);
        } else {
          setIsPlaying(false);
          setItemOffsetSec(currentDurSec);
          drawFrame(currentDurSec, timeline, startChartMs);
        }
        return;
      }

      const clamped = Math.max(0, offsetSec);

      // Smooth audio fade envelope
      if (currentItem.kind === "song" && audioEl && !audioEl.paused && fadeSec > 0.05) {
        let gain = 1;
        if (clamped < fadeSec) gain = clamped / fadeSec;
        else if (clamped > currentDurSec - fadeSec) gain = (currentDurSec - clamped) / fadeSec;
        audioEl.volume = Math.max(0, Math.min(1, baseMusicVol * Math.max(0, Math.min(1, gain))));
      }

      setItemOffsetSec(clamped);
      drawFrame(clamped, timeline, startChartMs);

      if (
        currentItem.kind === "song" &&
        sfxEnabled &&
        audioMgrRef.current &&
        bundle &&
        bundle.preparedEvents.length > 0
      ) {
        audioMgrRef.current.schedule(bundle.preparedEvents, startChartMs + clamped * 1000, 1);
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
    safeIndex,
    currentDurSec,
    sfxEnabled,
    assetReadyTick,
    skinVersion,
    mosaicVersion,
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
      // ignore unsupported fullscreen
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
        setScreenshotHint("已保存 1920×1080 PNG 截图");
        window.setTimeout(() => setScreenshotHint(""), 2500);
      }, "image/png");
    } catch {
      setScreenshotHint("截图受跨域限制，请确认封面经代理加载");
    }
  };

  const globalElapsedSec = (cumulativeStarts[safeIndex] ?? 0) + Math.min(itemOffsetSec, currentDurSec);

  return (
    <div className="cinema-backdrop" ref={containerRef}>
      <audio ref={audioElRef} preload="auto" crossOrigin="anonymous" />
      <audio ref={preloadAudioElRef} preload="auto" crossOrigin="anonymous" />

      {/* Top Cinema Header */}
      <div className="cinema-header">
        <div className="cinema-title-group">
          <span className="brand-pill">纯前端成片预览 · 1080p60</span>
          <strong className="cinema-now-title">{currentItem?.label}</strong>
          <span className="cinema-now-sub">{currentItem?.subLabel}</span>
          {loadingMsg && <span className="cinema-status-chip">{loadingMsg}</span>}
          {!loadingMsg && nextPrefetchState && (
            <span className="cinema-status-chip">{nextPrefetchState}</span>
          )}
          {screenshotHint && (
            <span className="cinema-status-chip" style={{ color: "#4ade80" }}>
              {screenshotHint}
            </span>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            className={`btn btn-sm ${quickMode ? "btn-accent" : ""}`}
            onClick={() => {
              setQuickMode((v) => !v);
              setItemOffsetSec(0);
            }}
            title="切换完整时长与 4 秒/首快速速览"
          >
            <FastForward size={13} />
            {quickMode ? "快速速览 (4s/首)" : `完整时长 (${data.settings.clipDurationSec}s/首)`}
          </button>
          <button className="btn btn-sm" onClick={handleScreenshotPng} title="下载当前 1920×1080 帧截图">
            <Camera size={13} />
            截图 PNG
          </button>
          <button className="btn btn-sm" onClick={handleToggleFullscreen} title="切换全屏">
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            {isFullscreen ? "退出全屏" : "全屏"}
          </button>
          <button className="btn btn-ghost btn-icon" onClick={onClose} title="关闭预览 (Esc)">
            <X size={18} />
          </button>
        </div>
      </div>

      {/* Center 16:9 1920x1080 Stage */}
      <div className="cinema-stage-wrap">
        <canvas
          ref={mainCanvasRef}
          width={PREVIEW_W}
          height={PREVIEW_H}
          className="cinema-canvas"
          onClick={() => setIsPlaying((p) => !p)}
        />
      </div>

      {/* Bottom Transport & Scrubbable Sequence Timeline */}
      <div className="cinema-controls">
        <div className="cinema-transport-row">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              className="btn btn-sm"
              disabled={safeIndex <= 0}
              onClick={() => {
                setCurrentIndex((i) => Math.max(0, i - 1));
                setItemOffsetSec(0);
              }}
              title="上一片段 (←)"
            >
              <SkipBack size={14} />
              上一首
            </button>
            <button
              className="btn btn-primary"
              onClick={() => {
                if (!isPlaying && safeIndex === items.length - 1 && itemOffsetSec >= currentDurSec - 0.05) {
                  setCurrentIndex(0);
                  setItemOffsetSec(0);
                }
                setIsPlaying((p) => !p);
              }}
              title="播放 / 暂停 (Space)"
            >
              {isPlaying ? <Pause size={14} /> : <Play size={14} />}
              {isPlaying ? "暂停" : "播放"}
            </button>
            <button
              className="btn btn-sm"
              disabled={safeIndex >= items.length - 1}
              onClick={() => {
                setCurrentIndex((i) => Math.min(items.length - 1, i + 1));
                setItemOffsetSec(0);
              }}
              title="下一片段 (→)"
            >
              下一首
              <SkipForward size={14} />
            </button>
            <button
              className={`btn btn-sm ${sfxEnabled ? "" : "btn-ghost"}`}
              onClick={() => setSfxEnabled((v) => !v)}
            >
              {sfxEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              打击音 {sfxEnabled ? "开" : "关"}
            </button>
          </div>

          <div className="time-readout">
            片段 {safeIndex + 1} / {items.length} · 本段 {itemOffsetSec.toFixed(1)}s /{" "}
            {currentDurSec.toFixed(1)}s · 总计 {formatClock(globalElapsedSec)} /{" "}
            {formatClock(totalDurationSec)}
          </div>
        </div>

        {/* Scrubbable Multi-Segment Sequence Bar */}
        <div className="cinema-timeline-bar" title="点击任意片段直接跳转">
          {items.map((it, idx) => {
            const dur = itemDurations[idx] ?? 1;
            const widthPct = (dur / Math.max(0.1, totalDurationSec)) * 100;
            const isActive = idx === safeIndex;
            const isPast = idx < safeIndex;
            const segType =
              it.kind === "song"
                ? it.entry.section === "b15"
                  ? "seg-b15"
                  : "seg-b35"
                : it.kind === "ed-slide"
                  ? "seg-ed"
                  : "seg-op";
            const fillPct = isPast
              ? 100
              : isActive
                ? Math.max(0, Math.min(100, (itemOffsetSec / Math.max(0.1, dur)) * 100))
                : 0;

            return (
              <button
                key={it.id}
                type="button"
                className={`cinema-seg ${segType} ${isActive ? "active" : ""}`}
                style={{ width: `${widthPct}%` }}
                title={`${idx + 1}. ${it.label} (${dur.toFixed(1)}s)`}
                onClick={() => {
                  setCurrentIndex(idx);
                  setItemOffsetSec(0);
                  setIsPlaying(true);
                }}
              >
                <span className="cinema-seg-fill" style={{ width: `${fillPct}%` }} />
              </button>
            );
          })}
        </div>

        <div className="cinema-legend-row">
          <span>
            <i className="legend-dot seg-op" /> OP 片头
            <i className="legend-dot seg-b35" style={{ marginLeft: 12 }} /> OLD B35
            <i className="legend-dot seg-b15" style={{ marginLeft: 12 }} /> NEW B15
            <i className="legend-dot seg-ed" style={{ marginLeft: 12 }} /> ED 片尾
          </span>
          <span>点击任意分段秒跳 · Space 暂停/继续 · ←/→ 切歌 · 零服务器纯浏览器 60fps 渲染</span>
        </div>
      </div>
    </div>
  );
}

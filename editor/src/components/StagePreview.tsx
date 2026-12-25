import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw, Sparkles, Volume2, VolumeX } from "lucide-react";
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

const chartCache = new Map<number, string>();

async function loadSimaiCached(chartId: number): Promise<string | null> {
  if (chartCache.has(chartId)) return chartCache.get(chartId)!;
  try {
    const res = await fetch(`https://assets2.lxns.net/maimai/chart/${chartId}.txt`);
    if (!res.ok) return null;
    const text = await res.text();
    chartCache.set(chartId, text);
    return text;
  } catch {
    return null;
  }
}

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

    // Load jacket image via CORS-safe BFF / Desktop cover proxy with direct CDN fallbacks
    const coverCandidates: Array<{ url: string; cors: boolean }> = [
      { url: adapter.getCoverUrl(activeEntry.lxnsMusicId), cors: true },
      { url: `https://assets.lxns.net/maimai/jacket/${activeEntry.lxnsMusicId}.png`, cors: false },
      { url: `https://www.diving-fish.com/covers/${activeEntry.musicId.padStart(5, "0")}.png`, cors: false },
    ];
    let candidateIdx = 0;

    const tryNextCover = () => {
      if (cancelled || candidateIdx >= coverCandidates.length) return;
      const cand = coverCandidates[candidateIdx++];
      const img = new Image();
      if (cand.cors) img.crossOrigin = "anonymous";
      img.onload = () => {
        if (!cancelled) {
          coverImgRef.current = img;
          setCoverVersion((v) => v + 1);
        }
      };
      img.onerror = () => {
        tryNextCover();
      };
      img.src = cand.url;
    };
    tryNextCover();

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

  // Re-draw static preview frame when paused & parameters change
  useEffect(() => {
    if (!isPlaying) {
      drawFrameAt(playOffsetSec);
    }
  });

  // 4. Playback loop (synced to <audio> element + optional AudioManager hit sounds)
  useEffect(() => {
    if (!isPlaying || !activeEntry || !clipWindow || previewSlide) return;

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
    activeEntry?.lxnsChartId,
    clipWindow?.startChartMs,
    clipDurationSec,
    sfxEnabled,
    previewSlide,
    skinManifest,
    skinAssets,
    skinVersion,
  ]);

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
            src={`https://assets2.lxns.net/maimai/music/${activeEntry.lxnsMusicId}.mp3`}
          />

          <div className="timeline-panel">
            <div className="transport-row">
              <div className="transport-left">
                <button
                  className="btn btn-primary"
                  onClick={() => setIsPlaying((p) => !p)}
                  title="播放 / 暂停当前片段预览"
                >
                  {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                  {isPlaying ? "暂停预览" : "播放片段"}
                </button>
                <button
                  className="btn"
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
                  onClick={() => setSfxEnabled((v) => !v)}
                  title="开关打击音预览"
                >
                  {sfxEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                  打击音 {sfxEnabled ? "开" : "关"}
                </button>
              </div>

              <div className="transport-right">
                <span className="time-readout">
                  {clipStartAudioSec.toFixed(1)}s → {(clipStartAudioSec + clipDurationSec).toFixed(1)}s (
                  {playOffsetSec.toFixed(1)}s / {clipDurationSec}s)
                </span>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    onChangeClipStart(undefined);
                    setPlayOffsetSec(0);
                  }}
                  disabled={activeEntry.clipStartSec === undefined}
                  title="恢复按 Note 密度自动选择的高潮起点"
                >
                  <Sparkles size={12} />
                  自动高潮
                </button>
              </div>
            </div>

            <div
              ref={waveformRef}
              className="waveform-box"
              onMouseDown={(e) => {
                draggingRef.current = true;
                applyWaveformPointer(e.clientX);
              }}
              onMouseMove={(e) => {
                if (draggingRef.current) applyWaveformPointer(e.clientX);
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

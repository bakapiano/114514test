import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Download,
  Eye,
  EyeOff,
  Film,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
import {
  DEFAULT_SETTINGS,
  DEFAULT_THEME,
  buildPlaybackOrder,
  type B50Data,
  type B50Entry,
  type MirrorModeOption,
  type SlideCardConfig,
  type ThemePresetId,
} from "@shared-types";
import { ExportModal } from "./components/ExportModal";
import { ImportModal } from "./components/ImportModal";
import { StagePreview } from "./components/StagePreview";
import { importFromUrl, normalizeB50Json } from "./importers";

const DRAFT_STORAGE_KEY = "msh_b50_video_studio_draft_v2";

type LeftTab = "all" | "b35" | "b15" | "oped";
type RightTab = "song" | "oped" | "theme" | "engine";

export default function App() {
  const [data, setData] = useState<B50Data | null>(null);
  const [leftTab, setLeftTab] = useState<LeftTab>("all");
  const [rightTab, setRightTab] = useState<RightTab>("song");
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [previewSlideTarget, setPreviewSlideTarget] = useState<{
    kind: "op" | "ed";
    index: number;
  } | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [saveStatus, setSaveStatus] = useState("加载中...");

  const loadSampleData = async () => {
    const sampleUrl = `${import.meta.env.BASE_URL.replace(/\/+$/, "")}/sample-b50.json`;
    const res = await fetch(sampleUrl);
    const normalized = normalizeB50Json(await res.json());
    setData(normalized);
    setSaveStatus("已加载演示数据 (bakapiano · 16322)");
  };

  // Boot: check ?importUrl= first, then localStorage draft, else bundled sample B50
  useEffect(() => {
    const boot = async () => {
      const params = new URLSearchParams(window.location.search);
      const urlParam = params.get("importUrl");
      if (urlParam) {
        try {
          const imported = await importFromUrl(urlParam);
          setData(imported);
          setSaveStatus("已从 URL 自动导入");
          return;
        } catch {
          // fallback below
        }
      }

      const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (saved) {
        try {
          setData(normalizeB50Json(JSON.parse(saved)));
          setSaveStatus("已恢复本地草稿");
          return;
        } catch {
          // ignore corrupted draft
        }
      }

      await loadSampleData();
    };
    void boot();
  }, []);

  // Auto-save to localStorage
  useEffect(() => {
    if (!data) return;
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(data));
      setSaveStatus(`已自动保存草稿 · ${new Date().toLocaleTimeString()}`);
    } catch {
      setSaveStatus("本地存储空间不足");
    }
  }, [data]);

  const entryKey = (e: B50Entry) => `${e.section}_${e.musicId}_${e.chartIndex}`;

  const playbackItems = useMemo(() => (data ? buildPlaybackOrder(data) : []), [data]);

  const allEntriesInOrder = useMemo(() => {
    if (!data) return [];
    const b35 = [...data.b35].sort((a, b) => b.rank - a.rank);
    const b15 = [...data.b15].sort((a, b) => b.rank - a.rank);
    return [...b35, ...b15];
  }, [data]);

  const filteredList = useMemo(() => {
    if (leftTab === "b35") return allEntriesInOrder.filter((e) => e.section === "b35");
    if (leftTab === "b15") return allEntriesInOrder.filter((e) => e.section === "b15");
    return allEntriesInOrder;
  }, [allEntriesInOrder, leftTab]);

  // Select default entry (B15 #1 finale) on first load
  useEffect(() => {
    if (!data || selectedKey) return;
    const first = data.b15[0] ?? data.b35[0];
    if (first) setSelectedKey(entryKey(first));
  }, [data, selectedKey]);

  const activeEntry = useMemo(() => {
    return allEntriesInOrder.find((e) => entryKey(e) === selectedKey) ?? allEntriesInOrder[allEntriesInOrder.length - 1] ?? null;
  }, [allEntriesInOrder, selectedKey]);

  const activePlayback = useMemo(() => {
    if (!activeEntry) return null;
    return playbackItems.find((p) => entryKey(p.entry) === entryKey(activeEntry)) ?? null;
  }, [activeEntry, playbackItems]);

  const updateEntry = (target: B50Entry, patch: Partial<B50Entry>) => {
    setData((prev) => {
      if (!prev) return prev;
      const listKey = target.section;
      const updated = prev[listKey].map((item) =>
        entryKey(item) === entryKey(target) ? { ...item, ...patch } : item,
      );
      return { ...prev, [listKey]: updated };
    });
  };

  const moveEntryRank = (target: B50Entry, delta: -1 | 1) => {
    setData((prev) => {
      if (!prev) return prev;
      const list = [...prev[target.section]].sort((a, b) => a.rank - b.rank);
      const idx = list.findIndex((i) => entryKey(i) === entryKey(target));
      const swapIdx = idx + delta;
      if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return prev;
      const tmpRank = list[idx].rank;
      list[idx] = { ...list[idx], rank: list[swapIdx].rank };
      list[swapIdx] = { ...list[swapIdx], rank: tmpRank };
      return { ...prev, [target.section]: list.sort((a, b) => a.rank - b.rank) };
    });
  };

  const updateSlides = (kind: "op" | "ed", next: SlideCardConfig[]) => {
    setData((prev) => {
      if (!prev) return prev;
      return kind === "op" ? { ...prev, opSlides: next } : { ...prev, edSlides: next };
    });
  };

  if (!data) {
    return (
      <div className="studio-shell" style={{ alignItems: "center", justifyContent: "center" }}>
        正在初始化 maimai DX B50 Video Studio...
      </div>
    );
  }

  const theme = { ...DEFAULT_THEME, ...(data.theme ?? {}) };
  const settings = { ...DEFAULT_SETTINGS, ...data.settings };
  const activeSlidePreview = previewSlideTarget
    ? {
        kind: previewSlideTarget.kind,
        slide:
          previewSlideTarget.index < 0
            ? null
            : (previewSlideTarget.kind === "op" ? data.opSlides : data.edSlides)?.[
                previewSlideTarget.index
              ] ?? null,
      }
    : null;

  return (
    <div className="studio-shell">
      {/* Top Studio Header */}
      <header className="studio-header">
        <div className="brand-group">
          <div className="brand-logo">
            <Film size={18} color="#38bdf8" />
            <span>maimai B50 Video Studio</span>
            <span className="brand-pill">Preview</span>
          </div>
          <div className="player-chip">
            <strong>{data.user.displayName}</strong>
            <span className="player-rating">Rating {data.user.rating}</span>
            <span style={{ color: "var(--text-dim)" }}>
              (B35 {data.user.b35Sum} + B15 {data.user.b15Sum} · {playbackItems.length} 首)
            </span>
          </div>
        </div>

        <div className="header-actions">
          <span className="save-badge">{saveStatus}</span>
          <button
            className="btn"
            onClick={() => {
              localStorage.removeItem(DRAFT_STORAGE_KEY);
              void loadSampleData();
            }}
            title="重置为内置演示数据"
          >
            <RotateCcw size={13} />
            重置
          </button>
          <button className="btn" onClick={() => setShowImport(true)}>
            <Upload size={13} />
            导入 B50
          </button>
          <button className="btn btn-primary" onClick={() => setShowExport(true)}>
            <Download size={13} />
            导出 / 云渲染
          </button>
        </div>
      </header>

      {/* Main 3-Column Studio */}
      <div className="studio-body">
        {/* Left Sidebar: Playlist & OP/ED selector */}
        <aside className="sidebar-left">
          <div className="filter-tabs">
            {(
              [
                ["all", `全部(${allEntriesInOrder.length})`],
                ["b35", `B35(${data.b35.length})`],
                ["b15", `B15(${data.b15.length})`],
                ["oped", "片头片尾"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                className={`tab-btn ${leftTab === id ? "active" : ""}`}
                onClick={() => setLeftTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="song-list">
            {leftTab === "oped" ? (
              <>
                <div
                  className={`song-item ${previewSlideTarget?.kind === "op" && previewSlideTarget.index === -1 ? "selected" : ""}`}
                  onClick={() => {
                    setPreviewSlideTarget({ kind: "op", index: -1 });
                    setRightTab("oped");
                  }}
                >
                  <div className="song-meta">
                    <div className="song-title">默认开场总览卡片</div>
                    <div className="song-sub">50 曲绘墙 · 玩家名 · Rating {data.user.rating}</div>
                  </div>
                </div>
                {(data.opSlides ?? []).map((s, i) => (
                  <div
                    key={`op_${i}`}
                    className={`song-item ${previewSlideTarget?.kind === "op" && previewSlideTarget.index === i ? "selected" : ""}`}
                    onClick={() => {
                      setPreviewSlideTarget({ kind: "op", index: i });
                      setRightTab("oped");
                    }}
                  >
                    <div className="song-meta">
                      <div className="song-title">OP #{i + 1} · {s.title || "未命名"}</div>
                      <div className="song-sub">{s.durationSec}s</div>
                    </div>
                  </div>
                ))}
                {(data.edSlides ?? []).map((s, i) => (
                  <div
                    key={`ed_${i}`}
                    className={`song-item ${previewSlideTarget?.kind === "ed" && previewSlideTarget.index === i ? "selected" : ""}`}
                    onClick={() => {
                      setPreviewSlideTarget({ kind: "ed", index: i });
                      setRightTab("oped");
                    }}
                  >
                    <div className="song-meta">
                      <div className="song-title">ED #{i + 1} · {s.title || "未命名"}</div>
                      <div className="song-sub">{s.durationSec}s</div>
                    </div>
                  </div>
                ))}
              </>
            ) : (
              filteredList.map((entry) => {
                const k = entryKey(entry);
                const isSelected = !previewSlideTarget && activeEntry && entryKey(activeEntry) === k;
                return (
                  <div
                    key={k}
                    className={`song-item ${isSelected ? "selected" : ""} ${entry.hidden ? "hidden-item" : ""}`}
                    onClick={() => {
                      setPreviewSlideTarget(null);
                      setSelectedKey(k);
                    }}
                  >
                    <img
                      className="song-thumb"
                      loading="lazy"
                      src={`https://assets.lxns.net/maimai/jacket/${entry.lxnsMusicId}.png`}
                      alt=""
                      onError={(e) => {
                        const img = e.currentTarget;
                        if (!img.src.includes("diving-fish")) {
                          img.src = `https://www.diving-fish.com/covers/${entry.musicId.padStart(5, "0")}.png`;
                        }
                      }}
                    />
                    <div className="song-meta">
                      <div className="song-title">{entry.title}</div>
                      <div className="song-sub">
                        <span className={`tag ${entry.section === "b15" ? "tag-b15" : "tag-b35"}`}>
                          {entry.section.toUpperCase()} #{entry.rank}
                        </span>
                        <span>{entry.detailLevel.toFixed(1)}</span>
                        <span>{entry.rating}</span>
                        {entry.comment?.trim() && <span className="tag tag-comment">评语</span>}
                      </div>
                    </div>
                    <div className="song-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        className="btn btn-ghost btn-icon"
                        title="提高排名顺序"
                        onClick={() => moveEntryRank(entry, 1)}
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        className="btn btn-ghost btn-icon"
                        title={entry.hidden ? "在视频中显示" : "在视频中隐藏此曲"}
                        onClick={() => updateEntry(entry, { hidden: !entry.hidden })}
                      >
                        {entry.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                      </button>
                      <button
                        className="btn btn-ghost btn-icon"
                        title="降低排名顺序"
                        onClick={() => moveEntryRank(entry, -1)}
                      >
                        <ArrowDown size={12} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Center Stage: Live 60fps Canvas Preview + Note Density Waveform */}
        <StagePreview
          data={data}
          activeEntry={activeEntry}
          orderIndex={activePlayback?.orderIndex ?? 1}
          totalVisible={playbackItems.length}
          previewSlide={activeSlidePreview}
          onChangeClipStart={(sec) => {
            if (activeEntry) updateEntry(activeEntry, { clipStartSec: sec });
          }}
        />

        {/* Right Inspector: 4 Tabs */}
        <aside className="sidebar-right">
          <div className="filter-tabs">
            {(
              [
                ["song", "单曲"],
                ["oped", "OP/ED"],
                ["theme", "主题"],
                ["engine", "谱面/导出"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                className={`tab-btn ${rightTab === id ? "active" : ""}`}
                onClick={() => setRightTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="inspector-body">
            {rightTab === "song" && activeEntry && (
              <>
                <div className="field-group">
                  <label className="field-label">当前编辑曲目</label>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{activeEntry.title}</div>
                  <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
                    {activeEntry.section.toUpperCase()} #{activeEntry.rank} · {activeEntry.score} · Rating{" "}
                    {activeEntry.rating}
                  </div>
                </div>

                <div className="row-2">
                  <div className="field-group">
                    <label className="field-label">起点秒数（留空自动）</label>
                    <input
                      className="input"
                      type="number"
                      step="0.5"
                      min="0"
                      placeholder="自动高潮"
                      value={activeEntry.clipStartSec ?? ""}
                      onChange={(e) =>
                        updateEntry(activeEntry, {
                          clipStartSec: e.target.value === "" ? undefined : Number(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">单曲时长 (秒)</label>
                    <input
                      className="input"
                      type="number"
                      step="1"
                      min="4"
                      max="30"
                      placeholder={String(settings.clipDurationSec)}
                      value={activeEntry.clipDurationSec ?? ""}
                      onChange={(e) =>
                        updateEntry(activeEntry, {
                          clipDurationSec: e.target.value === "" ? undefined : Number(e.target.value),
                        })
                      }
                    />
                  </div>
                </div>

                <div className="field-group">
                  <label className="field-label">
                    <span>心得体会 / 单曲评语（实时上屏）</span>
                    <span>{activeEntry.comment?.length || 0} 字</span>
                  </label>
                  <textarea
                    className="textarea"
                    placeholder="例如：尾杀交互终于糊过去了！个人最爽的一张 14+ 谱面..."
                    value={activeEntry.comment ?? ""}
                    onChange={(e) => updateEntry(activeEntry, { comment: e.target.value })}
                  />
                </div>

                <div className="field-group">
                  <label className="field-label">
                    <span>单曲流速覆盖</span>
                    <span>{activeEntry.hiSpeed ?? settings.hiSpeed}</span>
                  </label>
                  <input
                    type="range"
                    min="4"
                    max="9.5"
                    step="0.25"
                    value={activeEntry.hiSpeed ?? settings.hiSpeed}
                    onChange={(e) => updateEntry(activeEntry, { hiSpeed: Number(e.target.value) })}
                  />
                </div>

                <div className="toggle-row">
                  <span>在成品视频中隐藏此曲</span>
                  <input
                    type="checkbox"
                    checked={Boolean(activeEntry.hidden)}
                    onChange={(e) => updateEntry(activeEntry, { hidden: e.target.checked })}
                  />
                </div>
              </>
            )}

            {rightTab === "oped" && (
              <>
                <div className="field-group">
                  <label className="field-label">
                    <span>片头幻灯片 (OP)</span>
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        const next = [
                          ...(data.opSlides ?? []),
                          {
                            title: `${data.user.displayName} 的舞萌 B50`,
                            subtitle: `DX RATING ${data.user.rating}`,
                            body: "记录 2026 年度推分历程，感谢收看！",
                            durationSec: 5,
                          },
                        ];
                        updateSlides("op", next);
                        setPreviewSlideTarget({ kind: "op", index: next.length - 1 });
                      }}
                    >
                      <Plus size={12} /> 添加 OP 页
                    </button>
                  </label>
                  {(data.opSlides ?? []).length === 0 && (
                    <div className="notice-box">
                      未添加自定义 OP 时，默认使用 5 秒 50 曲绘总览开场片头。
                    </div>
                  )}
                  {(data.opSlides ?? []).map((slide, idx) => (
                    <div key={idx} className="slide-card-editor">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <strong>OP #{idx + 1}</strong>
                        <div style={{ display: "flex", gap: 4 }}>
                          <button
                            className="btn btn-sm"
                            onClick={() => setPreviewSlideTarget({ kind: "op", index: idx })}
                          >
                            预览
                          </button>
                          <button
                            className="btn btn-sm btn-ghost"
                            onClick={() => {
                              updateSlides(
                                "op",
                                (data.opSlides ?? []).filter((_, i) => i !== idx),
                              );
                              setPreviewSlideTarget(null);
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                      <input
                        className="input"
                        placeholder="主标题"
                        value={slide.title}
                        onChange={(e) => {
                          const next = [...(data.opSlides ?? [])];
                          next[idx] = { ...slide, title: e.target.value };
                          updateSlides("op", next);
                        }}
                      />
                      <input
                        className="input"
                        placeholder="副标题"
                        value={slide.subtitle ?? ""}
                        onChange={(e) => {
                          const next = [...(data.opSlides ?? [])];
                          next[idx] = { ...slide, subtitle: e.target.value };
                          updateSlides("op", next);
                        }}
                      />
                      <textarea
                        className="textarea"
                        style={{ minHeight: 56 }}
                        placeholder="正文内容"
                        value={slide.body ?? ""}
                        onChange={(e) => {
                          const next = [...(data.opSlides ?? [])];
                          next[idx] = { ...slide, body: e.target.value };
                          updateSlides("op", next);
                        }}
                      />
                      <div className="field-label">
                        <span>持续时长: {slide.durationSec}s</span>
                        <input
                          type="range"
                          min="2"
                          max="12"
                          step="1"
                          value={slide.durationSec}
                          onChange={(e) => {
                            const next = [...(data.opSlides ?? [])];
                            next[idx] = { ...slide, durationSec: Number(e.target.value) };
                            updateSlides("op", next);
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="field-group">
                  <label className="field-label">
                    <span>片尾幻灯片 (ED)</span>
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        const next = [
                          ...(data.edSlides ?? []),
                          {
                            title: "感谢观看！",
                            subtitle: `下个目标：Rating ${Math.ceil((data.user.rating + 100) / 100) * 100}`,
                            body: "欢迎一键三连，评论区交流推分心得～",
                            durationSec: 5,
                          },
                        ];
                        updateSlides("ed", next);
                        setPreviewSlideTarget({ kind: "ed", index: next.length - 1 });
                      }}
                    >
                      <Plus size={12} /> 添加 ED 页
                    </button>
                  </label>
                  {(data.edSlides ?? []).map((slide, idx) => (
                    <div key={idx} className="slide-card-editor">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <strong>ED #{idx + 1}</strong>
                        <div style={{ display: "flex", gap: 4 }}>
                          <button
                            className="btn btn-sm"
                            onClick={() => setPreviewSlideTarget({ kind: "ed", index: idx })}
                          >
                            预览
                          </button>
                          <button
                            className="btn btn-sm btn-ghost"
                            onClick={() => {
                              updateSlides(
                                "ed",
                                (data.edSlides ?? []).filter((_, i) => i !== idx),
                              );
                              setPreviewSlideTarget(null);
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                      <input
                        className="input"
                        placeholder="主标题"
                        value={slide.title}
                        onChange={(e) => {
                          const next = [...(data.edSlides ?? [])];
                          next[idx] = { ...slide, title: e.target.value };
                          updateSlides("ed", next);
                        }}
                      />
                      <textarea
                        className="textarea"
                        style={{ minHeight: 56 }}
                        placeholder="片尾正文"
                        value={slide.body ?? ""}
                        onChange={(e) => {
                          const next = [...(data.edSlides ?? [])];
                          next[idx] = { ...slide, body: e.target.value };
                          updateSlides("ed", next);
                        }}
                      />
                    </div>
                  ))}
                </div>
              </>
            )}

            {rightTab === "theme" && (
              <>
                <div className="field-group">
                  <label className="field-label">视觉主题预设</label>
                  <div className="theme-cards">
                    {(
                      [
                        { id: "dark-neon", name: "暗黑霓虹 Dark Neon", colors: ["#0b1020", "#38bdf8", "#f472b6"] },
                        { id: "frost-glass", name: "冰川磨砂 Frost Glass", colors: ["#1c2e4a", "#7dd3fc", "#c4b5fd"] },
                        { id: "arcade-prism", name: "街机棱镜 Arcade Prism", colors: ["#1a0b2e", "#22d3ee", "#fb7185"] },
                      ] as Array<{ id: ThemePresetId; name: string; colors: string[] }>
                    ).map((preset) => (
                      <div
                        key={preset.id}
                        className={`theme-card ${theme.preset === preset.id ? "active" : ""}`}
                        onClick={() => setData({ ...data, theme: { ...theme, preset: preset.id } })}
                      >
                        <strong>{preset.name}</strong>
                        <div className="swatch-row">
                          {preset.colors.map((c) => (
                            <span key={c} className="swatch" style={{ background: c }} />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="field-group">
                  <label className="field-label">
                    <span>自定义主强调色</span>
                    {theme.accentColor && (
                      <button
                        className="btn btn-sm btn-ghost"
                        onClick={() => setData({ ...data, theme: { ...theme, accentColor: "" } })}
                      >
                        恢复预设
                      </button>
                    )}
                  </label>
                  <input
                    className="input"
                    type="color"
                    style={{ height: 36, padding: 3 }}
                    value={theme.accentColor || "#38bdf8"}
                    onChange={(e) => setData({ ...data, theme: { ...theme, accentColor: e.target.value } })}
                  />
                </div>

                <div className="field-group">
                  <label className="field-label">
                    <span>评语字号</span>
                    <span>{theme.commentFontSize ?? 22}px</span>
                  </label>
                  <input
                    type="range"
                    min="16"
                    max="30"
                    step="1"
                    value={theme.commentFontSize ?? 22}
                    onChange={(e) =>
                      setData({ ...data, theme: { ...theme, commentFontSize: Number(e.target.value) } })
                    }
                  />
                </div>

                <div className="toggle-row">
                  <span>显示 DX 分数与星级</span>
                  <input
                    type="checkbox"
                    checked={theme.showDxScore !== false}
                    onChange={(e) => setData({ ...data, theme: { ...theme, showDxScore: e.target.checked } })}
                  />
                </div>
                <div className="toggle-row">
                  <span>显示谱师 (Notes Designer)</span>
                  <input
                    type="checkbox"
                    checked={theme.showCharter !== false}
                    onChange={(e) => setData({ ...data, theme: { ...theme, showCharter: e.target.checked } })}
                  />
                </div>
                <div className="toggle-row">
                  <span>显示底部进度条</span>
                  <input
                    type="checkbox"
                    checked={theme.showProgressBar !== false}
                    onChange={(e) => setData({ ...data, theme: { ...theme, showProgressBar: e.target.checked } })}
                  />
                </div>
              </>
            )}

            {rightTab === "engine" && (
              <>
                <div className="row-2">
                  <div className="field-group">
                    <label className="field-label">分辨率</label>
                    <select
                      className="select"
                      value={settings.height <= 720 ? "720p" : "1080p"}
                      onChange={(e) =>
                        setData({
                          ...data,
                          settings: {
                            ...settings,
                            width: e.target.value === "720p" ? 1280 : 1920,
                            height: e.target.value === "720p" ? 720 : 1080,
                          },
                        })
                      }
                    >
                      <option value="1080p">1080p (1920×1080)</option>
                      <option value="720p">720p (1280×720)</option>
                    </select>
                  </div>
                  <div className="field-group">
                    <label className="field-label">帧率</label>
                    <select
                      className="select"
                      value={settings.fps}
                      onChange={(e) => setData({ ...data, settings: { ...settings, fps: Number(e.target.value) } })}
                    >
                      <option value={60}>60 fps</option>
                      <option value={30}>30 fps</option>
                    </select>
                  </div>
                </div>

                <div className="field-group">
                  <label className="field-label">
                    <span>全局流速 (hiSpeed)</span>
                    <span>{settings.hiSpeed}</span>
                  </label>
                  <input
                    type="range"
                    min="4"
                    max="9.5"
                    step="0.25"
                    value={settings.hiSpeed}
                    onChange={(e) => setData({ ...data, settings: { ...settings, hiSpeed: Number(e.target.value) } })}
                  />
                </div>

                <div className="field-group">
                  <label className="field-label">
                    <span>默认单曲时长</span>
                    <span>{settings.clipDurationSec}s</span>
                  </label>
                  <input
                    type="range"
                    min="6"
                    max="20"
                    step="1"
                    value={settings.clipDurationSec}
                    onChange={(e) =>
                      setData({ ...data, settings: { ...settings, clipDurationSec: Number(e.target.value) } })
                    }
                  />
                </div>

                <div className="field-group">
                  <label className="field-label">谱面镜像</label>
                  <select
                    className="select"
                    value={settings.mirrorMode ?? "none"}
                    onChange={(e) =>
                      setData({
                        ...data,
                        settings: { ...settings, mirrorMode: e.target.value as MirrorModeOption },
                      })
                    }
                  >
                    <option value="none">关闭（原谱）</option>
                    <option value="horizontal">左右镜像</option>
                    <option value="vertical">上下镜像</option>
                    <option value="rotate180">旋转 180°</option>
                  </select>
                </div>

                <div className="field-group">
                  <label className="field-label">
                    <span>原曲音量</span>
                    <span>{Math.round(settings.musicVolume * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={settings.musicVolume}
                    onChange={(e) =>
                      setData({ ...data, settings: { ...settings, musicVolume: Number(e.target.value) } })
                    }
                  />
                </div>

                <div className="field-group">
                  <label className="field-label">
                    <span>打击音音量</span>
                    <span>{Math.round(settings.sfxVolume * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={settings.sfxVolume}
                    onChange={(e) =>
                      setData({ ...data, settings: { ...settings, sfxVolume: Number(e.target.value) } })
                    }
                  />
                </div>

                <div className="toggle-row">
                  <span>Touch 烟花特效</span>
                  <input
                    type="checkbox"
                    checked={settings.showFireworks !== false}
                    onChange={(e) =>
                      setData({ ...data, settings: { ...settings, showFireworks: e.target.checked } })
                    }
                  />
                </div>
                <div className="toggle-row">
                  <span>打击光效</span>
                  <input
                    type="checkbox"
                    checked={settings.showHitEffect !== false}
                    onChange={(e) =>
                      setData({ ...data, settings: { ...settings, showHitEffect: e.target.checked } })
                    }
                  />
                </div>
                <div className="toggle-row">
                  <span>粉色 Slide 星头</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.pinkSlideStart)}
                    onChange={(e) =>
                      setData({ ...data, settings: { ...settings, pinkSlideStart: e.target.checked } })
                    }
                  />
                </div>
              </>
            )}
          </div>
        </aside>
      </div>

      {showImport && (
        <ImportModal
          onClose={() => setShowImport(false)}
          onImported={(imported, label) => {
            setData(imported);
            setPreviewSlideTarget(null);
            setSelectedKey("");
            setSaveStatus(`已导入 (${label})`);
          }}
          onLoadSample={loadSampleData}
        />
      )}

      {showExport && <ExportModal data={data} onClose={() => setShowExport(false)} />}
    </div>
  );
}

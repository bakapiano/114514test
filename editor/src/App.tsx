import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  Film,
  Package,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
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
import { getBuiltinSkinManifest } from "@skin-renderer";
import type { SkinLoadedAssets, SkinManifest } from "@skin-types";
import {
  detectStudioAdapterSync,
  subscribeDesktopAdapter,
  type StudioAdapter,
} from "./adapter";
import {
  ExportModal,
  GH_OAUTH_OPEN_EXPORT_KEY,
  GH_OAUTH_STATE_KEY,
  GH_TOKEN_STORAGE,
  type CustomSkinZipHandle,
} from "./components/ExportModal";
import { ImportModal } from "./components/ImportModal";
import { SequencePreviewModal } from "./components/SequencePreviewModal";
import { StagePreview } from "./components/StagePreview";
import { getGitHubUser, type GitHubUser } from "./github-api";
import { importFromUrl, normalizeB50Json } from "./importers";
import {
  generateSkinTemplateZip,
  loadBuiltinSkinBundle,
  loadSkinZipFromBlob,
  resolveBuiltinSkinId,
  type LoadedBrowserSkin,
} from "./skin-pack";

const DRAFT_STORAGE_KEY = "msh_b50_video_studio_draft_v2";
const EMPTY_SKIN_ASSETS: SkinLoadedAssets = {};

type LeftTab = "all" | "b35" | "b15" | "oped";
type RightTab = "song" | "oped" | "theme" | "engine";

export default function App() {
  const [adapter, setAdapter] = useState<StudioAdapter>(() => detectStudioAdapterSync());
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
  const [showSequencePreview, setShowSequencePreview] = useState(false);
  const [saveStatus, setSaveStatus] = useState("加载中...");

  // GitHub OAuth session state
  const [ghToken, setGhToken] = useState(() => localStorage.getItem(GH_TOKEN_STORAGE) || "");
  const [ghUser, setGhUser] = useState<GitHubUser | null>(null);

  // Custom .zip Skin Pack + Built-in static Skin Pack assets state
  const [customSkin, setCustomSkin] = useState<LoadedBrowserSkin | null>(null);
  const [customSkinZip, setCustomSkinZip] = useState<CustomSkinZipHandle | null>(null);
  const [builtinBundle, setBuiltinBundle] = useState<{
    id: string;
    manifest: SkinManifest;
    assets: SkinLoadedAssets;
  } | null>(null);
  const [skinError, setSkinError] = useState("");
  const [skinDragging, setSkinDragging] = useState(false);
  const [skinVersion, setSkinVersion] = useState(0);
  const customSkinCleanupRef = useRef<(() => void) | null>(null);

  // Reactively watch for Desktop WebView bridge (injected script, Tauri event, or /local-api/status)
  useEffect(() => {
    return subscribeDesktopAdapter(adapter, (detected) => {
      setAdapter(detected);
    });
  }, [adapter]);

  // Cleanup custom skin ObjectURLs & FontFaces on unmount
  useEffect(() => {
    return () => {
      customSkinCleanupRef.current?.();
    };
  }, []);

  // Handle GitHub App OAuth `?code=...` callback automatically on page load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    if (!code) {
      // Restore existing saved token user profile
      const savedTok = localStorage.getItem(GH_TOKEN_STORAGE);
      if (savedTok) {
        getGitHubUser(savedTok)
          .then((u) => setGhUser(u))
          .catch(() => {
            // Token expired or revoked — keep silent until user tries to export
          });
      }
      return;
    }

    const returnedState = params.get("state");
    const expectedState = sessionStorage.getItem(GH_OAUTH_STATE_KEY);
    sessionStorage.removeItem(GH_OAUTH_STATE_KEY);

    const redirectUri = adapter.getOAuthRedirectUri();
    // Clean ?code=&state= from URL immediately so page reload won't reuse code
    const cleanUrl = `${window.location.origin}${window.location.pathname.replace(/\/auth\/github\/callback$/, "/")}`;
    window.history.replaceState({}, "", cleanUrl);

    if (expectedState && returnedState && expectedState !== returnedState) {
      setSaveStatus("GitHub OAuth state 校验失败，请重试登录");
      return;
    }

    setSaveStatus("正在完成 GitHub OAuth 登录...");
    adapter
      .exchangeGitHubOAuth(code, redirectUri)
      .then(async (res) => {
        if (!res.access_token) {
          throw new Error(res.error_description || res.error || "GitHub OAuth 未返回 access_token");
        }
        const tok = res.access_token;
        localStorage.setItem(GH_TOKEN_STORAGE, tok);
        setGhToken(tok);
        const user = await getGitHubUser(tok);
        setGhUser(user);
        setSaveStatus(`已连接 GitHub @${user.login}`);
        if (sessionStorage.getItem(GH_OAUTH_OPEN_EXPORT_KEY) === "1") {
          sessionStorage.removeItem(GH_OAUTH_OPEN_EXPORT_KEY);
          setShowExport(true);
        }
      })
      .catch((err) => {
        setSaveStatus(`GitHub 登录失败: ${(err as Error).message}`);
      });
  }, [adapter]);

  const loadSampleData = async () => {
    const sampleUrl = `${import.meta.env.BASE_URL.replace(/\/+$/, "")}/sample-b50.json`;
    const res = await fetch(sampleUrl);
    const normalized = normalizeB50Json(await res.json());
    if (!normalized.skin?.id && !normalized.skin?.url) {
      normalized.skin = { id: "maigen-prism" };
      normalized.theme = { ...DEFAULT_THEME, ...(normalized.theme ?? {}), preset: "maigen-prism" };
    }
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
    return (
      allEntriesInOrder.find((e) => entryKey(e) === selectedKey) ??
      allEntriesInOrder[allEntriesInOrder.length - 1] ??
      null
    );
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

  const clearCustomSkin = () => {
    customSkinCleanupRef.current?.();
    customSkinCleanupRef.current = null;
    setCustomSkin(null);
    setCustomSkinZip(null);
    setSkinError("");
    setSkinVersion((v) => v + 1);
  };

  const handleLoadSkinZipFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".zip")) {
      setSkinError("请拖入或选择 .zip 格式的 Skin Pack v1 皮肤包");
      return;
    }
    setSkinError("");
    try {
      const loaded = await loadSkinZipFromBlob(file, file.name);
      customSkinCleanupRef.current?.();
      customSkinCleanupRef.current = loaded.cleanup;
      setCustomSkin(loaded);
      setCustomSkinZip({
        name: file.name,
        blob: file,
        skinId: loaded.manifest.id,
        skinName: loaded.manifest.name,
      });
      setSkinVersion((v) => v + 1);
      setData((prev) => (prev ? { ...prev, skin: { id: loaded.manifest.id } } : prev));
      setSaveStatus(`已加载自定义皮肤包：${loaded.manifest.name}`);
    } catch (err) {
      setSkinError((err as Error).message || String(err));
    }
  };

  const handleDownloadSkinTemplate = async () => {
    try {
      const currentManifest =
        customSkin?.manifest ?? getBuiltinSkinManifest(data?.skin?.id || data?.theme?.preset);
      const blob = await generateSkinTemplateZip(currentManifest);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "skin-template.zip";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setSkinError(`生成模板失败: ${(err as Error).message}`);
    }
  };

  // Hydrate built-in skin static assets (maigen-prism, scorehub-card, maigen-circle)
  const activeBuiltinSkinId = customSkin
    ? null
    : resolveBuiltinSkinId(data?.skin?.id || data?.theme?.preset);

  useEffect(() => {
    if (!activeBuiltinSkinId) return;
    let cancelled = false;
    loadBuiltinSkinBundle(activeBuiltinSkinId).then((bundle) => {
      if (cancelled) return;
      setBuiltinBundle({ id: activeBuiltinSkinId, ...bundle });
      setSkinVersion((v) => v + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [activeBuiltinSkinId]);

  if (!data) {
    return (
      <div className="studio-shell" style={{ alignItems: "center", justifyContent: "center" }}>
        正在初始化 maimai DX B50 Video Studio...
      </div>
    );
  }

  const theme = { ...DEFAULT_THEME, ...(data.theme ?? {}) };
  const settings = { ...DEFAULT_SETTINGS, ...data.settings };
  const activeSkinId = customSkin ? customSkin.manifest.id : resolveBuiltinSkinId(data.skin?.id || theme.preset);
  const activeSkinManifest =
    customSkin?.manifest ??
    (builtinBundle?.id === activeSkinId ? builtinBundle.manifest : getBuiltinSkinManifest(activeSkinId));
  const activeSkinAssets =
    customSkin?.assets ??
    (builtinBundle?.id === activeSkinId ? builtinBundle.assets : EMPTY_SKIN_ASSETS);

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
            <span className={`brand-pill ${adapter.kind === "desktop" ? "brand-pill-desktop" : ""}`}>
              {adapter.label}
            </span>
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
          <button
            className="btn btn-accent"
            onClick={() => setShowSequencePreview(true)}
            title="纯浏览器 60fps 播放完整 OP + B50 + ED 成片流程（免服务器、免 FFmpeg）"
          >
            <Play size={13} />
            成片预览
          </button>
          <button className="btn btn-primary" onClick={() => setShowExport(true)}>
            {adapter.kind === "desktop" ? <Cpu size={13} /> : <Download size={13} />}
            {adapter.kind === "desktop" ? "本机直渲 / 导出" : "导出 / 云渲染"}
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
                      src={adapter.getCoverUrl(entry.lxnsMusicId)}
                      alt=""
                      onError={(e) => {
                        const img = e.currentTarget;
                        if (img.dataset.fallbackStep === "2") return;
                        if (!img.dataset.fallbackStep) {
                          img.dataset.fallbackStep = "1";
                          img.src = `https://assets.lxns.net/maimai/jacket/${entry.lxnsMusicId}.png`;
                        } else {
                          img.dataset.fallbackStep = "2";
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

        {/* Center Stage: Live 60fps Isomorphic Canvas Preview + Note Density Waveform */}
        <StagePreview
          adapter={adapter}
          data={data}
          activeEntry={activeEntry}
          orderIndex={activePlayback?.orderIndex ?? 1}
          totalVisible={playbackItems.length}
          previewSlide={activeSlidePreview}
          skinManifest={activeSkinManifest}
          skinAssets={activeSkinAssets}
          skinVersion={skinVersion}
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
                ["theme", "皮肤/主题"],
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
                  <label className="field-label">内置皮肤包 (Skin Pack v1)</label>
                  <div className="theme-cards">
                    {(
                      [
                        {
                          id: "maigen-prism",
                          name: "mai-gen PRiSM",
                          subtitle: "经典 B50 机台风",
                          badge: "默认",
                          colors: ["#9ad6ff", "#ff87a3", "#fbbf24"],
                        },
                        {
                          id: "scorehub-card",
                          name: "Score Hub B50 卡片",
                          subtitle: "姓名框 + 成绩卡 1:1 复刻",
                          badge: "1:1",
                          colors: ["#7c81ff", "#c1f7e1", "#ec4899"],
                        },
                        {
                          id: "maigen-circle",
                          name: "mai-gen CiRCLE",
                          subtitle: "CiRCLE 2026 主题",
                          badge: "NEW",
                          colors: ["#ff66b2", "#a3e635", "#38bdf8"],
                        },
                      ] as Array<{
                        id: ThemePresetId;
                        name: string;
                        subtitle: string;
                        badge?: string;
                        colors: string[];
                      }>
                    ).map((preset) => (
                      <div
                        key={preset.id}
                        className={`theme-card ${!customSkin && activeSkinId === preset.id ? "active" : ""}`}
                        onClick={() => {
                          clearCustomSkin();
                          setData({
                            ...data,
                            theme: { ...theme, preset: preset.id },
                            skin: { id: preset.id },
                          });
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <strong>{preset.name}</strong>
                            {preset.badge && <span className="tag tag-b15">{preset.badge}</span>}
                          </div>
                          <div style={{ fontSize: 11, color: "var(--text-dim)", marginTop: 2 }}>
                            {preset.subtitle}
                          </div>
                        </div>
                        <div className="swatch-row">
                          {preset.colors.map((c) => (
                            <span key={c} className="swatch" style={{ background: c }} />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Custom .zip Skin Pack Drag & Drop */}
                <div className="field-group">
                  <label className="field-label">
                    <span>社区 / 自定义皮肤包 (.zip)</span>
                    <button className="btn btn-sm" onClick={handleDownloadSkinTemplate}>
                      <Package size={12} />
                      下载皮肤模板
                    </button>
                  </label>

                  {skinError && <div className="error-box">{skinError}</div>}

                  {customSkin ? (
                    <div className="slide-card-editor" style={{ borderColor: "var(--accent)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                          <FileArchive size={14} color="#38bdf8" />
                          <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {customSkin.manifest.name}
                          </strong>
                        </div>
                        <button
                          className="btn btn-sm btn-ghost"
                          title="移除自定义皮肤并恢复内置皮肤"
                          onClick={() => {
                            clearCustomSkin();
                            setData({ ...data, skin: { id: theme.preset } });
                          }}
                        >
                          <X size={13} />
                        </button>
                      </div>
                      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
                        文件：{customSkin.sourceLabel} · ID：<code>{customSkin.manifest.id}</code>
                        {customSkin.manifest.author ? ` · 作者：${customSkin.manifest.author}` : ""}
                      </div>
                      <div style={{ fontSize: 11, color: "var(--green)" }}>
                        已本地热加载 {customSkin.loadedAssetCount} 项皮肤素材
                        {customSkin.loadedFonts.length > 0
                          ? `（含 ${customSkin.loadedFonts.length} 份自定义字体）`
                          : ""}
                      </div>
                    </div>
                  ) : null}

                  <label
                    className={`skin-dropzone ${skinDragging ? "dragging" : ""}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setSkinDragging(true);
                    }}
                    onDragLeave={() => setSkinDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setSkinDragging(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) void handleLoadSkinZipFile(file);
                    }}
                  >
                    <FileArchive size={20} color="#38bdf8" />
                    <div style={{ fontWeight: 700, fontSize: 12 }}>
                      拖入 .zip 皮肤包，或点击选择文件
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
                      本地 JSZip 秒级解压 · 支持自定义边框 PNG / 徽章 / 字体 · 60fps 实时预览
                    </div>
                    <input
                      type="file"
                      accept=".zip,application/zip"
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleLoadSkinZipFile(file);
                        e.currentTarget.value = "";
                      }}
                    />
                  </label>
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
          adapter={adapter}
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

      {showSequencePreview && (
        <SequencePreviewModal
          adapter={adapter}
          data={data}
          skinManifest={activeSkinManifest}
          skinAssets={activeSkinAssets}
          skinVersion={skinVersion}
          onClose={() => setShowSequencePreview(false)}
        />
      )}

      {showExport && (
        <ExportModal
          adapter={adapter}
          data={data}
          customSkinZip={customSkinZip}
          ghToken={ghToken}
          ghUser={ghUser}
          onSetGhAuth={(tok, user) => {
            setGhToken(tok);
            setGhUser(user);
          }}
          onClose={() => setShowExport(false)}
        />
      )}
    </div>
  );
}

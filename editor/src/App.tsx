import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  GripVertical,
  ListMusic,
  Moon,
  Package,
  Palette,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sun,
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
import { Badge, Input, Textarea } from "./components/ui/input";
import { Button } from "./components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./components/ui/select";
import { Slider } from "./components/ui/slider";
import { Switch } from "./components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "./components/ui/tabs";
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
const UI_THEME_STORAGE_KEY = "msh_b50_ui_theme_v1";
const EMPTY_SKIN_ASSETS: SkinLoadedAssets = {};

type LeftTab = "all" | "b35" | "b15" | "oped";
type RightTab = "song" | "oped" | "skin" | "engine";
type MobileTab = "list" | "song" | "skin" | "more";
type UiTheme = "dark" | "light";

const FLAGSHIP_SKINS: Array<{
  id: ThemePresetId;
  name: string;
  subtitle: string;
  badge: string;
  colors: string[];
}> = [
  {
    id: "maigen-prism",
    name: "mai-gen PRiSM",
    subtitle: "经典洗衣机框 + 金色精灵数字 + 心得贴纸板",
    badge: "默认",
    colors: ["#9ad6ff", "#ff87a3", "#fbbf24"],
  },
  {
    id: "scorehub-card",
    name: "Score Hub 1:1",
    subtitle: "1:1 复刻主站 B50 卡片 + 姓名框（含占位头像）",
    badge: "主站风",
    colors: ["#7c81ff", "#c1f7e1", "#ec4899"],
  },
  {
    id: "maigen-circle",
    name: "mai-gen CiRCLE",
    subtitle: "舞萌 DX CiRCLE 2026 主题背景与片头配色",
    badge: "2026",
    colors: ["#ff66b2", "#a3e635", "#38bdf8"],
  },
];

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 1023px)").matches : false,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 1023px)");
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return isMobile;
}

const BADGE_ASSET_BASE = `${import.meta.env.BASE_URL.replace(/\/+$/, "")}/skins/scorehub-card/assets/badges`;

function getRankBadgeKey(achievement: number): string {
  if (achievement >= 1005000) return "SSSP";
  if (achievement >= 1000000) return "SSS";
  if (achievement >= 995000) return "SSP";
  if (achievement >= 990000) return "SS";
  if (achievement >= 980000) return "SP";
  if (achievement >= 970000) return "S";
  if (achievement >= 940000) return "AAA";
  if (achievement >= 900000) return "AA";
  if (achievement >= 800000) return "A";
  if (achievement >= 750000) return "BBB";
  if (achievement >= 700000) return "BB";
  if (achievement >= 600000) return "B";
  if (achievement >= 500000) return "C";
  return "D";
}

function getFcBadgeKey(fc?: string | null): string | null {
  switch ((fc ?? "").toLowerCase()) {
    case "app":
      return "APP";
    case "ap":
      return "AP";
    case "fcp":
      return "FCP";
    case "fc":
      return "FC";
    default:
      return null;
  }
}

function getFsBadgeKey(fs?: string | null): string | null {
  switch ((fs ?? "").toLowerCase()) {
    case "fsdp":
    case "fdxp":
      return "FDXP";
    case "fsd":
    case "fdx":
      return "FDX";
    case "fsp":
      return "FSP";
    case "fs":
      return "FS";
    default:
      return null;
  }
}

function getDifficultyBadgeClass(chartIndex: number): string {
  switch (chartIndex) {
    case 0:
      return "bg-emerald-600 text-white";
    case 1:
      return "bg-amber-500 text-zinc-950";
    case 2:
      return "bg-rose-600 text-white";
    case 3:
      return "bg-purple-600 text-white";
    case 4:
      return "bg-purple-200 text-purple-950 border border-purple-400/60";
    default:
      return "bg-secondary text-foreground";
  }
}

export default function App() {
  const isMobile = useIsMobileViewport();
  const [uiTheme, setUiTheme] = useState<UiTheme>(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem(UI_THEME_STORAGE_KEY) : null;
    return saved === "light" ? "light" : "dark";
  });

  const [adapter, setAdapter] = useState<StudioAdapter>(() => detectStudioAdapterSync());
  const [data, setData] = useState<B50Data | null>(null);
  const [leftTab, setLeftTab] = useState<LeftTab>("all");
  const [rightTab, setRightTab] = useState<RightTab>("song");
  const [mobileTab, setMobileTab] = useState<MobileTab>("song");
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

  // Playlist drag-and-drop reorder state
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [dragOverState, setDragOverState] = useState<{
    key: string;
    position: "before" | "after";
  } | null>(null);

  // Sync Dark / Light theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("dark", "light");
    root.classList.add(uiTheme);
    try {
      localStorage.setItem(UI_THEME_STORAGE_KEY, uiTheme);
    } catch {
      // ignore
    }
  }, [uiTheme]);

  // Reactively watch for Desktop WebView bridge
  useEffect(() => {
    return subscribeDesktopAdapter(adapter, (detected) => {
      setAdapter(detected);
    });
  }, [adapter]);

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
      const savedTok = localStorage.getItem(GH_TOKEN_STORAGE);
      if (savedTok) {
        getGitHubUser(savedTok)
          .then((u) => setGhUser(u))
          .catch(() => {});
      }
      return;
    }

    const returnedState = params.get("state");
    const expectedState = sessionStorage.getItem(GH_OAUTH_STATE_KEY);
    sessionStorage.removeItem(GH_OAUTH_STATE_KEY);

    const redirectUri = adapter.getOAuthRedirectUri();
    const cleanUrl = `${window.location.origin}${window.location.pathname.replace(/\/auth\/github\/callback$/, "/")}`;
    window.history.replaceState({}, "", cleanUrl);

    if (expectedState && returnedState && expectedState !== returnedState) {
      setSaveStatus("GitHub OAuth state 校验失败");
      return;
    }

    setSaveStatus("正在完成 GitHub 登录...");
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
        setSaveStatus(`已连接 @${user.login}`);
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
    setSaveStatus("已加载演示数据");
  };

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

  useEffect(() => {
    if (!data) return;
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(data));
      setSaveStatus(`已保存 ${new Date().toLocaleTimeString()}`);
    } catch {
      setSaveStatus("存储空间不足");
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

  const reorderEntryInSection = (
    sourceKey: string,
    targetKey: string,
    position: "before" | "after",
  ) => {
    if (sourceKey === targetKey) return;
    setData((prev) => {
      if (!prev) return prev;
      const source =
        prev.b35.find((item) => entryKey(item) === sourceKey) ??
        prev.b15.find((item) => entryKey(item) === sourceKey);
      const target =
        prev.b35.find((item) => entryKey(item) === targetKey) ??
        prev.b15.find((item) => entryKey(item) === targetKey);
      if (!source || !target || source.section !== target.section) return prev;

      // Visual playlist displays descending rank (#35 -> #1, #15 -> #1)
      const visualList = [...prev[source.section]].sort((a, b) => b.rank - a.rank);
      const fromIdx = visualList.findIndex((item) => entryKey(item) === sourceKey);
      if (fromIdx < 0) return prev;
      const [moved] = visualList.splice(fromIdx, 1);

      const toIdx = visualList.findIndex((item) => entryKey(item) === targetKey);
      if (toIdx < 0) return prev;
      const insertIdx = position === "after" ? toIdx + 1 : toIdx;
      visualList.splice(insertIdx, 0, moved);

      const total = visualList.length;
      const renumbered = visualList
        .map((item, idx) => ({ ...item, rank: total - idx }))
        .sort((a, b) => a.rank - b.rank);

      return { ...prev, [source.section]: renumbered };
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
      setSaveStatus(`已加载皮肤：${loaded.manifest.name}`);
    } catch (err) {
      setSkinError((err as Error).message || String(err));
    }
  };

  const handleDownloadSkinTemplate = async () => {
    try {
      const blob = await generateSkinTemplateZip();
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
      <div className="flex h-screen w-screen items-center justify-center bg-background text-xs text-muted-foreground">
        正在初始化 maimai DX B50 Video Studio...
      </div>
    );
  }

  const theme = { ...DEFAULT_THEME, ...(data.theme ?? {}) };
  const settings = { ...DEFAULT_SETTINGS, ...data.settings };
  const activeSkinId = customSkin
    ? customSkin.manifest.id
    : resolveBuiltinSkinId(data.skin?.id || theme.preset);
  const activeSkinManifest =
    customSkin?.manifest ??
    (builtinBundle?.id === activeSkinId
      ? builtinBundle.manifest
      : getBuiltinSkinManifest(activeSkinId));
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

  // === Reusable Panel Sections ===

  const renderTrackList = (onPickSong?: () => void) => (
    <div className="flex h-full flex-col min-h-0">
      <div className="border-b border-border p-2.5 shrink-0">
        <Tabs value={leftTab} onValueChange={(v) => setLeftTab(v as LeftTab)}>
          <TabsList>
            <TabsTrigger value="all">全部({allEntriesInOrder.length})</TabsTrigger>
            <TabsTrigger value="b35">B35({data.b35.length})</TabsTrigger>
            <TabsTrigger value="b15">B15({data.b15.length})</TabsTrigger>
            <TabsTrigger value="oped">OP / ED</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {leftTab === "oped" ? (
          <>
            <button
              type="button"
              className={`w-full text-left rounded-lg border px-2.5 py-2 transition-colors cursor-pointer ${
                previewSlideTarget?.kind === "op" && previewSlideTarget.index === -1
                  ? "border-[var(--border-strong)] bg-accent"
                  : "border-transparent hover:bg-secondary"
              }`}
              onClick={() => {
                setPreviewSlideTarget({ kind: "op", index: -1 });
                setRightTab("oped");
              }}
            >
              <div className="text-xs font-semibold">默认开场总览卡片</div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                <span>50 曲绘墙</span>
                <span>{data.user.displayName}</span>
                <span className="font-mono font-semibold text-amber-500">
                  Rating {data.user.rating}
                </span>
              </div>
            </button>
            {(data.opSlides ?? []).map((s, i) => (
              <button
                key={`op_${i}`}
                type="button"
                className={`w-full text-left rounded-lg border px-2.5 py-2 transition-colors cursor-pointer ${
                  previewSlideTarget?.kind === "op" && previewSlideTarget.index === i
                    ? "border-[var(--border-strong)] bg-accent"
                    : "border-transparent hover:bg-secondary"
                }`}
                onClick={() => {
                  setPreviewSlideTarget({ kind: "op", index: i });
                  setRightTab("oped");
                }}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                    OP #{i + 1}
                  </Badge>
                  <span className="truncate">{s.title || "未命名"}</span>
                </div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">{s.durationSec}s</div>
              </button>
            ))}
            {(data.edSlides ?? []).map((s, i) => (
              <button
                key={`ed_${i}`}
                type="button"
                className={`w-full text-left rounded-lg border px-2.5 py-2 transition-colors cursor-pointer ${
                  previewSlideTarget?.kind === "ed" && previewSlideTarget.index === i
                    ? "border-[var(--border-strong)] bg-accent"
                    : "border-transparent hover:bg-secondary"
                }`}
                onClick={() => {
                  setPreviewSlideTarget({ kind: "ed", index: i });
                  setRightTab("oped");
                }}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                    ED #{i + 1}
                  </Badge>
                  <span className="truncate">{s.title || "未命名"}</span>
                </div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">{s.durationSec}s</div>
              </button>
            ))}
          </>
        ) : (
          filteredList.map((entry) => {
            const k = entryKey(entry);
            const isSelected = !previewSlideTarget && activeEntry && entryKey(activeEntry) === k;
            const rankBadge = getRankBadgeKey(entry.achievement);
            const fcBadge = getFcBadgeKey(entry.fc);
            const fsBadge = getFsBadgeKey(entry.fs);
            const isSyncOnly = (entry.fs ?? "").toLowerCase() === "sync";
            const isDraggingThis = draggingKey === k;
            const dropPos = dragOverState?.key === k ? dragOverState.position : null;
            const draggingEntry = draggingKey
              ? allEntriesInOrder.find((item) => entryKey(item) === draggingKey) ?? null
              : null;
            const canDropHere = Boolean(draggingEntry && draggingEntry.section === entry.section);

            return (
              <div
                key={k}
                draggable
                data-testid={`song-item-${k}`}
                data-song-key={k}
                data-section={entry.section}
                data-rank={entry.rank}
                role="button"
                tabIndex={0}
                onDragStart={(e) => {
                  setDraggingKey(k);
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", k);
                }}
                onDragOver={(e) => {
                  if (!canDropHere || draggingKey === k) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pos: "before" | "after" =
                    e.clientY - rect.top < rect.height / 2 ? "before" : "after";
                  if (dragOverState?.key !== k || dragOverState.position !== pos) {
                    setDragOverState({ key: k, position: pos });
                  }
                }}
                onDragLeave={() => {
                  if (dragOverState?.key === k) {
                    setDragOverState(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const srcKey = draggingKey || e.dataTransfer.getData("text/plain");
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pos: "before" | "after" =
                    dragOverState?.key === k
                      ? dragOverState.position
                      : e.clientY - rect.top < rect.height / 2
                        ? "before"
                        : "after";
                  if (srcKey && srcKey !== k) {
                    reorderEntryInSection(srcKey, k, pos);
                  }
                  setDraggingKey(null);
                  setDragOverState(null);
                }}
                onDragEnd={() => {
                  setDraggingKey(null);
                  setDragOverState(null);
                }}
                onClick={() => {
                  setPreviewSlideTarget(null);
                  setSelectedKey(k);
                  onPickSong?.();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    setPreviewSlideTarget(null);
                    setSelectedKey(k);
                    onPickSong?.();
                  }
                }}
                className={`group relative flex items-center gap-1.5 rounded-lg border px-1.5 py-1.5 transition-colors cursor-pointer select-none ${
                  isSelected
                    ? "border-[var(--border-strong)] bg-accent"
                    : "border-transparent hover:bg-secondary"
                } ${entry.hidden ? "opacity-45" : ""} ${isDraggingThis ? "opacity-40 scale-[0.99]" : ""}`}
              >
                {dropPos === "before" && (
                  <div className="pointer-events-none absolute -top-0.5 left-1.5 right-1.5 h-0.5 rounded-full bg-sky-500 shadow-[0_0_6px_rgba(14,165,233,0.8)]" />
                )}
                {dropPos === "after" && (
                  <div className="pointer-events-none absolute -bottom-0.5 left-1.5 right-1.5 h-0.5 rounded-full bg-sky-500 shadow-[0_0_6px_rgba(14,165,233,0.8)]" />
                )}
                <span
                  className="shrink-0 text-muted-foreground/45 group-hover:text-muted-foreground cursor-grab active:cursor-grabbing"
                  title="拖拽调整同区播放顺序"
                  aria-hidden="true"
                >
                  <GripVertical className="h-3.5 w-3.5" />
                </span>
                <img
                  className="h-9 w-9 shrink-0 rounded-md bg-secondary object-cover"
                  loading="lazy"
                  draggable={false}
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
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="truncate text-xs font-semibold text-foreground leading-tight">
                      {entry.title}
                    </span>
                    {entry.comment?.trim() && (
                      <Badge variant="secondary" className="shrink-0 px-1 py-0 text-[9px] leading-3.5">
                        评语
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-1 flex-nowrap overflow-hidden">
                    <span
                      className={`inline-flex shrink-0 items-center rounded px-1 py-0 text-[10px] font-semibold leading-4 border ${
                        entry.section === "b15"
                          ? "border-sky-500/35 bg-sky-500/15 text-sky-600 dark:text-sky-400"
                          : "border-pink-500/35 bg-pink-500/15 text-pink-600 dark:text-pink-400"
                      }`}
                    >
                      {entry.section.toUpperCase()} #{entry.rank}
                    </span>
                    <span
                      className={`inline-flex shrink-0 items-center rounded px-1 py-0 text-[10px] font-mono font-bold leading-4 ${getDifficultyBadgeClass(
                        entry.chartIndex,
                      )}`}
                    >
                      {entry.detailLevel.toFixed(1)}
                    </span>
                    <span className="inline-flex shrink-0 items-center rounded border border-amber-500/35 bg-amber-500/15 px-1 py-0 text-[10px] font-mono font-semibold leading-4 text-amber-600 dark:text-amber-400">
                      {entry.rating}
                    </span>
                    <img
                      src={`${BADGE_ASSET_BASE}/${rankBadge}.png`}
                      alt={rankBadge}
                      data-testid="badge-rank"
                      draggable={false}
                      className="h-[15px] w-auto shrink-0 object-contain"
                    />
                    {fcBadge && (
                      <img
                        src={`${BADGE_ASSET_BASE}/${fcBadge}.png`}
                        alt={fcBadge}
                        data-testid="badge-fc"
                        draggable={false}
                        className="h-[15px] w-auto shrink-0 object-contain"
                      />
                    )}
                    {fsBadge && (
                      <img
                        src={`${BADGE_ASSET_BASE}/${fsBadge}.png`}
                        alt={fsBadge}
                        data-testid="badge-fs"
                        draggable={false}
                        className="h-[15px] w-auto shrink-0 object-contain"
                      />
                    )}
                    {isSyncOnly && (
                      <span className="inline-flex shrink-0 items-center rounded border border-sky-500/35 bg-sky-500/15 px-1 py-0 text-[9px] font-semibold leading-3.5 text-sky-500">
                        SYNC
                      </span>
                    )}
                  </div>
                </div>
                <div
                  className="shrink-0 opacity-60 group-hover:opacity-100"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground cursor-pointer"
                    title={entry.hidden ? "在视频中显示" : "在视频中隐藏此曲"}
                    onClick={() => updateEntry(entry, { hidden: !entry.hidden })}
                  >
                    {entry.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  const renderSongInspector = () =>
    activeEntry ? (
      <div className="space-y-3.5">
        <div className="rounded-lg border border-border bg-secondary p-3 space-y-1.5">
          <div className="truncate text-xs font-semibold text-foreground">{activeEntry.title}</div>
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            <span
              className={`inline-flex items-center rounded px-1 py-0 text-[10px] font-semibold leading-4 border ${
                activeEntry.section === "b15"
                  ? "border-sky-500/35 bg-sky-500/15 text-sky-600 dark:text-sky-400"
                  : "border-pink-500/35 bg-pink-500/15 text-pink-600 dark:text-pink-400"
              }`}
            >
              {activeEntry.section.toUpperCase()} #{activeEntry.rank}
            </span>
            <span
              className={`inline-flex items-center rounded px-1 py-0 text-[10px] font-mono font-bold leading-4 ${getDifficultyBadgeClass(
                activeEntry.chartIndex,
              )}`}
            >
              {activeEntry.detailLevel.toFixed(1)}
            </span>
            <span className="font-mono text-[11px] font-semibold text-foreground">{activeEntry.score}</span>
            <span className="inline-flex items-center rounded border border-amber-500/35 bg-amber-500/15 px-1 py-0 text-[10px] font-mono font-semibold leading-4 text-amber-600 dark:text-amber-400">
              {activeEntry.rating}
            </span>
            <img
              src={`${BADGE_ASSET_BASE}/${getRankBadgeKey(activeEntry.achievement)}.png`}
              alt={getRankBadgeKey(activeEntry.achievement)}
              className="h-[15px] w-auto shrink-0 object-contain"
            />
            {getFcBadgeKey(activeEntry.fc) && (
              <img
                src={`${BADGE_ASSET_BASE}/${getFcBadgeKey(activeEntry.fc)}.png`}
                alt={getFcBadgeKey(activeEntry.fc) ?? ""}
                className="h-[15px] w-auto shrink-0 object-contain"
              />
            )}
            {getFsBadgeKey(activeEntry.fs) && (
              <img
                src={`${BADGE_ASSET_BASE}/${getFsBadgeKey(activeEntry.fs)}.png`}
                alt={getFsBadgeKey(activeEntry.fs) ?? ""}
                className="h-[15px] w-auto shrink-0 object-contain"
              />
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-muted-foreground">起点秒数（留空自动）</label>
            <Input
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
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-muted-foreground">单曲时长 (秒)</label>
            <Input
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

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
            <span>心得体会 / 单曲评语（实时上屏）</span>
            <span className="font-mono">{activeEntry.comment?.length || 0} 字</span>
          </div>
          <Textarea
            placeholder="例如：尾杀交互终于糊过去了！个人最爽的一张 14+ 谱面..."
            value={activeEntry.comment ?? ""}
            onChange={(e) => updateEntry(activeEntry, { comment: e.target.value })}
          />
        </div>

        <div className="space-y-2 rounded-lg border border-border bg-secondary p-3">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-muted-foreground">单曲流速覆盖</span>
            <span className="font-mono font-semibold text-foreground">
              {(activeEntry.hiSpeed ?? settings.hiSpeed).toFixed(2)}
            </span>
          </div>
          <Slider
            min={4}
            max={9.5}
            step={0.25}
            value={[activeEntry.hiSpeed ?? settings.hiSpeed]}
            onValueChange={([val]) => updateEntry(activeEntry, { hiSpeed: val })}
          />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-border bg-secondary px-3 py-2.5 text-xs">
          <span>在成品视频中隐藏此曲</span>
          <Switch
            checked={Boolean(activeEntry.hidden)}
            onCheckedChange={(checked) => updateEntry(activeEntry, { hidden: checked })}
          />
        </div>
      </div>
    ) : null;

  const renderSkinInspector = () => (
    <div className="space-y-3.5">
      <div className="space-y-2">
        <div className="text-[11px] font-medium text-muted-foreground">
          选择内置皮肤（即时切换 16:9 画布）
        </div>
        {FLAGSHIP_SKINS.map((preset) => {
          const active = !customSkin && activeSkinId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`skin-card-${preset.id}`}
              className={`w-full text-left rounded-lg border p-3 transition-colors cursor-pointer flex items-start justify-between gap-2.5 ${
                active
                  ? "border-foreground bg-accent"
                  : "border-border bg-secondary hover:bg-accent/70"
              }`}
              onClick={() => {
                clearCustomSkin();
                setData({
                  ...data,
                  theme: { ...theme, preset: preset.id },
                  skin: { id: preset.id },
                });
              }}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-foreground">{preset.name}</span>
                  <Badge variant="outline">{preset.badge}</Badge>
                </div>
                <div className="text-[11px] leading-snug text-muted-foreground">{preset.subtitle}</div>
                <div className="flex items-center gap-1 pt-0.5">
                  {preset.colors.map((c) => (
                    <span
                      key={c}
                      className="h-2.5 w-2.5 rounded-full border border-white/25"
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
              <span
                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-[var(--border-strong)]"
                }`}
              >
                {active && <Check className="h-2.5 w-2.5" />}
              </span>
            </button>
          );
        })}
      </div>

      {/* Custom .zip Skin Pack Drag & Drop */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-muted-foreground">自定义皮肤包 (.zip)</span>
          <Button variant="outline" size="sm" onClick={handleDownloadSkinTemplate}>
            <Package className="h-3 w-3" />
            下载皮肤模板
          </Button>
        </div>

        {skinError && (
          <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-400">
            {skinError}
          </div>
        )}

        {customSkin && (
          <div className="space-y-1.5 rounded-lg border border-foreground bg-accent p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <FileArchive className="h-3.5 w-3.5 shrink-0 text-foreground" />
                <strong className="truncate text-xs">{customSkin.manifest.name}</strong>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                onClick={() => {
                  clearCustomSkin();
                  setData({ ...data, skin: { id: resolveBuiltinSkinId(theme.preset) } });
                }}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="text-[11px] text-muted-foreground">
              {customSkin.sourceLabel} / 已热加载 {customSkin.loadedAssetCount} 项素材
              {customSkin.loadedFonts.length > 0 ? `（含 ${customSkin.loadedFonts.length} 份字体）` : ""}
            </div>
          </div>
        )}

        <label
          className={`flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed px-3 py-4 text-center cursor-pointer transition-colors ${
            skinDragging
              ? "border-foreground bg-accent"
              : "border-[var(--border-strong)] bg-secondary/60 hover:bg-secondary"
          }`}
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
          <FileArchive className="h-5 w-5 text-muted-foreground" />
          <div className="text-xs font-medium text-foreground">拖入 .zip 皮肤包，或点击选择</div>
          <div className="text-[11px] text-muted-foreground">
            本地 JSZip 解压 / 60fps 实时预览 / 支持自定义字体与贴图
          </div>
          <input
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleLoadSkinZipFile(file);
              e.currentTarget.value = "";
            }}
          />
        </label>
      </div>

      {/* Style fine-tuning */}
      <div className="space-y-2 rounded-lg border border-border bg-secondary p-3">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-medium text-muted-foreground">评语字号</span>
          <span className="font-mono font-semibold">{theme.commentFontSize ?? 22}px</span>
        </div>
        <Slider
          min={16}
          max={30}
          step={1}
          value={[theme.commentFontSize ?? 22]}
          onValueChange={([v]) => setData({ ...data, theme: { ...theme, commentFontSize: v } })}
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between rounded-lg border border-border bg-secondary px-3 py-2 text-xs">
          <span>显示 DX 分数与星级</span>
          <Switch
            checked={theme.showDxScore !== false}
            onCheckedChange={(v) => setData({ ...data, theme: { ...theme, showDxScore: v } })}
          />
        </div>
        <div className="flex items-center justify-between rounded-lg border border-border bg-secondary px-3 py-2 text-xs">
          <span>显示谱师 (Notes Designer)</span>
          <Switch
            checked={theme.showCharter !== false}
            onCheckedChange={(v) => setData({ ...data, theme: { ...theme, showCharter: v } })}
          />
        </div>
        <div className="flex items-center justify-between rounded-lg border border-border bg-secondary px-3 py-2 text-xs">
          <span>显示底部进度条</span>
          <Switch
            checked={theme.showProgressBar !== false}
            onCheckedChange={(v) => setData({ ...data, theme: { ...theme, showProgressBar: v } })}
          />
        </div>
      </div>
    </div>
  );

  const renderOpEdInspector = () => (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-muted-foreground">片头幻灯片 (OP)</span>
          <Button
            variant="outline"
            size="sm"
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
            <Plus className="h-3 w-3" /> 添加 OP 页
          </Button>
        </div>

        {(data.opSlides ?? []).length === 0 && (
          <div className="rounded-lg border border-border bg-secondary px-3 py-2 text-xs text-muted-foreground">
            未添加自定义 OP 时，默认使用 5 秒开场总览卡片。
          </div>
        )}

        {(data.opSlides ?? []).map((slide, idx) => (
          <div key={idx} className="space-y-2 rounded-lg border border-border bg-secondary p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">OP #{idx + 1}</span>
              <div className="flex gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPreviewSlideTarget({ kind: "op", index: idx })}
                >
                  预览
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    updateSlides(
                      "op",
                      (data.opSlides ?? []).filter((_, i) => i !== idx),
                    );
                    setPreviewSlideTarget(null);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            <Input
              placeholder="主标题"
              value={slide.title}
              onChange={(e) => {
                const next = [...(data.opSlides ?? [])];
                next[idx] = { ...slide, title: e.target.value };
                updateSlides("op", next);
              }}
            />
            <Input
              placeholder="副标题"
              value={slide.subtitle ?? ""}
              onChange={(e) => {
                const next = [...(data.opSlides ?? [])];
                next[idx] = { ...slide, subtitle: e.target.value };
                updateSlides("op", next);
              }}
            />
            <Textarea
              className="min-h-[56px]"
              placeholder="正文内容"
              value={slide.body ?? ""}
              onChange={(e) => {
                const next = [...(data.opSlides ?? [])];
                next[idx] = { ...slide, body: e.target.value };
                updateSlides("op", next);
              }}
            />
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-muted-foreground">
                <span>持续时长</span>
                <span className="font-mono">{slide.durationSec}s</span>
              </div>
              <Slider
                min={2}
                max={12}
                step={1}
                value={[slide.durationSec]}
                onValueChange={([v]) => {
                  const next = [...(data.opSlides ?? [])];
                  next[idx] = { ...slide, durationSec: v };
                  updateSlides("op", next);
                }}
              />
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-muted-foreground">片尾幻灯片 (ED)</span>
          <Button
            variant="outline"
            size="sm"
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
            <Plus className="h-3 w-3" /> 添加 ED 页
          </Button>
        </div>

        {(data.edSlides ?? []).map((slide, idx) => (
          <div key={idx} className="space-y-2 rounded-lg border border-border bg-secondary p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">ED #{idx + 1}</span>
              <div className="flex gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPreviewSlideTarget({ kind: "ed", index: idx })}
                >
                  预览
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    updateSlides(
                      "ed",
                      (data.edSlides ?? []).filter((_, i) => i !== idx),
                    );
                    setPreviewSlideTarget(null);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            <Input
              placeholder="主标题"
              value={slide.title}
              onChange={(e) => {
                const next = [...(data.edSlides ?? [])];
                next[idx] = { ...slide, title: e.target.value };
                updateSlides("ed", next);
              }}
            />
            <Textarea
              className="min-h-[56px]"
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
    </div>
  );

  const renderEngineInspector = () => (
    <div className="space-y-3.5">
      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1.5">
          <label className="text-[11px] font-medium text-muted-foreground">分辨率</label>
          <Select
            value={settings.height <= 720 ? "720p" : "1080p"}
            onValueChange={(v) =>
              setData({
                ...data,
                settings: {
                  ...settings,
                  width: v === "720p" ? 1280 : 1920,
                  height: v === "720p" ? 720 : 1080,
                },
              })
            }
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1080p">1080p (1920×1080)</SelectItem>
              <SelectItem value="720p">720p (1280×720)</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] font-medium text-muted-foreground">帧率</label>
          <Select
            value={String(settings.fps)}
            onValueChange={(v) => setData({ ...data, settings: { ...settings, fps: Number(v) } })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="60">60 fps</SelectItem>
              <SelectItem value="30">30 fps</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-2 rounded-lg border border-border bg-secondary p-3">
        <div className="flex justify-between text-[11px]">
          <span className="font-medium text-muted-foreground">全局流速 (hiSpeed)</span>
          <span className="font-mono font-semibold">{settings.hiSpeed}</span>
        </div>
        <Slider
          min={4}
          max={9.5}
          step={0.25}
          value={[settings.hiSpeed]}
          onValueChange={([v]) => setData({ ...data, settings: { ...settings, hiSpeed: v } })}
        />
      </div>

      <div className="space-y-2 rounded-lg border border-border bg-secondary p-3">
        <div className="flex justify-between text-[11px]">
          <span className="font-medium text-muted-foreground">默认单曲时长</span>
          <span className="font-mono font-semibold">{settings.clipDurationSec}s</span>
        </div>
        <Slider
          min={6}
          max={20}
          step={1}
          value={[settings.clipDurationSec]}
          onValueChange={([v]) =>
            setData({ ...data, settings: { ...settings, clipDurationSec: v } })
          }
        />
      </div>

      <div className="space-y-1.5">
        <label className="text-[11px] font-medium text-muted-foreground">谱面镜像</label>
        <Select
          value={settings.mirrorMode ?? "none"}
          onValueChange={(v) =>
            setData({
              ...data,
              settings: { ...settings, mirrorMode: v as MirrorModeOption },
            })
          }
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">关闭（原谱）</SelectItem>
            <SelectItem value="horizontal">左右镜像</SelectItem>
            <SelectItem value="vertical">上下镜像</SelectItem>
            <SelectItem value="rotate180">旋转 180°</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5 rounded-lg border border-border bg-secondary p-2.5">
          <div className="flex justify-between text-[11px]">
            <span className="text-muted-foreground">原曲音量</span>
            <span className="font-mono">{Math.round(settings.musicVolume * 100)}%</span>
          </div>
          <Slider
            min={0}
            max={1}
            step={0.05}
            value={[settings.musicVolume]}
            onValueChange={([v]) => setData({ ...data, settings: { ...settings, musicVolume: v } })}
          />
        </div>
        <div className="space-y-1.5 rounded-lg border border-border bg-secondary p-2.5">
          <div className="flex justify-between text-[11px]">
            <span className="text-muted-foreground">打击音</span>
            <span className="font-mono">{Math.round(settings.sfxVolume * 100)}%</span>
          </div>
          <Slider
            min={0}
            max={1}
            step={0.05}
            value={[settings.sfxVolume]}
            onValueChange={([v]) => setData({ ...data, settings: { ...settings, sfxVolume: v } })}
          />
        </div>
      </div>

      <div className="space-y-2 rounded-lg border border-border bg-secondary p-3">
        <div className="flex justify-between text-[11px]">
          <span className="font-medium text-muted-foreground">音频偏移校准 (musicOffsetMs)</span>
          <span className="font-mono font-semibold">
            {(settings.musicOffsetMs ?? 0) > 0
              ? `+${settings.musicOffsetMs}`
              : settings.musicOffsetMs ?? 0}
            ms
          </span>
        </div>
        <Slider
          min={-200}
          max={200}
          step={5}
          value={[settings.musicOffsetMs ?? 0]}
          onValueChange={([v]) =>
            setData({
              ...data,
              settings: { ...settings, musicOffsetMs: v },
            })
          }
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between rounded-lg border border-border bg-secondary px-3 py-2 text-xs">
          <span>Touch 烟花特效</span>
          <Switch
            checked={settings.showFireworks !== false}
            onCheckedChange={(v) => setData({ ...data, settings: { ...settings, showFireworks: v } })}
          />
        </div>
        <div className="flex items-center justify-between rounded-lg border border-border bg-secondary px-3 py-2 text-xs">
          <span>打击光效</span>
          <Switch
            checked={settings.showHitEffect !== false}
            onCheckedChange={(v) => setData({ ...data, settings: { ...settings, showHitEffect: v } })}
          />
        </div>
        <div className="flex items-center justify-between rounded-lg border border-border bg-secondary px-3 py-2 text-xs">
          <span>粉色 Slide 星头</span>
          <Switch
            checked={Boolean(settings.pinkSlideStart)}
            onCheckedChange={(v) =>
              setData({ ...data, settings: { ...settings, pinkSlideStart: v } })
            }
          />
        </div>
      </div>
    </div>
  );

  const stageElement = (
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
      compact={isMobile}
      onChangeClipStart={(sec) => {
        if (activeEntry) updateEntry(activeEntry, { clipStartSec: sec });
      }}
    />
  );

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-background text-foreground">
      {/* Top Pro Studio Header (Desktop + Mobile adaptive) */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3 lg:px-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-2 font-semibold text-sm tracking-tight shrink-0">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            <span>B50 Studio</span>
            <Badge
              variant={adapter.kind === "desktop" ? "success" : "secondary"}
              className="hidden sm:inline-flex"
            >
              {adapter.label}
            </Badge>
          </div>
          <span className="hidden md:inline-block h-4 w-px bg-[var(--border-strong)]" />
          <div className="hidden md:flex items-center gap-2 truncate text-xs text-muted-foreground">
            <strong className="text-foreground">{data.user.displayName}</strong>
            <span className="inline-flex items-center rounded border border-amber-500/35 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-600 dark:text-amber-400">
              Rating {data.user.rating}
            </span>
            <span className="hidden xl:inline-flex items-center gap-1.5 text-[11px]">
              <span>
                B35 {data.user.b35Sum} + B15 {data.user.b15Sum}
              </span>
              <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-mono">
                {playbackItems.length} 首
              </Badge>
            </span>
          </div>
          <Badge variant="secondary" className="hidden sm:inline-flex md:hidden font-mono">
            {data.user.rating}
          </Badge>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="hidden xl:inline pr-1 text-[11px] text-muted-foreground">{saveStatus}</span>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => setUiTheme((t) => (t === "dark" ? "light" : "dark"))}
            title={uiTheme === "dark" ? "切换至清爽亮色模式" : "切换至炭黑专业模式"}
            data-testid="theme-toggle-btn"
          >
            {uiTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>

          <Button
            variant="ghost"
            size="sm"
            className="hidden sm:inline-flex"
            onClick={() => {
              localStorage.removeItem(DRAFT_STORAGE_KEY);
              void loadSampleData();
            }}
            title="重置为内置演示数据"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">重置</span>
          </Button>

          <Button variant="secondary" size="sm" onClick={() => setShowImport(true)}>
            <Upload className="h-3.5 w-3.5" />
            <span>{isMobile ? "导入" : "导入成绩"}</span>
          </Button>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowSequencePreview(true)}
            data-testid="open-sequence-preview-btn"
            title="纯浏览器 60fps 全片预览"
          >
            <Play className="h-3.5 w-3.5" />
            <span>{isMobile ? "预览" : "成片预览"}</span>
          </Button>

          <Button
            variant="default"
            size="sm"
            onClick={() => setShowExport(true)}
            data-testid="open-export-btn"
          >
            {adapter.kind === "desktop" ? (
              <Cpu className="h-3.5 w-3.5" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>
              {isMobile
                ? "导出"
                : adapter.kind === "desktop"
                  ? "本机直渲 / 导出"
                  : "导出视频"}
            </span>
          </Button>
        </div>
      </header>

      {/* Main Workspace: Desktop 3-Pane vs Mobile CapCut Split-Screen */}
      {!isMobile ? (
        <div className="flex flex-1 min-h-0">
          {/* Left Track List */}
          <aside className="w-[332px] shrink-0 border-r border-border bg-card flex flex-col min-h-0">
            {renderTrackList()}
          </aside>

          {/* Center Pure Canvas Stage */}
          {stageElement}

          {/* Right Inspector */}
          <aside className="w-[330px] shrink-0 border-l border-border bg-card flex flex-col min-h-0">
            <div className="border-b border-border p-2.5 shrink-0">
              <Tabs value={rightTab} onValueChange={(v) => setRightTab(v as RightTab)}>
                <TabsList>
                  <TabsTrigger value="song" data-testid="inspector-tab-song">
                    单曲
                  </TabsTrigger>
                  <TabsTrigger value="skin" data-testid="inspector-tab-skin">
                    皮肤
                  </TabsTrigger>
                  <TabsTrigger value="oped" data-testid="inspector-tab-oped">
                    OP / ED
                  </TabsTrigger>
                  <TabsTrigger value="engine" data-testid="inspector-tab-engine">
                    规格
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5">
              {rightTab === "song" && renderSongInspector()}
              {rightTab === "skin" && renderSkinInspector()}
              {rightTab === "oped" && renderOpEdInspector()}
              {rightTab === "engine" && renderEngineInspector()}
            </div>
          </aside>
        </div>
      ) : (
        <div className="flex flex-1 flex-col min-h-0">
          {/* Sticky Upper Half: Live 16:9 Canvas + Touch Waveform */}
          {stageElement}

          {/* Scrollable Lower Half: Active Tab Panel */}
          <div className="flex-1 overflow-y-auto bg-background">
            {mobileTab === "list" && renderTrackList(() => setMobileTab("song"))}
            {mobileTab === "song" && <div className="p-3.5">{renderSongInspector()}</div>}
            {mobileTab === "skin" && <div className="p-3.5">{renderSkinInspector()}</div>}
            {mobileTab === "more" && (
              <div className="space-y-5 p-3.5">
                {renderOpEdInspector()}
                <div className="border-t border-border pt-4">{renderEngineInspector()}</div>
              </div>
            )}
          </div>

          {/* CapCut Mobile Bottom Navigation Bar */}
          <nav className="grid h-14 shrink-0 grid-cols-4 border-t border-border bg-card px-1.5 py-1">
            {(
              [
                ["list", "曲单", ListMusic],
                ["song", "单曲", SlidersHorizontal],
                ["skin", "皮肤", Palette],
                ["more", "OP / 规格", Cpu],
              ] as const
            ).map(([id, label, Icon]) => {
              const active = mobileTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`mobile-tab-${id}`}
                  className={`flex flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                    active ? "bg-accent text-foreground" : "text-muted-foreground"
                  }`}
                  onClick={() => setMobileTab(id)}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      )}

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

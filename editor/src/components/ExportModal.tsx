import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  ExternalLink,
  FolderOpen,
  Github,
  LogOut,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Square,
  UploadCloud,
} from "lucide-react";
import {
  DEFAULT_SETTINGS,
  type B50Data,
  type B50RenderSettings,
  type MirrorModeOption,
} from "@shared-types";
import {
  blobToBase64,
  type DesktopStatus,
  type LocalRenderJobState,
  type StudioAdapter,
} from "../adapter";
import {
  GITHUB_APP_INSTALL_URL,
  GITHUB_APP_SLUG,
  buildGitHubOAuthUrl,
  checkAppInstallation,
  commitB50Json,
  ensureRepoFromTemplate,
  getGitHubUser,
  listLatestReleases,
  listRecentRuns,
  listUserRepos,
  triggerWorkflowDispatch,
  type AppInstallationStatus,
  type GitHubReleaseInfo,
  type GitHubRepoItem,
  type GitHubRunInfo,
  type GitHubUser,
} from "../github-api";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Slider } from "./ui/slider";
import { Switch } from "./ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";

export const GH_TOKEN_STORAGE = "msh_b50_gh_token";
const GH_REPO_STORAGE = "msh_b50_gh_repo";
export const GH_OAUTH_STATE_KEY = "msh_b50_gh_oauth_state";
export const GH_OAUTH_OPEN_EXPORT_KEY = "msh_b50_open_export_after_oauth";

const TEMPLATE_CREATE_URL =
  "https://github.com/new?template_name=maimai-b50-video-template&template_owner=bakapiano&name=my-maimai-b50-video&visibility=public";

function buildTemplateCreateUrl(name: string, isPrivate: boolean): string {
  const safeName = encodeURIComponent(name.trim() || "my-maimai-b50-video");
  const visibility = isPrivate ? "private" : "public";
  return `https://github.com/new?template_name=maimai-b50-video-template&template_owner=bakapiano&name=${safeName}&visibility=${visibility}`;
}

export interface CustomSkinZipHandle {
  name: string;
  blob: Blob;
  skinId: string;
  skinName: string;
}

export function ExportModal({
  adapter,
  data,
  customSkinZip,
  ghToken,
  ghUser,
  onSetGhAuth,
  onUpdateSettings,
  onOpenSequencePreview: _onOpenSequencePreview,
  onClose,
}: {
  adapter: StudioAdapter;
  data: B50Data;
  customSkinZip: CustomSkinZipHandle | null;
  ghToken: string;
  ghUser: GitHubUser | null;
  onSetGhAuth: (token: string, user: GitHubUser | null) => void;
  onUpdateSettings?: (patch: Partial<B50RenderSettings>) => void;
  onOpenSequencePreview?: () => void;
  onClose: () => void;
}) {
  const isDesktop = adapter.kind === "desktop";
  const [tab, setTab] = useState<"local" | "github" | "manual">(isDesktop ? "local" : "github");
  const [showAdvancedSpecs, setShowAdvancedSpecs] = useState(false);
  const settings = { ...DEFAULT_SETTINGS, ...data.settings };

  useEffect(() => {
    if (isDesktop) setTab("local");
  }, [isDesktop]);

  // Desktop local render state
  const [desktopStatus, setDesktopStatus] = useState<DesktopStatus | null>(null);
  const [encoder, setEncoder] = useState<string>("auto");
  const [concurrency, setConcurrency] = useState<number>(2);
  const [outputDir, setOutputDir] = useState<string>("");
  const [localJob, setLocalJob] = useState<LocalRenderJobState | null>(null);
  const [localBusy, setLocalBusy] = useState(false);
  const unsubRef = useRef<(() => void) | null>(null);

  // GitHub OAuth / PAT state
  const [manualPat, setManualPat] = useState("");
  const [showPatFallback, setShowPatFallback] = useState(false);
  const [repos, setRepos] = useState<GitHubRepoItem[]>([]);
  const [repoName, setRepoName] = useState(
    () => localStorage.getItem(GH_REPO_STORAGE) || "my-maimai-b50-video",
  );
  const [isPrivate, setIsPrivate] = useState(false);
  const [b50UrlOverride, setB50UrlOverride] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [runs, setRuns] = useState<GitHubRunInfo[]>([]);
  const [releases, setReleases] = useState<GitHubReleaseInfo[]>([]);
  const [appInstall, setAppInstall] = useState<AppInstallationStatus | null>(null);
  const [checkingInstall, setCheckingInstall] = useState(false);

  useEffect(() => {
    return () => {
      unsubRef.current?.();
    };
  }, []);

  useEffect(() => {
    if (!isDesktop) return;
    let cancelled = false;
    adapter.getDesktopStatus().then((st) => {
      if (cancelled || !st) return;
      setDesktopStatus(st);
      setEncoder(st.recommendedEncoder || "auto");
      setConcurrency(st.recommendedConcurrency || 2);
      setOutputDir(st.defaultOutputDir || "");
    });
    return () => {
      cancelled = true;
    };
  }, [adapter, isDesktop]);

  useEffect(() => {
    if (!ghToken) {
      setRepos([]);
      return;
    }
    let cancelled = false;
    listUserRepos(ghToken).then((list) => {
      if (cancelled) return;
      setRepos(list);
      const saved = localStorage.getItem(GH_REPO_STORAGE);
      if (!saved && list.length > 0) {
        const matched = list.find(
          (r) => r.name.toLowerCase().includes("b50") || r.name.toLowerCase().includes("maimai"),
        );
        if (matched) setRepoName(matched.name);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [ghToken]);

  const runInstallationCheck = useCallback(
    async (tok: string, owner: string, targetRepo: string, alsoRefreshRepos = false) => {
      if (!tok || !owner) {
        setAppInstall(null);
        return;
      }
      setCheckingInstall(true);
      try {
        const [inst, fetchedRepos] = await Promise.all([
          checkAppInstallation(tok, owner, targetRepo),
          alsoRefreshRepos ? listUserRepos(tok) : Promise.resolve(null),
        ]);
        setAppInstall(inst);
        if (fetchedRepos) {
          setRepos(fetchedRepos);
        }
        // If user has authorized repos and current repoName isn't authorized yet, auto-pick a matching authorized repo once when no explicit saved repo matches
        if (
          inst.isAppToken &&
          inst.installed &&
          !inst.repoAuthorized &&
          inst.authorizedRepos.length > 0 &&
          !localStorage.getItem(GH_REPO_STORAGE)
        ) {
          const preferred =
            inst.authorizedRepos.find(
              (n) =>
                n.toLowerCase() === "maimai-b50-video-template" ||
                n.toLowerCase().includes("b50") ||
                n.toLowerCase().includes("maimai"),
            ) ?? inst.authorizedRepos[0];
          if (preferred) setRepoName(preferred);
        }
      } finally {
        setCheckingInstall(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!ghToken || !ghUser?.login) {
      setAppInstall(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      void runInstallationCheck(ghToken, ghUser.login, repoName.trim() || "my-maimai-b50-video");
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [ghToken, ghUser?.login, repoName, runInstallationCheck]);

  const quickRepoChips = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (name: string) => {
      const k = name.toLowerCase();
      if (!name || seen.has(k)) return;
      seen.add(k);
      out.push(name);
    };
    for (const name of appInstall?.authorizedRepos ?? []) add(name);
    for (const r of repos) {
      if (
        r.name.toLowerCase() === "maimai-b50-video-template" ||
        r.name.toLowerCase().includes("b50") ||
        r.name.toLowerCase().includes("maimai")
      ) {
        add(r.name);
      }
    }
    if (out.length < 4) {
      for (const r of repos) {
        add(r.name);
        if (out.length >= 6) break;
      }
    }
    return out.slice(0, 6);
  }, [appInstall?.authorizedRepos, repos]);

  const appAuthNeedsAction = Boolean(
    ghToken &&
      ghUser &&
      appInstall?.isAppToken &&
      (!appInstall.installed ||
        !appInstall.repoAuthorized ||
        appInstall.permissions.actions !== "write"),
  );

  const appAuthReady = Boolean(
    ghToken &&
      ghUser &&
      appInstall?.isAppToken &&
      appInstall.installed &&
      appInstall.repoAuthorized &&
      appInstall.permissions.actions === "write",
  );

  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `b50-${data.user.username || data.user.displayName || "export"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // === Desktop Local Render ===
  const handleStartLocalRender = async () => {
    setLocalBusy(true);
    setError("");
    setStatusMsg("");
    unsubRef.current?.();
    try {
      let skinZipBase64: string | undefined;
      if (customSkinZip) {
        setStatusMsg(`正在打包自定义皮肤 ${customSkinZip.name}...`);
        skinZipBase64 = await blobToBase64(customSkinZip.blob);
      }
      setStatusMsg("正在启动本机 FFmpeg 并行渲染...");
      const startRes = await adapter.startLocalRender({
        b50: data,
        skinZipBase64,
        encoder,
        concurrency,
        outputDir: outputDir.trim() || undefined,
      });

      setLocalJob({
        jobId: startRes.jobId,
        status: "running",
        phase: "intro",
        completedSteps: 0,
        totalSteps: startRes.totalSteps,
        percent: 0,
        currentTask: "初始化渲染流水线...",
        encoder: startRes.encoder,
        concurrency: startRes.concurrency,
        startedAt: new Date().toISOString(),
        outputDir: startRes.outputDir,
        outputPath: startRes.outputPath,
      });
      setStatusMsg("");

      unsubRef.current = adapter.subscribeLocalRender(
        startRes.jobId,
        (st) => {
          setLocalJob(st);
          if (st.status === "completed") {
            setLocalBusy(false);
            setStatusMsg(`本机渲染完成！视频已保存至：${st.outputPath}`);
          } else if (st.status === "failed") {
            setLocalBusy(false);
            setError(st.error || "本机渲染失败，请查看下方日志");
          } else if (st.status === "cancelled") {
            setLocalBusy(false);
            setStatusMsg("已取消本机渲染任务");
          }
        },
        (msg) => setStatusMsg(msg),
      );
    } catch (err) {
      setLocalBusy(false);
      setError((err as Error).message || String(err));
    }
  };

  const handleCancelLocalRender = async () => {
    if (!localJob || localJob.status !== "running") return;
    await adapter.cancelLocalRender(localJob.jobId).catch(() => {});
  };

  const handleOpenOutputFolder = async () => {
    setError("");
    try {
      await adapter.openLocalFolder(localJob?.outputPath || outputDir || desktopStatus?.defaultOutputDir);
    } catch (err) {
      setError((err as Error).message || String(err));
    }
  };

  // === GitHub OAuth & Cloud Render ===
  const handleStartGitHubOAuth = () => {
    const state =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    sessionStorage.setItem(GH_OAUTH_STATE_KEY, state);
    sessionStorage.setItem(GH_OAUTH_OPEN_EXPORT_KEY, "1");
    const redirectUri = adapter.getOAuthRedirectUri();
    window.location.href = buildGitHubOAuthUrl(redirectUri, state);
  };

  const handleApplyManualPat = async () => {
    const tok = manualPat.trim();
    if (!tok) return;
    setBusy(true);
    setError("");
    try {
      const user = await getGitHubUser(tok);
      localStorage.setItem(GH_TOKEN_STORAGE, tok);
      onSetGhAuth(tok, user);
      setManualPat("");
      setShowPatFallback(false);
      setStatusMsg(`已使用 PAT 连接 @${user.login}`);
    } catch (err) {
      setError((err as Error).message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLogoutGitHub = () => {
    localStorage.removeItem(GH_TOKEN_STORAGE);
    onSetGhAuth("", null);
    setRepos([]);
    setRuns([]);
    setReleases([]);
    setAppInstall(null);
    setStatusMsg("已断开 GitHub 登录");
  };

  const refreshStatus = async (tok: string, own: string, repo: string) => {
    const [rList, relList] = await Promise.all([
      listRecentRuns(tok, own, repo),
      listLatestReleases(tok, own, repo),
    ]);
    setRuns(rList);
    setReleases(relList);
  };

  const prepareDataWithUploadedSkin = async (): Promise<B50Data> => {
    if (!customSkinZip) return data;
    setStatusMsg(`正在上传自定义皮肤包 (${customSkinZip.name}) 到 24h 临时存储...`);
    const skinRes = await adapter.uploadSkinZip(customSkinZip.blob, customSkinZip.name);
    return {
      ...data,
      skin: {
        id: customSkinZip.skinId,
        url: skinRes.url,
      },
    } as B50Data;
  };

  const handleCloudRender = async (mode: "snapshot-dispatch" | "commit") => {
    const activeToken = ghToken.trim();
    if (!activeToken) {
      setError("请先点击「使用 GitHub 登录」，或在下方展开手动输入 PAT。");
      return;
    }
    const targetRepo = repoName.trim() || "my-maimai-b50-video";
    setBusy(true);
    setError("");
    setStatusMsg("");
    try {
      localStorage.setItem(GH_REPO_STORAGE, targetRepo);
      const user = ghUser ?? (await getGitHubUser(activeToken));
      if (!ghUser) onSetGhAuth(activeToken, user);

      const finalData = await prepareDataWithUploadedSkin();

      setStatusMsg(`已连接 @${user.login}，正在检查渲染仓库 ${user.login}/${targetRepo}...`);
      const repoRes = await ensureRepoFromTemplate(activeToken, user.login, targetRepo, isPrivate);
      if (repoRes.created) {
        setStatusMsg(`已从模板自动创建仓库 ${user.login}/${targetRepo}...`);
      }

      if (mode === "snapshot-dispatch") {
        let snapshotUrl = b50UrlOverride.trim();
        if (!snapshotUrl) {
          setStatusMsg("正在生成 24h b50.json 临时快照...");
          const snap = await adapter.uploadSnapshot(finalData);
          snapshotUrl = snap.url;
        }
        setStatusMsg("正在通过 workflow_dispatch 触发 10 路并行云渲染...");
        await triggerWorkflowDispatch(activeToken, user.login, targetRepo, {
          b50_url: snapshotUrl,
          resolution: finalData.settings.height <= 720 ? "720p" : "1080p",
          fps: finalData.settings.fps <= 30 ? "30" : "60",
          clip_duration: String(finalData.settings.clipDurationSec || 12),
          hi_speed: String(finalData.settings.hiSpeed || 7.0),
        });
        setStatusMsg("已通过 24h 快照触发云渲染！（快照有效期 24h，完成后自动发布 MP4 到 Releases）");
      } else {
        setStatusMsg("正在写入 data/b50.json 到你的仓库并触发 Actions 渲染...");
        await commitB50Json(
          activeToken,
          user.login,
          targetRepo,
          JSON.stringify(finalData, null, 2),
          `chore: update b50 video config (${finalData.user.displayName}, Rating ${finalData.user.rating})`,
        );
        setStatusMsg("已写入 data/b50.json，GitHub Actions 已开始 10 路并行渲染！");
      }

      await new Promise((r) => setTimeout(r, 1500));
      await refreshStatus(activeToken, user.login, targetRepo);
    } catch (err) {
      setError((err as Error).message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCheckRuns = async () => {
    if (!ghToken.trim()) return;
    setBusy(true);
    setError("");
    try {
      const user = ghUser ?? (await getGitHubUser(ghToken.trim()));
      if (!ghUser) onSetGhAuth(ghToken.trim(), user);
      await refreshStatus(ghToken.trim(), user.login, repoName.trim() || "my-maimai-b50-video");
    } catch (err) {
      setError((err as Error).message || String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[640px]">
        <DialogHeader>
          <DialogTitle>
            {isDesktop ? "本机直渲 & 导出" : "导出 & GitHub Actions 云渲染"}
          </DialogTitle>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={(v) => {
            setTab(v as "local" | "github" | "manual");
            setError("");
          }}
          className="flex flex-col overflow-hidden"
        >
          <div className="border-b border-border px-5 py-2.5">
            <TabsList>
              {isDesktop && <TabsTrigger value="local">本机直接渲染 (免 GitHub)</TabsTrigger>}
              <TabsTrigger value="github">
                {isDesktop ? "GitHub 云渲染 (可选)" : "GitHub 一键云渲染"}
              </TabsTrigger>
              <TabsTrigger value="manual">下载 b50.json</TabsTrigger>
            </TabsList>
          </div>

          <div className="flex flex-col gap-3.5 overflow-y-auto px-5 py-4">
            {error && (
              <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                {error}
              </div>
            )}
            {statusMsg && (
              <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-400">
                {statusMsg}
              </div>
            )}

            {tab !== "manual" && onUpdateSettings && (
              <div
                data-testid="export-render-specs"
                className="space-y-3 rounded-lg border border-border bg-secondary/70 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    渲染规格
                  </span>
                  <button
                    type="button"
                    data-testid="export-specs-advanced-toggle"
                    onClick={() => setShowAdvancedSpecs((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                  >
                    <span>{showAdvancedSpecs ? "收起高级选项" : "高级规格"}</span>
                    {showAdvancedSpecs ? (
                      <ChevronUp className="h-3 w-3" />
                    ) : (
                      <ChevronDown className="h-3 w-3" />
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">分辨率</label>
                    <Select
                      value={settings.height <= 720 ? "720p" : "1080p"}
                      disabled={localBusy || busy}
                      onValueChange={(v) =>
                        onUpdateSettings({
                          width: v === "720p" ? 1280 : 1920,
                          height: v === "720p" ? 720 : 1080,
                        })
                      }
                    >
                      <SelectTrigger className="h-7 text-[11px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1080p">1080p</SelectItem>
                        <SelectItem value="720p">720p</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">帧率</label>
                    <Select
                      value={String(settings.fps)}
                      disabled={localBusy || busy}
                      onValueChange={(v) => onUpdateSettings({ fps: Number(v) })}
                    >
                      <SelectTrigger className="h-7 text-[11px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="60">60 fps</SelectItem>
                        <SelectItem value="30">30 fps</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-muted-foreground">单曲时长</span>
                      <span className="font-mono font-semibold text-foreground">
                        {settings.clipDurationSec}s
                      </span>
                    </div>
                    <div className="flex h-7 items-center">
                      <Slider
                        min={6}
                        max={20}
                        step={1}
                        disabled={localBusy || busy}
                        value={[settings.clipDurationSec]}
                        onValueChange={([v]) => onUpdateSettings({ clipDurationSec: v })}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-muted-foreground">note 流速</span>
                      <span className="font-mono font-semibold text-foreground">
                        {settings.hiSpeed}
                      </span>
                    </div>
                    <div className="flex h-7 items-center">
                      <Slider
                        min={4}
                        max={9.5}
                        step={0.25}
                        disabled={localBusy || busy}
                        value={[settings.hiSpeed]}
                        onValueChange={([v]) => onUpdateSettings({ hiSpeed: v })}
                      />
                    </div>
                  </div>
                </div>

                {showAdvancedSpecs && (
                  <div className="space-y-2.5 border-t border-border pt-2.5">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-muted-foreground">谱面镜像</label>
                        <Select
                          value={settings.mirrorMode ?? "none"}
                          disabled={localBusy || busy}
                          onValueChange={(v) =>
                            onUpdateSettings({ mirrorMode: v as MirrorModeOption })
                          }
                        >
                          <SelectTrigger className="h-7 text-[11px]">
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

                      <div className="space-y-1.5">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-muted-foreground">音频偏移校准 (musicOffsetMs)</span>
                          <span className="font-mono font-semibold text-foreground">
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
                          disabled={localBusy || busy}
                          value={[settings.musicOffsetMs ?? 0]}
                          onValueChange={([v]) => onUpdateSettings({ musicOffsetMs: v })}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-muted-foreground">原曲音量</span>
                          <span className="font-mono">{Math.round(settings.musicVolume * 100)}%</span>
                        </div>
                        <Slider
                          min={0}
                          max={1}
                          step={0.05}
                          disabled={localBusy || busy}
                          value={[settings.musicVolume]}
                          onValueChange={([v]) => onUpdateSettings({ musicVolume: v })}
                        />
                      </div>
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-muted-foreground">打击音</span>
                          <span className="font-mono">{Math.round(settings.sfxVolume * 100)}%</span>
                        </div>
                        <Slider
                          min={0}
                          max={1}
                          step={0.05}
                          disabled={localBusy || busy}
                          value={[settings.sfxVolume]}
                          onValueChange={([v]) => onUpdateSettings({ sfxVolume: v })}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div className="flex items-center justify-between rounded-md border border-border bg-card px-2.5 py-1.5 text-[11px]">
                        <span>Touch 烟花</span>
                        <Switch
                          checked={settings.showFireworks !== false}
                          disabled={localBusy || busy}
                          onCheckedChange={(v) => onUpdateSettings({ showFireworks: v })}
                        />
                      </div>
                      <div className="flex items-center justify-between rounded-md border border-border bg-card px-2.5 py-1.5 text-[11px]">
                        <span>打击光效</span>
                        <Switch
                          checked={settings.showHitEffect !== false}
                          disabled={localBusy || busy}
                          onCheckedChange={(v) => onUpdateSettings({ showHitEffect: v })}
                        />
                      </div>
                      <div className="flex items-center justify-between rounded-md border border-border bg-card px-2.5 py-1.5 text-[11px]">
                        <span>粉色星头</span>
                        <Switch
                          checked={Boolean(settings.pinkSlideStart)}
                          disabled={localBusy || busy}
                          onCheckedChange={(v) => onUpdateSettings({ pinkSlideStart: v })}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {isDesktop && (
              <TabsContent value="local" className="space-y-3.5">
                <div className="rounded-lg border border-border bg-secondary px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                  <strong className="text-foreground">零 GitHub 依赖 / 本机 GPU/CPU 直出：</strong>
                  直接调用本机 FFmpeg 与硬件编码器生成完整 <code className="font-mono text-foreground">b50.mp4</code>，不上传个人数据。
                  {customSkinZip && (
                    <div className="mt-1.5 text-sky-400">
                      已挂载自定义皮肤包：<strong>{customSkinZip.skinName}</strong> ({customSkinZip.name})
                    </div>
                  )}
                </div>

                {desktopStatus && (
                  <div className="flex items-center justify-between rounded-lg border border-border bg-secondary px-3 py-2 text-[11px]">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <Cpu className="h-3.5 w-3.5 text-foreground" />
                      {desktopStatus.platform}/{desktopStatus.arch} / {desktopStatus.cpuCores} 核 / FFmpeg{" "}
                      {desktopStatus.ffmpegAvailable ? desktopStatus.ffmpegVersion || "就绪" : "未检测到"}
                    </span>
                    <span className="font-semibold text-emerald-500">
                      推荐：{desktopStatus.recommendedEncoder}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-medium text-muted-foreground">编码器</label>
                    <Select value={encoder} disabled={localBusy} onValueChange={setEncoder}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">自动选择（优先硬件加速）</SelectItem>
                        {(desktopStatus?.encoderDetails ?? []).map((enc) => (
                          <SelectItem key={enc.id} value={enc.id} disabled={!enc.available}>
                            {enc.label} {enc.hardware ? "(硬编)" : "(软编)"}
                            {!enc.available ? " [不可用]" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      并行曲目数 ({concurrency} 路)
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={Math.max(8, desktopStatus?.cpuCores ?? 8)}
                      disabled={localBusy}
                      value={concurrency}
                      onChange={(e) => setConcurrency(Math.max(1, Number(e.target.value) || 1))}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-muted-foreground">输出目录</label>
                  <Input
                    disabled={localBusy}
                    placeholder={desktopStatus?.defaultOutputDir || "默认输出目录"}
                    value={outputDir}
                    onChange={(e) => setOutputDir(e.target.value)}
                  />
                </div>

                {localJob && (
                  <div className="space-y-2 rounded-lg border border-border bg-secondary p-3">
                    <div className="flex items-center justify-between text-xs">
                      <strong className="font-semibold">
                        阶段：{localJob.phase} ({localJob.completedSteps}/{localJob.totalSteps})
                      </strong>
                      <span className="font-mono font-semibold text-foreground">
                        {Math.round(localJob.percent)}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--track)]">
                      <div
                        className="h-full rounded-full bg-primary transition-all duration-200"
                        style={{ width: `${Math.max(0, Math.min(100, localJob.percent))}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                      <span>{localJob.currentTask}</span>
                      {localJob.elapsedSec != null && (
                        <span>已耗时 {localJob.elapsedSec.toFixed(1)}s</span>
                      )}
                      {localJob.outputSizeBytes && (
                        <span>{(localJob.outputSizeBytes / 1048576).toFixed(1)} MB</span>
                      )}
                    </div>
                    {localJob.logs && localJob.logs.length > 0 && (
                      <pre className="max-h-28 overflow-y-auto rounded-md border border-border bg-background p-2 font-mono text-[11px] text-muted-foreground whitespace-pre-wrap break-all">
                        {localJob.logs.slice(-6).join("\n")}
                      </pre>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="default"
                    disabled={localBusy || (desktopStatus !== null && !desktopStatus.ffmpegAvailable)}
                    onClick={handleStartLocalRender}
                  >
                    <Play className="h-3.5 w-3.5" />
                    {localBusy ? "正在本机渲染..." : "开始本机直接渲染 (免 GitHub)"}
                  </Button>
                  {localJob?.status === "running" && (
                    <Button variant="destructive" onClick={handleCancelLocalRender}>
                      <Square className="h-3 w-3" />
                      取消渲染
                    </Button>
                  )}
                  <Button variant="secondary" onClick={handleOpenOutputFolder}>
                    <FolderOpen className="h-3.5 w-3.5" />
                    打开输出文件夹
                  </Button>
                </div>
              </TabsContent>
            )}

            <TabsContent value="github" className="space-y-3.5">
              <div className="rounded-lg border border-border bg-secondary px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                使用独立 GitHub App 一键授权：先将当前配置上传为{" "}
                <strong className="text-foreground">24 小时临时快照</strong>，再通过{" "}
                <code className="font-mono text-foreground">workflow_dispatch(b50_url)</code> 驱动你个人仓库的 Actions 10 路并行渲染并发布{" "}
                <code className="font-mono text-foreground">b50.mp4</code>。
                {customSkinZip && (
                  <div className="mt-1.5 text-sky-400">
                    检测到自定义皮肤包 <strong>{customSkinZip.skinName}</strong> ({customSkinZip.name})，云渲染时将自动上传。
                  </div>
                )}
              </div>

              {ghToken && ghUser ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-secondary px-3 py-2">
                  <div className="flex items-center gap-2 text-xs min-w-0">
                    {ghUser.avatar_url && (
                      <img src={ghUser.avatar_url} alt="" className="h-6 w-6 rounded-full shrink-0" />
                    )}
                    <span className="truncate">
                      已登录 GitHub：<strong>@{ghUser.login}</strong>
                    </span>
                    {appAuthReady && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/15 px-1.5 py-0 text-[10px] font-medium leading-4 text-emerald-500">
                        <CheckCircle2 className="h-2.5 w-2.5" />
                        App 授权就绪
                      </span>
                    )}
                  </div>
                  <Button variant="ghost" size="sm" onClick={handleLogoutGitHub}>
                    <LogOut className="h-3 w-3" />
                    退出登录
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="default" disabled={busy} onClick={handleStartGitHubOAuth}>
                    <Github className="h-3.5 w-3.5" />
                    使用 GitHub 登录
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowPatFallback((v) => !v)}
                  >
                    {showPatFallback ? "收起手动 Token" : "或手动填写 PAT (兜底)"}
                  </Button>
                </div>
              )}

              {(showPatFallback || (!ghToken && manualPat)) && (
                <div className="space-y-2 rounded-lg border border-border bg-secondary p-3">
                  <label className="text-[11px] font-medium text-muted-foreground">
                    手动 GitHub Token (PAT，仅存本机浏览器 localStorage)
                  </label>
                  <div className="flex gap-2">
                    <Input
                      type="password"
                      placeholder="ghp_... 或 github_pat_..."
                      value={manualPat}
                      onChange={(e) => setManualPat(e.target.value)}
                    />
                    <Button
                      variant="secondary"
                      disabled={busy || !manualPat.trim()}
                      onClick={handleApplyManualPat}
                    >
                      连接
                    </Button>
                  </div>
                </div>
              )}

              {appAuthNeedsAction && ghUser && appInstall && (
                <div
                  data-testid="github-app-install-callout"
                  className="space-y-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                    <div className="space-y-1">
                      <div className="font-semibold text-foreground">
                        需要完成 GitHub App ({GITHUB_APP_SLUG}) 仓库授权后才能触发云渲染
                      </div>
                      <ul className="space-y-0.5 text-[11px] text-muted-foreground">
                        <li>
                          {appInstall.installed ? "✓" : "✗"}{" "}
                          {appInstall.installed
                            ? "已安装 GitHub App"
                            : "尚未安装 GitHub App 到你的账号"}
                        </li>
                        <li>
                          {appInstall.repoAuthorized ? "✓" : "✗"}{" "}
                          {appInstall.repoAuthorized
                            ? `目标仓库 ${ghUser.login}/${repoName.trim() || "my-maimai-b50-video"} 已授权`
                            : `目标仓库 ${ghUser.login}/${repoName.trim() || "my-maimai-b50-video"} 尚未勾选授权`}
                        </li>
                        <li>
                          {appInstall.permissions.actions === "write" ? "✓" : "✗"}{" "}
                          {appInstall.permissions.actions === "write"
                            ? "Actions: Read and write 权限已开启"
                            : "缺少 Actions: Read and write 权限（无法触发 workflow_dispatch）"}
                        </li>
                      </ul>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-[11px] font-medium text-foreground hover:bg-accent"
                      href={buildTemplateCreateUrl(repoName, isPrivate)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Github className="h-3 w-3" />
                      从模板新建仓库
                      <ExternalLink className="h-2.5 w-2.5 text-muted-foreground" />
                    </a>
                    <a
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-amber-500 px-2.5 text-[11px] font-semibold text-zinc-950 hover:bg-amber-400"
                      href={GITHUB_APP_INSTALL_URL}
                      target="_blank"
                      rel="noreferrer"
                    >
                      安装 / 授权 GitHub App
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={checkingInstall}
                      onClick={() =>
                        void runInstallationCheck(
                          ghToken,
                          ghUser.login,
                          repoName.trim() || "my-maimai-b50-video",
                          true,
                        )
                      }
                    >
                      <RefreshCw className={`h-3 w-3 ${checkingInstall ? "animate-spin" : ""}`} />
                      {checkingInstall ? "检测中..." : "重新检测授权"}
                    </Button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-muted-foreground">目标渲染仓库</label>
                  {repos.length > 0 && (
                    <Select
                      value={repos.some((r) => r.name === repoName) ? repoName : "__custom__"}
                      onValueChange={(v) => {
                        if (v !== "__custom__") setRepoName(v);
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__custom__">新建 / 自定义仓库名...</SelectItem>
                        {repos.map((r) => (
                          <SelectItem key={r.id} value={r.name}>
                            {r.name} {r.private ? "(Private)" : "(Public)"}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <Input
                    value={repoName}
                    onChange={(e) => setRepoName(e.target.value)}
                    placeholder="my-maimai-b50-video"
                  />
                  {quickRepoChips.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      {quickRepoChips.map((chipName) => {
                        const isAuth =
                          appInstall?.isAppToken &&
                          (appInstall.repositorySelection === "all" ||
                            appInstall.authorizedRepos.some(
                              (n) => n.toLowerCase() === chipName.toLowerCase(),
                            ));
                        const isActive = repoName.trim().toLowerCase() === chipName.toLowerCase();
                        return (
                          <button
                            key={chipName}
                            type="button"
                            onClick={() => setRepoName(chipName)}
                            className={`inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 font-mono text-[10px] transition-colors cursor-pointer ${
                              isActive
                                ? "border-foreground bg-accent text-foreground font-semibold"
                                : "border-border bg-secondary text-muted-foreground hover:bg-accent hover:text-foreground"
                            }`}
                          >
                            {isAuth && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
                            {chipName}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-muted-foreground">首次自动建库可见性</label>
                  <Select
                    value={isPrivate ? "private" : "public"}
                    onValueChange={(v) => setIsPrivate(v === "private")}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="public">Public（免费无限时长 + 4 vCPU）</SelectItem>
                      <SelectItem value="private">Private（免费 2000 分钟/月）</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-muted-foreground">
                  可选：手动指定 b50_url（留空则自动上传 24h 快照）
                </label>
                <Input
                  placeholder="留空自动上传到 b50.bakapiano.com/api/snapshots"
                  value={b50UrlOverride}
                  onChange={(e) => setB50UrlOverride(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="default"
                  disabled={busy || !ghToken}
                  onClick={() => handleCloudRender("snapshot-dispatch")}
                >
                  <Play className="h-3.5 w-3.5" />
                  通过 24h 快照触发云渲染 (workflow_dispatch)
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy || !ghToken}
                  onClick={() => handleCloudRender("commit")}
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  提交 data/b50.json 并渲染
                </Button>
                <Button variant="outline" disabled={busy || !ghToken} onClick={handleCheckRuns}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  刷新进度 & Releases
                </Button>
              </div>

              {runs.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-muted-foreground">最近 Actions 渲染任务</div>
                  {runs.slice(0, 3).map((r) => (
                    <a
                      key={r.id}
                      href={r.html_url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between rounded-lg border border-border bg-secondary px-3 py-2 text-xs text-foreground hover:bg-accent"
                    >
                      <span className="flex items-center gap-2">
                        <span className="font-mono">Run #{r.id}</span>
                        <strong>{r.conclusion || r.status}</strong>
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                    </a>
                  ))}
                </div>
              )}

              {releases.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-muted-foreground">最新 Release 成品视频</div>
                  {releases.slice(0, 3).map((rel) => {
                    const mp4 = rel.assets.find((a) => a.name.endsWith(".mp4"));
                    return (
                      <div
                        key={rel.tag_name}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border bg-secondary px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold">{rel.name || rel.tag_name}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {mp4 ? `${mp4.name} (${(mp4.size / 1048576).toFixed(1)} MB)` : rel.tag_name}
                          </div>
                        </div>
                        <a
                          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-primary px-2.5 text-[11px] font-medium text-primary-foreground hover:opacity-90"
                          href={mp4?.browser_download_url || rel.html_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Download className="h-3 w-3" />
                          下载 MP4
                        </a>
                      </div>
                    );
                  })}
                </div>
              )}
            </TabsContent>

            <TabsContent value="manual" className="space-y-3.5">
              <div className="rounded-lg border border-border bg-secondary px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                无需任何登录，3 步零门槛用自己 GitHub 账号免费渲染：
                <br />
                1. 点击下方按钮一键基于模板创建你的个人渲染仓库；
                <br />
                2. 点击「下载 b50.json」导出你刚刚编辑好的配置；
                <br />
                3. 在你的仓库里替换 <code className="font-mono text-foreground">data/b50.json</code> 并 Commit，等待约 5 分钟即可在 Releases 下载{" "}
                <code className="font-mono text-foreground">b50.mp4</code>。
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="default" onClick={downloadJson}>
                  <Download className="h-3.5 w-3.5" />
                  下载 b50.json ({data.b15.length + data.b35.length} 首)
                </Button>
                <a
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-secondary px-3 text-xs font-medium text-foreground hover:bg-accent"
                  href={TEMPLATE_CREATE_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Github className="h-3.5 w-3.5" />
                  一键基于模板创建渲染仓库
                  <ExternalLink className="h-3 w-3 text-muted-foreground" />
                </a>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-emerald-500">
                <CheckCircle2 className="h-3.5 w-3.5" />
                当前已包含全部单曲评语、高潮起止时间、OP/ED 幻灯片与皮肤样式。
              </div>
            </TabsContent>
          </div>
        </Tabs>

        {/* Sequence preview trigger temporarily hidden (SequencePreviewModal & prop kept intact for future re-enable) */}
      </DialogContent>
    </Dialog>
  );
}

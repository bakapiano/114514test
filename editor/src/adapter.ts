import type { B50Data } from "@shared-types";

declare global {
  interface Window {
    __B50_DESKTOP_API__?: {
      baseUrl: string;
      version?: string;
    };
  }
}

export type StudioHostKind = "desktop" | "web-official" | "web-gh-pages";

export const DEFAULT_BFF_BASE_URL = "https://b50.bakapiano.com/api";

export interface DesktopEncoderDetail {
  id: string;
  label: string;
  hardware: boolean;
  available: boolean;
}

export interface DesktopStatus {
  ok: boolean;
  mode: "desktop";
  version: string;
  githubRequired: boolean;
  platform: string;
  arch: string;
  cpuCores: number;
  recommendedConcurrency: number;
  ffmpegAvailable: boolean;
  ffmpegVersion: string;
  encoders: string[];
  encoderDetails: DesktopEncoderDetail[];
  recommendedEncoder: string;
  defaultOutputDir: string;
  activeJobs: number;
}

export interface LocalRenderRequest {
  b50: B50Data;
  skinZipBase64?: string;
  encoder?: string;
  preset?: string;
  concurrency?: number;
  outputDir?: string;
  outputFileName?: string;
}

export interface LocalRenderStartResponse {
  jobId: string;
  status: "running";
  totalSteps: number;
  outputDir: string;
  outputPath: string;
  encoder: string;
  concurrency: number;
  eventsUrl: string;
  statusUrl: string;
}

export interface LocalRenderJobState {
  jobId: string;
  status: "running" | "completed" | "failed" | "cancelled";
  phase: "intro" | "clips" | "merge" | "done" | "error" | "cancelled";
  completedSteps: number;
  totalSteps: number;
  percent: number;
  currentTask: string;
  encoder: string;
  concurrency: number;
  startedAt: string;
  finishedAt?: string | null;
  elapsedSec?: number;
  outputDir: string;
  outputPath: string;
  outputSizeBytes?: number | null;
  error?: string | null;
  logs?: string[];
}

export interface OAuthExchangeResult {
  access_token?: string;
  token_type?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

export interface SnapshotUploadResult {
  token: string;
  url: string;
  expiresAt: string;
}

export interface SkinUploadResult {
  id: string;
  url: string;
  expiresAt?: string;
}

export interface StudioAdapter {
  readonly kind: StudioHostKind;
  readonly label: string;
  readonly bffBaseUrl: string;
  readonly localApiBaseUrl: string | null;
  readonly desktopVersion?: string;

  getCoverUrl(lxnsMusicId: number | string): string;
  getDivingFishEndpoint(): string;
  getLxnsBestsEndpoint(): string;
  getOAuthRedirectUri(): string;

  exchangeGitHubOAuth(code: string, redirectUri: string): Promise<OAuthExchangeResult>;
  uploadSnapshot(b50: B50Data): Promise<SnapshotUploadResult>;
  uploadSkinZip(zipBlob: Blob, filename?: string): Promise<SkinUploadResult>;

  getDesktopStatus(): Promise<DesktopStatus | null>;
  startLocalRender(req: LocalRenderRequest): Promise<LocalRenderStartResponse>;
  getLocalRenderStatus(jobId: string): Promise<LocalRenderJobState>;
  cancelLocalRender(jobId: string): Promise<void>;
  subscribeLocalRender(
    jobId: string,
    onUpdate: (state: LocalRenderJobState) => void,
    onError?: (message: string) => void,
  ): () => void;
  openLocalFolder(path?: string): Promise<{ ok: boolean; openedPath?: string }>;
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function createAdapter(config: {
  kind: StudioHostKind;
  bffBaseUrl: string;
  localApiBaseUrl: string | null;
  desktopVersion?: string;
}): StudioAdapter {
  const bffBase = trimTrailingSlash(config.bffBaseUrl);
  const localBase = config.localApiBaseUrl ? trimTrailingSlash(config.localApiBaseUrl) : null;

  const label =
    config.kind === "desktop"
      ? "Desktop · 本机渲染"
      : config.kind === "web-gh-pages"
        ? "GitHub Pages"
        : "b50.bakapiano.com";

  return {
    kind: config.kind,
    label,
    bffBaseUrl: bffBase,
    localApiBaseUrl: localBase,
    desktopVersion: config.desktopVersion,

    getCoverUrl(lxnsMusicId: number | string): string {
      const id = encodeURIComponent(String(lxnsMusicId));
      if (localBase) return `${localBase}/cover/${id}`;
      return `${bffBase}/cover/${id}`;
    },

    getDivingFishEndpoint(): string {
      if (localBase) return `${localBase}/prober/diving-fish`;
      return `${bffBase}/prober/diving-fish`;
    },

    getLxnsBestsEndpoint(): string {
      if (localBase) return `${localBase}/prober/lxns/bests`;
      return `${bffBase}/prober/lxns/bests`;
    },

    getOAuthRedirectUri(): string {
      if (typeof window === "undefined") return "https://b50.bakapiano.com/";
      const { origin, pathname } = window.location;
      if (pathname.endsWith("/auth/github/callback")) {
        return `${origin}${pathname}`;
      }
      return `${origin}${pathname}`;
    },

    async exchangeGitHubOAuth(code: string, redirectUri: string): Promise<OAuthExchangeResult> {
      const res = await fetch(`${bffBase}/github/oauth/exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, redirect_uri: redirectUri }),
      });
      const json = (await res.json().catch(() => ({}))) as OAuthExchangeResult & {
        message?: string;
      };
      if (!res.ok) {
        throw new Error(
          json.error_description || json.error || json.message || `OAuth 换取 Token 失败 (HTTP ${res.status})`,
        );
      }
      return json;
    },

    async uploadSnapshot(b50: B50Data): Promise<SnapshotUploadResult> {
      const res = await fetch(`${bffBase}/snapshots`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(b50),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<SnapshotUploadResult> & {
        error?: string;
        message?: string;
      };
      if (!res.ok || !json.url) {
        throw new Error(json.error || json.message || `上传 24h b50 快照失败 (HTTP ${res.status})`);
      }
      return {
        token: json.token || "",
        url: json.url,
        expiresAt: json.expiresAt || "",
      };
    },

    async uploadSkinZip(zipBlob: Blob): Promise<SkinUploadResult> {
      const res = await fetch(`${bffBase}/skins`, {
        method: "POST",
        headers: {
          "Content-Type": "application/zip",
        },
        body: zipBlob,
      });
      const json = (await res.json().catch(() => ({}))) as Partial<SkinUploadResult> & {
        error?: string;
        message?: string;
      };
      if (!res.ok || !json.url) {
        throw new Error(json.error || json.message || `上传自定义皮肤包失败 (HTTP ${res.status})`);
      }
      return {
        id: json.id || "",
        url: json.url,
        expiresAt: json.expiresAt,
      };
    },

    async getDesktopStatus(): Promise<DesktopStatus | null> {
      if (!localBase) return null;
      try {
        const res = await fetch(`${localBase}/status`);
        if (!res.ok) return null;
        const json = (await res.json()) as DesktopStatus;
        return json.ok ? json : null;
      } catch {
        return null;
      }
    },

    async startLocalRender(req: LocalRenderRequest): Promise<LocalRenderStartResponse> {
      if (!localBase) throw new Error("当前不在桌面版环境中，无法启动本机渲染");
      const res = await fetch(`${localBase}/render`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<LocalRenderStartResponse> & {
        error?: string;
      };
      if (!res.ok || !json.jobId) {
        throw new Error(json.error || `启动本机渲染失败 (HTTP ${res.status})`);
      }
      return json as LocalRenderStartResponse;
    },

    async getLocalRenderStatus(jobId: string): Promise<LocalRenderJobState> {
      if (!localBase) throw new Error("当前不在桌面版环境中");
      const res = await fetch(`${localBase}/render/${encodeURIComponent(jobId)}`);
      if (!res.ok) throw new Error(`查询本机渲染状态失败 (HTTP ${res.status})`);
      return res.json();
    },

    async cancelLocalRender(jobId: string): Promise<void> {
      if (!localBase) return;
      await fetch(`${localBase}/render/${encodeURIComponent(jobId)}/cancel`, {
        method: "POST",
      });
    },

    subscribeLocalRender(
      jobId: string,
      onUpdate: (state: LocalRenderJobState) => void,
      onError?: (message: string) => void,
    ): () => void {
      if (!localBase) return () => {};
      let closed = false;
      let pollTimer: number | null = null;
      let es: EventSource | null = null;

      const stop = () => {
        closed = true;
        if (es) {
          es.close();
          es = null;
        }
        if (pollTimer !== null) {
          window.clearInterval(pollTimer);
          pollTimer = null;
        }
      };

      const startPolling = () => {
        if (closed || pollTimer !== null) return;
        const pollOnce = async () => {
          if (closed) return;
          try {
            const st = await fetch(`${localBase}/render/${encodeURIComponent(jobId)}`);
            if (!st.ok) return;
            const data = (await st.json()) as LocalRenderJobState;
            if (!closed) {
              onUpdate(data);
              if (data.status !== "running") stop();
            }
          } catch {
            // ignore transient polling error
          }
        };
        void pollOnce();
        pollTimer = window.setInterval(pollOnce, 1200);
      };

      try {
        es = new EventSource(`${localBase}/render/${encodeURIComponent(jobId)}/events`);
        const handleData = (ev: MessageEvent) => {
          if (closed) return;
          try {
            const parsed = JSON.parse(ev.data) as LocalRenderJobState;
            onUpdate(parsed);
            if (parsed.status !== "running") {
              stop();
            }
          } catch {
            // ignore malformed event
          }
        };
        es.addEventListener("progress", handleData);
        es.addEventListener("done", handleData);
        es.addEventListener("error", (ev) => {
          if (ev instanceof MessageEvent && ev.data) {
            handleData(ev);
            return;
          }
          if (es) {
            es.close();
            es = null;
          }
          if (!closed) {
            onError?.("实时事件流断开，已自动切换为轮询模式");
            startPolling();
          }
        });
      } catch {
        startPolling();
      }

      return stop;
    },

    async openLocalFolder(path?: string): Promise<{ ok: boolean; openedPath?: string }> {
      if (!localBase) throw new Error("当前不在桌面版环境中");
      const res = await fetch(`${localBase}/open-folder`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(path ? { path } : {}),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; openedPath?: string; error?: string };
      if (!res.ok) throw new Error(json.error || `打开目录失败 (HTTP ${res.status})`);
      return { ok: Boolean(json.ok), openedPath: json.openedPath };
    },
  };
}

function detectInjectedDesktopAdapter(): StudioAdapter | null {
  if (typeof window === "undefined") return null;

  const injected = window.__B50_DESKTOP_API__;
  if (injected && typeof injected.baseUrl === "string" && injected.baseUrl.trim()) {
    return createAdapter({
      kind: "desktop",
      bffBaseUrl: DEFAULT_BFF_BASE_URL,
      localApiBaseUrl: injected.baseUrl.trim(),
      desktopVersion: injected.version,
    });
  }

  try {
    const params = new URLSearchParams(window.location.search);
    const desktopApi = params.get("desktopApi")?.trim();
    if (desktopApi && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(desktopApi)) {
      return createAdapter({
        kind: "desktop",
        bffBaseUrl: DEFAULT_BFF_BASE_URL,
        localApiBaseUrl: desktopApi,
      });
    }
  } catch {
    // ignore malformed query
  }

  return null;
}

export function detectStudioAdapterSync(): StudioAdapter {
  if (typeof window === "undefined") {
    return createAdapter({
      kind: "web-official",
      bffBaseUrl: DEFAULT_BFF_BASE_URL,
      localApiBaseUrl: null,
    });
  }

  const desktop = detectInjectedDesktopAdapter();
  if (desktop) return desktop;

  const host = window.location.hostname.toLowerCase();
  if (host === "b50.bakapiano.com") {
    return createAdapter({
      kind: "web-official",
      bffBaseUrl: "/api",
      localApiBaseUrl: null,
    });
  }

  if (host.endsWith(".github.io")) {
    return createAdapter({
      kind: "web-gh-pages",
      bffBaseUrl: DEFAULT_BFF_BASE_URL,
      localApiBaseUrl: null,
    });
  }

  return createAdapter({
    kind: "web-official",
    bffBaseUrl: DEFAULT_BFF_BASE_URL,
    localApiBaseUrl: null,
  });
}

/**
 * Probes `/local-api/status` when running on 127.0.0.1 / localhost, and watches for
 * late `window.__B50_DESKTOP_API__` injection (e.g. Tauri WebView2 eval/event).
 */
export async function probeDesktopAdapter(current: StudioAdapter): Promise<StudioAdapter> {
  if (current.kind === "desktop" || typeof window === "undefined") return current;

  const injected = detectInjectedDesktopAdapter();
  if (injected) return injected;

  const host = window.location.hostname.toLowerCase();
  const isExplicitLocalBridge =
    (host === "127.0.0.1" || host === "localhost") &&
    (window.location.port === "9075" ||
      window.location.search.includes("desktop=1") ||
      "__TAURI_INTERNALS__" in window ||
      "__TAURI__" in window);
  if (!isExplicitLocalBridge) return current;

  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 2500);
    try {
      const res = await fetch("/local-api/status", { signal: ctrl.signal });
      if (res.ok) {
        const json = (await res.json()) as Partial<DesktopStatus>;
        if (json && json.ok && json.mode === "desktop") {
          return createAdapter({
            kind: "desktop",
            bffBaseUrl: DEFAULT_BFF_BASE_URL,
            localApiBaseUrl: "/local-api",
            desktopVersion: json.version,
          });
        }
      }
    } catch {
      // not running inside desktop server yet
    } finally {
      window.clearTimeout(timer);
    }
    if (attempt === 0) {
      await new Promise((r) => window.setTimeout(r, 400));
    }
  }
  return current;
}

/**
 * Subscribes to asynchronous Desktop WebView bridge detection (Tauri event, late
 * `window.__B50_DESKTOP_API__` injection, or local `/local-api/status` probe).
 */
export function subscribeDesktopAdapter(
  current: StudioAdapter,
  onDetected: (next: StudioAdapter) => void,
): () => void {
  if (current.kind === "desktop" || typeof window === "undefined") {
    return () => {};
  }

  let disposed = false;
  let resolved = false;
  const emit = (found: StudioAdapter) => {
    if (disposed || resolved || found.kind !== "desktop") return;
    resolved = true;
    onDetected(found);
  };

  const checkInjected = () => {
    const found = detectInjectedDesktopAdapter();
    if (found) emit(found);
  };

  const onBridgeEvent = () => checkInjected();
  window.addEventListener("b50-desktop-api-ready", onBridgeEvent);

  void probeDesktopAdapter(current).then((detected) => {
    if (detected.kind === "desktop") emit(detected);
  });

  // If inside Tauri WebView (`tauri.localhost` or `__TAURI_INTERNALS__`), watch briefly for late eval injection
  const isTauriWebView =
    window.location.hostname.toLowerCase().endsWith("tauri.localhost") ||
    "__TAURI_INTERNALS__" in window ||
    "__TAURI__" in window;

  let pollTimer: number | null = null;
  if (isTauriWebView) {
    let ticks = 0;
    pollTimer = window.setInterval(() => {
      ticks += 1;
      checkInjected();
      if (resolved || ticks >= 30) {
        if (pollTimer !== null) {
          window.clearInterval(pollTimer);
          pollTimer = null;
        }
      }
    }, 200);
  }

  return () => {
    disposed = true;
    window.removeEventListener("b50-desktop-api-ready", onBridgeEvent);
    if (pollTimer !== null) window.clearInterval(pollTimer);
  };
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error("读取文件失败"));
    reader.readAsDataURL(blob);
  });
}

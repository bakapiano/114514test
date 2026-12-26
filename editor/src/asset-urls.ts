export const DEFAULT_PRIMARY_ASSET_BASE = (
  (import.meta.env.VITE_ASSET_BASE_URL as string | undefined)?.trim() ||
  "https://b50-cdn.bakapiano.com/maimai"
).replace(/\/+$/, "");

export const FALLBACK_ASSET_BASE = "https://assets2.lxns.net/maimai";

export const DEFAULT_PREVIEW_AUDIO_BASE = (
  (import.meta.env.VITE_PREVIEW_AUDIO_BASE_URL as string | undefined)?.trim() ||
  "https://b50-audio.bakapiano.com/preview-audio"
).replace(/\/+$/, "");

const PRIMARY_COOLDOWN_MS = 60_000;
let primaryFailedUntilMs = 0;

const PREVIEW_AUDIO_COOLDOWN_MS = 60_000;
let previewAudioFailedUntilMs = 0;
const previewAudioMissingIds = new Set<number>();

export type PreviewAudioFetchResult =
  | { status: "ok"; arrayBuffer: ArrayBuffer }
  | { status: "missing" }
  | { status: "unavailable" }
  | { status: "aborted" };

export function isPrimaryAssetHealthy(): boolean {
  if (DEFAULT_PRIMARY_ASSET_BASE === FALLBACK_ASSET_BASE) return false;
  return Date.now() >= primaryFailedUntilMs;
}

export function markPrimaryAssetFailed(): void {
  if (DEFAULT_PRIMARY_ASSET_BASE === FALLBACK_ASSET_BASE) return;
  primaryFailedUntilMs = Date.now() + PRIMARY_COOLDOWN_MS;
}

export function isPreviewAudioHealthy(): boolean {
  return Date.now() >= previewAudioFailedUntilMs;
}

export function markPreviewAudioFailed(): void {
  previewAudioFailedUntilMs = Date.now() + PREVIEW_AUDIO_COOLDOWN_MS;
}

export function getPreviewAudioM4aUrl(lxnsMusicId: number): string {
  return `${DEFAULT_PREVIEW_AUDIO_BASE}/${lxnsMusicId}.m4a`;
}

export function markPreviewAudioMissing(lxnsMusicId: number): void {
  previewAudioMissingIds.add(lxnsMusicId);
}

/**
 * Fetches the lightweight 96k AAC `.m4a` from `b50-audio.bakapiano.com/preview-audio/:id.m4a`
 * (~1.5 MB, 0.00 ms `edts/elst` offset, hardware-accelerated `decodeAudioData`):
 * - `200` -> `{ status: "ok", arrayBuffer }`
 * - `404` -> `{ status: "missing" }` (cached for session; NEVER trips outage circuit breaker;
 *            caller triggers deduped `/api/preview-audio/warm` + falls back to `.mp3`)
 * - caller `AbortSignal` -> `{ status: "aborted" }` (NEVER trips outage circuit breaker)
 * - timeout / network / `5xx` / `403` / `429` -> trips 60s outage circuit breaker & returns `"unavailable"`
 */
export async function fetchPreviewAudioM4a(
  lxnsMusicId: number,
  timeoutMs = 15_000,
  signal?: AbortSignal,
): Promise<PreviewAudioFetchResult> {
  if (signal?.aborted) return { status: "aborted" };
  if (previewAudioMissingIds.has(lxnsMusicId)) return { status: "missing" };
  if (!isPreviewAudioHealthy()) return { status: "unavailable" };

  const url = getPreviewAudioM4aUrl(lxnsMusicId);
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener("abort", onExternalAbort, { once: true });
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (res.ok) {
      const arrayBuffer = await res.arrayBuffer();
      if (signal?.aborted) return { status: "aborted" };
      return { status: "ok", arrayBuffer };
    }
    if (res.status === 404) {
      previewAudioMissingIds.add(lxnsMusicId);
      return { status: "missing" };
    }
    markPreviewAudioFailed();
    return { status: "unavailable" };
  } catch {
    if (signal?.aborted) {
      return { status: "aborted" };
    }
    markPreviewAudioFailed();
    return { status: "unavailable" };
  } finally {
    globalThis.clearTimeout(timer);
    signal?.removeEventListener("abort", onExternalAbort);
  }
}

export function isPrimaryAssetUrl(url: string): boolean {
  if (DEFAULT_PRIMARY_ASSET_BASE === FALLBACK_ASSET_BASE) return false;
  return url.startsWith(`${DEFAULT_PRIMARY_ASSET_BASE}/`);
}

export function getOrderedAssetBases(): string[] {
  if (!isPrimaryAssetHealthy()) {
    return [FALLBACK_ASSET_BASE];
  }
  return [DEFAULT_PRIMARY_ASSET_BASE, FALLBACK_ASSET_BASE];
}

export function getPrimaryChartUrl(chartId: number): string {
  const base = getOrderedAssetBases()[0];
  return `${base}/chart/${chartId}.txt`;
}

export function getPrimaryMusicUrl(lxnsMusicId: number): string {
  const base = getOrderedAssetBases()[0];
  return `${base}/music/${lxnsMusicId}.mp3`;
}

export function getOrderedMusicUrls(lxnsMusicId: number): string[] {
  return getOrderedAssetBases().map((base) => `${base}/music/${lxnsMusicId}.mp3`);
}

export function getPrimaryJacketUrl(lxnsMusicId: number | string): string {
  const base = getOrderedAssetBases()[0];
  return `${base}/jacket/${encodeURIComponent(String(lxnsMusicId))}.png`;
}

/**
 * Returns the ordered jacket cover URL chain:
 * `b50-cdn.bakapiano.com` (when healthy) -> `assets2.lxns.net` -> `assets.lxns.net` -> `diving-fish`.
 */
export function getJacketFallbackUrls(
  lxnsMusicId: number | string,
  musicId?: string | number,
): string[] {
  const idStr = encodeURIComponent(String(lxnsMusicId));
  const paddedMusicId = String(musicId ?? lxnsMusicId).padStart(5, "0");
  const urls: string[] = [];

  if (isPrimaryAssetHealthy()) {
    urls.push(`${DEFAULT_PRIMARY_ASSET_BASE}/jacket/${idStr}.png`);
  }
  const lxns2 = `${FALLBACK_ASSET_BASE}/jacket/${idStr}.png`;
  if (!urls.includes(lxns2)) urls.push(lxns2);

  const lxns1 = `https://assets.lxns.net/maimai/jacket/${idStr}.png`;
  if (!urls.includes(lxns1)) urls.push(lxns1);

  urls.push(`https://www.diving-fish.com/covers/${paddedMusicId}.png`);
  return urls;
}

/**
 * Fetches an asset from `b50-cdn.bakapiano.com` (or `VITE_ASSET_BASE_URL`) with 60s
 * circuit-breaker cooldown and automatic graceful fallback to `assets2.lxns.net`.
 */
export async function fetchAssetWithFallback(
  relativePath: string,
  timeoutMs = 10_000,
  signal?: AbortSignal,
): Promise<Response | null> {
  if (signal?.aborted) return null;
  const cleanPath = relativePath.replace(/^\/+/, "");
  const bases = getOrderedAssetBases();

  for (let i = 0; i < bases.length; i++) {
    if (signal?.aborted) return null;
    const base = bases[i];
    const url = `${base}/${cleanPath}`;
    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    signal?.addEventListener("abort", onExternalAbort, { once: true });
    const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (res.ok) {
        return res;
      }
      if (i === 0 && base === DEFAULT_PRIMARY_ASSET_BASE && res.status !== 404) {
        markPrimaryAssetFailed();
      }
    } catch {
      if (signal?.aborted) {
        return null;
      }
      if (i === 0 && base === DEFAULT_PRIMARY_ASSET_BASE) {
        markPrimaryAssetFailed();
      }
    } finally {
      globalThis.clearTimeout(timer);
      signal?.removeEventListener("abort", onExternalAbort);
    }
  }
  return null;
}

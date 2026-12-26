export const DEFAULT_PRIMARY_ASSET_BASE = (
  (import.meta.env.VITE_ASSET_BASE_URL as string | undefined)?.trim() ||
  "https://b50-cdn.bakapiano.com/maimai"
).replace(/\/+$/, "");

export const FALLBACK_ASSET_BASE = "https://assets2.lxns.net/maimai";

const PRIMARY_COOLDOWN_MS = 60_000;
let primaryFailedUntilMs = 0;

export function isPrimaryAssetHealthy(): boolean {
  if (DEFAULT_PRIMARY_ASSET_BASE === FALLBACK_ASSET_BASE) return false;
  return Date.now() >= primaryFailedUntilMs;
}

export function markPrimaryAssetFailed(): void {
  if (DEFAULT_PRIMARY_ASSET_BASE === FALLBACK_ASSET_BASE) return;
  primaryFailedUntilMs = Date.now() + PRIMARY_COOLDOWN_MS;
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

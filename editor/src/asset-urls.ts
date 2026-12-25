const DEFAULT_PRIMARY_ASSET_BASE = (
  (import.meta.env.VITE_ASSET_BASE_URL as string | undefined)?.trim() ||
  "https://assets2.lxns.net/maimai"
).replace(/\/+$/, "");

const FALLBACK_ASSET_BASE = "https://assets2.lxns.net/maimai";

const PRIMARY_COOLDOWN_MS = 60_000;
let primaryFailedUntilMs = 0;

function getOrderedAssetBases(): string[] {
  const now = Date.now();
  const primaryActive = now >= primaryFailedUntilMs;
  if (!primaryActive || DEFAULT_PRIMARY_ASSET_BASE === FALLBACK_ASSET_BASE) {
    return [FALLBACK_ASSET_BASE];
  }
  return [DEFAULT_PRIMARY_ASSET_BASE, FALLBACK_ASSET_BASE];
}

export function getPrimaryChartUrl(chartId: number): string {
  return `${DEFAULT_PRIMARY_ASSET_BASE}/chart/${chartId}.txt`;
}

export function getPrimaryMusicUrl(lxnsMusicId: number): string {
  return `${DEFAULT_PRIMARY_ASSET_BASE}/music/${lxnsMusicId}.mp3`;
}

export function getPrimaryJacketUrl(lxnsMusicId: number): string {
  return `${DEFAULT_PRIMARY_ASSET_BASE}/jacket/${lxnsMusicId}.png`;
}

/**
 * Fetches an asset from `VITE_ASSET_BASE_URL` (or `assets2.lxns.net` by default until
 * `b50-cdn.bakapiano.com` back-to-origin relay is active) with automatic fallback.
 */
export async function fetchAssetWithFallback(
  relativePath: string,
  timeoutMs = 10_000,
): Promise<Response | null> {
  const cleanPath = relativePath.replace(/^\/+/, "");
  const bases = getOrderedAssetBases();

  for (let i = 0; i < bases.length; i++) {
    const base = bases[i];
    const url = `${base}/${cleanPath}`;
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (res.ok) {
        return res;
      }
      if (i === 0 && base === DEFAULT_PRIMARY_ASSET_BASE && res.status !== 404) {
        primaryFailedUntilMs = Date.now() + PRIMARY_COOLDOWN_MS;
      }
    } catch {
      if (i === 0 && base === DEFAULT_PRIMARY_ASSET_BASE) {
        primaryFailedUntilMs = Date.now() + PRIMARY_COOLDOWN_MS;
      }
    } finally {
      globalThis.clearTimeout(timer);
    }
  }
  return null;
}

import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { B50Entry } from "./types";

const USER_AGENT = "maimai-b50-video-studio/1.0";
const B50_CDN_HOST = "b50-cdn.bakapiano.com";
const B50_CDN_REFERER = "https://b50.bakapiano.com/";

export const DEFAULT_CDN_BASE = "https://b50-cdn.bakapiano.com/maimai";
export const LXNS_ORIGIN_BASE = "https://assets2.lxns.net/maimai";
const PRIMARY_COOLDOWN_MS = 60_000;

const primaryCooldownUntil = new Map<string, number>();

function getCacheDir(): string {
  const envDir = process.env.B50_CACHE_DIR?.trim();
  return envDir || join(process.cwd(), ".cache");
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

/**
 * Returns the configured primary asset base URL:
 * - `process.env.B50_ASSET_BASE_URL` when set (e.g. GitHub Actions sets Cloudflare R2 Worker)
 * - Otherwise `https://b50-cdn.bakapiano.com/maimai` (CN Desktop / CLI / Mac mini)
 */
export function getPrimaryAssetBase(): string {
  const envBase = process.env.B50_ASSET_BASE_URL?.trim();
  return envBase ? normalizeBaseUrl(envBase) : DEFAULT_CDN_BASE;
}

export function isPrimaryBaseHealthy(base = getPrimaryAssetBase()): boolean {
  const until = primaryCooldownUntil.get(base) ?? 0;
  return Date.now() >= until;
}

export function markPrimaryBaseFailed(base: string, reason?: string): void {
  if (!base || base === LXNS_ORIGIN_BASE) return;
  const alreadyCooling = !isPrimaryBaseHealthy(base);
  primaryCooldownUntil.set(base, Date.now() + PRIMARY_COOLDOWN_MS);
  if (!alreadyCooling) {
    console.warn(
      `[Assets] Primary base ${base} unavailable (${reason || "error"}); bypassing to ${LXNS_ORIGIN_BASE} for ${PRIMARY_COOLDOWN_MS / 1000}s.`,
    );
  }
}

export function resetAssetCircuitBreaker(): void {
  primaryCooldownUntil.clear();
}

/**
 * Ordered asset base chain:
 * - If `B50_ASSET_BASE_URL` is set: `[envBase, LXNS_ORIGIN_BASE]`
 * - Otherwise: `[DEFAULT_CDN_BASE, LXNS_ORIGIN_BASE]`
 * When the primary base is in its 60s circuit-breaker cooldown, immediately bypasses to `LXNS_ORIGIN_BASE`.
 */
export function getAssetBases(): string[] {
  const primary = getPrimaryAssetBase();
  const ordered: string[] = [];
  if (primary !== LXNS_ORIGIN_BASE && isPrimaryBaseHealthy(primary)) {
    ordered.push(primary);
  }
  ordered.push(LXNS_ORIGIN_BASE);
  return Array.from(new Set(ordered));
}

function buildHeadersForUrl(url: string): Record<string, string> {
  const headers: Record<string, string> = {
    "User-Agent": USER_AGENT,
  };
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    host = "";
  }
  if (host === B50_CDN_HOST) {
    headers["Referer"] = B50_CDN_REFERER;
  }
  const originKey = process.env.B50_ORIGIN_KEY?.trim();
  if (originKey && host && !host.endsWith("lxns.net") && !host.endsWith("diving-fish.com")) {
    headers["X-B50-Origin-Key"] = originKey;
  }
  return headers;
}

async function exists(path: string): Promise<boolean> {
  try {
    const s = await stat(path);
    return s.size > 0;
  } catch {
    return false;
  }
}

interface FetchAttemptResult {
  buffer: Buffer | null;
  /** True on timeout, network error, 403, 429, or 5xx (NEVER on 404). */
  tripBreaker: boolean;
  reason?: string;
}

async function fetchBufferWithRetry(
  url: string,
  retries = 3,
  timeoutMs = 30_000,
): Promise<FetchAttemptResult> {
  const headers = buildHeadersForUrl(url);
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 404) {
        return { buffer: null, tripBreaker: false, reason: "HTTP 404" };
      }
      if (res.status === 403 || res.status === 429) {
        console.warn(`[Assets] Failed ${url}: HTTP ${res.status}`);
        return { buffer: null, tripBreaker: true, reason: `HTTP ${res.status}` };
      }
      if (!res.ok) {
        const reason = `HTTP ${res.status}`;
        if (attempt === retries - 1) {
          console.warn(`[Assets] Failed ${url}: ${reason}`);
          return { buffer: null, tripBreaker: res.status >= 500, reason };
        }
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        continue;
      }
      return { buffer: Buffer.from(await res.arrayBuffer()), tripBreaker: false };
    } catch (err) {
      const message = (err as Error).message || String(err);
      if (attempt === retries - 1) {
        console.warn(`[Assets] Failed ${url}: ${message}`);
        return { buffer: null, tripBreaker: true, reason: message };
      }
      await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
    }
  }
  return { buffer: null, tripBreaker: true, reason: "exhausted retries" };
}

async function fetchFromAssetChain(
  relativePath: string,
  minBytes: number,
  timeoutMs: number,
): Promise<Buffer | null> {
  const primary = getPrimaryAssetBase();
  const bases = getAssetBases();
  const cleanPath = relativePath.replace(/^\/+/, "");

  for (let i = 0; i < bases.length; i++) {
    const base = bases[i];
    const isPrimary = base === primary && base !== LXNS_ORIGIN_BASE;
    const url = `${base}/${cleanPath}`;
    const retries = isPrimary ? 2 : 3;
    const attemptTimeout = isPrimary ? Math.min(timeoutMs, 20_000) : timeoutMs;
    const res = await fetchBufferWithRetry(url, retries, attemptTimeout);
    if (res.buffer && res.buffer.length >= minBytes) {
      return res.buffer;
    }
    if (isPrimary && res.tripBreaker) {
      markPrimaryBaseFailed(base, res.reason);
    }
  }
  return null;
}

export async function fetchSimaiChart(chartId: number): Promise<string | null> {
  const dir = join(getCacheDir(), "charts");
  await mkdir(dir, { recursive: true });
  const filePath = join(dir, `${chartId}.txt`);
  if (await exists(filePath)) {
    return readFile(filePath, "utf8");
  }
  const buf = await fetchFromAssetChain(`chart/${chartId}.txt`, 1, 25_000);
  if (!buf) return null;
  const text = buf.toString("utf8");
  await writeFile(filePath, text, "utf8");
  return text;
}

export async function fetchMusicAudio(musicId: number): Promise<string | null> {
  const dir = join(getCacheDir(), "music");
  await mkdir(dir, { recursive: true });
  const filePath = join(dir, `${musicId}.mp3`);
  if (await exists(filePath)) {
    return filePath;
  }
  const buf = await fetchFromAssetChain(`music/${musicId}.mp3`, 1000, 60_000);
  if (!buf || buf.length < 1000) return null;
  await writeFile(filePath, buf);
  return filePath;
}

export async function fetchCoverBuffer(entry: B50Entry): Promise<Buffer | null> {
  const dir = join(getCacheDir(), "covers");
  await mkdir(dir, { recursive: true });
  const filePath = join(dir, `${entry.lxnsMusicId}.img`);
  if (await exists(filePath)) {
    return readFile(filePath);
  }
  const padded = entry.musicId.padStart(5, "0");
  const primary = getPrimaryAssetBase();
  const candidates: Array<{ url: string; isPrimary: boolean }> = [];

  if (primary !== LXNS_ORIGIN_BASE && isPrimaryBaseHealthy(primary)) {
    candidates.push({ url: `${primary}/jacket/${entry.lxnsMusicId}.png`, isPrimary: true });
  }
  candidates.push(
    { url: `${LXNS_ORIGIN_BASE}/jacket/${entry.lxnsMusicId}.png`, isPrimary: false },
    { url: `https://assets.lxns.net/maimai/jacket/${entry.lxnsMusicId}.png`, isPrimary: false },
    { url: `https://www.diving-fish.com/covers/${padded}.png`, isPrimary: false },
    { url: `https://api.maiscorehub.bakapiano.com/api/v1/covers/${entry.musicId}`, isPrimary: false },
  );

  for (const { url, isPrimary } of candidates) {
    const res = await fetchBufferWithRetry(url, isPrimary ? 2 : 2, isPrimary ? 15_000 : 20_000);
    if (res.buffer && res.buffer.length > 500) {
      await writeFile(filePath, res.buffer);
      return res.buffer;
    }
    if (isPrimary && res.tripBreaker) {
      markPrimaryBaseFailed(primary, res.reason);
    }
  }
  return null;
}

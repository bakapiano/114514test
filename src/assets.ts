import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { B50Entry } from "./types";

const CACHE_DIR = join(process.cwd(), ".cache");
const USER_AGENT = "maimai-b50-video-studio/1.0";

const DEFAULT_CDN_BASE = "https://b50-cdn.bakapiano.com/maimai";
const CLOUDFLARE_WORKER_BASE = "https://b50-assets.bakapiano-b50.workers.dev/maimai";
const LXNS_ORIGIN_BASE = "https://assets2.lxns.net/maimai";

function getAssetBases(): string[] {
  const envBase = process.env.B50_ASSET_BASE_URL?.trim().replace(/\/+$/, "");
  // Keep LXNS primary for CN CLI/Desktop until b50-cdn.bakapiano.com back-to-origin
  // relay is active; GitHub Actions sets B50_ASSET_BASE_URL to the Cloudflare Worker URL.
  const ordered = [
    ...(envBase ? [envBase] : []),
    LXNS_ORIGIN_BASE,
    CLOUDFLARE_WORKER_BASE,
    DEFAULT_CDN_BASE,
  ];
  return Array.from(new Set(ordered));
}

async function exists(path: string): Promise<boolean> {
  try {
    const s = await stat(path);
    return s.size > 0;
  } catch {
    return false;
  }
}

async function fetchBufferWithRetry(url: string, retries = 3, timeoutMs = 30_000): Promise<Buffer | null> {
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 404 || res.status === 403) return null;
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (attempt === retries - 1) {
        console.warn(`[Assets] Failed ${url}: ${(err as Error).message}`);
        return null;
      }
    }
    await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
  }
  return null;
}

async function fetchFromAssetChain(
  relativePath: string,
  minBytes: number,
  timeoutMs: number,
): Promise<Buffer | null> {
  const bases = getAssetBases();
  for (let i = 0; i < bases.length; i++) {
    const url = `${bases[i]}/${relativePath.replace(/^\/+/, "")}`;
    const retries = i === bases.length - 1 ? 3 : 2;
    const buf = await fetchBufferWithRetry(url, retries, timeoutMs);
    if (buf && buf.length >= minBytes) {
      return buf;
    }
  }
  return null;
}

export async function fetchSimaiChart(chartId: number): Promise<string | null> {
  const dir = join(CACHE_DIR, "charts");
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
  const dir = join(CACHE_DIR, "music");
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
  const dir = join(CACHE_DIR, "covers");
  await mkdir(dir, { recursive: true });
  const filePath = join(dir, `${entry.lxnsMusicId}.img`);
  if (await exists(filePath)) {
    return readFile(filePath);
  }
  const padded = entry.musicId.padStart(5, "0");
  const baseUrls = getAssetBases()
    .filter((b) => b !== LXNS_ORIGIN_BASE)
    .map((b) => `${b}/jacket/${entry.lxnsMusicId}.png`);
  const urls = [
    ...baseUrls,
    `https://assets.lxns.net/maimai/jacket/${entry.lxnsMusicId}.png`,
    `https://www.diving-fish.com/covers/${padded}.png`,
    `https://api.maiscorehub.bakapiano.com/api/v1/covers/${entry.musicId}`,
  ];
  for (const url of urls) {
    const buf = await fetchBufferWithRetry(url, 2, 20_000);
    if (buf && buf.length > 500) {
      await writeFile(filePath, buf);
      return buf;
    }
  }
  return null;
}

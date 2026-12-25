import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { B50Entry } from "./types";

const CACHE_DIR = join(process.cwd(), ".cache");

async function exists(path: string): Promise<boolean> {
  try {
    const s = await stat(path);
    return s.size > 0;
  } catch {
    return false;
  }
}

async function fetchBufferWithRetry(url: string, retries = 4, timeoutMs = 60_000): Promise<Buffer | null> {
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "maimai-b50-video-template/1.0" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 404) return null;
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
    await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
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
  const buf = await fetchBufferWithRetry(`https://assets2.lxns.net/maimai/chart/${chartId}.txt`, 4, 30_000);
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
  const buf = await fetchBufferWithRetry(`https://assets2.lxns.net/maimai/music/${musicId}.mp3`, 4, 90_000);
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
  const urls = [
    `https://assets.lxns.net/maimai/jacket/${entry.lxnsMusicId}.png`,
    `https://www.diving-fish.com/covers/${padded}.png`,
    `https://api.maiscorehub.bakapiano.com/api/v1/covers/${entry.musicId}`,
  ];
  for (const url of urls) {
    const buf = await fetchBufferWithRetry(url, 2, 30_000);
    if (buf && buf.length > 500) {
      await writeFile(filePath, buf);
      return buf;
    }
  }
  return null;
}

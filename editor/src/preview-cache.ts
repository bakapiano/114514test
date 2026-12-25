import {
  parseSimaiChart,
  prepareAudioEvents,
  type Chart,
  type ChartDifficulty,
  type PreparedAudioEvent,
} from "@engine";
import type { StudioAdapter } from "./adapter";

const simaiTextCache = new Map<number, string | null>();
const simaiInFlight = new Map<number, Promise<string | null>>();

export interface ParsedChartBundle {
  chart: Chart;
  preparedEvents: PreparedAudioEvent[];
}

const parsedChartCache = new Map<string, ParsedChartBundle | null>();

export async function loadSimaiCached(chartId: number): Promise<string | null> {
  if (simaiTextCache.has(chartId)) return simaiTextCache.get(chartId) ?? null;
  const existing = simaiInFlight.get(chartId);
  if (existing) return existing;

  const p = (async () => {
    try {
      const res = await fetch(`https://assets2.lxns.net/maimai/chart/${chartId}.txt`);
      if (!res.ok) {
        simaiTextCache.set(chartId, null);
        return null;
      }
      const text = await res.text();
      simaiTextCache.set(chartId, text);
      return text;
    } catch {
      return null;
    } finally {
      simaiInFlight.delete(chartId);
    }
  })();

  simaiInFlight.set(chartId, p);
  return p;
}

export async function loadParsedChartCached(
  chartId: number,
  chartIndex: number,
): Promise<ParsedChartBundle | null> {
  const key = `${chartId}_${chartIndex}`;
  if (parsedChartCache.has(key)) return parsedChartCache.get(key) ?? null;
  const text = await loadSimaiCached(chartId);
  if (!text) return null;
  try {
    const diff = (chartIndex + 2) as ChartDifficulty;
    const chart = parseSimaiChart(text, diff);
    const preparedEvents = prepareAudioEvents(chart.notes);
    const bundle: ParsedChartBundle = { chart, preparedEvents };
    parsedChartCache.set(key, bundle);
    return bundle;
  } catch {
    parsedChartCache.set(key, null);
    return null;
  }
}

const coverImageCache = new Map<string, HTMLImageElement>();
const coverInFlight = new Map<string, Promise<HTMLImageElement | null>>();

export function getCachedCoverImage(lxnsMusicId: number): HTMLImageElement | null {
  return coverImageCache.get(String(lxnsMusicId)) ?? null;
}

/**
 * Loads a song cover via CORS-safe BFF / Desktop cover proxy first (so canvas.toBlob / captureStream
 * stays untainted), gracefully falling back to Lxns & Diving-Fish CDNs.
 */
export async function loadCoverImageCached(
  adapter: StudioAdapter,
  lxnsMusicId: number,
  musicId: string,
): Promise<HTMLImageElement | null> {
  const key = String(lxnsMusicId);
  const cached = coverImageCache.get(key);
  if (cached && cached.complete && cached.naturalWidth > 0) return cached;

  const existing = coverInFlight.get(key);
  if (existing) return existing;

  const p = new Promise<HTMLImageElement | null>((resolve) => {
    const candidates: Array<{ url: string; cors: boolean }> = [
      { url: adapter.getCoverUrl(lxnsMusicId), cors: true },
      { url: `https://assets.lxns.net/maimai/jacket/${lxnsMusicId}.png`, cors: false },
      { url: `https://www.diving-fish.com/covers/${musicId.padStart(5, "0")}.png`, cors: false },
    ];
    let idx = 0;

    const tryNext = () => {
      if (idx >= candidates.length) {
        coverInFlight.delete(key);
        resolve(null);
        return;
      }
      const cand = candidates[idx++];
      const img = new Image();
      if (cand.cors) img.crossOrigin = "anonymous";
      img.onload = () => {
        coverImageCache.set(key, img);
        coverInFlight.delete(key);
        resolve(img);
      };
      img.onerror = () => tryNext();
      img.src = cand.url;
    };

    tryNext();
  });

  coverInFlight.set(key, p);
  return p;
}

export function getMusicAudioUrl(lxnsMusicId: number): string {
  return `https://assets2.lxns.net/maimai/music/${lxnsMusicId}.mp3`;
}

/**
 * Safely swaps `<audio>` source (if changed), awaits `loadedmetadata` so the browser
 * never silently ignores `currentTime = targetSec`, and awaits `seeked` (with a safe
 * timeout) while honoring an `AbortSignal` on every step.
 */
export async function prepareAndSeekAudio(
  audioEl: HTMLAudioElement,
  targetUrl: string,
  targetSec: number,
  signal: AbortSignal,
  opts?: { metadataTimeoutMs?: number; seekTimeoutMs?: number },
): Promise<{ ok: boolean; aborted: boolean; currentTime: number }> {
  if (signal.aborted) {
    return { ok: false, aborted: true, currentTime: 0 };
  }

  const metadataTimeoutMs = opts?.metadataTimeoutMs ?? 1800;
  const seekTimeoutMs = opts?.seekTimeoutMs ?? 350;

  const prevUrl = audioEl.getAttribute("data-target-url") || "";
  if (prevUrl !== targetUrl) {
    audioEl.pause();
    audioEl.setAttribute("data-target-url", targetUrl);
    audioEl.src = targetUrl;
    audioEl.load();
  }

  // Wait for HAVE_METADATA (readyState >= 1) before touching currentTime
  if (audioEl.readyState < 1) {
    await new Promise<void>((resolve) => {
      if (signal.aborted || audioEl.readyState >= 1) {
        resolve();
        return;
      }
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        audioEl.removeEventListener("loadedmetadata", done);
        audioEl.removeEventListener("canplay", done);
        audioEl.removeEventListener("error", done);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = window.setTimeout(done, metadataTimeoutMs);
      audioEl.addEventListener("loadedmetadata", done, { once: true });
      audioEl.addEventListener("canplay", done, { once: true });
      audioEl.addEventListener("error", done, { once: true });
      signal.addEventListener("abort", done, { once: true });
    });
  }

  if (signal.aborted) {
    return { ok: false, aborted: true, currentTime: audioEl.currentTime || 0 };
  }

  if (audioEl.readyState < 1) {
    return { ok: false, aborted: false, currentTime: Math.max(0, targetSec) };
  }

  const maxDur =
    Number.isFinite(audioEl.duration) && audioEl.duration > 0.2 ? audioEl.duration - 0.1 : Infinity;
  const clampedTarget = Math.max(0, Math.min(maxDur, targetSec));

  if (Math.abs(audioEl.currentTime - clampedTarget) > 0.08) {
    await new Promise<void>((resolve) => {
      if (signal.aborted) {
        resolve();
        return;
      }
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        audioEl.removeEventListener("seeked", done);
        audioEl.removeEventListener("error", done);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = window.setTimeout(done, seekTimeoutMs);
      audioEl.addEventListener("seeked", done, { once: true });
      audioEl.addEventListener("error", done, { once: true });
      signal.addEventListener("abort", done, { once: true });
      try {
        audioEl.currentTime = clampedTarget;
      } catch {
        done();
      }
    });
  }

  if (signal.aborted) {
    return { ok: false, aborted: true, currentTime: audioEl.currentTime || 0 };
  }

  return { ok: true, aborted: false, currentTime: audioEl.currentTime || clampedTarget };
}

/**
 * Picks the best supported MediaRecorder MIME type in the current browser.
 */
export function pickRecorderMimeType(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === "undefined") {
    throw new Error("当前浏览器不支持 MediaRecorder API");
  }
  const candidates: Array<{ mimeType: string; ext: string }> = [
    { mimeType: "video/mp4;codecs=avc1.42E01E,mp4a.40.2", ext: "mp4" },
    { mimeType: "video/mp4", ext: "mp4" },
    { mimeType: "video/webm;codecs=vp9,opus", ext: "webm" },
    { mimeType: "video/webm;codecs=vp8,opus", ext: "webm" },
    { mimeType: "video/webm;codecs=vp9", ext: "webm" },
    { mimeType: "video/webm", ext: "webm" },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
  }
  return { mimeType: "", ext: "webm" };
}

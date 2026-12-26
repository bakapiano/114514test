import {
  ANSWER_SOUND_BASE_OFFSET_MS,
  AudioManager,
  parseSimaiChart,
  prepareAudioEvents,
  type Chart,
  type ChartDifficulty,
  type PreparedAudioEvent,
} from "@engine";
import type { StudioAdapter } from "./adapter";
import {
  fetchAssetWithFallback,
  getJacketFallbackUrls,
  getPrimaryMusicUrl,
  isPrimaryAssetUrl,
  markPrimaryAssetFailed,
} from "./asset-urls";

// ---------------------------------------------------------------------------
// 1. Hardware-accurate AudioContext output clock (exact Lxns audioClock.ts)
// ---------------------------------------------------------------------------

function getFinitePositiveLatency(value: number | undefined): number | null {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : null;
}

export function getAudioContextOutputTime(audioContext: AudioContext): number {
  const currentTime = audioContext.currentTime;
  const outputLatency =
    getFinitePositiveLatency(audioContext.outputLatency) ??
    getFinitePositiveLatency(audioContext.baseLatency) ??
    0;
  const latencyAdjustedTime = currentTime - outputLatency;

  let timestampTime: number | null = null;
  try {
    const ts = audioContext.getOutputTimestamp();
    if (
      ts.contextTime !== undefined &&
      ts.performanceTime !== undefined &&
      Number.isFinite(ts.contextTime) &&
      Number.isFinite(ts.performanceTime)
    ) {
      timestampTime = ts.contextTime + (performance.now() - ts.performanceTime) / 1000;
    }
  } catch {
    timestampTime = null;
  }

  const outputTime =
    timestampTime === null ? latencyAdjustedTime : Math.min(timestampTime, latencyAdjustedTime);
  return Math.max(0, Math.min(outputTime, currentTime));
}

// ---------------------------------------------------------------------------
// 2. Shared AudioContext + Non-Blocking Hit-Sound AudioManager + WAV Warmup
// ---------------------------------------------------------------------------

const HIT_SOUND_FILES = [
  "answer.wav",
  "tap.wav",
  "touch.wav",
  "break.wav",
  "slide.wav",
  "cheer.wav",
  "ex.wav",
  "firework.wav",
  "break_slide.wav",
  "break_slide_cheer.wav",
  "touch_hold.wav",
] as const;

let hitSoundWarmStarted = false;

export function warmHitSoundHttpCache(): void {
  if (hitSoundWarmStarted || typeof window === "undefined") return;
  hitSoundWarmStarted = true;

  const startWarm = () => {
    const base = import.meta.env.BASE_URL.replace(/\/+$/, "");
    const urls = new Set<string>();
    for (const file of HIT_SOUND_FILES) {
      urls.add(`${base}/assets/maimai/chart/${file}`);
    }
    urls.add(`${base}/assets/maimai/chart/sensor.webp`);

    const queue = Array.from(urls);
    const concurrency = 3;
    const worker = async () => {
      while (queue.length > 0) {
        const u = queue.shift()!;
        try {
          await fetch(u, { cache: "force-cache" });
        } catch {
          // ignore offline/prefetch errors
        }
      }
    };
    for (let i = 0; i < concurrency; i++) {
      void worker();
    }
  };

  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(startWarm, { timeout: 1500 });
  } else {
    globalThis.setTimeout(startWarm, 400);
  }
}

let sharedAudioCtx: AudioContext | null = null;
let sharedAudioMgr: AudioManager | null = null;
let sharedAudioInitPromise: Promise<AudioManager> | null = null;
let sharedAudioMgrReady = false;

export function getSharedAudioContext(): AudioContext {
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioContext();
  }
  return sharedAudioCtx;
}

export async function ensureSharedAudioContextRunning(): Promise<AudioContext> {
  const ctx = getSharedAudioContext();
  if (ctx.state === "suspended") {
    await ctx.resume().catch(() => {});
  }
  return ctx;
}

/**
 * Returns the singleton `AudioManager` immediately without blocking playback on
 * 11 `.wav` fetches/decodes. Invokes `onReady` once decoded so hit-sounds kick in
 * seamlessly without stuttering the first Play click.
 */
export function acquireSharedAudioManager(
  sfxVolume: number,
  onReady?: (mgr: AudioManager) => void,
): { mgr: AudioManager; ready: boolean } {
  const ctx = getSharedAudioContext();
  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => {});
  }

  if (!sharedAudioMgr) {
    sharedAudioMgr = new AudioManager({
      audioContext: ctx,
      outputNode: ctx.destination,
      initialVolume: sfxVolume * 0.65,
      initialTimingOffset: ANSWER_SOUND_BASE_OFFSET_MS,
    });
    sharedAudioInitPromise = sharedAudioMgr
      .init()
      .then(() => {
        sharedAudioMgrReady = true;
        sharedAudioMgr!.setEnabled(true);
        sharedAudioMgr!.setVolume(sfxVolume * 0.65);
        sharedAudioMgr!.setJudgeVolume(sfxVolume * 0.9);
        return sharedAudioMgr!;
      })
      .catch(() => sharedAudioMgr!);
  } else {
    sharedAudioMgr.setEnabled(true);
    sharedAudioMgr.setVolume(sfxVolume * 0.65);
    sharedAudioMgr.setJudgeVolume(sfxVolume * 0.9);
  }

  if (!sharedAudioMgrReady && sharedAudioInitPromise && onReady) {
    void sharedAudioInitPromise.then((mgr) => {
      if (sharedAudioMgrReady) onReady(mgr);
    });
  }

  return { mgr: sharedAudioMgr, ready: sharedAudioMgrReady };
}

export function updateSharedAudioManagerVolume(sfxVolume: number): void {
  if (!sharedAudioMgr) return;
  sharedAudioMgr.setVolume(sfxVolume * 0.65);
  sharedAudioMgr.setJudgeVolume(sfxVolume * 0.9);
}

export function resetSharedAudioManager(chartMs?: number): void {
  if (sharedAudioMgr && sharedAudioMgrReady) {
    sharedAudioMgr.reset(chartMs, true);
  }
}

// ---------------------------------------------------------------------------
// 3. Decoded Music AudioBuffer LRU Cache + Sample-Accurate WebAudioMusicPlayer
// ---------------------------------------------------------------------------

export function getMusicAudioUrl(lxnsMusicId: number): string {
  return getPrimaryMusicUrl(lxnsMusicId);
}

const MAX_CACHED_MUSIC_BUFFERS = 6;
const musicBufferCache = new Map<number, AudioBuffer>();
const musicBufferInFlight = new Map<
  number,
  { promise: Promise<AudioBuffer | null>; ac: AbortController; waiters: number }
>();

export function getCachedMusicAudioBuffer(lxnsMusicId: number): AudioBuffer | null {
  return musicBufferCache.get(lxnsMusicId) ?? null;
}

/**
 * Fetches & decodes a song's MP3 into a sample-accurate Web Audio `AudioBuffer`
 * via `b50-cdn.bakapiano.com` (with 60s circuit-breaker fallback to `assets2.lxns.net`).
 * Honors caller `AbortSignal` so rapid song switches cancel stale network downloads,
 * and caps RAM usage with a 6-song LRU cache.
 */
export async function loadMusicAudioBuffer(
  lxnsMusicId: number,
  signal?: AbortSignal,
): Promise<AudioBuffer | null> {
  if (signal?.aborted) return null;

  const cached = musicBufferCache.get(lxnsMusicId);
  if (cached) {
    // Refresh LRU order
    musicBufferCache.delete(lxnsMusicId);
    musicBufferCache.set(lxnsMusicId, cached);
    return cached;
  }

  let entry = musicBufferInFlight.get(lxnsMusicId);
  if (!entry) {
    const ac = new AbortController();
    const task = (async () => {
      try {
        const res = await fetchAssetWithFallback(`music/${lxnsMusicId}.mp3`, 20_000, ac.signal);
        if (!res || !res.ok || ac.signal.aborted) return null;
        const arrBuf = await res.arrayBuffer();
        if (ac.signal.aborted) return null;
        const ctx = getSharedAudioContext();
        const decoded = await ctx.decodeAudioData(arrBuf.slice(0));
        musicBufferCache.set(lxnsMusicId, decoded);
        while (musicBufferCache.size > MAX_CACHED_MUSIC_BUFFERS) {
          const oldestKey = musicBufferCache.keys().next().value;
          if (oldestKey === undefined) break;
          musicBufferCache.delete(oldestKey);
        }
        return decoded;
      } catch {
        return null;
      } finally {
        if (musicBufferInFlight.get(lxnsMusicId)?.ac === ac) {
          musicBufferInFlight.delete(lxnsMusicId);
        }
      }
    })();
    entry = { promise: task, ac, waiters: 0 };
    musicBufferInFlight.set(lxnsMusicId, entry);
  }

  entry.waiters += 1;
  let released = false;
  const releaseWaiter = (shouldAbortIfLast: boolean) => {
    if (released || !entry) return;
    released = true;
    entry.waiters = Math.max(0, entry.waiters - 1);
    if (shouldAbortIfLast && entry.waiters === 0) {
      entry.ac.abort();
      if (musicBufferInFlight.get(lxnsMusicId) === entry) {
        musicBufferInFlight.delete(lxnsMusicId);
      }
    }
  };

  if (!signal) {
    try {
      return await entry.promise;
    } finally {
      releaseWaiter(false);
    }
  }

  return new Promise<AudioBuffer | null>((resolve) => {
    const onAbort = () => {
      releaseWaiter(true);
      resolve(null);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    void entry!.promise.then((buf) => {
      signal.removeEventListener("abort", onAbort);
      if (signal.aborted) {
        releaseWaiter(true);
        resolve(null);
        return;
      }
      releaseWaiter(false);
      resolve(buf);
    });
  });
}

let globalActiveMusicSources = 0;

export function getActiveWebAudioMusicSourceCount(): number {
  return globalActiveMusicSources;
}

const SOURCE_START_LEAD_TIME_S = 0.025;
const SOURCE_CLICK_FADE_S = 0.015;

export interface WebAudioStartOptions {
  volume: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  clipDurationSec?: number;
  outputNode?: AudioNode;
}

/**
 * Sample-accurate Web Audio music player modeled directly after Lxns `usePreviewAudio.ts` +
 * `PlaybackClock`. Runs on the exact same `AudioContext` output clock as `AudioManager`
 * for 0ms drift between music, hit-sounds, and rendered chart frames.
 */
export class WebAudioMusicPlayer {
  private sourceNode: AudioBufferSourceNode | null = null;
  private sourceGainNode: GainNode | null = null;
  private musicGainNode: GainNode | null = null;
  private clockStartTime = 0;
  private clockStartOffset = 0;
  private active = false;
  private ended = false;
  private currentVolume = 0.78;

  private ensureMusicGain(ctx: AudioContext, outputNode?: AudioNode): GainNode {
    if (!this.musicGainNode) {
      const gain = ctx.createGain();
      gain.gain.value = this.currentVolume;
      gain.connect(outputNode ?? ctx.destination);
      this.musicGainNode = gain;
    }
    return this.musicGainNode;
  }

  get isPlaying(): boolean {
    return this.active && !this.ended;
  }

  get volume(): number {
    return this.currentVolume;
  }

  setVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, vol));
    this.currentVolume = clamped;
    if (this.musicGainNode) {
      const ctx = getSharedAudioContext();
      this.musicGainNode.gain.setTargetAtTime(clamped, ctx.currentTime, 0.015);
    }
  }

  async startAt(
    buffer: AudioBuffer,
    startSec: number,
    opts: WebAudioStartOptions,
  ): Promise<boolean> {
    this.stop(true);
    this.currentVolume = Math.max(0, Math.min(1, opts.volume));

    const ctx = await ensureSharedAudioContextRunning();
    const masterGain = this.ensureMusicGain(ctx, opts.outputNode);
    masterGain.gain.cancelScheduledValues(ctx.currentTime);
    masterGain.gain.setValueAtTime(this.currentVolume, ctx.currentTime);

    const sourceNode = ctx.createBufferSource();
    const sourceGainNode = ctx.createGain();
    sourceNode.buffer = buffer;

    const startTime = ctx.currentTime + SOURCE_START_LEAD_TIME_S;
    const fadeIn = Math.max(SOURCE_CLICK_FADE_S, opts.fadeInSec ?? SOURCE_CLICK_FADE_S);

    // Handle negative startSec cleanly (e.g. lead-in before t=0 of MP3) without clamping audio early!
    const audioStartWhen = startSec < 0 ? startTime + -startSec : startTime;
    const audioOffset = startSec < 0 ? 0 : Math.min(Math.max(0, startSec), Math.max(0, buffer.duration - 0.02));

    sourceGainNode.gain.setValueAtTime(0, audioStartWhen);
    sourceGainNode.gain.linearRampToValueAtTime(1, audioStartWhen + fadeIn);

    if (opts.clipDurationSec && opts.fadeOutSec && opts.fadeOutSec > 0.02) {
      const fadeOutStart = Math.max(
        audioStartWhen + fadeIn,
        startTime + opts.clipDurationSec - opts.fadeOutSec,
      );
      const fadeOutEnd = startTime + opts.clipDurationSec;
      sourceGainNode.gain.setValueAtTime(1, fadeOutStart);
      sourceGainNode.gain.linearRampToValueAtTime(0, fadeOutEnd);
    }

    sourceNode.connect(sourceGainNode);
    sourceGainNode.connect(masterGain);

    globalActiveMusicSources += 1;
    let decremented = false;
    const releaseCounter = () => {
      if (!decremented) {
        decremented = true;
        globalActiveMusicSources = Math.max(0, globalActiveMusicSources - 1);
      }
    };

    sourceNode.onended = () => {
      releaseCounter();
      if (this.sourceNode === sourceNode) {
        this.sourceNode = null;
        this.sourceGainNode = null;
        this.active = false;
        this.ended = true;
      }
      try {
        sourceNode.disconnect();
      } catch {
        // ignore
      }
      try {
        sourceGainNode.disconnect();
      } catch {
        // ignore
      }
    };

    this.sourceNode = sourceNode;
    this.sourceGainNode = sourceGainNode;
    this.clockStartTime = startTime;
    this.clockStartOffset = startSec;
    this.active = true;
    this.ended = false;

    try {
      sourceNode.start(audioStartWhen, audioOffset);
      return true;
    } catch {
      releaseCounter();
      this.sourceNode = null;
      this.sourceGainNode = null;
      this.active = false;
      return false;
    }
  }

  isAudibleAt(outputTime: number): boolean {
    return this.active && outputTime >= this.clockStartTime;
  }

  getMusicTimeSec(outputTime: number): number {
    if (!this.active) return this.clockStartOffset;
    return this.clockStartOffset + Math.max(0, outputTime - this.clockStartTime);
  }

  stop(immediate = true): void {
    const src = this.sourceNode;
    const gain = this.sourceGainNode;
    this.sourceNode = null;
    this.sourceGainNode = null;
    this.active = false;
    this.ended = false;

    if (!src) return;

    const cleanup = () => {
      try {
        src.disconnect();
      } catch {
        // ignore
      }
      try {
        gain?.disconnect();
      } catch {
        // ignore
      }
    };

    if (immediate || !sharedAudioCtx || !gain) {
      try {
        src.stop();
      } catch {
        // ignore
      }
      cleanup();
      return;
    }

    const now = sharedAudioCtx.currentTime;
    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + SOURCE_CLICK_FADE_S);
      src.stop(now + SOURCE_CLICK_FADE_S);
    } catch {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    globalThis.setTimeout(cleanup, SOURCE_CLICK_FADE_S * 1000 + 40);
  }

  dispose(): void {
    this.stop(true);
    if (this.musicGainNode) {
      try {
        this.musicGainNode.disconnect();
      } catch {
        // ignore
      }
      this.musicGainNode = null;
    }
  }
}

// ---------------------------------------------------------------------------
// 4. Simai Chart & Cover Image Caches + MediaRecorder MIME helper
// ---------------------------------------------------------------------------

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
      const res = await fetchAssetWithFallback(`chart/${chartId}.txt`, 10_000);
      if (!res || !res.ok) {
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
    const seen = new Set<string>();
    const candidates: Array<{ url: string; cors: boolean }> = [];
    const pushCand = (url: string, cors: boolean) => {
      const keyStr = `${cors ? "1" : "0"}:${url}`;
      if (seen.has(keyStr)) return;
      seen.add(keyStr);
      candidates.push({ url, cors });
    };

    if (adapter.localApiBaseUrl) {
      pushCand(adapter.getCoverUrl(lxnsMusicId), true);
    }

    const jacketUrls = getJacketFallbackUrls(lxnsMusicId, musicId);
    for (const url of jacketUrls) {
      const isCdnOrLxns2 =
        isPrimaryAssetUrl(url) || url.startsWith("https://assets2.lxns.net/");
      pushCand(url, isCdnOrLxns2);
    }
    // BFF cover proxy fallback for CORS-safe canvas rendering if direct CDN/Lxns2 fail
    if (!adapter.localApiBaseUrl) {
      pushCand(`${adapter.bffBaseUrl}/cover/${encodeURIComponent(String(lxnsMusicId))}`, true);
    }

    let idx = 0;
    let primaryCdnFailed = false;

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
        if (primaryCdnFailed && !isPrimaryAssetUrl(cand.url)) {
          markPrimaryAssetFailed();
        }
        coverImageCache.set(key, img);
        coverInFlight.delete(key);
        resolve(img);
      };
      img.onerror = () => {
        if (isPrimaryAssetUrl(cand.url)) {
          primaryCdnFailed = true;
        }
        tryNext();
      };
      img.src = cand.url;
    };

    tryNext();
  });

  coverInFlight.set(key, p);
  return p;
}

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

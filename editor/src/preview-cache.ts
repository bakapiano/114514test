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
  getPreviewAudioM4aUrl,
  getPrimaryMusicUrl,
  isPrimaryAssetUrl,
  markPreviewAudioFailed,
  markPreviewAudioMissing,
  markPrimaryAssetFailed,
  probePreviewAudioM4a,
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

export interface DualModeMusicStartOptions {
  volume: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  clipDurationSec?: number;
  signal?: AbortSignal;
}

export type DualModeClockSource = "m4a-streaming" | "webaudio" | "none";

/**
 * Native `<audio preload="metadata" crossorigin="anonymous">` HTTP 206 Range streaming player
 * strictly for `+faststart` 96k AAC `.m4a` files (`moov/stts/stco` sample-table seeking, ±3–5 ms
 * accurate with 0.00 ms `edts/elst` priming offset — never used on VBR MP3s).
 */
class StreamingM4aPlayer {
  private audio: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private gainNode: GainNode | null = null;
  private currentUrl = "";
  private opSeq = 0;
  private active = false;
  private countedActive = false;
  private currentVolume = 0.78;
  private leadInTimer: number | null = null;
  private leadInTargetOutputTime = 0;
  private isInLeadIn = false;

  private anchorOutputTime = 0;
  private anchorMusicSec = 0;
  private lastRawAudioSec = -1;
  private lastRawMovePerfMs = 0;
  private clockInitialized = false;
  private activeEventCleanups: Array<() => void> = [];

  private ensureAudioElement(): HTMLAudioElement {
    if (!this.audio) {
      const el = document.createElement("audio");
      el.preload = "metadata";
      el.crossOrigin = "anonymous";
      el.setAttribute("playsinline", "true");
      this.audio = el;
    }
    return this.audio;
  }

  private ensureAudioGraph(ctx: AudioContext): GainNode {
    const el = this.ensureAudioElement();
    if (!this.gainNode) {
      const gain = ctx.createGain();
      gain.gain.value = this.currentVolume;
      gain.connect(ctx.destination);
      this.gainNode = gain;
    }
    if (!this.mediaSource) {
      try {
        this.mediaSource = ctx.createMediaElementSource(el);
        this.mediaSource.connect(this.gainNode);
      } catch {
        this.mediaSource = null;
      }
    }
    return this.gainNode;
  }

  private clearPendingListeners(): void {
    for (const fn of this.activeEventCleanups) {
      try {
        fn();
      } catch {
        // ignore
      }
    }
    this.activeEventCleanups = [];
  }

  private setCountedActive(next: boolean): void {
    if (this.countedActive === next) return;
    this.countedActive = next;
    if (next) {
      globalActiveMusicSources += 1;
    } else {
      globalActiveMusicSources = Math.max(0, globalActiveMusicSources - 1);
    }
  }

  get isPlaying(): boolean {
    if (!this.active) return false;
    if (this.isInLeadIn) return true;
    return Boolean(this.audio && !this.audio.paused && !this.audio.ended);
  }

  get volume(): number {
    return this.currentVolume;
  }

  setVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, vol));
    this.currentVolume = clamped;
    if (this.gainNode && this.mediaSource && sharedAudioCtx) {
      const ctx = getSharedAudioContext();
      this.gainNode.gain.setTargetAtTime(clamped, ctx.currentTime, 0.015);
    } else if (this.audio) {
      this.audio.volume = clamped;
    }
  }

  preloadMetadata(url: string): void {
    if (this.active) return;
    const el = this.ensureAudioElement();
    if (this.currentUrl === url && el.readyState >= 1) return;
    this.clearPendingListeners();
    this.currentUrl = url;
    el.preload = "metadata";
    if (el.src !== url) {
      el.src = url;
      el.load();
    }
  }

  private waitForMetadataAndSeek(
    el: HTMLAudioElement,
    targetSec: number,
    mySeq: number,
    signal?: AbortSignal,
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if (mySeq !== this.opSeq || signal?.aborted) {
        resolve(false);
        return;
      }

      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(ok);
      };

      const doSeek = () => {
        if (mySeq !== this.opSeq || signal?.aborted) {
          finish(false);
          return;
        }
        const maxDur =
          Number.isFinite(el.duration) && el.duration > 0.1 ? el.duration - 0.05 : targetSec;
        const clampedTarget = Math.max(0, Math.min(maxDur, targetSec));
        if (Math.abs(el.currentTime - clampedTarget) < 0.03 && el.readyState >= 2) {
          finish(true);
          return;
        }
        const onSeeked = () => finish(true);
        el.addEventListener("seeked", onSeeked, { once: true });
        this.activeEventCleanups.push(() => el.removeEventListener("seeked", onSeeked));
        try {
          el.currentTime = clampedTarget;
        } catch {
          finish(false);
        }
      };

      const onMeta = () => doSeek();
      const onErr = () => finish(false);
      const onAbort = () => finish(false);
      const timeoutId = window.setTimeout(() => finish(el.readyState >= 2), 6000);

      const cleanup = () => {
        window.clearTimeout(timeoutId);
        el.removeEventListener("loadedmetadata", onMeta);
        el.removeEventListener("error", onErr);
        signal?.removeEventListener("abort", onAbort);
      };
      this.activeEventCleanups.push(cleanup);
      el.addEventListener("error", onErr, { once: true });
      signal?.addEventListener("abort", onAbort, { once: true });

      if (el.readyState >= 1) {
        doSeek();
      } else {
        el.addEventListener("loadedmetadata", onMeta, { once: true });
      }
    });
  }

  async startAt(
    url: string,
    startSec: number,
    opts: DualModeMusicStartOptions,
  ): Promise<boolean> {
    this.stop(true);
    const mySeq = ++this.opSeq;
    const signal = opts.signal;
    if (signal?.aborted) return false;

    this.currentVolume = Math.max(0, Math.min(1, opts.volume));
    const ctx = await ensureSharedAudioContextRunning();
    if (mySeq !== this.opSeq || signal?.aborted) return false;

    const gain = this.ensureAudioGraph(ctx);
    const el = this.ensureAudioElement();
    const seekSec = Math.max(0, startSec);
    const leadInSec = startSec < 0 ? -startSec : 0;

    if (this.currentUrl !== url || el.src !== url || el.readyState === 0) {
      this.currentUrl = url;
      el.preload = "metadata";
      el.src = url;
      el.load();
    }

    const ready = await this.waitForMetadataAndSeek(el, seekSec, mySeq, signal);
    if (!ready || mySeq !== this.opSeq || signal?.aborted) return false;

    const applyFadeAndPlay = async (): Promise<boolean> => {
      if (mySeq !== this.opSeq || signal?.aborted) return false;
      const nowCtx = ctx.currentTime;
      const fadeIn = Math.max(SOURCE_CLICK_FADE_S, opts.fadeInSec ?? SOURCE_CLICK_FADE_S);
      if (this.mediaSource) {
        gain.gain.cancelScheduledValues(nowCtx);
        gain.gain.setValueAtTime(0, nowCtx);
        gain.gain.linearRampToValueAtTime(this.currentVolume, nowCtx + fadeIn);
        if (opts.clipDurationSec && opts.fadeOutSec && opts.fadeOutSec > 0.02) {
          const remainingPlayDur = Math.max(0.1, opts.clipDurationSec - leadInSec);
          const fadeOutStart = Math.max(nowCtx + fadeIn, nowCtx + remainingPlayDur - opts.fadeOutSec);
          const fadeOutEnd = nowCtx + remainingPlayDur;
          gain.gain.setValueAtTime(this.currentVolume, fadeOutStart);
          gain.gain.linearRampToValueAtTime(0, fadeOutEnd);
        }
      } else {
        el.volume = this.currentVolume;
      }

      try {
        await el.play();
      } catch {
        return false;
      }

      if (mySeq !== this.opSeq || signal?.aborted) {
        el.pause();
        return false;
      }

      const outTime = getAudioContextOutputTime(ctx);
      this.anchorOutputTime = outTime;
      this.anchorMusicSec = el.currentTime;
      this.lastRawAudioSec = el.currentTime;
      this.lastRawMovePerfMs = performance.now();
      this.clockInitialized = true;
      this.isInLeadIn = false;
      return true;
    };

    this.active = true;
    this.setCountedActive(true);

    if (leadInSec > 0.01) {
      const outTime = getAudioContextOutputTime(ctx);
      this.isInLeadIn = true;
      this.leadInTargetOutputTime = outTime + leadInSec;
      this.anchorOutputTime = outTime;
      this.anchorMusicSec = startSec;
      this.clockInitialized = true;

      this.leadInTimer = window.setTimeout(() => {
        this.leadInTimer = null;
        if (mySeq !== this.opSeq || !this.active) return;
        void applyFadeAndPlay();
      }, Math.round(leadInSec * 1000));
      return true;
    }

    const started = await applyFadeAndPlay();
    if (!started) {
      this.active = false;
      this.setCountedActive(false);
    }
    return started;
  }

  isAudibleAt(_outputTime: number): boolean {
    return this.active && this.clockInitialized;
  }

  sampleClock(outputTime: number): { musicSec: number; jumped: boolean } {
    if (!this.active || !this.clockInitialized) {
      return { musicSec: this.anchorMusicSec, jumped: false };
    }
    if (this.isInLeadIn) {
      const elapsed = Math.max(0, outputTime - this.anchorOutputTime);
      const sec = Math.min(0, this.anchorMusicSec + elapsed);
      if (outputTime >= this.leadInTargetOutputTime) {
        return { musicSec: 0, jumped: false };
      }
      return { musicSec: sec, jumped: false };
    }

    const el = this.audio;
    if (!el) return { musicSec: this.anchorMusicSec, jumped: false };

    const nowPerf = performance.now();
    const rawSec = el.currentTime;
    const rawChanged = Math.abs(rawSec - this.lastRawAudioSec) > 0.0005;
    if (rawChanged) {
      this.lastRawAudioSec = rawSec;
      this.lastRawMovePerfMs = nowPerf;
    }

    const isStalled = el.readyState < 3 && nowPerf - this.lastRawMovePerfMs > 150;
    if (isStalled) {
      this.anchorOutputTime = outputTime;
      this.anchorMusicSec = rawSec;
      return { musicSec: rawSec, jumped: false };
    }

    const dt = Math.max(0, outputTime - this.anchorOutputTime);
    const predSec = this.anchorMusicSec + dt;
    const drift = rawSec - predSec;

    if (Math.abs(drift) > 0.08) {
      this.anchorOutputTime = outputTime;
      this.anchorMusicSec = rawSec;
      return { musicSec: rawSec, jumped: true };
    }

    if (rawChanged) {
      this.anchorMusicSec += drift * 0.25;
      return { musicSec: Math.max(0, this.anchorMusicSec + dt), jumped: false };
    }

    return { musicSec: Math.max(0, predSec), jumped: false };
  }

  stop(immediate = true): void {
    this.opSeq += 1;
    this.clearPendingListeners();
    if (this.leadInTimer !== null) {
      window.clearTimeout(this.leadInTimer);
      this.leadInTimer = null;
    }
    this.isInLeadIn = false;
    this.active = false;
    this.clockInitialized = false;
    this.setCountedActive(false);

    const el = this.audio;
    if (this.gainNode && this.mediaSource && sharedAudioCtx) {
      const now = sharedAudioCtx.currentTime;
      try {
        this.gainNode.gain.cancelScheduledValues(now);
        if (immediate) {
          this.gainNode.gain.setValueAtTime(0, now);
        } else {
          this.gainNode.gain.setValueAtTime(this.gainNode.gain.value, now);
          this.gainNode.gain.linearRampToValueAtTime(0, now + SOURCE_CLICK_FADE_S);
        }
      } catch {
        // ignore
      }
    }
    if (el) {
      try {
        el.pause();
      } catch {
        // ignore
      }
    }
  }

  dispose(): void {
    this.stop(true);
    if (this.audio) {
      try {
        this.audio.removeAttribute("src");
        this.audio.load();
      } catch {
        // ignore
      }
      this.audio = null;
    }
    if (this.mediaSource) {
      try {
        this.mediaSource.disconnect();
      } catch {
        // ignore
      }
      this.mediaSource = null;
    }
    if (this.gainNode) {
      try {
        this.gainNode.disconnect();
      } catch {
        // ignore
      }
      this.gainNode = null;
    }
  }
}

/**
 * Dual-Mode Preview Music Player:
 * 1. Fast Path (`"m4a-streaming"`): `b50-audio.bakapiano.com/preview-audio/:id.m4a` (`+faststart` 96k AAC)
 *    via HTTP 206 Range seek (`±3–5 ms` accurate, `<90 ms` startup, zero 25 MB PCM decode).
 * 2. Fallback Path (`"webaudio"`): When `.m4a` returns `404` or `b50-audio` is unavailable,
 *    triggers fire-and-forget `POST /api/preview-audio/warm` (deduped) and falls back seamlessly
 *    to sample-accurate `AudioBufferSourceNode` (`decodeAudioData` on `b50-cdn` -> `assets2.lxns.net`).
 */
export class DualModeAudioPlayer {
  private readonly m4aPlayer = new StreamingM4aPlayer();
  private readonly webAudioPlayer = new WebAudioMusicPlayer();
  private mode: DualModeClockSource = "none";
  private currentVolume = 0.78;

  get activeMode(): DualModeClockSource {
    return this.mode;
  }

  get isPlaying(): boolean {
    if (this.mode === "m4a-streaming") return this.m4aPlayer.isPlaying;
    if (this.mode === "webaudio") return this.webAudioPlayer.isPlaying;
    return false;
  }

  get volume(): number {
    return this.currentVolume;
  }

  setVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, vol));
    this.currentVolume = clamped;
    this.m4aPlayer.setVolume(clamped);
    this.webAudioPlayer.setVolume(clamped);
  }

  /**
   * Prepares audio on song selection:
   * - If `.m4a` is ready -> lightweight `moov` metadata preload only (zero full MP3 download!).
   * - If `.m4a` is 404 missing -> fires deduped `/api/preview-audio/warm` + prefetches MP3 AudioBuffer.
   * - If `b50-audio` is unavailable -> prefetches MP3 AudioBuffer directly.
   */
  async prepare(
    adapter: StudioAdapter,
    lxnsMusicId: number,
    signal?: AbortSignal,
  ): Promise<void> {
    if (signal?.aborted) return;
    if (getCachedMusicAudioBuffer(lxnsMusicId)) return;

    const status = await probePreviewAudioM4a(lxnsMusicId, signal);
    if (signal?.aborted) return;

    if (status === "ready") {
      this.m4aPlayer.preloadMetadata(getPreviewAudioM4aUrl(lxnsMusicId));
      return;
    }

    if (status === "missing") {
      adapter.warmPreviewAudio(lxnsMusicId);
    }
    void loadMusicAudioBuffer(lxnsMusicId, signal);
  }

  async startAt(
    adapter: StudioAdapter,
    lxnsMusicId: number,
    startSec: number,
    opts: DualModeMusicStartOptions,
  ): Promise<{ started: boolean; mode: DualModeClockSource }> {
    this.stop(true);
    this.currentVolume = Math.max(0, Math.min(1, opts.volume));
    if (opts.signal?.aborted) return { started: false, mode: "none" };

    // If we already have a decoded AudioBuffer in RAM (e.g. from fallback prefetch), play immediately in <5ms!
    const cachedBuf = getCachedMusicAudioBuffer(lxnsMusicId);
    if (cachedBuf) {
      const ok = await this.webAudioPlayer.startAt(cachedBuf, startSec, {
        volume: this.currentVolume,
        fadeInSec: opts.fadeInSec,
        fadeOutSec: opts.fadeOutSec,
        clipDurationSec: opts.clipDurationSec,
      });
      if (opts.signal?.aborted) {
        this.webAudioPlayer.stop(true);
        return { started: false, mode: "none" };
      }
      this.mode = ok ? "webaudio" : "none";
      return { started: ok, mode: this.mode };
    }

    // 1. Try fast +faststart M4A Range streaming path
    const probeStatus = await probePreviewAudioM4a(lxnsMusicId, opts.signal);
    if (opts.signal?.aborted) return { started: false, mode: "none" };

    if (probeStatus === "ready") {
      const m4aUrl = getPreviewAudioM4aUrl(lxnsMusicId);
      const ok = await this.m4aPlayer.startAt(m4aUrl, startSec, opts);
      if (opts.signal?.aborted) {
        this.m4aPlayer.stop(true);
        return { started: false, mode: "none" };
      }
      if (ok) {
        this.mode = "m4a-streaming";
        return { started: true, mode: "m4a-streaming" };
      }
      // M4A stream failed after HEAD succeeded -> mark cooldown & degrade seamlessly to MP3 WebAudio
      markPreviewAudioFailed();
    } else if (probeStatus === "missing") {
      markPreviewAudioMissing(lxnsMusicId);
      adapter.warmPreviewAudio(lxnsMusicId);
    }

    // 2. Graceful sample-accurate MP3 AudioBufferSourceNode fallback
    const audioBuffer = await loadMusicAudioBuffer(lxnsMusicId, opts.signal);
    if (!audioBuffer || opts.signal?.aborted) {
      return { started: false, mode: "none" };
    }

    const ok = await this.webAudioPlayer.startAt(audioBuffer, startSec, {
      volume: this.currentVolume,
      fadeInSec: opts.fadeInSec,
      fadeOutSec: opts.fadeOutSec,
      clipDurationSec: opts.clipDurationSec,
    });
    if (opts.signal?.aborted) {
      this.webAudioPlayer.stop(true);
      return { started: false, mode: "none" };
    }
    this.mode = ok ? "webaudio" : "none";
    return { started: ok, mode: this.mode };
  }

  isAudibleAt(outputTime: number): boolean {
    if (this.mode === "m4a-streaming") return this.m4aPlayer.isAudibleAt(outputTime);
    if (this.mode === "webaudio") return this.webAudioPlayer.isAudibleAt(outputTime);
    return false;
  }

  sampleClock(outputTime: number): { musicSec: number; jumped: boolean } {
    if (this.mode === "m4a-streaming") {
      return this.m4aPlayer.sampleClock(outputTime);
    }
    if (this.mode === "webaudio") {
      return { musicSec: this.webAudioPlayer.getMusicTimeSec(outputTime), jumped: false };
    }
    return { musicSec: 0, jumped: false };
  }

  stop(immediate = true): void {
    this.mode = "none";
    this.m4aPlayer.stop(immediate);
    this.webAudioPlayer.stop(immediate);
  }

  dispose(): void {
    this.mode = "none";
    this.m4aPlayer.dispose();
    this.webAudioPlayer.dispose();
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

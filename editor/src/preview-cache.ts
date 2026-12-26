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
  getOrderedMusicUrls,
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

const MAX_CACHED_MUSIC_BUFFERS = 12;
const musicBufferCache = new Map<number, AudioBuffer>();
const musicBufferInFlight = new Map<number, Promise<AudioBuffer | null>>();

export function getCachedMusicAudioBuffer(lxnsMusicId: number): AudioBuffer | null {
  return musicBufferCache.get(lxnsMusicId) ?? null;
}

/**
 * Fetches & decodes a song's MP3 into a Web Audio `AudioBuffer` (works even while
 * `AudioContext` is suspended before first user gesture!). LRU-cached per `lxnsMusicId`.
 */
export async function loadMusicAudioBuffer(lxnsMusicId: number): Promise<AudioBuffer | null> {
  const cached = musicBufferCache.get(lxnsMusicId);
  if (cached) {
    // Refresh LRU order
    musicBufferCache.delete(lxnsMusicId);
    musicBufferCache.set(lxnsMusicId, cached);
    return cached;
  }

  const existing = musicBufferInFlight.get(lxnsMusicId);
  if (existing) return existing;

  const task = (async () => {
    try {
      const res = await fetchAssetWithFallback(`music/${lxnsMusicId}.mp3`, 20_000);
      if (!res || !res.ok) return null;
      const arrBuf = await res.arrayBuffer();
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
      musicBufferInFlight.delete(lxnsMusicId);
    }
  })();

  musicBufferInFlight.set(lxnsMusicId, task);
  return task;
}

let globalActiveMusicSources = 0;

export function getActiveWebAudioMusicSourceCount(): number {
  return globalActiveMusicSources;
}

export interface StreamingMusicStartOptions {
  volume: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  clipDurationSec?: number;
  signal?: AbortSignal;
}

/**
 * Native `<audio preload="metadata" crossorigin="anonymous">` HTTP Range streaming player
 * routed through Web Audio `MediaElementAudioSourceNode -> GainNode` so music & hit SFX
 * share one `AudioContext` output device, sample-accurate fades, and iOS volume control.
 *
 * Uses a smooth rAF PLL anchor clock locked to `audio.currentTime` for jitter-free 60fps
 * chart rendering and tight hit-SFX sync without downloading/decoding full 3–4 MB MP3s.
 */
export class StreamingAudioPlayer {
  private audio: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private gainNode: GainNode | null = null;
  private currentMusicId: number | null = null;
  private currentUrl = "";
  private opSeq = 0;
  private active = false;
  private countedActive = false;
  private currentVolume = 0.78;
  private leadInTimer: number | null = null;
  private leadInTargetOutputTime = 0;
  private isInLeadIn = false;

  // Smooth PLL clock state synced to AudioContext outputTime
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
        // Fallback: direct HTMLMediaElement volume if MediaElementSource cannot attach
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

  /**
   * Lightweight `preload="metadata"` warmup (~16–64 KB Xing/ID3 header only — NEVER full MP3).
   * Automatically falls back from `b50-cdn` to `assets2.lxns.net` and trips 60s cooldown on error.
   */
  preloadMetadata(lxnsMusicId: number): void {
    if (this.active) return;
    const urls = getOrderedMusicUrls(lxnsMusicId);
    if (urls.length === 0) return;

    const el = this.ensureAudioElement();
    if (this.currentMusicId === lxnsMusicId && el.readyState >= 1) {
      return;
    }

    const mySeq = ++this.opSeq;
    this.clearPendingListeners();
    this.currentMusicId = lxnsMusicId;

    let urlIdx = 0;
    let primaryFailed = false;

    const tryLoad = () => {
      if (mySeq !== this.opSeq) return;
      if (urlIdx >= urls.length) return;
      const url = urls[urlIdx++];
      this.currentUrl = url;

      const onMeta = () => {
        cleanup();
        if (mySeq !== this.opSeq) return;
        if (primaryFailed && !isPrimaryAssetUrl(url)) {
          markPrimaryAssetFailed();
        }
      };
      const onErr = () => {
        cleanup();
        if (mySeq !== this.opSeq) return;
        if (isPrimaryAssetUrl(url)) {
          primaryFailed = true;
        }
        tryLoad();
      };
      const cleanup = () => {
        el.removeEventListener("loadedmetadata", onMeta);
        el.removeEventListener("error", onErr);
      };
      this.activeEventCleanups.push(cleanup);
      el.addEventListener("loadedmetadata", onMeta, { once: true });
      el.addEventListener("error", onErr, { once: true });

      el.preload = "metadata";
      if (el.src !== url) {
        el.src = url;
        el.load();
      }
    };

    tryLoad();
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
        const maxDur = Number.isFinite(el.duration) && el.duration > 0.1 ? el.duration - 0.05 : targetSec;
        const clampedTarget = Math.max(0, Math.min(maxDur, targetSec));
        if (Math.abs(el.currentTime - clampedTarget) < 0.04 && el.readyState >= 2) {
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
      const timeoutId = window.setTimeout(() => finish(el.readyState >= 2), 8000);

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
    lxnsMusicId: number,
    startSec: number,
    opts: StreamingMusicStartOptions,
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
    const urls = getOrderedMusicUrls(lxnsMusicId);
    if (urls.length === 0) return false;

    const seekSec = Math.max(0, startSec);
    const leadInSec = startSec < 0 ? -startSec : 0;

    // Try current loaded source first if it matches lxnsMusicId, otherwise walk ordered URLs
    const orderedCandidates: string[] = [];
    if (
      this.currentMusicId === lxnsMusicId &&
      this.currentUrl &&
      urls.includes(this.currentUrl) &&
      el.readyState >= 1
    ) {
      orderedCandidates.push(this.currentUrl);
      for (const u of urls) {
        if (u !== this.currentUrl) orderedCandidates.push(u);
      }
    } else {
      orderedCandidates.push(...urls);
    }

    let primaryFailed = false;
    let ready = false;
    let activeUrl = "";

    for (const url of orderedCandidates) {
      if (mySeq !== this.opSeq || signal?.aborted) return false;
      activeUrl = url;
      this.currentMusicId = lxnsMusicId;
      this.currentUrl = url;

      if (el.src !== url || el.readyState === 0) {
        el.preload = "metadata";
        el.src = url;
        el.load();
      }

      const ok = await this.waitForMetadataAndSeek(el, seekSec, mySeq, signal);
      if (mySeq !== this.opSeq || signal?.aborted) return false;
      if (ok) {
        ready = true;
        if (primaryFailed && !isPrimaryAssetUrl(url)) {
          markPrimaryAssetFailed();
        }
        break;
      }
      if (isPrimaryAssetUrl(url)) {
        primaryFailed = true;
      }
    }

    if (!ready || mySeq !== this.opSeq || signal?.aborted) {
      return false;
    }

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
        // If primary CDN failed during play (e.g. Range 403/5xx), trip cooldown and retry fallback once
        if (isPrimaryAssetUrl(activeUrl)) {
          markPrimaryAssetFailed();
          const fallbackUrls = getOrderedMusicUrls(lxnsMusicId).filter((u) => u !== activeUrl);
          if (fallbackUrls.length > 0 && mySeq === this.opSeq && !signal?.aborted) {
            el.src = fallbackUrls[0];
            this.currentUrl = fallbackUrls[0];
            el.load();
            const ok2 = await this.waitForMetadataAndSeek(el, seekSec, mySeq, signal);
            if (ok2 && mySeq === this.opSeq && !signal?.aborted) {
              try {
                await el.play();
              } catch {
                return false;
              }
            } else {
              return false;
            }
          } else {
            return false;
          }
        } else {
          return false;
        }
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

  /**
   * Returns smooth rAF-interpolated music time locked to `audio.currentTime`.
   * Reports `jumped: true` if a >80ms buffer/seek jump occurred so SFX can re-lock cleanly.
   */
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

    // Hold playhead cleanly if HTMLAudio is actively stalling on network buffer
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
      // Hard re-lock on seek or stall recovery
      this.anchorOutputTime = outputTime;
      this.anchorMusicSec = rawSec;
      return { musicSec: rawSec, jumped: true };
    }

    if (rawChanged) {
      // Gentle PLL nudge keeps visual & SFX drift < 5ms without micro-jitter
      this.anchorMusicSec += drift * 0.25;
      const smoothed = this.anchorMusicSec + dt;
      return { musicSec: Math.max(0, smoothed), jumped: false };
    }

    return { musicSec: Math.max(0, predSec), jumped: false };
  }

  getMusicTimeSec(outputTime: number): number {
    return this.sampleClock(outputTime).musicSec;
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

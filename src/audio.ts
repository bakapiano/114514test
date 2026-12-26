import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  ANSWER_SOUND_BASE_OFFSET_MS,
  prepareAudioEvents,
  type Chart,
} from "../vendor/maimai-chart-engine/src/index";
import type { ClipWindow } from "./highlight";

export const SAMPLE_RATE = 48_000;
export const CHANNELS = 2;

/** Matches AudioManager.ts constants 1:1. */
const SOUND_LEAD_MS = -ANSWER_SOUND_BASE_OFFSET_MS; // 50ms leading silence baked into all 11 .wav assets
const MONOPHONIC_RELEASE_MS = 8;
const DENSE_GAP_MS = 40;
const MIN_TICK_TAIL_MS = 30;

type SoundKey =
  | "answer"
  | "tap"
  | "touch"
  | "break"
  | "slide"
  | "cheer"
  | "ex"
  | "firework"
  | "break_slide"
  | "break_slide_cheer"
  | "touch_hold";

const SOUND_FILES: Record<SoundKey, string> = {
  answer: "answer.wav",
  tap: "tap.wav",
  touch: "touch.wav",
  break: "break.wav",
  slide: "slide.wav",
  cheer: "cheer.wav",
  ex: "ex.wav",
  firework: "firework.wav",
  break_slide: "break_slide.wav",
  break_slide_cheer: "break_slide_cheer.wav",
  touch_hold: "touch_hold.wav",
};

interface SoundBank {
  buffers: Map<SoundKey, Float32Array>;
  touchHoldLoopStartFrame: number;
}

let soundBankCache: SoundBank | null = null;

/**
 * Sample-accurate audio decoder via FFmpeg.
 * Places `-ss` AFTER `-i` so MP3s (including VBR/headerless files) are decoded from frame 0
 * through the exact bit reservoir and sliced at exact sample precision (<0.05ms error).
 */
function decodeToPcmF32(inputPath: string, seekSec?: number, durationSec?: number): Promise<Float32Array> {
  return new Promise((resolve, reject) => {
    const args: string[] = ["-hide_banner", "-loglevel", "error", "-i", inputPath];
    if (typeof seekSec === "number" && seekSec > 0) {
      args.push("-ss", seekSec.toFixed(6));
    }
    if (typeof durationSec === "number" && durationSec > 0) {
      args.push("-t", durationSec.toFixed(6));
    }
    args.push("-f", "f32le", "-acodec", "pcm_f32le", "-ar", String(SAMPLE_RATE), "-ac", String(CHANNELS), "pipe:1");

    const proc = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    proc.stdout.on("data", (d: Buffer) => chunks.push(d));
    proc.stderr.on("data", (d: Buffer) => errChunks.push(d));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`ffmpeg decode failed (${code}): ${Buffer.concat(errChunks).toString("utf8")}`));
        return;
      }
      const raw = Buffer.concat(chunks);
      const sampleCount = Math.floor(raw.byteLength / 4);
      const byteLen = sampleCount * 4;
      if (raw.byteOffset % 4 === 0) {
        resolve(new Float32Array(raw.buffer, raw.byteOffset, sampleCount));
      } else {
        const aligned = new ArrayBuffer(byteLen);
        new Uint8Array(aligned).set(raw.subarray(0, byteLen));
        resolve(new Float32Array(aligned));
      }
    });
  });
}

async function loadSoundBank(assetRoot: string): Promise<SoundBank> {
  if (soundBankCache) return soundBankCache;
  const buffers = new Map<SoundKey, Float32Array>();
  const dir = join(assetRoot, "assets", "chart");
  await Promise.all(
    (Object.keys(SOUND_FILES) as SoundKey[]).map(async (key) => {
      const fullPath = join(dir, SOUND_FILES[key]);
      if (existsSync(fullPath)) {
        const pcm = await decodeToPcmF32(fullPath);
        buffers.set(key, pcm);
      }
    }),
  );

  // Crossfade touch_hold.wav loop tail with leading audible frames (matches AudioManager.ts:379-394)
  let touchHoldLoopStartFrame = 0;
  const touchHold = buffers.get("touch_hold");
  if (touchHold) {
    const totalFrames = Math.floor(touchHold.length / CHANNELS);
    const leadFrames = Math.round((SOUND_LEAD_MS / 1000) * SAMPLE_RATE);
    const fadeFrames = Math.min(
      Math.round((MONOPHONIC_RELEASE_MS / 1000) * SAMPLE_RATE),
      Math.max(0, Math.floor((totalFrames - leadFrames) / 2)),
    );
    for (let i = 0; i < fadeFrames; i++) {
      const gain = (i + 1) / fadeFrames;
      const tailFrame = totalFrames - fadeFrames + i;
      const headFrame = leadFrames + i;
      for (let ch = 0; ch < CHANNELS; ch++) {
        const tIdx = tailFrame * CHANNELS + ch;
        const hIdx = headFrame * CHANNELS + ch;
        touchHold[tIdx] = touchHold[tIdx] * (1 - gain) + touchHold[hIdx] * gain;
      }
    }
    touchHoldLoopStartFrame = leadFrames + fadeFrames;
  }

  soundBankCache = { buffers, touchHoldLoopStartFrame };
  return soundBankCache;
}

/**
 * Pre-decodes all 11 static chart hit-sound WAVs once per persistent worker process.
 */
export async function warmSoundBank(assetRoot: string): Promise<void> {
  await loadSoundBank(assetRoot);
}

/**
 * Mixes `src` PCM into `dest` starting at `startFrame` (which may be negative for pre-clip tails),
 * with optional truncation at `maxFrames` and smooth linear release ramp (`releaseFrames`) to prevent clicks.
 */
function mixInto(
  dest: Float32Array,
  src: Float32Array,
  startFrame: number,
  gain: number,
  maxFrames?: number,
  releaseFrames = 0,
): void {
  const totalDestFrames = Math.floor(dest.length / CHANNELS);
  const fullSrcFrames = Math.floor(src.length / CHANNELS);
  const truncated = typeof maxFrames === "number" && maxFrames < fullSrcFrames;
  const srcFrames = truncated ? Math.max(0, maxFrames) : fullSrcFrames;
  if (srcFrames <= 0) return;

  const actualRelease = truncated ? Math.min(srcFrames, Math.max(0, releaseFrames)) : 0;
  const fadeStart = srcFrames - actualRelease;

  const firstFrame = Math.max(0, -startFrame);
  const endFrame = Math.min(srcFrames, totalDestFrames - startFrame);
  for (let f = firstFrame; f < endFrame; f++) {
    let env = 1;
    if (actualRelease > 0 && f >= fadeStart) {
      env = (srcFrames - f) / actualRelease;
    }
    const dIdx = (startFrame + f) * CHANNELS;
    const sIdx = f * CHANNELS;
    const g = gain * env;
    dest[dIdx] += src[sIdx] * g;
    dest[dIdx + 1] += src[sIdx + 1] * g;
  }
}

/**
 * Mixes looped `touch_hold.wav` continuous hold sound into `dest`, matching AudioManager.ts:662-726.
 */
function mixTouchHold(
  dest: Float32Array,
  buf: Float32Array,
  loopStartFrame: number,
  startFrame: number,
  audibleDurationMs: number,
  gain: number,
): void {
  const totalDestFrames = Math.floor(dest.length / CHANNELS);
  const bufFrames = Math.floor(buf.length / CHANNELS);
  if (bufFrames <= 0 || audibleDurationMs <= 0) return;

  const leadFrames = Math.round((SOUND_LEAD_MS / 1000) * SAMPLE_RATE);
  const totalPlayFrames = leadFrames + Math.round((audibleDurationMs / 1000) * SAMPLE_RATE);
  const releaseFrames = Math.round((MONOPHONIC_RELEASE_MS / 1000) * SAMPLE_RATE);
  const attackEnd = leadFrames + Math.min(releaseFrames, Math.floor((totalPlayFrames - leadFrames) / 2));
  const releaseStart = Math.max(attackEnd, totalPlayFrames - releaseFrames);
  const loopLen = Math.max(1, bufFrames - loopStartFrame);

  const firstFrame = Math.max(0, -startFrame);
  const endFrame = Math.min(totalPlayFrames, totalDestFrames - startFrame);

  for (let f = firstFrame; f < endFrame; f++) {
    let env = 1;
    if (f < leadFrames) {
      env = 1; // buffer itself holds leading silence
    } else if (f < attackEnd && attackEnd > leadFrames) {
      env = (f - leadFrames) / (attackEnd - leadFrames);
    } else if (f >= releaseStart && totalPlayFrames > releaseStart) {
      env = (totalPlayFrames - f) / (totalPlayFrames - releaseStart);
    }

    const srcFrame = f < bufFrames ? f : loopStartFrame + ((f - bufFrames) % loopLen);
    const dIdx = (startFrame + f) * CHANNELS;
    const sIdx = srcFrame * CHANNELS;
    const g = gain * env;
    dest[dIdx] += buf[sIdx] * g;
    dest[dIdx + 1] += buf[sIdx + 1] * g;
  }
}

export interface MixAudioOptions {
  assetRoot: string;
  musicPath: string | null;
  chart: Chart | null;
  window: ClipWindow;
  durationSec: number;
  musicVolume: number;
  sfxVolume: number;
  fadeSec: number;
  /** Optional hit-sound offset in ms (default 0, added to ANSWER_SOUND_BASE_OFFSET_MS = -50ms) */
  soundOffsetMs?: number;
  outputPcmPath: string;
}

/**
 * Decodes the song clip with sample-accurate seeking (preserving leading silence when
 * `musicStartSec < 0`), mixes all 11 maimai hit sounds with exact `AudioManager.ts` parity
 * (monophonic 8ms release fades, dense-gap clamping, looped `touch_hold`), applies smooth
 * head/tail fades and soft limiting, and writes stereo 48kHz f32le PCM.
 */
export async function renderMixedClipAudio(opts: MixAudioOptions): Promise<void> {
  const totalFrames = Math.round(opts.durationSec * SAMPLE_RATE);
  const mix = new Float32Array(totalFrames * CHANNELS);

  // 1. Sample-accurate music track placement (pads leading silence when musicStartSec < 0)
  if (opts.musicPath) {
    try {
      const musicStartSec = opts.window.musicStartSec;
      const destStartFrame = musicStartSec < 0 ? Math.round(-musicStartSec * SAMPLE_RATE) : 0;
      const decodeSeekSec = Math.max(0, musicStartSec);
      const decodeDurationSec = opts.durationSec - Math.max(0, -musicStartSec) + 0.1;

      if (decodeDurationSec > 0 && destStartFrame < totalFrames) {
        const musicPcm = await decodeToPcmF32(opts.musicPath, decodeSeekSec, decodeDurationSec);
        mixInto(mix, musicPcm, destStartFrame, opts.musicVolume);
      }
    } catch (err) {
      console.warn(`[Audio] Failed to decode music ${opts.musicPath}: ${(err as Error).message}`);
    }
  }

  // 2. Hit-sound mixing with 1:1 AudioManager.ts parity
  if (opts.chart && opts.sfxVolume > 0) {
    const bank = await loadSoundBank(opts.assetRoot);
    const events = prepareAudioEvents(opts.chart.notes);
    const answerGain = opts.sfxVolume * 0.65;
    const judgeGain = opts.sfxVolume * 0.95;
    const timingOffsetMs = ANSWER_SOUND_BASE_OFFSET_MS + (opts.soundOffsetMs ?? 0);
    const releaseFrames = Math.round((MONOPHONIC_RELEASE_MS / 1000) * SAMPLE_RATE);

    const addSound = (
      key: SoundKey,
      eventMs: number,
      gain: number,
      maxDurationMs?: number,
      releaseMs = 0,
    ) => {
      const buf = bank.buffers.get(key);
      if (!buf) return;
      const clipOffsetMs = eventMs - opts.window.startChartMs + timingOffsetMs;
      const startFrame = Math.round((clipOffsetMs / 1000) * SAMPLE_RATE);
      if (startFrame >= totalFrames) return;
      const maxFrames =
        typeof maxDurationMs === "number" && Number.isFinite(maxDurationMs)
          ? Math.max(1, Math.round(((SOUND_LEAD_MS + maxDurationMs) / 1000) * SAMPLE_RATE))
          : undefined;
      const relFrames = releaseMs > 0 ? Math.round((releaseMs / 1000) * SAMPLE_RATE) : 0;
      mixInto(mix, buf, startFrame, gain, maxFrames, relFrames);
    };

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      // Include touch_holds that started before the window and extend into it
      if (ev.hasTouchHoldSound && ev.touchHoldDurationMs > 0) {
        const holdDurMs = Math.min(ev.touchHoldDurationMs, ev.touchHoldGapMs);
        if (ev.timeMs + holdDurMs >= opts.window.startChartMs - 100 && ev.timeMs <= opts.window.endChartMs + 150) {
          const thBuf = bank.buffers.get("touch_hold");
          if (thBuf) {
            const clipOffsetMs = ev.timeMs - opts.window.startChartMs + timingOffsetMs;
            const startFrame = Math.round((clipOffsetMs / 1000) * SAMPLE_RATE);
            mixTouchHold(mix, thBuf, bank.touchHoldLoopStartFrame, startFrame, holdDurMs, judgeGain * 0.85);
          }
        }
      }

      if (ev.timeMs < opts.window.startChartMs - 400) continue;
      if (ev.timeMs > opts.window.endChartMs + 150) break;

      const nextGapMs = i + 1 < events.length ? events[i + 1].timeMs - ev.timeMs : Infinity;
      const denseLimitMs = nextGapMs < DENSE_GAP_MS ? Math.max(nextGapMs * 3, MIN_TICK_TAIL_MS) : Infinity;

      // Answer sound layer (exact AudioManager.shouldPlaySound parity)
      const playAnswer =
        ev.hasBaseSound ||
        ev.hasTouchSound ||
        ev.hasFireworkSound ||
        ev.hasHoldEndSound ||
        ev.hasTouchHoldEndSound ||
        ev.hasTouchHoldEndFireworkSound;
      if (playAnswer) {
        addSound("answer", ev.timeMs, answerGain, denseLimitMs, 0);
      }

      // Judge sound layer (exact AudioManager.layerVoicesOf parity — independent layers!)
      if (ev.hasTapJudgeSound || ev.hasHoldEndSound) {
        addSound("tap", ev.timeMs, judgeGain, denseLimitMs, 0);
      }
      if (ev.hasExJudgeSound) {
        addSound("ex", ev.timeMs, judgeGain, Math.min(ev.exGapMs, denseLimitMs), MONOPHONIC_RELEASE_MS);
      }
      if (ev.hasBreakJudgeSound) {
        addSound("break", ev.timeMs, judgeGain, ev.breakGapMs, MONOPHONIC_RELEASE_MS);
        addSound("cheer", ev.timeMs, judgeGain * 0.75, ev.breakGapMs, MONOPHONIC_RELEASE_MS);
      }
      if (ev.hasTouchSound || ev.hasTouchHoldEndSound) {
        addSound("touch", ev.timeMs, judgeGain * 0.85, denseLimitMs, 0);
      }
      if (ev.hasFireworkSound || ev.hasTouchHoldEndFireworkSound) {
        addSound("firework", ev.timeMs, judgeGain * 0.85, ev.fireworkGapMs, MONOPHONIC_RELEASE_MS);
      }
      if (ev.hasSlideSound) {
        addSound("slide", ev.timeMs, judgeGain * 0.9, ev.slideGapMs, MONOPHONIC_RELEASE_MS);
      }
      if (ev.hasBreakSlideSound) {
        addSound("break_slide", ev.timeMs, judgeGain * 0.9, ev.breakSlideGapMs, MONOPHONIC_RELEASE_MS);
      }
      if (ev.hasBreakSlideCheerSound) {
        addSound("break_slide_cheer", ev.timeMs, judgeGain * 0.8, ev.breakSlideCheerGapMs, MONOPHONIC_RELEASE_MS);
      }
    }
    void releaseFrames;
  }

  // 3. Smooth fade-in and fade-out + soft tanh limiter to prevent harsh digital clipping
  const fadeFrames = Math.min(Math.floor(totalFrames / 3), Math.round(opts.fadeSec * SAMPLE_RATE));
  for (let f = 0; f < totalFrames; f++) {
    let env = 1;
    if (f < fadeFrames) {
      env = f / Math.max(1, fadeFrames);
    } else if (f >= totalFrames - fadeFrames) {
      env = (totalFrames - 1 - f) / Math.max(1, fadeFrames);
    }
    const idx = f * CHANNELS;
    mix[idx] = Math.tanh(mix[idx] * env);
    mix[idx + 1] = Math.tanh(mix[idx + 1] * env);
  }

  await writeFile(opts.outputPcmPath, Buffer.from(mix.buffer, mix.byteOffset, mix.byteLength));
}

export async function writeSilentPcm(outputPcmPath: string, durationSec: number): Promise<void> {
  const totalFrames = Math.round(durationSec * SAMPLE_RATE);
  const buf = Buffer.alloc(totalFrames * CHANNELS * 4);
  await writeFile(outputPcmPath, buf);
}

export interface SlideBgmPcmOptions {
  bgmPath: string;
  durationSec: number;
  volume: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  outputPcmPath: string;
}

/**
 * Decodes a slide BGM audio file (`.m4a` / `.mp3` / `.wav`) via FFmpeg into 48kHz stereo f32le PCM,
 * seamlessly loops it to `durationSec`, applies `volume` + smooth head/tail fades + soft limiter,
 * and writes raw PCM for slide muxing. Works on every FFmpeg build including `ffmpeg-slim-v2`
 * (zero dependency on `afade`/`volume`/`anullsrc` filters). Falls back to silence on error.
 */
export async function renderSlideBgmPcm(opts: SlideBgmPcmOptions): Promise<boolean> {
  const totalFrames = Math.max(1, Math.round(opts.durationSec * SAMPLE_RATE));
  if (!opts.bgmPath || !existsSync(opts.bgmPath) || opts.volume <= 0) {
    await writeSilentPcm(opts.outputPcmPath, opts.durationSec);
    return false;
  }

  try {
    const src = await decodeToPcmF32(opts.bgmPath);
    const srcFrames = Math.floor(src.length / CHANNELS);
    if (srcFrames <= 0) {
      await writeSilentPcm(opts.outputPcmPath, opts.durationSec);
      return false;
    }

    const mix = new Float32Array(totalFrames * CHANNELS);
    const fadeInFrames = Math.min(
      Math.floor(totalFrames / 2),
      Math.round((opts.fadeInSec ?? 0.35) * SAMPLE_RATE),
    );
    const fadeOutFrames = Math.min(
      Math.floor(totalFrames / 2),
      Math.round((opts.fadeOutSec ?? 0.55) * SAMPLE_RATE),
    );
    const gain = Math.max(0, Math.min(2, opts.volume));

    for (let f = 0; f < totalFrames; f++) {
      let env = 1;
      if (fadeInFrames > 0 && f < fadeInFrames) {
        env *= f / fadeInFrames;
      }
      if (fadeOutFrames > 0 && f >= totalFrames - fadeOutFrames) {
        env *= (totalFrames - 1 - f) / fadeOutFrames;
      }
      const sFrame = f % srcFrames;
      const sIdx = sFrame * CHANNELS;
      const dIdx = f * CHANNELS;
      const g = gain * env;
      mix[dIdx] = Math.tanh(src[sIdx] * g);
      mix[dIdx + 1] = Math.tanh(src[sIdx + 1] * g);
    }

    await writeFile(opts.outputPcmPath, Buffer.from(mix.buffer, mix.byteOffset, mix.byteLength));
    return true;
  } catch (err) {
    console.warn(`[Audio] Failed to decode slide BGM ${opts.bgmPath}: ${(err as Error).message}`);
    await writeSilentPcm(opts.outputPcmPath, opts.durationSec);
    return false;
  }
}

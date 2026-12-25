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

let soundBankCache: Map<SoundKey, Float32Array> | null = null;

function decodeToPcmF32(inputPath: string, seekSec?: number, durationSec?: number): Promise<Float32Array> {
  return new Promise((resolve, reject) => {
    const args: string[] = ["-hide_banner", "-loglevel", "error"];
    if (typeof seekSec === "number" && seekSec > 0) {
      args.push("-ss", seekSec.toFixed(4));
    }
    args.push("-i", inputPath);
    if (typeof durationSec === "number" && durationSec > 0) {
      args.push("-t", durationSec.toFixed(4));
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
      const out = new Float32Array(sampleCount);
      for (let i = 0; i < sampleCount; i++) {
        out[i] = raw.readFloatLE(i * 4);
      }
      resolve(out);
    });
  });
}

async function loadSoundBank(assetRoot: string): Promise<Map<SoundKey, Float32Array>> {
  if (soundBankCache) return soundBankCache;
  const bank = new Map<SoundKey, Float32Array>();
  const dir = join(assetRoot, "assets", "chart");
  await Promise.all(
    (Object.keys(SOUND_FILES) as SoundKey[]).map(async (key) => {
      const fullPath = join(dir, SOUND_FILES[key]);
      if (existsSync(fullPath)) {
        const pcm = await decodeToPcmF32(fullPath);
        bank.set(key, pcm);
      }
    }),
  );
  soundBankCache = bank;
  return bank;
}

function mixInto(
  dest: Float32Array,
  src: Float32Array,
  startFrame: number,
  gain: number,
  maxFrames?: number,
): void {
  const totalDestFrames = dest.length / CHANNELS;
  const srcFrames = Math.min(src.length / CHANNELS, maxFrames ?? Infinity);
  const firstFrame = Math.max(0, -startFrame);
  const endFrame = Math.min(srcFrames, totalDestFrames - startFrame);
  for (let f = firstFrame; f < endFrame; f++) {
    const dIdx = (startFrame + f) * CHANNELS;
    const sIdx = f * CHANNELS;
    dest[dIdx] += src[sIdx] * gain;
    dest[dIdx + 1] += src[sIdx + 1] * gain;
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
  outputPcmPath: string;
}

/**
 * Decodes the song clip, mixes accurate maimai hit sounds from `prepareAudioEvents`,
 * applies smooth head/tail fades and soft limiting, and writes stereo 48kHz f32le PCM.
 */
export async function renderMixedClipAudio(opts: MixAudioOptions): Promise<void> {
  const totalFrames = Math.round(opts.durationSec * SAMPLE_RATE);
  const mix = new Float32Array(totalFrames * CHANNELS);

  if (opts.musicPath) {
    try {
      const musicPcm = await decodeToPcmF32(
        opts.musicPath,
        Math.max(0, opts.window.musicStartSec),
        opts.durationSec + 0.25,
      );
      mixInto(mix, musicPcm, 0, opts.musicVolume);
    } catch (err) {
      console.warn(`[Audio] Failed to decode music ${opts.musicPath}: ${(err as Error).message}`);
    }
  }

  if (opts.chart && opts.sfxVolume > 0) {
    const bank = await loadSoundBank(opts.assetRoot);
    const events = prepareAudioEvents(opts.chart.notes);
    const answerGain = opts.sfxVolume * 0.65;
    const judgeGain = opts.sfxVolume * 0.95;

    const addSound = (key: SoundKey, eventMs: number, gain: number, maxDurationMs?: number) => {
      const buf = bank.get(key);
      if (!buf) return;
      const clipOffsetMs = eventMs - opts.window.startChartMs + ANSWER_SOUND_BASE_OFFSET_MS;
      const startFrame = Math.round((clipOffsetMs / 1000) * SAMPLE_RATE);
      if (startFrame >= totalFrames) return;
      const maxFrames =
        typeof maxDurationMs === "number" && Number.isFinite(maxDurationMs)
          ? Math.max(0, Math.round(((maxDurationMs - ANSWER_SOUND_BASE_OFFSET_MS) / 1000) * SAMPLE_RATE))
          : undefined;
      mixInto(mix, buf, startFrame, gain, maxFrames);
    };

    for (const ev of events) {
      if (ev.timeMs < opts.window.startChartMs - 400) continue;
      if (ev.timeMs > opts.window.endChartMs + 150) break;

      if (ev.hasBaseSound || ev.hasHoldEndSound || ev.hasTouchHoldEndSound || ev.hasTouchSound) {
        addSound("answer", ev.timeMs, answerGain);
      }
      if (ev.hasBreakJudgeSound) {
        addSound("break", ev.timeMs, judgeGain, ev.breakGapMs);
        addSound("cheer", ev.timeMs, judgeGain * 0.75, ev.breakGapMs);
      } else if (ev.hasExJudgeSound) {
        addSound("ex", ev.timeMs, judgeGain, ev.exGapMs);
      } else if (ev.hasTapJudgeSound) {
        addSound("tap", ev.timeMs, judgeGain);
      }
      if (ev.hasSlideSound) {
        addSound("slide", ev.timeMs, judgeGain * 0.9, ev.slideGapMs);
      }
      if (ev.hasBreakSlideSound) {
        addSound("break_slide", ev.timeMs, judgeGain * 0.9, ev.breakSlideGapMs);
      }
      if (ev.hasBreakSlideCheerSound) {
        addSound("break_slide_cheer", ev.timeMs, judgeGain * 0.8, ev.breakSlideCheerGapMs);
      }
      if (ev.hasFireworkSound || ev.hasTouchHoldEndFireworkSound) {
        addSound("firework", ev.timeMs, judgeGain * 0.85, ev.fireworkGapMs);
      } else if (ev.hasTouchSound || ev.hasTouchHoldEndSound) {
        addSound("touch", ev.timeMs, judgeGain * 0.85);
      }
    }
  }

  // Smooth fade-in and fade-out + soft tanh limiter to prevent harsh digital clipping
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

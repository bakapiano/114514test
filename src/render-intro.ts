import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createCanvas, loadImage, type Image } from "@napi-rs/canvas";
import { fetchCoverBuffer } from "./assets";
import { CHANNELS, SAMPLE_RATE, writeSilentPcm } from "./audio";
import { ensureFontsLoaded } from "./fonts";
import { buildIntroFrameCanvas } from "./layout";
import type { B50Data } from "./types";

export async function renderIntroClip(opts: {
  data: B50Data;
  outputPath: string;
  preset?: string;
}): Promise<void> {
  ensureFontsLoaded();
  const { width, height, fps, introDurationSec } = opts.data.settings;
  await mkdir(dirname(opts.outputPath), { recursive: true });

  // Fetch up to 50 covers with bounded concurrency
  const entries = [...opts.data.b15, ...opts.data.b35];
  const covers = new Map<number, Image>();
  const queue = [...entries];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (queue.length) {
        const entry = queue.shift()!;
        if (covers.has(entry.lxnsMusicId)) continue;
        const buf = await fetchCoverBuffer(entry);
        if (!buf) continue;
        try {
          covers.set(entry.lxnsMusicId, await loadImage(buf));
        } catch {
          // ignore bad cover
        }
      }
    }),
  );

  const staticIntro = await buildIntroFrameCanvas(opts.data, covers, width, height);
  const tempPcmPath = join(dirname(opts.outputPath), `.tmp_intro_${Date.now()}.pcm`);
  await writeSilentPcm(tempPcmPath, introDurationSec);

  const ffmpegArgs = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgba",
    "-s",
    `${width}x${height}`,
    "-r",
    String(fps),
    "-i",
    "pipe:0",
    "-f",
    "f32le",
    "-ar",
    String(SAMPLE_RATE),
    "-ac",
    String(CHANNELS),
    "-i",
    tempPcmPath,
    "-c:v",
    "libx264",
    "-preset",
    opts.preset ?? "veryfast",
    "-crf",
    "19",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    "-shortest",
    opts.outputPath,
  ];

  const ffmpeg = spawn("ffmpeg", ffmpegArgs, { stdio: ["pipe", "ignore", "pipe"] });
  const stderrChunks: Buffer[] = [];
  ffmpeg.stderr.on("data", (d: Buffer) => stderrChunks.push(d));
  const exitPromise = new Promise<void>((resolve, reject) => {
    ffmpeg.on("error", reject);
    ffmpeg.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg intro failed (${code}): ${Buffer.concat(stderrChunks).toString("utf8")}`));
    });
  });

  const frameCanvas = createCanvas(width, height);
  const ctx = frameCanvas.getContext("2d");
  const totalFrames = Math.round(introDurationSec * fps);
  const fadeFrames = Math.round(0.6 * fps);

  try {
    for (let f = 0; f < totalFrames; f++) {
      ctx.fillStyle = "#080c17";
      ctx.fillRect(0, 0, width, height);

      let alpha = 1;
      if (f < fadeFrames) alpha = f / Math.max(1, fadeFrames);
      else if (f >= totalFrames - fadeFrames) alpha = (totalFrames - 1 - f) / Math.max(1, fadeFrames);

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.drawImage(staticIntro, 0, 0);
      ctx.restore();

      const raw = frameCanvas.data();
      if (!ffmpeg.stdin.write(raw)) {
        await once(ffmpeg.stdin, "drain");
      }
    }
    ffmpeg.stdin.end();
    await exitPromise;
  } finally {
    await unlink(tempPcmPath).catch(() => {});
  }
}

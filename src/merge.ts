import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, open, readdir, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { CHANNELS, SAMPLE_RATE } from "./audio";
import { loadB50Data, parseArgs } from "./load-b50";
import { buildPlaybackOrder } from "./types";

function runProcessCapture(cmd: string, args: string[]): Promise<Buffer> {
  return new Promise((resolvePromise, reject) => {
    const proc = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const errs: Buffer[] = [];
    proc.stdout.on("data", (d: Buffer) => out.push(d));
    proc.stderr.on("data", (d: Buffer) => errs.push(d));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) resolvePromise(Buffer.concat(out));
      else reject(new Error(`${cmd} exited ${code}: ${Buffer.concat(errs).toString("utf8")}`));
    });
  });
}

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const proc = spawn("ffmpeg", args, { stdio: ["ignore", "inherit", "pipe"] });
    const errs: Buffer[] = [];
    proc.stderr.on("data", (d: Buffer) => errs.push(d));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`ffmpeg concat exited ${code}: ${Buffer.concat(errs).toString("utf8")}`));
    });
  });
}

async function probeVideoDurationSec(clipPath: string): Promise<number> {
  const out = await runProcessCapture("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=duration",
    "-of",
    "csv=p=0",
    clipPath,
  ]);
  const dur = Number(out.toString("utf8").trim());
  if (!Number.isFinite(dur) || dur <= 0) {
    throw new Error(`Could not probe video duration for ${clipPath}: "${out.toString("utf8").trim()}"`);
  }
  return dur;
}

/**
 * Decodes each clip's audio honoring its individual MP4 edit list (`elst`), then trims/pads
 * each clip's stereo 48kHz f32le PCM to its EXACT video stream duration so concatenating
 * 50+ clips produces 0.0ms cumulative audio-video drift (eliminating FFmpeg AAC priming
 * accumulation of ~29.3ms/clip = ~1.5s over 52 clips under `-f concat -c copy`).
 */
async function buildGaplessMergedAudioPcm(files: string[], outPcmPath: string): Promise<void> {
  const fh = await open(outPcmPath, "w");
  const bytesPerFrame = CHANNELS * 4;
  try {
    for (const clipPath of files) {
      const videoDurSec = await probeVideoDurationSec(clipPath);
      const exactBytes = Math.round(videoDurSec * SAMPLE_RATE) * bytesPerFrame;
      const rawPcm = await runProcessCapture("ffmpeg", [
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        clipPath,
        "-f",
        "f32le",
        "-acodec",
        "pcm_f32le",
        "-ar",
        String(SAMPLE_RATE),
        "-ac",
        String(CHANNELS),
        "pipe:1",
      ]);

      if (rawPcm.byteLength >= exactBytes) {
        await fh.write(rawPcm.subarray(0, exactBytes));
      } else {
        await fh.write(rawPcm);
        const padBytes = exactBytes - rawPcm.byteLength;
        if (padBytes > 0) {
          await fh.write(Buffer.alloc(padBytes));
        }
      }
    }
  } finally {
    await fh.close();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const data = await loadB50Data(args);
  const clipsDir = resolve(process.cwd(), args["clips-dir"] || "out/clips");
  const outputPath = resolve(process.cwd(), args.output || "out/b50.mp4");
  await mkdir(dirname(outputPath), { recursive: true });

  const presentFiles = existsSync(clipsDir) ? await readdir(clipsDir) : [];
  const opFiles = presentFiles
    .filter((f) => /^00_(intro|op_\d+)\.mp4$/.test(f))
    .sort()
    .map((f) => join(clipsDir, f));
  const edFiles = presentFiles
    .filter((f) => /^99_ed_\d+\.mp4$/.test(f))
    .sort()
    .map((f) => join(clipsDir, f));

  const ordered = buildPlaybackOrder(data);
  const songFiles: string[] = [];
  const missing: string[] = [];
  for (const item of ordered) {
    const clipPath = join(clipsDir, item.clipFileName);
    if (existsSync(clipPath)) {
      songFiles.push(clipPath);
    } else {
      missing.push(item.clipFileName);
    }
  }

  const files = [...opFiles, ...songFiles, ...edFiles];
  if (files.length === 0) {
    throw new Error(`No clips found in ${clipsDir} (files present: ${presentFiles.join(", ")})`);
  }
  if (missing.length > 0) {
    console.warn(`[Merge] Missing ${missing.length} clips: ${missing.join(", ")}`);
  }

  const concatListPath = join(clipsDir, "concat.txt");
  const listContent = files
    .map((f) => `file '${f.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`)
    .join("\n");
  await writeFile(concatListPath, listContent + "\n", "utf8");

  const mergedAudioPcmPath = join(clipsDir, `.tmp_merged_audio_${process.pid}_${Date.now()}.pcm`);

  const t0 = Date.now();
  console.log(
    `[Merge] Zero-drift merging ${opFiles.length} OP + ${songFiles.length} songs + ${edFiles.length} ED (-c:v copy + gapless AAC) -> ${outputPath}...`,
  );

  try {
    await buildGaplessMergedAudioPcm(files, mergedAudioPcmPath);
    await runFfmpeg([
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      concatListPath,
      "-f",
      "f32le",
      "-ar",
      String(SAMPLE_RATE),
      "-ac",
      String(CHANNELS),
      "-i",
      mergedAudioPcmPath,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-c:v",
      "copy",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-movflags",
      "+faststart",
      outputPath,
    ]);
  } finally {
    await unlink(mergedAudioPcmPath).catch(() => {});
  }

  const info = await stat(outputPath);
  const sizeMb = (info.size / (1024 * 1024)).toFixed(1);
  console.log(`[Merge] Done in ${((Date.now() - t0) / 1000).toFixed(1)}s — ${outputPath} (${sizeMb} MB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

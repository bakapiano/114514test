import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, open, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { CHANNELS, SAMPLE_RATE } from "./audio";
import { loadB50Data, parseArgs } from "./load-b50";
import { buildUnifiedTimeline, type B50Data } from "./types";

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

interface Mp4Box {
  type: string;
  contentStart: number;
  end: number;
}

function iterMp4Boxes(buf: Buffer, start: number, end: number): Mp4Box[] {
  const boxes: Mp4Box[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = buf.readUInt32BE(offset);
    const type = buf.toString("ascii", offset + 4, offset + 8);
    let headerLen = 8;
    if (size === 1) {
      if (offset + 16 > end) break;
      size = Number(buf.readBigUInt64BE(offset + 8));
      headerLen = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < headerLen || offset + size > end) break;
    boxes.push({ type, contentStart: offset + headerLen, end: offset + size });
    offset += size;
  }
  return boxes;
}

function readMdhdOrMvhdDurationSec(buf: Buffer, contentStart: number, end: number): number | null {
  if (contentStart + 20 > end) return null;
  const version = buf[contentStart];
  if (version === 0) {
    const timescale = buf.readUInt32BE(contentStart + 12);
    const duration = buf.readUInt32BE(contentStart + 16);
    return timescale > 0 && duration > 0 ? duration / timescale : null;
  }
  if (version === 1 && contentStart + 32 <= end) {
    const timescale = buf.readUInt32BE(contentStart + 20);
    const duration = Number(buf.readBigUInt64BE(contentStart + 24));
    return timescale > 0 && duration > 0 ? duration / timescale : null;
  }
  return null;
}

/**
 * Reads exact video track duration (seconds) directly from MP4 ISO BMFF `moov -> trak -> mdia -> mdhd`
 * (or `mvhd` fallback) in pure Node JS — zero `ffprobe` dependency so it works 100% with slim static FFmpeg!
 */
export async function readMp4VideoDurationSec(clipPath: string): Promise<number> {
  const buf = await readFile(clipPath);
  const topBoxes = iterMp4Boxes(buf, 0, buf.length);
  const moov = topBoxes.find((b) => b.type === "moov");
  if (!moov) {
    throw new Error(`Invalid MP4 (missing moov atom): ${clipPath}`);
  }

  let mvhdFallback: number | null = null;
  for (const child of iterMp4Boxes(buf, moov.contentStart, moov.end)) {
    if (child.type === "mvhd") {
      mvhdFallback = readMdhdOrMvhdDurationSec(buf, child.contentStart, child.end);
    } else if (child.type === "trak") {
      const mdia = iterMp4Boxes(buf, child.contentStart, child.end).find((b) => b.type === "mdia");
      if (!mdia) continue;
      let isVideo = false;
      let mdhdDur: number | null = null;
      for (const mChild of iterMp4Boxes(buf, mdia.contentStart, mdia.end)) {
        if (mChild.type === "hdlr" && mChild.contentStart + 12 <= mChild.end) {
          const handler = buf.toString("ascii", mChild.contentStart + 8, mChild.contentStart + 12);
          if (handler === "vide") isVideo = true;
        } else if (mChild.type === "mdhd") {
          mdhdDur = readMdhdOrMvhdDurationSec(buf, mChild.contentStart, mChild.end);
        }
      }
      if (isVideo && mdhdDur !== null) {
        return mdhdDur;
      }
    }
  }

  if (mvhdFallback !== null) {
    return mvhdFallback;
  }
  throw new Error(`Could not determine MP4 video duration from atoms: ${clipPath}`);
}

/**
 * Decodes each clip's audio honoring its individual MP4 edit list (`elst`), then trims/pads
 * each clip's stereo 48kHz f32le PCM in pure Node JS to its EXACT video track duration so
 * concatenating 50+ clips produces 0.0ms cumulative audio-video drift (eliminating FFmpeg AAC
 * priming accumulation of ~29.3ms/clip = ~1.5s over 52 clips under `-f concat -c copy`).
 * Requires ZERO `ffprobe` and ZERO extra FFmpeg audio filters (100% slim-FFmpeg compatible!).
 */
async function buildGaplessMergedAudioPcm(files: string[], outPcmPath: string): Promise<void> {
  const fh = await open(outPcmPath, "w");
  const bytesPerFrame = CHANNELS * 4;
  try {
    for (const clipPath of files) {
      const videoDurSec = await readMp4VideoDurationSec(clipPath);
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
  const clipsDir = resolve(process.cwd(), args["clips-dir"] || "out/clips");
  const outputPath = resolve(process.cwd(), args.output || "out/b50.mp4");
  await mkdir(dirname(outputPath), { recursive: true });

  const hasExplicitInput = Boolean(args.input || args.b50 || args["b50-url"] || process.env.B50_INPUT_URL);
  const defaultInputPath = resolve(process.cwd(), "data/b50.json");
  let data: B50Data | null = null;
  if (hasExplicitInput || existsSync(defaultInputPath)) {
    data = await loadB50Data(args);
  }

  const presentFiles = existsSync(clipsDir) ? await readdir(clipsDir) : [];
  const files: string[] = [];
  const missing: string[] = [];
  let slideCount = 0;
  let songCount = 0;

  if (data) {
    const timeline = buildUnifiedTimeline(data);
    let legacyOpIdx = 0;
    let legacyEdIdx = 0;
    let seenAnySong = false;

    for (const item of timeline) {
      if (item.kind === "slide") {
        const primaryPath = join(clipsDir, item.slideFileName);
        if (existsSync(primaryPath)) {
          files.push(primaryPath);
          slideCount += 1;
        } else {
          // Legacy filename fallback for pre-existing rendered directories
          const legacyName = !seenAnySong
            ? `00_op_${String(legacyOpIdx++).padStart(2, "0")}.mp4`
            : `99_ed_${String(legacyEdIdx++).padStart(2, "0")}.mp4`;
          const legacyPath = join(clipsDir, legacyName);
          if (existsSync(legacyPath)) {
            files.push(legacyPath);
            slideCount += 1;
          } else {
            missing.push(item.slideFileName);
          }
        }
      } else {
        seenAnySong = true;
        const primaryPath = join(clipsDir, item.clipFileName);
        const altPath = join(clipsDir, `clip-${item.clipIndex}.mp4`);
        if (existsSync(primaryPath)) {
          files.push(primaryPath);
          songCount += 1;
        } else if (existsSync(altPath)) {
          files.push(altPath);
          songCount += 1;
        } else {
          missing.push(item.clipFileName);
        }
      }
    }
  } else {
    // Fallback file-scan order when --b50 / --input is omitted
    const opFiles = presentFiles
      .filter((f) => /^00_(intro|op_\d+)\.mp4$/.test(f))
      .sort()
      .map((f) => join(clipsDir, f));
    const slideFiles = presentFiles
      .filter((f) => /^slide-.+\.mp4$/.test(f))
      .sort()
      .map((f) => join(clipsDir, f));
    const songFiles = presentFiles
      .filter((f) => /^clip[_-].+\.mp4$/.test(f))
      .sort()
      .map((f) => join(clipsDir, f));
    const edFiles = presentFiles
      .filter((f) => /^99_ed_\d+\.mp4$/.test(f))
      .sort()
      .map((f) => join(clipsDir, f));
    files.push(...opFiles, ...slideFiles, ...songFiles, ...edFiles);
    slideCount = opFiles.length + slideFiles.length + edFiles.length;
    songCount = songFiles.length;
  }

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
    `[Merge] Zero-drift merging ${slideCount} slide(s) + ${songCount} song(s) in unified timeline order (-c:v copy + gapless AAC) -> ${outputPath}...`,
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

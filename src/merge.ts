import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { loadB50Data, parseArgs } from "./load-b50";
import { buildPlaybackOrder } from "./types";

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

  const t0 = Date.now();
  console.log(
    `[Merge] Losslessly concatenating ${opFiles.length} OP + ${songFiles.length} songs + ${edFiles.length} ED -> ${outputPath}...`,
  );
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
    "-c",
    "copy",
    "-movflags",
    "+faststart",
    outputPath,
  ]);

  const info = await stat(outputPath);
  const sizeMb = (info.size / (1024 * 1024)).toFixed(1);
  console.log(`[Merge] Done in ${((Date.now() - t0) / 1000).toFixed(1)}s — ${outputPath} (${sizeMb} MB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

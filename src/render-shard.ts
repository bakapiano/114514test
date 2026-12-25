import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { join, resolve } from "node:path";
import { loadB50Data, parseArgs } from "./load-b50";
import { buildPlaybackOrder, type PlaybackOrderItem } from "./types";

function runClipSubprocess(
  item: PlaybackOrderItem,
  forwardedArgs: string[],
  ffmpegThreads: number,
): Promise<{ elapsedSec: number }> {
  return new Promise((resolvePromise, reject) => {
    const t0 = Date.now();
    const tsxBin = join(
      process.cwd(),
      "node_modules",
      ".bin",
      process.platform === "win32" ? "tsx.cmd" : "tsx",
    );
    const cliScript = join(process.cwd(), "src", "render-clip-cli.ts");
    const cmdArgs = [
      cliScript,
      "--order",
      String(item.orderIndex),
      "--ffmpeg-threads",
      String(ffmpegThreads),
      ...forwardedArgs,
    ];

    const proc = spawn(tsxBin, cmdArgs, {
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) {
        resolvePromise({ elapsedSec: Number(((Date.now() - t0) / 1000).toFixed(1)) });
      } else {
        reject(new Error(`Clip #${item.orderIndex} (${item.entry.title}) exited with code ${code}`));
      }
    });
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const shardIndex = Number(args.shard ?? 0);
  const totalShards = Number(args["total-shards"] ?? 1);
  if (
    !Number.isInteger(shardIndex) ||
    !Number.isInteger(totalShards) ||
    shardIndex < 0 ||
    shardIndex >= totalShards
  ) {
    throw new Error(`Invalid shard params: shard=${shardIndex}, totalShards=${totalShards}`);
  }

  const data = await loadB50Data(args);
  const allItems = buildPlaybackOrder(data);
  const myItems = allItems.filter((_, idx) => idx % totalShards === shardIndex);
  const outDir = resolve(process.cwd(), args["out-dir"] || "out/clips");
  await mkdir(outDir, { recursive: true });

  const defaultConcurrency = Math.min(2, Math.max(1, Math.floor(cpus().length / 2)));
  const concurrency = Math.max(1, Math.min(4, Number(args.concurrency || defaultConcurrency)));
  const ffmpegThreads = Math.max(1, Math.floor(cpus().length / concurrency));

  console.log(
    `[Shard ${shardIndex}/${totalShards}] Rendering ${myItems.length}/${allItems.length} clips (concurrency=${concurrency}, ffmpegThreads=${ffmpegThreads}, ${data.settings.width}x${data.settings.height}@${data.settings.fps}fps)...`,
  );

  const forwardedArgs: string[] = ["--out-dir", outDir];
  for (const key of [
    "input",
    "b50-url",
    "width",
    "height",
    "fps",
    "duration",
    "hi-speed",
    "music-offset",
    "sound-offset",
    "preset",
    "encoder",
    "hwaccel",
    "skin",
    "skin-url",
    "skin-path",
  ]) {
    if (args[key]) forwardedArgs.push(`--${key}`, args[key]);
  }

  const shardStart = Date.now();
  const queue = [...myItems];
  const results: Array<{ orderIndex: number; title: string; file: string; elapsedSec: number }> = [];

  await Promise.all(
    Array.from({ length: Math.min(concurrency, myItems.length) }, async () => {
      while (queue.length > 0) {
        const item = queue.shift()!;
        const r = await runClipSubprocess(item, forwardedArgs, ffmpegThreads);
        results.push({
          orderIndex: item.orderIndex,
          title: item.entry.title,
          file: item.clipFileName,
          elapsedSec: r.elapsedSec,
        });
      }
    }),
  );

  await writeFile(
    join(outDir, `shard_${shardIndex}_report.json`),
    JSON.stringify(
      {
        shardIndex,
        totalShards,
        concurrency,
        elapsedSec: Number(((Date.now() - shardStart) / 1000).toFixed(1)),
        clips: results.sort((a, b) => a.orderIndex - b.orderIndex),
      },
      null,
      2,
    ),
  );

  console.log(
    `[Shard ${shardIndex}/${totalShards}] Completed ${results.length} clips in ${((Date.now() - shardStart) / 1000).toFixed(1)}s`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

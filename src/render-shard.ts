import { mkdir, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { join, resolve } from "node:path";
import { loadB50Data, parseArgs } from "./load-b50";
import { runClipWorkerPool } from "./render-worker-pool";
import { buildPlaybackOrder } from "./types";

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
  const concurrency = Math.max(1, Math.min(8, Number(args.concurrency || defaultConcurrency)));
  const ffmpegThreads = args["ffmpeg-threads"]
    ? Math.max(1, Number(args["ffmpeg-threads"]))
    : Math.max(1, Math.floor(cpus().length / concurrency));

  console.log(
    `[Shard ${shardIndex}/${totalShards}] Rendering ${myItems.length}/${allItems.length} clips via persistent worker pool (concurrency=${concurrency}, ffmpegThreads=${ffmpegThreads}, ${data.settings.width}x${data.settings.height}@${data.settings.fps}fps)...`,
  );

  const b50Args: Record<string, string> = {};
  for (const key of [
    "input",
    "b50",
    "b50-url",
    "width",
    "height",
    "fps",
    "duration",
    "hi-speed",
    "music-offset",
    "sound-offset",
    "skin",
    "skin-url",
    "skin-path",
  ]) {
    if (args[key] !== undefined) b50Args[key] = args[key];
  }

  const itemByOrder = new Map(myItems.map((i) => [i.orderIndex, i]));
  const shardStart = Date.now();
  const poolResults = await runClipWorkerPool({
    projectRoot: process.cwd(),
    b50Args,
    outDir,
    orderIndices: myItems.map((i) => i.orderIndex),
    concurrency,
    preset: args.preset || "veryfast",
    encoder: args.encoder || args.hwaccel || "auto",
    ffmpegThreads,
  });

  const clips = poolResults.map((r) => {
    const item = itemByOrder.get(r.orderIndex);
    return {
      orderIndex: r.orderIndex,
      title: item?.entry.title ?? `#${r.orderIndex}`,
      file: item?.clipFileName ?? r.result.outputPath,
      elapsedSec: r.elapsedSec,
    };
  });

  await writeFile(
    join(outDir, `shard_${shardIndex}_report.json`),
    JSON.stringify(
      {
        shardIndex,
        totalShards,
        concurrency,
        elapsedSec: Number(((Date.now() - shardStart) / 1000).toFixed(1)),
        clips,
      },
      null,
      2,
    ),
  );

  console.log(
    `[Shard ${shardIndex}/${totalShards}] Completed ${clips.length} clips in ${((Date.now() - shardStart) / 1000).toFixed(1)}s`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

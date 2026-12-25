import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { loadB50Data, parseArgs } from "./load-b50";
import { renderSingleClip, type RenderClipResult } from "./render-clip";
import { buildPlaybackOrder } from "./types";

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const shardIndex = Number(args.shard ?? 0);
  const totalShards = Number(args["total-shards"] ?? 1);
  if (!Number.isInteger(shardIndex) || !Number.isInteger(totalShards) || shardIndex < 0 || shardIndex >= totalShards) {
    throw new Error(`Invalid shard params: shard=${shardIndex}, totalShards=${totalShards}`);
  }

  const data = await loadB50Data(args);
  const allItems = buildPlaybackOrder(data);
  const myItems = allItems.filter((_, idx) => idx % totalShards === shardIndex);
  const outDir = resolve(process.cwd(), args["out-dir"] || "out/clips");

  console.log(
    `[Shard ${shardIndex}/${totalShards}] Rendering ${myItems.length}/${allItems.length} clips (${data.settings.width}x${data.settings.height}@${data.settings.fps}fps, ${data.settings.clipDurationSec}s each)...`,
  );

  const summary: Array<{
    orderIndex: number;
    section: string;
    rank: number;
    title: string;
    file: string;
    result: RenderClipResult;
  }> = [];

  const shardStart = Date.now();
  for (const item of myItems) {
    const outputPath = join(outDir, item.clipFileName);
    console.log(
      `[Shard ${shardIndex}] (${summary.length + 1}/${myItems.length}) #${item.orderIndex} ${item.entry.section.toUpperCase()} #${item.entry.rank} ${item.entry.title}`,
    );
    const result = await renderSingleClip({
      assetRoot: process.cwd(),
      entry: item.entry,
      user: data.user,
      settings: data.settings,
      orderIndex: item.orderIndex,
      totalCount: allItems.length,
      outputPath,
      preset: args.preset || "veryfast",
    });
    console.log(
      `[Shard ${shardIndex}]   -> ${(result.elapsedMs / 1000).toFixed(1)}s (${result.fpsAchieved} fps) start=${result.musicStartSec}s chart=${result.usedChart} music=${result.usedMusic}`,
    );
    summary.push({
      orderIndex: item.orderIndex,
      section: item.entry.section,
      rank: item.entry.rank,
      title: item.entry.title,
      file: item.clipFileName,
      result,
    });
  }

  await writeFile(
    join(outDir, `shard_${shardIndex}_report.json`),
    JSON.stringify(
      {
        shardIndex,
        totalShards,
        elapsedSec: Number(((Date.now() - shardStart) / 1000).toFixed(1)),
        clips: summary,
      },
      null,
      2,
    ),
  );
  console.log(
    `[Shard ${shardIndex}/${totalShards}] Completed ${summary.length} clips in ${((Date.now() - shardStart) / 1000).toFixed(1)}s`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

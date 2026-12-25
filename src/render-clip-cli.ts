import { join, resolve } from "node:path";
import { loadB50Data, parseArgs } from "./load-b50";
import { renderSingleClip } from "./render-clip";
import { buildPlaybackOrder } from "./types";

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const data = await loadB50Data(args);
  const items = buildPlaybackOrder(data);

  const orderArg = args.order ? Number(args.order) : items.length;
  const item =
    items.find((i) => i.orderIndex === orderArg) ??
    items.find((i) => i.entry.musicId === args.music) ??
    items[items.length - 1];

  const outDir = resolve(process.cwd(), args["out-dir"] || "out/clips");
  const outputPath = join(outDir, item.clipFileName);
  const ffmpegThreads = args["ffmpeg-threads"] ? Number(args["ffmpeg-threads"]) : undefined;
  const encoder = args.encoder || args.hwaccel;

  console.log(
    `[RenderClip] Rendering #${item.orderIndex}/${items.length}: ${item.entry.section.toUpperCase()} #${item.entry.rank} - ${item.entry.title} (${item.entry.detailLevel})`,
  );

  const result = await renderSingleClip({
    assetRoot: process.cwd(),
    entry: item.entry,
    user: data.user,
    settings: data.settings,
    theme: data.theme,
    skin: data.skin,
    orderIndex: item.orderIndex,
    totalCount: items.length,
    outputPath,
    preset: args.preset || "veryfast",
    encoder,
    ffmpegThreads,
  });

  console.log("[RenderClip] Done:", JSON.stringify(result));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import { resolve } from "node:path";
import { loadB50Data, parseArgs } from "./load-b50";
import { renderIntroAndOutroClips } from "./render-intro";
import { buildUnifiedTimeline } from "./types";

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const data = await loadB50Data(args);
  const outDir = resolve(process.cwd(), args["out-dir"] || "out/clips");
  const encoder = args.encoder || args.hwaccel;

  const slideCount = buildUnifiedTimeline(data).filter((item) => item.kind === "slide").length;
  if (slideCount === 0) {
    console.log(`[RenderIntro] 0 text slides in timeline for ${data.user.displayName} — skipping.`);
    return;
  }

  const t0 = Date.now();
  console.log(
    `[RenderIntro] Rendering ${slideCount} text slide(s) for ${data.user.displayName}...`,
  );
  const outputs = await renderIntroAndOutroClips({
    data,
    outDir,
    assetRoot: process.cwd(),
    preset: args.preset || "veryfast",
    encoder,
  });
  console.log(`[RenderIntro] Done in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${outputs.join(", ")}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import { resolve } from "node:path";
import { loadB50Data, parseArgs } from "./load-b50";
import { renderIntroAndOutroClips } from "./render-intro";

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const data = await loadB50Data(args);
  const outDir = resolve(process.cwd(), args["out-dir"] || "out/clips");
  const encoder = args.encoder || args.hwaccel;

  const t0 = Date.now();
  console.log(
    `[RenderIntro] Rendering OP (${Math.max(1, data.opSlides?.length ?? 0)}) & ED (${data.edSlides?.length ?? 0}) slides for ${data.user.displayName}...`,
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

import { join, resolve } from "node:path";
import { loadB50Data, parseArgs } from "./load-b50";
import { renderIntroClip } from "./render-intro";

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const data = await loadB50Data(args);
  const outDir = resolve(process.cwd(), args["out-dir"] || "out/clips");
  const outputPath = join(outDir, "00_intro.mp4");

  const t0 = Date.now();
  console.log(`[RenderIntro] Rendering ${data.settings.introDurationSec}s intro for ${data.user.displayName}...`);
  await renderIntroClip({
    data,
    outputPath,
    preset: args.preset || "veryfast",
  });
  console.log(`[RenderIntro] Done in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${outputPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

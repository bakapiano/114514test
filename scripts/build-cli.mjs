#!/usr/bin/env node
/**
 * Fast esbuild CLI pre-compiler (`npm run build:cli`, ~0.3s).
 *
 * Emits pre-compiled Node 22 CJS bundles under `dist-cli/` (gitignored),
 * keeping `@napi-rs/canvas` external so native `.node` addons load cleanly
 * on Windows, macOS (arm64/x64), and Linux without `tsx` startup overhead.
 */

import { mkdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");
const OUT_DIR = join(REPO_ROOT, "dist-cli");

const ENTRIES = [
  { src: "src/render-clip-worker.ts", out: "render-worker.cjs" },
  { src: "src/render-intro-cli.ts", out: "render-intro-cli.cjs" },
  { src: "src/render-clip-cli.ts", out: "render-clip-cli.cjs" },
  { src: "src/render-shard.ts", out: "render-shard.cjs" },
  { src: "src/merge.ts", out: "merge.cjs" },
];

async function main() {
  const t0 = Date.now();
  const esbuild = await import("esbuild");
  mkdirSync(OUT_DIR, { recursive: true });

  await Promise.all(
    ENTRIES.map(async (item) => {
      const entryPoint = join(REPO_ROOT, item.src);
      const outfile = join(OUT_DIR, item.out);
      await esbuild.build({
        entryPoints: [entryPoint],
        outfile,
        bundle: true,
        platform: "node",
        format: "cjs",
        target: "node22",
        external: ["@napi-rs/canvas"],
        minify: false,
        sourcemap: false,
        logLevel: "warning",
      });
    }),
  );

  const summary = ENTRIES.map((item) => {
    const kb = (statSync(join(OUT_DIR, item.out)).size / 1024).toFixed(0);
    return `${item.out}(${kb}KB)`;
  }).join(", ");
  console.log(`[build:cli] Built ${ENTRIES.length} bundles in ${Date.now() - t0}ms -> dist-cli/: ${summary}`);
}

main().catch((err) => {
  console.error("[build:cli] FAILED:", err);
  process.exit(1);
});

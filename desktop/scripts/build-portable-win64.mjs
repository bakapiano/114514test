#!/usr/bin/env node
/**
 * Build a 100% self-contained portable Windows x64 package (.zip) for
 * maimai B50 Video Studio Desktop.
 *
 * Output:
 *   desktop/dist-portable/maimai-b50-video-studio/
 *   desktop/dist-portable/maimai-b50-video-studio-win64-portable.zip
 *
 * Zero Node, zero FFmpeg, zero Git, zero repo files, and zero GitHub login
 * required on the target Windows 10/11 machine!
 */

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = resolve(__dirname, "..");
const REPO_ROOT = resolve(DESKTOP_DIR, "..");

const DIST_BASE = join(DESKTOP_DIR, "dist-portable");
const PORTABLE_NAME = "maimai-b50-video-studio";
const STAGE_DIR = join(DIST_BASE, PORTABLE_NAME);
const ZIP_PATH = join(DIST_BASE, `${PORTABLE_NAME}-win64-portable.zip`);
const SFX_EXE_PATH = join(DIST_BASE, `${PORTABLE_NAME}-win64-standalone.exe`);

const RESOURCES_RUNTIME = join(STAGE_DIR, "resources", "runtime");
const RESOURCES_APP = join(STAGE_DIR, "resources", "app");
const RESOURCES_BIN = join(RESOURCES_APP, "bin");

const args = new Set(process.argv.slice(2));
const skipTauriBuild = args.has("--skip-tauri-build");
const skipSfx = args.has("--skip-sfx");
const sfxOnly = args.has("--sfx-only");

function log(msg) {
  console.log(`[PortableBuild] ${msg}`);
}

function formatMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function resolveWindowsBinary(cmdName) {
  const res = spawnSync("where.exe", [cmdName], { encoding: "utf8", windowsHide: true });
  if (res.status !== 0 || !res.stdout) {
    throw new Error(`Could not locate "${cmdName}" via where.exe`);
  }
  const candidates = res.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    const real = realpathSync(candidate);
    const st = statSync(real);
    if (st.isFile() && st.size > 0) {
      return real;
    }
  }
  throw new Error(`Resolved candidates for "${cmdName}" were empty/0-byte: ${candidates.join(", ")}`);
}

function resolveFfmpegBinary() {
  // 1. Explicit env override
  if (process.env.B50_FFMPEG_PATH && existsSync(process.env.B50_FFMPEG_PATH)) {
    return { path: realpathSync(process.env.B50_FFMPEG_PATH), source: "env:B50_FFMPEG_PATH" };
  }
  // 2. Ultra-slim statically-linked FFmpeg build (preferred for small portable/standalone size!)
  const slimCandidate = join(DESKTOP_DIR, ".cache", "ffmpeg-slim-win64.exe");
  if (existsSync(slimCandidate) && statSync(slimCandidate).size > 1_000_000) {
    return { path: realpathSync(slimCandidate), source: "desktop/.cache/ffmpeg-slim-win64.exe" };
  }
  // 3. System FFmpeg fallback
  return { path: resolveWindowsBinary("ffmpeg"), source: "system-PATH" };
}

function dirSizeBytes(dir) {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) total += dirSizeBytes(full);
    else total += statSync(full).size;
  }
  return total;
}

function findMakeNsis() {
  const localAppData = process.env.LOCALAPPDATA || "";
  const candidates = [];

  if (localAppData) {
    const tauriDir = join(localAppData, "tauri");
    if (existsSync(tauriDir)) {
      for (const entry of readdirSync(tauriDir, { withFileTypes: true })) {
        if (entry.isDirectory() && /^NSIS/i.test(entry.name)) {
          candidates.push(join(tauriDir, entry.name, "makensis.exe"));
        }
      }
    }
  }
  candidates.push("C:\\Program Files (x86)\\NSIS\\makensis.exe", "C:\\Program Files\\NSIS\\makensis.exe");

  for (const c of candidates) {
    if (existsSync(c)) return c;
  }

  const res = spawnSync("where.exe", ["makensis"], { encoding: "utf8", windowsHide: true });
  if (res.status === 0 && res.stdout) {
    const first = res.stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (first && existsSync(first)) return first;
  }
  return null;
}

function computeStageBuildId() {
  const hash = createHash("sha256");
  const keyFiles = [
    join(STAGE_DIR, "maimai-b50-video-studio.exe"),
    join(RESOURCES_RUNTIME, "node.exe"),
    join(RESOURCES_RUNTIME, "ffmpeg.exe"),
    join(RESOURCES_APP, "server.mjs"),
    join(RESOURCES_BIN, "render-clip-cli.cjs"),
    join(RESOURCES_BIN, "render-intro-cli.cjs"),
    join(RESOURCES_BIN, "merge.cjs"),
    join(RESOURCES_APP, "editor", "dist", "index.html"),
  ];
  for (const f of keyFiles) {
    if (existsSync(f)) {
      hash.update(f.slice(STAGE_DIR.length));
      hash.update(readFileSync(f));
    }
  }
  return `v1.0.0-${hash.digest("hex").slice(0, 10)}`;
}

function buildStandaloneSfxExe() {
  const makensis = findMakeNsis();
  if (!makensis) {
    throw new Error("makensis.exe not found (expected under %LOCALAPPDATA%\\tauri\\NSIS* or PATH)");
  }
  const nsiScript = join(__dirname, "standalone-sfx.nsi");
  const iconPath = join(DESKTOP_DIR, "src-tauri", "icons", "icon.ico");
  const buildId = computeStageBuildId();
  rmSync(SFX_EXE_PATH, { force: true });

  log(`Compiling single-file cached .exe via NSIS (LZMA solid, BUILD_ID=${buildId}): ${SFX_EXE_PATH} ...`);
  log(`  makensis: ${makensis}`);
  const sfxStart = Date.now();
  execFileSync(
    makensis,
    [
      "/INPUTCHARSET",
      "UTF8",
      "/V2",
      `/DBUILD_ID=${buildId}`,
      `/DSTAGE_DIR=${STAGE_DIR}`,
      `/DICON_PATH=${iconPath}`,
      `/DOUT_EXE=${SFX_EXE_PATH}`,
      nsiScript,
    ],
    { stdio: "inherit", windowsHide: true },
  );
  if (!existsSync(SFX_EXE_PATH)) {
    throw new Error(`NSIS finished without producing ${SFX_EXE_PATH}`);
  }
  const sfxBytes = statSync(SFX_EXE_PATH).size;
  log(`Single-file .exe built in ${((Date.now() - sfxStart) / 1000).toFixed(1)}s (${formatMiB(sfxBytes)}, ${sfxBytes} bytes, BUILD_ID=${buildId})`);
  return { sfxBytes, buildId };
}

async function main() {
  if (process.platform !== "win32") {
    throw new Error("build-portable-win64.mjs must be run on Windows x64.");
  }

  const t0 = Date.now();

  if (sfxOnly) {
    if (!existsSync(join(STAGE_DIR, "maimai-b50-video-studio.exe"))) {
      throw new Error(`Staged portable directory not found at ${STAGE_DIR}. Run without --sfx-only first.`);
    }
    buildStandaloneSfxExe();
    return;
  }

  // 1. Dynamically load esbuild from desktop/node_modules
  let esbuild;
  try {
    esbuild = await import("esbuild");
  } catch (err) {
    throw new Error(`esbuild not installed in desktop/. Run "npm install" in desktop/ first. (${err.message})`);
  }

  // 2. Ensure Tauri release .exe is freshly built (includes latest lib.rs + editor/dist)
  const tauriExePath = join(DESKTOP_DIR, "src-tauri", "target", "release", "maimai-b50-video-studio.exe");
  if (!skipTauriBuild || !existsSync(tauriExePath)) {
    log("Building Tauri v2 release executable (--no-bundle)...");
    const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
    const buildRes = spawnSync(npmCmd, ["run", "tauri:build", "--", "--no-bundle"], {
      cwd: DESKTOP_DIR,
      stdio: "inherit",
      shell: true,
    });
    if (buildRes.status !== 0) {
      throw new Error(`tauri:build failed with exit code ${buildRes.status}`);
    }
  } else {
    log(`Reusing existing Tauri .exe (--skip-tauri-build): ${tauriExePath}`);
  }
  if (!existsSync(tauriExePath)) {
    throw new Error(`Expected Tauri binary not found at ${tauriExePath}`);
  }

  // 3. Ensure editor/dist exists
  const editorDistSrc = join(REPO_ROOT, "editor", "dist");
  if (!existsSync(join(editorDistSrc, "index.html"))) {
    throw new Error(`editor/dist/index.html missing at ${editorDistSrc}. Build editor with VITE_BASE=/ first.`);
  }

  // 4. Clean staging directory
  log(`Preparing clean staging directory: ${STAGE_DIR}`);
  rmSync(STAGE_DIR, { recursive: true, force: true });
  rmSync(ZIP_PATH, { force: true });
  mkdirSync(RESOURCES_RUNTIME, { recursive: true });
  mkdirSync(RESOURCES_BIN, { recursive: true });

  // 5. Copy Tauri .exe
  const destExe = join(STAGE_DIR, "maimai-b50-video-studio.exe");
  cpSync(tauriExePath, destExe);
  log(`Copied Tauri .exe (${formatMiB(statSync(destExe).size)})`);

  // 6. Copy self-contained Node 22 runtime + FFmpeg runtime (+ any sibling DLLs)
  const realNodeExe = realpathSync(process.execPath);
  const destNodeExe = join(RESOURCES_RUNTIME, "node.exe");
  cpSync(realNodeExe, destNodeExe);
  log(`Copied node.exe from ${realNodeExe} (${formatMiB(statSync(destNodeExe).size)})`);

  const resolvedFfmpeg = resolveFfmpegBinary();
  const realFfmpegExe = resolvedFfmpeg.path;
  const destFfmpegExe = join(RESOURCES_RUNTIME, "ffmpeg.exe");
  cpSync(realFfmpegExe, destFfmpegExe);
  log(`Copied ffmpeg.exe (${resolvedFfmpeg.source}) from ${realFfmpegExe} (${formatMiB(statSync(destFfmpegExe).size)})`);

  const ffmpegBinDir = dirname(realFfmpegExe);
  let dllCount = 0;
  for (const entry of readdirSync(ffmpegBinDir, { withFileTypes: true })) {
    if (entry.isFile() && extname(entry.name).toLowerCase() === ".dll") {
      cpSync(join(ffmpegBinDir, entry.name), join(RESOURCES_RUNTIME, entry.name));
      dllCount++;
    }
  }
  if (dllCount > 0) {
    log(`Copied ${dllCount} sibling DLL(s) from ${ffmpegBinDir}`);
  } else {
    log("FFmpeg is statically linked (0 sibling DLLs needed).");
  }

  // 7. Bundle CLI scripts via esbuild (keeping @napi-rs/canvas external)
  const cliEntries = [
    { src: join(REPO_ROOT, "src", "render-clip-cli.ts"), out: join(RESOURCES_BIN, "render-clip-cli.cjs") },
    { src: join(REPO_ROOT, "src", "render-intro-cli.ts"), out: join(RESOURCES_BIN, "render-intro-cli.cjs") },
    { src: join(REPO_ROOT, "src", "merge.ts"), out: join(RESOURCES_BIN, "merge.cjs") },
  ];

  for (const item of cliEntries) {
    log(`Bundling ${item.src} -> ${item.out}`);
    await esbuild.build({
      entryPoints: [item.src],
      outfile: item.out,
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node22",
      external: ["@napi-rs/canvas"],
      minify: false,
      sourcemap: false,
      logLevel: "warning",
    });
    log(`  Built ${item.out} (${formatMiB(statSync(item.out).size)})`);
  }

  // 8. Copy server.mjs
  cpSync(join(DESKTOP_DIR, "server.mjs"), join(RESOURCES_APP, "server.mjs"));

  // 9. Copy @napi-rs/canvas + @napi-rs/canvas-win32-x64-msvc native binding
  const rootNodeModules = join(REPO_ROOT, "node_modules");
  const canvasPkgSrc = join(rootNodeModules, "@napi-rs", "canvas");
  const canvasWinSrc = join(rootNodeModules, "@napi-rs", "canvas-win32-x64-msvc");
  if (!existsSync(canvasPkgSrc) || !existsSync(canvasWinSrc)) {
    throw new Error(`@napi-rs/canvas win32-x64-msvc packages not found under ${rootNodeModules}`);
  }
  const destCanvasRoot = join(RESOURCES_APP, "node_modules", "@napi-rs");
  mkdirSync(destCanvasRoot, { recursive: true });
  cpSync(canvasPkgSrc, join(destCanvasRoot, "canvas"), { recursive: true });
  cpSync(canvasWinSrc, join(destCanvasRoot, "canvas-win32-x64-msvc"), { recursive: true });
  log(
    `Copied @napi-rs/canvas + win32-x64-msvc (${formatMiB(dirSizeBytes(destCanvasRoot))})`,
  );

  // 10. Copy chart assets, built-in skins, and editor/dist
  cpSync(join(REPO_ROOT, "assets", "chart"), join(RESOURCES_APP, "assets", "chart"), { recursive: true });
  cpSync(join(REPO_ROOT, "skins"), join(RESOURCES_APP, "skins"), { recursive: true });
  cpSync(editorDistSrc, join(RESOURCES_APP, "editor", "dist"), { recursive: true });
  log("Copied assets/chart, skins/, and editor/dist.");

  // 11. Write Chinese quickstart README
  const readmeContent = [
    "maimai B50 Video Studio — Windows x64 独立便携版（免安装 / 免 GitHub）",
    "==================================================================",
    "",
    "1. 解压整个文件夹到任意路径后，直接双击 `maimai-b50-video-studio.exe` 即可启动。",
    "2. 已内置 Node.js 22、FFmpeg（支持 NVIDIA NVENC / Intel QSV / AMD AMF / CPU 软编）、",
    "   谱面引擎与全部默认皮肤，无需安装任何运行库，也无需登录 GitHub。",
    "3. 请勿单独移动 `maimai-b50-video-studio.exe`（需保持同目录下 `resources/` 文件夹完整）。",
    "4. 导出的 B50 视频默认保存在同目录 `output/` 文件夹内。",
    "",
  ].join("\r\n");
  writeFileSync(join(STAGE_DIR, "README-使用说明.txt"), `\uFEFF${readmeContent}`, "utf8");

  const unpackedBytes = dirSizeBytes(STAGE_DIR);
  log(`Staged portable directory size: ${formatMiB(unpackedBytes)}`);

  // 12. Pack into .zip using Windows built-in bsdtar (fast, handles large binaries reliably)
  log(`Packing ZIP archive: ${ZIP_PATH} ...`);
  execFileSync("tar.exe", ["-a", "-c", "-f", ZIP_PATH, "-C", DIST_BASE, PORTABLE_NAME], {
    stdio: "inherit",
    windowsHide: true,
  });

  const zipBytes = statSync(ZIP_PATH).size;
  let sfxResult = null;
  if (!skipSfx) {
    sfxResult = buildStandaloneSfxExe();
  }

  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
  log(`DONE in ${elapsedSec}s!`);
  log(`  Portable folder : ${STAGE_DIR} (${formatMiB(unpackedBytes)})`);
  log(`  Portable ZIP    : ${ZIP_PATH} (${formatMiB(zipBytes)}, ${zipBytes} bytes)`);
  if (sfxResult !== null) {
    log(`  Single-File EXE : ${SFX_EXE_PATH} (${formatMiB(sfxResult.sfxBytes)}, ${sfxResult.sfxBytes} bytes, BUILD_ID=${sfxResult.buildId})`);
  }
}

main().catch((err) => {
  console.error("[PortableBuild] FAILED:", err);
  process.exit(1);
});

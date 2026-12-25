#!/usr/bin/env node
/**
 * maimai B50 Video Studio — Production Local Mode (`npm run local`)
 *
 * Serves the built editor UI + local hardware-accelerated FFmpeg renderer
 * on http://127.0.0.1:9075 (zero GitHub dependency, auto-builds editor/dist if missing).
 *
 * Usage:
 *   npm run local
 *   npm run local -- --open
 *   npm run local -- --port 9080 --open
 *   npm run local -- --rebuild
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");
const EDITOR_DIR = join(REPO_ROOT, "editor");
const EDITOR_DIST_INDEX = join(EDITOR_DIR, "dist", "index.html");
const SERVER_SCRIPT = join(REPO_ROOT, "desktop", "server.mjs");

const rawArgs = process.argv.slice(2);
const rebuild = rawArgs.includes("--rebuild");
const forwardedArgs = rawArgs.filter((a) => a !== "--rebuild");

// Ensure default port 9075 if caller did not specify --port
const hasPortArg = forwardedArgs.some((a) => a === "--port" || a.startsWith("--port="));
if (!hasPortArg) {
  forwardedArgs.unshift("--port", process.env.PORT || "9075");
}

function runNpm(cwd, args, extraEnv = {}) {
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  const res = spawnSync(npmCmd, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, ...extraEnv },
  });
  if (res.status !== 0) {
    throw new Error(`Command "npm ${args.join(" ")}" failed with exit code ${res.status}`);
  }
}

if (rebuild || !existsSync(EDITOR_DIST_INDEX)) {
  console.log("[LocalStudio] Building editor/dist (VITE_BASE=/)...");
  if (!existsSync(join(EDITOR_DIR, "node_modules"))) {
    runNpm(EDITOR_DIR, ["install"]);
  }
  runNpm(EDITOR_DIR, ["run", "build"], { VITE_BASE: "/" });
}

const serverProc = spawn(process.execPath, [SERVER_SCRIPT, ...forwardedArgs], {
  cwd: REPO_ROOT,
  stdio: "inherit",
});

function forwardShutdown(signal) {
  if (serverProc.exitCode === null) {
    try {
      serverProc.kill(signal);
    } catch {
      // ignore
    }
  }
}

process.on("SIGINT", () => forwardShutdown("SIGINT"));
process.on("SIGTERM", () => forwardShutdown("SIGTERM"));

serverProc.on("error", (err) => {
  console.error("[LocalStudio] Failed to launch local server:", err);
  process.exit(1);
});

serverProc.on("close", (code, signal) => {
  if (signal) process.exit(0);
  process.exit(code ?? 0);
});

#!/usr/bin/env node
/**
 * maimai B50 Video Studio — Local Dev Mode with Vite HMR (`npm run dev:local`)
 *
 * Launches:
 *   1. Local hardware-accelerated bridge server (`desktop/server.mjs` on 127.0.0.1:9075)
 *   2. Vite HMR dev server (`editor/` on 127.0.0.1:5173) proxying `/local-api` -> bridge
 *      and injecting `window.__B50_DESKTOP_API__` on frame 0.
 *
 * Usage:
 *   npm run dev:local
 *   npm run dev:local -- --open
 *   npm run dev:local -- --port 5174 --api-port 9076
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");
const EDITOR_DIR = join(REPO_ROOT, "editor");
const SERVER_SCRIPT = join(REPO_ROOT, "desktop", "server.mjs");
const VITE_BIN = join(EDITOR_DIR, "node_modules", "vite", "bin", "vite.js");

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const eq = arg.indexOf("=");
    if (eq !== -1) {
      out[arg.slice(2, eq)] = arg.slice(eq + 1);
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
      out[arg.slice(2)] = argv[++i];
    } else {
      out[arg.slice(2)] = "true";
    }
  }
  return out;
}

function openBrowser(url) {
  try {
    let child;
    if (process.platform === "win32") {
      child = spawn("cmd.exe", ["/c", "start", "", url], { detached: true, stdio: "ignore", windowsHide: true });
    } else if (process.platform === "darwin") {
      child = spawn("open", [url], { detached: true, stdio: "ignore" });
    } else {
      child = spawn("xdg-open", [url], { detached: true, stdio: "ignore" });
    }
    child.unref();
  } catch {
    // non-fatal
  }
}

function killTree(proc) {
  if (!proc || proc.exitCode !== null) return;
  try {
    if (process.platform === "win32" && proc.pid) {
      spawnSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
    } else {
      proc.kill("SIGTERM");
    }
  } catch {
    // ignore
  }
}

async function waitForReadyFile(readyFile, proc, timeoutMs = 25_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`desktop/server.mjs exited early with code ${proc.exitCode}`);
    }
    if (existsSync(readyFile)) {
      try {
        const raw = readFileSync(readyFile, "utf8").trim();
        if (raw) return JSON.parse(raw);
      } catch {
        // file still being written
      }
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error("Timed out waiting for desktop/server.mjs to become ready.");
}

async function waitForHttp(url, proc, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`Vite dev server exited early with code ${proc.exitCode}`);
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (res.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for Vite dev server at ${url}`);
}

const args = parseArgs(process.argv.slice(2));
const host = args.host || "127.0.0.1";
const apiPort = Number(args["api-port"] || process.env.B50_DESKTOP_PORT || 9075);
const vitePort = Number(args.port || 5173);
const shouldOpen = args.open === "true";

if (!existsSync(VITE_BIN)) {
  console.log("[LocalDev] Installing editor dependencies...");
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  const res = spawnSync(npmCmd, ["install"], {
    cwd: EDITOR_DIR,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

const readyFile = join(tmpdir(), `b50-local-dev-ready-${process.pid}-${Date.now()}.json`);
let apiProc = null;
let viteProc = null;
let shuttingDown = false;

function cleanup(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  killTree(viteProc);
  killTree(apiProc);
  try {
    rmSync(readyFile, { force: true });
  } catch {
    // ignore
  }
  process.exit(exitCode);
}

process.on("SIGINT", () => cleanup(0));
process.on("SIGTERM", () => cleanup(0));

async function main() {
  // 1. Start local desktop bridge API server
  apiProc = spawn(
    process.execPath,
    [SERVER_SCRIPT, "--host", host, "--port", String(apiPort), "--ready-file", readyFile],
    {
      cwd: REPO_ROOT,
      stdio: "inherit",
    },
  );
  apiProc.on("close", (code) => {
    if (!shuttingDown) {
      console.error(`[LocalDev] Local bridge server exited (code ${code ?? 0}), stopping dev session.`);
      cleanup(code ?? 1);
    }
  });

  const ready = await waitForReadyFile(readyFile, apiProc);
  const apiBaseUrl = ready.url;

  // 2. Start Vite HMR server with /local-api proxy + window.__B50_DESKTOP_API__ injection
  viteProc = spawn(
    process.execPath,
    [VITE_BIN, "--host", host, "--port", String(vitePort), "--strictPort"],
    {
      cwd: EDITOR_DIR,
      stdio: "inherit",
      env: {
        ...process.env,
        B50_LOCAL_API_TARGET: apiBaseUrl,
      },
    },
  );
  viteProc.on("close", (code) => {
    if (!shuttingDown) {
      console.error(`[LocalDev] Vite dev server exited (code ${code ?? 0}), stopping local bridge.`);
      cleanup(code ?? 1);
    }
  });

  const viteUrl = `http://${host}:${vitePort}/`;
  await waitForHttp(viteUrl, viteProc);

  const encList = Array.isArray(ready.encoders) ? ready.encoders.join(", ") : "unknown";
  console.log("");
  console.log("================================================================");
  console.log("  maimai B50 Video Studio — Local Dev Mode (HMR + Local Render)");
  console.log("================================================================");
  console.log(`  Studio UI (HMR) : ${viteUrl}`);
  console.log(`  Local API Proxy : ${viteUrl}local-api  ->  ${apiBaseUrl}/local-api`);
  console.log(`  Encoder         : ${ready.recommendedEncoder || "auto"} (available: ${encList})`);
  if (ready.defaultOutputDir) {
    console.log(`  Output Dir      : ${ready.defaultOutputDir}`);
  }
  console.log("  Press Ctrl+C to stop both servers.");
  console.log("================================================================");
  console.log("");

  if (shouldOpen) {
    openBrowser(viteUrl);
  }
}

main().catch((err) => {
  console.error("[LocalDev] Fatal error:", err);
  cleanup(1);
});

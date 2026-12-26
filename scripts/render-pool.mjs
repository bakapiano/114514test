/**
 * Zero-dependency pure-ESM persistent render worker pool orchestrator.
 *
 * Used by `scripts/cloud-worker.mjs` (Mac mini M4) and `desktop/server.mjs` (Desktop / Portable / Local).
 * Automatically prefers pre-compiled CJS bundles (`bin/` -> `dist-cli/`) and falls back to `tsx` in dev.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

export function resolveCliBinary(projectRoot, cliName) {
  const root = resolve(projectRoot);
  for (const rel of [`bin/${cliName}.cjs`, `bin/${cliName}.mjs`, `dist-cli/${cliName}.cjs`]) {
    const candidate = join(root, rel);
    if (existsSync(candidate)) {
      return { execPath: process.execPath, baseArgs: [candidate], compiled: true };
    }
  }
  const tsxCli = join(root, "node_modules", "tsx", "dist", "cli.mjs");
  const srcName = cliName === "render-worker" ? "render-clip-worker" : cliName;
  const srcPath = join(root, "src", `${srcName}.ts`);
  if (!existsSync(tsxCli)) {
    throw new Error(
      `Local renderer CLI not found (checked bin/${cliName}.cjs, dist-cli/${cliName}.cjs, and ${tsxCli}).`,
    );
  }
  return { execPath: process.execPath, baseArgs: [tsxCli, srcPath], compiled: false };
}

function killWorkerTree(proc) {
  if (!proc || proc.killed || proc.exitCode !== null) return;
  try {
    if (process.platform === "win32" && proc.pid) {
      spawn("taskkill", ["/PID", String(proc.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
    } else {
      proc.kill("SIGTERM");
      setTimeout(() => {
        if (proc.exitCode === null) {
          try {
            proc.kill("SIGKILL");
          } catch {
            // ignore
          }
        }
      }, 3000).unref();
    }
  } catch {
    // ignore
  }
}

export async function runClipWorkerPool(opts) {
  const projectRoot = resolve(opts.projectRoot);
  const queue = [...opts.orderIndices];
  if (queue.length === 0) return [];

  const workerCount = Math.max(1, Math.min(opts.concurrency, queue.length));
  const invocation = resolveCliBinary(projectRoot, "render-worker");
  const results = [];
  const activeProcs = new Set();
  let aborted = Boolean(opts.signal?.aborted);
  let fatalError = null;

  const abortAll = (err) => {
    aborted = true;
    if (err && !fatalError) fatalError = err;
    for (const p of activeProcs) {
      killWorkerTree(p);
    }
  };

  const onSignalAbort = () => abortAll(new Error("Render job cancelled"));
  opts.signal?.addEventListener("abort", onSignalAbort, { once: true });

  const spawnWorkerLoop = (workerIdx) =>
    new Promise((resolveWorker, rejectWorker) => {
      if (aborted) {
        resolveWorker();
        return;
      }

      const proc = spawn(invocation.execPath, invocation.baseArgs, {
        cwd: projectRoot,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
        env: {
          ...process.env,
          ...(opts.env || {}),
        },
      });
      activeProcs.add(proc);

      let stderrTail = "";
      const errRl = createInterface({ input: proc.stderr, crlfDelay: Infinity });
      errRl.on("line", (line) => {
        if (!line.trim()) return;
        stderrTail = `${stderrTail}\n${line}`.slice(-1200);
        if (opts.onLog) opts.onLog(workerIdx, line);
      });

      const outRl = createInterface({ input: proc.stdout, crlfDelay: Infinity });
      let currentOrder = null;
      let clipStartMs = 0;
      let settled = false;

      const finish = (err) => {
        if (settled) return;
        settled = true;
        activeProcs.delete(proc);
        outRl.close();
        errRl.close();
        if (err) rejectWorker(err);
        else resolveWorker();
      };

      const dispatchNext = () => {
        if (aborted || fatalError) {
          try {
            proc.stdin?.write(`${JSON.stringify({ type: "shutdown" })}\n`);
            proc.stdin?.end();
          } catch {
            // ignore
          }
          return;
        }
        const nextOrder = queue.shift();
        if (nextOrder === undefined) {
          try {
            proc.stdin?.write(`${JSON.stringify({ type: "shutdown" })}\n`);
            proc.stdin?.end();
          } catch {
            // ignore
          }
          return;
        }
        currentOrder = nextOrder;
        clipStartMs = Date.now();
        opts.onClipStart?.(nextOrder, workerIdx);
        proc.stdin?.write(`${JSON.stringify({ type: "render", orderIndex: nextOrder })}\n`);
      };

      outRl.on("line", (rawLine) => {
        const line = rawLine.trim();
        if (!line) return;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          return;
        }

        if (msg.type === "ready") {
          opts.onWorkerReady?.(workerIdx, msg);
          dispatchNext();
        } else if (msg.type === "done") {
          const orderIndex = Number(msg.orderIndex);
          const elapsedSec = Number(((Date.now() - clipStartMs) / 1000).toFixed(2));
          currentOrder = null;
          results.push({ orderIndex, result: msg.result, elapsedSec });
          opts.onClipDone?.(orderIndex, msg.result, elapsedSec);
          dispatchNext();
        } else if (msg.type === "error" || msg.type === "fatal") {
          const err = new Error(String(msg.error || `Worker failed on clip #${currentOrder ?? "?"}`));
          abortAll(err);
          finish(err);
        }
      });

      proc.on("error", (err) => {
        abortAll(err);
        finish(err);
      });

      proc.on("close", (code) => {
        if (settled) return;
        if (aborted) {
          finish(fatalError ?? new Error("Render job cancelled"));
        } else if (code === 0 && currentOrder === null) {
          finish();
        } else {
          const err = new Error(
            `Render worker #${workerIdx + 1} exited unexpectedly (code ${code})${stderrTail ? `: ${stderrTail.trim()}` : ""}`,
          );
          abortAll(err);
          finish(err);
        }
      });

      proc.stdin?.write(
        `${JSON.stringify({
          type: "init",
          assetRoot: projectRoot,
          b50Args: opts.b50Args,
          outDir: opts.outDir,
          preset: opts.preset,
          encoder: opts.encoder,
          hwaccel: opts.hwaccel,
          ffmpegThreads: opts.ffmpegThreads,
        })}\n`,
      );
    });

  try {
    await Promise.all(Array.from({ length: workerCount }, (_, idx) => spawnWorkerLoop(idx)));
  } finally {
    opts.signal?.removeEventListener("abort", onSignalAbort);
    for (const p of activeProcs) {
      killWorkerTree(p);
    }
  }

  if (fatalError) throw fatalError;
  if (aborted) throw new Error("Render job cancelled");
  return results.sort((a, b) => a.orderIndex - b.orderIndex);
}

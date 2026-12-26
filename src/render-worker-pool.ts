import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import type { RenderClipResult } from "./render-clip";

export interface ClipWorkerPoolOptions {
  projectRoot: string;
  b50Args: Record<string, string>;
  outDir: string;
  orderIndices: number[];
  concurrency: number;
  preset?: string;
  encoder?: string;
  hwaccel?: string;
  ffmpegThreads?: number;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  onLog?: (workerIndex: number, line: string) => void;
  onClipStart?: (orderIndex: number, workerIndex: number) => void;
  onClipDone?: (orderIndex: number, result: RenderClipResult, elapsedSec: number) => void;
}

export interface ClipWorkerPoolItemResult {
  orderIndex: number;
  result: RenderClipResult;
  elapsedSec: number;
}

function resolveWorkerInvocation(projectRoot: string): { execPath: string; args: string[] } {
  for (const rel of ["bin/render-worker.cjs", "dist-cli/render-worker.cjs"]) {
    const candidate = join(projectRoot, rel);
    if (existsSync(candidate)) {
      return { execPath: process.execPath, args: [candidate] };
    }
  }
  const tsxCli = join(projectRoot, "node_modules", "tsx", "dist", "cli.mjs");
  if (!existsSync(tsxCli)) {
    throw new Error(`Neither dist-cli/render-worker.cjs nor tsx found under ${projectRoot}`);
  }
  return {
    execPath: process.execPath,
    args: [tsxCli, join(projectRoot, "src", "render-clip-worker.ts")],
  };
}

function killWorkerTree(proc: ChildProcess): void {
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

export async function runClipWorkerPool(opts: ClipWorkerPoolOptions): Promise<ClipWorkerPoolItemResult[]> {
  const projectRoot = resolve(opts.projectRoot);
  const queue = [...opts.orderIndices];
  if (queue.length === 0) return [];

  const workerCount = Math.max(1, Math.min(opts.concurrency, queue.length));
  const invocation = resolveWorkerInvocation(projectRoot);
  const results: ClipWorkerPoolItemResult[] = [];
  const activeProcs = new Set<ChildProcess>();
  let aborted = Boolean(opts.signal?.aborted);
  let fatalError: Error | null = null;

  const abortAll = (err?: Error) => {
    aborted = true;
    if (err && !fatalError) fatalError = err;
    for (const p of activeProcs) {
      killWorkerTree(p);
    }
  };

  const onSignalAbort = () => abortAll(new Error("Render job cancelled"));
  opts.signal?.addEventListener("abort", onSignalAbort, { once: true });

  const spawnWorkerLoop = (workerIdx: number): Promise<void> =>
    new Promise((resolveWorker, rejectWorker) => {
      if (aborted) {
        resolveWorker();
        return;
      }

      const proc = spawn(invocation.execPath, invocation.args, {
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
      const errRl = createInterface({ input: proc.stderr!, crlfDelay: Infinity });
      errRl.on("line", (line) => {
        if (!line.trim()) return;
        stderrTail = `${stderrTail}\n${line}`.slice(-1200);
        if (opts.onLog) opts.onLog(workerIdx, line);
        else console.log(line);
      });

      const outRl = createInterface({ input: proc.stdout!, crlfDelay: Infinity });
      let currentOrder: number | null = null;
      let clipStartMs = 0;
      let settled = false;

      const finish = (err?: Error) => {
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
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(line) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.type === "ready") {
          dispatchNext();
        } else if (msg.type === "done") {
          const orderIndex = Number(msg.orderIndex);
          const result = msg.result as RenderClipResult;
          const elapsedSec = Number(((Date.now() - clipStartMs) / 1000).toFixed(2));
          currentOrder = null;
          results.push({ orderIndex, result, elapsedSec });
          opts.onClipDone?.(orderIndex, result, elapsedSec);
          dispatchNext();
        } else if (msg.type === "error" || msg.type === "fatal") {
          const errMsg = String(msg.error || `Worker failed on clip #${currentOrder ?? "?"}`);
          const err = new Error(errMsg);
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

      // Kick off one-time worker initialization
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

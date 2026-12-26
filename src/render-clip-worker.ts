/**
 * Persistent NDJSON Render Clip Worker Process (`src/render-clip-worker.ts`).
 *
 * Amortizes one-time initialization across all clips handled by this worker:
 *   - `ensureFontsLoaded()` (system font scan)
 *   - `loadSkinPack()` (60–88 skin PNG/JPGs + skin fonts)
 *   - `warmSoundBank()` (11 hit-sound WAV FFmpeg decodes)
 *   - `supportsFfmpegRoiOverlay()` (FFmpeg filter probe)
 *
 * Protocol: line-delimited JSON on stdin/stdout; all human logs redirected to stderr
 * so stdout remains strictly clean NDJSON frames.
 */

import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { warmSoundBank } from "./audio";
import { resolveVideoEncoder, supportsFfmpegRoiOverlay } from "./ffmpeg-encoder";
import { ensureFontsLoaded } from "./fonts";
import { loadB50Data } from "./load-b50";
import { renderSingleClip, type RenderClipResult } from "./render-clip";
import { installCanvasShims } from "./shim";
import { loadSkinPack } from "./skin-loader";
import type { LoadedSkin } from "./skin-types";
import { buildPlaybackOrder, type B50Data, type PlaybackOrderItem } from "./types";

// Redirect all module console.log calls to stderr so stdout carries pure NDJSON frames.
const rawStdoutWrite = process.stdout.write.bind(process.stdout);
console.log = (...args: unknown[]) => {
  console.error(...args);
};

function emitMessage(payload: Record<string, unknown>): void {
  rawStdoutWrite(`${JSON.stringify(payload)}\n`);
}

interface WorkerInitMessage {
  type: "init";
  assetRoot?: string;
  b50Args: Record<string, string>;
  outDir: string;
  preset?: string;
  encoder?: string;
  hwaccel?: string;
  ffmpegThreads?: number;
}

interface WorkerRenderMessage {
  type: "render";
  orderIndex: number;
}

interface WorkerShutdownMessage {
  type: "shutdown";
}

type WorkerInMessage = WorkerInitMessage | WorkerRenderMessage | WorkerShutdownMessage;

interface WorkerState {
  assetRoot: string;
  data: B50Data;
  itemsByOrder: Map<number, PlaybackOrderItem>;
  totalCount: number;
  outDir: string;
  preset: string;
  encoder: string;
  ffmpegThreads?: number;
  loadedSkin: LoadedSkin;
}

let state: WorkerState | null = null;
let exiting = false;

async function handleInit(msg: WorkerInitMessage): Promise<void> {
  const t0 = Date.now();
  const assetRoot = resolve(process.cwd(), msg.assetRoot || process.cwd());
  const outDir = resolve(process.cwd(), msg.outDir || "out/clips");
  const preset = msg.preset || "veryfast";
  const requestedEncoder = msg.encoder || msg.hwaccel || "auto";
  const ffmpegThreads =
    typeof msg.ffmpegThreads === "number" && msg.ffmpegThreads > 0
      ? Math.floor(msg.ffmpegThreads)
      : undefined;

  installCanvasShims(assetRoot);
  ensureFontsLoaded();

  const data = await loadB50Data(msg.b50Args || {});
  const items = buildPlaybackOrder(data);
  const itemsByOrder = new Map<number, PlaybackOrderItem>();
  for (const item of items) {
    itemsByOrder.set(item.orderIndex, item);
  }

  // Warm skin pack, 11-WAV sound bank, ROI filter probe, and encoder detection ONCE
  const [loadedSkin] = await Promise.all([
    loadSkinPack({ assetRoot, skin: data.skin, theme: data.theme }),
    warmSoundBank(assetRoot),
  ]);
  supportsFfmpegRoiOverlay();
  const resolvedEncoder = resolveVideoEncoder(requestedEncoder);

  state = {
    assetRoot,
    data,
    itemsByOrder,
    totalCount: items.length,
    outDir,
    preset,
    encoder: resolvedEncoder,
    ffmpegThreads,
    loadedSkin,
  };

  emitMessage({
    type: "ready",
    totalCount: items.length,
    skinId: loadedSkin.manifest.id,
    encoder: resolvedEncoder,
    initMs: Date.now() - t0,
  });
}

async function handleRender(msg: WorkerRenderMessage): Promise<void> {
  if (!state) {
    emitMessage({
      type: "error",
      orderIndex: msg.orderIndex,
      error: "Worker received render before init",
    });
    return;
  }

  const item = state.itemsByOrder.get(msg.orderIndex);
  if (!item) {
    emitMessage({
      type: "error",
      orderIndex: msg.orderIndex,
      error: `Clip orderIndex=${msg.orderIndex} not found (total=${state.totalCount})`,
    });
    return;
  }

  const outputPath = join(state.outDir, item.clipFileName);
  try {
    console.error(
      `[RenderClip] Rendering #${item.orderIndex}/${state.totalCount}: ${item.entry.section.toUpperCase()} #${item.entry.rank} - ${item.entry.title} (${item.entry.detailLevel})`,
    );
    const result: RenderClipResult = await renderSingleClip({
      assetRoot: state.assetRoot,
      entry: item.entry,
      user: state.data.user,
      settings: state.data.settings,
      theme: state.data.theme,
      skin: state.data.skin,
      loadedSkin: state.loadedSkin,
      orderIndex: item.orderIndex,
      totalCount: state.totalCount,
      outputPath,
      preset: state.preset,
      encoder: state.encoder,
      ffmpegThreads: state.ffmpegThreads,
    });
    console.error("[RenderClip] Done:", JSON.stringify(result));
    emitMessage({
      type: "done",
      orderIndex: msg.orderIndex,
      result,
    });
  } catch (err) {
    emitMessage({
      type: "error",
      orderIndex: msg.orderIndex,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function shutdownNow(code = 0): void {
  if (exiting) return;
  exiting = true;
  process.exit(code);
}

process.on("SIGINT", () => shutdownNow(0));
process.on("SIGTERM", () => shutdownNow(0));

async function main(): Promise<void> {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const rawLine of rl) {
    const line = rawLine.trim();
    if (!line) continue;
    let msg: WorkerInMessage;
    try {
      msg = JSON.parse(line) as WorkerInMessage;
    } catch (err) {
      emitMessage({ type: "fatal", error: `Invalid NDJSON command: ${(err as Error).message}` });
      continue;
    }

    if (msg.type === "shutdown") {
      shutdownNow(0);
      return;
    }
    if (msg.type === "init") {
      try {
        await handleInit(msg);
      } catch (err) {
        emitMessage({
          type: "fatal",
          error: err instanceof Error ? err.message : String(err),
        });
        shutdownNow(1);
        return;
      }
    } else if (msg.type === "render") {
      await handleRender(msg);
    }
  }
  shutdownNow(0);
}

main().catch((err) => {
  emitMessage({ type: "fatal", error: err instanceof Error ? err.message : String(err) });
  shutdownNow(1);
});

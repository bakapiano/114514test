#!/usr/bin/env node
/**
 * Polite, resumable Top-N Preview Audio M4A Pre-Warmer for Mac mini M4.
 *
 * Reads a newline/CSV list of Lxns music IDs (default: top500-audio-ids.txt):
 *   - Phase 1: Immediately transcodes & uploads IDs already present in `.cache/music/` (0 remote fetches).
 *   - Phase 2: Strictly single-threaded (concurrency=1), enforces >= 2000ms delay between remote MP3
 *              downloads from `b50-cdn.bakapiano.com` (fallback `assets2.lxns.net`), with 30s/60s/120s
 *              exponential backoff on any 429/5xx, transcoding with Apple `aac_at -b:a 96k -movflags +faststart`
 *              and uploading to OSS `preview-audio/<id>.m4a` (`Content-Type: audio/mp4`, 1-year immutable cache).
 *
 * Resumable: checks OSS `HEAD preview-audio/<id>.m4a` before every song and skips already-uploaded items.
 *
 * Usage:
 *   node scripts/prewarm-top-preview-audio.mjs --ids top500-audio-ids.txt
 *   node scripts/prewarm-top-preview-audio.mjs --ids top500-audio-ids.txt --delay-ms 2000
 *   node scripts/prewarm-top-preview-audio.mjs --ids top500-audio-ids.txt --only-cached
 */

import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { createReadStream, existsSync, readFileSync } from "node:fs";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import https from "node:https";
import { platform } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const WORKER_ROOT = resolve(__dirname, "..");

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const eq = a.indexOf("=");
    if (eq !== -1) out[a.slice(2, eq)] = a.slice(eq + 1);
    else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) out[a.slice(2)] = argv[++i];
    else out[a.slice(2)] = "true";
  }
  return out;
}

function loadDotEnvIfNeeded(filePath) {
  if (!existsSync(filePath)) return;
  const raw = readFileSync(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadDotEnvIfNeeded(join(WORKER_ROOT, ".env"));

function requiredEnv(name) {
  const val = process.env[name]?.trim();
  if (!val) throw new Error(`Missing required environment variable: ${name}`);
  return val;
}

const args = parseArgs(process.argv.slice(2));
const IDS_FILE = resolve(WORKER_ROOT, args.ids || "top500-audio-ids.txt");
const DELAY_MS = Math.max(2000, Number(args["delay-ms"] || 2000));
const LIMIT = args.limit ? Math.max(1, Number(args.limit)) : Infinity;
const ONLY_CACHED = args["only-cached"] === "true";
const DRY_RUN = args["dry-run"] === "true";
const TMP_DIR = process.env.CLOUD_WORKER_TMP_DIR?.trim() || "/tmp/b50-preview-prewarm";
const MUSIC_CACHE_DIR = join(WORKER_ROOT, ".cache", "music");
const FFMPEG_BIN =
  platform() === "darwin" && existsSync("/opt/homebrew/bin/ffmpeg")
    ? "/opt/homebrew/bin/ffmpeg"
    : "ffmpeg";

const B50_CDN_BASE = "https://b50-cdn.bakapiano.com/maimai";
const B50_CDN_REFERER = "https://b50.bakapiano.com/";
const B50_CDN_COOLDOWN_MS = 60_000;
const BACKOFF_MS = [30_000, 60_000, 120_000];

let b50CdnCooldownUntil = 0;
let lastRemoteFetchMs = 0;
let stopping = false;

process.on("SIGINT", () => {
  stopping = true;
  console.log("\n[Prewarm] SIGINT received — stopping cleanly after current item...");
});
process.on("SIGTERM", () => {
  stopping = true;
  console.log("\n[Prewarm] SIGTERM received — stopping cleanly after current item...");
});

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function log(msg) {
  console.log(`[Prewarm ${new Date().toISOString()}] ${msg}`);
}

function parseIdsFile(filePath) {
  if (!existsSync(filePath)) {
    throw new Error(`ID list file not found: ${filePath}`);
  }
  const raw = readFileSync(filePath, "utf8");
  const seen = new Set();
  const ids = [];
  for (const line of raw.split(/\r?\n/)) {
    const clean = line.replace(/#.*$/, "").trim();
    if (!clean) continue;
    for (const tok of clean.split(/[,\s]+/)) {
      if (!tok) continue;
      const n = Number(tok);
      if (Number.isInteger(n) && n >= 1 && n <= 99999 && !seen.has(n)) {
        seen.add(n);
        ids.push(n);
      }
    }
  }
  return ids;
}

function execCapture(cmd, cmdArgs, timeoutMs = 10_000) {
  return new Promise((resolvePromise) => {
    const proc = spawn(cmd, cmdArgs, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let stderr = "";
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        try {
          proc.kill("SIGKILL");
        } catch {
          // ignore
        }
        resolvePromise({ code: -2, stdout, stderr });
      }
    }, timeoutMs);
    proc.stdout?.on("data", (d) => (stdout += d.toString("utf8")));
    proc.stderr?.on("data", (d) => (stderr += d.toString("utf8")));
    proc.on("error", (err) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolvePromise({ code: -1, stdout, stderr: err.message });
      }
    });
    proc.on("close", (code) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolvePromise({ code: code ?? -1, stdout, stderr });
      }
    });
  });
}

async function detectAudioCodec() {
  if (platform() === "darwin") {
    const res = await execCapture(FFMPEG_BIN, ["-hide_banner", "-encoders"], 5000);
    if (res.code === 0 && /\baac_at\b/.test(res.stdout)) return "aac_at";
  }
  return "aac";
}

function createOssClient() {
  const bucket = requiredEnv("OSS_BUCKET");
  const endpointHost = requiredEnv("OSS_ENDPOINT")
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  const accessKeyId = requiredEnv("OSS_ACCESS_KEY_ID");
  const accessKeySecret = requiredEnv("OSS_ACCESS_KEY_SECRET");

  function head(objectKey) {
    return new Promise((resolvePromise, reject) => {
      const cleanKey = objectKey.replace(/^\/+/, "");
      const dateStr = new Date().toUTCString();
      const canonicalResource = `/${bucket}/${cleanKey}`;
      const stringToSign = `HEAD\n\n\n${dateStr}\n${canonicalResource}`;
      const signature = createHmac("sha1", accessKeySecret)
        .update(stringToSign, "utf8")
        .digest("base64");
      const encodedPath = `/${cleanKey.split("/").map(encodeURIComponent).join("/")}`;

      const req = https.request(
        {
          hostname: `${bucket}.${endpointHost}`,
          port: 443,
          path: encodedPath,
          method: "HEAD",
          headers: { Date: dateStr, Authorization: `OSS ${accessKeyId}:${signature}` },
          timeout: 15_000,
        },
        (res) => {
          res.resume();
          res.on("end", () => {
            if (res.statusCode === 200) {
              resolvePromise({ exists: true, sizeBytes: Number(res.headers["content-length"] || 0) });
            } else if (res.statusCode === 404) {
              resolvePromise({ exists: false, sizeBytes: 0 });
            } else {
              reject(new Error(`OSS HEAD ${cleanKey} HTTP ${res.statusCode}`));
            }
          });
        },
      );
      req.on("timeout", () => req.destroy(new Error(`OSS HEAD ${cleanKey} timed out`)));
      req.on("error", reject);
      req.end();
    });
  }

  function putAudio(localPath, objectKey) {
    return new Promise(async (resolvePromise, reject) => {
      try {
        const info = await stat(localPath);
        const cleanKey = objectKey.replace(/^\/+/, "");
        const contentType = "audio/mp4";
        const dateStr = new Date().toUTCString();
        const canonicalResource = `/${bucket}/${cleanKey}`;
        const stringToSign = `PUT\n\n${contentType}\n${dateStr}\n${canonicalResource}`;
        const signature = createHmac("sha1", accessKeySecret)
          .update(stringToSign, "utf8")
          .digest("base64");
        const encodedPath = `/${cleanKey.split("/").map(encodeURIComponent).join("/")}`;

        const req = https.request(
          {
            hostname: `${bucket}.${endpointHost}`,
            port: 443,
            path: encodedPath,
            method: "PUT",
            headers: {
              Date: dateStr,
              "Content-Type": contentType,
              "Content-Length": info.size,
              "Cache-Control": "public, max-age=31536000, immutable",
              Authorization: `OSS ${accessKeyId}:${signature}`,
            },
            timeout: 120_000,
          },
          (res) => {
            const chunks = [];
            res.on("data", (d) => chunks.push(d));
            res.on("end", () => {
              if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
                resolvePromise({ sizeBytes: info.size });
              } else {
                const body = Buffer.concat(chunks).toString("utf8").slice(0, 300);
                reject(new Error(`OSS PUT ${cleanKey} HTTP ${res.statusCode}: ${body}`));
              }
            });
          },
        );
        req.on("timeout", () => req.destroy(new Error(`OSS PUT ${cleanKey} timed out`)));
        req.on("error", reject);
        createReadStream(localPath)
          .on("error", (err) => {
            req.destroy(err);
            reject(err);
          })
          .pipe(req);
      } catch (err) {
        reject(err);
      }
    });
  }

  return { head, putAudio };
}

async function fetchMp3PoliteWithBackoff(lxnsMusicId, cachePath) {
  for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt++) {
    if (stopping) return { status: "stopped" };

    const waitMs = lastRemoteFetchMs + DELAY_MS - Date.now();
    if (waitMs > 0) await sleep(waitMs);
    if (stopping) return { status: "stopped" };
    lastRemoteFetchMs = Date.now();

    const usePrimary = Date.now() >= b50CdnCooldownUntil;
    const candidates = [
      ...(usePrimary
        ? [{ url: `${B50_CDN_BASE}/music/${lxnsMusicId}.mp3`, isPrimary: true, timeoutMs: 25_000 }]
        : []),
      { url: `https://assets2.lxns.net/maimai/music/${lxnsMusicId}.mp3`, isPrimary: false, timeoutMs: 35_000 },
    ];

    let sawRetryable = false;
    let saw404All = true;
    let lastErr = "";

    for (const c of candidates) {
      try {
        const res = await fetch(c.url, {
          headers: {
            "User-Agent": "maimai-b50-video-studio/1.0",
            ...(c.isPrimary ? { Referer: B50_CDN_REFERER } : {}),
          },
          signal: AbortSignal.timeout(c.timeoutMs),
        });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > 1000) {
            if (c.isPrimary) b50CdnCooldownUntil = 0;
            const tmp = `${cachePath}.tmp.${process.pid}.${Date.now()}`;
            await writeFile(tmp, buf);
            await rename(tmp, cachePath);
            return { status: "ok", bytes: buf.length, source: c.isPrimary ? "b50-cdn" : "lxns" };
          }
          lastErr = `short body (${buf.length} B)`;
          saw404All = false;
          sawRetryable = true;
          continue;
        }
        lastErr = `HTTP ${res.status}`;
        if (res.status === 404) {
          continue;
        }
        saw404All = false;
        if (c.isPrimary) b50CdnCooldownUntil = Date.now() + B50_CDN_COOLDOWN_MS;
        if (res.status === 429 || res.status >= 500) {
          sawRetryable = true;
        }
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
        saw404All = false;
        sawRetryable = true;
        if (c.isPrimary) b50CdnCooldownUntil = Date.now() + B50_CDN_COOLDOWN_MS;
      }
    }

    if (saw404All) {
      return { status: "not_found" };
    }
    if (!sawRetryable || attempt >= BACKOFF_MS.length) {
      return { status: "failed", error: lastErr };
    }

    const backoff = BACKOFF_MS[attempt];
    log(`  Rate-limit/5xx on #${lxnsMusicId} (${lastErr}); backing off ${backoff / 1000}s (retry ${attempt + 1}/${BACKOFF_MS.length})...`);
    await sleep(backoff);
  }
  return { status: "failed", error: "exhausted backoff retries" };
}

function transcodeToM4a(mp3Path, outM4aPath, codec) {
  return new Promise((resolvePromise, reject) => {
    const ffArgs = [
      "-y",
      "-v",
      "error",
      "-i",
      mp3Path,
      "-vn",
      "-c:a",
      codec,
      "-b:a",
      "96k",
      "-movflags",
      "+faststart",
      outM4aPath,
    ];
    const useNice = platform() !== "win32";
    const cmd = useNice ? "nice" : FFMPEG_BIN;
    const procArgs = useNice ? ["-n", "15", FFMPEG_BIN, ...ffArgs] : ffArgs;

    const proc = spawn(cmd, procArgs, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let stderr = "";
    proc.stderr?.on("data", (d) => (stderr = (stderr + d.toString("utf8")).slice(-600)));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`ffmpeg ${codec} exited ${code}: ${stderr.trim()}`));
    });
  });
}

async function main() {
  const allIds = parseIdsFile(IDS_FILE).slice(0, LIMIT);
  if (allIds.length === 0) {
    log(`No valid IDs found in ${IDS_FILE}`);
    return;
  }

  await mkdir(MUSIC_CACHE_DIR, { recursive: true });
  await mkdir(TMP_DIR, { recursive: true });

  const codec = await detectAudioCodec();
  const oss = DRY_RUN ? null : createOssClient();

  const cachedIds = [];
  const remoteIds = [];
  for (const id of allIds) {
    const mp3Path = join(MUSIC_CACHE_DIR, `${id}.mp3`);
    if (existsSync(mp3Path) && (await stat(mp3Path)).size > 1000) {
      cachedIds.push(id);
    } else {
      remoteIds.push(id);
    }
  }

  log(
    `Loaded ${allIds.length} IDs from ${IDS_FILE} (Phase 1 cached: ${cachedIds.length}, Phase 2 remote: ${remoteIds.length}, codec=${codec}, delay=${DELAY_MS}ms, dryRun=${DRY_RUN})`,
  );

  const stats = { skippedOss: 0, uploadedP1: 0, uploadedP2: 0, notFound: 0, failed: 0, uploadedBytes: 0 };
  const t0 = Date.now();
  let processed = 0;

  async function processOne(id, phase) {
    processed += 1;
    const objectKey = `preview-audio/${id}.m4a`;
    if (DRY_RUN) {
      log(`[${processed}/${allIds.length}] [P${phase}] DRY-RUN #${id} -> ${objectKey}`);
      return;
    }

    const headRes = await oss.head(objectKey);
    if (headRes.exists && headRes.sizeBytes > 1000) {
      stats.skippedOss += 1;
      if (processed % 25 === 0 || processed === allIds.length) {
        log(`[${processed}/${allIds.length}] [P${phase}] #${id} already on OSS (${stats.skippedOss} skipped, ${stats.uploadedP1 + stats.uploadedP2} uploaded)`);
      }
      return;
    }

    const mp3Path = join(MUSIC_CACHE_DIR, `${id}.mp3`);
    let sourceLabel = "local-cache";
    if (phase === 2) {
      const dl = await fetchMp3PoliteWithBackoff(id, mp3Path);
      if (dl.status === "stopped") return;
      if (dl.status === "not_found") {
        stats.notFound += 1;
        log(`[${processed}/${allIds.length}] [P2] #${id} HTTP 404 on all mirrors (skipped)`);
        return;
      }
      if (dl.status !== "ok") {
        stats.failed += 1;
        log(`[${processed}/${allIds.length}] [P2] #${id} download failed: ${dl.error}`);
        return;
      }
      sourceLabel = dl.source;
    }

    const tmpM4a = join(TMP_DIR, `${id}-${Date.now()}.m4a`);
    try {
      await transcodeToM4a(mp3Path, tmpM4a, codec);
      const putRes = await oss.putAudio(tmpM4a, objectKey);
      stats.uploadedBytes += putRes.sizeBytes;
      if (phase === 1) stats.uploadedP1 += 1;
      else stats.uploadedP2 += 1;
      log(
        `[${processed}/${allIds.length}] [P${phase}] #${id} uploaded ${(putRes.sizeBytes / (1024 * 1024)).toFixed(2)} MB (${sourceLabel}, total uploaded=${stats.uploadedP1 + stats.uploadedP2}, skipped=${stats.skippedOss})`,
      );
    } catch (err) {
      stats.failed += 1;
      log(`[${processed}/${allIds.length}] [P${phase}] #${id} transcode/upload failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      await rm(tmpM4a, { force: true }).catch(() => {});
    }
  }

  // Phase 1: zero-fetch local cache transcode + upload
  for (const id of cachedIds) {
    if (stopping) break;
    await processOne(id, 1);
  }

  // Phase 2: strictly serial polite remote fetch + transcode + upload
  if (!ONLY_CACHED) {
    for (const id of remoteIds) {
      if (stopping) break;
      await processOne(id, 2);
    }
  }

  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
  log(
    `Finished in ${elapsedSec}s — skippedOss=${stats.skippedOss}, uploadedP1=${stats.uploadedP1}, uploadedP2=${stats.uploadedP2}, notFound=${stats.notFound}, failed=${stats.failed}, totalUploaded=${(stats.uploadedBytes / (1024 * 1024)).toFixed(1)} MB`,
  );
}

main().catch((err) => {
  console.error("[Prewarm] FATAL:", err);
  process.exit(1);
});

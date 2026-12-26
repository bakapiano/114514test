#!/usr/bin/env node
/**
 * Deploy B50 Cloud Rendering Worker to Mac mini M4 (`~/b50-video-cloud-worker/`).
 *
 * Strictly isolated from `~/maimai-score-export-worker/` (never touches it).
 * Preserves remote `.env`, `.cache/`, and `worker.log` across deploys.
 *
 * Usage:
 *   node scripts/deploy-macmini-cloud-worker.mjs
 *   node scripts/deploy-macmini-cloud-worker.mjs --sync-env
 *   node scripts/deploy-macmini-cloud-worker.mjs --host bakapiano@bakapianos-Mac-mini.local --sync-env
 */

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");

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

const args = parseArgs(process.argv.slice(2));
const SSH_HOST = args.host || process.env.MACMINI_SSH_HOST || "bakapiano@bakapianos-Mac-mini.local";
const REMOTE_DIR = "$HOME/b50-video-cloud-worker";
const SYNC_ENV = args["sync-env"] === "true";
const ENV_LOCAL_FILE = resolve(REPO_ROOT, args["env-file"] || ".env.cloud-worker.local");
const BFF_BASE_URL = args["bff-url"] || "https://b50.bakapiano.com/api";
const WORKER_CONCURRENCY = Math.max(1, Math.min(8, Number(args.concurrency || 3)));

function log(msg) {
  console.log(`[DeployMacMini] ${msg}`);
}

function runSsh(remoteCmd, inputBuf) {
  const res = spawnSync(
    "ssh",
    ["-o", "ConnectTimeout=10", "-o", "BatchMode=yes", SSH_HOST, remoteCmd],
    {
      input: inputBuf,
      stdio: [inputBuf ? "pipe" : "ignore", "inherit", "inherit"],
    },
  );
  if (res.status !== 0) {
    throw new Error(`SSH command failed with exit code ${res.status}`);
  }
}

function parseDotEnvFile(filePath) {
  const out = {};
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
    out[key] = val;
  }
  return out;
}

async function main() {
  log("Pre-compiling CLI worker bundles (npm run build:cli)...");
  execFileSync(process.execPath, [join(REPO_ROOT, "scripts", "build-cli.mjs")], {
    cwd: REPO_ROOT,
    stdio: "inherit",
  });

  log(`Packing worker runtime tarball from ${REPO_ROOT} ...`);
  const includePaths = [
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "dist-cli",
    "src",
    "vendor",
    "assets",
    "skins",
    "scripts/render-pool.mjs",
    "scripts/cloud-worker.mjs",
    "scripts/prewarm-top-preview-audio.mjs",
    "scripts/com.bakapiano.b50-video-worker.plist",
  ];
  for (const p of includePaths) {
    if (!existsSync(join(REPO_ROOT, p))) {
      throw new Error(`Required path missing: ${p}`);
    }
  }

  const tarBuf = execFileSync("tar", ["-czf", "-", ...includePaths], {
    cwd: REPO_ROOT,
    maxBuffer: 128 * 1024 * 1024,
  });
  log(`Tarball size: ${(tarBuf.length / (1024 * 1024)).toFixed(2)} MiB`);

  // 1. Upload & extract while strictly preserving .env, .cache, worker.log
  log(`Uploading to ${SSH_HOST}:${REMOTE_DIR} ...`);
  runSsh(
    `mkdir -p "${REMOTE_DIR}" && rm -rf "${REMOTE_DIR}/dist-cli" "${REMOTE_DIR}/src" "${REMOTE_DIR}/vendor" "${REMOTE_DIR}/assets" "${REMOTE_DIR}/skins" "${REMOTE_DIR}/scripts" && tar -xzf - -C "${REMOTE_DIR}"`,
    tarBuf,
  );

  // 2. Install Mac arm64 dependencies cleanly via Homebrew Node/npm
  log("Installing dependencies on Mac mini (npm ci)...");
  runSsh(
    `export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"; cd "${REMOTE_DIR}" && npm ci --no-audit --no-fund`,
  );

  // 3. Optionally write/refresh host-only 0600 .env (combining CLOUD_WORKER_SECRET + existing msh-render-worker OSS creds)
  if (SYNC_ENV) {
    if (!existsSync(ENV_LOCAL_FILE)) {
      throw new Error(`--sync-env requested but ${ENV_LOCAL_FILE} does not exist`);
    }
    const localEnv = parseDotEnvFile(ENV_LOCAL_FILE);
    const workerSecret = localEnv.CLOUD_WORKER_SECRET;
    if (!workerSecret) {
      throw new Error(`CLOUD_WORKER_SECRET missing in ${ENV_LOCAL_FILE}`);
    }
    log("Syncing 0600 ~/b50-video-cloud-worker/.env (reusing msh-render-worker OSS credentials on host)...");
    const secretStdin = Buffer.from(workerSecret, "utf8");
    const envBuildScript = [
      `set -euo pipefail`,
      `SECRET="$(cat)"`,
      `SRC_ENV="$HOME/maimai-score-export-worker/.env"`,
      `DST_ENV="${REMOTE_DIR}/.env"`,
      `if [ ! -f "$SRC_ENV" ]; then echo "ERROR: $SRC_ENV not found" >&2; exit 1; fi`,
      `OSS_BUCKET="$(grep -E '^OSS_BUCKET=' "$SRC_ENV" | head -n1 | cut -d= -f2-)"`,
      `OSS_ENDPOINT="$(grep -E '^OSS_ENDPOINT=' "$SRC_ENV" | head -n1 | cut -d= -f2-)"`,
      `OSS_ACCESS_KEY_ID="$(grep -E '^OSS_ACCESS_KEY_ID=' "$SRC_ENV" | head -n1 | cut -d= -f2-)"`,
      `OSS_ACCESS_KEY_SECRET="$(grep -E '^OSS_ACCESS_KEY_SECRET=' "$SRC_ENV" | head -n1 | cut -d= -f2-)"`,
      `umask 077`,
      `{`,
      `  echo "BFF_BASE_URL=${BFF_BASE_URL}"`,
      `  echo "CLOUD_WORKER_SECRET=$SECRET"`,
      `  echo "CLOUD_WORKER_ID=macmini-m4-b50-video"`,
      `  echo "CLOUD_WORKER_CONCURRENCY=${WORKER_CONCURRENCY}"`,
      `  echo "CLOUD_WORKER_ENCODER=h264_videotoolbox"`,
      `  echo "CLOUD_WORKER_PRESET=veryfast"`,
      `  echo "OSS_BUCKET=$OSS_BUCKET"`,
      `  echo "OSS_ENDPOINT=$OSS_ENDPOINT"`,
      `  echo "OSS_ACCESS_KEY_ID=$OSS_ACCESS_KEY_ID"`,
      `  echo "OSS_ACCESS_KEY_SECRET=$OSS_ACCESS_KEY_SECRET"`,
      `} > "$DST_ENV"`,
      `chmod 600 "$DST_ENV"`,
      `echo "Wrote $DST_ENV (mode $(stat -f '%Lp' "$DST_ENV"))"`,
    ].join("\n");
    runSsh(envBuildScript, secretStdin);
  }

  // 4. Install & reload launchd service (strictly com.bakapiano.b50-video-worker only)
  log("Installing and restarting launchd service com.bakapiano.b50-video-worker ...");
  runSsh(
    [
      `set -euo pipefail`,
      `mkdir -p "$HOME/Library/LaunchAgents"`,
      `PLIST="$HOME/Library/LaunchAgents/com.bakapiano.b50-video-worker.plist"`,
      `cp "${REMOTE_DIR}/scripts/com.bakapiano.b50-video-worker.plist" "$PLIST"`,
      `UID_NUM="$(id -u)"`,
      `if launchctl print "gui/$UID_NUM/com.bakapiano.b50-video-worker" >/dev/null 2>&1; then`,
      `  launchctl bootout "gui/$UID_NUM/com.bakapiano.b50-video-worker" 2>/dev/null || true`,
      `  for i in 1 2 3 4 5 6 7 8 9 10; do`,
      `    launchctl print "gui/$UID_NUM/com.bakapiano.b50-video-worker" >/dev/null 2>&1 || break`,
      `    sleep 1`,
      `  done`,
      `fi`,
      `launchctl bootstrap "gui/$UID_NUM" "$PLIST" || true`,
      `launchctl kickstart -k "gui/$UID_NUM/com.bakapiano.b50-video-worker"`,
      `sleep 3`,
      `echo "=== launchctl status ==="`,
      `launchctl list | grep -E "b50-video-worker|score-export-worker" || true`,
      `echo "=== recent worker.log ==="`,
      `tail -n 25 "${REMOTE_DIR}/worker.log" || true`,
    ].join("\n"),
  );

  log("Deployment complete.");
}

main().catch((err) => {
  console.error("[DeployMacMini] FAILED:", err);
  process.exit(1);
});

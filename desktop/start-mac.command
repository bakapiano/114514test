#!/usr/bin/env bash
# Double-clickable macOS launcher for maimai B50 Video Studio Desktop
# Zero GitHub dependency, auto-detects Apple VideoToolbox (h264_videotoolbox).
set -euo pipefail

DESKTOP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$DESKTOP_DIR/.." && pwd)"
RUNTIME_DIR="$DESKTOP_DIR/.runtime"
mkdir -p "$RUNTIME_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js 22+ is required. Install via Homebrew (brew install node) or https://nodejs.org/"
  exit 1
fi

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "[WARN] ffmpeg not found in PATH (brew install ffmpeg). Local video rendering requires ffmpeg."
fi

if [ ! -f "$PROJECT_ROOT/editor/dist/index.html" ]; then
  echo "[Desktop] editor/dist not found — building editor UI once..."
  (cd "$PROJECT_ROOT/editor" && [ -d node_modules ] || npm install; VITE_BASE=/ npm run build)
fi

READY_FILE="$RUNTIME_DIR/ready-$$.json"
SERVER_LOG="$RUNTIME_DIR/server.log"
SERVER_PID=""

cleanup() {
  rm -f "$READY_FILE"
  if [ -n "$SERVER_PID" ] && kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "[Desktop] Stopping local bridge server (PID $SERVER_PID)..."
    kill -TERM "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

(cd "$PROJECT_ROOT" && node "$DESKTOP_DIR/server.mjs" --port 0 --ready-file "$READY_FILE" >"$SERVER_LOG" 2>&1) &
SERVER_PID=$!

APP_URL=""
for _ in $(seq 1 120); do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "[ERROR] Desktop bridge exited unexpectedly:"
    cat "$SERVER_LOG" || true
    exit 1
  fi
  if [ -s "$READY_FILE" ]; then
    APP_URL="$(node -e "const d = JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')); console.log(d.url || '');" "$READY_FILE" 2>/dev/null || true)"
    if [ -n "$APP_URL" ]; then
      break
    fi
  fi
  sleep 0.15
done

if [ -z "$APP_URL" ]; then
  echo "[ERROR] Timed out waiting for local bridge server."
  exit 1
fi

echo "[Desktop] maimai B50 Video Studio ready at $APP_URL"

PROFILE_DIR="$HOME/Library/Application Support/MaimaiB50Studio/webview-profile"
mkdir -p "$PROFILE_DIR"

CHROME_APP="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
EDGE_APP="/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
BRAVE_APP="/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"

if [ -x "$CHROME_APP" ]; then
  "$CHROME_APP" --app="$APP_URL" --user-data-dir="$PROFILE_DIR" --window-size=1440,920 --disable-extensions --no-first-run
elif [ -x "$EDGE_APP" ]; then
  "$EDGE_APP" --app="$APP_URL" --user-data-dir="$PROFILE_DIR" --window-size=1440,920 --disable-extensions --no-first-run
elif [ -x "$BRAVE_APP" ]; then
  "$BRAVE_APP" --app="$APP_URL" --user-data-dir="$PROFILE_DIR" --window-size=1440,920 --disable-extensions --no-first-run
else
  open "$APP_URL"
  echo "[Desktop] Opened in default browser. Press Ctrl+C to stop local bridge server."
  wait "$SERVER_PID"
fi

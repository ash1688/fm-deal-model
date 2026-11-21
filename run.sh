#!/usr/bin/env sh
# FM Deal Maker - run on macOS or Linux.
# Installs dependencies and builds on first run, then starts the app.
set -e
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Get the LTS version from https://nodejs.org and run this again."
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "Installing... this only happens the first time."
  npm install --no-audit --no-fund
fi

if ! node scripts/needs-build.cjs; then
  echo "Building... this happens the first time, and again after an update."
  npm run build
fi

PORT="${PORT:-3000}"
echo
echo "FM Deal Maker is starting on http://localhost:$PORT"
echo "Keep this terminal open while you use it. Ctrl+C to stop."
echo
exec npx next start -p "$PORT"

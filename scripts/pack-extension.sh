#!/usr/bin/env bash
set -euo pipefail

# Packages extension/ into dist/companiondesk-browser-extension.zip for Chrome/Edge Web Store upload.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$ROOT/dist"
OUT="$ROOT/dist/companiondesk-browser-extension.zip"
rm -f "$OUT"
cd "$ROOT/extension"
zip -r "$OUT" manifest.json background.js >/dev/null
echo "Packaged extension -> $OUT"

#!/usr/bin/env bash
set -euo pipefail

# Easy 1-line macOS installer for CompanionDesk (clears quarantine for unsigned preview builds).
ARCH="$(uname -m)"
if [ "$ARCH" = "arm64" ]; then
  DMG_ARCH="arm64"
else
  DMG_ARCH="x64"
fi

APP_SRC="$(cd "$(dirname "$0")/.." && pwd)/dist/mac-${DMG_ARCH}/CompanionDesk.app"
[ "$DMG_ARCH" = "x64" ] && APP_SRC="$(cd "$(dirname "$0")/.." && pwd)/dist/mac/CompanionDesk.app"

if [ ! -d "$APP_SRC" ]; then
  echo "App bundle not found at $APP_SRC. Run 'npm run dist:mac' first."
  exit 1
fi

echo "Installing CompanionDesk to /Applications..."
rm -rf /Applications/CompanionDesk.app
ditto "$APP_SRC" /Applications/CompanionDesk.app
xattr -cr /Applications/CompanionDesk.app || true
echo "Done! Launch CompanionDesk from Applications or Spotlight."

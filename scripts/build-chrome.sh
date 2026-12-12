#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/dist/chrome"
ZIP="$ROOT/insta-scroller-chrome.zip"

rm -rf "$OUT"
mkdir -p "$OUT"

cp "$ROOT/chrome/manifest.json" "$OUT/manifest.json"
cp -r "$ROOT/background" "$ROOT/content" "$ROOT/popup" "$ROOT/icons" "$OUT/"

rm -f "$ZIP"
(cd "$OUT" && zip -r "$ZIP" .)

echo "Built $ZIP"

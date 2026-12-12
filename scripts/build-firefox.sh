#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/dist/firefox"
ZIP="$ROOT/insta-scroller-firefox.zip"

rm -rf "$OUT"
mkdir -p "$OUT"

cp "$ROOT/firefox/manifest.json" "$OUT/manifest.json"
cp -r "$ROOT/background" "$ROOT/content" "$ROOT/popup" "$ROOT/icons" "$OUT/"

rm -f "$ZIP"
(cd "$OUT" && zip -r "$ZIP" .)

echo "Built $ZIP"

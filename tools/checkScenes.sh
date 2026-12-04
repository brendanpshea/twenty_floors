#!/bin/sh
# Bundle and run tools/checkScenes.ts (needs `npm ci` first). Optional argument: only scenes whose key contains it.
# Set SCENES_JSON=path to also dump the scenes for tools/renderScenes.py.
set -e
cd "$(dirname "$0")/.."
OUT="${TMPDIR:-/tmp}/checkScenes.mjs"
npx rolldown tools/checkScenes.ts --platform node --format esm -o "$OUT" >/dev/null
node "$OUT" "$@"

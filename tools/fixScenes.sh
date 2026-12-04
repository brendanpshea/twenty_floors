#!/bin/sh
# Suggest the smallest tile flips that make non-unique one-colour scenes uniquely solvable (see tools/fixScenes.ts).
set -e
cd "$(dirname "$0")/.."
OUT="${TMPDIR:-/tmp}/fixScenes.mjs"
npx rolldown tools/fixScenes.ts --platform node --format esm -o "$OUT" >/dev/null
node "$OUT" "$@"

#!/bin/sh
# Bundle and run tools/curateAbstract.ts (needs `npm ci` first). Arguments: [style] [side] [b|c] [wanted]; use - to skip one.
# ABSTRACT_JSON=path dumps the kept boards for tools/renderAbstract.py; ABSTRACT_CURATED=path dumps the seed lists.
set -e
cd "$(dirname "$0")/.."
OUT="${TMPDIR:-/tmp}/curateAbstract.mjs"
npx rolldown tools/curateAbstract.ts --platform node --format esm -o "$OUT" >/dev/null
node "$OUT" "$@"

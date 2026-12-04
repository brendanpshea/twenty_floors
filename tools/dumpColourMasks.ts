/**
 * Authoring helper: dump the photo-derived colour pictures (sizes 10 to 15) as JSON ([{key, side, name, rows, palette}]) to the path
 * in argv[2] (argv[3] "kept" or "rejected": only those the colour-readable filter keeps or drops), for a contact-sheet review (tools/renderScenes.py takes the same shape; rows use '1'-'3' for the palette ink).
 */
import { writeFileSync } from 'node:fs';
import { PICTURE_COLORS, PICTURE_COLOR_SIZES } from '../src/puzzles/pictureMasks';
import { pictureName } from '../src/puzzles/pictureNames';
import { pictureColorMap } from '../src/puzzles/picturecross';
import { colourReadableAtSide } from '../src/puzzles/picturePool';

const out: unknown[] = [];
for (const side of PICTURE_COLOR_SIZES) {
  for (const key of Object.keys(PICTURE_COLORS)) {
    if (process.argv[3] === 'kept' && !colourReadableAtSide(key, side)) continue;
    if (process.argv[3] === 'rejected' && colourReadableAtSide(key, side)) continue;
    const m = pictureColorMap(key, side);
    if (!m) continue;
    const rows: string[] = [];
    for (let r = 0; r < side; r++) rows.push(m.colors.slice(r * side, r * side + side).map((v) => (v ? String(v) : '.')).join(''));
    out.push({ key, side, name: pictureName(key), themes: [], rows, palette: m.palette });
  }
}
writeFileSync(process.argv[2] ?? 'colour.json', JSON.stringify(out));
console.log(out.length);

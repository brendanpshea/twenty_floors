/**
 * Authoring helper: dump the photo-derived one-colour pictures of 10 tiles and up as JSON ([{key, side, name, rows}]) to the path in
 * argv[2], for a contact-sheet review (tools/renderScenes.py takes the same shape).
 */
import { writeFileSync } from 'node:fs';
import { PICTURE_SIZES } from '../src/puzzles/pictureMasks';
import { pictureName } from '../src/puzzles/pictureNames';
import { picturePool } from '../src/puzzles/picturePool';
import { pictureMask } from '../src/puzzles/picturecross';
import { isSceneKey } from '../src/puzzles/scenes';

const out: unknown[] = [];
for (const side of PICTURE_SIZES) {
  if (side < 10) continue;
  for (const key of picturePool(side, false)) {
    if (isSceneKey(key)) continue;
    const m = pictureMask(key, side);
    if (!m) continue;
    const rows: string[] = [];
    for (let r = 0; r < side; r++) rows.push(m.slice(r * side, r * side + side).map((v) => (v ? '#' : '.')).join(''));
    out.push({ key, side, name: pictureName(key), themes: [], rows, palette: null });
  }
}
writeFileSync(process.argv[2] ?? 'masks.json', JSON.stringify(out));
console.log(out.length);

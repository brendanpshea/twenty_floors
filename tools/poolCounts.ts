/** Authoring helper: how many pictures each board size offers, one-colour and colour, and by group. */
import { PICTURE_SIZES } from '../src/puzzles/pictureMasks';
import { pictureGroup, picturePool } from '../src/puzzles/picturePool';

for (const colour of [false, true]) {
  for (const side of [...PICTURE_SIZES, 20]) {
    const pool = picturePool(side, colour);
    const g: Record<string, number> = {};
    for (const k of pool) g[pictureGroup(k)] = (g[pictureGroup(k)] ?? 0) + 1;
    console.log(`${colour ? 'colour' : 'bw    '} ${String(side).padStart(2)}: ${String(pool.length).padStart(3)}  ${JSON.stringify(g)}`);
  }
}

/**
 * Authoring helper: for each one-colour scene that is not uniquely solvable, find the fewest tile flips (among the tiles two
 * solutions disagree on, then their neighbours) that make it unique, and print the repaired grid. Usage: tools/fixScenes.sh [id-filter]
 */
import { SCENES } from '../src/puzzles/scenes';
import { cluesOfMask, countSolutions } from '../src/puzzles/nonogram';

const filter = process.argv[2] ?? '';
const unique = (mask: boolean[], n: number): boolean => {
  const { rows, cols } = cluesOfMask(mask, n, n);
  const cs = countSolutions({ w: n, h: n, rows, cols }, undefined, 20000);
  return cs.count === 1 && !cs.capped;
};
for (const s of SCENES) {
  if (s.colors || (filter && !s.key.includes(filter))) continue;
  const n = s.side;
  const base = s.mask.slice();
  if (unique(base, n)) continue;
  let fixed: boolean[] | null = null;
  let flips: number[] = [];
  // breadth: flip sets of size 1..3 drawn from the tiles the two solutions disagree on
  const { rows, cols } = cluesOfMask(base, n, n);
  const cs = countSolutions({ w: n, h: n, rows, cols });
  const a = cs.found[0] as number[];
  const b = cs.found[1] as number[];
  const diff = a.map((_, i) => i).filter((i) => a[i] !== b[i]);
  const edge = (i: number): number => {
    const r = Math.floor(i / n);
    const c = i % n;
    return [i - n, i + n, c > 0 ? i - 1 : -1, c < n - 1 ? i + 1 : -1].filter((j) => j >= 0 && j < n * n && base[j] !== base[i]).length;
  };
  const dr = new Set(diff.map((i) => Math.floor(i / n)));
  const dc = new Set(diff.map((i) => i % n));
  const near = base.map((_, i) => i).filter((i) => (dr.has(Math.floor(i / n)) || dc.has(i % n)) && edge(i) > 0 && !diff.includes(i));
  const cand = [...new Set(diff), ...near].sort((x, y) => (diff.includes(y) ? 10 : 0) + edge(y) - ((diff.includes(x) ? 10 : 0) + edge(x)));
  outer: for (let k = 1; k <= 2; k++) {
    const pick = (start: number, left: number, cur: number[]): boolean => {
      if (left === 0) {
        const m = base.slice();
        for (const i of cur) m[i] = !m[i];
        if (unique(m, n)) {
          fixed = m;
          flips = cur.slice();
          return true;
        }
        return false;
      }
      for (let x = start; x < cand.length; x++) {
        cur.push(cand[x] as number);
        if (pick(x + 1, left - 1, cur)) return true;
        cur.pop();
      }
      return false;
    };
    if (pick(0, k, [])) break outer;
  }
  if (!fixed) {
    console.log(`${s.key}: no fix within 2 flips among ${diff.length} tiles`);
    continue;
  }
  const f = fixed as boolean[];
  console.log(`${s.key}: flip ${flips.map((i) => `${Math.floor(i / n)},${i % n}`).join(' ')}`);
  for (let r = 0; r < n; r++) console.log(f.slice(r * n, r * n + n).map((v) => (v ? '#' : '.')).join(''));
}

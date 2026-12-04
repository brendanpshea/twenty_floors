/**
 * Authoring helper: for each scene (one-colour or colour) that is not uniquely solvable, find the fewest tile changes (among the
 * tiles two solutions disagree on, then their neighbours; at most two changes) that make it unique, and print the repaired grid.
 * Usage: tools/fixScenes.sh [id-filter]. With FIXES_JSON=path the repaired rows are merged into that JSON file ({key: rows}).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { SCENES } from '../src/puzzles/scenes';
import { cluesOfMask, countSolutions } from '../src/puzzles/nonogram';
import { colorCluesOf, countColorSolutions } from '../src/puzzles/colornonogram';

const filter = process.argv[2] ?? '';
const fixesPath = process.env['FIXES_JSON'];
const fixes: Record<string, string[]> = fixesPath && existsSync(fixesPath) ? JSON.parse(readFileSync(fixesPath, 'utf8')) : {};

/** Solutions (up to two) of a grid of 0..k values; k = 1 is the one-colour board. */
function solve(g: readonly number[], n: number, k: number): { count: number; found: number[][]; capped: boolean } {
  if (k === 1) {
    const { rows, cols } = cluesOfMask(g.map((v) => v > 0), n, n);
    return countSolutions({ w: n, h: n, rows, cols }, undefined, 20000);
  }
  const { rows, cols } = colorCluesOf(g, n, n);
  return countColorSolutions({ w: n, h: n, rows, cols }, k, undefined, 20000);
}
const unique = (g: readonly number[], n: number, k: number): boolean => {
  const cs = solve(g, n, k);
  return cs.count === 1 && !cs.capped;
};

for (const s of SCENES) {
  if (filter && !s.key.includes(filter)) continue;
  const n = s.side;
  const k = s.palette ? s.palette.length : 1;
  const base = s.colors ? [...s.colors] : s.mask.map((v) => (v ? 1 : 0));
  if (unique(base, n, k)) continue;
  const cs = solve(base, n, k);
  if (cs.found.length < 2) {
    console.log(`${s.key}: search capped`);
    continue;
  }
  const a = cs.found[0] as number[];
  const b = cs.found[1] as number[];
  const norm = (v: number): number => (k === 1 ? (v === 1 ? 1 : 0) : v);
  const diff = a.map((_, i) => i).filter((i) => norm(a[i] as number) !== norm(b[i] as number));
  if (diff.length > 40) {
    console.log(`${s.key}: too ambiguous (${diff.length} tiles differ)`);
    continue;
  }
  const near = (i: number): number[] => [i - n, i + n, i % n > 0 ? i - 1 : -1, i % n < n - 1 ? i + 1 : -1].filter((j) => j >= 0 && j < n * n);
  const extra = new Set<number>();
  for (const i of diff) for (const j of near(i)) if (!diff.includes(j) && base[j] !== base[i]) extra.add(j);
  // every tile in the rows and columns where the solutions differ, nearest to the disagreement first
  const dist = (i: number): number => Math.min(...diff.map((d) => Math.abs(Math.floor(d / n) - Math.floor(i / n)) + Math.abs((d % n) - (i % n))));
  const rowcol = new Set<number>();
  for (const d of diff) for (let t = 0; t < n; t++) {
    rowcol.add(Math.floor(d / n) * n + t);
    rowcol.add(t * n + (d % n));
  }
  const cand = [...new Set([...diff, ...extra, ...rowcol])].sort((x, y) => dist(x) - dist(y));
  const movesFor = (cells: number[]): [number, number][] => {
    const out: [number, number][] = [];
    for (const i of cells) for (let v = 0; v <= k; v++) if (v !== base[i]) out.push([i, v]);
    return out;
  };
  let found: [number, number][] | null = null;
  for (let d = 1; d <= Number(process.env['FIX_DEPTH'] ?? 2) && !found; d++) {
    const moves = movesFor(cand.slice(0, d === 1 ? 120 : 14));
    const go = (start: number, cur: [number, number][]): void => {
      if (found) return;
      if (cur.length === d) {
        const g = base.slice();
        for (const [i, v] of cur) g[i] = v;
        if (unique(g, n, k)) found = cur.slice();
        return;
      }
      for (let m = start; m < moves.length; m++) {
        const mv = moves[m] as [number, number];
        if (cur.some((c) => c[0] === mv[0])) continue;
        cur.push(mv);
        go(m + 1, cur);
        cur.pop();
      }
    };
    go(0, []);
  }
  if (!found) {
    console.log(`${s.key}: no fix within 2 changes among ${diff.length} tiles`);
    continue;
  }
  const g = base.slice();
  for (const [i, v] of found as [number, number][]) g[i] = v;
  const rows: string[] = [];
  for (let r = 0; r < n; r++) rows.push(g.slice(r * n, r * n + n).map((v) => (v === 0 ? '.' : s.palette ? String(v) : '#')).join(''));
  console.log(`${s.key}: change ${(found as [number, number][]).map(([i, v]) => `${Math.floor(i / n)},${i % n}=${v}`).join(' ')}`);
  fixes[s.key] = rows;
}
if (fixesPath) writeFileSync(fixesPath, JSON.stringify(fixes));

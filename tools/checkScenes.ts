/**
 * Authoring check for the hand-drawn Picture Lock scenes (src/puzzles/scenes.ts): is each uniquely solvable, how deep is the logic,
 * and, when a board is ambiguous, which tiles two solutions disagree on (fix those lines). Usage: tools/checkScenes.sh [id-filter]
 * Writes scene data for tools/renderScenes.py to $SCENES_JSON when set.
 */
import { writeFileSync } from 'node:fs';
import { SCENES, SCENE_DENSITY } from '../src/puzzles/scenes';
import { cluesOfMask, countSolutions, rate } from '../src/puzzles/nonogram';
import { colorCluesOf, countColorSolutions, solvesByLines } from '../src/puzzles/colornonogram';

const filter = process.argv[2] ?? '';
let bad = 0;
const levels: Record<string, number> = {};
const out: unknown[] = [];
for (const s of SCENES) {
  out.push({ key: s.key, side: s.side, name: s.name, themes: s.themes, rows: s.rows, palette: s.palette ?? null });
  if (filter && !s.key.includes(filter)) continue;
  const n = s.side;
  const issues: string[] = [];
  s.rows.forEach((r, i) => {
    if (r.length !== n) issues.push(`row ${i} has ${r.length} tiles, want ${n}`);
  });
  const dens = s.mask.filter(Boolean).length / (n * n);
  if (dens < SCENE_DENSITY.min || dens > SCENE_DENSITY.max) issues.push(`density ${dens.toFixed(2)} outside window`);
  let level = '?';
  let diff: number[] = [];
  let alt: number[] | null = null;
  if (s.colors && s.palette) {
    const { rows, cols } = colorCluesOf(s.colors as number[], n, n);
    const cl = { w: n, h: n, rows, cols };
    const cs = countColorSolutions(cl, 3, undefined, 60000);
    if (cs.capped) issues.push('search capped');
    if (cs.count !== 1) {
      issues.push(`${cs.count} solutions`);
      if (cs.found.length >= 2) {
        const a = cs.found[0] as number[];
        const b = cs.found[1] as number[];
        diff = a.map((_, i) => i).filter((i) => a[i] !== b[i]);
        alt = a.every((v, i) => v === (s.colors as number[])[i]) ? b : a;
      }
    }
    level = solvesByLines(cl, 3) ? 'L2' : 'guess';
  } else {
    const { rows, cols } = cluesOfMask(s.mask, n, n);
    const cl = { w: n, h: n, rows, cols };
    const r = rate(cl);
    const cs = r.solved ? null : countSolutions(cl, undefined, 60000);
    if (cs && cs.capped) issues.push('search capped');
    if (cs && cs.count !== 1) {
      issues.push(`${cs.count} solutions`);
      if (cs.found.length >= 2) {
        const a = cs.found[0] as number[];
        const b = cs.found[1] as number[];
        const mineSame = a.every((v, i) => (v === 1) === s.mask[i]);
        alt = mineSame ? b : a;
        diff = alt.map((_, i) => i).filter((i) => (alt![i] === 1) !== s.mask[i]);
      }
    }
    level = r.solved ? `L${r.level}` : 'guess';
  }
  levels[level] = (levels[level] ?? 0) + (issues.length ? 0 : 1);
  if (issues.length) bad++;
  console.log(`${issues.length ? 'FAIL' : 'ok  '} ${s.key.padEnd(26)} ${n}x${n} d=${dens.toFixed(2)} ${level}${issues.length ? '  ' + issues.join('; ') : ''}`);
  if (alt) {
    console.log(`     differs at (row,col): ${diff.map((i) => `${Math.floor(i / n)},${i % n}`).join(' ')}`);
    console.log(`     rows ${[...new Set(diff.map((i) => Math.floor(i / n)))].join(',')}  cols ${[...new Set(diff.map((i) => i % n))].join(',')}`);
    for (let r = 0; r < n; r++) {
      let line = '     ';
      for (let c = 0; c < n; c++) {
        const i = r * n + c;
        const mine = s.colors ? (s.colors[i] as number) : s.mask[i] ? 1 : 0;
        const other = s.colors ? (alt[i] as number) : alt[i] === 1 ? 1 : 0;
        line += mine === other ? (mine ? '#' : '.') : mine ? 'X' : 'o';
      }
      console.log(line);
    }
    console.log('     (X = drawn but differs in the other solution, o = other solution fills it)');
  }
}
console.log(`\n${SCENES.length} scenes, ${bad} failing; unique-solvable depth:`, levels);
if (process.env['SCENES_JSON']) writeFileSync(process.env['SCENES_JSON'], JSON.stringify(out));
process.exit(bad ? 1 : 0);

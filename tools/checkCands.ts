/**
 * Authoring helper: for each candidate picture in a JSON file ({key: {pal, sizes: {"12vote": rows[]}}}) say whether it is uniquely
 * solvable by the colour solver and whether the line solver alone finishes it. Usage: tsx tools/checkCands.ts in.json out.json
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { colorCluesOf, countColorSolutions, solvesByLines } from '../src/puzzles/colornonogram';

const [inp, out] = process.argv.slice(2) as [string, string];
const cands = JSON.parse(readFileSync(inp, 'utf8')) as Record<string, { pal: string[]; sizes: Record<string, string[]> }>;
const res: Record<string, Record<string, { n: number; line: boolean; dens: number }>> = {};
for (const [key, c] of Object.entries(cands)) {
  res[key] = {};
  for (const [sz, rows] of Object.entries(c.sizes)) {
    const n = rows.length;
    const colors = rows.flatMap((r) => r.split('').map((ch) => (ch === '.' ? 0 : Number(ch))));
    const k = c.pal.length;
    const { rows: rr, cols } = colorCluesOf(colors, n, n);
    const cl = { w: n, h: n, rows: rr, cols };
    const cs = countColorSolutions(cl, k, undefined, 20000);
    const dens = colors.filter((v) => v > 0).length / (n * n);
    res[key][sz] = { n: cs.capped ? -1 : cs.count, line: solvesByLines(cl, k), dens };
  }
}
writeFileSync(out, JSON.stringify(res));

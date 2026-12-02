/**
 * Colour nonogram solver (Color Picross rules). A clue is a list of coloured runs; two runs of the same colour need at least one
 * empty tile between them, runs of different colours may touch. Pure: no DOM, no randomness.
 *
 * A tile's state is a bit set of what it can still be: bit 0 empty, bit c colour c (1..3). The line technique enumerates, by dynamic
 * programming, every layout of the runs that fits the tiles' sets and keeps what all of them agree on (the exact enumeration of the
 * one-colour solver, level 2); whole-board propagation repeats it over rows and columns; solution counting branches on the tile with
 * the fewest options.
 */

export interface CRun {
  /** Colour 1..3. */
  c: number;
  n: number;
}

export interface CClues {
  w: number;
  h: number;
  rows: readonly (readonly CRun[])[];
  cols: readonly (readonly CRun[])[];
}

export const EMPTY_BIT = 1;
export const fullDomain = (k: number): number => (1 << (k + 1)) - 1;
const popcount = (v: number): number => {
  let n = 0;
  for (let x = v; x; x &= x - 1) n++;
  return n;
};
/** The single value a domain holds (0 empty, c colour), or -1 when it holds several or none. */
export const single = (d: number): number => (d !== 0 && (d & (d - 1)) === 0 ? 31 - Math.clz32(d) : -1);

/** Coloured runs of a line of colours (0 empty, c colour): a run is a maximal stretch of one colour. */
export function colorRunsOf(line: ArrayLike<number>): CRun[] {
  const out: CRun[] = [];
  let cur: CRun | null = null;
  for (let i = 0; i < line.length; i++) {
    const v = line[i] as number;
    if (v > 0 && cur && cur.c === v) cur.n++;
    else if (v > 0) {
      cur = { c: v, n: 1 };
      out.push(cur);
    } else cur = null;
  }
  return out;
}

export function colorCluesOf(colors: readonly number[], w: number, h: number): { rows: CRun[][]; cols: CRun[][] } {
  const rows: CRun[][] = [];
  const cols: CRun[][] = [];
  for (let r = 0; r < h; r++) rows.push(colorRunsOf(colors.slice(r * w, r * w + w)));
  for (let c = 0; c < w; c++) cols.push(colorRunsOf(Array.from({ length: h }, (_, r) => colors[r * w + c] as number)));
  return { rows, cols };
}

/** How many layouts of the runs fit the line's domains, and the domains narrowed to what they allow. Null when none fits. */
export function solveColorLine(runs: readonly CRun[], dom: readonly number[]): { dom: number[]; count: number } | null {
  const len = dom.length;
  const m = runs.length;
  // lack[c][i]: how many of the first i tiles cannot be colour c (c = 0: cannot be empty).
  const kMax = 3;
  const lack: number[][] = [];
  for (let c = 0; c <= kMax; c++) {
    const a = new Array<number>(len + 1).fill(0);
    for (let i = 0; i < len; i++) a[i + 1] = (a[i] as number) + (((dom[i] as number) >> c) & 1 ? 0 : 1);
    lack.push(a);
  }
  const free = (c: number, a: number, b: number): boolean => ((lack[c] as number[])[b] as number) - ((lack[c] as number[])[a] as number) === 0;
  // E[j][e]: runs 0..j-1 fit with run j-1 ending exactly at e.
  const E: boolean[][] = [];
  for (let j = 0; j <= m; j++) E.push(new Array<boolean>(len + 1).fill(false));
  (E[0] as boolean[])[0] = true;
  const gapNeeded = (j: number): number => (j > 0 && (runs[j - 1] as CRun).c === (runs[j] as CRun).c ? 1 : 0);
  for (let j = 0; j < m; j++) {
    const run = runs[j] as CRun;
    for (let e = 0; e <= len; e++) {
      if (!(E[j] as boolean[])[e]) continue;
      for (let s = e + gapNeeded(j); s + run.n <= len; s++) {
        if (!free(0, e, s)) break;
        if (free(run.c, s, s + run.n)) (E[j + 1] as boolean[])[s + run.n] = true;
      }
    }
  }
  // H[j][e]: runs j..m-1 fit in the tiles from e on, given the previous run ended at e.
  const H: boolean[][] = [];
  for (let j = 0; j <= m; j++) H.push(new Array<boolean>(len + 1).fill(false));
  for (let e = 0; e <= len; e++) (H[m] as boolean[])[e] = free(0, e, len);
  for (let j = m - 1; j >= 0; j--) {
    const run = runs[j] as CRun;
    for (let e = 0; e <= len; e++) {
      for (let s = e + gapNeeded(j); s + run.n <= len; s++) {
        if (!free(0, e, s)) break;
        if (free(run.c, s, s + run.n) && (H[j + 1] as boolean[])[s + run.n]) {
          (H[j] as boolean[])[e] = true;
          break;
        }
      }
    }
  }
  // Count layouts (capped) with the forward and backward tables, and mark what each tile can be.
  const can = new Array<number>(len).fill(0);
  let count = 0;
  const ways: number[][] = [];
  for (let j = 0; j <= m; j++) ways.push(new Array<number>(len + 1).fill(0));
  (ways[0] as number[])[0] = 1;
  for (let j = 0; j < m; j++) {
    const run = runs[j] as CRun;
    for (let e = 0; e <= len; e++) {
      const here = (ways[j] as number[])[e] as number;
      if (!(E[j] as boolean[])[e]) continue;
      for (let s = e + gapNeeded(j); s + run.n <= len; s++) {
        if (!free(0, e, s)) break;
        if (!free(run.c, s, s + run.n)) continue;
        const to = s + run.n;
        (ways[j + 1] as number[])[to] = Math.min(1e6, ((ways[j + 1] as number[])[to] as number) + here);
        if (!(H[j + 1] as boolean[])[to]) continue;
        for (let x = e; x < s; x++) can[x] = (can[x] as number) | EMPTY_BIT;
        for (let x = s; x < to; x++) can[x] = (can[x] as number) | (1 << run.c);
      }
    }
  }
  for (let e = 0; e <= len; e++) {
    if (!(E[m] as boolean[])[e] || !(H[m] as boolean[])[e]) continue;
    count = Math.min(1e6, count + ((ways[m] as number[])[e] as number));
    for (let x = e; x < len; x++) can[x] = (can[x] as number) | EMPTY_BIT;
  }
  if (count === 0) return null;
  const out = dom.map((d, i) => d & (can[i] as number));
  if (out.some((d) => d === 0)) return null;
  return { dom: out, count };
}

/** Whole-board propagation: the line technique over every row and column until nothing changes. Mutates `dom`. False on a clash. */
export function propagateColor(cl: CClues, dom: number[]): boolean {
  const { w, h } = cl;
  const dirty = new Array<boolean>(h + w).fill(true);
  let guard = 0;
  for (;;) {
    const idx = dirty.indexOf(true);
    if (idx < 0) return true;
    if (++guard > 5000) return true;
    dirty[idx] = false;
    const isRow = idx < h;
    const i = isRow ? idx : idx - h;
    const line: number[] = [];
    if (isRow) for (let c = 0; c < w; c++) line.push(dom[i * w + c] as number);
    else for (let r = 0; r < h; r++) line.push(dom[r * w + i] as number);
    const res = solveColorLine((isRow ? cl.rows[i] : cl.cols[i]) as readonly CRun[], line);
    if (!res) return false;
    for (let j = 0; j < line.length; j++) {
      if (res.dom[j] === line[j]) continue;
      if (isRow) {
        dom[i * w + j] = res.dom[j] as number;
        dirty[h + j] = true;
      } else {
        dom[j * w + i] = res.dom[j] as number;
        dirty[j] = true;
      }
    }
  }
}

export interface ColorCount {
  /** 0, 1 or 2 (two or more). */
  count: number;
  /** Up to two solutions (colour per tile). */
  found: number[][];
  capped: boolean;
}

/** Count solutions up to two by backtracking over propagation. `start` narrows the tiles' domains. */
export function countColorSolutions(cl: CClues, k: number, start?: readonly number[], budget = 4000): ColorCount {
  const found: number[][] = [];
  let nodes = 0;
  let capped = false;
  const rec = (dom: number[]): void => {
    if (found.length >= 2 || capped) return;
    if (++nodes > budget) {
      capped = true;
      return;
    }
    if (!propagateColor(cl, dom)) return;
    let at = -1;
    let bestN = 99;
    for (let i = 0; i < dom.length; i++) {
      const n = popcount(dom[i] as number);
      if (n > 1 && n < bestN) {
        bestN = n;
        at = i;
        if (n === 2) break;
      }
    }
    if (at < 0) {
      found.push(dom.map((d) => single(d)));
      return;
    }
    const d = dom[at] as number;
    for (let v = 0; v <= k; v++) {
      if (!((d >> v) & 1)) continue;
      const next = dom.slice();
      next[at] = 1 << v;
      rec(next);
    }
  };
  rec(start ? start.slice() : new Array<number>(cl.w * cl.h).fill(fullDomain(k)));
  return { count: found.length, found, capped };
}

/** Does propagation alone (no guessing) finish the board? */
export function solvesByLines(cl: CClues, k: number): boolean {
  const dom = new Array<number>(cl.w * cl.h).fill(fullDomain(k));
  if (!propagateColor(cl, dom)) return false;
  return dom.every((d) => single(d) >= 0);
}

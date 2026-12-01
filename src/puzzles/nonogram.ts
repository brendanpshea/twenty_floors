/**
 * Nonogram (picture-cross) solver. Pure: no DOM, no randomness. A line is an array of tile marks (0 unknown, 1 filled,
 * 2 crossed) and a clue is the list of run lengths. Three techniques, from cheap to costly:
 *
 *   level 1  overlap logic: each run has a leftmost and a rightmost place (found from the crossed tiles and the runs' order
 *            alone); tiles every place covers are filled, tiles no run can reach are crossed, a line with all its fills is done.
 *   level 2  exact line enumeration: every way to lay out the runs that agrees with the marks; what all of them share is certain.
 *   level 3  contradiction: assume a tile one way, propagate level 2 across the board, and a clash proves the other way.
 *
 * Counting solutions (limited backtracking over level 2) backs the uniqueness check of the generator.
 */

export const U = 0;
export const F = 1;
export const X = 2;

/** Run lengths of a filled/empty line. */
export function runsOf(bits: ArrayLike<boolean>): number[] {
  const out: number[] = [];
  let run = 0;
  for (let i = 0; i < bits.length; i++) {
    if (bits[i]) run++;
    else if (run) {
      out.push(run);
      run = 0;
    }
  }
  if (run) out.push(run);
  return out;
}

/** Row and column clues of a w x h mask (row-major). */
export function cluesOfMask(mask: readonly boolean[], w: number, h: number): { rows: number[][]; cols: number[][] } {
  const rows: number[][] = [];
  const cols: number[][] = [];
  for (let r = 0; r < h; r++) rows.push(runsOf(mask.slice(r * w, r * w + w)));
  for (let c = 0; c < w; c++) cols.push(runsOf(Array.from({ length: h }, (_, r) => mask[r * w + c] === true)));
  return { rows, cols };
}

const sum = (a: readonly number[]): number => a.reduce((x, y) => x + y, 0);

// ---------------------------------------------------------------------------
// Level 1: overlaps
// ---------------------------------------------------------------------------

export interface Spans {
  /** Leftmost start of each run. */
  left: number[];
  /** Rightmost start of each run. */
  right: number[];
}

/** The leftmost and rightmost places of every run, from the crossed tiles alone. Null when the runs cannot fit. */
export function l1Spans(clue: readonly number[], line: readonly number[]): Spans | null {
  const n = line.length;
  const k = clue.length;
  const left: number[] = [];
  let pos = 0;
  for (let i = 0; i < k; i++) {
    const r = clue[i] as number;
    let p = pos;
    while (p + r <= n) {
      let last = -1;
      for (let j = p; j < p + r; j++) if (line[j] === X) last = j;
      if (last < 0) break;
      p = last + 1;
    }
    if (p + r > n) return null;
    left.push(p);
    pos = p + r + 1;
  }
  const right: number[] = new Array<number>(k).fill(0);
  let limit = n;
  for (let i = k - 1; i >= 0; i--) {
    const r = clue[i] as number;
    let p = limit - r;
    while (p >= 0) {
      let first = -1;
      for (let j = p + r - 1; j >= p; j--) if (line[j] === X) first = j;
      if (first < 0) break;
      p = first - r;
    }
    if (p < 0) return null;
    right[i] = p;
    limit = p - 1;
  }
  for (let i = 0; i < k; i++) if ((left[i] as number) > (right[i] as number)) return null;
  return { left, right };
}

/** One pass of overlap logic on a line. Null on a contradiction. */
export function l1Line(clue: readonly number[], line: readonly number[]): number[] | null {
  const n = line.length;
  const out = line.slice();
  const spans = l1Spans(clue, line);
  if (!spans) return null;
  const covered = new Array<boolean>(n).fill(false);
  for (let i = 0; i < clue.length; i++) {
    const r = clue[i] as number;
    const lo = spans.left[i] as number;
    const hi = spans.right[i] as number;
    for (let c = lo; c < hi + r; c++) covered[c] = true;
    for (let c = hi; c < lo + r; c++) {
      if (out[c] === X) return null;
      out[c] = F;
    }
  }
  for (let c = 0; c < n; c++) {
    if (!covered[c]) {
      if (out[c] === F) return null;
      out[c] = X;
    }
  }
  let fills = 0;
  for (const v of out) if (v === F) fills++;
  const need = sum(clue);
  if (fills > need) return null;
  if (fills === need) for (let c = 0; c < n; c++) if (out[c] === U) out[c] = X;
  return out;
}

// ---------------------------------------------------------------------------
// Level 2: exact line enumeration
// ---------------------------------------------------------------------------

export interface LineResult {
  line: number[];
  /** How many layouts agree with the marks. */
  count: number;
}

/** Every layout of the runs that agrees with the marks; what they all share. Null when there is none. */
export function l2Line(clue: readonly number[], line: readonly number[]): LineResult | null {
  const n = line.length;
  const k = clue.length;
  const pf = new Array<number>(n + 1).fill(0);
  const pc = new Array<number>(n + 1).fill(0);
  for (let i = 0; i < n; i++) {
    pf[i + 1] = (pf[i] as number) + (line[i] === F ? 1 : 0);
    pc[i + 1] = (pc[i] as number) + (line[i] === X ? 1 : 0);
  }
  const fillsIn = (a: number, b: number): number => (pf[b] as number) - (pf[a] as number);
  const crossIn = (a: number, b: number): number => (pc[b] as number) - (pc[a] as number);
  const need: number[] = new Array<number>(k + 1).fill(0);
  for (let i = k - 1; i >= 0; i--) need[i] = (need[i + 1] as number) + (clue[i] as number) + (i < k - 1 ? 1 : 0);
  const filledCount = new Array<number>(n).fill(0);
  const starts: number[] = new Array<number>(k).fill(0);
  let total = 0;
  const dfs = (i: number, gapStart: number): void => {
    if (i === k) {
      if (fillsIn(gapStart, n) > 0) return;
      total++;
      for (let j = 0; j < k; j++) {
        const s = starts[j] as number;
        const e = s + (clue[j] as number);
        for (let c = s; c < e; c++) filledCount[c] = (filledCount[c] as number) + 1;
      }
      return;
    }
    const r = clue[i] as number;
    const lo = gapStart + (i > 0 ? 1 : 0);
    const hi = n - (need[i] as number);
    for (let p = lo; p <= hi; p++) {
      if (fillsIn(gapStart, p) > 0) break;
      if (crossIn(p, p + r) > 0) continue;
      starts[i] = p;
      dfs(i + 1, p + r);
    }
  };
  dfs(0, 0);
  if (total === 0) return null;
  const out = line.slice();
  for (let c = 0; c < n; c++) {
    const v = filledCount[c] as number;
    if (v === total) out[c] = F;
    else if (v === 0) out[c] = X;
  }
  return { line: out, count: total };
}

// ---------------------------------------------------------------------------
// Whole-board propagation
// ---------------------------------------------------------------------------

export interface Clues {
  w: number;
  h: number;
  rows: readonly (readonly number[])[];
  cols: readonly (readonly number[])[];
}

function rowOf(cells: readonly number[], w: number, r: number): number[] {
  return cells.slice(r * w, r * w + w);
}
function colOf(cells: readonly number[], w: number, h: number, c: number): number[] {
  const out: number[] = [];
  for (let r = 0; r < h; r++) out.push(cells[r * w + c] as number);
  return out;
}

/**
 * Run the line technique over every line until nothing changes. Mutates `cells`. False on a contradiction.
 * `level` 1 uses overlap logic, 2 uses exact enumeration.
 */
export function propagate(cl: Clues, cells: number[], level: 1 | 2): boolean {
  const { w, h } = cl;
  const dirty = new Array<boolean>(h + w).fill(true);
  let guard = 0;
  for (;;) {
    const idx = dirty.indexOf(true);
    if (idx < 0) return true;
    if (++guard > 20000) return true;
    dirty[idx] = false;
    const isRow = idx < h;
    const i = isRow ? idx : idx - h;
    const line = isRow ? rowOf(cells, w, i) : colOf(cells, w, h, i);
    const clue = (isRow ? cl.rows[i] : cl.cols[i]) as readonly number[];
    let next: number[] | null;
    if (level === 1) next = l1Line(clue, line);
    else next = l2Line(clue, line)?.line ?? null;
    if (!next) return false;
    for (let j = 0; j < next.length; j++) {
      if (next[j] === line[j]) continue;
      if (isRow) {
        cells[i * w + j] = next[j] as number;
        dirty[h + j] = true;
      } else {
        cells[j * w + i] = next[j] as number;
        dirty[j] = true;
      }
    }
  }
}

export const isComplete = (cells: readonly number[]): boolean => cells.every((c) => c !== U);

/** Cells to try, cheapest first: those on the lines with the fewest unknowns. */
function probeOrder(cl: Clues, cells: readonly number[]): number[] {
  const { w, h } = cl;
  const rowU = new Array<number>(h).fill(0);
  const colU = new Array<number>(w).fill(0);
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === U) {
      rowU[Math.floor(i / w)] = (rowU[Math.floor(i / w)] as number) + 1;
      colU[i % w] = (colU[i % w] as number) + 1;
    }
  }
  const list: number[] = [];
  for (let i = 0; i < cells.length; i++) if (cells[i] === U) list.push(i);
  return list.sort((a, b) => Math.min(rowU[Math.floor(a / w)] as number, colU[a % w] as number) - Math.min(rowU[Math.floor(b / w)] as number, colU[b % w] as number) || a - b);
}

/** Level 3 on a board already at a level 2 fixed point: the first cell a what-if proves, and its value. */
export function probe(cl: Clues, cells: readonly number[]): { cell: number; value: 1 | 2 } | null {
  for (const i of probeOrder(cl, cells)) {
    for (const v of [F, X] as const) {
      const trial = cells.slice();
      trial[i] = v;
      if (!propagate(cl, trial, 2)) return { cell: i, value: v === F ? 2 : 1 };
    }
  }
  return null;
}

export interface Rating {
  /** 0: stuck even with what-ifs (needs a search); else the deepest technique used. */
  level: 0 | 1 | 2 | 3;
  cells: number[];
  solved: boolean;
}

/** The solver's verdict: the least technique level that finishes the board, and the board where it got to. */
export function rate(cl: Clues): Rating {
  const cells = new Array<number>(cl.w * cl.h).fill(U);
  if (!propagate(cl, cells, 1)) return { level: 0, cells, solved: false };
  if (isComplete(cells)) return { level: 1, cells, solved: true };
  if (!propagate(cl, cells, 2)) return { level: 0, cells, solved: false };
  if (isComplete(cells)) return { level: 2, cells, solved: true };
  for (;;) {
    const p = probe(cl, cells);
    if (!p) return { level: 0, cells, solved: false };
    cells[p.cell] = p.value;
    if (!propagate(cl, cells, 2)) return { level: 0, cells, solved: false };
    if (isComplete(cells)) return { level: 3, cells, solved: true };
  }
}

export interface SolutionCount {
  /** 0, 1 or 2 (2 means "two or more"). */
  count: number;
  /** Up to two solutions found. */
  found: number[][];
  /** The node budget ran out before the answer was certain. */
  capped: boolean;
}

/** Count solutions up to two by backtracking over level 2 propagation. */
export function countSolutions(cl: Clues, start?: readonly number[], budget = 6000): SolutionCount {
  const found: number[][] = [];
  let nodes = 0;
  let capped = false;
  const rec = (cells: number[]): void => {
    if (found.length >= 2 || capped) return;
    if (++nodes > budget) {
      capped = true;
      return;
    }
    if (!propagate(cl, cells, 2)) return;
    const at = probeOrder(cl, cells)[0];
    if (at === undefined) {
      found.push(cells.slice());
      return;
    }
    for (const v of [F, X]) {
      const next = cells.slice();
      next[at] = v;
      rec(next);
    }
  };
  rec(start ? start.slice() : new Array<number>(cl.w * cl.h).fill(U));
  return { count: found.length, found, capped };
}

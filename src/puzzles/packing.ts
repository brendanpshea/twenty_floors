/**
 * Strongbox Packing rules and solver: polyomino shapes, turning and flipping, placement, and an exact-cover search that fills a box
 * with a set of pieces. Pure: no randomness, no DOM. The generator and game state are in strongbox.ts.
 *
 * A piece is a list of [row, col] cells. A placement turns it (flip left to right first, then `rot` quarter turns clockwise), moves the
 * top-left corner of the turned shape's bounding box to (r, c). Pieces of the same shape are interchangeable to the solver, so it
 * counts and returns distinct fillings, not relabellings.
 */
import type { StrongboxPlacement } from './types';

export type Cell = readonly [number, number];
export type Rot = 0 | 1 | 2 | 3;

const byRowCol = (a: Cell, b: Cell): number => a[0] - b[0] || a[1] - b[1];

/** Shift so the smallest row and column are 0, and sort row-major. */
export function normalise(cells: readonly Cell[]): [number, number][] {
  let r0 = Infinity;
  let c0 = Infinity;
  for (const [r, c] of cells) {
    if (r < r0) r0 = r;
    if (c < c0) c0 = c;
  }
  return cells.map(([r, c]) => [r - r0, c - c0] as [number, number]).sort(byRowCol);
}

/** The shape after an optional flip (left to right) and `rot` quarter turns clockwise, normalised. */
export function turned(cells: readonly Cell[], rot: number, flip: boolean): [number, number][] {
  let out: [number, number][] = cells.map(([r, c]) => [r, flip ? -c : c] as [number, number]);
  for (let i = 0; i < ((rot % 4) + 4) % 4; i++) out = out.map(([r, c]) => [c, -r] as [number, number]);
  return normalise(out);
}

export const shapeKey = (cells: readonly Cell[]): string => cells.map(([r, c]) => `${r},${c}`).join(';');

export interface Orientation {
  rot: Rot;
  flip: boolean;
  cells: [number, number][];
  key: string;
  w: number;
  h: number;
}

/** The distinct orientations of a shape (4 turns, and with `flips` their mirror images), each with the first (flip, rot) that makes it. */
export function orientations(cells: readonly Cell[], flips: boolean): Orientation[] {
  const seen = new Set<string>();
  const out: Orientation[] = [];
  for (const flip of flips ? [false, true] : [false]) {
    for (const rot of [0, 1, 2, 3] as const) {
      const cs = turned(cells, rot, flip);
      const key = shapeKey(cs);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ rot, flip, cells: cs, key, w: Math.max(...cs.map((p) => p[1])) + 1, h: Math.max(...cs.map((p) => p[0])) + 1 });
    }
  }
  return out;
}

/** The same key for every orientation of a shape (turning only, or turning and flipping): what makes two pieces "the same piece". */
export function classKey(cells: readonly Cell[], flips: boolean): string {
  let best = '';
  for (const o of orientations(cells, flips)) if (best === '' || o.key < best) best = o.key;
  return best;
}

/** Board cell indices of a placement, or null when it leaves the box. */
export function placementCells(base: readonly Cell[], w: number, h: number, p: Pick<StrongboxPlacement, 'r' | 'c' | 'rot' | 'flip'>): number[] | null {
  const out: number[] = [];
  for (const [dr, dc] of turned(base, p.rot, p.flip)) {
    const r = p.r + dr;
    const c = p.c + dc;
    if (r < 0 || c < 0 || r >= h || c >= w) return null;
    out.push(r * w + c);
  }
  return out;
}

/** Plain names of the free polyominoes (flips allowed), by their class key. */
const NAMES: [number[][], string][] = [
  [[[0, 0], [1, 0], [2, 0]], 'short bar'],
  [[[0, 0], [1, 0], [1, 1]], 'corner'],
  [[[0, 0], [1, 0], [2, 0], [3, 0]], 'bar'],
  [[[0, 0], [0, 1], [1, 0], [1, 1]], 'square'],
  [[[0, 0], [0, 1], [0, 2], [1, 1]], 'T-shaped'],
  [[[0, 1], [0, 2], [1, 0], [1, 1]], 'S-shaped'],
  [[[0, 0], [1, 0], [2, 0], [2, 1]], 'L-shaped'],
  [[[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]], 'long bar'],
  [[[0, 0], [1, 0], [2, 0], [3, 0], [3, 1]], 'big L'],
  [[[0, 0], [0, 1], [0, 2], [1, 1], [2, 1]], 'big T'],
  [[[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]], 'plus'],
  [[[0, 0], [0, 2], [1, 0], [1, 1], [1, 2]], 'U-shaped'],
  [[[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]], 'V-shaped'],
  [[[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]], 'W-shaped'],
  [[[0, 0], [0, 1], [1, 1], [2, 1], [2, 2]], 'Z-shaped'],
  [[[0, 1], [0, 2], [1, 0], [1, 1], [2, 1]], 'F-shaped'],
  [[[0, 1], [1, 1], [2, 0], [2, 1], [3, 0]], 'N-shaped'],
  [[[0, 0], [0, 1], [1, 0], [1, 1], [2, 0]], 'P-shaped'],
  [[[0, 1], [1, 0], [1, 1], [2, 1], [3, 1]], 'Y-shaped'],
];
/** One representative of every free polyomino of 3, 4 and 5 cells, with its plain name. */
export const FREE_SHAPES: readonly { cells: [number, number][]; name: string }[] = NAMES.map(([cells, name]) => ({ cells: normalise(cells as unknown as Cell[]), name }));
const NAME_BY_KEY = new Map<string, string>(NAMES.map(([cells, name]) => [classKey(cells as unknown as Cell[], true), name]));

/** Plain name of a shape ("L-shaped", "plus", "square"); mirror images share a name. */
export function shapeName(cells: readonly Cell[]): string {
  return NAME_BY_KEY.get(classKey(cells, true)) ?? `${cells.length}-cell piece`;
}

// ---------------------------------------------------------------------------
// Solver
// ---------------------------------------------------------------------------

export interface PackShape {
  cells: readonly Cell[];
}

export interface PackOptions {
  /** Search nodes before giving up. */
  budget: number;
  /** Stop once this many distinct fillings are found. */
  limit: number;
  /** Shuffle the order candidate placements are tried in (a varied first filling). */
  shuffle?: <T>(items: T[]) => T[];
}

export interface PackResult {
  /** 'solved': at least one filling was found. 'unsolvable': the search finished and there is none. 'unknown': the budget ran out first. */
  status: 'solved' | 'unsolvable' | 'unknown';
  /** Fillings, each a placement for every piece not yet in the box. */
  solutions: StrongboxPlacement[][];
  nodes: number;
  /** Nodes spent when the first filling was found. */
  firstNodes: number;
  /** The whole search finished (so `solutions.length` is exact). */
  complete: boolean;
}

interface Cand {
  cls: number;
  rot: Rot;
  flip: boolean;
  r: number;
  c: number;
  cells: number[];
  lo: number;
  hi: number;
}

const bit = (i: number): number => (i < 30 ? 1 << i : 1 << (i - 30));

/**
 * Find fillings of the empty cells of a w x h box by the pieces not yet placed (`placed[i]` null). Exact cover by backtracking: the
 * empty cell with the fewest ways to be covered (among the first few in reading order) is covered next, every empty region must stay
 * at least as big as the smallest piece left, and identical pieces are tried once.
 */
export function solvePacking(w: number, h: number, pieces: readonly PackShape[], flips: boolean, placed: readonly (StrongboxPlacement | null)[], opts: PackOptions): PackResult {
  const n = w * h;
  const occ = new Uint8Array(n);
  let occLo = 0;
  let occHi = 0;
  const mark = (i: number): void => {
    occ[i] = 1;
    if (i < 30) occLo |= 1 << i;
    else occHi |= 1 << (i - 30);
  };
  let emptyTotal = n;
  for (let i = 0; i < pieces.length; i++) {
    const p = placed[i];
    if (!p) continue;
    const cells = placementCells((pieces[i] as PackShape).cells, w, h, p);
    if (!cells) return { status: 'unsolvable', solutions: [], nodes: 0, firstNodes: 0, complete: true };
    for (const c of cells) {
      if (occ[c]) return { status: 'unsolvable', solutions: [], nodes: 0, firstNodes: 0, complete: true };
      mark(c);
      emptyTotal--;
    }
  }
  // Classes of the pieces still to place.
  const clsOf = new Map<string, number>();
  const clsPieces: number[][] = [];
  const clsRep: Cell[][] = [];
  let need = 0;
  for (let i = 0; i < pieces.length; i++) {
    if (placed[i]) continue;
    const cells = (pieces[i] as PackShape).cells;
    need += cells.length;
    const key = classKey(cells, flips);
    let k = clsOf.get(key);
    if (k === undefined) {
      k = clsPieces.length;
      clsOf.set(key, k);
      clsPieces.push([]);
      clsRep.push(cells.map((c) => [c[0], c[1]] as [number, number]));
    }
    (clsPieces[k] as number[]).push(i);
  }
  if (need !== emptyTotal) return { status: 'unsolvable', solutions: [], nodes: 0, firstNodes: 0, complete: true };
  if (need === 0) return { status: 'solved', solutions: [[]], nodes: 0, firstNodes: 0, complete: true };
  const remaining = clsPieces.map((p) => p.length);
  const minSize = Math.min(...clsRep.map((c) => c.length));
  // Every placement that fits the empty cells, indexed by the cells it covers.
  const cands: Cand[] = [];
  const cover: number[][] = Array.from({ length: n }, () => []);
  clsRep.forEach((rep, cls) => {
    for (const o of orientations(rep, flips)) {
      for (let r = 0; r + o.h <= h; r++) {
        for (let c = 0; c + o.w <= w; c++) {
          const cells = o.cells.map(([dr, dc]) => (r + dr) * w + c + dc);
          if (cells.some((x) => occ[x])) continue;
          let lo = 0;
          let hi = 0;
          for (const x of cells) {
            if (x < 30) lo |= bit(x);
            else hi |= bit(x);
          }
          const id = cands.length;
          cands.push({ cls, rot: o.rot, flip: o.flip, r, c, cells, lo, hi });
          for (const x of cells) (cover[x] as number[]).push(id);
        }
      }
    }
  });

  if (opts.shuffle) for (const list of cover) opts.shuffle(list);
  const solutions: StrongboxPlacement[][] = [];
  const stack: number[] = [];
  let nodes = 0;
  let firstNodes = 0;
  let aborted = false;
  let stopped = false;
  const seen = new Uint8Array(n);
  const queue = new Int32Array(n);

  /** Does every empty region still have room for a piece? */
  function regionsOk(): boolean {
    seen.fill(0);
    for (let s = 0; s < n; s++) {
      if (occ[s] || seen[s]) continue;
      let size = 0;
      let head = 0;
      let tail = 0;
      queue[tail++] = s;
      seen[s] = 1;
      while (head < tail) {
        const x = queue[head++] as number;
        size++;
        const r = Math.floor(x / w);
        const c = x - r * w;
        if (r > 0 && !occ[x - w] && !seen[x - w]) { seen[x - w] = 1; queue[tail++] = x - w; }
        if (r < h - 1 && !occ[x + w] && !seen[x + w]) { seen[x + w] = 1; queue[tail++] = x + w; }
        if (c > 0 && !occ[x - 1] && !seen[x - 1]) { seen[x - 1] = 1; queue[tail++] = x - 1; }
        if (c < w - 1 && !occ[x + 1] && !seen[x + 1]) { seen[x + 1] = 1; queue[tail++] = x + 1; }
      }
      if (size < minSize) return false;
    }
    return true;
  }

  const free = (cd: Cand): boolean => (occLo & cd.lo) === 0 && (occHi & cd.hi) === 0;

  function record(): void {
    const next = clsPieces.map(() => 0);
    const out: StrongboxPlacement[] = [];
    for (const id of stack) {
      const cd = cands[id] as Cand;
      const piece = (clsPieces[cd.cls] as number[])[next[cd.cls] as number] as number;
      next[cd.cls] = (next[cd.cls] as number) + 1;
      out.push({ piece, r: cd.r, c: cd.c, rot: cd.rot, flip: cd.flip });
    }
    out.sort((a, b) => a.piece - b.piece);
    solutions.push(out);
    if (solutions.length === 1) firstNodes = nodes;
    if (solutions.length >= opts.limit) stopped = true;
  }

  function search(left: number): void {
    if (stopped || aborted) return;
    if (++nodes > opts.budget) {
      aborted = true;
      return;
    }
    if (left === 0) {
      record();
      return;
    }
    if (!regionsOk()) return;
    // The most constrained of the first few empty cells.
    let bestCell = -1;
    let bestCount = Infinity;
    let seenEmpty = 0;
    for (let i = 0; i < n && seenEmpty < 6; i++) {
      if (occ[i]) continue;
      seenEmpty++;
      let count = 0;
      for (const id of cover[i] as number[]) {
        const cd = cands[id] as Cand;
        if ((remaining[cd.cls] as number) > 0 && free(cd)) count++;
      }
      if (count < bestCount) {
        bestCount = count;
        bestCell = i;
        if (count === 0) return;
      }
    }
    for (const id of cover[bestCell] as number[]) {
      const cd = cands[id] as Cand;
      if ((remaining[cd.cls] as number) === 0 || !free(cd)) continue;
      for (const x of cd.cells) occ[x] = 1;
      occLo |= cd.lo;
      occHi |= cd.hi;
      remaining[cd.cls] = (remaining[cd.cls] as number) - 1;
      stack.push(id);
      search(left - cd.cells.length);
      stack.pop();
      remaining[cd.cls] = (remaining[cd.cls] as number) + 1;
      occLo &= ~cd.lo;
      occHi &= ~cd.hi;
      for (const x of cd.cells) occ[x] = 0;
      if (stopped || aborted) return;
    }
  }

  search(need);
  const complete = !aborted && !stopped;
  const status = solutions.length ? 'solved' : complete ? 'unsolvable' : 'unknown';
  return { status, solutions, nodes, firstNodes, complete };
}

/** The cells a placement covers, as a set, for overlap and win checks on a state. */
export function coveredBy(shapes: readonly PackShape[], w: number, h: number, placed: readonly (StrongboxPlacement | null)[]): Int16Array {
  const grid = new Int16Array(w * h).fill(-1);
  placed.forEach((p, i) => {
    if (!p) return;
    const cells = placementCells((shapes[i] as PackShape).cells, w, h, p);
    if (cells) for (const x of cells) grid[x] = i;
  });
  return grid;
}

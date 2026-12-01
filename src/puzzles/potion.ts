/**
 * Potion Drop: the pure rules engine and solver (no DOM, no randomness).
 *
 * A flask is POTION_W columns wide and `h` rows tall; row 0 is the top. A cell holds 0 (empty), a potion half (colour 1..5) or a
 * curse mote (MOTE + colour). Motes never fall. A capsule is two halves; it is dropped in a column with one of four rotations and
 * falls as a unit until one half rests on something. Then, as in Dr. Mario, any line of four or more cells of one colour (motes and
 * halves alike, horizontal or vertical) clears, loose halves fall straight down one by one, and the board is checked again: chains.
 */

export const POTION_W = 6;
/** Added to a colour to make a curse mote. */
export const MOTE = 8;
export const POTION_COLOURS = 5;
export const POTION_COLOUR_NAMES = ['red', 'blue', 'green', 'gold', 'purple'] as const;

export type Capsule = readonly [number, number];
/** x: the leftmost column; rot 0 flat (A left, B right), 1 upright (A on top), 2 flat reversed (B left), 3 upright reversed (B on top). */
export interface Drop {
  x: number;
  rot: 0 | 1 | 2 | 3;
}

export const colourOf = (v: number): number => v & 7;
export const isMote = (v: number): boolean => v >= MOTE;

/** Columns a rotation covers: 2 when flat, 1 when upright. */
export const spanOf = (rot: number): number => (rot % 2 === 0 ? 2 : 1);
/** Legal x range for a rotation. */
export const maxX = (rot: number): number => POTION_W - spanOf(rot);

export interface DropStep {
  /** Cells cleared in this step, as flask indices at the moment they cleared. */
  cleared: number[];
  /** Their values (mote or half) for drawing the pop. */
  values: number[];
}
export interface DropResult {
  cells: Uint8Array;
  /** Curse motes removed by this drop. */
  motesCleared: number;
  /** Clear steps in a row (0 when nothing cleared). */
  chain: number;
  /** Where the two halves of the capsule first came to rest (flask indices): A's cell then B's. */
  landed: [number, number];
  steps: DropStep[];
}

/** Row of the first occupied cell of a column (h when the column is empty). */
function topOf(cells: ArrayLike<number>, h: number, c: number): number {
  for (let r = 0; r < h; r++) if (cells[r * POTION_W + c] !== 0) return r;
  return h;
}

/** Where a capsule's halves rest, or null when it does not fit (the column is full). Cells as [A, B] flask indices. */
export function landing(cells: ArrayLike<number>, h: number, d: Drop): [number, number] | null {
  if (d.rot < 0 || d.rot > 3 || d.x < 0 || d.x > maxX(d.rot)) return null;
  if (d.rot % 2 === 1) {
    const bottom = topOf(cells, h, d.x) - 1;
    if (bottom < 1) return null;
    const top = (bottom - 1) * POTION_W + d.x;
    const low = bottom * POTION_W + d.x;
    return d.rot === 1 ? [top, low] : [low, top];
  }
  const row = Math.min(topOf(cells, h, d.x), topOf(cells, h, d.x + 1)) - 1;
  if (row < 0) return null;
  const left = row * POTION_W + d.x;
  return d.rot === 0 ? [left, left + 1] : [left + 1, left];
}

/** Mark every cell in a line of four or more of one colour; returns the marked indices. */
function findClears(cells: ArrayLike<number>, h: number): number[] {
  const out: number[] = [];
  const mark = new Uint8Array(POTION_W * h);
  for (let r = 0; r < h; r++) {
    let c = 0;
    while (c < POTION_W) {
      const v = cells[r * POTION_W + c] as number;
      let e = c + 1;
      if (v !== 0) while (e < POTION_W && colourOf(cells[r * POTION_W + e] as number) === colourOf(v) && cells[r * POTION_W + e] !== 0) e++;
      if (v !== 0 && e - c >= 4) for (let k = c; k < e; k++) mark[r * POTION_W + k] = 1;
      c = e;
    }
  }
  for (let c = 0; c < POTION_W; c++) {
    let r = 0;
    while (r < h) {
      const v = cells[r * POTION_W + c] as number;
      let e = r + 1;
      if (v !== 0) while (e < h && cells[e * POTION_W + c] !== 0 && colourOf(cells[e * POTION_W + c] as number) === colourOf(v)) e++;
      if (v !== 0 && e - r >= 4) for (let k = r; k < e; k++) mark[k * POTION_W + c] = 1;
      r = e;
    }
  }
  for (let i = 0; i < mark.length; i++) if (mark[i]) out.push(i);
  return out;
}

/** Every loose half falls straight down until it rests on the floor, a mote or another half. Returns whether anything moved. */
function gravity(cells: Uint8Array, h: number): boolean {
  let moved = false;
  for (let c = 0; c < POTION_W; c++) {
    let free = h - 1;
    for (let r = h - 1; r >= 0; r--) {
      const v = cells[r * POTION_W + c] as number;
      if (v === 0) continue;
      if (isMote(v)) {
        free = r - 1;
        continue;
      }
      if (free !== r) {
        cells[free * POTION_W + c] = v;
        cells[r * POTION_W + c] = 0;
        moved = true;
      }
      free--;
    }
  }
  return moved;
}

/** Clear, fall, repeat until the flask is still. */
export function settle(cells: Uint8Array, h: number, steps?: DropStep[]): { chain: number; motes: number } {
  let chain = 0;
  let motes = 0;
  for (let guard = 0; guard < 200; guard++) {
    const hit = findClears(cells, h);
    if (hit.length) {
      chain++;
      if (steps) steps.push({ cleared: hit, values: hit.map((i) => cells[i] as number) });
      for (const i of hit) {
        if (isMote(cells[i] as number)) motes++;
        cells[i] = 0;
      }
    }
    const moved = gravity(cells, h);
    if (!hit.length && !moved) break;
  }
  return { chain, motes };
}

/** Drop a capsule (halves a, b, colours 1..5). Null when the drop is illegal. Pure: the input is not changed. */
export function dropCapsule(cells: ArrayLike<number>, h: number, cap: Capsule, d: Drop, trace = false): DropResult | null {
  const at = landing(cells, h, d);
  if (!at) return null;
  const next = Uint8Array.from(cells as ArrayLike<number>);
  next[at[0]] = cap[0];
  next[at[1]] = cap[1];
  const steps: DropStep[] = [];
  const { chain, motes } = settle(next, h, trace ? steps : undefined);
  return { cells: next, motesCleared: motes, chain, landed: at, steps };
}

export const motesLeft = (cells: ArrayLike<number>): number => {
  let n = 0;
  for (let i = 0; i < cells.length; i++) if ((cells[i] as number) >= MOTE) n++;
  return n;
};

/** Every distinct placement of a capsule (x and rotation), in a fixed order; flipping an identical capsule is not a new placement. */
export function placements(cap: Capsule): Drop[] {
  const out: Drop[] = [];
  const same = cap[0] === cap[1];
  for (const rot of [0, 2, 1, 3] as const) {
    if (same && rot >= 2) continue;
    for (let x = 0; x <= maxX(rot); x++) out.push({ x, rot });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Solver
// ---------------------------------------------------------------------------

export interface SolveResult {
  /** 'solved' with a plan, 'unsolvable' (proved), or 'unknown' (the node budget ran out). */
  status: 'solved' | 'unsolvable' | 'unknown';
  plan: Drop[];
  /** Search nodes expanded. */
  nodes: number;
  /** Placements tried at the first level that led to a solved board (how forgiving the first move is), when measured. */
  firstChoices?: number;
}

/** How promising a board is: the lines of 2+ cells of one colour that hold a mote, squared. Higher is nearer a clear. */
function promise(cells: ArrayLike<number>, h: number): number {
  let score = 0;
  const run = (idx: (k: number) => number, n: number): void => {
    let k = 0;
    while (k < n) {
      const v = cells[idx(k)] as number;
      let e = k + 1;
      let mote = isMote(v);
      if (v !== 0) {
        while (e < n && (cells[idx(e)] as number) !== 0 && colourOf(cells[idx(e)] as number) === colourOf(v)) {
          if (isMote(cells[idx(e)] as number)) mote = true;
          e++;
        }
        if (mote && e - k >= 2) score += (e - k) * (e - k);
      }
      k = e;
    }
  };
  for (let r = 0; r < h; r++) run((k) => r * POTION_W + k, POTION_W);
  for (let c = 0; c < POTION_W; c++) run((k) => k * POTION_W + c, h);
  return score;
}

/** Is there enough potion left, by colour, to clear the colours that still have motes? */
function enough(cells: ArrayLike<number>, queue: readonly Capsule[], from: number): boolean {
  const motes = new Int32Array(8);
  const halves = new Int32Array(8);
  for (let i = 0; i < cells.length; i++) {
    const v = cells[i] as number;
    if (v === 0) continue;
    if (isMote(v)) motes[colourOf(v)]!++;
    else halves[colourOf(v)]!++;
  }
  for (let q = from; q < queue.length; q++) {
    halves[(queue[q] as Capsule)[0]]!++;
    halves[(queue[q] as Capsule)[1]]!++;
  }
  let colours = 0;
  for (let c = 1; c <= POTION_COLOURS; c++) {
    const m = motes[c] as number;
    const hv = halves[c] as number;
    if (!m) continue;
    colours++;
    if (m + hv < 4 || hv < 1) return false;
  }
  return colours <= 2 * (queue.length - from);
}

export interface SolveOptions {
  /** Most search nodes to expand (default 4000). */
  budget?: number;
  /** Forbid chains: a drop that clears twice in a row is not allowed (to ask whether a board needs one). */
  noChains?: boolean;
}

/**
 * Depth-first search over (column x rotation) for each capsule of the queue in order, with a memo of boards already shown to fail,
 * a per-colour supply check and a nearest-to-a-clear first ordering. A returned plan is a proof of solvability.
 */
export function solvePotion(cells0: ArrayLike<number>, h: number, queue: readonly Capsule[], from = 0, opts: SolveOptions = {}): SolveResult {
  const budget = opts.budget ?? 4000;
  let nodes = 0;
  const failed = new Set<string>();
  let out = false;
  const key = (cells: Uint8Array, q: number): string => `${q}:${String.fromCharCode(...cells)}`;

  const go = (cells: Uint8Array, q: number, plan: Drop[]): boolean => {
    if (motesLeft(cells) === 0) return true;
    if (q >= queue.length || !enough(cells, queue, q)) return false;
    const k = key(cells, q);
    if (failed.has(k)) return false;
    if (nodes >= budget) {
      out = true;
      return false;
    }
    nodes++;
    const cap = queue[q] as Capsule;
    const kids: { d: Drop; r: DropResult; s: number }[] = [];
    const seen = new Set<string>();
    for (const d of placements(cap)) {
      const r = dropCapsule(cells, h, cap, d);
      if (!r) continue;
      if (opts.noChains && r.chain > 1) continue;
      const rk = String.fromCharCode(...r.cells);
      if (seen.has(rk)) continue;
      seen.add(rk);
      kids.push({ d, r, s: -motesLeft(r.cells) * 1000 + promise(r.cells, h) });
    }
    kids.sort((a, b) => b.s - a.s);
    for (const kid of kids) {
      plan.push(kid.d);
      if (go(kid.r.cells, q + 1, plan)) return true;
      plan.pop();
      if (out) return false;
    }
    if (!out) failed.add(k);
    return false;
  };

  const plan: Drop[] = [];
  const ok = go(Uint8Array.from(cells0), from, plan);
  if (ok) return { status: 'solved', plan, nodes };
  return { status: out ? 'unknown' : 'unsolvable', plan: [], nodes };
}

/** Play a plan on a board; returns the final board, or null when a drop is illegal. Also the longest chain met on the way. */
export function playPlan(cells0: ArrayLike<number>, h: number, queue: readonly Capsule[], plan: readonly Drop[], from = 0): { cells: Uint8Array; maxChain: number } | null {
  let cells: Uint8Array = Uint8Array.from(cells0);
  let maxChain = 0;
  for (let i = 0; i < plan.length; i++) {
    const cap = queue[from + i];
    if (!cap) return null;
    const r = dropCapsule(cells, h, cap, plan[i] as Drop);
    if (!r) return null;
    cells = r.cells;
    maxChain = Math.max(maxChain, r.chain);
  }
  return { cells, maxChain };
}

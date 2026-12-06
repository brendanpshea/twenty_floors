/**
 * Strongbox Packing: generator, game state, mistakes, undo and hints on top of the rules and solver in packing.ts.
 *
 * Every box is cut from its own shape: pieces are grown one after another from the top-left empty cell (regions that no piece could
 * fill are refused, and from the middle levels no two pieces are the same shape), a few are left in the box as anchors, and the
 * solver counts the ways the rest can fill it. Fewer ways, a bigger box and bigger pieces make a harder lock. The cut itself is a
 * filling, so a box is never offered unsolvable.
 */
import type { Rng } from '../core/rng';
import { FREE_SHAPES, classKey, coveredBy, normalise, orientations, placementCells, shapeName, solvePacking, turned } from './packing';
import type { Cell } from './packing';
import type { StrongboxInstance, StrongboxMove, StrongboxPiece, StrongboxPlacement, StrongboxState } from './types';

/** What the 12 looks of a tray piece are called (art: src/ui/puzzles/strongboxArt.ts, same order). */
export const STRONGBOX_LOOKS = ['gold coins', 'ruby', 'emerald', 'sapphire', 'amethyst', 'oak', 'leather', 'silver', 'jade', 'pearl', 'copper', 'rose quartz'] as const;
/** Painted items a fixed piece can be: [icon file, what the hint calls it]. */
export const STRONGBOX_ANCHORS: readonly (readonly [string, string])[] = [
  ['longsword', 'sword'],
  ['shield_heater', 'shield'],
  ['helm_great', 'helm'],
  ['light_crossbow', 'crossbow'],
  ['greaves', 'greaves'],
  ['quiver', 'quiver'],
];

export interface StrongboxLevel {
  w: number;
  h: number;
  /** Piece sizes the cut may use, with their weights. */
  sizes: readonly (readonly [number, number])[];
  flips: boolean;
  anchors: number;
  /** No two pieces of the same shape. */
  distinct: boolean;
  /** The wanted number of distinct fillings of the rest: at least `min`, at most `max`. */
  min: number;
  max: number;
}

/** The box, pieces, flips, anchors and solution-count band by difficulty 1..10. */
export const STRONGBOX_LEVELS: readonly StrongboxLevel[] = [
  { w: 5, h: 4, sizes: [[3, 3], [4, 2]], flips: false, anchors: 3, distinct: false, min: 2, max: Infinity },
  { w: 5, h: 5, sizes: [[4, 3], [5, 2]], flips: false, anchors: 2, distinct: false, min: 4, max: Infinity },
  { w: 6, h: 5, sizes: [[4, 2], [5, 3]], flips: false, anchors: 2, distinct: false, min: 3, max: Infinity },
  { w: 6, h: 5, sizes: [[4, 2], [5, 3]], flips: true, anchors: 2, distinct: false, min: 3, max: Infinity },
  { w: 6, h: 6, sizes: [[4, 2], [5, 3]], flips: true, anchors: 2, distinct: true, min: 2, max: Infinity },
  { w: 6, h: 6, sizes: [[4, 2], [5, 3]], flips: true, anchors: 1, distinct: true, min: 1, max: 24 },
  { w: 6, h: 7, sizes: [[4, 1], [5, 3]], flips: true, anchors: 1, distinct: true, min: 1, max: 16 },
  { w: 6, h: 8, sizes: [[4, 1], [5, 3]], flips: true, anchors: 1, distinct: true, min: 1, max: 10 },
  { w: 6, h: 9, sizes: [[3, 1], [4, 1], [5, 4]], flips: true, anchors: 1, distinct: true, min: 1, max: 8 },
  { w: 6, h: 10, sizes: [[3, 1], [4, 2], [5, 4]], flips: true, anchors: 0, distinct: true, min: 1, max: 12 },
];

const clampLevel = (d: number): number => Math.max(1, Math.min(10, d));
export const strongboxLevel = (difficulty: number): StrongboxLevel => STRONGBOX_LEVELS[clampLevel(difficulty) - 1] as StrongboxLevel;

/** Seconds a good player needs: more pieces to place, flips and a big box take longer; between 1.5 and 4 minutes. */
export function strongboxPar(freePieces: number, flips: boolean, cells: number): number {
  return Math.round(Math.max(90, Math.min(240, 62 + freePieces * 11 + (flips ? 18 : 0) + (cells >= 42 ? 18 : 0))));
}

/** Node budgets: counting fillings while generating, noticing a mistake while playing, and a hint. */
const GEN_BUDGET = 4000;
const GEN_BUDGET_BIG = 1200;
const PLAY_BUDGET = 6000;
const HINT_BUDGET = 60000;
/** Search nodes one generation may spend over all its attempts. */
const TOTAL_BUDGET = 6500;

// ---------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------

/** Can n cells be split into pieces of the allowed sizes? (n = 0: yes.) */
function representable(n: number, sizes: readonly number[]): boolean {
  const ok = new Array<boolean>(n + 1).fill(false);
  ok[0] = true;
  for (let i = 1; i <= n; i++) for (const s of sizes) if (i >= s && ok[i - s]) ok[i] = true;
  return ok[n] as boolean;
}

interface Cut {
  /** Each piece's cells as board indices. */
  pieces: number[][];
}

/** A shape that is plainly too easy or dull for the level: long straight bars from the middle levels. */
function badShape(cells: readonly Cell[], level: number): boolean {
  const rows = new Set(cells.map((c) => c[0])).size;
  const cols = new Set(cells.map((c) => c[1])).size;
  const bar = (rows === 1 || cols === 1) && cells.length >= 4;
  return bar && level >= 5 && level <= 8;
}

/** Grow a seeded random tiling of the box. Null when this attempt dead-ends. */
function cut(rng: Rng, lv: StrongboxLevel, level: number): Cut | null {
  const { w, h } = lv;
  const n = w * h;
  const sizeList = lv.sizes.map((s) => s[0]);
  const owner = new Int16Array(n).fill(-1);
  const pieces: number[][] = [];
  const usedClass = new Set<string>();
  let filled = 0;
  const neighbours = (i: number): number[] => {
    const r = Math.floor(i / w);
    const c = i % w;
    const out: number[] = [];
    if (r > 0) out.push(i - w);
    if (c > 0) out.push(i - 1);
    if (c < w - 1) out.push(i + 1);
    if (r < h - 1) out.push(i + w);
    return out;
  };
  /** Empty regions all fill-able by the allowed sizes? */
  const regionsOk = (): boolean => {
    const seen = new Uint8Array(n);
    for (let s = 0; s < n; s++) {
      if (owner[s] !== -1 || seen[s]) continue;
      let size = 0;
      const todo = [s];
      seen[s] = 1;
      while (todo.length) {
        const x = todo.pop() as number;
        size++;
        for (const y of neighbours(x)) if (owner[y] === -1 && !seen[y]) {
          seen[y] = 1;
          todo.push(y);
        }
      }
      if (!representable(size, sizeList)) return false;
    }
    return true;
  };
  let steps = 0;
  /** Cover the rest of the box, one piece at a time from the first empty cell; a dead end takes the last piece back and tries another. */
  const fill = (): boolean => {
    if (filled === n) return true;
    if (++steps > 250) return false;
    const start = owner.findIndex((o) => o === -1);
    const left = n - filled;
    const tried = new Set<string>();
    for (let tries = 0; tries < 14; tries++) {
      const fits = lv.sizes.filter(([s]) => s <= left && representable(left - s, sizeList));
      if (!fits.length) return false;
      const size = rng.weighted(fits.map((f) => f[0]), fits.map((f) => f[1]));
      const cells = [start];
      const inPiece = new Set(cells);
      while (cells.length < size) {
        const frontier: number[] = [];
        for (const x of cells) for (const y of neighbours(x)) if (owner[y] === -1 && !inPiece.has(y)) frontier.push(y);
        if (!frontier.length) break;
        const y = rng.pick(frontier);
        cells.push(y);
        inPiece.add(y);
      }
      if (cells.length !== size) continue;
      const tag = cells.slice().sort((a, b) => a - b).join(',');
      if (tried.has(tag)) continue;
      tried.add(tag);
      const shape = normalise(cells.map((i) => [Math.floor(i / w), i % w] as Cell));
      if (badShape(shape, level)) continue;
      const key = classKey(shape, lv.flips);
      if (lv.distinct && usedClass.has(key)) continue;
      const id = pieces.length;
      for (const x of cells) owner[x] = id;
      if (!regionsOk()) {
        for (const x of cells) owner[x] = -1;
        continue;
      }
      usedClass.add(key);
      pieces.push(cells);
      filled += cells.length;
      if (fill()) return true;
      filled -= cells.length;
      pieces.pop();
      usedClass.delete(key);
      for (const x of cells) owner[x] = -1;
      if (steps > 250) return false;
    }
    return false;
  };
  return fill() ? { pieces } : null;
}

/**
 * A different way to cut a big box: draw a set of different shapes that adds up to the box, then let the solver find how they tile it
 * (candidates tried in a shuffled order, so every seed tiles differently). Null when this set does not tile within the budget.
 */
function cutBySet(rng: Rng, lv: StrongboxLevel, level: number): Cut | null {
  const { w, h } = lv;
  const n = w * h;
  const sizeList = lv.sizes.map((s) => s[0]);
  const pool = new Map<number, number[]>();
  FREE_SHAPES.forEach((f, i) => {
    if (badShape(f.cells, level)) return;
    pool.set(f.cells.length, [...(pool.get(f.cells.length) ?? []), i]);
  });
  const used = new Map<number, number>();
  const chosen: number[] = [];
  let left = n;
  while (left > 0) {
    const fits = lv.sizes.filter(([s]) => s <= left && representable(left - s, sizeList) && (used.get(s) ?? 0) < (pool.get(s)?.length ?? 0));
    if (!fits.length) return null;
    const size = rng.weighted(fits.map((f) => f[0]), fits.map((f) => f[1]));
    used.set(size, (used.get(size) ?? 0) + 1);
    left -= size;
  }
  for (const [size, count] of used) chosen.push(...rng.shuffle((pool.get(size) as number[]).slice()).slice(0, count));
  const shapes = chosen.map((i) => ({ cells: (FREE_SHAPES[i] as { cells: [number, number][] }).cells }));
  const res = solvePacking(w, h, shapes, true, shapes.map(() => null), { budget: 1500, limit: 1, shuffle: (a) => rng.shuffle(a) });
  const sol = res.solutions[0];
  if (!sol) return null;
  return { pieces: sol.map((p) => placementCells((shapes[p.piece] as { cells: [number, number][] }).cells, w, h, p) as number[]) };
}

/** Pick anchor pieces that sit far apart (the first at random). */
function pickAnchors(rng: Rng, pieces: number[][], w: number, wanted: number): number[] {
  // At least three pieces always stay free; a cut with few pieces gets fewer anchors rather than none.
  const count = Math.min(wanted, pieces.length - 3);
  if (count <= 0) return [];
  const centre = pieces.map((p) => {
    let r = 0;
    let c = 0;
    for (const i of p) {
      r += Math.floor(i / w);
      c += i % w;
    }
    return [r / p.length, c / p.length] as const;
  });
  const chosen = [rng.int(0, pieces.length - 1)];
  while (chosen.length < count) {
    let best = -1;
    let bestD = -1;
    for (let i = 0; i < pieces.length; i++) {
      if (chosen.includes(i)) continue;
      const ci = centre[i] as readonly [number, number];
      const d = Math.min(...chosen.map((j) => (ci[0] - (centre[j] as readonly [number, number])[0]) ** 2 + (ci[1] - (centre[j] as readonly [number, number])[1]) ** 2)) + rng.range(0, 1.5);
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    chosen.push(best);
  }
  return chosen;
}

interface Built {
  inst: StrongboxInstance;
  count: number;
  exact: boolean;
  nodes: number;
}

/** One attempt: a cut, its anchors, the stored solution, and the solver's count of fillings. */
function build(seed: number, difficulty: number, rng: Rng, lv: StrongboxLevel): Built | null {
  const { w, h } = lv;
  const c = lv.distinct && w * h >= 54 ? (cutBySet(rng, lv, difficulty) ?? cut(rng, lv, difficulty)) : cut(rng, lv, difficulty);
  if (!c) return null;
  const anchorSet = new Set(pickAnchors(rng, c.pieces, w, lv.anchors));
  const looks = rng.shuffle(Array.from({ length: STRONGBOX_LOOKS.length }, (_, i) => i));
  const anchorArt = rng.shuffle(STRONGBOX_ANCHORS.map((a) => a));
  let lookAt = 0;
  let anchorAt = 0;
  const order = rng.shuffle(c.pieces.map((_, i) => i));
  const pieces: StrongboxPiece[] = [];
  const solution: StrongboxPlacement[] = [];
  for (const k of order) {
    const idxs = c.pieces[k] as number[];
    const solved = normalise(idxs.map((i) => [Math.floor(i / w), i % w] as Cell));
    const top = Math.min(...idxs.map((i) => Math.floor(i / w)));
    const left = Math.min(...idxs.map((i) => i % w));
    const fixed = anchorSet.has(k);
    // The tray shows the piece turned at random (and flipped, when flips are allowed), so a piece is rarely already the right way up.
    const rot = fixed ? 0 : rng.int(0, 3);
    const flip = fixed ? false : lv.flips && rng.chance(0.5);
    const base = turned(solved, rot, flip);
    // The placement that turns the tray shape back into the cut shape.
    const want = solved.map(([r2, c2]) => `${r2},${c2}`).join(';');
    const back = orientations(base, lv.flips).find((o) => o.cells.map(([r2, c2]) => `${r2},${c2}`).join(';') === want);
    if (!back) return null;
    const art = fixed ? (anchorArt[anchorAt++ % anchorArt.length] as readonly [string, string]) : null;
    pieces.push({
      cells: base,
      shape: shapeName(solved),
      fixed,
      look: art ? art[1] : (STRONGBOX_LOOKS[looks[lookAt % looks.length] as number] as string),
      art: art ? art[0] : (looks[lookAt++ % looks.length] as number),
    });
    solution.push({ piece: pieces.length - 1, r: top, c: left, rot: back.rot, flip: back.flip });
  }
  const placed = pieces.map((p, i) => (p.fixed ? (solution[i] as StrongboxPlacement) : null));
  const res = solvePacking(w, h, pieces, lv.flips, placed, { budget: w * h >= 48 ? GEN_BUDGET_BIG : GEN_BUDGET, limit: lv.max === Infinity ? lv.min : lv.max + 1 });
  if (res.status === 'unsolvable') return null; // cannot happen: the cut is a filling
  const count = res.solutions.length || 1;
  const free = pieces.filter((p) => !p.fixed).length;
  const inst: StrongboxInstance = {
    kind: 'strongbox',
    seed,
    difficulty,
    title: 'Strongbox Lock',
    instruction: lv.flips
      ? 'Pack every treasure into the strongbox so it is exactly full. Turn or flip the pieces to fit.'
      : 'Pack every treasure into the strongbox so it is exactly full. Turn the pieces to fit.',
    parSeconds: strongboxPar(free, lv.flips, w * h),
    mistakeAllowance: 1,
    data: { w, h, pieces, flips: lv.flips, solutions: count, exact: res.complete, effort: res.firstNodes || res.nodes },
    solution,
  };
  return { inst, count, exact: res.complete, nodes: res.nodes };
}

/** How far a count is outside the level's band (0 = inside). An unfinished count is a lower bound: it can only fail a maximum if it is already above it. */
function bandMiss(lv: StrongboxLevel, count: number, exact: boolean): number {
  if (count < lv.min) return lv.min - count;
  if (count > lv.max) return count - lv.max;
  void exact;
  return 0;
}

export function generateStrongbox(seed: number, difficulty: number, rng: Rng): StrongboxInstance {
  const lv = strongboxLevel(difficulty);
  let best: Built | null = null;
  let bestMiss = Infinity;
  let bestAny: Built | null = null;
  let spent = 0;
  for (let attempt = 0; attempt < 40 && spent < TOTAL_BUDGET; attempt++) {
    const b = build(seed, difficulty, rng, lv);
    if (!b) {
      spent += 800;
      continue;
    }
    spent += b.nodes;
    bestAny = bestAny ?? b;
    const miss = bandMiss(lv, b.count, b.exact);
    if (miss < bestMiss) {
      best = b;
      bestMiss = miss;
    }
    if (miss === 0) break;
    if (attempt >= 10 && best) break;
  }
  const chosen = best ?? bestAny;
  if (chosen) return chosen.inst;
  return fallback(seed, difficulty, lv);
}

/** A plain box of horizontal bars: used only when random cutting failed (it should not). */
function fallback(seed: number, difficulty: number, lv: StrongboxLevel): StrongboxInstance {
  const { w, h } = lv;
  const pieces: StrongboxPiece[] = [];
  const solution: StrongboxPlacement[] = [];
  for (let r = 0; r < h; r++) {
    pieces.push({ cells: normalise(Array.from({ length: w }, (_, c) => [0, c] as Cell)), shape: 'bar', fixed: false, look: STRONGBOX_LOOKS[r % 12] as string, art: r % 12 });
    solution.push({ piece: r, r, c: 0, rot: 0, flip: false });
  }
  return {
    kind: 'strongbox',
    seed,
    difficulty,
    title: 'Strongbox Lock',
    instruction: 'Pack every treasure into the strongbox so it is exactly full.',
    parSeconds: strongboxPar(h, lv.flips, w * h),
    mistakeAllowance: 1,
    data: { w, h, pieces, flips: lv.flips, solutions: 1, exact: true, effort: 1 },
    solution,
  };
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export function startStrongbox(inst: StrongboxInstance): StrongboxState {
  const placed = inst.data.pieces.map((p, i) => (p.fixed ? { ...(inst.solution[i] as StrongboxPlacement) } : null));
  return {
    kind: 'strongbox',
    inst,
    placed,
    order: [],
    mistakes: 0,
    moves: 0,
    solved: false,
    plan: inst.solution.filter((_, i) => !inst.data.pieces[i]?.fixed).map((p) => ({ ...p })),
    dead: false,
    history: [],
  };
}

/** The board cells a placement of this piece would cover, or null when it leaves the box. */
export function cellsFor(inst: StrongboxInstance, p: Pick<StrongboxPlacement, 'piece' | 'r' | 'c' | 'rot' | 'flip'>): number[] | null {
  const piece = inst.data.pieces[p.piece];
  return piece ? placementCells(piece.cells, inst.data.w, inst.data.h, p) : null;
}

/** Who holds each board cell now (piece index, or -1 empty). */
export function boxGrid(state: StrongboxState): Int16Array {
  return coveredBy(state.inst.data.pieces, state.inst.data.w, state.inst.data.h, state.placed);
}

/** Can the piece go here (inside the box, on empty cells apart from where it lies now)? */
export function canPlace(state: StrongboxState, p: StrongboxPlacement): boolean {
  const piece = state.inst.data.pieces[p.piece];
  if (!piece || piece.fixed || state.solved) return false;
  if (!state.inst.data.flips && p.flip) return false;
  const cells = cellsFor(state.inst, p);
  if (!cells) return false;
  const grid = boxGrid(state);
  return cells.every((i) => grid[i] === -1 || grid[i] === p.piece);
}

const samePlacement = (a: StrongboxPlacement, b: StrongboxPlacement): boolean => a.piece === b.piece && a.r === b.r && a.c === b.c && a.rot === b.rot && a.flip === b.flip;

/** Two placements that cover the same cells (a symmetric piece turned differently) count as the same. */
function sameCells(inst: StrongboxInstance, a: StrongboxPlacement, b: StrongboxPlacement): boolean {
  if (a.piece !== b.piece) return false;
  const x = cellsFor(inst, a);
  const y = cellsFor(inst, b);
  return !!x && !!y && x.length === y.length && x.every((v) => y.includes(v));
}

function snapshot(s: StrongboxState): StrongboxState['history'][number] {
  return { placed: s.placed, order: s.order, plan: s.plan, dead: s.dead };
}

/** Solve from a set of placements (pieces not yet placed fill the rest). */
function solveFrom(inst: StrongboxInstance, placed: (StrongboxPlacement | null)[], budget: number) {
  return solvePacking(inst.data.w, inst.data.h, inst.data.pieces, inst.data.flips, placed, { budget, limit: 1 });
}

/**
 * Put a piece in the box (moving it when it is already there), take one out, or take the last change back. Nothing here is ever a
 * mistake. The solver still tracks whether the box can be finished (`dead`, `plan`), but only the Stuck? hint tells the player.
 */
export function applyStrongbox(state: StrongboxState, move: StrongboxMove): StrongboxState {
  if (state.solved) return state;
  const { inst } = state;
  if (move.type === 'undo') {
    const snap = state.history[state.history.length - 1];
    if (!snap) return state;
    return { ...state, placed: snap.placed, order: snap.order, plan: snap.plan, dead: snap.dead, history: state.history.slice(0, -1) };
  }
  const piece = inst.data.pieces[move.piece];
  if (!piece || piece.fixed) return state;
  const snap = snapshot(state);
  if (move.type === 'unpack') {
    if (!state.placed[move.piece]) return state;
    const placed = state.placed.slice();
    placed[move.piece] = null;
    const base = { ...state, placed, order: state.order.filter((i) => i !== move.piece), moves: state.moves + 1, history: [...state.history, snap] };
    if (!state.dead) {
      // The filling that was planned still works with a piece fewer in the box: it is just that piece's turn again.
      const plan = state.plan ? [...state.plan, state.placed[move.piece] as StrongboxPlacement] : null;
      return { ...base, plan };
    }
    const s = solveFrom(inst, placed, PLAY_BUDGET);
    if (s.status === 'solved') return { ...base, dead: false, plan: s.solutions[0] as StrongboxPlacement[] };
    if (s.status === 'unsolvable') return { ...base, plan: null, dead: true };
    return { ...base, dead: false, plan: null };
  }
  const p: StrongboxPlacement = { piece: move.piece, r: move.r, c: move.c, rot: move.rot, flip: move.flip };
  if (!canPlace(state, p)) return state;
  const prev = state.placed[move.piece];
  if (prev && samePlacement(prev, p)) return state;
  const placed = state.placed.slice();
  placed[move.piece] = p;
  const order = [...state.order.filter((i) => i !== move.piece), move.piece];
  const base = { ...state, placed, order, moves: state.moves + 1, history: [...state.history, snap] };
  const left = placed.some((q, i) => !q && !inst.data.pieces[i]?.fixed);
  if (!left) return { ...base, solved: true, plan: [], dead: false };
  if (state.dead) {
    // Moving a piece while the box is already unsolvable: look again.
    const s = solveFrom(inst, placed, PLAY_BUDGET);
    if (s.status === 'solved') return { ...base, dead: false, plan: s.solutions[0] as StrongboxPlacement[] };
    return { ...base, plan: null, dead: s.status === 'unsolvable' };
  }
  // A placement the plan already had (or the same cells) keeps the plan.
  const stillPlanned = state.plan?.find((q) => q.piece === move.piece);
  if (stillPlanned && (samePlacement(stillPlanned, p) || sameCells(inst, stillPlanned, p))) {
    return { ...base, plan: (state.plan as StrongboxPlacement[]).filter((q) => q.piece !== move.piece) };
  }
  const s = solveFrom(inst, placed, PLAY_BUDGET);
  if (s.status === 'solved') return { ...base, plan: s.solutions[0] as StrongboxPlacement[] };
  // A placement that leaves no way to finish is no mistake: the lock keeps track (dead) for hints, and says nothing.
  if (s.status === 'unsolvable') return { ...base, plan: null, dead: true };
  return { ...base, plan: null };
}

/** The placements that finish the box from here (re-solved when the stored plan is gone); null when it cannot be done or is not known. */
export function planFrom(state: StrongboxState, budget = HINT_BUDGET): StrongboxPlacement[] | null {
  if (state.solved) return [];
  if (state.dead) return null;
  if (state.plan) return state.plan;
  const s = solveFrom(state.inst, state.placed, budget);
  return s.status === 'solved' ? (s.solutions[0] as StrongboxPlacement[]) : null;
}

/** Pieces still in the tray. */
export const trayOf = (state: StrongboxState): number[] => state.inst.data.pieces.map((_, i) => i).filter((i) => !state.placed[i] && !state.inst.data.pieces[i]?.fixed);

/**
 * The next step: a placement on a winning path (the plan's piece that covers the first empty cell, reading order), or, when the pieces
 * in the box cannot all stay, taking one out (the latest one whose removal lets the box be solved, else the latest). Null when solved.
 */
export function hintStrongbox(state: StrongboxState): StrongboxMove | null {
  if (state.solved) return null;
  const { inst } = state;
  const takeOut = (): StrongboxMove | null => {
    for (let k = state.order.length - 1; k >= 0; k--) {
      const piece = state.order[k] as number;
      const without = state.placed.slice();
      without[piece] = null;
      if (solveFrom(inst, without, HINT_BUDGET).status === 'solved') return { type: 'unpack', piece };
    }
    const last = state.order[state.order.length - 1];
    return last === undefined ? null : { type: 'unpack', piece: last };
  };
  if (state.dead) return takeOut();
  const plan = planFrom(state);
  if (!plan) return takeOut();
  const grid = boxGrid(state);
  const first = Array.from(grid).findIndex((v) => v === -1);
  const pick = plan.find((q) => cellsFor(inst, q)?.includes(first)) ?? plan[0];
  if (!pick) return null;
  return { type: 'pack', piece: pick.piece, r: pick.r, c: pick.c, rot: pick.rot, flip: pick.flip };
}

/** A full move list from the start that fills the box. */
export function solveStrongbox(inst: StrongboxInstance): StrongboxMove[] {
  return inst.solution.filter((p) => !inst.data.pieces[p.piece]?.fixed).map((p) => ({ type: 'pack' as const, piece: p.piece, r: p.r, c: p.c, rot: p.rot, flip: p.flip }));
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** Where a placement lies in the box, in words: "top-left corner", "bottom edge", "middle". */
export function whereInBox(inst: StrongboxInstance, p: StrongboxPlacement): string {
  const cells = cellsFor(inst, p) ?? [];
  if (!cells.length) return 'box';
  const { w, h } = inst.data;
  let cx = 0;
  let cy = 0;
  for (const i of cells) {
    cx += (i % w) + 0.5;
    cy += Math.floor(i / w) + 0.5;
  }
  cx /= cells.length * w;
  cy /= cells.length * h;
  const col = cx < 1 / 3 ? 'left' : cx > 2 / 3 ? 'right' : '';
  const row = cy < 1 / 3 ? 'top' : cy > 2 / 3 ? 'bottom' : '';
  if (row && col) return `${row}-${col} corner`;
  if (row) return `${row} edge`;
  if (col) return `${col} edge`;
  return 'middle';
}

const TURNS = ['', 'turned once', 'turned twice', 'turned three times'] as const;

/** How to get the placed shape from the tray's: "flipped over, then turned once". */
export function turnWords(p: Pick<StrongboxPlacement, 'rot' | 'flip'>): string {
  const turn = TURNS[p.rot] as string;
  if (p.flip && turn) return `flipped over, then ${turn}`;
  if (p.flip) return 'flipped over';
  return turn || 'just as it lies';
}

/** "The L-shaped piece" when the shape is unique among the pieces still to place, else "The ruby L-shaped piece". */
export function pieceName(state: StrongboxState, piece: number): string {
  const p = state.inst.data.pieces[piece];
  if (!p) return 'The piece';
  const same = state.inst.data.pieces.filter((q, i) => !q.fixed && !state.placed[i] && q.shape === p.shape).length;
  return same > 1 || state.placed[piece] ? `The ${p.look} ${p.shape} piece` : `The ${p.shape} piece`;
}

/** The words of a hint. */
export function describeStrongboxHint(state: StrongboxState, move: StrongboxMove): string {
  if (move.type === 'undo') return 'Press Undo to take the last piece back.';
  if (move.type === 'unpack') {
    const p = state.inst.data.pieces[move.piece];
    return `These pieces cannot all fit together. Take the ${p?.look ?? ''} ${p?.shape ?? ''} piece out of the box.`.replace(/\s+/g, ' ');
  }
  const p: StrongboxPlacement = { piece: move.piece, r: move.r, c: move.c, rot: move.rot, flip: move.flip };
  return `${pieceName(state, move.piece)} fits in the ${whereInBox(state.inst, p)}, ${turnWords(p)}.`;
}

// ---------------------------------------------------------------------------
// Stuck? hints: escalating help that costs time, not mistakes
// ---------------------------------------------------------------------------

/** Seconds added to the graded clock by the 1st, 2nd and 3rd (and later) Stuck? press in one situation. Par is 90 to 240 s, gold allows twice that. */
export const STUCK_PENALTY: readonly [number, number, number] = [10, 20, 30];
/** Seconds the box must stay unsolvable before an early level (difficulty 1 to 3) offers a free vague nudge. */
export const AUTO_NUDGE_SECONDS = 30;
/** Highest difficulty that gets the free nudge. */
export const AUTO_NUDGE_MAX_DIFFICULTY = 3;

/** One answer to a Stuck? press. */
export interface StuckHint {
  /** 1 vague region, 2 the piece, 3 the step itself. */
  tier: 1 | 2 | 3;
  /** Seconds this press adds to the graded time. */
  penalty: number;
  text: string;
  /** The step: for tier 2 the piece to point at, for tier 3 the move to make. Null when there is nothing to say. */
  move: StrongboxMove;
  /** True when the box cannot be finished as it stands (the hint is about a wrong piece). */
  wrong: boolean;
}

/** What the box looks like now: the same key means the same situation, so repeated presses escalate. */
export function boardKey(state: StrongboxState): string {
  return state.placed.map((p) => (p ? `${p.r},${p.c},${p.rot},${p.flip ? 1 : 0}` : '-')).join('|');
}

/** The penalty for the nth press (1-based) in one situation. */
export const stuckPenalty = (press: number): number => STUCK_PENALTY[Math.max(0, Math.min(STUCK_PENALTY.length - 1, press - 1))] as number;

/** Where cells lie in the box, vaguely: "top left", "top", "middle", "bottom right". */
export function areaWords(inst: StrongboxInstance, cells: readonly number[]): string {
  if (!cells.length) return 'middle';
  const { w, h } = inst.data;
  let cx = 0;
  let cy = 0;
  for (const i of cells) {
    cx += (i % w) + 0.5;
    cy += Math.floor(i / w) + 0.5;
  }
  cx /= cells.length * w;
  cy /= cells.length * h;
  const col = cx < 1 / 3 ? 'left' : cx > 2 / 3 ? 'right' : '';
  const row = cy < 1 / 3 ? 'top' : cy > 2 / 3 ? 'bottom' : '';
  return [row, col].filter(Boolean).join(' ') || 'middle';
}

/** The step the solver would take next: taking out the wrong piece (box dead) or the next piece to place. Null when solved. */
function stuckStep(state: StrongboxState): { move: StrongboxMove; wrong: boolean } | null {
  const move = hintStrongbox(state);
  if (!move || move.type === 'undo') return null;
  return { move, wrong: move.type === 'unpack' };
}

/** The vague line only (tier 1): used by the Stuck? button and, free, by the early automatic nudge. Null when there is nothing to say. */
export function vagueStuckLine(state: StrongboxState): string | null {
  const step = stuckStep(state);
  if (!step) return null;
  const m = step.move;
  if (m.type === 'unpack') {
    const pl = state.placed[m.piece];
    const area = areaWords(state.inst, pl ? (cellsFor(state.inst, pl) ?? []) : []);
    return `Something near the ${area} is wrong.`;
  }
  if (m.type === 'pack') {
    const area = areaWords(state.inst, cellsFor(state.inst, m) ?? []);
    return `The next piece goes near the ${area}.`;
  }
  return null;
}

/** The Stuck? hint for the nth press (1-based) in this situation. */
export function stuckHint(state: StrongboxState, press: number): StuckHint | null {
  const step = stuckStep(state);
  if (!step) return null;
  const tier = (Math.max(1, Math.min(3, press)) as 1 | 2 | 3);
  const { move, wrong } = step;
  const penalty = stuckPenalty(press);
  if (tier === 1) return { tier, penalty, move, wrong, text: vagueStuckLine(state) as string };
  if (tier === 2) {
    const text = move.type === 'unpack' ? `${pieceName(state, move.piece)} is the one to take out.` : move.type === 'pack' ? `Try ${pieceName(state, move.piece).replace(/^The/, 'the')} next.` : '';
    return { tier, penalty, move, wrong, text };
  }
  return { tier, penalty, move, wrong, text: describeStrongboxHint(state, move) };
}

/** Should the free early nudge show? Only on difficulty 1 to 3, after the box has been unsolvable for AUTO_NUDGE_SECONDS in one go, once per such stretch. */
export function autoNudgeDue(difficulty: number, deadSince: number | null, now: number, shown: boolean): boolean {
  return difficulty <= AUTO_NUDGE_MAX_DIFFICULTY && !shown && deadSince !== null && now - deadSince >= AUTO_NUDGE_SECONDS;
}

/**
 * Potion Drop: generator, game state, mistakes, undo and hints on top of the rules and solver in potion.ts.
 *
 * Every board is built from "groups" of curse motes that a planned capsule clears (three in a line and a half to finish it, a pair
 * and a double-colour capsule, two stacks one flat capsule finishes, a chain), then the planned capsules are shuffled together with
 * slack capsules and the real solver proves the whole queue can be won. A board is never offered unless the solver found a way.
 */
import type { Rng } from '../core/rng';
import { MOTE, POTION_COLOUR_NAMES, POTION_W, colourOf, dropCapsule, landing, maxX, motesLeft, playPlan, solvePotion, spanOf } from './potion';
import type { Capsule, Drop } from './potion';
import type { PotionDropInstance, PotionDropMove, PotionDropState } from './types';

/** Flask height, motes, colours and spare capsules by difficulty 1..10. */
export const POTION_HEIGHTS = [10, 10, 10, 11, 11, 12, 12, 13, 13, 13] as const;
export const POTION_MOTES = [2, 3, 4, 5, 6, 6, 7, 8, 9, 10] as const;
export const POTION_COLOURS_BY_LEVEL = [3, 3, 3, 3, 4, 4, 4, 4, 4, 4] as const;
export const POTION_SLACK = [5, 4, 4, 3, 3, 2, 2, 1, 1, 0] as const;
/** From this difficulty a chain is part of every board. */
export const POTION_CHAIN_FROM = 8;

const clampLevel = (d: number): number => Math.max(1, Math.min(10, d));

/** Seconds a good player needs: more motes and a chain take longer; between 1.5 and 4 minutes. */
export function potionDropPar(motes: number, chain: boolean, queue: number): number {
  return Math.round(Math.max(90, Math.min(240, 70 + motes * 10 + (chain ? 30 : 0) + Math.max(0, queue - 5) * 2)));
}

// ---------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------

type GroupKind = 'col3' | 'row3' | 'pair' | 'double' | 'chain';

interface Group {
  kind: GroupKind;
}

const cellIdx = (r: number, c: number): number => r * POTION_W + c;

/** Put a rigid shape (cells as [row offset, col, colour]) into the flask where it comes to rest when dropped; false when it does not fit. */
function dropShape(cells: Uint8Array, h: number, shape: [number, number, number][], x0: number): boolean {
  const minTop = 3; // keep three rows clear above every stack so a capsule always has room
  const shifted = shape.map(([dr, c, v]) => [dr, c + x0, v] as [number, number, number]);
  if (shifted.some(([, c]) => c < 0 || c >= POTION_W)) return false;
  let top = 0;
  while (true) {
    const next = top + 1;
    const blocked = shifted.some(([dr, c]) => {
      const r = next + dr;
      return r >= h || cells[cellIdx(r, c)] !== 0;
    });
    if (blocked) break;
    top = next;
  }
  if (shifted.some(([dr, c]) => cells[cellIdx(top + dr, c)] !== 0)) return false;
  if (top < minTop) return false;
  for (const [dr, c, v] of shifted) cells[cellIdx(top + dr, c)] = v;
  return true;
}

/** Does a mote of this colour already touch (orthogonally) a cell of the board that is the same colour? */
function touchesSame(cells: Uint8Array, h: number, idxs: number[], colour: number): boolean {
  for (const i of idxs) {
    const r = Math.floor(i / POTION_W);
    const c = i % POTION_W;
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const rr = r + dr;
      const cc = c + dc;
      if (rr < 0 || rr >= h || cc < 0 || cc >= POTION_W) continue;
      const j = cellIdx(rr, cc);
      if (!idxs.includes(j) && cells[j] !== 0 && colourOf(cells[j] as number) === colour) return true;
    }
  }
  return false;
}

/** Where to put a group `width` columns wide: often on top of what is already there (stacks make the order of the queue matter). */
function pickX(rng: Rng, cells: Uint8Array, h: number, width: number, stackBias: number): number {
  const limit = POTION_W - width;
  if (!rng.chance(stackBias)) return rng.int(0, limit);
  const heightOf = (c: number): number => {
    for (let r = 0; r < h; r++) if (cells[cellIdx(r, c)] !== 0) return h - r;
    return 0;
  };
  let best: number[] = [];
  let top = -1;
  for (let x = 0; x <= limit; x++) {
    let m = 0;
    for (let k = 0; k < width; k++) m = Math.max(m, heightOf(x + k));
    if (m > top) {
      top = m;
      best = [x];
    } else if (m === top) best.push(x);
  }
  return rng.pick(best);
}

/** Is there room beside a horizontal run of motes (on `row`, columns x..x+len-1) for `need` half-cells that all rest on something? */
function pocketBeside(cells: Uint8Array, h: number, row: number, x: number, len: number, need: number): boolean {
  const open = (c: number): boolean => c >= 0 && c < POTION_W && cells[cellIdx(row, c)] === 0 && (row === h - 1 || cells[cellIdx(row + 1, c)] !== 0);
  const right = Array.from({ length: need }, (_, k) => x + len + k);
  const left = Array.from({ length: need }, (_, k) => x - 1 - k);
  return right.every(open) || left.every(open);
}

/** The row and leftmost column of the motes just placed (a horizontal shape). */
function rowSpan(cells: Uint8Array, before: Uint8Array): { row: number; x: number } {
  const fresh = newest(before, cells);
  const first = fresh[0] as number;
  return { row: Math.floor(first / POTION_W), x: Math.min(...fresh.map((i) => i % POTION_W)) };
}

interface Planned {
  cells: Uint8Array;
  capsules: Capsule[];
  motes: number;
  hasChain: boolean;
}

function newest(before: Uint8Array, after: Uint8Array): number[] {
  const out: number[] = [];
  for (let i = 0; i < after.length; i++) if (after[i] !== before[i]) out.push(i);
  return out;
}

/** Lay out the groups on an empty flask. Null when a group would not fit or two groups clash. */
function plan(rng: Rng, h: number, colours: number, groups: Group[], decoyColour: boolean, stackBias: number, splitPairs: boolean): Planned | null {
  const cells = new Uint8Array(POTION_W * h);
  const capsules: Capsule[] = [];
  let motes = 0;
  let hasChain = false;
  // Colours rotate through the board so neighbours differ.
  const order = rng.shuffle(Array.from({ length: colours }, (_, i) => i + 1));
  let turn = 0;
  const nextColour = (): number => order[turn++ % order.length] as number;
  const decoy = (not: number): number => {
    const pool: number[] = [];
    for (let c = 1; c <= colours; c++) if (c !== not) pool.push(c);
    if (decoyColour) pool.push(5, 5);
    return rng.pick(pool);
  };
  for (const g of groups) {
    let placed = false;
    const split = splitPairs && rng.chance(0.6);
    for (let attempt = 0; attempt < 16 && !placed; attempt++) {
      const before = Uint8Array.from(cells);
      const capsulesBefore = capsules.length;
      const X = nextColour();
      let ok = false;
      switch (g.kind) {
        case 'col3': {
          ok = dropShape(cells, h, [[0, 0, MOTE + X], [1, 0, MOTE + X], [2, 0, MOTE + X]], pickX(rng, cells, h, 1, stackBias));
          if (ok) capsules.push(rng.chance(0.5) ? [decoy(X), X] : [X, decoy(X)]);
          break;
        }
        case 'row3': {
          ok = dropShape(cells, h, [[0, 0, MOTE + X], [0, 1, MOTE + X], [0, 2, MOTE + X]], pickX(rng, cells, h, 3, stackBias));
          if (ok) {
            const at = rowSpan(cells, before);
            ok = pocketBeside(cells, h, at.row, at.x, 3, 1);
          }
          if (ok) capsules.push(rng.chance(0.5) ? [decoy(X), X] : [X, decoy(X)]);
          break;
        }
        case 'pair': {
          if (rng.chance(0.5)) ok = dropShape(cells, h, [[0, 0, MOTE + X], [1, 0, MOTE + X]], pickX(rng, cells, h, 1, stackBias));
          else {
            ok = dropShape(cells, h, [[0, 0, MOTE + X], [0, 1, MOTE + X]], pickX(rng, cells, h, 2, stackBias));
            if (ok) {
              const at = rowSpan(cells, before);
              ok = pocketBeside(cells, h, at.row, at.x, 2, 2);
            }
          }
          // Later boards ask for the pair from two different capsules, each leaving its other half behind.
          if (ok && split) {
            capsules.push(rng.chance(0.5) ? [decoy(X), X] : [X, decoy(X)]);
            capsules.push(rng.chance(0.5) ? [decoy(X), X] : [X, decoy(X)]);
          } else if (ok) capsules.push([X, X]);
          break;
        }
        case 'double': {
          let Y = nextColour();
          if (Y === X) Y = (X % colours) + 1;
          ok = dropShape(
            cells,
            h,
            [[0, 0, MOTE + X], [1, 0, MOTE + X], [2, 0, MOTE + X], [0, 1, MOTE + Y], [1, 1, MOTE + Y], [2, 1, MOTE + Y]],
            pickX(rng, cells, h, 2, stackBias),
          );
          if (ok) capsules.push([X, Y]);
          break;
        }
        case 'chain': {
          // X stack on the floor in column c; Y motes on the floor beside it; a Y-over-X capsule dropped upright finishes both.
          let Y = nextColour();
          if (Y === X) Y = (X % colours) + 1;
          const left = rng.chance(0.5);
          const c = left ? rng.int(3, POTION_W - 1) : rng.int(0, 2);
          const dir = left ? -1 : 1;
          const shape: [number, number, number][] = [
            [h - 3, c, MOTE + X],
            [h - 2, c, MOTE + X],
            [h - 1, c, MOTE + X],
            [h - 1, c + dir, MOTE + Y],
            [h - 1, c + 2 * dir, MOTE + Y],
            [h - 1, c + 3 * dir, MOTE + Y],
          ];
          ok = shape.every(([r, cc]) => cells[cellIdx(r, cc)] === 0);
          if (ok) {
            for (const [r, cc, v] of shape) cells[cellIdx(r, cc)] = v;
            capsules.push([Y, X]);
            hasChain = true;
          }
          break;
        }
      }
      if (!ok) {
        cells.set(before);
        continue;
      }
      // No new mote may touch a same-coloured mote of another group, and nothing may clear on its own.
      const fresh = newest(before, cells);
      const clash = fresh.some((i) => touchesSame(cells, h, fresh.filter((j) => colourOf(cells[j] as number) === colourOf(cells[i] as number)), colourOf(cells[i] as number)));
      if (clash || findLine(cells, h)) {
        cells.set(before);
        capsules.length = capsulesBefore;
        if (g.kind === 'chain') hasChain = false;
        continue;
      }
      motes += fresh.length;
      placed = true;
    }
    if (!placed) return null;
  }
  return { cells, capsules, motes, hasChain };
}

/** Is there a line of four on the board already? */
function findLine(cells: Uint8Array, h: number): boolean {
  const same = (a: number, b: number): boolean => a !== 0 && b !== 0 && colourOf(a) === colourOf(b);
  for (let r = 0; r < h; r++) {
    for (let c = 0; c + 3 < POTION_W; c++) {
      const v = cells[cellIdx(r, c)] as number;
      if (same(v, cells[cellIdx(r, c + 1)] as number) && same(v, cells[cellIdx(r, c + 2)] as number) && same(v, cells[cellIdx(r, c + 3)] as number)) return true;
    }
  }
  for (let c = 0; c < POTION_W; c++) {
    for (let r = 0; r + 3 < h; r++) {
      const v = cells[cellIdx(r, c)] as number;
      if (same(v, cells[cellIdx(r + 1, c)] as number) && same(v, cells[cellIdx(r + 2, c)] as number) && same(v, cells[cellIdx(r + 3, c)] as number)) return true;
    }
  }
  return false;
}

/** The groups a difficulty is made of, adding up to about its mote count. */
function groupsFor(rng: Rng, difficulty: number): Group[] {
  const target = POTION_MOTES[difficulty - 1] as number;
  const groups: Group[] = [];
  let left = target;
  if (difficulty >= POTION_CHAIN_FROM) {
    groups.push({ kind: 'chain' });
    left -= 6;
  } else if (difficulty >= 5 && left >= 6 && rng.chance(0.6)) {
    groups.push({ kind: 'double' });
    left -= 6;
  }
  while (left > 0) {
    if (left === 1) groups.push({ kind: 'pair' }), (left -= 2);
    else if (left === 2 || left === 4) groups.push({ kind: 'pair' }), (left -= 2);
    else groups.push({ kind: rng.chance(0.5) ? 'col3' : 'row3' }), (left -= 3);
  }
  return groups;
}

/** Search nodes the generator spends proving one candidate board (a board it cannot prove in this is thrown away). */
const GEN_BUDGET = 300;

/**
 * The queue: the planned capsules from the top of the flask down (the natural order), a few neighbours swapped so the order is not
 * handed over, and the spare capsules dropped in behind the first half of the queue (at the very end on the gentlest boards, so the
 * player always has spares to fall back on).
 */
function buildQueue(rng: Rng, planned: Capsule[], slack: Capsule[], swaps: number, atEnd: boolean): Capsule[] {
  const q = planned.map((c) => [c[0], c[1]] as Capsule).reverse();
  for (let k = 0; k < swaps && q.length > 1; k++) {
    const i = rng.int(0, q.length - 2);
    const t = q[i] as Capsule;
    q[i] = q[i + 1] as Capsule;
    q[i + 1] = t;
  }
  for (const c of slack) q.splice(atEnd ? q.length : rng.int(q.length >> 1, q.length), 0, [c[0], c[1]]);
  return q;
}

/** A trivially solvable board (one group, a spare capsule): the last resort. */
function fallback(h: number): { cells: Uint8Array; queue: Capsule[] } {
  const cells = new Uint8Array(POTION_W * h);
  for (let r = h - 2; r < h; r++) cells[cellIdx(r, 0)] = MOTE + 1;
  return { cells, queue: [[1, 1], [2, 3], [3, 2]] };
}

/** Counters of the last generator runs (tests and tuning read them). */
export const potionGenStats = { attempts: 0, noPlan: 0, unproved: 0, unknown: 0, chainless: 0, fallbacks: 0 };

export function generatePotionDrop(seed: number, difficulty: number, rng: Rng): PotionDropInstance {
  const d = clampLevel(difficulty);
  const h = POTION_HEIGHTS[d - 1] as number;
  const colours = POTION_COLOURS_BY_LEVEL[d - 1] as number;
  const slackN = POTION_SLACK[d - 1] as number;
  const wantChain = d >= POTION_CHAIN_FROM;
  const tries = d <= 4 || d >= 8 ? 1 : 2;
  let best: { cells: Uint8Array; queue: Capsule[]; plan: Drop[]; nodes: number; chain: number; motes: number; slack: number } | null = null;
  const work = rng.fork('build');
  let made = 0;
  for (let attempt = 0; attempt < 60 && made < tries; attempt++) {
    const groups = groupsFor(work, d);
    potionGenStats.attempts++;
    const planned = plan(work, h, colours, groups, d >= 6, d <= 2 ? 0 : 0.15 + 0.06 * d, d >= 6);
    if (!planned) {
      potionGenStats.noPlan++;
      continue;
    }
    const slack: Capsule[] = [];
    for (let i = 0; i < slackN; i++) {
      const pool = Array.from({ length: colours + (d >= 6 ? 1 : 0) }, (_, k) => (k < colours ? k + 1 : 5));
      slack.push([work.pick(pool), work.pick(pool)]);
    }
    const queue = buildQueue(work, planned.capsules, slack, d >= 4 ? 1 + (d >> 2) : 0, d <= 3);
    const res = solvePotion(planned.cells, h, queue, 0, { budget: GEN_BUDGET });
    if (res.status !== 'solved') {
      potionGenStats.unproved++;
      if (res.status === 'unknown') potionGenStats.unknown++;
      continue;
    }
    const played = playPlan(planned.cells, h, queue, res.plan);
    if (!played || motesLeft(played.cells) !== 0) continue;
    if (wantChain) {
      // A chain is required when no solution without one exists (proved, or the search gave up trying).
      const without = solvePotion(planned.cells, h, queue, 0, { budget: GEN_BUDGET, noChains: true });
      if (without.status === 'solved') {
        potionGenStats.chainless++;
        continue;
      }
    }
    made++;
    // The shortest prefix of the queue that wins is the real need; the rest is slack.
    let shortest = res;
    for (let len = 1; len < res.plan.length; len++) {
      const tight = solvePotion(planned.cells, h, queue.slice(0, len), 0, { budget: GEN_BUDGET });
      if (tight.status === 'solved') {
        shortest = tight;
        break;
      }
    }
    const tightPlay = playPlan(planned.cells, h, queue, shortest.plan);
    const cand = {
      cells: planned.cells,
      queue,
      plan: shortest.plan,
      nodes: res.nodes,
      chain: tightPlay ? tightPlay.maxChain : played.maxChain,
      motes: planned.motes,
      slack: queue.length - shortest.plan.length,
    };
    // Harder levels keep the candidate that took the solver longest.
    if (!best || (d >= 5 && cand.nodes > best.nodes)) best = cand;
  }
  if (!best) {
    potionGenStats.fallbacks++;
    const f = fallback(h);
    const res = solvePotion(f.cells, h, f.queue);
    best = { cells: f.cells, queue: f.queue, plan: res.plan, nodes: res.nodes, chain: 1, motes: 2, slack: f.queue.length - res.plan.length };
  }
  return {
    kind: 'potiondrop',
    seed,
    difficulty: d,
    title: 'Potion Lock',
    instruction: 'Drop each potion in turn. Four or more of one colour in a line clear. Clear every curse mote before the potions run out.',
    parSeconds: potionDropPar(best.motes, best.chain >= 2, best.queue.length),
    mistakeAllowance: 1,
    data: {
      w: POTION_W,
      h,
      colours,
      start: Array.from(best.cells),
      queue: best.queue.map((c) => [c[0], c[1]] as [number, number]),
      motes: best.motes,
      slack: best.slack,
      chain: best.chain,
      effort: best.nodes,
    },
    solution: best.plan.map((p) => ({ x: p.x, rot: p.rot })),
  };
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export const capsuleAt = (inst: PotionDropInstance, i: number): Capsule | null => (inst.data.queue[i] as Capsule | undefined) ?? null;

export function startPotionDrop(inst: PotionDropInstance): PotionDropState {
  return {
    kind: 'potiondrop',
    inst,
    cells: inst.data.start.slice(),
    next: 0,
    mistakes: 0,
    moves: 0,
    solved: false,
    plan: inst.solution.map((p) => ({ ...p })),
    dead: false,
    history: [],
    trace: null,
  };
}

/** Node budget for noticing a mistake while playing (kept small: this runs on every drop). */
const PLAY_BUDGET = 2500;
/** Node budget for a hint. */
const HINT_BUDGET = 40000;

const sameDrop = (a: Drop, b: Drop): boolean => a.x === b.x && a.rot === b.rot;

/** Can the capsule go here at all (the flask has room)? */
export function canDrop(state: PotionDropState, d: Drop): boolean {
  const cap = capsuleAt(state.inst, state.next);
  return !!cap && !state.solved && landing(state.cells, state.inst.data.h, d) !== null;
}

/**
 * Where the current capsule's halves would end up if nothing cleared (a ghost preview), as flask indices [A, B], or null: it lands as
 * a unit, then a half hanging over a lower column falls on down its own column.
 */
export function ghostOf(state: PotionDropState, d: Drop): [number, number] | null {
  if (!capsuleAt(state.inst, state.next)) return null;
  const at = landing(state.cells, state.inst.data.h, d);
  if (!at) return null;
  const h = state.inst.data.h;
  const fall = (i: number, other: number): number => {
    let r = Math.floor(i / POTION_W);
    const c = i % POTION_W;
    while (r + 1 < h && state.cells[(r + 1) * POTION_W + c] === 0 && (r + 1) * POTION_W + c !== other) r++;
    return r * POTION_W + c;
  };
  return spanOf(d.rot) === 2 ? [fall(at[0], -1), fall(at[1], -1)] : at;
}

/**
 * Drop the current capsule, or take the last drop back. A drop that leaves the board unsolvable (the solver proves it, or the
 * potions run out with curses left) costs a mistake once; undoing never costs, but a mistake stays counted.
 */
export function applyPotionDrop(state: PotionDropState, move: PotionDropMove): PotionDropState {
  if (move.type === 'undo') {
    const snap = state.history[state.history.length - 1];
    if (!snap || state.solved) return state;
    return { ...state, cells: snap.cells.slice(), next: snap.next, plan: snap.plan, dead: snap.dead, history: state.history.slice(0, -1), trace: null };
  }
  if (state.solved) return state;
  const cap = capsuleAt(state.inst, state.next);
  if (!cap) return state;
  const d: Drop = { x: move.x, rot: move.rot };
  const res = dropCapsule(state.cells, state.inst.data.h, cap, d, true);
  if (!res) return state;
  const cells = Array.from(res.cells);
  const next = state.next + 1;
  const snap = { cells: state.cells, next: state.next, plan: state.plan, dead: state.dead };
  const trace = { landed: res.landed, steps: res.steps, chain: res.chain };
  const base = { ...state, cells, next, moves: state.moves + 1, history: [...state.history, snap], trace };
  if (motesLeft(res.cells) === 0) return { ...base, solved: true, plan: [], dead: false };
  if (state.dead) return { ...base, plan: null, dead: true };
  const head = state.plan?.[0];
  if (head && sameDrop(head, d)) return { ...base, plan: (state.plan as Drop[]).slice(1) as PotionDropState['plan'] };
  const s = solvePotion(res.cells, state.inst.data.h, state.inst.data.queue as Capsule[], next, { budget: PLAY_BUDGET });
  if (s.status === 'solved') return { ...base, plan: s.plan as PotionDropState['plan'] };
  if (s.status === 'unsolvable') return { ...base, plan: null, dead: true, mistakes: state.mistakes + 1 };
  return { ...base, plan: null };
}

/** The drops that finish the board from the state (re-solved when the stored plan is gone); null when it cannot be done or is not known. */
export function planFrom(state: PotionDropState, budget = HINT_BUDGET): Drop[] | null {
  if (state.solved) return [];
  if (state.dead) return null;
  if (state.plan) return state.plan;
  const s = solvePotion(state.cells, state.inst.data.h, state.inst.data.queue as Capsule[], state.next, { budget });
  return s.status === 'solved' ? s.plan : null;
}

/** The next drop on a winning path; an undo when the board can no longer be won (and there is something to undo); null otherwise. */
export function hintPotionDrop(state: PotionDropState): PotionDropMove | null {
  if (state.solved) return null;
  const undo = state.history.length ? ({ type: 'undo' } as const) : null;
  if (state.dead) return undo;
  const s = state.plan ? { status: 'solved' as const, plan: state.plan } : solvePotion(state.cells, state.inst.data.h, state.inst.data.queue as Capsule[], state.next, { budget: HINT_BUDGET });
  if (s.status === 'unsolvable') return undo;
  const first = s.status === 'solved' ? s.plan[0] : undefined;
  return first ? { type: 'drop', x: first.x, rot: first.rot } : null;
}

/** A full move list from the start that opens the lock. */
export function solvePotionDrop(inst: PotionDropInstance): PotionDropMove[] {
  return inst.solution.map((p) => ({ type: 'drop' as const, x: p.x, rot: p.rot }));
}

export const potionColourName = (c: number): string => POTION_COLOUR_NAMES[c - 1] ?? 'clear';

/** "Drop the next potion upright in column 3, red on top and blue below." */
export function describeDrop(state: PotionDropState, d: Drop): string {
  const cap = capsuleAt(state.inst, state.next);
  if (!cap) return 'No potions are left.';
  const [a, b] = cap;
  const name = potionColourName;
  if (spanOf(d.rot) === 1) {
    const top = d.rot === 1 ? a : b;
    const low = d.rot === 1 ? b : a;
    if (top === low) return `Drop the next potion upright in column ${d.x + 1}.`;
    return `Drop the next potion upright in column ${d.x + 1}, ${name(top)} on top and ${name(low)} below.`;
  }
  const left = d.rot === 0 ? a : b;
  const right = d.rot === 0 ? b : a;
  if (left === right) return `Drop the next potion lying flat in columns ${d.x + 1} and ${d.x + 2}.`;
  return `Drop the next potion lying flat in columns ${d.x + 1} and ${d.x + 2}, ${name(left)} on the left and ${name(right)} on the right.`;
}

/** The words of a hint. */
export function describePotionHint(state: PotionDropState, move: PotionDropMove): string {
  if (move.type === 'undo') return 'This board can no longer be won. Press Undo to take the last potion back.';
  return describeDrop(state, move);
}

export { maxX };

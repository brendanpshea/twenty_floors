import { Rng } from '../core/rng';
import type { PuzzleSpec } from '../core/types';
import { F, U, cluesOfMask, countSolutions, l1Line, l1Spans, l2Line, probe, propagate, rate } from './nonogram';
import type { Clues } from './nonogram';
import { PICTURE_MASKS, PICTURE_SIZES } from './pictureMasks';
import { PC_CROSS, PC_FILL, PC_UNKNOWN } from './types';
import type { PictureCrossInstance, PictureCrossMove, PictureCrossState } from './types';

/** Board side by difficulty 1..10 (a screen that cannot show it asks for a smaller one: spec.maxSide). */
export const PICTURE_SIDES = [5, 5, 6, 7, 8, 9, 10, 12, 13, 15] as const;

/** A board never gets fewer than this share of its tiles filled, nor more than that. */
export const DENSITY = { min: 0.4, max: 0.65 };

/** The picture names the table knows. */
export const PICTURE_NAMES: readonly string[] = Object.keys(PICTURE_MASKS);

/** The board side for a difficulty, within the table's sizes and the screen's cap. */
export function pictureSide(difficulty: number, maxSide?: number): number {
  const want = PICTURE_SIDES[Math.max(1, Math.min(10, difficulty)) - 1] as number;
  const cap = Math.max(PICTURE_SIZES[0], Math.min(want, maxSide ?? want));
  let side: number = PICTURE_SIZES[0];
  for (const s of PICTURE_SIZES) if (s <= cap) side = s;
  return side;
}

/** The stored silhouette of an icon at a board side, or null when the table has none. */
export function pictureMask(name: string, side: number): boolean[] | null {
  const row = PICTURE_MASKS[name];
  const at = (PICTURE_SIZES as readonly number[]).indexOf(side);
  const hex = row?.[at];
  if (!hex) return null;
  const out: boolean[] = [];
  for (let i = 0; i < side * side; i++) {
    const nib = parseInt(hex.charAt(i >> 2), 16);
    out.push(((nib >> (3 - (i & 3))) & 1) === 1);
  }
  return out;
}

const countOn = (m: readonly boolean[]): number => m.reduce((n, v) => n + (v ? 1 : 0), 0);
const densityRange = (n: number): { lo: number; hi: number } => ({ lo: Math.ceil(n * DENSITY.min), hi: Math.floor(n * DENSITY.max) });

function cluesFor(mask: readonly boolean[], side: number): Clues {
  const { rows, cols } = cluesOfMask(mask, side, side);
  return { w: side, h: side, rows, cols };
}

/** Cells that touch a tile of the opposite value: toggling one changes the picture least. */
function edgeCells(mask: readonly boolean[], side: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < mask.length; i++) {
    const r = Math.floor(i / side);
    const c = i % side;
    const nb = [r > 0 ? i - side : -1, r < side - 1 ? i + side : -1, c > 0 ? i - 1 : -1, c < side - 1 ? i + 1 : -1];
    if (nb.some((j) => j >= 0 && mask[j] !== mask[i])) out.push(i);
  }
  return out;
}

/** Nudge a mask into the density window by toggling edge cells. */
function fixDensity(mask: boolean[], side: number, rng: Rng): void {
  const { lo, hi } = densityRange(mask.length);
  for (let guard = 0; guard < mask.length * 2; guard++) {
    const n = countOn(mask);
    if (n >= lo && n <= hi) return;
    const wantOn = n < lo;
    const edges = edgeCells(mask, side).filter((i) => mask[i] !== wantOn);
    const pool = edges.length ? edges : mask.map((_, i) => i).filter((i) => mask[i] !== wantOn);
    const i = rng.pick(pool);
    mask[i] = wantOn;
  }
}

interface Repaired {
  mask: boolean[];
  level: 1 | 2 | 3;
}

/**
 * Make a mask uniquely solvable by toggling as few tiles as it takes (the tiles where two different solutions disagree), keeping
 * the density in its window. Null when it does not converge.
 */
function repair(start: readonly boolean[], side: number, rng: Rng, maxToggles: number): Repaired | null {
  const mask = start.slice();
  fixDensity(mask, side, rng);
  const { lo, hi } = densityRange(mask.length);
  for (let step = 0; step <= maxToggles; step++) {
    const cl = cluesFor(mask, side);
    const r = rate(cl);
    if (r.solved && r.level > 0) return { mask, level: r.level as 1 | 2 | 3 };
    const cs = countSolutions(cl);
    if (cs.count === 1 && !cs.capped) return { mask, level: 3 };
    if (step === maxToggles) break;
    // Two solutions found: toggle a tile on which they disagree; else (budget ran out) a random edge tile.
    let pool: number[] = [];
    if (cs.found.length >= 2) {
      const a = cs.found[0] as number[];
      const b = cs.found[1] as number[];
      pool = a.map((_, i) => i).filter((i) => a[i] !== b[i]);
    }
    if (!pool.length) pool = edgeCells(mask, side);
    const n = countOn(mask);
    const ok = pool.filter((i) => (mask[i] ? n - 1 >= lo : n + 1 <= hi));
    const pick = rng.pick(ok.length ? ok : pool);
    mask[pick] = !mask[pick];
  }
  return null;
}

/** How well a measured level meets the wanted one (higher is better): a deeper board than wanted beats a shallower one. */
function fit(level: number, want: number): number {
  if (want === 1) return level === 1 ? 2 : 0;
  return level >= want ? 2 : level === want - 1 ? 1 : 0;
}

/**
 * Try a few small variations of a repaired picture (a tile or two toggled at its edge, never more than about one tile in twelve away
 * from the stored silhouette) and keep the one whose logic depth is closest to what the difficulty asks for.
 */
function tune(base: Repaired, stored: readonly boolean[], side: number, want: number, rng: Rng): Repaired {
  let best = base;
  const limit = Math.max(2, Math.floor(stored.length / 12));
  for (let attempt = 0; attempt < 24 && fit(best.level, want) < 2; attempt++) {
    const mask = base.mask.slice();
    const flips = 1 + (attempt % 4);
    for (let k = 0; k < flips; k++) {
      const edge = edgeCells(mask, side);
      const i = rng.pick(edge.length ? edge : mask.map((_, j) => j));
      mask[i] = !mask[i];
    }
    if (mask.filter((v, i) => v !== stored[i]).length > limit) continue;
    const r = repair(mask, side, rng, 8);
    if (!r) continue;
    if (r.mask.filter((v, i) => v !== stored[i]).length > limit) continue;
    if (fit(r.level, want) > fit(best.level, want)) best = r;
  }
  return best;
}

/** A left-right mirrored scatter, for a board with no picture (or one the table lacks). */
function abstractMask(side: number, rng: Rng): boolean[] {
  const mask = new Array<boolean>(side * side).fill(false);
  const half = Math.ceil(side / 2);
  for (let r = 0; r < side; r++) {
    for (let c = 0; c < half; c++) {
      const on = rng.chance(0.56);
      mask[r * side + c] = on;
      mask[r * side + (side - 1 - c)] = on;
    }
  }
  return mask;
}

/** The staircase: always unique, density about 55 %. The last resort. */
function staircase(side: number): boolean[] {
  return Array.from({ length: side * side }, (_, i) => Math.floor(i / side) >= i % side);
}

/** Seconds a good player needs: more tiles and deeper logic take longer; between 1.5 and 4 minutes. */
export function pictureCrossPar(side: number, level: number): number {
  const base = 90 + (side * side - 25) * 0.7;
  return Math.round(Math.max(90, Math.min(240, base * (1 + 0.06 * (level - 1)))));
}

export function generatePictureCross(spec: PuzzleSpec, difficulty: number, rng: Rng): PictureCrossInstance {
  const side = pictureSide(difficulty, spec.maxSide);
  const picture = spec.picture !== undefined ? spec.picture : rng.pick(PICTURE_NAMES);
  let found: Repaired | null = null;
  let shown: string | null = null;
  const stored = pictureMask(picture, side);
  // The depth of logic a board should need: easy ones read off the overlaps, hard ones need exact lines and what-ifs.
  const wantLevel = difficulty <= 3 ? 1 : difficulty <= 7 ? 2 : 3;
  if (stored) {
    const pr = rng.fork('picture');
    found = repair(stored, side, pr, 40);
    if (found) {
      shown = picture;
      found = tune(found, stored, side, wantLevel, pr.fork('tune'));
    }
  }
  const abstractRng = rng.fork('abstract');
  for (let attempt = 0; attempt < 24 && !found; attempt++) {
    const r = repair(abstractMask(side, abstractRng), side, abstractRng, 30);
    if (r && (r.level >= wantLevel || attempt >= 12)) found = r;
  }
  found ??= { mask: staircase(side), level: 1 };
  const cl = cluesFor(found.mask, side);
  return {
    kind: 'picturecross',
    seed: spec.seed,
    difficulty,
    title: 'Picture Lock',
    instruction: 'Each number is a run of filled tiles in its row or column, in order. Fill the tiles the numbers describe to reveal the picture.',
    parSeconds: pictureCrossPar(side, found.level),
    mistakeAllowance: 1,
    data: { w: side, h: side, rowClues: cl.rows.map((c) => c.slice()), colClues: cl.cols.map((c) => c.slice()), picture: shown, level: found.level },
    solution: found.mask,
  };
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export function clueSet(inst: PictureCrossInstance): Clues {
  return { w: inst.data.w, h: inst.data.h, rows: inst.data.rowClues, cols: inst.data.colClues };
}

export function startPictureCross(inst: PictureCrossInstance): PictureCrossState {
  const n = inst.data.w * inst.data.h;
  return { kind: 'picturecross', inst, cells: new Array<number>(n).fill(PC_UNKNOWN), fixed: new Array<boolean>(n).fill(false), mistakes: 0, moves: 0, solved: false };
}

function checkSolved(inst: PictureCrossInstance, cells: readonly number[]): boolean {
  return inst.solution.every((on, i) => !on || cells[i] === PC_FILL);
}

/**
 * Mark a tile. A mark that is wrong (a fill on an empty tile, a cross on a filled one) costs a mistake: the lock shows the truth
 * on that tile and it cannot be changed. Anything else, including clearing a tile, is free.
 */
export function applyPictureCross(state: PictureCrossState, move: PictureCrossMove): PictureCrossState {
  if (state.solved) return state;
  const { cell, value } = move;
  if (cell < 0 || cell >= state.cells.length || state.fixed[cell] || state.cells[cell] === value) return state;
  const cells = state.cells.slice();
  const fixed = state.fixed.slice();
  const truth = state.inst.solution[cell] === true;
  let mistakes = state.mistakes;
  if (value === PC_FILL && !truth) {
    cells[cell] = PC_CROSS;
    fixed[cell] = true;
    mistakes++;
  } else if (value === PC_CROSS && truth) {
    cells[cell] = PC_FILL;
    fixed[cell] = true;
    mistakes++;
  } else cells[cell] = value;
  return { ...state, cells, fixed, mistakes, moves: state.moves + 1, solved: checkSolved(state.inst, cells) };
}

// ---------------------------------------------------------------------------
// Hints
// ---------------------------------------------------------------------------

export interface Deduction {
  cell: number;
  /** PC_FILL or PC_CROSS. */
  value: 1 | 2;
  level: 1 | 2 | 3;
  /** Why, in words. */
  why: string;
}

interface LineRef {
  axis: 'row' | 'col';
  index: number;
  clue: readonly number[];
  line: number[];
}

function linesOf(inst: PictureCrossInstance, cells: readonly number[]): LineRef[] {
  const { w, h } = inst.data;
  const out: LineRef[] = [];
  for (let r = 0; r < h; r++) out.push({ axis: 'row', index: r, clue: inst.data.rowClues[r] as number[], line: cells.slice(r * w, r * w + w) });
  for (let c = 0; c < w; c++) {
    const line: number[] = [];
    for (let r = 0; r < h; r++) line.push(cells[r * w + c] as number);
    out.push({ axis: 'col', index: c, clue: inst.data.colClues[c] as number[], line });
  }
  return out;
}

const cellOf = (inst: PictureCrossInstance, ref: LineRef, pos: number): number => (ref.axis === 'row' ? ref.index * inst.data.w + pos : pos * inst.data.w + ref.index);

function lineName(ref: LineRef): string {
  return `${ref.axis === 'row' ? 'Row' : 'Column'} ${ref.index + 1}`;
}
function posName(ref: LineRef, pos: number): string {
  return `${ref.axis === 'row' ? 'column' : 'row'} ${pos + 1}`;
}
const placesName = (ref: LineRef): string => (ref.axis === 'row' ? 'columns' : 'rows');

/** The reason a level 1 deduction holds, in words. */
function l1Why(ref: LineRef, pos: number, value: 1 | 2): string {
  const name = lineName(ref);
  const spans = l1Spans(ref.clue, ref.line);
  const n = ref.line.length;
  const total = ref.clue.reduce((a, b) => a + b, 0);
  if (ref.clue.length === 0) return `${name} has no number: nothing in it is filled.`;
  if (value === 2) {
    const fills = ref.line.filter((v) => v === F).length;
    if (fills === total) return `${name} already has all ${total} of its filled tiles, so the rest are empty.`;
    return `No run of ${name.toLowerCase()} can reach ${posName(ref, pos)}.`;
  }
  if (!spans) return `${name}: the runs leave only this tile.`;
  if (total + ref.clue.length - 1 === n) return `${name}: the runs ${ref.clue.join(' ')} and the gaps between them take all ${n} tiles, so the layout is fixed.`;
  for (let i = 0; i < ref.clue.length; i++) {
    const r = ref.clue[i] as number;
    const lo = spans.left[i] as number;
    const hi = spans.right[i] as number;
    if (pos >= hi && pos < lo + r) {
      if (lo === hi) return `${name}: the ${r}-run can only sit in ${placesName(ref)} ${lo + 1} to ${lo + r}.`;
      return `${name}: the ${r}-run can only start in ${placesName(ref)} ${lo + 1} to ${hi + 1}, so ${posName(ref, pos)} is filled either way.`;
    }
  }
  return `${name}: the runs leave only this tile.`;
}

function l2Why(ref: LineRef, pos: number, value: 1 | 2): string {
  const res = l2Line(ref.clue, ref.line);
  const name = lineName(ref);
  const count = res?.count ?? 1;
  const one = value === 1 ? 'fills' : 'leaves empty';
  const all = value === 1 ? 'fill' : 'leave empty';
  const runs = ref.clue.join(' ');
  if (count === 1) return `${name}: with what is marked, the runs ${runs} fit only one way, and it ${one} ${posName(ref, pos)}.`;
  return `${name}: with what is marked, the runs ${runs} fit ${count} ways, and all of them ${all} ${posName(ref, pos)}.`;
}

/**
 * The next tile that can be proved from what is already marked (every mark on the board is right: wrong ones are corrected on
 * the spot). Cheapest technique first, fills before crosses. Null when the board is solved.
 */
export function nextDeduction(state: PictureCrossState): Deduction | null {
  const { inst } = state;
  if (state.solved) return null;
  const cells = state.cells.slice();
  const refs = linesOf(inst, cells);
  let cheapCross: Deduction | null = null;
  for (const level of [1, 2] as const) {
    let best: Deduction | null = null;
    for (const ref of refs) {
      let next: number[] | null;
      if (level === 1) next = l1Line(ref.clue, ref.line);
      else next = l2Line(ref.clue, ref.line)?.line ?? null;
      if (!next) continue;
      for (let p = 0; p < next.length; p++) {
        if (ref.line[p] !== U || next[p] === U) continue;
        const value = next[p] === F ? 1 : 2;
        // Only a deduction that agrees with the picture counts (it always does: the logic is sound).
        const cell = cellOf(inst, ref, p);
        if (inst.solution[cell] !== (value === 1)) continue;
        const d: Deduction = { cell, value, level, why: level === 1 ? l1Why(ref, p, value) : l2Why(ref, p, value) };
        if (!best || (best.value === 2 && value === 1)) best = d;
        if (best.value === 1) break;
      }
      if (best?.value === 1) break;
    }
    // A cross is a lesser hint: when overlap logic offers only crosses, a fill from exact enumeration is worth more.
    if (best?.value === 1) return best;
    if (best && level === 1) cheapCross = best;
    else if (best && !cheapCross) cheapCross = best;
  }
  if (cheapCross) return cheapCross;
  const cl = clueSet(inst);
  const known = cells.map((v) => v);
  if (propagate(cl, known, 2)) {
    const p = probe(cl, known);
    if (p && inst.solution[p.cell] === (p.value === 1)) {
      const r = Math.floor(p.cell / inst.data.w) + 1;
      const c = (p.cell % inst.data.w) + 1;
      const what = p.value === 1 ? 'crossed out' : 'filled';
      return { cell: p.cell, value: p.value, level: 3, why: `Try row ${r}, column ${c} ${what}: a line would break. So it must be ${p.value === 1 ? 'filled' : 'crossed out'}.` };
    }
  }
  // Out of reach of the three techniques (a unique board that needs a longer search): the answer itself.
  const at = inst.solution.findIndex((on, i) => on && cells[i] !== PC_FILL);
  if (at >= 0) return { cell: at, value: 1, level: 3, why: 'The rest of the numbers force this tile.' };
  return null;
}

export function hintPictureCross(state: PictureCrossState): PictureCrossMove | null {
  const d = nextDeduction(state);
  return d ? { type: 'mark', cell: d.cell, value: d.value } : null;
}

/** The words of a hint: "Row 3, column 5 must be filled: ...". */
export function describePictureHint(state: PictureCrossState, move: PictureCrossMove): string {
  const w = state.inst.data.w;
  const at = `Row ${Math.floor(move.cell / w) + 1}, column ${(move.cell % w) + 1}`;
  const d = nextDeduction(state);
  const verb = move.value === 1 ? 'must be filled' : move.value === 2 ? 'must be crossed out' : 'can be cleared';
  if (d && d.cell === move.cell && d.value === move.value) return d.level === 3 && d.why.startsWith('Try') ? d.why : `${at} ${verb}. ${d.why}`;
  return `${at} ${verb}.`;
}

/** Moves that fill every tile of the picture, in an order that follows the logic where it can. */
export function solvePictureCross(inst: PictureCrossInstance): PictureCrossMove[] {
  let state = startPictureCross(inst);
  const moves: PictureCrossMove[] = [];
  for (let guard = 0; guard < inst.data.w * inst.data.h * 2 && !state.solved; guard++) {
    const m = hintPictureCross(state);
    if (!m) break;
    const next = applyPictureCross(state, m);
    if (next === state) break;
    if (m.value === 1) moves.push(m);
    state = next;
  }
  return moves;
}

/** Fills still to place (for the meter). */
export function tilesLeft(state: PictureCrossState): number {
  let left = 0;
  state.inst.solution.forEach((on, i) => {
    if (on && state.cells[i] !== PC_FILL) left++;
  });
  return left;
}

/** Is a line's current fill pattern exactly its clue (the number lights up as done)? */
export function lineDone(clue: readonly number[], line: readonly number[]): boolean {
  const have: number[] = [];
  let run = 0;
  for (const v of line) {
    if (v === PC_FILL) run++;
    else if (run) {
      have.push(run);
      run = 0;
    }
  }
  if (run) have.push(run);
  return have.length === clue.length && have.every((v, i) => v === clue[i]);
}

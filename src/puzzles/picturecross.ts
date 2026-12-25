import { Rng } from '../core/rng';
import type { PuzzleSpec } from '../core/types';
import { F, U, cluesOfMask, countSolutions, l1Line, l1Spans, l2Line, probe, propagate, rate } from './nonogram';
import type { Clues } from './nonogram';
import { colorCluesOf, countColorSolutions, fullDomain, propagateColor, single, solveColorLine, solvesByLines } from './colornonogram';
import type { CClues, CRun } from './colornonogram';
import { BIG_MIN_SIDE, BIG_SIDE, isSceneKey, scene } from './scenes';
import { PICTURE_COLORS, PICTURE_COLOR_SIZES, PICTURE_MASKS, PICTURE_SIZES } from './pictureMasks';
import { pickPicture } from './picturePool';
import { abstractPicture, isAbstractKey } from './abstractGen';
import { isPixelKey, pixelIcon } from './pixelIcons';
import { PC_CROSS, PC_FILL, PC_UNKNOWN, pcColorOf, pcFillValue } from './types';
import type { PictureCrossInstance, PictureCrossMove, PictureCrossState } from './types';

/**
 * Board side by difficulty 1..10: 5 x 5 only at difficulty 1 (the first picture locks of a new player), 6 x 6 at 2, then 7, 8, 9, 10, and
 * 12, 12, 13, 15 for the top four (colour mode from 8). The 5 x 5 and 6 x 6 boards draw only the hand-made pixel icons.
 * (a screen that cannot show it asks for a smaller one: spec.maxSide). */
export const PICTURE_SIDES = [5, 6, 7, 8, 9, 10, 12, 12, 13, 15] as const;

/** A board never gets fewer than this share of its tiles filled, nor more than that. */
export const DENSITY = { min: 0.4, max: 0.65 };
/** Hand-drawn pixel icons are small and bold: a wider window. */
export const PIXEL_DENSITY = { min: 0.35, max: 0.72 };

/** The pictures the table knows (those recognisable at some board size). */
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
  if (isAbstractKey(name)) {
    const p = abstractPicture(name);
    return p && p.side === side ? p.cells.map((v) => v > 0) : null;
  }
  if (isSceneKey(name)) {
    const sc = scene(name);
    return sc && sc.side === side ? sc.mask.slice() : null;
  }
  if (isPixelKey(name)) {
    const icon = pixelIcon(name);
    return icon && icon.side === side ? icon.mask.slice() : null;
  }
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

/** The colour map of a picture at a board side (colour mode): the palette and a colour per tile (0 empty). Null when there is none. */
export function pictureColorMap(name: string, side: number): { palette: string[]; colors: number[] } | null {
  if (isAbstractKey(name)) {
    const p = abstractPicture(name);
    return p && p.colour && p.side === side ? { palette: p.inks.map((i) => i.hex), colors: [...p.cells] } : null;
  }
  if (isSceneKey(name)) {
    const sc = scene(name);
    return sc?.colors && sc.palette && sc.side === side ? { palette: [...sc.palette], colors: [...sc.colors] } : null;
  }
  const row = PICTURE_COLORS[name];
  const at = (PICTURE_COLOR_SIZES as readonly number[]).indexOf(side);
  const hex = row?.maps[at];
  if (!row || !hex) return null;
  const colors: number[] = [];
  for (let i = 0; i < side * side; i++) {
    const nib = parseInt(hex.charAt(i >> 1), 16);
    colors.push((i & 1) === 0 ? nib >> 2 : nib & 3);
  }
  return { palette: row.palette.map((h) => `#${h}`), colors };
}

/**
 * The colour mode is the top difficulty step: difficulty 8 and up, on a board of at least 10 x 10. A screen that can show 9 or more
 * (a phone) gets 10 x 10; one that can show less gets one colour.
 */
export const COLOR_FROM_DIFFICULTY = 8;
export const COLOR_MIN_SIDE = 10;
export const COLOR_PHONE_CAP = 9;
/** Big boards (16 to 20 tiles a side, the scenes and icons drawn at their native size): from this difficulty, with this chance by difficulty 8, 9, 10. */
export const BIG_FROM_DIFFICULTY = 8;
export const BIG_CHANCE = [0.3, 0.5, 0.7] as const;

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

/**
 * Colour mode: make a colour map uniquely solvable by changing as few tiles as it takes (a tile where two solutions disagree takes
 * the other solution's value), within the density window. Null when it does not converge or the search runs out of budget.
 */
function repairColor(start: readonly number[], side: number, k: number, rng: Rng, maxSteps: number): number[] | null {
  const col = start.slice();
  const bools = col.map((v) => v > 0);
  fixDensity(bools, side, rng);
  for (let i = 0; i < col.length; i++) {
    if (bools[i] && col[i] === 0) {
      const nb = [i - side, i + side, i % side > 0 ? i - 1 : -1, i % side < side - 1 ? i + 1 : -1].map((j) => (j >= 0 && j < col.length ? (col[j] as number) : 0)).filter((v) => v > 0);
      col[i] = nb.length ? (nb[0] as number) : 1;
    } else if (!bools[i]) col[i] = 0;
  }
  const { lo, hi } = densityRange(col.length);
  for (let step = 0; step <= maxSteps; step++) {
    const cl = colorClues(col, side);
    const cs = countColorSolutions(cl, k);
    if (cs.count === 1 && !cs.capped) return col;
    if (cs.capped || cs.found.length < 2 || step === maxSteps) return null;
    const a = cs.found[0] as number[];
    const b = cs.found[1] as number[];
    const diff = a.map((_, i) => i).filter((i) => a[i] !== b[i]);
    const n = col.filter((v) => v > 0).length;
    const ok = diff.filter((i) => {
      const nv = col[i] === a[i] ? (b[i] as number) : (a[i] as number);
      const after = n + (nv > 0 ? 1 : 0) - ((col[i] as number) > 0 ? 1 : 0);
      return after >= lo && after <= hi;
    });
    const i = rng.pick(ok.length ? ok : diff);
    col[i] = col[i] === a[i] ? (b[i] as number) : (a[i] as number);
  }
  return null;
}

function colorClues(colors: readonly number[], side: number): CClues {
  const { rows, cols } = colorCluesOf(colors, side, side);
  return { w: side, h: side, rows, cols };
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
  // The colour mode needs at least 10 x 10: a phone that can show 9 gets 10 x 10 at these difficulties (the tiles are a bit smaller).
  const colourMode = difficulty >= COLOR_FROM_DIFFICULTY && (spec.maxSide ?? COLOR_MIN_SIDE) >= COLOR_PHONE_CAP;
  let side = colourMode ? Math.max(COLOR_MIN_SIDE, pictureSide(difficulty, spec.maxSide)) : pictureSide(difficulty, spec.maxSide);
  const want = { ...(spec.theme !== undefined ? { theme: spec.theme } : {}), ...(spec.floor !== undefined ? { floor: spec.floor } : {}) };
  let picture: string | null;
  if (spec.picture !== undefined) picture = spec.picture;
  else picture = (colourMode ? pickPicture(rng.fork('pick'), side, true, want) : null) ?? pickPicture(rng.fork('pick1'), side, false, want);
  // A scene named outright (the dev harness, a test) is drawn on its own side.
  const named = spec.picture !== undefined ? (isAbstractKey(spec.picture) ? abstractPicture(spec.picture)?.side : scene(spec.picture)?.side) : undefined;
  if (named !== undefined) side = named;
  // The big boards: from the upper difficulties, on a screen that shows them, a scene drawn on 16 to 20 tiles a side replaces the pick.
  if (spec.picture === undefined && difficulty >= BIG_FROM_DIFFICULTY && (spec.maxSide ?? 0) >= BIG_MIN_SIDE && rng.fork('big').chance(BIG_CHANCE[Math.min(difficulty, 10) - BIG_FROM_DIFFICULTY] as number)) {
    const bigWant = { ...want, maxSide: spec.maxSide as number };
    const big = (colourMode ? pickPicture(rng.fork('pickbig'), BIG_SIDE, true, bigWant) : null) ?? pickPicture(rng.fork('pickbig1'), BIG_SIDE, false, bigWant);
    const bs = big !== null ? (isAbstractKey(big) ? abstractPicture(big)?.side : scene(big)?.side) : undefined;
    if (big !== null && bs !== undefined) {
      picture = big;
      side = bs;
    }
  }
  // The depth of logic a board should need: easy ones read off the overlaps, hard ones need exact lines and what-ifs.
  const wantLevel = difficulty <= 3 ? 1 : difficulty <= 7 ? 2 : 3;
  if (colourMode && picture !== null) {
    const cm = pictureColorMap(picture, side);
    if (cm) {
      const k = cm.palette.length;
      // A hand-composed colour scene is used exactly as drawn (unique by construction; the tests check every one).
      const col = isSceneKey(picture) || isAbstractKey(picture) ? cm.colors.slice() : repairColor(cm.colors, side, k, rng.fork('picture'), 30);
      if (col) {
        const cl = colorClues(col, side);
        const level = solvesByLines(cl, k) ? 2 : 3;
        return {
          kind: 'picturecross',
          seed: spec.seed,
          difficulty,
          title: 'Picture Lock',
          instruction: 'Each coloured number is a run of tiles of that colour in its row or column, in order. Runs of the same colour have a gap between them; runs of different colours may touch. Paint the tiles the numbers describe to reveal the picture.',
          parSeconds: Math.round(pictureCrossPar(side, level) * 1.25),
          mistakeAllowance: 1,
          data: {
            w: side,
            h: side,
            rowClues: cl.rows.map((c) => c.map((r) => r.n)),
            colClues: cl.cols.map((c) => c.map((r) => r.n)),
            rowColors: cl.rows.map((c) => c.map((r) => r.c)),
            colColors: cl.cols.map((c) => c.map((r) => r.c)),
            palette: cm.palette,
            picture,
            level,
          },
          solution: col.map((v) => v > 0),
          colors: col,
        };
      }
    }
  }
  let found: Repaired | null = null;
  let shown: string | null = null;
  const stored = picture !== null ? pictureMask(picture, side) : null;
  if (stored && picture !== null) {
    const pr = rng.fork('picture');
    if (isPixelKey(picture) || isSceneKey(picture) || isAbstractKey(picture)) {
      // A hand-drawn icon is used exactly as drawn (it is unique by construction; the tests check every one).
      const cl = cluesFor(stored, side);
      const r = rate(cl);
      const cs = r.solved && r.level > 0 ? null : countSolutions(cl);
      if (cs === null || (cs.count === 1 && !cs.capped)) {
        found = { mask: stored.slice(), level: (cs === null ? r.level : 3) as 1 | 2 | 3 };
        shown = picture;
      }
    } else {
      found = repair(stored, side, pr, 40);
      if (found) {
        shown = picture;
        found = tune(found, stored, side, wantLevel, pr.fork('tune'));
      }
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
    instruction: 'Each number is a group of filled tiles side by side, with a gap between groups. Fill them all to reveal the picture.',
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
  // A row or column without a number is all empty: it starts crossed out.
  const { w } = inst.data;
  const cells = Array.from({ length: n }, (_, i) => (inst.data.rowClues[Math.floor(i / w)]?.length && inst.data.colClues[i % w]?.length ? PC_UNKNOWN : PC_CROSS) as number);
  return { kind: 'picturecross', inst, cells, fixed: new Array<boolean>(n).fill(false), mistakes: 0, moves: 0, solved: false };
}

/** What a tile truly is: its colour (1 in a one-colour board), 0 for empty. */
const truthOf = (inst: PictureCrossInstance, cell: number): number => inst.colors?.[cell] ?? (inst.solution[cell] ? 1 : 0);

function checkSolved(inst: PictureCrossInstance, cells: readonly number[]): boolean {
  return inst.solution.every((on, i) => !on || cells[i] === pcFillValue(truthOf(inst, i)));
}

/**
 * Mark a tile. A mark that is wrong (a fill on an empty tile, a cross on a filled one) costs a mistake: the lock shows the truth
 * on that tile and it cannot be changed. Anything else, including clearing a tile, is free.
 */
export function applyPictureCross(state: PictureCrossState, move: PictureCrossMove): PictureCrossState {
  if (state.solved) return state;
  const { cell, value } = move;
  if (cell < 0 || cell >= state.cells.length || state.fixed[cell] || state.cells[cell] === value || value < 0 || value > 4) return state;
  const cells = state.cells.slice();
  const fixed = state.fixed.slice();
  const truth = truthOf(state.inst, cell);
  let mistakes = state.mistakes;
  const paint = pcColorOf(value);
  if (paint > 0 && truth !== paint) {
    // The wrong colour, or paint on an empty tile: the lock shows the truth on that tile.
    cells[cell] = truth > 0 ? pcFillValue(truth) : PC_CROSS;
    fixed[cell] = true;
    mistakes++;
  } else if (value === PC_CROSS && truth > 0) {
    cells[cell] = pcFillValue(truth);
    fixed[cell] = true;
    mistakes++;
  } else cells[cell] = value;
  if (pcColorOf(cells[cell] as number) > 0) crossFinished(state.inst, cells, cell);
  return { ...state, cells, fixed, mistakes, moves: state.moves + 1, solved: checkSolved(state.inst, cells) };
}

/**
 * A finished line needs nothing more: once a tile's row or column shows exactly its clue, the tiles still blank in it are crossed out
 * for the player. Safe to do, since every fill on the board is right (a wrong one is corrected on the spot). Mutates `cells`.
 */
function crossFinished(inst: PictureCrossInstance, cells: number[], cell: number): void {
  const { w, h } = inst.data;
  const r = Math.floor(cell / w);
  const c = cell % w;
  const row = Array.from({ length: w }, (_, i) => r * w + i);
  const col = Array.from({ length: h }, (_, i) => i * w + c);
  const done = (at: number[], clue: readonly number[], colors: readonly number[] | undefined): boolean => {
    const line = at.map((i) => cells[i] as number);
    return inst.colors ? lineDoneColor(clue.map((n, j) => ({ n, c: colors?.[j] ?? 1 })), line) : lineDone(clue, line);
  };
  const rowDone = done(row, inst.data.rowClues[r] as number[], inst.data.rowColors?.[r]);
  const colDone = done(col, inst.data.colClues[c] as number[], inst.data.colColors?.[c]);
  for (const i of [...(rowDone ? row : []), ...(colDone ? col : [])]) if (cells[i] === PC_UNKNOWN) cells[i] = PC_CROSS;
}

/** Up to this difficulty the board marks the numbers of lines that hold a tile the player can work out now. */
export const READY_MAX_DIFFICULTY = 6;

/**
 * The lines with something to work out right now, looking at that line alone: those with a tile that must be filled, or, when no line
 * has one, those with a tile that must be empty. Null in colour mode, on harder boards and on a solved one.
 */
export function readyLines(state: PictureCrossState): { rows: boolean[]; cols: boolean[] } | null {
  const { inst } = state;
  if (inst.colors || inst.difficulty > READY_MAX_DIFFICULTY || state.solved) return null;
  const refs = linesOf(inst, state.cells);
  const found = refs.map((ref) => {
    const next = l2Line(ref.clue, ref.line)?.line;
    const gives = (v: number): boolean => !!next && next.some((x, i) => x === v && ref.line[i] === U);
    return { fill: gives(F), any: gives(F) || gives(PC_CROSS) };
  });
  const fills = found.some((f) => f.fill);
  const flags = found.map((f) => (fills ? f.fill : f.any));
  return { rows: flags.slice(0, inst.data.h), cols: flags.slice(inst.data.h) };
}

/** A clue in plain words: "3 side by side, a gap, then 1". `names` gives each number's colour in colour mode. */
export function clueWords(clue: readonly number[], names?: readonly string[]): string {
  if (clue.length === 0) return 'all empty';
  return clue
    .map((n, i) => {
      const what = `${n}${names ? ` ${names[i]}` : ''}`;
      if (i === 0) return n > 1 ? `${what} side by side` : what;
      return names && names[i] !== names[i - 1] ? `then ${what}` : `a gap, then ${what}`;
    })
    .join(', ');
}

// ---------------------------------------------------------------------------
// Hints
// ---------------------------------------------------------------------------

export interface Deduction {
  cell: number;
  /** PC_CROSS, or the fill of a colour (PC_FILL; 3 and 4 in colour mode). */
  value: 1 | 2 | 3 | 4;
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
  if (inst.colors) return nextDeductionColor(state);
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

/** A colour's name in words, from its hex value (for hints and labels; the board also marks each colour with a glyph). */
export function colourName(hex: string): string {
  const v = parseInt(hex.replace('#', ''), 16);
  const r = (v >> 16) & 255;
  const g = (v >> 8) & 255;
  const b = v & 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 510;
  const sat = mx === mn ? 0 : (mx - mn) / (255 - Math.abs(mx + mn - 255));
  if (sat < 0.18 || mx - mn < 24) return l > 0.75 ? 'white' : l < 0.3 ? 'black' : 'grey';
  let h: number;
  if (mx === r) h = (((g - b) / (mx - mn)) % 6 + 6) % 6;
  else if (mx === g) h = (b - r) / (mx - mn) + 2;
  else h = (r - g) / (mx - mn) + 4;
  h *= 60;
  if (h < 14 || h >= 345) return l > 0.7 ? 'pink' : 'red';
  if (h < 40) return l < 0.45 ? 'brown' : 'orange';
  if (h < 70) return l < 0.4 ? 'brown' : 'yellow';
  if (h < 160) return 'green';
  if (h < 195) return 'teal';
  if (h < 255) return 'blue';
  if (h < 300) return 'purple';
  return 'pink';
}

function colorCluesOfInst(inst: PictureCrossInstance): CClues {
  const rc = inst.data.rowColors ?? [];
  const cc = inst.data.colColors ?? [];
  const mk = (lens: readonly (readonly number[])[], cols: readonly (readonly number[])[]): CRun[][] => lens.map((l, i) => l.map((n, j) => ({ n, c: (cols[i]?.[j] as number) ?? 1 })));
  return { w: inst.data.w, h: inst.data.h, rows: mk(inst.data.rowClues, rc), cols: mk(inst.data.colClues, cc) };
}

/** Colour mode: the next tile that follows from what is marked. Line by line first, then several lines together. */
function nextDeductionColor(state: PictureCrossState): Deduction | null {
  const { inst } = state;
  const pal = inst.data.palette ?? [];
  const k = pal.length;
  const cl = colorCluesOfInst(inst);
  const w = inst.data.w;
  const h = inst.data.h;
  const dom = state.cells.map((v) => (v === PC_UNKNOWN ? fullDomain(k) : v === PC_CROSS ? 1 : 1 << pcColorOf(v)));
  const name = (c: number): string => colourName(pal[c - 1] ?? '#808080');
  const runsWords = (runs: readonly CRun[]): string => (runs.length ? runs.map((r) => `${r.n} ${name(r.c)}`).join(', ') : 'nothing');
  const valueOf = (d: number): 1 | 2 | 3 | 4 => (d === 0 ? PC_CROSS : (pcFillValue(d) as 1 | 3 | 4));
  let cross: Deduction | null = null;
  for (let li = 0; li < h + w; li++) {
    const isRow = li < h;
    const i = isRow ? li : li - h;
    const idxs = isRow ? Array.from({ length: w }, (_, c) => i * w + c) : Array.from({ length: h }, (_, r) => r * w + i);
    const runs = (isRow ? cl.rows[i] : cl.cols[i]) as readonly CRun[];
    const res = solveColorLine(runs, idxs.map((x) => dom[x] as number));
    if (!res) continue;
    for (let p = 0; p < idxs.length; p++) {
      const cell = idxs[p] as number;
      if (state.cells[cell] !== PC_UNKNOWN) continue;
      const d = single(res.dom[p] as number);
      if (d < 0 || truthOf(inst, cell) !== d) continue;
      const at = `${isRow ? 'Row' : 'Column'} ${i + 1}`;
      const where = `${isRow ? 'column' : 'row'} ${p + 1}`;
      const why = d === 0 ? `${at}: with what is marked, the runs (${runsWords(runs)}) cannot reach ${where}.` : `${at}: with what is marked, the runs (${runsWords(runs)}) force ${where} to be ${name(d)}.`;
      const out: Deduction = { cell, value: valueOf(d), level: 2, why };
      if (d > 0) return out;
      cross ??= out;
    }
  }
  if (cross) return cross;
  const d2 = dom.slice();
  if (propagateColor(cl, d2)) {
    let best: Deduction | null = null;
    for (let cell = 0; cell < d2.length; cell++) {
      if (state.cells[cell] !== PC_UNKNOWN) continue;
      const d = single(d2[cell] as number);
      if (d < 0 || truthOf(inst, cell) !== d) continue;
      const out: Deduction = { cell, value: valueOf(d), level: 3, why: 'Several lines together force this tile.' };
      if (d > 0) {
        best = out;
        break;
      }
      best ??= out;
    }
    if (best) return best;
  }
  const at = inst.solution.findIndex((on, i) => on && state.cells[i] !== pcFillValue(truthOf(inst, i)));
  if (at >= 0) return { cell: at, value: valueOf(truthOf(inst, at)), level: 3, why: 'The rest of the numbers force this tile.' };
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
  const pal = state.inst.data.palette;
  const verb = pcColorOf(move.value) > 0 ? (pal ? `must be ${colourName(pal[pcColorOf(move.value) - 1] ?? '#808080')}` : 'must be filled') : move.value === 2 ? 'must be crossed out' : 'can be cleared';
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
    if (pcColorOf(m.value) > 0) moves.push(m);
    state = next;
  }
  return moves;
}

/** Fills still to place (for the meter). */
export function tilesLeft(state: PictureCrossState): number {
  let left = 0;
  state.inst.solution.forEach((on, i) => {
    if (on && state.cells[i] !== pcFillValue(truthOf(state.inst, i))) left++;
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

/** Colour mode: is a line's current painting exactly its clue (runs of the right colours, in order)? */
export function lineDoneColor(runs: readonly { n: number; c: number }[], line: readonly number[]): boolean {
  const have = line.map((v) => pcColorOf(v));
  const now: CRun[] = [];
  let cur: CRun | null = null;
  for (const c of have) {
    if (c > 0 && cur && cur.c === c) cur.n++;
    else if (c > 0) {
      cur = { c, n: 1 };
      now.push(cur);
    } else cur = null;
  }
  return now.length === runs.length && now.every((r, i) => r.n === (runs[i] as CRun).n && r.c === (runs[i] as CRun).c);
}

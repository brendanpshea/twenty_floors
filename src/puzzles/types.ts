/**
 * Shared types for the puzzle framework. Pure data: no DOM, no three.js.
 * The lead can lift what the game layer needs into core/types.ts.
 */

import type { PuzzleGrade, PuzzleKind } from '../core/types';

// The shared contracts live in core/types.ts; re-exported here for the puzzle modules.
export type { PlayerSkill, PuzzleKind, PuzzleResult, PuzzleSpec } from '../core/types';

export const PUZZLE_KINDS: readonly PuzzleKind[] = ['runes', 'tumblers', 'conduits', 'wards', 'picturecross', 'potiondrop', 'strongbox'];

export type Grade = PuzzleGrade;
export type Outcome = 'solved' | 'skipped' | 'failed';

/** What the view/session measured. */
export interface RawResult {
  outcome: Outcome;
  seconds: number;
  mistakes: number;
  hintsUsed: number;
  /** Seconds that hints added to the graded time (Strongbox Stuck? presses); `seconds` stays the real clock. Absent: none. */
  penaltySeconds?: number;
  /** Guesses (tumblers) or taps (conduits); 0 where the kind has no such measure. */
  moves: number;
}


// ---------------------------------------------------------------------------
// Instances
// ---------------------------------------------------------------------------

interface InstanceBase {
  seed: number;
  difficulty: number;
  /** Short lock title, e.g. "Rune Lock". */
  title: string;
  /** One-line instruction. */
  instruction: string;
  /** Seconds a good player needs: gold needs at most this. */
  parSeconds: number;
  /** Par guesses/taps for kinds that measure them (gold needs at most this). */
  parMoves?: number;
  /** Mistakes tolerated for gold. */
  mistakeAllowance: number;
  /**
   * The hero's Intelligence bonus (withLockBonus in grading.ts): more time in the gold and silver windows and more
   * tolerated mistakes. Grading only; the player-skill model's pace grade ignores it.
   */
  lockBonus?: { timeMult: number; extraAttempts: number };
}

export interface RunesData {
  n: number;
  boxRows: number;
  boxCols: number;
  /** n*n cells, 0 = empty, 1..n = rune. */
  givens: number[];
}
export interface RunesInstance extends InstanceBase {
  kind: 'runes';
  data: RunesData;
  solution: number[];
}

export interface TumblersData {
  length: number;
  symbols: number;
  repeats: boolean;
  maxGuesses: number;
}
export interface TumblersInstance extends InstanceBase {
  kind: 'tumblers';
  data: TumblersData;
  solution: number[];
}

export interface ConduitsData {
  w: number;
  h: number;
  wrap: boolean;
  /** Source cell index. */
  source: number;
  /** Starting masks (bits N=1 E=2 S=4 W=8), already scrambled. */
  tiles: number[];
  /** Cells that cannot be rotated. */
  locked: boolean[];
}
export interface ConduitsInstance extends InstanceBase {
  kind: 'conduits';
  data: ConduitsData;
  /** One valid masks layout (the only one, by construction). */
  solution: number[];
}

export interface WardsData {
  w: number;
  h: number;
  mineCount: number;
  /** Neighbour trap count for every cell (-1 on traps). Only read for opened cells. */
  clues: number[];
  /** Cells open at the start (already cascaded). */
  start: number[];
}
export interface WardsInstance extends InstanceBase {
  kind: 'wards';
  data: WardsData;
  /** true = trapped. */
  solution: boolean[];
}

export interface PictureCrossData {
  w: number;
  h: number;
  /** Run lengths of every row, top to bottom (empty: a blank row). */
  rowClues: number[][];
  /** Run lengths of every column, left to right. */
  colClues: number[][];
  /**
   * The picture the filled tiles become when the lock opens: a key of the picture pool (an item icon name, or "monsters/<id>",
   * "decals/<id>", "spells/<id>", "silhouettes/sil_<id>" ...: its painting is under public/assets); null for an abstract pattern.
   */
  picture: string | null;
  /** Colour mode (Color Picross): the palette as hex strings, colour c is palette[c - 1]. Absent: one colour. */
  palette?: string[];
  /** Colour mode: the colour (1..palette.length) of each run of rowClues / colClues. */
  rowColors?: number[][];
  colColors?: number[][];
  /** The deepest technique the solver needs: 1 line logic on the runs' overlaps, 2 exact line enumeration, 3 a contradiction (what-if). */
  level: 1 | 2 | 3;
}
export interface PictureCrossInstance extends InstanceBase {
  kind: 'picturecross';
  data: PictureCrossData;
  /** true = a filled tile. Unique by construction. */
  solution: boolean[];
  /** Colour mode: the colour of every tile (0 empty, 1..palette.length). */
  colors?: number[];
}

export interface PotionDropData {
  /** Flask width (always 6) and height (10 to 13). */
  w: number;
  h: number;
  /** Colours in play (3 or 4; a decoy fifth shows only in capsules). */
  colours: number;
  /** The flask at the start, h * w cells: 0 empty, 1..5 a potion half, 8 + colour a curse mote. Row 0 is the top. */
  start: number[];
  /** Every capsule in the order it comes: [half A, half B], colours 1..5. Fully visible to the player. */
  queue: [number, number][];
  /** Curse motes at the start. */
  motes: number;
  /** Capsules beyond the ones the planned solution needs (how forgiving the queue is). */
  slack: number;
  /** The longest chain (clear steps in one drop) the stored solution makes; 2 or more means a chain is needed. */
  chain: number;
  /** Search nodes the solver needed to find a solution (a rough measure of how hard the board is to read). */
  effort: number;
}
export interface PotionDropInstance extends InstanceBase {
  kind: 'potiondrop';
  data: PotionDropData;
  /** A drop for the first capsules of the queue that clears every mote (found and verified by the solver). */
  solution: { x: number; rot: 0 | 1 | 2 | 3 }[];
}

/** One piece of a Strongbox Packing lock. */
export interface StrongboxPiece {
  /** The piece as the tray shows it: [row, col] cells, normalised so the smallest row and column are 0. */
  cells: [number, number][];
  /** Plain name of the shape: "L-shaped", "plus", "square" ... */
  shape: string;
  /** A piece that is already in the box (an anchor): it cannot be moved. */
  fixed: boolean;
  /** What it is made of ("ruby", "oak", "gold coins"), or for a fixed piece the painted item it stands for ("sword"). */
  look: string;
  /** Index into the art's 12 looks (colour, pattern and glyph), or the painted icon name of a fixed piece. */
  art: number | string;
}
/** Where a piece lies in the box: its tray shape turned `rot` quarter turns clockwise after an optional flip (left to right), whose top-left corner is at (r, c). */
export interface StrongboxPlacement {
  piece: number;
  r: number;
  c: number;
  rot: 0 | 1 | 2 | 3;
  flip: boolean;
}
export interface StrongboxData {
  w: number;
  h: number;
  /** Tray pieces and fixed ones together. */
  pieces: StrongboxPiece[];
  /** Pieces may be flipped over (from mid difficulty). */
  flips: boolean;
  /** Distinct ways the free pieces fill the box (a lower bound when `exact` is false: more solutions means an easier board). */
  solutions: number;
  exact: boolean;
  /** Search nodes the solver needed to find the first solution. */
  effort: number;
}
export interface StrongboxInstance extends InstanceBase {
  kind: 'strongbox';
  data: StrongboxData;
  /** The planned filling: one placement per piece, in piece order (fixed pieces: where they sit). */
  solution: StrongboxPlacement[];
}

export type PuzzleInstance = RunesInstance | TumblersInstance | ConduitsInstance | WardsInstance | PictureCrossInstance | PotionDropInstance | StrongboxInstance;

// ---------------------------------------------------------------------------
// Moves and states
// ---------------------------------------------------------------------------

export type RunesMove = { type: 'place'; cell: number; value: number } | { type: 'clear'; cell: number };
export type TumblersMove = { type: 'guess'; code: number[] } | { type: 'reveal'; index: number };
export type ConduitsMove =
  | { type: 'rotate'; cell: number; dir?: 1 | -1 }
  | { type: 'set'; cell: number; mask: number };
export type WardsMove = { type: 'open'; cell: number } | { type: 'flag'; cell: number };
/** value: 0 clear, 1 fill, 2 cross out (known empty). */
/** value: 0 clear, 2 cross, else a fill (1, or 3 and 4 for the second and third colour). */
export type PictureCrossMove = { type: 'mark'; cell: number; value: 0 | 1 | 2 | 3 | 4 };
/** Drop the current capsule: x is its leftmost column (0-based), rot 0 flat, 1 upright, 2 flat reversed, 3 upright reversed. Undo takes back the last drop. */
export type PotionDropMove = { type: 'drop'; x: number; rot: 0 | 1 | 2 | 3 } | { type: 'undo' };
/** Put a piece in the box (moving it when it is already there), take it out, or take the last change back. */
export type StrongboxMove =
  | { type: 'pack'; piece: number; r: number; c: number; rot: 0 | 1 | 2 | 3; flip: boolean }
  | { type: 'unpack'; piece: number }
  | { type: 'undo' };
export type PuzzleMove = RunesMove | TumblersMove | ConduitsMove | WardsMove | PictureCrossMove | PotionDropMove | StrongboxMove;

export interface RunesState {
  kind: 'runes';
  inst: RunesInstance;
  grid: number[];
  mistakes: number;
  moves: number;
  solved: boolean;
}

export interface TumblerGuess {
  code: number[];
  /** Right symbol, right place. */
  exact: number;
  /** Right symbol, wrong place. */
  misplaced: number;
}
export interface TumblersState {
  kind: 'tumblers';
  inst: TumblersInstance;
  guesses: TumblerGuess[];
  /** Hint-revealed symbols by position. */
  revealed: (number | null)[];
  mistakes: 0;
  moves: number;
  solved: boolean;
  failed: boolean;
}

export interface ConduitsState {
  kind: 'conduits';
  inst: ConduitsInstance;
  tiles: number[];
  mistakes: 0;
  moves: number;
  solved: boolean;
}

/** Ward cell status. */
export const W_HIDDEN = 0;
export const W_OPEN = 1;
export const W_FLAG = 2;
export const W_SPRUNG = 3;
export interface WardsState {
  kind: 'wards';
  inst: WardsInstance;
  cells: number[];
  mistakes: number;
  moves: number;
  solved: boolean;
}

/** Picture-cross tile marks. */
export const PC_UNKNOWN = 0;
export const PC_FILL = 1;
export const PC_CROSS = 2;
/** Colour mode: a tile filled with colour c is PC_FILL for colour 1 (as in one-colour boards), c + 1 for colours 2 and 3. */
export const pcFillValue = (c: number): number => (c <= 1 ? PC_FILL : c + 1);
/** The colour a tile mark shows (0 for unknown and crossed tiles). */
export const pcColorOf = (v: number): number => (v === PC_FILL ? 1 : v >= 3 ? v - 1 : 0);
export interface PictureCrossState {
  kind: 'picturecross';
  inst: PictureCrossInstance;
  /** PC_UNKNOWN, PC_FILL or PC_CROSS per tile. */
  cells: number[];
  /** Tiles the lock corrected after a wrong mark: they show the truth and cannot be changed. */
  fixed: boolean[];
  mistakes: number;
  moves: number;
  solved: boolean;
}

/** What a drop did, for the view to animate. */
export interface PotionDropTrace {
  /** Where the capsule's two halves first came to rest (flask indices). */
  landed: [number, number];
  /** The clear steps in order: the cells that cleared (indices at that moment) and what they held. */
  steps: { cleared: number[]; values: number[] }[];
  chain: number;
}
export interface PotionDropSnapshot {
  cells: number[];
  next: number;
  plan: { x: number; rot: 0 | 1 | 2 | 3 }[] | null;
  dead: boolean;
}
export interface PotionDropState {
  kind: 'potiondrop';
  inst: PotionDropInstance;
  /** The flask now (see PotionDropData.start). */
  cells: number[];
  /** Index of the capsule to drop next (queue.length when none is left). */
  next: number;
  /** Drops that made the board unsolvable (the lock only notices after the fact). */
  mistakes: number;
  /** Drops made, undone ones included. */
  moves: number;
  solved: boolean;
  /** A known way to finish from here; null when not known. */
  plan: { x: number; rot: 0 | 1 | 2 | 3 }[] | null;
  /** The board is proved unsolvable (or the potions are gone with curses left): undo, or reset. */
  dead: boolean;
  /** Boards before each drop, for Undo. */
  history: PotionDropSnapshot[];
  /** The last drop's effects. */
  trace: PotionDropTrace | null;
}

export interface StrongboxSnapshot {
  placed: (StrongboxPlacement | null)[];
  order: number[];
  plan: StrongboxPlacement[] | null;
  dead: boolean;
}
export interface StrongboxState {
  kind: 'strongbox';
  inst: StrongboxInstance;
  /** Per piece: where it lies in the box, or null while it is in the tray. Fixed pieces are always placed. */
  placed: (StrongboxPlacement | null)[];
  /** Tray pieces in the order they went into the box (the last one is the one a hint suggests taking out). */
  order: number[];
  /** Placements that made the box unsolvable (the lock only notices after the fact). */
  mistakes: number;
  /** Pieces placed or taken out, undone ones included. */
  moves: number;
  solved: boolean;
  /** A known way to fill the box from here (placements of the pieces still in the tray); null when not known. */
  plan: StrongboxPlacement[] | null;
  /** The pieces in the box cannot all be part of a filling (proved by the solver): take one out, or undo. */
  dead: boolean;
  history: StrongboxSnapshot[];
}

export type PuzzleState = RunesState | TumblersState | ConduitsState | WardsState | PictureCrossState | PotionDropState | StrongboxState;

// ---------------------------------------------------------------------------
// Adaptive skill
// ---------------------------------------------------------------------------

/** Plain JSON the game stores. Ratings are on the 1..10 difficulty scale. */

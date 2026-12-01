import type { PictureCrossInstance, PuzzleMove, PuzzleState } from '../types';
import type { Tutorial } from './types';

/**
 * Practice picture lock: 5 x 5, a heart (cells numbered row by row; # filled):
 *
 *   . # . # .     1 1
 *   # # # # #     5
 *   # # # # #     5
 *   . # # # .     3
 *   . . # . .     1
 *   2 4 4 4 2
 *
 * Solved by the overlap rule alone: the two 5s fill rows 2 and 3 (cells 5-9, 10-14); the 2s of columns 1 and 5 are then
 * complete, so their other tiles are crossed (0, 15, 20 and 4, 19, 24); the 1 1 of row 1 must then sit in columns 2 and 4
 * (cells 1 and 3); the 3 of row 4 has only columns 2 to 4 left (cells 16-18); column 3's 4 is then missing only its last tile
 * (cell 22).
 */
const solution = [
  false, true, false, true, false,
  true, true, true, true, true,
  true, true, true, true, true,
  false, true, true, true, false,
  false, false, true, false, false,
];

const instance: PictureCrossInstance = {
  kind: 'picturecross',
  seed: 0,
  difficulty: 1,
  title: 'Practice Picture Lock',
  instruction: 'Each number is a run of filled tiles in its row or column. Fill the tiles the numbers describe.',
  parSeconds: 999,
  mistakeAllowance: 1,
  data: {
    w: 5,
    h: 5,
    rowClues: [[1, 1], [5], [5], [3], [1]],
    colClues: [[2], [4], [4], [4], [2]],
    picture: null,
    level: 1,
  },
  solution,
};

const marks = (value: number, ...cells: number[]) => (m: PuzzleMove): boolean => m.type === 'mark' && m.value === value && cells.includes(m.cell);
/** Tile marks as in src/puzzles/types.ts: 1 filled, 2 crossed. */
const all = (value: number, ...cells: number[]) => (s: PuzzleState): boolean => s.kind === 'picturecross' && cells.every((c) => s.cells[c] === value);
const fills = (...cells: number[]): PuzzleMove[] => cells.map((cell) => ({ type: 'mark', cell, value: 1 }));
const crosses = (...cells: number[]): PuzzleMove[] => cells.map((cell) => ({ type: 'mark', cell, value: 2 }));

export const PICTURECROSS_TUTORIAL: Tutorial = {
  kind: 'picturecross',
  title: 'Practice: Picture Lock',
  instance,
  steps: [
    {
      text: 'The numbers beside a row, or above a column, give the lengths of its runs of filled tiles, in order. A "1 1" means a single tile, a gap, then another single tile. The filled tiles will draw a picture.',
      spot: ['cell:0'],
    },
    {
      text: 'The second row says 5, and the row has exactly 5 tiles: they are all filled. Press Fill, then tap or drag across the lit row. Do the third row too: it also says 5.',
      spot: ['cell:5', 'cell:6', 'cell:7', 'cell:8', 'cell:9', 'cell:10', 'cell:11', 'cell:12', 'cell:13', 'cell:14', 'act:fill'],
      allow: marks(1, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14),
      nudge: 'Press Fill, then tap or drag across the lit tiles. A wrong fill costs a mistake.',
      goal: all(1, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14),
      show: fills(5, 6, 7, 8, 9, 10, 11, 12, 13, 14),
      done: 'Two rows done. Look at the columns on the far left and right: each says 2.',
    },
    {
      text: 'The first and last columns each say 2, and they already have two filled tiles. A column with all its tiles is finished: the rest of it is empty. Press Cross, then cross out the lit tiles. A cross is just a note to yourself.',
      spot: ['cell:0', 'cell:15', 'cell:20', 'cell:4', 'cell:19', 'cell:24', 'act:cross'],
      allow: marks(2, 0, 15, 20, 4, 19, 24),
      nudge: 'Press Cross, then tap the lit tiles. Crossing a tile that is part of the picture costs a mistake.',
      goal: all(2, 0, 15, 20, 4, 19, 24),
      show: crosses(0, 15, 20, 4, 19, 24),
      done: 'Crossed. Now the top row has room to think about.',
    },
    {
      text: 'The top row says 1 1, and its first and last tiles are crossed. That leaves three tiles, and two single runs need a gap between them, so they can only be the left and right ones of the three. Fill both.',
      spot: ['cell:1', 'cell:3', 'cell:2', 'act:fill'],
      allow: marks(1, 1, 3),
      nudge: 'Press Fill, then tap the two lit tiles at the ends of the three free tiles.',
      goal: all(1, 1, 3),
      show: fills(1, 3),
      done: 'The heart is taking shape.',
    },
    {
      text: 'The fourth row says 3, and its first and last tiles are crossed: the 3 has exactly the three tiles in the middle. Fill them.',
      spot: ['cell:16', 'cell:17', 'cell:18', 'act:fill'],
      allow: marks(1, 16, 17, 18),
      nudge: 'Press Fill, then tap the three lit tiles.',
      goal: all(1, 16, 17, 18),
      show: fills(16, 17, 18),
      done: 'One tile left.',
    },
    {
      text: 'The middle column says 4. The top row is finished (its two tiles are filled), so the top tile of this column is empty, and the run of 4 must run from the second tile down to the bottom. Fill the bottom tile to finish.',
      spot: ['cell:22', 'act:fill'],
      allow: marks(1, 22),
      nudge: 'Press Fill, then tap the lit tile at the bottom.',
      goal: (s) => s.kind === 'picturecross' && s.solved,
      show: fills(22),
      done: 'Open! A real Picture Lock is bigger and the clock runs. Filling an empty tile or crossing a picture tile costs you, and every board can be solved without a single guess.',
    },
  ],
};

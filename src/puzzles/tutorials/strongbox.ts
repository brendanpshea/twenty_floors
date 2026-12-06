import { normalise, orientations, placementCells } from '../packing';
import type { Cell } from '../packing';
import type { PuzzleMove, PuzzleState, StrongboxInstance, StrongboxPiece, StrongboxPlacement } from '../types';
import type { Tutorial } from './types';

/**
 * Practice strongbox: a box 4 wide and 4 tall. A sword already lies along the bottom row. Three treasures fill the rest:
 *
 *   A A A B      piece 0: the gold square (rows 1-2, columns 0-1): no turn needed.
 *   C C A B      piece 1: the ruby L: turn it to make a bar across the top with its foot down on the right.
 *   C C B B      piece 2: the emerald: the same L the other way round; it needs a flip (and a turn).
 *   S S S S      piece 3: the sword, fixed.
 */
const W = 4;
const H = 4;
const square: Cell[] = [[0, 0], [0, 1], [1, 0], [1, 1]];
const ell: Cell[] = [[0, 0], [1, 0], [2, 0], [2, 1]];
const bar: Cell[] = [[0, 0], [0, 1], [0, 2], [0, 3]];

const targetA = [0, 1, 2, 6];
const targetB = [3, 7, 11, 10];
const targetC = [4, 5, 8, 9];
const targetS = [12, 13, 14, 15];

/** The placement that turns a tray shape into the cells wanted on the board (the first that matches: unflipped before flipped). */
function placementFor(piece: number, base: Cell[], target: number[]): StrongboxPlacement {
  const want = normalise(target.map((i) => [Math.floor(i / W), i % W] as Cell));
  const key = want.map(([r, c]) => `${r},${c}`).join(';');
  const top = Math.min(...target.map((i) => Math.floor(i / W)));
  const left = Math.min(...target.map((i) => i % W));
  const o = orientations(base, true).find((x) => x.key === key);
  if (!o) throw new Error('strongbox tutorial: a piece does not fit its place');
  return { piece, r: top, c: left, rot: o.rot, flip: o.flip };
}

const piece = (cells: Cell[], shape: string, look: string, art: number | string, fixed = false): StrongboxPiece => ({ cells: normalise(cells), shape, fixed, look, art });
const pieces: StrongboxPiece[] = [
  piece(square, 'square', 'gold coins', 0),
  piece(ell, 'L-shaped', 'ruby', 1),
  piece(ell, 'L-shaped', 'emerald', 2),
  piece(bar, 'bar', 'sword', 'longsword', true),
];
const solution: StrongboxPlacement[] = [placementFor(0, square, targetC), placementFor(1, ell, targetA), placementFor(2, ell, targetB), placementFor(3, bar, targetS)];

const instance: StrongboxInstance = {
  kind: 'strongbox',
  seed: 0,
  difficulty: 1,
  title: 'Practice Strongbox Lock',
  instruction: 'Pack every treasure into the strongbox so it is exactly full.',
  parSeconds: 999,
  mistakeAllowance: 1,
  data: { w: W, h: H, pieces, flips: true, solutions: 1, exact: true, effort: 1 },
  solution,
};

const coverSame = (m: PuzzleMove, idx: number, target: number[]): boolean => {
  if (m.type !== 'pack' || m.piece !== idx) return false;
  const cells = placementCells((pieces[idx] as StrongboxPiece).cells, W, H, m);
  return !!cells && cells.length === target.length && cells.every((c) => target.includes(c));
};
const isPlaced = (s: PuzzleState, idx: number): boolean => s.kind === 'strongbox' && s.placed[idx] !== null;
const place = (idx: number): PuzzleMove => {
  const p = solution[idx] as StrongboxPlacement;
  return { type: 'pack', piece: idx, r: p.r, c: p.c, rot: p.rot, flip: p.flip };
};

export const STRONGBOX_TUTORIAL: Tutorial = {
  kind: 'strongbox',
  title: 'Practice: Strongbox Lock',
  instance,
  steps: [
    {
      text: 'The sword is already in the box and stays put. Fill the rest of the box exactly. Drag the gold square onto the lit cells, or tap it and then tap the box.',
      spot: ['piece:0', 'cell:4', 'cell:5', 'cell:8', 'cell:9'],
      allow: (m) => coverSame(m, 0, targetC),
      nudge: 'The square belongs in the lit cells, left of the middle.',
      goal: (s) => isPlaced(s, 0),
      show: [place(0)],
      done: 'It fits snugly. Every piece must sit inside the box and may not overlap another.',
    },
    {
      text: 'The ruby does not fit the way it lies. Tap it, press Turn until it is a bar with its foot down on the right, and place it on the lit cells.',
      spot: ['piece:1', 'act:rotate', 'cell:0', 'cell:1', 'cell:2', 'cell:6'],
      allow: (m) => coverSame(m, 1, targetA),
      nudge: 'Turn the ruby until it is a bar along the top with its foot pointing down on the right.',
      goal: (s) => isPlaced(s, 1),
      show: [place(1)],
      done: 'Turning is free. You can also press R, right-click a piece, or tap the picked piece again.',
    },
    {
      text: 'The last gap is the ruby shape the other way round. Turning alone cannot get there: press Flip to turn the emerald over, then Turn it and place it.',
      spot: ['piece:2', 'act:flip', 'act:rotate', 'cell:3', 'cell:7', 'cell:10', 'cell:11'],
      allow: (m) => coverSame(m, 2, targetB),
      nudge: 'Flip the emerald over, turn it until its foot points left at the bottom, and place it in the lit cells.',
      goal: (s) => s.kind === 'strongbox' && s.solved,
      show: [place(2)],
      done: 'The box is full and the lock opens. A real box is bigger and timed, with Undo, Remove and Stuck?. Trying things costs nothing; only the Stuck? button adds seconds.',
    },
  ],
};

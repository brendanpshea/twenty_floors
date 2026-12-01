import { MOTE } from '../potion';
import type { PotionDropInstance, PuzzleMove, PuzzleState } from '../types';
import type { Tutorial } from './types';

/**
 * Practice potion lock: a flask 6 wide and 9 tall (cells numbered row by row, row 0 on top; colours 1 red, 2 blue, 3 green,
 * 4 gold, 5 purple; M = a curse mote, lower case = a loose potion half):
 *
 *   row 6   R . . . . .
 *   row 7   R . . . g G        (g, G: green half, gold mote ... see the arrays)
 *   row 8   R B B B M G
 *
 * Three capsules, three lessons:
 *   1. [purple over green]: stand it up in column 5 so green lands on the green mote and its two green halves: four in a column.
 *      The purple half drops to the floor.
 *   2. [gold gold]: stand it on the two gold motes of column 6: four gold in a column.
 *   3. [blue over red]: stand it on the red stack in column 1. Four reds clear, the blue half falls to the floor beside the three
 *      blue motes, and that makes a second line: a chain.
 */
const W = 6;
const H = 9;
const start: number[] = new Array<number>(W * H).fill(0);
const put = (r: number, c: number, v: number): void => {
  start[r * W + c] = v;
};
for (const r of [6, 7, 8]) put(r, 0, MOTE + 1); // red stack
for (const c of [1, 2, 3]) put(8, c, MOTE + 2); // blue motes on the floor
put(8, 4, MOTE + 3); // green mote
put(7, 4, 3); // loose green halves above it
put(6, 4, 3);
put(8, 5, MOTE + 4); // gold motes
put(7, 5, MOTE + 4);

const queue: [number, number][] = [
  [5, 3],
  [4, 4],
  [2, 1],
];

const instance: PotionDropInstance = {
  kind: 'potiondrop',
  seed: 0,
  difficulty: 1,
  title: 'Practice Potion Lock',
  instruction: 'Drop each potion in turn. Four or more of one colour in a line clear. Clear every curse mote.',
  parSeconds: 999,
  mistakeAllowance: 1,
  data: { w: W, h: H, colours: 4, start, queue, motes: 9, slack: 0, chain: 2, effort: 1 },
  solution: [
    { x: 4, rot: 1 },
    { x: 5, rot: 1 },
    { x: 0, rot: 1 },
  ],
};

const motesOfColour = (s: PuzzleState, colour: number): number => (s.kind === 'potiondrop' ? s.cells.filter((v) => v === MOTE + colour).length : -1);
const drops = (...ds: { x: number; rot: 0 | 1 | 2 | 3 }[]): PuzzleMove[] => ds.map((d) => ({ type: 'drop', ...d }));

export const POTIONDROP_TUTORIAL: Tutorial = {
  kind: 'potiondrop',
  title: 'Practice: Potion Lock',
  instance,
  steps: [
    {
      text: 'The dark blobs are curse motes. Line up four or more of one colour, across or down, and they all clear, motes too. The next potion waits on the right. Turn it until the green half is at the bottom, then drop it in column 5 on the green mote. The green halves above it make four.',
      spot: ['col:4', 'act:rotate', 'queue:0'],
      allow: (m) => m.type === 'drop' && m.x === 4 && m.rot === 1,
      nudge: 'Turn the potion upright with the green half at the bottom, and drop it in the lit column.',
      goal: (s) => motesOfColour(s, 3) === 0,
      show: drops({ x: 4, rot: 1 }),
      done: 'Four greens in a column, gone. The purple half fell to the floor.',
    },
    {
      text: 'Two gold motes stand in the last column. Drop the gold potion upright on top of them: two motes and two halves make four in a column.',
      spot: ['col:5', 'queue:0'],
      allow: (m) => m.type === 'drop' && m.x === 5 && (m.rot === 1 || m.rot === 3),
      nudge: 'Stand the gold potion upright and drop it in the lit column.',
      goal: (s) => motesOfColour(s, 4) === 0,
      show: drops({ x: 5, rot: 1 }),
      done: 'A vertical clear. Halves that lose what they rested on fall straight down.',
    },
    {
      text: 'One potion left, and a chain to start. Four reds in column 1 with the red half on top will clear, and the blue half above will fall onto the floor beside the three blue motes. Drop it upright in column 1 with red at the bottom.',
      spot: ['col:0', 'act:rotate', 'queue:0'],
      allow: (m) => m.type === 'drop' && m.x === 0 && m.rot === 1,
      nudge: 'Stand it upright with red at the bottom and blue on top, in the lit column.',
      goal: (s) => s.kind === 'potiondrop' && s.solved,
      show: drops({ x: 0, rot: 1 }),
      done: 'Chain ×2! The reds cleared, the blue half fell into line and cleared the blue motes too. Every curse is lifted. A real lock is bigger, timed, and has Undo and Hint buttons: place with care.',
    },
  ],
};

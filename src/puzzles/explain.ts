import type { PuzzleKind } from './types';

export interface Explainer {
  title: string;
  /** Exactly three short lines. */
  lines: [string, string, string];
}

export const EXPLAINERS: Record<PuzzleKind, Explainer> = {
  runes: {
    title: 'How a Rune Lock works',
    lines: [
      'Tap an empty tile, then tap a rune to carve it there.',
      'Each row, column and boxed block must hold every rune exactly once.',
      'Start from tiles that have only one rune left that fits.',
    ],
  },
  tumblers: {
    title: 'How a Tumbler Lock works',
    lines: [
      'Set each tumbler to a symbol, then press Try the lock.',
      'Gold pip: a right symbol in the right tumbler. Pale pip: a right symbol in the wrong tumbler.',
      'Pips only count; they do not say which symbols they mean. Compare tries to work it out.',
    ],
  },
  conduits: {
    title: 'How a Conduit Lock works',
    lines: [
      'Tap a tile to turn it a quarter. Pinned tiles cannot be turned.',
      'Join every pipe into one network that reaches back to the source.',
      'No pipe may be left open at the end. If the border is dashed, the edges wrap: a pipe leaving one side comes in on the other. Faded strips show that far side.',
    ],
  },
  wards: {
    title: 'How a Ward Lock works',
    lines: [
      'A number counts the traps among the eight tiles around it.',
      'Open the tiles you know are safe; mark the ones you know are trapped.',
      'Every board can be solved by logic alone, so never guess.',
    ],
  },
  picturecross: {
    title: 'How a Picture Lock works',
    lines: [
      'Each number is a group of filled tiles side by side in its row or column. Several numbers are several groups, in order, with a gap between them.',
      'Fill the tiles you know are part of the picture. When a row or column is finished, the lock crosses out the rest of it for you.',
      'Start with the biggest numbers: a 4 in a row of 5 always covers the middle three tiles. On easier locks, green numbers show where something can be worked out now.',
    ],
  },
  potiondrop: {
    title: 'How a Potion Lock works',
    lines: [
      'The dark blobs are curse motes. Drop each potion in turn: turn it, aim it at a column and let it fall. The whole queue is shown.',
      'Four or more of one colour in a line, across or down, clear, motes too. Loose halves fall, and a fall can clear again: a chain.',
      'Clear every mote before the potions run out. Undo takes the last potion back; dropping one that ruins the board counts as a mistake.',
    ],
  },
  strongbox: {
    title: 'How a Strongbox Lock works',
    lines: [
      'Fill the strongbox exactly with the treasures from the tray. Drag a piece into the box, or tap it and then tap a spot. Pieces already in the box stay put.',
      'Turn a piece with the Turn button, R, a right-click, or by tapping it again. From the middle locks you may also flip a piece over with Flip or F. Pieces cannot overlap or stick out.',
      'Take a piece out by dragging it back to the tray, or tap it and press Remove. Undo takes the last change back. Try things freely: no placement counts against you. If you are stuck, press Stuck?: it helps a little more each time, and each press adds a few seconds.',
    ],
  },
};

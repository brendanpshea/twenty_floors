import type { PuzzleKind } from '../core/types';

/**
 * What the companion says in the corner of a lock puzzle (src/ui/puzzles/view.ts): a greeting per kind of lock the first time it opens,
 * a word after a mistake (its alarmed face shows), a cheer on solving, and a lead-in for a hint. Short plain lines, a few per companion
 * so a repeat is rare. Sphinx of Wonder: wise and kind. Pseudodragon: cheeky. Blink Dog: eager. Edit the lines freely; no code changes.
 */
export interface PuzzleBarkPool {
  greet: Record<PuzzleKind, string[]>;
  mistake: string[];
  solve: string[];
  /** Said before the hint's own words ("Look at row 2."). */
  hint: string[];
  /** The player forced the lock. */
  skip: string[];
}

export const PUZZLE_BARKS: Record<string, PuzzleBarkPool> = {
  sphinx_of_wonder: {
    greet: {
      runes: ['Runes. Each must stand once in every row, column and block.', 'A rune lock. Count what each line still lacks.'],
      tumblers: ['Tumblers. Pale pips mean right symbol, wrong place.', 'Try a guess, then read the pips with care.'],
      conduits: ['Pipes. Join them all and leave no end open.', 'Turn the tiles until the power reaches every one.'],
      wards: ['Wards. Each number counts the traps around it.', 'Reason it through. No guessing needed.'],
      picturecross: ['A picture lock. Numbers are runs of filled tiles.', 'A long run in a short line must cover its middle.'],
      potiondrop: ['A potion lock. Four of a colour in a line lift the curse.', 'Mind the order of the queue. Each potion has its place.'],
      strongbox: ['A strongbox. Every treasure has a place, and none may be left over.', 'Start with the corners. Odd shapes fit the fewest places.'],
    },
    mistake: ['Ah. That was not right.', 'Gently now. Think again.', 'A slip. It happens.'],
    solve: ['Well done. It opens.', 'Splendid. The lock yields.', 'Wisely solved!'],
    hint: ['Perhaps this.', 'Consider this.', 'Look here, friend.'],
    skip: ['Brute force, then. Very well.', 'Forcing it? A pity.'],
  },
  pseudodragon: {
    greet: {
      runes: ['*chirp* Easy. Put the shiny pictures in order.', '*puff* Runes. Do not repeat yourself.'],
      tumblers: ['*hiss* Guess the code. Try not to take all day.', '*chirp* Pips tell you how close. Mostly.'],
      conduits: ['*puff* Pipes! Even I can plug those.', '*chirp* Twist them till it all connects.'],
      wards: ['*hiss* Traps. I would not step there.', '*puff* Numbers tell you where not to poke.'],
      picturecross: ['*chirp* Colouring in! Do what the numbers say.', '*puff* Big number, small row? Fill the middle.'],
      potiondrop: ['*chirp* Potions! Drop them on the dark blobs.', '*puff* Four in a row and pop! Easy.'],
      strongbox: ['*chirp* Tidy up the hoard! Squash it all in.', '*puff* Shiny things in a box. Turn them till they fit.'],
    },
    mistake: ['*hiss* Oops.', '*snort* Smooth. Really.', '*chirp* Not that one!'],
    solve: ['*chirp* Told you it was easy!', '*puff* Not bad for a big one.', '*chirp* Loot time!'],
    hint: ['*puff* Fine. Here.', '*chirp* Need a hand? There.', '*snort* Try this.'],
    skip: ['*snort* Just smash it. Rude.', '*hiss* Cheating. I like it.'],
  },
  blink_dog: {
    greet: {
      runes: ['*woof!* Runes! Fill them all in!', '*yip!* One of each in every line!'],
      tumblers: ['*woof!* Guess the code! Guess!', '*yip!* The pips will tell us!'],
      conduits: ['*woof!* Pipes! Connect them all!', '*yip!* Turn, turn, turn!'],
      wards: ['*woof!* Careful! Traps! Numbers help!', '*yip!* Dig where it is safe!'],
      picturecross: ['*woof!* A picture! Fill the tiles! Fill them!', '*yip!* Big numbers first! Fill the middle!'],
      potiondrop: ['*woof!* Potions! Drop them! Pop the blobs!', '*yip!* Four the same colour! Pop!'],
      strongbox: ['*woof!* Treasure! Put it all in the box!', '*yip!* Turn it! Flip it! Squeeze it in!'],
    },
    mistake: ['*whine* Oh no!', '*yelp!* Wrong one!', '*whimper* Try again!'],
    solve: ['*woof woof!* You did it!', '*yip!* Open! Open!', '*woof!* Best lock ever!'],
    hint: ['*woof!* Here! Here!', '*yip!* Try this one!', '*woof!* I smell the answer!'],
    skip: ['*woof* Smash! Okay!', '*yip* Quick way!'],
  },
};

/** For a companion without a pool of its own. */
export const DEFAULT_PUZZLE_BARKS: PuzzleBarkPool = {
  greet: {
    runes: ['A rune lock. One of each in every line.'],
    tumblers: ['A tumbler lock. Guess the code.'],
    conduits: ['A pipe lock. Connect every tile.'],
    wards: ['A ward lock. Numbers count the traps.'],
    picturecross: ['A picture lock. Fill the runs the numbers describe.'],
    potiondrop: ['A potion lock. Line up four of a colour to clear the curses.'],
    strongbox: ['A strongbox lock. Pack the pieces until the box is full.'],
  },
  mistake: ['That was a mistake.', 'Careful.'],
  solve: ['Opened!', 'Well done!'],
  hint: ['Try this.', 'Look here.'],
  skip: ['Forcing it, then.'],
};

export type PuzzleBarkKind = 'greet' | 'mistake' | 'solve' | 'hint' | 'skip';

/** The pool of a companion (its own, else the default). */
export function puzzlePoolFor(companionId: string): PuzzleBarkPool {
  return PUZZLE_BARKS[companionId] ?? DEFAULT_PUZZLE_BARKS;
}

/** One line for an event, picked by `n` (a counter or seed) so a repeat rotates through the pool. */
export function puzzleBark(companionId: string, kind: PuzzleBarkKind, puzzle: PuzzleKind, n: number): string {
  const pool = puzzlePoolFor(companionId);
  const lines = kind === 'greet' ? pool.greet[puzzle] : pool[kind];
  return lines[Math.abs(n) % lines.length] ?? '';
}

import type { HintCategory } from '../puzzles/chess/explain';

/**
 * What the companion says for a hint in the chess parley (src/ui/chessParley.ts), in its own voice. Each line nudges: first what to look for,
 * then the piece (the lines with {piece}), then the square. Short plain lines, a few per companion so a repeat is rare. Edit freely.
 * Sphinx of Wonder: wise and kind. Pseudodragon: cheeky. Blink Dog: eager.
 */
export type ChessHintPool = Record<HintCategory, string[]>;

export const CHESS_HINTS: Record<string, ChessHintPool> = {
  sphinx_of_wonder: {
    check: ['Begin with the checks. Which move attacks the king?', 'A king that cannot move is a king in trouble. Seek the check.'],
    mate2: ['Quiet moves can be the strongest. Leave the king no good reply.', 'Seek a first move that takes away its squares.'],
    material: ['Is any piece left unguarded? Or can one move attack two?', 'Count what each piece guards. One is guarding too little.'],
    endgame: ['Mind the kings. Which one is nearer the pawn?', 'Patience. Count the steps each king needs.'],
    piece: ['Consider your {piece}.', 'Look to your {piece}, friend.'],
    square: ['Where could it go? Look at the glowing square.', 'The glowing square may interest you.'],
  },
  pseudodragon: {
    check: ['*puff* Checks first. Poke the king.', '*chirp* Which move pokes the king? Start there.'],
    mate2: ['*hiss* Sneaky wins. Box the king in first.', '*snort* Take its squares away. Then pounce.'],
    material: ['*chirp* Shiny pieces nobody guards. Grab one.', '*puff* Hit two things at once. Rude, but it works.'],
    endgame: ['*snort* Kings matter here. Who gets there first?', '*hiss* Count the steps. Do not rush.'],
    piece: ['*puff* Use your {piece}. Obviously.', '*chirp* The {piece}. Try the {piece}.'],
    square: ['*snort* Fine. The glowing square.', '*chirp* There! The glowing one.'],
  },
  blink_dog: {
    check: ['*woof!* Checks! Which one attacks the king?', '*yip!* Find a check! Find it!'],
    mate2: ['*woof!* Trap the king first! Then mate!', '*yip!* Take its squares! Then pounce!'],
    material: ['*woof!* An unguarded piece! Sniff it out!', '*yip!* Attack two at once! Two!'],
    endgame: ['*woof!* The kings! Who is closer?', '*yip!* Count the steps! Careful!'],
    piece: ['*woof!* Your {piece}! The {piece}!', '*yip!* Try the {piece}!'],
    square: ['*woof!* Here! The glowing square!', '*yip!* That one! The glowing one!'],
  },
};

/** For a companion without a pool of its own. */
export const DEFAULT_CHESS_HINTS: ChessHintPool = {
  check: ['Look at the checks first. Which move attacks the king?'],
  mate2: ['Find a first move that leaves the king no good reply.'],
  material: ['Look for a piece nothing guards, or a move that attacks two pieces.'],
  endgame: ['Mind the kings. Count the steps each one needs.'],
  piece: ['Look at your {piece}.'],
  square: ['Where could it go? Look at the glowing square.'],
};

/** One hint line in a companion's voice (or plain), picked by `n` so a repeat rotates. `{piece}` becomes the piece's name. */
export function chessHintLine(companionId: string | undefined, category: HintCategory, n: number, piece = 'piece'): string {
  const pool = (companionId ? CHESS_HINTS[companionId] : undefined) ?? DEFAULT_CHESS_HINTS;
  const lines = pool[category];
  return (lines[Math.abs(n) % lines.length] ?? '').replace(/\{piece\}/g, piece);
}

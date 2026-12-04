/**
 * The themed piece sets (public/assets/chess/<set>_<piece>.webp, cut from the owner's sheet by tools/assets/build-chess-pieces.py) and which
 * floor theme uses which. The foe always plays the set of the floor. The hero plays a set that contrasts with it: bright crystal against
 * the dark, warm sets (lava, forest, clockwork) and copper clockwork against the cool ones (sea, crystal, undead).
 */
import type { ThemeId } from '../../core/types';

export const CHESS_SETS = ['sea', 'forest', 'crystal', 'lava', 'clockwork', 'undead'] as const;
export type ChessSet = (typeof CHESS_SETS)[number];
export const CHESS_PIECES = ['pawn', 'rook', 'knight', 'bishop', 'queen', 'king'] as const;
export type ChessPieceName = (typeof CHESS_PIECES)[number];

/** Every theme has a set (the Record forces it). */
export const SET_BY_THEME: Record<ThemeId, ChessSet> = {
  drowned: 'sea',
  sewers: 'sea',
  depths: 'sea',
  forest: 'forest',
  marsh: 'forest',
  fungal: 'forest',
  warrens: 'forest',
  ice: 'crystal',
  library: 'crystal',
  peaks: 'crystal',
  hell: 'lava',
  lair: 'lava',
  foundry: 'clockwork',
  hold: 'clockwork',
  crypt: 'undead',
  necropolis: 'undead',
  ruin: 'undead',
};

/** The set the foe plays on a floor of this theme. */
export const foeSet = (theme: ThemeId): ChessSet => SET_BY_THEME[theme] ?? 'undead';

const WARM: readonly ChessSet[] = ['lava', 'forest', 'clockwork'];

/** The set the hero plays against `foe`: never the same, and of the opposite warmth. */
export const heroSet = (foe: ChessSet): ChessSet => (WARM.includes(foe) ? 'crystal' : 'clockwork');

/** The set names as the player reads them. */
export const SET_LABEL: Record<ChessSet, string> = {
  sea: 'Tide',
  forest: 'Grove',
  crystal: 'Crystal',
  lava: 'Ember',
  clockwork: 'Clockwork',
  undead: 'Grave',
};

/** Chess.js piece letters to the sprite names. */
export const PIECE_NAME: Record<string, ChessPieceName> = { p: 'pawn', r: 'rook', n: 'knight', b: 'bishop', q: 'queen', k: 'king' };

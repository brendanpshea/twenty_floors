import { Rng, hashSeed } from '../core/rng';
import type { InnGameCard, InnModel, InnPictures, ParleyRequest, PlayerSkill, PuzzleRequest, RatedKind, ThemeId } from '../core/types';
import { PUZZLE_KINDS } from '../puzzles/types';
import { COLOR_FROM_DIFFICULTY } from '../puzzles/picturecross';
import { MAX_ISLANDERS, makeKnights, promptFor } from '../puzzles/knights';
import { makeChess, promptFor as chessPrompt } from '../puzzles/chess';
import { CHESS_SETS, SET_BY_THEME, SET_LABEL, type ChessSet } from '../puzzles/chess/sets';
import { nextDifficulty, newSkill } from '../puzzles/skill';
import { familyOf, generateName } from './bossNames';
import { PACK_NAMES } from './parley';

/**
 * THE INN: the title's "Visit the inn", where every sub-game of the dungeon can be played on its own, outside a run. Pure rules:
 * what the board shows (a level per game, from the same rating the runs train), the practice stepper, and the requests that open a
 * game. The flow is src/game/inn.ts, the screen src/ui/inn.ts. No rewards, no keys, no fights.
 */

export const INN_NAME = 'The Hearthstone Inn';
export const INN_LINE = 'A fire, a free table and a stack of old puzzles.';

/** The most the stepper moves a game from the adaptive level, each way. */
export const INN_STEP_MAX = 2;

/** The games in the order the board shows them: the chest locks, then the parley games. */
export const INN_GAMES: readonly { id: RatedKind; name: string; blurb: string; group: 'puzzle' | 'parley' }[] = [
  { id: 'runes', name: 'Rune Lock', blurb: 'Fill the grid so no rune repeats in a row, column or box.', group: 'puzzle' },
  { id: 'tumblers', name: 'Tumbler Lock', blurb: 'Work out the hidden sequence from each guess.', group: 'puzzle' },
  { id: 'conduits', name: 'Conduit Lock', blurb: 'Turn the pipes until they all join up.', group: 'puzzle' },
  { id: 'wards', name: 'Ward Lock', blurb: 'Find every trap. Each number counts its neighbours.', group: 'puzzle' },
  { id: 'picturecross', name: 'Picture Lock', blurb: 'Fill the tiles the numbers describe to reveal a picture.', group: 'puzzle' },
  { id: 'potiondrop', name: 'Potion Lock', blurb: 'Drop potions to clear the curses before they run out.', group: 'puzzle' },
  { id: 'strongbox', name: 'Strongbox Lock', blurb: 'Pack every treasure in so the box is exactly full.', group: 'puzzle' },
  { id: 'knights', name: 'Knights and Knaves', blurb: 'Knights tell the truth, knaves lie. Work out who is who.', group: 'parley' },
  { id: 'chess', name: 'Chess Problems', blurb: 'Find the mate or the best move.', group: 'parley' },
];

export const isPuzzleKind = (id: RatedKind): id is (typeof PUZZLE_KINDS)[number] => (PUZZLE_KINDS as readonly string[]).includes(id);

export const gameName = (id: RatedKind): string => INN_GAMES.find((g) => g.id === id)?.name ?? id;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** The player's level for a game, 1..10: what the runs would ask of them now (the adaptive difficulty, before the depth nudge). */
export function levelOf(skill: PlayerSkill | null, id: RatedKind): number {
  return nextDifficulty(skill ?? newSkill(), id, 1);
}

/** The board: every game with its level. */
export function innModel(skill: PlayerSkill | null): InnModel {
  const games: InnGameCard[] = INN_GAMES.map((g) => ({ ...g, level: levelOf(skill, g.id) }));
  return { name: INN_NAME, line: INN_LINE, games };
}

/** One press of Easier (-1) or Harder (+1) on the stepper: stays within two steps of the adaptive level. */
export function stepOffset(offset: number, delta: number): number {
  return clamp(Math.round(offset) + Math.sign(delta), -INN_STEP_MAX, INN_STEP_MAX);
}

/** The level to play at: the adaptive level plus the stepper's offset, kept on the 1..10 scale. */
export function playLevel(level: number, offset: number): number {
  return clamp(Math.round(level + clamp(offset, -INN_STEP_MAX, INN_STEP_MAX)), 1, 10);
}

/** Picture Lock's colour mode is its top difficulty step (picturecross.ts COLOR_FROM_DIFFICULTY): colour asks for it, black and white stays under it. */
export function pictureLevel(level: number, pictures: InnPictures): number {
  if (pictures === 'colour') return Math.max(level, COLOR_FROM_DIFFICULTY);
  if (pictures === 'bw') return Math.min(level, COLOR_FROM_DIFFICULTY - 1);
  return level;
}

/** One theme per chess piece set (the first that uses it), so a chosen set can ride the existing theme-keyed chess UI. */
export function themeForSet(set: ChessSet): ThemeId {
  return (Object.keys(SET_BY_THEME) as ThemeId[]).find((t) => SET_BY_THEME[t] === set) ?? 'crypt';
}

export const chessSetLabel = (key: string | undefined): string => (key && key in SET_LABEL ? SET_LABEL[key as ChessSet] : 'Random');

/** Random, then each set in turn: what the chess card's piece button cycles through. */
export const CHESS_SET_CYCLE: readonly (string | undefined)[] = [undefined, ...CHESS_SETS];

/** The voices that give the hints when no hero travels with a companion: the inn's regulars, one by seed. */
export const INN_COMPANIONS: readonly { id: string; name: string }[] = [
  { id: 'pseudodragon', name: 'Ember' },
  { id: 'blink_dog', name: 'Skip' },
  { id: 'sphinx_of_wonder', name: 'Sphinx of Wonder' },
];

export interface InnPlan {
  game: RatedKind;
  /** The level played at, 1..10. */
  difficulty: number;
  seed: number;
  request: { puzzle: PuzzleRequest } | { parley: ParleyRequest };
}

const THEME_IDS: readonly ThemeId[] = Object.keys(SET_BY_THEME) as ThemeId[];

/**
 * The request that opens a game at the inn. Same inputs, same game. Puzzle: a PuzzleRequest with no rewards and `inn` set, on a random
 * floor theme (the rugs, hangings and picture pools). Parley: the knights or chess request with `inn` set, the host an invented name.
 */
export function planGame(
  game: RatedKind,
  o: { level: number; offset: number; seed: number; pictures?: InnPictures; chessSet?: string; companion?: { id: string; name: string } },
): InnPlan {
  const rng = new Rng(hashSeed(o.seed, `inn:${game}`));
  const theme = rng.pick([...THEME_IDS]);
  let difficulty = playLevel(o.level, o.offset);
  if (game === 'picturecross') difficulty = pictureLevel(difficulty, o.pictures ?? 'auto');
  const seed = rng.int(1, 2_000_000_000);
  const companion = o.companion ?? rng.pick([...INN_COMPANIONS]);
  if (isPuzzleKind(game)) {
    const request: PuzzleRequest = {
      spec: { kind: game, seed, difficulty, theme, floor: rng.int(1, 20) },
      title: gameName(game),
      flavor: 'Just for practice. Nothing is at stake.',
      rewards: { gold: '', silver: '', bronze: '', skip: '' },
      dressing: { theme, seed: rng.int(1, 2_000_000_000) },
      inn: true,
      companion,
    };
    return { game, difficulty, seed, request: { puzzle: request } };
  }
  const family = familyOf('', 'humanoid');
  const names: string[] = [];
  for (let i = 0; names.length < MAX_ISLANDERS && i < 300; i++) {
    const n = generateName(family, new Rng(hashSeed(seed, `inn:name:${i}`)));
    if (!names.includes(n) && !PACK_NAMES.has(n) && !names.some((x) => x[0] === n[0])) names.push(n);
  }
  const host = names[0] as string;
  if (game === 'chess') {
    const puzzle = makeChess(seed, difficulty);
    const set = (o.chessSet && (CHESS_SETS as readonly string[]).includes(o.chessSet) ? o.chessSet : rng.pick([...CHESS_SETS])) as ChessSet;
    return {
      game,
      difficulty,
      seed,
      request: { parley: { game: 'chess', inn: true, title: 'Chess Problem', foe: host, prompt: chessPrompt(puzzle), chess: puzzle.data, theme: themeForSet(set), difficulty, type: puzzle.type, companion } },
    };
  }
  const puzzle = makeKnights(seed, difficulty, host, names.slice(1));
  return {
    game,
    difficulty,
    seed,
    request: { parley: { inn: true, title: 'Knights and Knaves', foe: host, prompt: promptFor(puzzle), data: puzzle.data, bossIndex: puzzle.bossIndex, difficulty, type: puzzle.type, companion } },
  };
}

/**
 * Chess problems for the parley (HOUSE RULE, docs/DESIGN.md "Parley"). The puzzles, the wrong-move explanations and the tutorial come from
 * the owner's puzzle repo (see ./pack.ts, ./explain.ts, ./lessons.ts); the rules and move checks are chess.js (BSD-2-Clause). This file
 * picks a puzzle for the player's 1..10 rating: mate in 1 early, then best move, mate in 2 and exact endgames deeper.
 */
import { Rng, hashSeed } from '../../core/rng';
import { PACK, type PackRow } from './pack';

export type ChessType = PackRow['t'];

/** A puzzle as the board needs it. `solution` alternates the hero's moves and the replies, in UCI. */
export interface ChessData {
  fen: string;
  solution: string[];
  /** The move that led to the position, in UCI (highlighted). */
  lastMove?: string;
  /** Endgames: the hero must keep the win or the draw. */
  goal?: 'win' | 'draw';
  /** Endgames: the wrong moves' results from the tablebase (see ./explain.ts). */
  results?: Record<string, string>[];
  endgame?: string;
  type: ChessType;
}

export interface ChessPuzzle {
  type: ChessType;
  /** The pack rating of the puzzle chosen. */
  elo: number;
  data: ChessData;
  /** The side the hero plays (the one to move). */
  side: 'w' | 'b';
}

export const TYPE_LABEL: Record<ChessType, string> = { m1: 'Mate in 1', m2: 'Mate in 2', bm: 'Best move', eg: 'Endgame' };

/** The pack rating (about 430 to 2130) that a 1..10 game rating asks for. */
export const targetElo = (difficulty: number): number => 450 + (Math.max(1, Math.min(10, difficulty)) - 1) * 190;

/** Which puzzle types a game rating draws from: mate in 1 first, endgames only late. */
export function typesFor(difficulty: number): ChessType[] {
  if (difficulty <= 3) return ['m1'];
  if (difficulty <= 5) return ['m1', 'bm'];
  if (difficulty <= 7) return ['bm', 'm2'];
  return ['bm', 'm2', 'eg'];
}

export function fromRow(row: PackRow): ChessPuzzle {
  const data: ChessData = {
    fen: row.fen,
    solution: row.s.split(' '),
    type: row.t,
    ...(row.l ? { lastMove: row.l } : {}),
    ...(row.g ? { goal: row.g } : {}),
    ...(row.e ? { endgame: row.e } : {}),
    ...(row.x ? { results: row.x } : {}),
  };
  return { type: row.t, elo: row.r, data, side: row.fen.split(' ')[1] === 'b' ? 'b' : 'w' };
}

/** The puzzle for a seed and a 1..10 difficulty: the pack puzzle of an allowed type nearest the rating (a little jitter). Deterministic. */
export function makeChess(seed: number, difficulty: number, pack: readonly PackRow[] = PACK): ChessPuzzle {
  const rng = new Rng(hashSeed(seed, `chess:${difficulty}`));
  const want = targetElo(difficulty);
  const types = typesFor(difficulty);
  let pool = pack.filter((r) => types.includes(r.t));
  if (pool.length === 0) pool = [...pack];
  const scored = pool.map((row, i) => ({ row, i, score: Math.abs(row.r - want) + rng.next() * 120 })).sort((a, b) => a.score - b.score || a.i - b.i);
  return fromRow((scored[0] as { row: PackRow }).row);
}

/** A short line that says what the puzzle asks. */
export function promptFor(p: ChessPuzzle): string {
  const side = p.side === 'w' ? 'White' : 'Black';
  switch (p.type) {
    case 'm1':
      return `${side} to move. Checkmate in one move.`;
    case 'm2':
      return `${side} to move. Checkmate in two moves.`;
    case 'bm':
      return `${side} to move. Find the move that wins the most.`;
    case 'eg':
      return p.data.goal === 'draw' ? `${side} to move. Find the only move that saves the draw.` : `${side} to move. Find the only move that wins.`;
  }
}

export { explainWrong, explainSolution, solutionLine, hintFor, type Hint, type HintCategory } from './explain';

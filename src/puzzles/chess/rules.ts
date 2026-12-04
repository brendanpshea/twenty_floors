/**
 * Chess helpers on top of chess.js (BSD-2-Clause, Jeff Hlywa; see CREDITS.md): the checks the tests and the explanations share.
 */
import { Chess, type Move } from 'chess.js';

export const uciOf = (m: Pick<Move, 'from' | 'to' | 'promotion'>): string => m.from + m.to + (m.promotion ?? '');

/** Play a UCI move on a game; null (and the game untouched) when it is not legal. */
export function playUci(game: Chess, uci: string): Move | null {
  try {
    return game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promotion: uci[4] } : {}) });
  } catch {
    return null;
  }
}

/** Every legal move that mates at once. */
export function matesInOne(game: Chess): Move[] {
  return game.moves({ verbose: true }).filter((m) => m.san.endsWith('#'));
}

/** Whether `move` mates in at most two of the mover's moves whatever the defence (a mate in one counts). */
export function forcesMateInTwo(game: Chess, move: Move): boolean {
  const g = new Chess(game.fen());
  g.move(move);
  if (g.isCheckmate()) return true;
  const replies = g.moves({ verbose: true });
  if (replies.length === 0) return false; // stalemate
  for (const r of replies) {
    g.move(r);
    const ok = matesInOne(g).length > 0;
    g.undo();
    if (!ok) return false;
  }
  return true;
}

/** The first moves that mate in two (a mate in one is not counted, it is its own puzzle). */
export function keysForMateInTwo(game: Chess): Move[] {
  return game.moves({ verbose: true }).filter((m) => !m.san.endsWith('#') && forcesMateInTwo(game, m));
}

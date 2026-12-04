/**
 * Explanations for the chess parley, ported from the owner's puzzle repo (web/js/kinds/chess-explain.js) and extended: why a wrong move
 * fails, the solution line in plain words, and the hints (they nudge: first what to look for, then which piece, then where).
 * Pure: takes chess.js games, runs in the browser and in the tests alike. Text is plain and short.
 */
import { Chess, type Move } from 'chess.js';
import type { ChessData } from './index';
import { playUci, uciOf } from './rules';

const NAMES: Record<string, string> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const colour = (c: string): string => (c === 'w' ? 'White' : 'Black');
const nameOf = (t: string): string => NAMES[t] ?? 'piece';

export interface Explanation {
  text: string;
  /** Squares worth highlighting on the board. */
  squares: string[];
}

/**
 * Why a wrong move does not solve the puzzle.
 * @param game  the game AFTER the wrong move (the foe is to move); left as it was
 * @param move  the wrong move
 * @param step  index into data.solution of the move the hero owed
 * @param missed the piece type the right move would have captured, or null
 */
export function explainWrong(game: Chess, move: Move, data: ChessData, step: number, missed: string | null = null): Explanation {
  const uci = uciOf(move);
  const them = colour(game.turn());
  const moved = move.promotion ?? move.piece;
  const replies = game.moves({ verbose: true });

  // Endgames carry the exact result of every wrong move, from the tablebase.
  const known = data.results?.[Math.floor(step / 2)]?.[uci];
  if (known) {
    const [result, replyUci] = known.split(' ');
    const reply = replyUci ? replies.find((r) => uciOf(r) === replyUci) : undefined;
    const how = !reply ? '' : reply.promotion ? ` by promoting on ${reply.to}` : reply.captured ? ` by capturing on ${reply.to} with the ${nameOf(reply.piece)}` : ` by moving the ${nameOf(reply.piece)} to ${reply.to}`;
    const only = data.goal === 'draw' ? 'Only one move holds the draw.' : 'Only one move wins here.';
    const text =
      result === 'l' ? `That loses: ${them} answers${how || ' correctly'} and wins by force. ${only}` : game.isStalemate() ? `That is stalemate, a draw. ${only}` : `That lets the win slip: ${them} can now hold the draw${how}. ${only}`;
    return { text, squares: reply ? [reply.from, reply.to] : [] };
  }

  if (data.type === 'm1' || data.type === 'm2') {
    if (game.isStalemate()) return { text: `Now ${them} has no legal move but is not in check. That is stalemate, a draw. It is not a win.`, squares: [] };
    const movesLeft = (data.solution.length - step + 1) / 2;
    if (movesLeft <= 1) {
      if (!game.inCheck()) return { text: `That does not attack the king. Checkmate must be a check, so look for a move that attacks the ${them} king.`, squares: [] };
      return explainEscape(replies, move, moved, them);
    }
    // An earlier move of a longer mate: show a defence that spoils it.
    for (const r of replies) {
      game.move(r);
      const stillMate = game.moves().some((san) => san.endsWith('#'));
      game.undo();
      if (!stillMate) {
        const how = r.captured ? `capturing on ${r.to} with the ${nameOf(r.piece)}` : `moving the ${nameOf(r.piece)} to ${r.to}`;
        return { text: `${them} can answer by ${how}, and then you have no checkmate next move. Find a first move that leaves ${them} no good answer.`, squares: [r.from, r.to] };
      }
    }
    return { text: 'There is a more exact move here. Try again.', squares: [] };
  }

  // Tactics: did the move put a piece where it is simply lost?
  for (const r of replies) {
    if (r.to !== move.to || !r.captured) continue;
    game.move(r);
    const canRecapture = game.moves({ verbose: true }).some((x) => x.to === r.to);
    game.undo();
    const gained = VALUE[move.captured ?? ''] ?? 0;
    if (!canRecapture && (VALUE[moved] ?? 0) > gained) {
      const cost = gained ? ', and it is worth more than the piece you took' : ' for free';
      return { text: `That puts your ${nameOf(moved)} where the ${nameOf(r.piece)} can capture it${cost}.`, squares: [r.from, move.to] };
    }
    if (canRecapture && (VALUE[moved] ?? 0) > gained + (VALUE[r.piece] ?? 0)) {
      return { text: `That lets the ${nameOf(r.piece)} capture your ${nameOf(moved)}, which is worth more than what you get back.`, squares: [r.from, move.to] };
    }
  }
  if (missed) return { text: `That misses a chance to win material: ${them}'s ${nameOf(missed)} can be captured safely. Find the capture.`, squares: [] };
  return { text: `There is a stronger move. Look for one that attacks two things at once, or sets up a capture ${them} cannot stop.`, squares: [] };
}

function explainEscape(replies: Move[], move: Move, moved: string, them: string): Explanation {
  const capture = replies.find((r) => r.captured && r.to === move.to);
  if (capture) return { text: `That is check, but not checkmate: ${them} can capture your ${nameOf(moved)} with the ${nameOf(capture.piece)}.`, squares: [capture.from, move.to] };
  const run = replies.find((r) => r.piece === 'k');
  if (run) return { text: `That is check, but not checkmate: the king can escape to ${run.to}.`, squares: [run.to] };
  const block = replies[0] as Move;
  return { text: `That is check, but not checkmate: ${them} can block it by moving the ${nameOf(block.piece)} to ${block.to}.`, squares: [block.from, block.to] };
}

// ------------------------------------------------------------------------------------------------ the solution

export interface LineMove {
  san: string;
  /** Who plays it: the hero or the foe. */
  by: 'you' | 'foe';
  uci: string;
  from: string;
  to: string;
}

/** The solution as played from the start position (the SAN of each move, who plays it). Stops at the first move that is not legal. */
export function solutionLine(data: ChessData): LineMove[] {
  const g = new Chess(data.fen);
  const out: LineMove[] = [];
  data.solution.forEach((uci, i) => {
    const m = playUci(g, uci);
    if (m) out.push({ san: m.san, by: i % 2 === 0 ? 'you' : 'foe', uci, from: m.from, to: m.to });
  });
  return out;
}

/** "1. Qh7# " style text for a line that starts with the hero's move; the foe's replies carry "…" like a book does. */
export function lineText(line: readonly LineMove[], startBlack: boolean): string {
  const parts: string[] = [];
  let n = 1;
  line.forEach((m, i) => {
    const black = startBlack ? i % 2 === 0 : i % 2 === 1;
    if (!black) parts.push(`${n}. ${m.san}`);
    else parts.push(i === 0 ? `${n}... ${m.san}` : m.san);
    if (black) n += 1;
  });
  return parts.join(' ');
}

/** The pieces of the foe that the moved piece now attacks (worth noting for a fork). */
function attackedBy(game: Chess, square: string, mover: 'w' | 'b'): string[] {
  const out: string[] = [];
  const foe = mover === 'w' ? 'b' : 'w';
  for (const row of game.board())
    for (const p of row) {
      if (!p || p.color !== foe || p.type === 'k') continue;
      if (game.attackers(p.square, mover).includes(square as never)) out.push(`${nameOf(p.type)} on ${p.square}`);
    }
  return out;
}

/** The solution line and a short plain explanation of why it works. */
export function explainSolution(data: ChessData): { line: string; text: string; moves: LineMove[] } {
  const g = new Chess(data.fen);
  const mover = g.turn();
  const moves = solutionLine(data);
  const line = lineText(moves, mover === 'b');
  const first = g.moves({ verbose: true }).find((m) => uciOf(m) === data.solution[0]);
  if (!first) return { line, text: '', moves };
  const piece = nameOf(first.promotion ?? first.piece);
  const them = colour(mover === 'w' ? 'b' : 'w');
  const after = new Chess(data.fen);
  after.move(first);
  let text: string;
  if (data.type === 'm1') {
    text = `The ${piece} to ${first.to} is checkmate. The ${them} king is attacked and has no safe square, and nothing can capture the ${piece} or block it.`;
  } else if (data.type === 'm2') {
    const reply = moves[1];
    const mate = moves[2];
    text = `${first.san} leaves ${them} no good answer.${reply && mate ? ` Say ${reply.san}: then ${mate.san} is checkmate.` : ''} Whatever ${them} plays, a mate follows.`;
  } else if (data.type === 'bm') {
    const targets = attackedBy(after, first.to, mover);
    const takes = first.captured ? `It takes the ${nameOf(first.captured)}. ` : '';
    const forks = targets.length >= 2 ? `The ${piece} now attacks the ${targets.slice(0, 2).join(' and the ')}, and ${them} cannot save both. ` : targets.length === 1 && !first.captured ? `The ${piece} now attacks the ${targets[0]}. ` : '';
    const wasAttacked = new Chess(data.fen);
    const rescue = !takes && !forks && wasAttacked.attackers(first.from, mover === 'w' ? 'b' : 'w').length > 0 ? `Your ${piece} was under attack. This takes it to safety. ` : '';
    const check = !takes && !forks && !rescue && after.inCheck() ? `It gives check, and ${them} cannot answer it without losing something. ` : '';
    const fallback = takes || forks || rescue || check ? '' : `It leaves ${them} with no good way to hold on to everything. `;
    text = `${takes}${forks}${rescue}${check}${fallback}${first.san} is the move that wins the most.`.replace(/\s+/g, ' ').trim();
  } else {
    const what = data.endgame ? `In ${data.endgame}, ` : '';
    text = `${what}${first.san} is the only move that ${data.goal === 'draw' ? 'holds the draw' : 'keeps the win'}. Every other move lets the foe back in.`;
  }
  return { line, text, moves };
}

// ------------------------------------------------------------------------------------------------ the hints

export type HintCategory = 'check' | 'mate2' | 'material' | 'endgame' | 'piece' | 'square';

export interface Hint {
  /** What the line is about: the voices (src/data/chessBarks.ts) have words for each. */
  category: HintCategory;
  /** The piece to move, as a word ("knight"), for the lines that name it. */
  piece: string;
  /** Squares to light up. */
  squares: string[];
  level: number;
}

/**
 * A hint that nudges. Level 0: what to look for in this kind of puzzle. Level 1: the piece to move (its square lights up). Level 2 and up:
 * where it goes (the square lights up too). `step` is the index of the move the hero owes in data.solution.
 */
export function hintFor(data: ChessData, level: number, step = 0, fen?: string): Hint {
  const uci = data.solution[step] ?? data.solution[0] ?? '';
  const g = new Chess(fen ?? data.fen);
  const m = g.moves({ verbose: true }).find((x) => uciOf(x) === uci);
  const piece = m ? nameOf(m.piece) : 'piece';
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  if (level <= 0) {
    const category: HintCategory = data.type === 'm1' ? 'check' : data.type === 'm2' ? 'mate2' : data.type === 'bm' ? 'material' : 'endgame';
    return { category, piece, squares: [], level: 0 };
  }
  if (level === 1) return { category: 'piece', piece, squares: [from], level };
  return { category: 'square', piece, squares: [from, to], level };
}

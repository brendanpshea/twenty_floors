/**
 * One chess problem being played (no DOM: src/ui/chessParley.ts draws it, the tests drive it). The hero moves, the foe replies from the
 * solution line, a wrong move is explained and taken back, and after `tries` wrong moves the problem is lost.
 */
import { Chess, type Move, type Square } from 'chess.js';
import type { ChessData } from './index';
import { explainWrong, hintFor, type Hint } from './explain';
import type { ChessLesson } from './lessons';
import { playUci, uciOf } from './rules';

/** Wrong moves a parley problem allows (HOUSE RULE: one slip is forgiven, a second loses). Lessons allow any number. */
export const CHESS_TRIES = 2;

export type MoveOutcome =
  | { kind: 'illegal' }
  | { kind: 'wrong'; text: string; squares: string[]; triesLeft: number; lost: boolean; move: Move }
  | { kind: 'right'; done: boolean; move: Move };

export interface SessionOptions {
  tries?: number;
  /** A lesson: its goal, and the feedback for wrong moves. */
  lesson?: Pick<ChessLesson, 'goal' | 'wrong' | 'wrongDefault'>;
}

export class ChessSession {
  readonly game: Chess;
  readonly side: 'w' | 'b';
  /** Index into data.solution of the move the hero owes. */
  step = 0;
  triesLeft: number;
  hints = 0;
  lastMove: string[];
  /** Over: solved or lost. */
  over: 'solved' | 'lost' | null = null;
  private hintLevel = 0;
  private wrongPending = false;

  constructor(
    readonly data: ChessData,
    private readonly opts: SessionOptions = {},
  ) {
    this.game = new Chess(data.fen);
    this.side = this.game.turn();
    this.triesLeft = opts.tries ?? CHESS_TRIES;
    this.lastMove = data.lastMove ? [data.lastMove.slice(0, 2), data.lastMove.slice(2, 4)] : [];
  }

  get locked(): boolean {
    return this.over !== null || this.wrongPending;
  }

  /** The hero's piece on this square can be picked up. */
  canSelect(square: string): boolean {
    const p = this.game.get(square as Square);
    return !this.locked && !!p && p.color === this.game.turn();
  }

  targets(square: string): string[] {
    if (this.locked) return [];
    return this.game.moves({ square: square as Square, verbose: true }).map((m) => m.to);
  }

  isPromotion(from: string, to: string): boolean {
    return this.game.moves({ square: from as Square, verbose: true }).some((m) => m.to === to && !!m.promotion);
  }

  /** The king's square when it is in check. */
  checkedKing(): string | null {
    if (!this.game.inCheck()) return null;
    const t = this.game.turn();
    for (const row of this.game.board()) for (const p of row) if (p?.type === 'k' && p.color === t) return p.square;
    return null;
  }

  /** Make the hero's move. A wrong one stays on the board until `retract()`. */
  move(from: string, to: string, promotion?: string): MoveOutcome {
    if (this.locked) return { kind: 'illegal' };
    const uci = from + to + (promotion ?? '');
    const owed = this.data.solution[this.step] ?? '';
    const missed = this.game.get(owed.slice(2, 4) as Square)?.type ?? null;
    const move = playUci(this.game, uci);
    if (!move) return { kind: 'illegal' };
    this.hintLevel = 0;
    const lesson = this.opts.lesson;
    const lastHeroMove = this.step + 1 >= this.data.solution.length;
    let correct: boolean;
    if (lesson?.goal === 'any') correct = true;
    else if (lesson?.goal === 'check') correct = this.game.inCheck();
    else if (lesson?.goal === 'mate') correct = this.game.isCheckmate();
    else correct = uci === owed || (lastHeroMove && (this.data.type === 'm1' || this.data.type === 'm2') && this.game.isCheckmate());
    if (!correct) {
      let text: string;
      let squares: string[] = [];
      if (lesson) text = lesson.wrong?.[uci] ?? lesson.wrongDefault ?? 'Not quite. Try again.';
      else {
        const why = explainWrong(this.game, move, this.data, this.step, missed);
        text = why.text;
        squares = why.squares;
      }
      this.triesLeft -= 1;
      this.wrongPending = true;
      const lost = !lesson && this.triesLeft <= 0;
      if (lost) this.over = 'lost';
      return { kind: 'wrong', text, squares, triesLeft: this.triesLeft, lost, move };
    }
    this.lastMove = [move.from, move.to];
    this.step += 1;
    const done = this.step >= this.data.solution.length || this.game.isCheckmate() || this.game.isGameOver();
    if (done) this.over = 'solved';
    return { kind: 'right', done, move };
  }

  /** Take back the wrong move on the board (not when the problem is lost: the solution is shown instead). */
  retract(): void {
    if (!this.wrongPending) return;
    this.game.undo();
    this.wrongPending = false;
  }

  /** The foe's reply from the solution line. */
  reply(): Move | null {
    const uci = this.data.solution[this.step];
    if (this.over || !uci) return null;
    const m = playUci(this.game, uci);
    if (!m) return null;
    this.lastMove = [m.from, m.to];
    this.step += 1;
    return m;
  }

  /** Back to the start and play the rest of the solution as a list of moves (for showing the answer after a loss). */
  solutionFromStart(): Move[] {
    const g = new Chess(this.data.fen);
    const out: Move[] = [];
    for (const uci of this.data.solution) {
      const m = playUci(g, uci);
      if (m) out.push(m);
    }
    return out;
  }

  /** The next hint: it nudges, a little more each press (what to look for, the piece, the square). */
  hint(): Hint {
    this.hints += 1;
    const h = hintFor(this.data, this.hintLevel, this.step, this.game.fen());
    this.hintLevel += 1;
    return h;
  }

  /** Put the board back to the start of the problem (for the answer shown after a loss). */
  reset(): void {
    this.game.load(this.data.fen);
    this.step = 0;
    this.wrongPending = false;
    this.lastMove = this.data.lastMove ? [this.data.lastMove.slice(0, 2), this.data.lastMove.slice(2, 4)] : [];
  }
}

export { uciOf };

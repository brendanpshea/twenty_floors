import type { ChessParleyRequest, ParleyResult, ThemeId } from '../core/types';
import { chessHintLine } from '../data/chessBarks';
import { explainSolution } from '../puzzles/chess/explain';
import type { ChessLesson } from '../puzzles/chess/lessons';
import { ChessSession, CHESS_TRIES } from '../puzzles/chess/session';
import { PIECE_NAME, SET_LABEL, foeSet, heroSet, type ChessSet } from '../puzzles/chess/sets';
import type { ChessData } from '../puzzles/chess';
import { h } from './dom';
import { buildCompanion } from './puzzles/companion';

/**
 * The chess board of the parley (HOUSE RULE, docs/DESIGN.md "Parley"): tap a piece and then a square (or drag it), legal-move dots, the
 * last move lit, coordinates. The foe plays the floor's piece set, the hero a contrasting one, and every piece also carries a coloured
 * ring (gold for the hero, red for the foe) so who is who is never in doubt. Textual content only (textContent), no innerHTML.
 */

const FILES = 'abcdefgh';
const REPLY_DELAY = 480;
const WRONG_DELAY = 1500;
const SOLUTION_STEP = 700;

const base = (): string => {
  const b = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  return typeof document === 'undefined' ? b : new URL(b, document.baseURI).href;
};
export const pieceUrl = (set: ChessSet, piece: string): string => `${base()}assets/chess/${set}_${piece}.webp`;

export interface ChessLessonRun {
  lesson: ChessLesson;
  index: number;
  total: number;
}

const LETTER: Record<string, string> = { p: '', n: 'N', b: 'B', r: 'R', q: 'Q', k: 'K' };

export function mountChess(
  root: HTMLElement,
  req: Pick<ChessParleyRequest, 'title' | 'foe' | 'prompt' | 'type'> & { inn?: boolean } & { chess: ChessData; theme?: ThemeId; companion?: { id: string; name: string } },
  resolve: (r: ParleyResult) => void,
  lessonRun?: ChessLessonRun,
  practiceHere?: (companion?: { id: string; name: string }) => Promise<void>,
): void {
  const lesson = lessonRun?.lesson;
  const foe = foeSet(req.theme ?? 'crypt');
  const hero = heroSet(foe);
  const session = new ChessSession(req.chess, lesson ? { lesson, tries: 999 } : {});
  const flipped = session.side === 'b';
  let started = performance.now();
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  let selected: string | null = null;
  let hintSquares: string[] = [];
  let refute: string[] = [];
  let wrongSquare: string | null = null;
  let finished = false;
  let verdict = false;
  let busy = false; // the foe is replying, or the answer is being shown
  let showingAnswer = false;
  let hintCount = 0;
  const timers: number[] = [];
  const later = (fn: () => void, ms: number): void => {
    timers.push(window.setTimeout(fn, ms));
  };

  const el = h('div', 'tf-pz tf-pk tf-ch');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', req.title);
  const panel = h('div', 'tf-pz-panel');
  const head = h('div', 'tf-pz-head');
  const headText = h('div', 'tf-pz-headtext');
  headText.append(
    h('div', 'tf-pz-kicker', lessonRun ? `Practice ${lessonRun.index + 1} of ${lessonRun.total}` : req.inn ? 'Inn · Chess' : 'Parley · Chess'),
    h('h2', 'tf-pz-title', lesson ? lesson.title : req.title),
    h('p', 'tf-pz-instruction', lesson ? lesson.text : req.prompt),
  );
  head.append(headText);
  if (practiceHere && !lesson) {
    const help = h('button', 'tf-pz-icon', '?') as HTMLButtonElement;
    help.type = 'button';
    help.setAttribute('aria-label', 'How chess pieces move');
    help.addEventListener('click', () => {
      if (finished || busy) return;
      const t0 = performance.now();
      el.inert = true;
      void practiceHere(req.companion).finally(() => {
        el.inert = false;
        started += performance.now() - t0;
        help.focus({ preventScroll: true });
      });
    });
    head.append(help);
  }
  const main = h('div', 'tf-pk-main');

  // Who plays what.
  const legend = h('div', 'tf-ch-legend');
  const side = (set: ChessSet, who: string, cls: string): HTMLElement => {
    const d = h('div', `tf-ch-side ${cls}`);
    const img = h('img', 'tf-ch-sideimg') as HTMLImageElement;
    img.src = pieceUrl(set, 'king');
    img.alt = '';
    img.draggable = false;
    d.append(img, h('span', 'tf-ch-who', `${who}`), h('span', 'tf-ch-set', `${SET_LABEL[set]} set`));
    return d;
  };
  legend.append(side(hero, 'You', 'is-hero'), side(foe, lesson || req.inn ? 'Opponent' : req.foe, 'is-foe'));

  // The board.
  const boardWrap = h('div', 'tf-ch-boardwrap');
  const board = h('div', 'tf-ch-board');
  board.setAttribute('role', 'grid');
  board.setAttribute('aria-label', 'Chess board');
  const picker = h('div', 'tf-ch-promo');
  picker.hidden = true;
  const squares = new Map<string, HTMLButtonElement>();
  const shown = new Map<string, string>();
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const file = flipped ? 7 - col : col;
      const rank = flipped ? row + 1 : 8 - row;
      const name = FILES[file] + String(rank);
      const b = h('button', `tf-ch-sq ${(file + rank) % 2 ? 'is-light' : 'is-dark'}`) as HTMLButtonElement;
      b.type = 'button';
      b.dataset['square'] = name;
      if (col === 0) b.dataset['rank'] = String(rank);
      if (row === 7) b.dataset['file'] = FILES[file] as string;
      board.append(b);
      squares.set(name, b);
    }
  }
  boardWrap.append(board, picker);

  const note = h('div', 'tf-pk-note');
  note.setAttribute('role', 'status');
  const explain = h('div', 'tf-ch-explain');
  explain.hidden = true;
  const actions = h('div', 'tf-pk-actions');
  const hintBtn = h('button', 'tf-pz-btn', 'Hint') as HTMLButtonElement;
  hintBtn.type = 'button';
  const back = h('button', lesson ? 'tf-pz-btn' : 'tf-pz-btn tf-pz-btn--danger', lesson ? 'Skip practice' : req.inn ? 'Leave' : 'Fight instead') as HTMLButtonElement;
  back.type = 'button';
  const go = h('button', 'tf-pz-btn tf-pz-btn--primary', 'Continue') as HTMLButtonElement;
  go.type = 'button';
  go.hidden = true;
  actions.append(back, hintBtn, go);
  const comp = buildCompanion(req.companion);
  const tryNote = h('div', 'tf-ch-tries');
  main.append(legend, boardWrap, tryNote, note, explain, comp.el, actions);
  panel.append(head, main);
  el.append(panel);
  root.append(el);
  requestAnimationFrame(() => el.classList.add('is-in'));

  const setNote = (text: string, tone: '' | 'good' | 'bad' = ''): void => {
    note.textContent = text;
    note.className = `tf-pk-note${tone ? ` is-${tone}` : ''}`;
  };

  function pieceNode(color: 'w' | 'b', type: string): HTMLElement {
    const mine = color === session.side;
    const span = h('span', `tf-ch-pc ${mine ? 'is-hero' : 'is-foe'}`);
    const img = h('img', 'tf-ch-img') as HTMLImageElement;
    img.src = pieceUrl(mine ? hero : foe, PIECE_NAME[type] ?? 'pawn');
    img.alt = '';
    img.draggable = false;
    img.decoding = 'async';
    span.append(img);
    const letter = LETTER[type];
    if (letter) span.append(h('span', 'tf-ch-letter', letter));
    return span;
  }

  function render(): void {
    const { game } = session;
    const targets = selected ? session.targets(selected) : [];
    const checked = session.checkedKing();
    for (const [name, b] of squares) {
      const p = game.get(name as never);
      const key = p ? `${p.color}${p.type}` : '';
      if (shown.get(name) !== key) {
        b.replaceChildren(...(p ? [pieceNode(p.color, p.type)] : []));
        shown.set(name, key);
      }
      b.classList.toggle('is-selected', name === selected);
      b.classList.toggle('is-target', targets.includes(name));
      b.classList.toggle('is-capture', targets.includes(name) && !!p);
      b.classList.toggle('is-last', session.lastMove.includes(name));
      b.classList.toggle('is-hint', hintSquares.includes(name));
      b.classList.toggle('is-wrong', name === wrongSquare);
      b.classList.toggle('is-refute', refute.includes(name));
      b.classList.toggle('is-check', name === checked);
      b.setAttribute('aria-label', p ? `${name}, ${p.color === session.side ? 'your' : 'foe'} ${PIECE_NAME[p.type]}` : name);
    }
    const left = session.triesLeft;
    tryNote.textContent = lesson || session.over ? '' : left >= CHESS_TRIES ? `You may slip once. Wrong moves are taken back.` : left === 1 ? 'One more wrong move and the game is lost.' : '';
    hintBtn.hidden = session.over !== null || showingAnswer;
    back.hidden = session.over !== null || showingAnswer;
    go.hidden = !(session.over !== null || showingAnswer);
  }

  function finish(solved: boolean, backedOut: boolean): void {
    if (finished) return;
    finished = true;
    window.removeEventListener('keydown', onKey, true);
    timers.forEach((t) => window.clearTimeout(t));
    comp.dispose();
    el.classList.remove('is-in');
    window.setTimeout(() => el.remove(), 200);
    previous?.focus({ preventScroll: true });
    resolve({ solved, hintsUsed: hintCount, seconds: Math.round((performance.now() - started) / 1000), backedOut });
  }

  /** The solution line and why it works, under the board. */
  function showExplanation(prefix: string): void {
    const ex = explainSolution(req.chess);
    explain.replaceChildren();
    if (prefix) explain.append(h('div', 'tf-ch-ex-head', prefix));
    explain.append(h('div', 'tf-ch-ex-line', ex.line), h('div', 'tf-ch-ex-text', ex.text));
    explain.hidden = false;
    explain.scrollIntoView?.({ block: 'nearest' });
  }

  /** After a loss: put the board back and play the solution out, so the answer is seen. */
  function playOut(): void {
    showingAnswer = true;
    session.reset();
    selected = null;
    const moves = session.solutionFromStart();
    render();
    moves.forEach((m, i) =>
      later(() => {
        session.game.move(m);
        session.lastMove = [m.from, m.to];
        render();
      }, SOLUTION_STEP * (i + 1)),
    );
  }

  function onWrong(text: string, squaresToShow: string[], to: string, lost: boolean): void {
    busy = true;
    wrongSquare = to;
    refute = squaresToShow.filter((s) => s !== to);
    selected = null;
    hintSquares = [];
    setNote(text, 'bad');
    if (comp.has) comp.mistake('runes');
    render();
    later(
      () => {
        session.retract();
        wrongSquare = null;
        refute = [];
        busy = false;
        if (lost) {
          verdict = false;
          setNote(req.inn ? text : `${text} ${req.foe} attacks.`, 'bad');
          showExplanation('The answer');
          go.textContent = req.inn ? 'Continue' : 'Fight';
          playOut();
        } else {
          session.lastMove = req.chess.lastMove ? [req.chess.lastMove.slice(0, 2), req.chess.lastMove.slice(2, 4)] : [];
          setNote(lesson ? text : `${text} Try again.`, 'bad');
        }
        render();
        if (lost) {
          go.scrollIntoView?.({ block: 'nearest' });
          go.focus({ preventScroll: true });
        }
      },
      lost ? WRONG_DELAY + 400 : WRONG_DELAY,
    );
  }

  function attempt(from: string, to: string, promotion?: string): void {
    selected = null;
    hintSquares = [];
    const out = session.move(from, to, promotion);
    if (out.kind === 'illegal') {
      render();
      return;
    }
    if (out.kind === 'wrong') {
      onWrong(out.text, out.squares, to, out.lost);
      return;
    }
    if (out.done) {
      verdict = true;
      busy = true;
      render();
      if (lesson) {
        setNote(lesson.done, 'good');
        go.textContent = lessonRun && lessonRun.index + 1 === lessonRun.total ? 'Finish' : 'Next';
      } else {
        setNote(req.inn ? 'Well played.' : `${req.foe} yields. You get the key, and ${req.foe} joins you for this floor.`, 'good');
        showExplanation('Solved');
        go.textContent = 'Continue';
      }
      if (comp.has) comp.solve('runes');
      go.scrollIntoView?.({ block: 'nearest' });
      go.focus({ preventScroll: true });
      return;
    }
    busy = true;
    setNote('Good move. Keep going.', 'good');
    render();
    later(() => {
      session.reply();
      busy = false;
      render();
    }, REPLY_DELAY);
  }

  function tryMove(from: string, to: string): boolean {
    if (!session.targets(from).includes(to)) return false;
    if (session.isPromotion(from, to)) showPicker(from, to);
    else attempt(from, to);
    return true;
  }

  function showPicker(from: string, to: string): void {
    picker.replaceChildren();
    picker.hidden = false;
    for (const t of ['q', 'r', 'b', 'n']) {
      const b = h('button', 'tf-ch-promo-btn') as HTMLButtonElement;
      b.type = 'button';
      b.setAttribute('aria-label', `Promote to ${PIECE_NAME[t]}`);
      const node = pieceNode(session.side, t);
      b.append(node);
      b.addEventListener('click', () => {
        picker.hidden = true;
        attempt(from, to, t);
      });
      picker.append(b);
    }
  }

  function onSquare(name: string): void {
    if (busy || finished || session.over) return;
    picker.hidden = true;
    if (selected && name !== selected && tryMove(selected, name)) return;
    selected = session.canSelect(name) && name !== selected ? name : null;
    render();
  }

  // Tap a piece then a square, or drag a piece onto a square.
  let dragFrom: string | null = null;
  let dragEndedAt = -Infinity;
  const squareAt = (x: number, y: number): string | undefined => (document.elementFromPoint(x, y)?.closest('.tf-ch-sq') as HTMLElement | null)?.dataset['square'];
  board.addEventListener('pointerdown', (e) => {
    const name = (e.target as HTMLElement).closest<HTMLElement>('.tf-ch-sq')?.dataset['square'];
    if (!name || busy || session.over) return;
    dragFrom = session.canSelect(name) ? name : null;
    (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
  });
  board.addEventListener('pointerup', (e) => {
    const name = squareAt(e.clientX, e.clientY);
    if (dragFrom && name && name !== dragFrom && !busy) {
      const from = dragFrom;
      dragFrom = null;
      if (!tryMove(from, name)) {
        selected = null;
        render();
      }
      dragEndedAt = performance.now();
      return;
    }
    dragFrom = null;
  });
  board.addEventListener('click', (e) => {
    if (performance.now() - dragEndedAt < 100) return;
    const name = (e.target as HTMLElement).closest<HTMLElement>('.tf-ch-sq')?.dataset['square'];
    if (name) onSquare(name);
  });

  hintBtn.addEventListener('click', () => {
    if (busy || session.over) return;
    const hint = session.hint();
    hintCount += 1;
    selected = null;
    hintSquares = hint.squares;
    const words = chessHintLine(req.companion?.id, hint.category, hintCount - 1, hint.piece);
    if (comp.has) {
      setNote('');
      comp.line(words);
      comp.el.scrollIntoView?.({ block: 'nearest' });
    } else setNote(words);
    render();
  });
  back.addEventListener('click', () => finish(false, true));
  go.addEventListener('click', () => finish(verdict, false));
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && !session.over && !showingAnswer && !el.inert) {
      e.stopImmediatePropagation();
      finish(false, true);
    }
  };
  window.addEventListener('keydown', onKey, true);
  setNote(lesson ? 'Tap a piece, then the square to move it. A wrong move costs nothing here.' : 'Tap a piece, then a square. You may drag too.');
  render();
}

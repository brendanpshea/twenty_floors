/**
 * The puzzle modal. `createPuzzleView(root).play(spec | instance, opts)` resolves with a PuzzleResult.
 * Pure view: all rules live in src/puzzles; this file owns time, layout and input.
 */
import './puzzles.css';
import {
  apply,
  generatePuzzle,
  gradeResult,
  hint,
  isFailed,
  isSolved,
  MOTE,
  mistakes as stateMistakes,
  prospectiveGrade,
  solve as solveFor,
  start,
  tilesLeft,
  timeThresholds,
  trayOf,
  orientations,
  stuckHint,
  stuckPenalty,
  strongboxBoardKey,
  vagueStuckLine,
  autoNudgeDue,
  pictureAssetPath,
  pictureCaption,
  pictureGroup,
  isPixelKey,
  isSceneKey,
  sceneUrl,
  abstractUrl,
  isAbstractKey,
  pixelIconUrl,
  withLockBonus,
} from '../../puzzles';
import type { Grade, PuzzleInstance, PuzzleKind, PuzzleMove, PuzzleResult, PuzzleSpec, PuzzleState } from '../../puzzles';
import type { PuzzleDressing, PuzzlePreview } from '../../core/types';
import { createBoard, runeLabel } from './boards';
import type { BoardSkin } from './boards';
import { buildCompanion } from './companion';
import { buildDressing, pictureUrl } from './dress';
import { buildPrize } from './prize';
import { withScreen } from './screenSpec';
import { describeHint } from '../../puzzles/hintText';
import { runeIconSet, wardDecal } from '../../puzzles/dressing';
import { RunClock } from './clock';
import type { Board } from './boards';
import { buildExplainerCard } from './explainer';
import { buildTutorial } from './tutorial';
import { hourglass, runeName } from './glyphs';
import { chestEl, chestStateFor, chestTypeFor } from './chestArt';
import { btn, fmtTime, h, reducedMotion } from './util';
import { inputText } from '../../input/device';

export interface PuzzleRewards {
  gold: string;
  silver: string;
  bronze: string;
  skip: string;
}

export interface PlayOptions {
  /** The chest's name, e.g. "Ironbound Chest". */
  title?: string;
  /** One line of flavour under the title. */
  flavor?: string;
  /** Offer "Force the lock" (default true). */
  allowSkip?: boolean;
  /** What each grade pays, shown beside the timer. */
  rewards?: PuzzleRewards;
  /** Kinds the player has already met; others get the first-time explainer. */
  seenKinds?: readonly PuzzleKind[];
  /** A boss chest: gilded frame and a "boss's hoard" line. */
  boss?: boolean;
  /** The locked-room vault chest (picks its painting). */
  vault?: boolean;
  /** Show the explainer even if the kind was seen (dev). */
  forceExplainer?: boolean;
  /** The hero's Intelligence bonus (rules perks.lockBonus): stretches the gold and silver windows and allows more tries. */
  lock?: { intMod: number; timeMult: number; extraAttempts: number };
  /** Called when the view showed a first-time explainer for this kind. */
  onExplainerShown?: (kind: PuzzleKind) => void;
  /** The chest's main reward as a silhouette that lights up when the lock opens. */
  preview?: PuzzlePreview;
  /** The floor's rug, wall-hanging style, rune icons and ward decal. Absent: the plain look. */
  dressing?: PuzzleDressing;
  /** The travelling companion: greets, reacts, gives the hints. Absent: no portrait, a plain hint note. */
  companion?: { id: string; name: string };
  /** Plain rune glyphs instead of the painted spell icons. */
  plainRunes?: boolean;
  /** Played at the inn: no loot rows, and leaving is free ("Leave" instead of "Force the lock"). */
  inn?: boolean;
  /** Dev: keep the solved screen this long (ms) before resolving (screenshots). */
  lingerMs?: number;
}

export interface PuzzleView {
  play(spec: PuzzleSpec | PuzzleInstance, opts?: PlayOptions): Promise<PuzzleResult>;
  /** Abandon the current puzzle; its promise resolves as skipped with no reward grade. */
  close(): void;
  /** Dev/test hooks used by the preview page. */
  debug: {
    /** Play this fraction (0..1) of the solver's moves through the normal input path. */
    autoplay(fraction: number): void;
    openSkipConfirm(): void;
    /** Press the Hint button. */
    hint(): void;
    /** Make one wrong move (runes: a clashing rune; wards: open a trap; others: nothing). */
    mistake(): void;
  };
}

const GRADE_LABEL: Record<Grade, string> = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze', none: 'Nothing' };

function isInstance(x: PuzzleSpec | PuzzleInstance): x is PuzzleInstance {
  return 'data' in x && 'solution' in x;
}

interface Active {
  finish(outcome: 'skipped'): void;
  autoplay(fraction: number): void;
  openSkip(): void;
  hint(): void;
  mistake(): void;
  dispose(): void;
}

export function createPuzzleView(root: HTMLElement): PuzzleView {
  let active: Active | null = null;

  function play(spec: PuzzleSpec | PuzzleInstance, opts: PlayOptions = {}): Promise<PuzzleResult> {
    active?.finish('skipped');
    active?.dispose();
    active = null;
    const made = isInstance(spec) ? spec : generatePuzzle(withScreen(spec, opts));
    const inst = opts.lock ? withLockBonus(made, opts.lock) : made;
    return new Promise<PuzzleResult>((resolve) => {
      active = mount(root, inst, opts, (r) => {
        active?.dispose();
        active = null;
        resolve(r);
      });
    });
  }

  return {
    play,
    close() {
      active?.finish('skipped');
    },
    debug: {
      autoplay: (f) => active?.autoplay(f),
      openSkipConfirm: () => active?.openSkip(),
      hint: () => active?.hint(),
      mistake: () => active?.mistake(),
    },
  };
}

function mount(root: HTMLElement, inst: PuzzleInstance, opts: PlayOptions, resolve: (r: PuzzleResult) => void): Active {
  const allowSkip = opts.allowSkip !== false;
  const rewards = opts.rewards;
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  // ----- session state -----
  let state: PuzzleState = start(inst);
  let carryMistakes = 0;
  let carryMoves = 0;
  let hintsUsed = 0;
  /** Strongbox: seconds the Stuck? presses added to the graded clock, the escalation in the current situation, and the early free nudge. */
  let penalty = 0;
  let stuck = { key: '', presses: 0 };
  let deadSince: number | null = null;
  let nudgeShown = false;
  let finished = false;
  let blockers = 0; // open dialogs (input is ignored while any is open)
  const clock = new RunClock(() => performance.now(), document.hidden);
  let resetArmed = false;
  let resetTimer = 0;

  const seconds = (): number => clock.seconds() + penalty;
  const liveMistakes = (): number => carryMistakes + stateMistakes(state);
  const liveMoves = (): number => carryMoves + state.moves;

  // ----- DOM -----
  const wrap = h('div', 'tf-pz');
  wrap.setAttribute('role', 'presentation');
  const panel = h('div', 'tf-pz-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  const titleText = opts.title ?? inst.title;
  const titleId = `tf-pz-title-${Math.random().toString(36).slice(2, 8)}`;
  panel.setAttribute('aria-labelledby', titleId);

  const head = h('header', 'tf-pz-head');
  const headText = h('div', 'tf-pz-headtext');
  if (opts.boss) {
    panel.classList.add('is-boss');
    headText.appendChild(h('div', 'tf-pz-boss', "The boss's hoard"));
  }
  if (opts.title) headText.appendChild(h('div', 'tf-pz-kicker', inst.title));
  const titleEl = h('h2', 'tf-pz-title', titleText);
  titleEl.id = titleId;
  headText.appendChild(titleEl);
  if (opts.flavor) headText.appendChild(h('p', 'tf-pz-flavor', opts.flavor));
  headText.appendChild(h('p', 'tf-pz-instruction', inst.instruction));
  if (opts.lock && opts.lock.intMod > 0 && (opts.lock.timeMult > 1 || opts.lock.extraAttempts > 0)) {
    const more = opts.lock.extraAttempts > 0 ? 'more time and tries' : 'more time';
    const chip = h('span', 'tf-pz-perk', `Int +${opts.lock.intMod}: ${more}`);
    chip.title = `+${Math.round((opts.lock.timeMult - 1) * 100)}% on gold and silver times${opts.lock.extraAttempts > 0 ? `, +${opts.lock.extraAttempts} tries or mistakes` : ''}`;
    headText.appendChild(chip);
  }
  const helpBtn = btn('tf-pz-icon', '?', () => openExplainer(false), 'How this lock works');
  const chest = chestEl(chestTypeFor({ title: titleText, boss: opts.boss, vault: opts.vault }));
  head.append(chest.el, headText, helpBtn);

  const main = h('div', 'tf-pz-main');
  const stage = h('div', 'tf-pz-stage');
  const side = h('aside', 'tf-pz-side');
  main.append(stage, side);

  const live = h('div', 'tf-pz-live');
  live.setAttribute('aria-live', 'polite');

  // The floor's skin: spell icons for the runes (unless plain runes are chosen), the trap decal for the wards.
  const plain = opts.plainRunes === true || storedFlag('tf-pz-plain-runes');
  const skin: BoardSkin = {};
  if (opts.dressing) {
    if (inst.kind === 'runes' && !plain) {
      const icons = runeIconSet(opts.dressing.theme, opts.dressing.seed, inst.data.n);
      if (icons) skin.runeIcons = icons;
    }
    if (inst.kind === 'wards') skin.wardDecal = wardDecal(opts.dressing.theme);
  }
  if (inst.kind === 'picturecross' && inst.data.picture) {
    if (isAbstractKey(inst.data.picture)) {
      // A procedural abstract composition: crisp squares; the colour ones in their own inks, the rest gilded.
      skin.pictureUrl = abstractUrl(inst.data.picture);
      if (!inst.data.palette) skin.pictureGilded = true;
    } else if (isPixelKey(inst.data.picture)) {
      // A hand-drawn pixel icon: drawn crisp (an SVG of squares), gilded like the silhouettes.
      skin.pictureUrl = pixelIconUrl(inst.data.picture);
      skin.pictureGilded = true;
    } else if (isSceneKey(inst.data.picture)) {
      // A hand-composed scene or sheet icon: crisp squares; the colour ones in their own inks, the rest gilded.
      skin.pictureUrl = sceneUrl(inst.data.picture);
      if (!inst.data.palette) skin.pictureGilded = true;
    } else {
      skin.pictureUrl = pictureUrl(pictureAssetPath(inst.data.picture));
      if (pictureGroup(inst.data.picture) === 'sil') skin.pictureGilded = true;
    }
    skin.pictureName = pictureCaption(inst.data.picture);
  }
  const symbolName = (i: number): string => runeLabel(skin, i) || runeName(i);
  const dressing = opts.dressing ? buildDressing(opts.dressing) : null;
  if (dressing) {
    dressing.applyTo(panel);
    panel.classList.add('is-dressed');
    stage.classList.add('is-dressed');
    stage.append(dressing.mat, dressing.left, dressing.right, dressing.band);
  }
  const prize = opts.preview ? buildPrize(opts.preview) : null;
  const comp = buildCompanion(opts.companion, () => fit());

  const board: Board = createBoard(
    inst,
    {
      dispatch: (m) => dispatch(m),
      state: () => state,
      say: (msg) => announce(msg),
    },
    skin,
  );
  stage.appendChild(board.el);
  if (board.tools) stage.appendChild(board.tools);

  // Timer block
  const th = timeThresholds(inst);
  const barMax = th.silver * 1.25;
  const timer = h('div', 'tf-pz-timer');
  const trow = h('div', 'tf-pz-trow');
  const timeText = h('span', 'tf-pz-time', '0:00');
  const hint0 = h('span', 'tf-pz-timehint', 'Timer starts on your first move');
  trow.append(hourglass(), timeText, hint0);
  const bar = h('div', 'tf-pz-bar');
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', `Gold under ${fmtTime(th.gold)}, silver under ${fmtTime(th.silver)}. The timer never ends the lock.`);
  const fill = h('div', 'tf-pz-fill');
  const markG = h('div', 'tf-pz-mark tf-pz-mark--gold');
  markG.style.left = `${(th.gold / barMax) * 100}%`;
  const markS = h('div', 'tf-pz-mark tf-pz-mark--silver');
  markS.style.left = `${(th.silver / barMax) * 100}%`;
  bar.append(fill, markG, markS);
  const labels = h('div', 'tf-pz-barlabels');
  const lg = h('span', 'tf-pz-barlabel', `Gold ${fmtTime(th.gold)}`);
  lg.style.left = `${(th.gold / barMax) * 100}%`;
  const ls = h('span', 'tf-pz-barlabel', `Silver ${fmtTime(th.silver)}`);
  ls.style.left = `${(th.silver / barMax) * 100}%`;
  labels.append(lg, ls);
  timer.append(trow, bar, labels);

  // Grades
  const gradesBox = h('div', 'tf-pz-grades');
  gradesBox.setAttribute('aria-label', 'What each grade pays');
  const rows: Record<string, HTMLElement> = {};
  const gradeRow = (key: 'gold' | 'silver' | 'bronze' | 'skip', name: string, when: string, pay: string | undefined): void => {
    const row = h('div', `tf-pz-grade tf-pz-grade--${key}`);
    row.appendChild(h('span', 'tf-pz-medal'));
    const txt = h('span', 'tf-pz-gtext');
    txt.appendChild(h('span', 'tf-pz-gname', name));
    txt.appendChild(h('span', 'tf-pz-gwhen', when));
    row.appendChild(txt);
    if (pay) row.appendChild(h('span', 'tf-pz-gpay', pay));
    rows[key] = row;
    gradesBox.appendChild(row);
  };
  gradeRow('gold', 'Gold', `under ${fmtTime(th.gold)}`, rewards?.gold);
  gradeRow('silver', 'Silver', `under ${fmtTime(th.silver)}`, rewards?.silver);
  gradeRow('bronze', 'Bronze', 'any time', rewards?.bronze);
  if (allowSkip && !opts.inn) gradeRow('skip', 'Forced', 'skip the puzzle', rewards?.skip);

  const meters = h('div', 'tf-pz-meters');

  const actions = h('div', 'tf-pz-actions');
  const hintBtn = h('button', 'tf-pz-btn tf-pz-btn--hint');
  hintBtn.type = 'button';
  hintBtn.addEventListener('click', () => useHint());
  const resetBtn = h('button', 'tf-pz-btn');
  resetBtn.type = 'button';
  resetBtn.addEventListener('click', () => reset());
  actions.append(hintBtn, resetBtn);
  const forceBtn = btn('tf-pz-btn tf-pz-btn--danger', opts.inn ? 'Leave' : 'Force the lock', () => openSkip());
  if (allowSkip) actions.appendChild(forceBtn);
  if (prize) side.append(prize.el);
  side.append(timer, gradesBox, meters, actions, comp.el);

  // Phones (portrait): the header folds to one line (tap to read how the lock works) and the board's tools and the
  // Hint / Reset / Force buttons ride in a dock pinned to the bottom of the panel.
  const dock = h('div', 'tf-pz-dock');
  let headOpen = false;
  headText.setAttribute('aria-expanded', 'false');
  headText.addEventListener('click', () => {
    if (panel.dataset['phone'] !== '1') return;
    headOpen = !headOpen;
    fit();
  });
  panel.append(head, main);
  wrap.append(panel, live);
  root.appendChild(wrap);

  // ----- HUD -----
  const meterEls = new Map<string, HTMLElement>();
  function meter(key: string, label: string, value: string, bump = false): void {
    let el = meterEls.get(key);
    if (!el) {
      el = h('div', 'tf-pz-meter');
      el.appendChild(h('span', 'tf-pz-mlabel'));
      el.appendChild(h('span', 'tf-pz-mvalue'));
      meters.appendChild(el);
      meterEls.set(key, el);
    }
    const [l, v] = [el.children[0] as HTMLElement, el.children[1] as HTMLElement];
    if (l.textContent !== label) l.textContent = label;
    if (v.textContent !== value) {
      v.textContent = value;
      if (bump && !reducedMotion()) {
        el.classList.remove('is-bump');
        void el.offsetWidth;
        el.classList.add('is-bump');
      }
    }
  }

  const isBox = state.kind === 'strongbox';
  function hintCostText(): string {
    if (isBox) return `+${stuckPenalty(stuckPresses() + 1)}s`;
    return hintsUsed === 0 ? 'best grade: silver' : 'best grade: bronze';
  }

  /** Stuck? presses so far in the situation the box is in now. */
  function stuckPresses(): number {
    return state.kind === 'strongbox' && stuck.key === strongboxBoardKey(state) ? stuck.presses : 0;
  }

  /** Early levels: a box that stays unsolvable for a while gets one free, vague nudge. */
  function autoNudge(): void {
    if (state.kind !== 'strongbox' || finished || blockers > 0) return;
    const now = clock.seconds();
    if (!state.dead || state.solved) {
      deadSince = null;
      nudgeShown = false;
      return;
    }
    deadSince = deadSince ?? now;
    if (!autoNudgeDue(inst.difficulty, deadSince, now, nudgeShown)) return;
    nudgeShown = true;
    const line = vagueStuckLine(state);
    if (!line) return;
    comp.line(line);
    revealCompanion();
  }

  let lastMistakeCount = 0;
  function refresh(): void {
    const t = seconds();
    timeText.textContent = fmtTime(t);
    fill.style.width = `${Math.min(1, t / barMax) * 100}%`;
    const zone = t <= th.gold ? 'gold' : t <= th.silver ? 'silver' : 'bronze';
    if (fill.dataset.zone !== zone) fill.dataset.zone = zone;
    hint0.hidden = clock.started;
    const moves = liveMoves();
    const g = prospectiveGrade(inst, { seconds: t, mistakes: liveMistakes(), hintsUsed, moves });
    for (const k of ['gold', 'silver', 'bronze'] as const) {
      rows[k]?.classList.toggle('is-now', k === g && !finished);
      rows[k]?.classList.toggle('is-lost', rank(k) > rank(g));
    }
    const mis = liveMistakes();
    switch (state.kind) {
      case 'tumblers':
        meter('left', 'Tries left', `${Math.max(0, state.inst.data.maxGuesses - state.guesses.length)} of ${state.inst.data.maxGuesses}`, false);
        meter('par', 'Gold', `within ${inst.parMoves ?? 0} tries`);
        break;
      case 'conduits':
        meter('turns', 'Turns', String(moves), false);
        meter('par', 'Gold', `within ${inst.parMoves ?? 0} turns`);
        break;
      case 'wards': {
        const marked = state.cells.filter((c) => c === 2 || c === 3).length;
        meter('traps', 'Traps left', String(Math.max(0, state.inst.data.mineCount - marked)));
        meter('mistakes', 'Mistakes', String(mis), mis > lastMistakeCount);
        break;
      }
      case 'potiondrop': {
        const motes = state.cells.filter((v) => v >= MOTE).length;
        meter('motes', 'Curses left', String(motes));
        meter('potions', 'Potions left', String(Math.max(0, state.inst.data.queue.length - state.next)));
        meter('mistakes', 'Mistakes', String(mis), mis > lastMistakeCount);
        break;
      }
      case 'strongbox':
        meter('left', 'Pieces to place', String(trayOf(state).length));
        meter('hints', 'Hint time', penalty ? `+${penalty}s` : 'none', false);
        break;
      case 'picturecross':
        meter('tiles', 'Tiles to fill', String(tilesLeft(state)));
        meter('mistakes', 'Mistakes', String(mis), mis > lastMistakeCount);
        break;
      default:
        meter('mistakes', 'Mistakes', String(mis), mis > lastMistakeCount);
    }
    lastMistakeCount = mis;
    hintBtn.textContent = '';
    hintBtn.append(h('span', 'tf-pz-bt', isBox ? 'Stuck?' : 'Hint'), h('span', 'tf-pz-bs', hintCostText()));
    hintBtn.setAttribute('aria-label', isBox ? `Stuck? Adds ${hintCostText().slice(1)} to your time` : `Hint, costs a grade: ${hintCostText()}`);
    autoNudge();
    resetBtn.textContent = state.kind === 'tumblers' ? 'Clear row' : resetArmed ? inputText('Sure? Tap again') : 'Reset';
    resetBtn.classList.toggle('is-armed', resetArmed);
  }
  const rank = (g: Grade): number => ({ gold: 0, silver: 1, bronze: 2, none: 3 })[g];

  function announce(msg: string): void {
    live.textContent = '';
    window.setTimeout(() => {
      live.textContent = msg;
    }, 30);
  }

  // ----- play -----
  function dispatch(move: PuzzleMove): void {
    if (finished || blockers > 0) return;
    clock.start();
    const before = state;
    state = apply(state, move);
    if (state === before) return;
    board.update(state);
    if (stateMistakes(state) > stateMistakes(before)) {
      announce(`Mistake. ${liveMistakes()} so far.`);
      comp.mistake(inst.kind);
      revealCompanion();
    }
    refresh();
    if (isSolved(state)) finish('solved');
    else if (isFailed(state)) finish('failed');
  }

  /** In the tall layout the bubble sits under the board: bring it into view when it has something to say (a hint, a mistake). */
  function revealCompanion(): void {
    if (panel.dataset.layout !== 'tall' || comp.el.hidden) return;
    window.requestAnimationFrame(() => comp.el.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' }));
  }

  /** Strongbox: each press in one situation says more (region, piece, the step) and adds more time. */
  function useStuck(): void {
    if (state.kind !== 'strongbox') return;
    const key = strongboxBoardKey(state);
    const press = (stuck.key === key ? stuck.presses : 0) + 1;
    const sh = stuckHint(state, press);
    if (!sh) {
      announce('Nothing left to reveal.');
      return;
    }
    clock.start();
    stuck = { key, presses: press };
    penalty += sh.penalty;
    if (sh.tier === 2) board.pointed?.(sh.move);
    if (sh.tier === 3) board.hinted?.(sh.move);
    comp.line(sh.text);
    revealCompanion();
    announce(`${sh.text} Plus ${sh.penalty} seconds.`);
    if (sh.tier === 3) dispatch(sh.move);
    refresh();
  }

  function useHint(): void {
    if (finished || blockers > 0) return;
    if (state.kind === 'strongbox') {
      useStuck();
      return;
    }
    const m = hint(state);
    if (!m) {
      announce('Nothing left to reveal.');
      return;
    }
    hintsUsed++;
    board.hinted?.(m);
    const words = describeHint(state, m, symbolName);
    dispatch(m);
    comp.hint(words);
    revealCompanion();
    announce(`Hint used. ${hintCostText()}.`);
    refresh();
  }

  function reset(): void {
    if (finished || blockers > 0) return;
    if (state.kind === 'tumblers') {
      board.clearInput?.();
      return;
    }
    if (!resetArmed) {
      resetArmed = true;
      window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        resetArmed = false;
        refresh();
      }, 2500);
      refresh();
      return;
    }
    resetArmed = false;
    window.clearTimeout(resetTimer);
    carryMistakes += stateMistakes(state);
    carryMoves += state.moves;
    state = start(inst);
    board.update(state);
    announce('Board reset. Mistakes and time are kept.');
    refresh();
  }

  // ----- overlays -----
  let overlay: HTMLElement | null = null;
  function showOverlay(el: HTMLElement): void {
    blockers++;
    clock.block();
    const veil = h('div', 'tf-pz-veil');
    veil.appendChild(el);
    overlay = veil;
    main.inert = true;
    head.inert = true;
    wrap.appendChild(veil);
    const f = el.querySelector<HTMLElement>('[data-autofocus]') ?? (el.matches('[data-autofocus]') ? el : null);
    (f ?? el).focus?.();
  }
  function hideOverlay(): void {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    clock.unblock();
    blockers = Math.max(0, blockers - 1);
    main.inert = false;
    head.inert = false;
    board.focus();
    refresh();
  }

  function openExplainer(first: boolean): void {
    if (finished || overlay) return;
    const card = buildExplainerCard(
      inst.kind,
      () => {
        hideOverlay();
        if (first) clock.start();
        refresh();
      },
      first,
      () => openPractice(first),
    );
    showOverlay(card);
  }

  /** The guided practice lock, over this one: the clock is held while it is open, then the explainer comes back. */
  function openPractice(first: boolean): void {
    hideOverlay();
    const tut = buildTutorial(inst.kind, () => {
      tut.dispose();
      hideOverlay();
      openExplainer(first);
    });
    showOverlay(tut.el);
  }

  function openSkip(): void {
    if (finished || overlay || !allowSkip) return;
    const card = h('div', 'tf-pz-card tf-pz-card--confirm');
    card.setAttribute('role', 'alertdialog');
    const heading = opts.inn ? 'Leave this puzzle?' : 'Force the lock?';
    card.setAttribute('aria-label', heading);
    card.appendChild(h('h3', 'tf-pz-card-title', heading));
    card.appendChild(
      h('p', 'tf-pz-card-text', opts.inn ? 'No harm done. Your level stays as it is.' : rewards?.skip ? `You get: ${rewards.skip}.` : 'Reduced reward.'),
    );
    const row = h('div', 'tf-pz-card-actions');
    const keep = btn('tf-pz-btn tf-pz-btn--primary', 'Keep trying', () => hideOverlay());
    keep.dataset.autofocus = '1';
    const force = btn('tf-pz-btn tf-pz-btn--danger', opts.inn ? 'Leave' : 'Force it', () => {
      hideOverlay();
      finish('skipped');
    });
    row.append(force, keep);
    card.appendChild(row);
    showOverlay(card);
  }

  // ----- finishing -----
  function raw(outcome: 'solved' | 'skipped' | 'failed'): PuzzleResult {
    return gradeResult(inst, {
      outcome,
      seconds: Math.round(clock.seconds() * 10) / 10,
      mistakes: liveMistakes(),
      hintsUsed,
      ...(penalty ? { penaltySeconds: penalty } : {}),
      moves: state.kind === 'tumblers' || state.kind === 'conduits' ? liveMoves() : 0,
    });
  }

  function finish(outcome: 'solved' | 'skipped' | 'failed'): void {
    if (finished) return;
    if (overlay) hideOverlayQuiet();
    const result = raw(outcome);
    clock.stop();
    finished = true;
    window.clearInterval(tick);
    chest.show(chestStateFor({ outcome }), outcome === 'solved' && !reducedMotion());
    if (outcome === 'skipped') {
      if (opts.lingerMs) window.setTimeout(() => resolve(result), opts.lingerMs);
      else resolve(result);
      return;
    }
    refresh();
    prize?.reveal(result.grade, outcome === 'solved');
    if (outcome === 'solved') comp.solve(inst.kind);
    const calm = reducedMotion();
    const fl = h('div', `tf-pz-flourish is-${outcome}${calm ? ' is-calm' : ''}`);
    fl.setAttribute('role', 'status');
    // The chest itself, big: open on a solve, pried open when forced or jammed.
    const big = chestEl(chestTypeFor({ title: titleText, boss: opts.boss, vault: opts.vault }));
    big.el.classList.add('tf-pz-chest--flourish');
    big.show(outcome === 'solved' ? 'open' : 'forced', !calm);
    fl.appendChild(big.el);
    const text =
      outcome === 'failed'
        ? 'The tumblers jam'
        : result.grade === 'none'
          ? 'Opened'
          : `${GRADE_LABEL[result.grade]}!`;
    fl.appendChild(h('div', `tf-pz-fgrade tf-pz-fgrade--${result.grade}`, text));
    const sub =
      outcome === 'failed'
        ? 'Out of tries.'
        : `${fmtTime(result.seconds + (result.penaltySeconds ?? 0))}${result.mistakes ? `, ${result.mistakes} mistake${result.mistakes > 1 ? 's' : ''}` : ''}${result.hintsUsed ? `, ${result.hintsUsed} hint${result.hintsUsed > 1 ? 's' : ''}` : ''}${result.penaltySeconds ? `, hints +${result.penaltySeconds}s` : ''}`;
    fl.appendChild(h('div', 'tf-pz-fsub', sub));
    if (outcome === 'solved' && skin.pictureName) fl.appendChild(h('div', 'tf-pz-fname', skin.pictureName));
    const pay = rewards && outcome === 'solved' && result.grade !== 'none' ? rewards[result.grade] : '';
    if (pay) fl.appendChild(h('div', 'tf-pz-fpay', pay));
    // The lit reward again, big, on the flourish: the silhouette under the veil would be dimmed.
    if (prize && outcome === 'solved') {
      const lit = prize.el.cloneNode(true) as HTMLElement;
      lit.classList.add('tf-pz-prize--flourish');
      fl.appendChild(lit);
    }
    wrap.appendChild(fl);
    main.inert = true;
    head.inert = true;
    announce(`${text} ${sub}`);
    // A Picture Lock first lets the filled tiles melt into the painted icon, then the flourish comes over it.
    const melt = inst.kind === 'picturecross' && outcome === 'solved' && skin.pictureUrl ? (calm ? 400 : 1500) : 0;
    if (melt) window.setTimeout(() => fl.classList.add('is-in'), melt);
    else requestAnimationFrame(() => fl.classList.add('is-in'));
    window.setTimeout(() => resolve(result), (calm ? 600 : 1100) + melt + (opts.lingerMs ?? 0));
  }

  function hideOverlayQuiet(): void {
    overlay?.remove();
    overlay = null;
    clock.unblock();
    blockers = Math.max(0, blockers - 1);
  }

  // ----- timers, visibility, layout, keys -----
  const tick = window.setInterval(refresh, 250);
  const onVisibility = (): void => {
    clock.setHidden(document.hidden);
    refresh();
  };
  document.addEventListener('visibilitychange', onVisibility);

  const MIN_CELL = 40;
  let fitAgain = 0;
  function fit(): void {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const wide = vw / vh >= 1.2;
    // Landscape phones: the header moves into the side column and the controls sit beside the board,
    // so the board can use the full height.
    const compact = wide && vh <= 520;
    panel.dataset.layout = wide ? 'wide' : 'tall';
    panel.dataset.compact = compact ? '1' : '0';
    if (compact && head.parentElement !== side) side.insertBefore(head, side.firstChild);
    else if (!compact && head.parentElement !== panel) panel.insertBefore(head, main);
    // The companion: in the side column, or (tall layout) between the board and the controls, so its bubble never covers the board.
    if (!wide && comp.el.parentElement !== main) main.insertBefore(comp.el, side);
    else if (wide && comp.el.parentElement !== side) side.appendChild(comp.el);
    const phone = !wide && vw <= 500;
    panel.dataset['phone'] = phone ? '1' : '0';
    head.classList.toggle('is-fold', phone && !headOpen);
    head.classList.toggle('is-open', phone && headOpen);
    if (phone) {
      headText.setAttribute('role', 'button');
      headText.tabIndex = 0;
      headText.setAttribute('aria-expanded', String(headOpen));
    } else {
      headText.removeAttribute('role');
      headText.removeAttribute('tabindex');
      headText.removeAttribute('aria-expanded');
    }
    if (phone) {
      if (dock.parentElement !== panel) panel.append(dock);
      if (board.tools && board.tools.parentElement !== dock) dock.append(board.tools);
      if (actions.parentElement !== dock) dock.append(actions);
    } else if (dock.parentElement) {
      if (board.tools && board.tools.parentElement !== stage) stage.append(board.tools);
      if (actions.parentElement !== side) side.insertBefore(actions, comp.el.parentElement === side ? comp.el : null);
      dock.remove();
    }
    const dockH = dock.offsetHeight;
    const maxH = vh - (phone ? 8 : 16);
    panel.style.maxHeight = `${maxH}px`;
    const cs = getComputedStyle(main);
    const pad = parseFloat(cs.paddingLeft) || 12;
    const gap = parseFloat(cs.columnGap) || parseFloat(cs.rowGap) || 12;
    // A big board (16 or more tiles a side) on a wide screen: the panel grows past its usual width, up to the screen's, so the tiles keep a playable size.
    panel.style.width = '';
    const sideW = side.offsetWidth;
    const sideRoom = dressing && wide && !compact ? 2 * 64 : 0;
    if (wide && !compact && board.cols > 20) {
      const need = Math.ceil(board.cols * (board.minCell ?? 28) + board.cols * 2 + 8) + sideW + gap + pad * 2 + sideRoom;
      if (need > panel.clientWidth) panel.style.width = `${Math.min(vw - 16, need)}px`;
    }
    const pw = panel.clientWidth;
    // The banners beside the board (wide layout) and the band above it (tall) take room from the board.
    const bandRoom = (dressing && !wide ? dressing.band.offsetHeight + 12 : 0) + (!wide && !comp.el.hidden ? comp.el.offsetHeight : 0);
    let sw: number;
    let sh: number;
    let rows = board.rows + board.toolRows;
    if (compact) {
      sw = pw - side.offsetWidth - gap - pad * 2 - (board.tools ? 112 : 0);
      sh = maxH - pad * 2 - 2;
      rows = board.rows;
    } else if (wide) {
      sw = pw - side.offsetWidth - gap - pad * 2 - sideRoom;
      // (a tall board also leaves room for the hint line under its tools)
      sh = maxH - head.offsetHeight - pad * 2 - (rows > 22 ? 36 : 0);
    } else {
      sw = pw - pad * 2;
      sh = phone
        ? maxH - head.offsetHeight - dock.offsetHeight - pad * 2 - bandRoom - 2
        : maxH - head.offsetHeight - side.offsetHeight - gap - pad * 2 - bandRoom;
      if (phone) rows = board.rows;
    }
    // The potion flask (6 columns) and its queue share the width on a phone: 6 columns + a 2-wide queue + frame.
    const potionPhone = phone && inst.kind === 'potiondrop';
    const byWidth = potionPhone ? Math.floor((sw - 18) / (inst.data.w + 2)) : Math.floor((sw - board.cols * 2 - 8) / board.cols);
    const fitted = Math.min(byWidth, (sh - rows * 2 - 8) / rows, 88);
    // Never below 40 px when the width allows it: the panel scrolls instead of shrinking the targets.
    // Phones: the potion flask's columns are tap targets, so they stay 44 px wide (the stage scrolls if it is then too tall).
    const minCell = potionPhone ? 44 : (board.minCell ?? MIN_CELL);
    const cell = Math.max(Math.floor(fitted), Math.min(minCell, byWidth), Math.min(28, board.minCell ?? 28));
    board.setCell(cell);
    // The dock's height follows the cell size (the rune palette): measure once more when it changed.
    if (phone && fitAgain < 2 && Math.abs(dock.offsetHeight - dockH) > 2) {
      fitAgain++;
      fit();
      fitAgain--;
    }
  }
  const onResize = (): void => fit();
  window.addEventListener('resize', onResize);
  window.visualViewport?.addEventListener('resize', onResize);

  const onKey = (e: KeyboardEvent): void => {
    if (finished) {
      e.stopPropagation();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (overlay) hideOverlay();
      else openSkip();
      return;
    }
    if (e.key === 'Tab') {
      const scope: HTMLElement = overlay ?? panel;
      const items = Array.from(scope.querySelectorAll<HTMLElement>('button, [tabindex]')).filter(
        (n) => !(n as HTMLButtonElement).disabled && n.tabIndex >= 0 && n.offsetParent !== null && !n.closest('[inert]'),
      );
      if (items.length === 0) return;
      const first = items[0] as HTMLElement;
      const last = items[items.length - 1] as HTMLElement;
      const act = document.activeElement;
      if (e.shiftKey && (act === first || !scope.contains(act))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (act === last || !scope.contains(act))) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    if (overlay) return;
    const t = e.target as HTMLElement | null;
    // Keys belong to the board when focus is on its cells or its palette.
    if (t && (stage.contains(t) || t === document.body)) {
      if (e.key === 'Enter' && t.closest('.tf-pz-key')) return;
      if (board.onKey(e)) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
  };
  wrap.addEventListener('keydown', onKey);
  // Keep game hotkeys from seeing our keys.
  wrap.addEventListener('keyup', (e) => e.stopPropagation());
  wrap.addEventListener('pointerdown', (e) => e.stopPropagation());

  // ----- go -----
  const wantsExplainer = opts.forceExplainer === true || !(opts.seenKinds ?? []).includes(inst.kind);
  refresh();
  fit();
  requestAnimationFrame(() => {
    fit();
    wrap.classList.add('is-in');
    comp.greet(inst.kind);
    if (wantsExplainer) {
      opts.onExplainerShown?.(inst.kind);
      openExplainer(true);
    } else board.focus();
  });
  window.setTimeout(fit, 120);
  board.update(state);

  return {
    finish(outcome) {
      finish(outcome);
    },
    autoplay(fraction) {
      if (overlay) hideOverlay();
      const moves = solveMoves();
      const n = Math.round(moves.length * Math.max(0, Math.min(1, fraction)));
      for (let i = 0; i < n; i++) dispatch(moves[i] as PuzzleMove);
    },
    openSkip,
    hint() {
      if (overlay) hideOverlay();
      useHint();
    },
    mistake() {
      if (overlay) hideOverlay();
      const m = wrongMove();
      if (m) dispatch(m);
    },
    dispose() {
      window.clearInterval(tick);
      window.clearTimeout(resetTimer);
      comp.dispose();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      wrap.remove();
      if (previousFocus && document.contains(previousFocus)) previousFocus.focus?.();
    },
  };

  /** A move that is certainly a mistake (dev preview only). */
  function wrongMove(): PuzzleMove | null {
    if (state.kind === 'runes') {
      const i = state.grid.findIndex((v, k) => v === 0 && k >= 0);
      if (i < 0) return null;
      const right = state.inst.solution[i] as number;
      return { type: 'place', cell: i, value: (right % state.inst.data.n) + 1 };
    }
    if (state.kind === 'wards') {
      const cells = state.cells;
      const i = state.inst.solution.findIndex((t, k) => t && cells[k] === 0);
      return i < 0 ? null : { type: 'open', cell: i };
    }
    if (state.kind === 'picturecross') {
      const i = state.cells.findIndex((v, k) => v === 0 && !state.inst.solution[k]);
      return i < 0 ? null : { type: 'mark', cell: i, value: 1 };
    }
    if (state.kind === 'strongbox') {
      // The first legal placement that leaves the box unsolvable (no mistake counts, but the box is dead).
      for (const t of trayOf(state)) {
        const piece = state.inst.data.pieces[t];
        if (!piece) continue;
        for (const o of orientations(piece.cells, state.inst.data.flips)) {
          for (let r = 0; r < state.inst.data.h; r++) {
            for (let c = 0; c < state.inst.data.w; c++) {
              const m: PuzzleMove = { type: 'pack', piece: t, r, c, rot: o.rot, flip: o.flip };
              const next = apply(state, m);
              if (next !== state && next.kind === 'strongbox' && next.dead) return m;
            }
          }
        }
      }
    }
    if (state.kind === 'potiondrop') {
      // The first drop that leaves the board unwinnable.
      for (const rot of [0, 1, 2, 3] as const) {
        for (let x = 0; x <= 5; x++) {
          const m: PuzzleMove = { type: 'drop', x, rot };
          const next = apply(state, m);
          if (next !== state && next.mistakes > state.mistakes) return m;
        }
      }
    }
    return null;
  }

  function solveMoves(): PuzzleMove[] {
    return solveFor(inst);
  }
}

/** A boolean setting kept in localStorage (a missing or blocked store reads as off). */
function storedFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

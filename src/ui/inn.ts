import './inn.css';
import type { InnAfter, InnChoice, InnGameCard, InnModel, InnPictures, InnResultView } from '../core/types';
import { CHESS_SET_CYCLE, INN_STEP_MAX, chessSetLabel, pictureLevel, playLevel, stepOffset } from '../rules/inn';
import { button, h } from './dom';
import { emberLayer } from './embers';
import { createIcon } from './icons';

/**
 * The inn: a cosy board of every sub-game, each a card with its name, one line, the player's level, an Easier / Harder stepper for
 * practice and a Play button. Escape goes back to the title. After a game, a small card offers Another, the inn or the title.
 * Textual content only (textContent), no innerHTML.
 */

const PICTURES: readonly InnPictures[] = ['auto', 'bw', 'colour'];
const PICTURE_LABEL: Record<InnPictures, string> = { auto: 'Automatic', bw: 'Black and white', colour: 'Colour' };

function scaffold(kind: string): HTMLElement {
  const root = h('div', `tf-screen tf-screen--inn tf-screen--inn-${kind}`);
  const bg = h('div', 'tf-backdrop tf-inn-bg');
  bg.setAttribute('aria-hidden', 'true');
  bg.append(h('div', 'tf-inn-hearth'), h('div', 'tf-backdrop-vignette'), emberLayer());
  root.append(bg);
  return root;
}

function heading(model: Pick<InnModel, 'name' | 'line'>): HTMLElement {
  const head = h('header', 'tf-inn-head');
  const mark = h('span', 'tf-inn-mark');
  mark.setAttribute('aria-hidden', 'true');
  mark.append(createIcon('fire', 'tf-icon'));
  head.append(mark, h('h1', 'tf-inn-name', model.name), h('p', 'tf-inn-line', model.line));
  return head;
}

function gameCard(g: InnGameCard, play: (c: Extract<InnChoice, { action: 'play' }>) => void): { el: HTMLElement; go: HTMLButtonElement } {
  const el = h('section', `tf-inn-card tf-inn-card--${g.group}`);
  el.dataset['game'] = g.id;
  el.setAttribute('aria-label', g.name);
  let offset = 0;
  let pictures: InnPictures = 'auto';
  let setIndex = 0;

  const top = h('div', 'tf-inn-card-top');
  top.append(h('h3', 'tf-inn-card-name', g.name), h('span', 'tf-inn-level', `Level ${g.level}`));
  const blurb = h('p', 'tf-inn-card-blurb', g.blurb);

  const down = button('tf-btn tf-btn--small tf-inn-step', 'Easier', () => change(-1));
  down.dataset['key'] = `easier-${g.id}`;
  const up = button('tf-btn tf-btn--small tf-inn-step', 'Harder', () => change(1));
  up.dataset['key'] = `harder-${g.id}`;
  const mid = h('span', 'tf-inn-playing');
  mid.setAttribute('role', 'status');
  const stepper = h('div', 'tf-inn-stepper');
  stepper.setAttribute('role', 'group');
  stepper.setAttribute('aria-label', `${g.name} difficulty`);
  stepper.append(down, mid, up);

  // The one extra choice some games have: Picture Lock's pictures, the chess piece set.
  let extra: HTMLButtonElement | null = null;
  if (g.id === 'picturecross') {
    extra = button('tf-btn tf-btn--small tf-inn-option', '', () => {
      pictures = PICTURES[(PICTURES.indexOf(pictures) + 1) % PICTURES.length] as InnPictures;
      refresh();
    });
    extra.dataset['key'] = 'pictures';
  } else if (g.id === 'chess') {
    extra = button('tf-btn tf-btn--small tf-inn-option', '', () => {
      setIndex = (setIndex + 1) % CHESS_SET_CYCLE.length;
      refresh();
    });
    extra.dataset['key'] = 'pieces';
  }

  const go = button('tf-btn tf-btn--primary tf-inn-play', 'Play', () =>
    play({
      action: 'play',
      game: g.id,
      offset,
      ...(g.id === 'picturecross' ? { pictures } : {}),
      ...(g.id === 'chess' ? { chessSet: CHESS_SET_CYCLE[setIndex] } : {}),
    }),
  );
  go.dataset['key'] = `play-${g.id}`;
  go.setAttribute('aria-label', `Play ${g.name}`);

  function level(): number {
    const base = playLevel(g.level, offset);
    return g.id === 'picturecross' ? pictureLevel(base, pictures) : base;
  }
  function refresh(): void {
    const at = level();
    mid.textContent = `Level ${at}`;
    mid.classList.toggle('is-off', at !== g.level);
    down.disabled = offset <= -INN_STEP_MAX || playLevel(g.level, offset - 1) === playLevel(g.level, offset);
    up.disabled = offset >= INN_STEP_MAX || playLevel(g.level, offset + 1) === playLevel(g.level, offset);
    if (g.id === 'picturecross' && extra) extra.textContent = `Pictures: ${PICTURE_LABEL[pictures]}`;
    if (g.id === 'chess' && extra) extra.textContent = `Pieces: ${chessSetLabel(CHESS_SET_CYCLE[setIndex])}`;
  }
  function change(delta: number): void {
    offset = stepOffset(offset, delta);
    refresh();
  }
  refresh();

  const controls = h('div', 'tf-inn-controls');
  controls.append(stepper, ...(extra ? [extra] : []), go);
  el.append(top, blurb, controls);
  return { el, go };
}

/** The inn screen. Resolves once, with a game to play or back to the title. */
export function buildInn(model: InnModel, done: (choice: InnChoice) => void): HTMLElement {
  const root = scaffold('board');
  const main = h('main', 'tf-inn');
  main.append(heading(model));

  const groups: { key: InnGameCard['group']; label: string }[] = [
    { key: 'puzzle', label: 'Chest locks' },
    { key: 'parley', label: 'Table games' },
  ];
  let firstPlay: HTMLButtonElement | null = null;
  for (const g of groups) {
    const games = model.games.filter((x) => x.group === g.key);
    if (games.length === 0) continue;
    const section = h('section', 'tf-inn-group');
    section.append(h('h2', 'tf-inn-group-label', g.label));
    const grid = h('div', 'tf-inn-grid');
    for (const game of games) {
      const card = gameCard(game, done);
      firstPlay ??= card.go;
      grid.append(card.el);
    }
    section.append(grid);
    main.append(section);
  }

  const foot = h('footer', 'tf-inn-foot');
  const back = button('tf-btn tf-inn-back', 'Back to title', () => done({ action: 'title' }));
  back.dataset['key'] = 'back';
  foot.append(back);
  main.append(foot);
  root.append(main);
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    done({ action: 'title' });
  });
  const f = firstPlay;
  if (f) queueMicrotask(() => f.focus({ preventScroll: true }));
  return root;
}

/** The card after a game: how it went, the level, and Another / Back to the inn / Back to title. */
export function buildInnResult(view: InnResultView, done: (choice: InnAfter) => void): HTMLElement {
  const root = scaffold('result');
  const main = h('main', 'tf-inn tf-inn--result');
  const card = h('section', `tf-inn-result ${view.won ? 'is-won' : 'is-lost'}`);
  card.setAttribute('role', 'status');
  card.append(h('div', 'tf-inn-result-game', view.game), h('h2', 'tf-inn-result-head', view.headline));
  if (view.detail) card.append(h('p', 'tf-inn-result-detail', view.detail));
  const level =
    view.levelAfter > view.levelBefore
      ? `Your level went up: ${view.levelBefore} to ${view.levelAfter}.`
      : view.levelAfter < view.levelBefore
        ? `Your level went down: ${view.levelBefore} to ${view.levelAfter}.`
        : `Your level is still ${view.levelAfter}.`;
  card.append(h('p', 'tf-inn-result-level', `Played at level ${view.played}. ${level}`));
  const row = h('div', 'tf-inn-result-btns');
  const again = button('tf-btn tf-btn--primary tf-btn--xl', 'Another', () => done('again'));
  again.dataset['key'] = 'again';
  const inn = button('tf-btn', 'Back to the inn', () => done('inn'));
  inn.dataset['key'] = 'inn';
  const title = button('tf-btn tf-btn--quiet', 'Back to title', () => done('title'));
  title.dataset['key'] = 'title';
  row.append(again, inn, title);
  card.append(row);
  main.append(card);
  root.append(main);
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    done('inn');
  });
  queueMicrotask(() => again.focus({ preventScroll: true }));
  return root;
}

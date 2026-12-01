import { dragonTint, heroPortraitId, largePortraitEl, largeUrl } from './portraits';
import type { AnimationSpeed, ChatterMode, HelpMode, MenuResult, QualityLevel, SaveSlotView, TitleChoice, VictorySummary } from '../core/types';
import type { MusicPanelApi } from '../audio/music/controller';
import { buildHowTo } from './help';
import { buildMusicPanel } from './musicPanel';
import { button, h } from './dom';
import { createIcon } from './icons';

/** Full-screen scaffold with the shared atmospheric backdrop. */
function screen(kind: string): HTMLElement {
  const root = h('div', `tf-screen tf-screen--${kind}`);
  const bg = h('div', 'tf-backdrop');
  bg.setAttribute('aria-hidden', 'true');
  bg.append(h('div', 'tf-backdrop-arch'), h('div', 'tf-backdrop-steps'), h('div', 'tf-backdrop-vignette'));
  const embers = h('div', 'tf-embers');
  for (let i = 0; i < 14; i++) {
    const e = h('span', 'tf-ember');
    e.style.setProperty('--x', `${(i * 37 + 11) % 100}%`);
    e.style.setProperty('--d', `${7 + ((i * 5) % 9)}s`);
    e.style.setProperty('--delay', `${-((i * 3) % 11)}s`);
    e.style.setProperty('--s', `${2 + (i % 3)}px`);
    embers.append(e);
  }
  bg.append(embers);
  root.append(bg);
  return root;
}

function savedLabel(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function slotCard(v: SaveSlotView, pick: (action: TitleChoice['action']) => void): { el: HTMLElement; first: HTMLButtonElement } {
  const el = h('section', `tf-slot tf-slot--${v.state}`);
  el.dataset['slot'] = String(v.slot);
  el.setAttribute('aria-label', `Slot ${v.slot}`);
  el.append(h('h2', 'tf-slot-num', `Slot ${v.slot}`));
  const body = h('div', 'tf-slot-body');
  const actions = h('div', 'tf-slot-actions');
  let first: HTMLButtonElement;
  if (v.state === 'filled') {
    body.append(h('div', 'tf-slot-hero', v.hero ?? ''));
    body.append(h('div', 'tf-slot-line', `${v.className ?? ''} level ${v.level ?? 1}`.trim()));
    body.append(h('div', 'tf-slot-line', `Floor ${v.depth ?? 1}${v.theme ? `, ${v.theme}` : ''}`));
    if (v.companion) body.append(h('div', 'tf-slot-line', `With ${v.companion}`));
    const when = savedLabel(v.savedAt);
    if (when) body.append(h('div', 'tf-slot-when', `Saved ${when}`));
    first = button('tf-btn tf-btn--primary', 'Continue', () => pick('continue'));
    first.dataset['key'] = `continue-${v.slot}`;
    const fresh = button('tf-btn', 'New game', () => pick('new'));
    fresh.dataset['key'] = `new-${v.slot}`;
    const del = button('tf-btn tf-btn--danger', 'Delete', () => pick('delete'));
    del.dataset['key'] = `delete-${v.slot}`;
    actions.append(first, fresh, del);
  } else if (v.state === 'damaged') {
    body.append(h('div', 'tf-slot-hero', 'Damaged save'));
    body.append(h('div', 'tf-slot-line', 'It cannot be read.'));
    first = button('tf-btn tf-btn--danger', 'Delete', () => pick('delete'));
    first.dataset['key'] = `delete-${v.slot}`;
    actions.append(first);
  } else {
    body.append(h('div', 'tf-slot-hero tf-slot-hero--empty', 'Empty'));
    first = button('tf-btn tf-btn--primary', 'New game', () => pick('new'));
    first.dataset['key'] = `new-${v.slot}`;
    actions.append(first);
  }
  if (v.victories) body.append(h('div', 'tf-slot-wins', `Victories: ${v.victories}`));
  el.append(body, actions);
  return { el, first };
}

export function buildTitle(
  slots: SaveSlotView[],
  done: (choice: TitleChoice) => void,
  confirmAction?: (choice: TitleChoice) => Promise<boolean>,
): HTMLElement {
  const root = screen('title');
  const box = h('main', 'tf-title');
  const crest = h('div', 'tf-title-crest');
  crest.append(createIcon('stairs', 'tf-icon'));
  const name = h('h1', 'tf-title-name');
  name.append(h('span', 'tf-title-pre', 'Twenty'), h('span', 'tf-title-main', 'Floors'));
  const pitch = h(
    'p',
    'tf-title-pitch',
    'One hero. Twenty floors. Descend and survive.',
  );
  const row = h('div', 'tf-slots');
  let busy = false;
  let focusTarget: HTMLButtonElement | null = null;
  for (const v of slots) {
    const card = slotCard(v, (action) => {
      if (busy) return;
      const choice: TitleChoice = { action, slot: v.slot };
      if (action === 'continue' || !confirmAction) {
        done(choice);
        return;
      }
      busy = true;
      void confirmAction(choice).then(
        (ok) => {
          busy = false;
          if (ok) done(choice);
        },
        () => {
          busy = false;
        },
      );
    });
    row.append(card.el);
    // Focus the first Continue, else the first New game; never a Delete.
    if (v.state === 'filled' && (!focusTarget || !focusTarget.dataset['key']?.startsWith('continue'))) focusTarget = card.first;
    else if (v.state === 'empty' && !focusTarget) focusTarget = card.first;
  }
  box.append(crest, name, h('div', 'tf-rule'), pitch, row);
  const foot = h('footer', 'tf-foot');
  foot.append(
    h('span', undefined, 'Uses material from the SRD 5.2, CC-BY-4.0.'),
    h('span', undefined, 'Free and open source (MIT).'),
  );
  root.append(box, foot);
  const f = focusTarget as HTMLButtonElement | null;
  if (f) queueMicrotask(() => f.focus({ preventScroll: true }));
  return root;
}

export function buildDeath(
  info: { depth: number; killedBy: string },
  done: (choice: 'retry' | 'quit') => void,
): HTMLElement {
  const root = screen('death');
  const box = h('main', 'tf-end');
  const skull = h('div', 'tf-end-icon');
  skull.append(createIcon('skull', 'tf-icon'));
  const title = h('h1', 'tf-end-title', 'You have fallen');
  const line = h('p', 'tf-end-line');
  line.append(
    document.createTextNode(`On floor ${info.depth}, slain by `),
    h('strong', undefined, info.killedBy),
    document.createTextNode('.'),
  );
  const note = h('p', 'tf-end-note', 'The floor restarts from its entrance.');
  const menu = h('div', 'tf-title-menu');
  const retry = button('tf-btn tf-btn--primary tf-btn--xl', 'Try the floor again', () => done('retry'));
  const quit = button('tf-btn tf-btn--xl', 'Abandon run', () => done('quit'));
  menu.append(retry, quit);
  box.append(skull, title, h('div', 'tf-rule'), line, note, menu);
  root.append(box);
  queueMicrotask(() => retry.focus({ preventScroll: true }));
  return root;
}

/** "1 h 12 min" / "47 min". */
export function playTimeLabel(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60000));
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
}

/**
 * The victory screen: the dragon falls, the hoard, and the run in a few lines (hero, companion, time, floors cleared at the first
 * try, falls, gold, the best item found, the dragon defeated, this slot's victories). "Start a new run" begins a new hero in the
 * same slot; the other button goes back to the title.
 */
export function buildVictory(info: { floorsCleared: number; summary?: VictorySummary }, done: (choice: 'new' | 'title') => void): HTMLElement {
  const root = screen('victory');
  const box = h('main', 'tf-end tf-end--victory');
  const icon = h('div', 'tf-end-icon');
  icon.append(createIcon('star', 'tf-icon'));
  const sum = info.summary;
  const title = h('h1', 'tf-end-title', 'Victory');
  const line = h('p', 'tf-end-line');
  if (sum?.dragon) {
    line.append(document.createTextNode('The '), h('strong', undefined, `${sum.dragon} Dragon`), document.createTextNode(' falls, and its hoard is yours.'));
  } else {
    line.textContent = `You cleared ${info.floorsCleared} floor${info.floorsCleared === 1 ? '' : 's'} and escaped.`;
  }
  const note = h('p', 'tf-end-note', 'Gold enough to be worth all twenty floors. The dungeon is quiet at last.');
  box.append(icon, title, h('div', 'tf-rule'), line, note);
  if (sum?.dragon) {
    // The dragon, tinted toward this run's colour, beside the hero's face: the only large portraits on the victory screen.
    const faces = h('div', 'tf-end-faces');
    const dragon = largePortraitEl('dragon', 152, `The ${sum.dragon} Dragon`);
    dragon.classList.add('tf-portrait--dragon');
    const tint = dragonTint(sum.dragon);
    if (tint) {
      dragon.style.setProperty('--tf-tint', tint.color);
      dragon.style.setProperty('--tf-mask', `url("${largeUrl('dragon')}")`);
      if (tint.filter) dragon.style.filter = tint.filter;
    }
    faces.append(dragon, largePortraitEl(heroPortraitId({ speciesId: sum.speciesId ?? '', ...(sum.portrait ? { portrait: sum.portrait } : {}) }), 104, sum.hero));
    box.insertBefore(faces, title);
  }
  if (sum) {
    const list = h('dl', 'tf-sum');
    const row = (k: string, v: string): void => {
      list.append(h('dt', undefined, k), h('dd', undefined, v));
    };
    row('Hero', `${sum.hero}, ${sum.speciesName} ${sum.className}, level ${sum.level}`);
    if (sum.companion) row('Companion', sum.companion);
    if (sum.playMs !== undefined) row('Time', playTimeLabel(sum.playMs));
    row('Floors cleared first try', `${sum.firstTryFloors} of ${sum.floorsCleared}`);
    row('Falls and retries', String(sum.deaths));
    row('Gold', String(sum.gold));
    if (sum.bestItem) row('Best item', `${sum.bestItem.name} (${sum.bestItem.rarity})`);
    if (sum.dragon) row('Dragon defeated', `${sum.dragon} dragon`);
    row('Victories in this slot', String(sum.victories));
    box.append(list);
  }
  const menu = h('div', 'tf-title-menu tf-end-menu');
  const fresh = button('tf-btn tf-btn--primary tf-btn--xl', 'Start a new run', () => done('new'));
  fresh.dataset['key'] = 'new-run';
  const back = button('tf-btn tf-btn--xl', 'Back to the title', () => done('title'));
  back.dataset['key'] = 'title';
  menu.append(fresh, back);
  box.append(menu);
  root.append(box);
  queueMicrotask(() => fresh.focus({ preventScroll: true }));
  return root;
}

export function buildMenu(
  state: { quality: QualityLevel; auto?: boolean; depth: number; muted?: boolean; help?: HelpMode; speed?: AnimationSpeed; chatter?: ChatterMode; blood?: boolean; followEnemyTurns?: boolean; music?: MusicPanelApi | null },
  done: (r: MenuResult) => void,
): HTMLElement {
  const root = h('div', 'tf-screen tf-screen--menu');
  root.tabIndex = -1;
  const box = h('div', 'tf-modal');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'Paused');
  root.append(box);
  let confirming = false;

  const main = (): void => {
    confirming = false;
    box.replaceChildren();
    box.append(h('h1', 'tf-modal-title', 'Paused'), h('p', 'tf-modal-sub', `Floor ${state.depth}`), h('div', 'tf-rule'));
    const resume = button('tf-btn tf-btn--primary tf-btn--xl', 'Resume', () => done({ type: 'resume' }));
    resume.dataset['key'] = 'resume';
    const gfx = h('div', 'tf-modal-group');
    gfx.append(h('div', 'tf-modal-label', 'Graphics quality'));
    const seg = h('div', 'tf-seg tf-seg--wide');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Graphics quality');
    const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
    for (const level of ['auto', 'low', 'medium', 'high'] as const) {
      const on = level === 'auto' ? state.auto === true : state.auto !== true && level === state.quality;
      const b = h('button', `tf-seg-btn${on ? ' is-active' : ''}`, level === 'auto' ? `Auto (${cap(state.quality)})` : cap(level));
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(on));
      b.dataset['key'] = `quality-${level}`;
      b.addEventListener('click', () => {
        if (!on) done({ type: 'quality', level });
      });
      seg.append(b);
    }
    gfx.append(seg);
    let sound: HTMLElement | null = null;
    if (state.muted !== undefined) {
      const muted = state.muted;
      sound = h('div', 'tf-modal-group');
      sound.append(h('div', 'tf-modal-label', 'Sound'));
      const sseg = h('div', 'tf-seg tf-seg--wide');
      sseg.setAttribute('role', 'radiogroup');
      sseg.setAttribute('aria-label', 'Sound');
      for (const on of [true, false]) {
        const active = on === !muted;
        const b = h('button', `tf-seg-btn${active ? ' is-active' : ''}`, on ? 'On' : 'Off');
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(active));
        b.dataset['key'] = `sound-${on ? 'on' : 'off'}`;
        b.addEventListener('click', () => {
          if (!active) done({ type: 'sound', muted: !on });
        });
        sseg.append(b);
      }
      sound.append(sseg);
    }
    const row = <T extends string>(
      label: string,
      items: { key: T; label: string }[],
      active: T,
      prefix: string,
      pick: (k: T) => MenuResult,
    ): HTMLElement => {
      const g = h('div', 'tf-modal-group');
      g.append(h('div', 'tf-modal-label', label));
      const sg = h('div', 'tf-seg tf-seg--wide');
      sg.setAttribute('role', 'radiogroup');
      sg.setAttribute('aria-label', label);
      for (const it of items) {
        const on = it.key === active;
        const b = h('button', `tf-seg-btn${on ? ' is-active' : ''}`, it.label);
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(on));
        b.dataset['key'] = `${prefix}-${it.key}`;
        b.addEventListener('click', () => {
          if (!on) done(pick(it.key));
        });
        sg.append(b);
      }
      g.append(sg);
      return g;
    };
    const help =
      state.help !== undefined
        ? row<HelpMode>(
            'Help',
            [
              { key: 'guided', label: 'Guided' },
              { key: 'standard', label: 'Standard' },
            ],
            state.help,
            'help',
            (mode) => ({ type: 'help', mode }),
          )
        : null;
    const speed =
      state.speed !== undefined
        ? row<AnimationSpeed>(
            'Animation speed',
            [
              { key: 'normal', label: 'Normal' },
              { key: 'fast', label: 'Fast' },
              { key: 'skip', label: 'Skip' },
            ],
            state.speed,
            'speed',
            (sp) => ({ type: 'speed', speed: sp }),
          )
        : null;
    const chatter =
      state.chatter !== undefined
        ? row<ChatterMode>(
            'Companion chatter',
            [
              { key: 'on', label: 'On' },
              { key: 'fewer', label: 'Fewer' },
              { key: 'off', label: 'Off' },
            ],
            state.chatter,
            'chatter',
            (mode) => ({ type: 'chatter', mode }),
          )
        : null;
    const blood =
      state.blood !== undefined
        ? row<'on' | 'off'>(
            'Blood',
            [
              { key: 'on', label: 'On' },
              { key: 'off', label: 'Off' },
            ],
            state.blood ? 'on' : 'off',
            'blood',
            (k) => ({ type: 'blood', on: k === 'on' }),
          )
        : null;
    const followEnemy =
      state.followEnemyTurns !== undefined
        ? row<'on' | 'off'>(
            'Camera follows enemy turns',
            [
              { key: 'on', label: 'On' },
              { key: 'off', label: 'Off' },
            ],
            state.followEnemyTurns ? 'on' : 'off',
            'followEnemyTurns',
            (k) => ({ type: 'followEnemyTurns', on: k === 'on' }),
          )
        : null;
    const how = button('tf-btn', 'How to play', () => openHowTo(false));
    how.dataset['key'] = 'howto';
    const controls = button('tf-btn', 'Controls', () => openHowTo(true));
    controls.dataset['key'] = 'controls';
    const abandon = button('tf-btn tf-btn--danger', 'Abandon run', confirm);
    abandon.dataset['key'] = 'abandon';
    box.append(resume, gfx);
    if (sound) box.append(sound);
    if (help) box.append(help);
    if (speed) box.append(speed);
    if (chatter) box.append(chatter);
    if (blood) box.append(blood);
    if (followEnemy) box.append(followEnemy);
    const music = state.music
      ? button('tf-btn', 'Music', () => openMusic(state.music!))
      : null;
    if (music) music.dataset['key'] = 'music';
    box.append(...(music ? [music] : []), how, controls, abandon);
    resume.focus({ preventScroll: true });
  };

  /**
   * "How to play" opens inside the menu (no round trip through the game) and
   * returns to the menu on Back, so the menu's promise stays pending.
   */
  function openHowTo(toControls: boolean): void {
    root.classList.add('is-howto');
    root.replaceChildren(
      buildHowTo(
        () => {
          root.classList.remove('is-howto');
          root.replaceChildren(box);
          main();
        },
        'Back',
        toControls,
      ),
    );
  }

  /** The music page opens inside the menu like How to play and returns to it on Back. */
  function openMusic(api: MusicPanelApi): void {
    root.classList.add('is-howto');
    root.replaceChildren(
      buildMusicPanel(api, () => {
        root.classList.remove('is-howto');
        root.replaceChildren(box);
        main();
      }),
    );
  }

  function confirm(): void {
    confirming = true;
    box.replaceChildren();
    box.append(
      h('h1', 'tf-modal-title', 'Abandon run?'),
      h('div', 'tf-rule'),
      h('p', 'tf-modal-text', 'This ends the run and loses this hero.'),
    );
    const keep = button('tf-btn tf-btn--primary tf-btn--xl', 'Keep playing', main);
    keep.dataset['key'] = 'keep';
    const yes = button('tf-btn tf-btn--danger', 'Yes, abandon', () => done({ type: 'abandon' }));
    yes.dataset['key'] = 'confirm-abandon';
    box.append(keep, yes);
    keep.focus({ preventScroll: true });
  }

  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    if (confirming) main();
    else done({ type: 'resume' });
  });
  // Keep focus inside so Escape keeps working after a click on the dim area.
  root.addEventListener('pointerdown', (e) => {
    if (e.target === root) queueMicrotask(() => box.querySelector<HTMLElement>('button')?.focus());
  });
  main();
  return root;
}

export function showBanner(layer: HTMLElement, text: string, subtext?: string): void {
  layer.replaceChildren();
  const el = h('div', 'tf-banner');
  el.setAttribute('role', 'status');
  el.append(h('div', 'tf-banner-text', text));
  if (subtext) el.append(h('div', 'tf-banner-sub', subtext));
  const remove = (): void => el.remove();
  el.addEventListener('animationend', remove);
  window.setTimeout(remove, 3200);
  layer.append(el);
}

export class LoadingVeil {
  readonly el: HTMLElement;
  private readonly msg = h('div', 'tf-loading-msg');

  constructor() {
    this.el = h('div', 'tf-loading');
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-live', 'polite');
    const spin = h('div', 'tf-spinner');
    spin.append(h('span'), h('span'), h('span'));
    this.el.append(spin, this.msg);
  }

  set(message: string | null): void {
    if (message === null) {
      this.el.classList.remove('is-open');
      return;
    }
    if (this.msg.textContent !== message) this.msg.textContent = message;
    this.el.classList.add('is-open');
  }
}

import { PUZZLE_KINDS, type PuzzleKind } from '../puzzles';
import { openTutorial } from './puzzles/tutorial';
import type { HelpMode, HintRequest } from '../core/types';
import { button, clamp, h } from './dom';
import { termify } from './glossary';
import { createIcon } from './icons';
import { controlsSections } from '../input/keymap';
import { inputText } from '../input/device';

// ---------------------------------------------------------------------------
// Help choice
// ---------------------------------------------------------------------------

export function buildHelpChoice(done: (mode: HelpMode) => void): HTMLElement {
  const root = h('div', 'tf-screen tf-screen--creation tf-screen--helpchoice');
  const box = h('main', 'tf-helpchoice');
  const bulb = h('div', 'tf-title-crest');
  bulb.append(createIcon('bulb', 'tf-icon'));
  box.append(bulb, h('h1', 'tf-helpchoice-title', 'New to this kind of game?'), h('div', 'tf-rule'));
  const row = h('div', 'tf-helpchoice-row');
  const mk = (mode: HelpMode, title: string, text: string, primary: boolean): HTMLButtonElement => {
    const b = h('button', `tf-helpcard${primary ? ' is-primary' : ''}`);
    b.type = 'button';
    b.dataset['key'] = `help-${mode}`;
    b.append(h('span', 'tf-helpcard-title', title), h('span', 'tf-helpcard-text', text));
    b.addEventListener('click', () => done(mode));
    return b;
  };
  const guided = mk('guided', 'Guide me', 'Explains things as they come up.', true);
  const standard = mk('standard', 'I know what I’m doing', 'Hints about controls only.', false);
  row.append(guided, standard);
  box.append(row, h('p', 'tf-helpchoice-note', 'Change this any time in the menu.'));
  root.append(box);
  queueMicrotask(() => guided.focus({ preventScroll: true }));
  return root;
}

// ---------------------------------------------------------------------------
// Confirm dialog
// ---------------------------------------------------------------------------

export interface ConfirmQ {
  title: string;
  lines: string[];
  warning?: string;
  confirmLabel: string;
  even?: boolean;
  cancelLabel?: string;
  rememberKey?: string;
  /** A third choice (between cancel and confirm); it resolves with `alt: true`. */
  altLabel?: string;
  /** The confirm button is styled as dangerous. */
  danger?: boolean;
  /** Cancel has the focus, and Enter on the dialog cancels. */
  defaultCancel?: boolean;
}

export function buildConfirm(q: ConfirmQ, done: (r: { ok: boolean; remember: boolean; alt?: boolean }) => void): HTMLElement {
  const root = h('div', 'tf-confirm');
  const box = h('div', 'tf-modal tf-confirm-box');
  box.setAttribute('role', 'alertdialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', q.title);
  box.append(h('h2', 'tf-modal-title tf-confirm-title', q.title));
  const gains = h('ul', 'tf-confirm-list');
  for (const l of q.lines) gains.append(h('li', undefined, l));
  if (q.lines.length) box.append(gains);
  if (q.warning) {
    const w = h('div', 'tf-confirm-warning');
    w.append(createIcon('warn'), h('span', undefined, q.warning));
    box.append(w);
  }
  let remember: HTMLInputElement | null = null;
  if (q.rememberKey) {
    const label = h('label', 'tf-check');
    remember = h('input');
    remember.type = 'checkbox';
    remember.dataset['key'] = 'remember';
    label.append(remember, h('span', undefined, 'Don’t ask again'));
    box.append(label);
  }
  const finish = (ok: boolean): void => done({ ok, remember: ok && !!remember?.checked });
  const row = h('div', 'tf-confirm-row');
  const cancel = button('tf-btn', q.cancelLabel ?? 'Cancel', () => finish(false));
  cancel.dataset['key'] = 'cancel';
  const ok = button(q.danger ? 'tf-btn tf-btn--danger' : q.even ? 'tf-btn' : 'tf-btn tf-btn--primary', q.confirmLabel, () => finish(true));
  ok.dataset['key'] = 'confirm';
  if (q.altLabel) {
    const alt = button('tf-btn', q.altLabel, () => done({ ok: false, remember: false, alt: true }));
    alt.dataset['key'] = 'alt';
    row.append(cancel, alt, ok);
  } else row.append(cancel, ok);
  box.append(row);
  root.append(box);
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement) && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      finish(!q.defaultCancel);
    }
  });
  queueMicrotask(() => (q.defaultCancel ? cancel : ok).focus({ preventScroll: true }));
  return root;
}

// ---------------------------------------------------------------------------
// How to play
// ---------------------------------------------------------------------------

interface Section {
  icons: string[];
  title: string;
  text: string;
}

const SECTIONS: Section[] = [
  {
    icons: ['dash'],
    title: 'Moving',
    text: 'Tap or click the floor to walk, or step with W A S D. Drag to look around, scroll or pinch to zoom, or use the + and - buttons. The map button shows where you have been; pick a place on it to walk there.',
  },
  {
    icons: ['cost-action', 'cost-bonus'],
    title: 'Your turn',
    text: 'One action, one bonus action and some movement. End Turn (Space) when done.',
  },
  {
    icons: ['melee', 'ranged'],
    title: 'Attacking',
    text: 'Pick an attack, then an enemy. Higher hit chance is better. Armor Class is how hard it is to hit.',
  },
  {
    icons: ['melee', 'spell'],
    title: 'Runed weapons',
    text: 'A runed weapon casts its spell by itself on the first hit of each fight, free. 4 charges per floor; a long rest gives back 1d4.',
  },
  {
    icons: ['map'],
    title: 'Two stairs',
    text: 'From floor 4 there are often two ways down. Each shows who lives below and what is there. Choose before you descend: you cannot go back for the other.',
  },
  {
    icons: ['shield', 'spell'],
    title: 'Runed armor',
    text: 'Runed armor switches its spell on by itself at the start of each fight, for that fight. 4 charges per floor; a long rest gives back 1d4.',
  },
  {
    icons: ['heal', 'potion'],
    title: 'Staying alive',
    text: 'Second Wind and potions heal. At 0 HP you get a Last Stand. With a companion, you then fall and roll death saves while it tries to get you up.',
  },
  {
    icons: ['rest', 'fire'],
    title: 'Resting',
    text: 'Short rest spends Hit Dice, never with enemies in view. Long rest at a campfire heals fully, once each.',
  },
  {
    icons: ['eye'],
    title: 'Stealth',
    text: 'No sneak button. Your Stealth is checked when a fight starts. Beat a monster and it is Surprised. Beat them all and you get a free turn: one attack with Advantage. Sharp senses reveal monsters early. End your turn out of sight to hide again; attacking reveals you. Bosses are always alert, except to Rangers.',
  },
  {
    icons: ['shove', 'cover'],
    title: 'Terrain and traps',
    text: 'Shove enemies off edges, in place of an attack. A shrine offers a lasting blessing on some floors. Fell the leader and the rest soon run. Cover makes you harder to hit. Spot traps with Perception, disarm with Sleight of Hand. Magic glyphs yield to Arcana, Religion or a spellcaster.',
  },
  {
    icons: ['fire', 'shove'],
    title: 'Deep floors',
    text: 'From floor 10, vents glow the round before they erupt: step off them. Cracked floor and thin ice are spotted like traps; shoved or heavy creatures break through. In the dragon\'s lair, marked cells are struck or poisoned the next round: move off them.',
  },
  {
    icons: ['eye', 'shove'],
    title: 'Fight goals',
    text: 'Some fights have a clock, shown as a chip in the turn order. A chanting caster finishes its ritual unless you kill it, hurt it so the chant slips, hold it, or knock over its focus (an action next to it). A runner rings a gong to call the next room: stop it first. Lookouts are weak, but they all run for help at once: let one through and the next room joins the fight.',
  },
  {
    icons: ['role-healer', 'stance-focus'],
    title: 'Companion',
    text: 'From floor 2 an ally fights beside you. Set its stance: Close, Back, Focus or Guard. It speaks up now and then; turn that down under Companion chatter in the pause menu.',
  },
  {
    icons: ['bag'],
    title: 'Inventory',
    text: 'Press I or tap the bag to equip gear, drink potions and set quick slots.',
  },
  {
    icons: ['up', 'coin'],
    title: 'Levels, apothecary and smith',
    text: 'Clear a floor to level up. Between floors the apothecary sells potions, scrolls, Bottled Rest and one curio; the smith upgrades the plain gear you own, for gold, and buys spares at half value. Better gear is mostly found in chests.',
  },
  {
    icons: ['eye'],
    title: 'Skills pay',
    text: 'One group a floor may be willing to talk (a speech bubble on the map), if you are trained in Persuasion, Deception or Intimidation: a +5 bonus gets you past, +7 sends them off, +9 wins one over. Animal Handling does the same with beasts. A disguised Warlock can try any group that speaks. A good bonus also lowers prices. Investigation and Perception find more. Int gives more time on locks.',
  },
];

function diagramIcon(key: string): HTMLElement {
  if (key === 'cost-action' || key === 'cost-bonus') {
    const s = h('span', `tf-tpip ${key === 'cost-action' ? 'tf-tpip--action' : 'tf-tpip--bonus'}`);
    return s;
  }
  const w = h('span', 'tf-howto-glyph');
  w.append(createIcon(key));
  return w;
}

const PRACTICE_NAME: Record<PuzzleKind, string> = {
  runes: 'Rune Lock',
  tumblers: 'Tumbler Lock',
  conduits: 'Conduit Lock',
  wards: 'Ward Lock',
  picturecross: 'Picture Lock',
  potiondrop: 'Potion Lock',
  strongbox: 'Strongbox Lock',
};

/** The Controls list, generated from the keymap (src/input/keymap.ts). */
export function buildControls(): HTMLElement {
  const sec = h('section', 'tf-panel tf-howto-sec tf-controls');
  sec.setAttribute('aria-label', 'Controls');
  const wrap = h('div', 'tf-howto-text');
  wrap.append(h('h2', 'tf-panel-title', 'Controls'));
  for (const g of controlsSections()) {
    const block = h('div', 'tf-controls-group');
    block.append(h('h3', 'tf-controls-title', g.title));
    const dl = h('dl', 'tf-controls-list');
    for (const r of g.rows) {
      const dt = h('dt', 'tf-controls-keys');
      dt.append(h('kbd', 'tf-kbd', r.keys));
      dl.append(dt, h('dd', 'tf-controls-text', r.text));
    }
    block.append(dl);
    wrap.append(block);
  }
  sec.append(wrap);
  return sec;
}

export function buildHowTo(onBack: () => void, backLabel = 'Back', toControls = false): HTMLElement {
  const root = h('div', 'tf-howto');
  const head = h('header', 'tf-create-head');
  head.append(h('h1', 'tf-create-title', 'How to play'));
  const body = h('main', 'tf-howto-body');
  for (const s of SECTIONS) {
    const sec = h('section', 'tf-panel tf-howto-sec');
    const icons = h('div', 'tf-howto-icons');
    for (const k of s.icons) icons.append(diagramIcon(k));
    const txt = h('div', 'tf-howto-text');
    const p = h('p');
    p.append(termify(inputText(s.text)));
    txt.append(h('h2', 'tf-panel-title', s.title), p);
    sec.append(icons, txt);
    body.append(sec);
  }
  // Chest locks: each kind can be practised, untimed, any time.
  const locks = h('section', 'tf-panel tf-howto-sec tf-howto-locks');
  const ltxt = h('div', 'tf-howto-text');
  const lp = h('p');
  lp.append(termify('Chests are locked. Solve the puzzle fast for better loot, or force it open. Practise here, untimed:'));
  const lrow = h('div', 'tf-howto-lockbtns');
  for (const kind of PUZZLE_KINDS) {
    const b = button('tf-btn', `${PRACTICE_NAME[kind]}`, () => void openTutorial(kind));
    b.dataset['key'] = `practise-${kind}`;
    lrow.append(b);
  }
  ltxt.append(h('h2', 'tf-panel-title', 'Chest locks'), lp, lrow);
  const licons = h('div', 'tf-howto-icons');
  licons.append(diagramIcon('coin'));
  locks.append(licons, ltxt);
  body.append(locks);
  const controls = buildControls();
  body.append(controls);
  const foot = h('footer', 'tf-create-foot');
  const back = button('tf-btn tf-btn--primary', backLabel, onBack);
  back.dataset['key'] = 'howto-back';
  foot.append(h('div', 'tf-spacer'), back);
  root.append(head, body, foot);
  root.tabIndex = -1;
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onBack();
    }
  });
  queueMicrotask(() => {
    back.focus({ preventScroll: true });
    if (toControls) controls.scrollIntoView({ block: 'start' });
  });
  return root;
}

export function howToWordCount(): number {
  return SECTIONS.reduce((n, s) => n + (s.title + ' ' + s.text).split(/\s+/).length, 0);
}

// ---------------------------------------------------------------------------
// Hints
// ---------------------------------------------------------------------------

type Anchor = NonNullable<HintRequest['anchor']>;
type CloseResult = 'dismissed' | 'tipsOff';

interface Current {
  hint: HintRequest;
  el: HTMLElement;
  arrow: HTMLElement;
  onClose?: (r: CloseResult) => void;
  anchorEl: HTMLElement | null;
  timer: number;
  rectKey: string;
}

/** How long a tip stays on a phone before it fades on its own. */
const PHONE_TIP_SECONDS = 8;
const TOP_ANCHORS = new Set(['target', 'initiative']);

/**
 * One non-modal callout at a time. It points at an element of the HUD, follows
 * it if the bar re-lays out, and never takes keyboard focus.
 */
export class HintManager {
  private cur: Current | null = null;
  private raf = 0;

  constructor(
    private readonly layer: HTMLElement,
    private readonly getAnchor: (a: Anchor) => HTMLElement | null,
    private readonly topBottom: () => number,
  ) {
    window.addEventListener('resize', () => this.place());
  }

  /** Esc: close the callout that is showing. Returns true when there was one. */
  dismiss(): boolean {
    if (!this.cur) return false;
    this.close('dismissed');
    return true;
  }

  get currentId(): string | null {
    return this.cur?.hint.id ?? null;
  }

  show(hint: HintRequest, onClose?: (r: CloseResult) => void): void {
    this.remove(true);
    const el = h('div', 'tf-hintbox');
    el.setAttribute('role', 'status');
    const arrow = h('span', 'tf-hintbox-arrow');
    if (hint.title) el.append(h('div', 'tf-hintbox-title', hint.title));
    const text = h('div', 'tf-hintbox-text');
    text.append(termify(hint.text));
    el.append(text);
    const row = h('div', 'tf-hintbox-row');
    const got = button('tf-hintbox-got', 'Got it', () => this.close('dismissed'));
    const off = button('tf-hintbox-off', '', () => this.close('tipsOff'));
    // Phones have little room: the short label shows there (the long one stays on big screens).
    off.append(h('span', 'tf-hintbox-off-long', 'Turn tips off'), h('span', 'tf-hintbox-off-short', 'Tips off'));
    off.setAttribute('aria-label', 'Turn tips off');
    row.append(got, off);
    el.append(row, arrow);
    this.layer.append(el);
    const anchorEl = hint.anchor && hint.anchor !== 'center' ? this.getAnchor(hint.anchor) : null;
    anchorEl?.classList.add('tf-hint-target');
    this.cur = { hint, el, arrow, onClose, anchorEl, timer: 0, rectKey: '' };
    // On a phone a tip stays up long enough to read, then goes, so it never keeps covering the fight.
    const compactNow = window.matchMedia('(max-width: 640px), (max-height: 520px)').matches;
    const seconds = hint.seconds ?? (compactNow ? PHONE_TIP_SECONDS : 0);
    if (seconds) this.cur.timer = window.setTimeout(() => this.close('dismissed'), seconds * 1000);
    this.place();
    requestAnimationFrame(() => el.classList.add('is-in'));
    this.poll();
  }

  clear(id: string): void {
    if (this.cur && this.cur.hint.id === id) this.remove(false);
  }

  private close(result: CloseResult): void {
    const c = this.cur;
    if (!c) return;
    this.remove(false);
    c.onClose?.(result);
  }

  /** Remove the current hint; `quick` is the cross-fade used when another hint replaces it. */
  private remove(quick: boolean): void {
    const c = this.cur;
    if (!c) return;
    this.cur = null;
    window.clearTimeout(c.timer);
    cancelAnimationFrame(this.raf);
    c.anchorEl?.classList.remove('tf-hint-target');
    c.el.classList.remove('is-in');
    c.el.classList.add('is-out');
    c.el.setAttribute('inert', '');
    window.setTimeout(() => c.el.remove(), quick ? 130 : 200);
  }

  /** Follow the anchor if its position changes (the action bar re-laying out). */
  private poll(): void {
    const c = this.cur;
    if (!c) return;
    const a = this.currentAnchor(c);
    const r = a?.getBoundingClientRect();
    const key = r ? `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}` : 'none';
    if (key !== c.rectKey) this.place();
    this.raf = requestAnimationFrame(() => this.poll());
  }

  private currentAnchor(c: Current): HTMLElement | null {
    const a = c.hint.anchor;
    if (!a || a === 'center') return null;
    const el = this.getAnchor(a);
    if (el !== c.anchorEl) {
      c.anchorEl?.classList.remove('tf-hint-target');
      el?.classList.add('tf-hint-target');
      c.anchorEl = el;
    }
    return el;
  }

  private place(): void {
    const c = this.cur;
    if (!c) return;
    const { el, arrow } = c;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const phone = window.matchMedia('(max-width: 640px)').matches;
    const compact = phone || window.matchMedia('(max-height: 520px)').matches;
    const pad = 8;
    const anchor = this.currentAnchor(c);
    const r = anchor && !anchor.hidden && anchor.getClientRects().length ? anchor.getBoundingClientRect() : null;
    c.rectKey = r ? `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}` : 'none';
    el.style.width = phone ? `${vw - 2 * pad}px` : `${Math.min(compact ? 520 : 320, vw - 2 * pad)}px`;
    el.classList.toggle('is-dock', compact);
    el.classList.toggle('is-toast', compact);
    const w = el.offsetWidth;
    const hgt = el.offsetHeight;
    let left = (vw - w) / 2;
    let top = 0;
    let dir: 'down' | 'up' | 'none' = 'none';
    if (!r) {
      top = Math.max(pad, this.topBottom() + 6);
    } else if (TOP_ANCHORS.has(typeof c.hint.anchor === 'string' ? c.hint.anchor : '')) {
      top = r.bottom + 12;
      dir = 'up';
      left = phone ? pad : clamp(r.left + r.width / 2 - w / 2, pad, vw - w - pad);
    } else {
      // Above the anchor; for the action bar, above the prompt/resources stack too.
      // On phones, dock above the whole bottom HUD so no panel is covered.
      // On phones the toast sits just above the action bar, over the short-lived turn lines, not above the whole bottom HUD.
      const stack = compact ? null : anchor?.closest('.tf-bc');
      const edge = stack ? Math.min(r.top, stack.getBoundingClientRect().top) : r.top;
      top = edge - hgt - (compact ? 4 : 12);
      dir = 'down';
      left = phone ? pad : clamp(r.left + r.width / 2 - w / 2, pad, vw - w - pad);
      if (top < pad) {
        top = r.bottom + 12;
        dir = 'up';
      }
    }
    top = clamp(top, pad, Math.max(pad, vh - hgt - pad));
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    arrow.hidden = dir === 'none' || !r;
    if (r && dir !== 'none') {
      el.dataset['dir'] = dir;
      arrow.style.left = `${Math.round(clamp(r.left + r.width / 2 - left, 18, w - 18))}px`;
    }
  }
}

import './title.css';
import type { SaveSlotView, TitleChoice } from '../core/types';
import { THEMES } from '../core/themes';
import { button, h } from './dom';
import { emberLayer } from './embers';
import { buildHowTo } from './help';
import { createIcon } from './icons';
import { heroPortraitId, largeUrl, portraitEl } from './portraits';
import { THEME_COLOUR, TITLE_COMPANIONS, TITLE_HEROES, continueSlot, floorBands, furthestFloor, newRunSlot } from './titleModel';

/**
 * The opening screen. Behind: a painted still of the descent (nested arches in the twenty floors' colours converging on a
 * glow, the dragon faint at the bottom, two banners), which fades out when the game's 3D drift is up (`is-live`, see
 * src/game/titleBackdrop.ts). In front: the wordmark, one big button, the three save slots, a depth ruler of the twenty
 * floors and the company that peeks in along the bottom.
 */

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

/** The painted still and the dimming layer. Decorative: hidden from assistive technology. */
function backdrop(): HTMLElement {
  const bg = h('div', 'tf-backdrop tf-tb');
  bg.setAttribute('aria-hidden', 'true');
  const still = h('div', 'tf-tb-still');
  // Nine arches, near to far, in the colours of the floors they stand for (1, 3, 5 ... 20 spread over the bands).
  const bands = floorBands();
  const well = h('div', 'tf-tb-well');
  for (let i = 0; i < 9; i++) {
    const ring = h('i', 'tf-tb-ring');
    ring.style.setProperty('--r', String(i / 8));
    ring.style.setProperty('--c', bands[Math.min(19, Math.round((i / 8) * 19))]!.colour);
    well.append(ring);
  }
  const glow = h('div', 'tf-tb-glow');
  const dragon = h('img', 'tf-tb-dragon');
  dragon.src = largeUrl('dragon');
  dragon.alt = '';
  dragon.decoding = 'async';
  dragon.loading = 'lazy';
  dragon.draggable = false;
  still.append(well, glow, dragon);
  for (const side of ['left', 'right'] as const) {
    const banner = h('div', `tf-tb-banner tf-tb-banner--${side}`);
    banner.append(createIcon('stairs', 'tf-icon'));
    still.append(banner);
  }
  bg.append(still, h('div', 'tf-tb-dim'), emberLayer());
  return bg;
}

/** The twenty floors as a ruler: one notch each in its theme's colour; the furthest reached is marked. */
function ruler(reached: number): HTMLElement {
  const el = h('div', 'tf-ruler');
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', reached > 0 ? `Twenty floors. Furthest reached: floor ${reached}.` : 'Twenty floors, from the first to the dragon.');
  const list = h('ol', 'tf-ruler-list');
  list.setAttribute('aria-hidden', 'true');
  for (const b of floorBands()) {
    const li = h('li', 'tf-ruler-notch');
    li.style.setProperty('--c', b.colour);
    li.dataset['floor'] = String(b.floor);
    if (reached > 0) li.classList.add(b.floor <= reached ? 'is-reached' : 'is-ahead');
    if (b.floor === reached) li.classList.add('is-here');
    if (b.floor === 1 || b.floor === 20 || b.floor % 5 === 0) li.append(h('span', 'tf-ruler-num', String(b.floor)));
    list.append(li);
  }
  el.append(h('span', 'tf-ruler-cap tf-ruler-cap--top', 'Floor'), list, h('span', 'tf-ruler-cap tf-ruler-cap--bottom', 'Dragon'));
  return el;
}

/** The company: three heroes on the left, the three companions on the right (cropped at the bottom on wide screens). */
function company(): HTMLElement {
  const el = h('div', 'tf-company');
  el.setAttribute('aria-hidden', 'true');
  const left = h('div', 'tf-company-side tf-company-side--left');
  for (const id of TITLE_HEROES) left.append(portraitEl(id, 88, { round: true }));
  const right = h('div', 'tf-company-side tf-company-side--right');
  for (const c of TITLE_COMPANIONS) right.append(portraitEl(c.id, 88, { round: true }));
  el.append(left, right);
  return el;
}

function slotCard(v: SaveSlotView, pick: (action: TitleChoice['action']) => void): { el: HTMLElement; first: HTMLButtonElement } {
  const el = h('section', `tf-slot tf-slot--${v.state}`);
  el.dataset['slot'] = String(v.slot);
  el.setAttribute('aria-label', `Slot ${v.slot}`);
  if (v.themeId) el.style.setProperty('--band', THEME_COLOUR[v.themeId]);
  el.append(h('h2', 'tf-slot-num', `Slot ${v.slot}`));
  const main = h('div', 'tf-slot-main');
  const body = h('div', 'tf-slot-body');
  const actions = h('div', 'tf-slot-actions');
  let first: HTMLButtonElement;
  if (v.state === 'filled') {
    const face = heroPortraitId({ speciesId: v.speciesId ?? '', ...(v.portrait ? { portrait: v.portrait } : {}) });
    const pic = portraitEl(face, 64, { round: false });
    pic.classList.add('tf-slot-face');
    main.append(pic);
    body.append(h('div', 'tf-slot-hero', v.hero ?? ''));
    body.append(h('div', 'tf-slot-line', `${v.className ?? ''} level ${v.level ?? 1}`.trim()));
    const floor = h('div', 'tf-slot-line tf-slot-floor');
    floor.append(h('i', 'tf-slot-chip'), document.createTextNode(`Floor ${v.depth ?? 1}${v.theme ? `, ${v.theme}` : ''}`));
    body.append(floor);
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
    main.append(h('span', 'tf-slot-face tf-slot-face--empty'));
    body.append(h('div', 'tf-slot-hero', 'Damaged save'));
    body.append(h('div', 'tf-slot-line', 'It cannot be read.'));
    first = button('tf-btn tf-btn--danger', 'Delete', () => pick('delete'));
    first.dataset['key'] = `delete-${v.slot}`;
    actions.append(first);
  } else {
    main.append(h('span', 'tf-slot-face tf-slot-face--empty'));
    body.append(h('div', 'tf-slot-hero tf-slot-hero--empty', 'Empty'));
    first = button('tf-btn tf-btn--primary', 'New game', () => pick('new'));
    first.dataset['key'] = `new-${v.slot}`;
    actions.append(first);
  }
  if (v.victories) body.append(h('div', 'tf-slot-wins', `Victories: ${v.victories}`));
  main.append(body);
  el.append(main, actions);
  return { el, first };
}

export function buildTitle(
  slots: SaveSlotView[],
  done: (choice: TitleChoice) => void,
  confirmAction?: (choice: TitleChoice) => Promise<boolean>,
): HTMLElement {
  const root = h('div', 'tf-screen tf-screen--title');
  const box = h('main', 'tf-title');
  const reached = furthestFloor(slots);

  const name = h('h1', 'tf-title-name');
  name.setAttribute('aria-label', 'Twenty Floors');
  const pre = h('span', 'tf-title-pre', 'Twenty');
  const main = h('span', 'tf-title-main', 'Floors');
  main.dataset['text'] = 'Floors';
  pre.setAttribute('aria-hidden', 'true');
  main.setAttribute('aria-hidden', 'true');
  name.append(pre, main);
  const pitch = h('p', 'tf-title-pitch', 'One hero. Twenty floors. Descend and survive.');

  let busy = false;
  const pickFor = (v: SaveSlotView) => (action: TitleChoice['action']): void => {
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
  };

  // The big button: continue the newest hero, else start a run in the first free slot.
  const cont = continueSlot(slots);
  const free = newRunSlot(slots);
  const target = cont ?? free;
  const menu = h('div', 'tf-title-menu');
  menu.append(company());
  let cta: HTMLButtonElement | null = null;
  if (target) {
    cta = h('button', 'tf-btn tf-btn--primary tf-btn--xl tf-btn--cta');
    cta.type = 'button';
    cta.dataset['key'] = 'cta';
    cta.append(h('span', 'tf-cta-label', cont ? 'Continue' : 'New run'));
    cta.append(h('span', 'tf-cta-sub', cont ? `${cont.hero ?? 'Hero'}, floor ${cont.depth ?? 1}` : 'Begin on floor 1'));
    const go = pickFor(target);
    cta.addEventListener('click', () => go(cont ? 'continue' : 'new'));
    menu.append(cta);
  }
  // How to play opens inside the screen and returns here, so the title's promise stays pending.
  const how = button('tf-btn tf-btn--quiet', 'How to play', () => {
    const kids = [...root.childNodes];
    root.classList.add('is-howto');
    root.replaceChildren(
      buildHowTo(() => {
        root.classList.remove('is-howto');
        root.replaceChildren(...kids);
        how.focus({ preventScroll: true });
      }, 'Back'),
    );
  });
  how.dataset['key'] = 'how';
  // The inn: the games on their own, outside a run (src/game/inn.ts).
  const inn = button('tf-btn tf-btn--quiet tf-btn--inn', 'Visit the inn', () => {
    if (!busy) done({ action: 'inn', slot: 1 });
  });
  inn.dataset['key'] = 'inn';
  const more = h('div', 'tf-title-more');
  more.append(inn, how);
  menu.append(more);

  const row = h('div', 'tf-slots');
  let fallback: HTMLButtonElement | null = null;
  for (const v of slots) {
    const card = slotCard(v, pickFor(v));
    row.append(card.el);
    if (!fallback && v.state !== 'damaged') fallback = card.first;
  }
  const rowLabel = h('p', 'tf-slots-label', cont ? 'Your heroes' : 'Save slots');

  const foot = h('footer', 'tf-foot');
  foot.append(h('span', undefined, 'Uses material from the SRD 5.2, CC-BY-4.0.'), h('span', undefined, 'Free and open source (MIT).'));

  box.append(name, h('div', 'tf-rule tf-title-rule'), pitch, ruler(reached), menu, rowLabel, row, foot);
  root.append(backdrop(), box);
  const f = cta ?? fallback;
  if (f) queueMicrotask(() => f.focus({ preventScroll: true }));
  return root;
}

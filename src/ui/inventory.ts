import type { GearIntent, GearModel } from '../core/types';
import { button, clear, h, rebuildPreserving } from './dom';
import { GearView } from './gearView';
import { createIcon } from './icons';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The in-dungeon inventory: a dialog over the paused floor with the hero's gear, pack and quick slots and the
 * companion's collar (the same rendering as the hub's Character section). `send` applies a change and returns the
 * updated model. Escape and the Close button end it; Tab stays inside.
 */
export function buildInventory(initial: GearModel, send: (intent: GearIntent) => GearModel, done: () => void): HTMLElement {
  let model = initial;
  const root = h('div', 'tf-screen tf-screen--menu tf-screen--inventory');
  root.tabIndex = -1;
  const box = h('div', 'tf-modal tf-invpanel');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'Inventory');
  const head = h('header', 'tf-invpanel-head');
  const notice = h('p', 'tf-invpanel-notice');
  notice.setAttribute('role', 'status');
  notice.setAttribute('aria-live', 'polite');
  const body = h('div', 'tf-invpanel-body');
  const foot = h('footer', 'tf-invpanel-foot');
  const close = button('tf-btn tf-btn--primary', 'Close', () => done());
  close.dataset['key'] = 'inventory-close';
  close.setAttribute('aria-label', 'Close inventory');
  foot.append(close, h('span', 'tf-invpanel-keys', 'Esc closes'));
  box.append(head, notice, body, foot);
  root.append(box);

  const gear = new GearView({
    model: () => model,
    intent: (i) => {
      model = send(i);
      render();
    },
    rerender: () => render(),
    collarWhere: 'in the Companion block below',
  });

  function render(): void {
    clear(head);
    const gold = h('div', 'tf-gold');
    gold.setAttribute('aria-label', `${model.character.gold} gold`);
    gold.append(createIcon('coin', 'tf-icon tf-gold-icon'), h('span', 'tf-gold-num', String(model.character.gold)), h('span', 'tf-gold-label', 'gold'));
    head.append(h('h1', 'tf-modal-title', model.restStep ? 'Rest: Attunement' : 'Inventory'), gold);
    notice.textContent = model.notice ?? '';
    notice.hidden = !model.notice;
    rebuildPreserving(body, root, () => {
      clear(body);
      const sec = h('section', 'tf-panel tf-hub-sec');
      sec.append(h('h2', 'tf-panel-title', 'Character'));
      const b = h('div', 'tf-hub-sec-body');
      gear.character(b);
      sec.append(b);
      body.append(sec);
      const collar = gear.collar();
      if (collar && model.companion) {
        const cs = h('section', 'tf-panel tf-hub-sec tf-comp-sec');
        cs.append(h('h2', 'tf-panel-title', `Companion: ${model.companion.name}`));
        const cb = h('div', 'tf-hub-sec-body');
        cb.append(collar);
        cs.append(cb);
        body.append(cs);
      }
    });
  }

  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      done();
      return;
    }
    if (e.key !== 'Tab') return;
    // Focus trap: wrap at both ends so keys never reach the floor behind.
    const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.hidden);
    if (items.length === 0) {
      e.preventDefault();
      return;
    }
    const first = items[0] as HTMLElement;
    const last = items[items.length - 1] as HTMLElement;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !box.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !box.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  });
  // Keep focus inside so Escape keeps working after a click on the dim area.
  root.addEventListener('pointerdown', (e) => {
    if (e.target === root) queueMicrotask(() => close.focus({ preventScroll: true }));
  });
  render();
  queueMicrotask(() => close.focus({ preventScroll: true }));
  return root;
}

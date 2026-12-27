import './parley.css';
import type { CageChoice, CageOfferInfo } from '../core/types';
import { h } from './dom';
import { ensureMonsterAtlas, setMonsterPortrait } from './monsterPortraits';
import { portraitEl } from './portraits';

/**
 * The locked cage card (src/game/cage.ts): what the hero may try at a cage between fights, each with its odds. Reuses the disguise talk card's
 * look (src/ui/talk.ts). A try that leaves the cage shut shows the card again with new odds. Textual content only (textContent), no innerHTML.
 */
export class CageCard {
  private el: HTMLElement | null = null;
  private done: ((c: CageChoice) => void) | null = null;

  constructor(private readonly layer: HTMLElement) {}

  show(info: CageOfferInfo): Promise<CageChoice> {
    this.close();
    ensureMonsterAtlas(info.depth);
    const el = h('div', 'tf-bi tf-pk-offer tf-talk tf-cage');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', info.name);
    const card = h('div', 'tf-bi-card');
    const head = h('div', 'tf-bi-head');
    const port = h('div', 'tf-bi-port');
    const mp = h('div', 'tf-mport');
    if (info.face) port.append(portraitEl(info.face, 72));
    else if (setMonsterPortrait(mp, info.defId, info.key, info.depth, 'target')) port.append(mp);
    else port.append(h('div', 'tf-bi-letter', info.typeLabel.charAt(0).toUpperCase()));
    const names = h('div', 'tf-bi-names');
    names.append(h('div', 'tf-bi-name', info.name), h('div', 'tf-bi-type', info.typeLabel));
    head.append(port, names);
    card.append(head, h('div', 'tf-bi-line', info.line));
    const list = h('div', 'tf-talk-asks tf-cage-asks');
    const buttons: HTMLButtonElement[] = [];
    const finish = (c: CageChoice): void => {
      const d = this.done;
      this.done = null;
      d?.(c);
    };
    for (const o of info.options) {
      const b = h('button', 'tf-btn tf-btn--small tf-talk-ask tf-cage-opt') as HTMLButtonElement;
      b.type = 'button';
      b.append(h('span', 'tf-talk-label', o.label));
      let aria = o.label;
      if (o.chance !== undefined) {
        const pct = Math.round(o.chance * 100);
        b.append(h('span', `tf-talk-odds ${pct >= 60 ? 'is-good' : pct >= 30 ? 'is-mid' : 'is-bad'}`, `${pct}%`));
        aria += `, ${pct} percent`;
      } else if (o.enabled) b.append(h('span', 'tf-talk-odds is-good', 'Sure'));
      const hint = !o.enabled && o.why ? o.why : `${o.loud ? 'Loud. ' : ''}${o.hint}`;
      b.append(h('span', 'tf-talk-hint tf-cage-hint', hint));
      b.setAttribute('aria-label', `${aria}. ${hint}`);
      if (!o.enabled) {
        b.disabled = true;
        b.classList.add('is-off');
      } else {
        b.addEventListener('click', () => finish({ kind: 'do', id: o.id }));
        buttons.push(b);
      }
      list.append(b);
    }
    card.append(list);
    const btns = h('div', 'tf-bi-btns');
    const leave = h('button', 'tf-btn tf-btn--small', 'Leave it') as HTMLButtonElement;
    leave.type = 'button';
    leave.addEventListener('click', () => finish({ kind: 'leave' }));
    btns.append(leave);
    card.append(btns);
    el.append(card);
    this.layer.append(el);
    this.layer.classList.add('is-open', 'tf-pk-open');
    this.el = el;
    return new Promise<CageChoice>((resolve) => {
      this.done = resolve;
      (buttons[0] ?? leave).focus({ preventScroll: true });
    });
  }

  /** Take the card down (a quick fade). A choice not yet made becomes Leave it. */
  close(): void {
    this.done?.({ kind: 'leave' });
    this.done = null;
    const el = this.el;
    this.el = null;
    this.layer.classList.remove('is-open', 'tf-pk-open');
    if (!el) return;
    el.classList.add('is-leaving');
    window.setTimeout(() => el.remove(), 200);
  }
}

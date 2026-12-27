import './parley.css';
import type { TalkChoice, TalkOfferInfo } from '../core/types';
import { h } from './dom';
import { ensureMonsterAtlas, setMonsterPortrait } from './monsterPortraits';

/**
 * The disguise talk card (HOUSE RULE, Warlock only, src/game/disguiseTalk.ts): a group has not noticed the hero, who wears a face.
 * The asks (Ignore me, Leave the level, Attack the other group) each show the odds; Fight and Back off close it. Reuses the boss intro card's look.
 * Textual content only (textContent), no innerHTML.
 */
export class TalkOfferCard {
  private el: HTMLElement | null = null;
  private done: ((c: TalkChoice) => void) | null = null;

  constructor(private readonly layer: HTMLElement) {}

  show(info: TalkOfferInfo): Promise<TalkChoice> {
    this.close();
    ensureMonsterAtlas(info.depth);
    const el = h('div', 'tf-bi tf-pk-offer tf-talk');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', `Talk to ${info.name}?`);
    const card = h('div', 'tf-bi-card');
    const head = h('div', 'tf-bi-head');
    const port = h('div', 'tf-bi-port');
    const mp = h('div', 'tf-mport');
    if (setMonsterPortrait(mp, info.defId, info.key, info.depth, 'target')) port.append(mp);
    else port.append(h('div', 'tf-bi-letter', info.typeLabel.charAt(0).toUpperCase()));
    const names = h('div', 'tf-bi-names');
    names.append(h('div', 'tf-bi-name', info.name), h('div', 'tf-bi-type', `${info.typeLabel} · they have not seen you`));
    head.append(port, names);
    card.append(head, h('div', 'tf-bi-line', info.line));
    const list = h('div', 'tf-talk-asks');
    const buttons: HTMLButtonElement[] = [];
    const finish = (c: TalkChoice): void => {
      const d = this.done;
      this.done = null;
      d?.(c);
    };
    for (const a of info.asks) {
      const b = h('button', 'tf-btn tf-btn--small tf-talk-ask') as HTMLButtonElement;
      b.type = 'button';
      const pct = Math.round(a.chance * 100);
      b.append(h('span', 'tf-talk-label', a.label), h('span', `tf-talk-odds ${pct >= 60 ? 'is-good' : pct >= 30 ? 'is-mid' : 'is-bad'}`, `${pct}%`), h('span', 'tf-talk-hint', a.hint));
      b.setAttribute('aria-label', `${a.label}, ${pct} percent. ${a.hint}`);
      b.addEventListener('click', () => finish({ kind: 'ask', ask: a.ask }));
      list.append(b);
      buttons.push(b);
    }
    card.append(list);
    const risk = Math.round(info.risk * 100);
    card.append(h('div', 'tf-talk-risk', info.plain ? `If you fail, they fight, and may strike first (${risk}%).` : `If you fail, they may see through you (${risk}%) and strike first.${info.fails > 0 ? ' Each failed ask makes the next harder.' : ''}`));
    const btns = h('div', 'tf-bi-btns');
    const back = h('button', 'tf-btn tf-btn--small', 'Back off') as HTMLButtonElement;
    back.type = 'button';
    const fight = h('button', 'tf-btn tf-btn--small tf-bi-fight', 'Fight') as HTMLButtonElement;
    fight.type = 'button';
    btns.append(back, fight);
    back.addEventListener('click', () => finish({ kind: 'back' }));
    fight.addEventListener('click', () => finish({ kind: 'fight' }));
    card.append(btns);
    el.append(card);
    this.layer.append(el);
    this.layer.classList.add('is-open', 'tf-pk-open');
    this.el = el;
    return new Promise<TalkChoice>((resolve) => {
      this.done = resolve;
      (buttons[0] ?? fight).focus({ preventScroll: true });
    });
  }

  /** Take the card down (a quick fade). A choice not yet made becomes Fight. */
  close(): void {
    this.done?.({ kind: 'fight' });
    this.done = null;
    const el = this.el;
    this.el = null;
    this.layer.classList.remove('is-open', 'tf-pk-open');
    if (!el) return;
    el.classList.add('is-leaving');
    window.setTimeout(() => el.remove(), 200);
  }
}

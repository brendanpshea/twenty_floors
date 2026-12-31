import './parley.css';
import type { TalkChoice, TalkOfferInfo } from '../core/types';
import { h } from './dom';
import { ensureMonsterAtlas, setMonsterPortrait } from './monsterPortraits';

/**
 * Talking before a fight (src/rules/talk.ts, src/game/disguiseTalk.ts). First a small bar: Fight, and Talk. Only Talk opens the card with the asks and
 * their odds. Beasts have no card: the bar holds what works on them. Fight has the focus, so a key press goes on with the fight.
 * Textual content only (textContent), no innerHTML.
 */
export class TalkOfferCard {
  private el: HTMLElement | null = null;
  private done: ((c: TalkChoice) => void) | null = null;

  constructor(private readonly layer: HTMLElement) {}

  show(info: TalkOfferInfo): Promise<TalkChoice> {
    this.close();
    return new Promise<TalkChoice>((resolve) => {
      this.done = resolve;
      // A second try goes straight back to where the first was made.
      if (info.mode === 'beast' || info.fails === 0) this.bar(info);
      else this.card(info);
    });
  }

  private finish(c: TalkChoice): void {
    const d = this.done;
    this.done = null;
    d?.(c);
  }

  private mount(el: HTMLElement, focus: HTMLElement): void {
    this.el?.remove();
    this.layer.append(el);
    this.layer.classList.add('is-open', 'tf-pk-open');
    this.el = el;
    focus.focus({ preventScroll: true });
  }

  private askButton(a: TalkOfferInfo['asks'][number]): HTMLButtonElement {
    const b = h('button', 'tf-btn tf-btn--small tf-talk-ask') as HTMLButtonElement;
    b.type = 'button';
    const pct = Math.round(a.chance * 100);
    b.append(h('span', 'tf-talk-label', a.label), h('span', `tf-talk-odds ${pct >= 60 ? 'is-good' : pct >= 30 ? 'is-mid' : 'is-bad'}`, `${pct}%`), h('span', 'tf-talk-hint', a.hint));
    b.setAttribute('aria-label', `${a.label}, ${pct} percent. ${a.hint}`);
    b.addEventListener('click', () => this.finish({ kind: 'ask', id: a.id }));
    return b;
  }

  private fightButton(): HTMLButtonElement {
    const b = h('button', 'tf-btn tf-btn--small tf-bi-fight', 'Fight') as HTMLButtonElement;
    b.type = 'button';
    b.addEventListener('click', () => this.finish({ kind: 'fight' }));
    return b;
  }

  private bar(info: TalkOfferInfo): void {
    const beast = info.mode === 'beast';
    const el = h('div', `tf-bi tf-bi--short tf-talk tf-talk-bar${beast ? ' tf-talk-bar--beast' : ''}`);
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', info.bar);
    const box = h('div', 'tf-bi-card');
    const fight = this.fightButton();
    const row = h('div', 'tf-talk-row');
    row.append(h('div', 'tf-talk-say', info.bar), fight);
    if (!beast) {
      const talk = h('button', 'tf-btn tf-btn--small', 'Talk') as HTMLButtonElement;
      talk.type = 'button';
      talk.addEventListener('click', () => this.card(info));
      row.append(talk);
    }
    box.append(row);
    if (beast) {
      const list = h('div', 'tf-talk-asks');
      for (const a of info.asks) list.append(this.askButton(a));
      box.append(list);
    }
    el.append(box);
    this.mount(el, fight);
  }

  private card(info: TalkOfferInfo): void {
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
    for (const a of info.asks) {
      const b = this.askButton(a);
      list.append(b);
      buttons.push(b);
    }
    card.append(list);
    const risk = Math.round(info.risk * 100);
    card.append(h('div', 'tf-talk-risk', info.mode !== 'disguise' ? `If you fail, they fight, and may strike first (${risk}%).` : `If you fail, they may see through you (${risk}%) and strike first.${info.fails > 0 ? ' Each failed ask makes the next harder.' : ''}`));
    const btns = h('div', 'tf-bi-btns');
    const back = h('button', 'tf-btn tf-btn--small', 'Back off') as HTMLButtonElement;
    back.type = 'button';
    const fight = this.fightButton();
    btns.append(back, fight);
    back.addEventListener('click', () => this.finish({ kind: 'back' }));
    card.append(btns);
    el.append(card);
    this.mount(el, buttons[0] ?? fight);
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

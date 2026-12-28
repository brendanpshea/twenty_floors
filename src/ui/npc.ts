import './parley.css';
import './npc.css';
import type { NpcTalkInfo } from '../core/types';
import { h } from './dom';
import { createIcon } from './icons';
import { ensureMonsterAtlas, loadMonsterAtlas, setMonsterPortrait } from './monsterPortraits';
import { portraitEl } from './portraits';

/** Typographic quotes: one that opens a word faces the other way from an apostrophe. */
export const curly = (s: string): string => s.replace(/(^|[\s(])'(?=\S)/g, '$1‘').replace(/'/g, '’');

/**
 * The conversation card (src/game/npc.ts): who is speaking, what was asked, the answer, and what the hero may say next. It stays up from line to line (the
 * list keeps its place), until close(). Escape says goodbye. Textual content only (textContent), no innerHTML.
 */
export class NpcCard {
  private el: HTMLElement | null = null;
  private done: ((id: string) => void) | null = null;

  constructor(private readonly layer: HTMLElement) {}

  show(info: NpcTalkInfo): Promise<string> {
    this.done?.('leave');
    ensureMonsterAtlas(info.depth);
    const el = this.el ?? h('div', 'tf-bi tf-pk-offer tf-talk tf-npc');
    const list0 = el.querySelector('.tf-npc-asks');
    const scroll = list0?.scrollTop ?? 0;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', `${info.name}, ${info.role}`);
    const card = h('div', 'tf-bi-card');
    const head = h('div', 'tf-bi-head');
    const port = h('div', `tf-bi-port${info.ghost ? ' tf-npc-ghost' : ''}`);
    const mp = h('div', 'tf-mport');
    if (info.icon) port.append(createIcon(info.icon as Parameters<typeof createIcon>[0], 'tf-icon tf-npc-icon'));
    else if (info.face) port.append(portraitEl(info.face, 72));
    else if (info.defId && setMonsterPortrait(mp, info.defId, info.key, info.depth, 'target')) {
      // It may be a creature of another depth: its own sheet, not only this floor's.
      void loadMonsterAtlas(Number(mp.dataset['matlas']));
      port.append(mp);
    }
    else port.append(h('div', 'tf-bi-letter', info.name.charAt(0)));
    const names = h('div', 'tf-bi-names');
    names.append(h('div', 'tf-bi-name', info.name), h('div', 'tf-bi-type', info.role));
    head.append(port, names);
    const said = h('div', 'tf-npc-said');
    said.setAttribute('aria-live', 'polite');
    if (info.asked) said.append(h('div', 'tf-npc-asked', curly(info.asked)));
    said.append(h('p', 'tf-npc-line', info.told ? curly(info.line) : `“${curly(info.line)}”`));
    if (info.got) said.append(h('p', 'tf-npc-got', curly(info.got)));
    const list = h('div', 'tf-talk-asks tf-npc-asks');
    const finish = (id: string): void => {
      const d = this.done;
      this.done = null;
      d?.(id);
    };
    let first: HTMLButtonElement | null = null;
    for (const o of info.options) {
      const b = h('button', `tf-btn tf-btn--small tf-talk-ask tf-npc-opt tf-npc-opt--${o.kind}${o.asked ? ' is-asked' : ''}`) as HTMLButtonElement;
      b.type = 'button';
      b.dataset['id'] = o.id;
      b.append(h('span', 'tf-talk-label', curly(o.label)));
      if (o.asked) b.append(createIcon('check'));
      const hint = o.off ?? o.hint;
      if (hint) b.append(h('span', 'tf-talk-hint', hint));
      b.setAttribute('aria-label', `${o.label}${hint ? `. ${hint}` : ''}${o.asked ? ' (asked)' : ''}`);
      if (o.off) {
        b.disabled = true;
        b.classList.add('is-off');
      } else {
        b.addEventListener('click', () => finish(o.id));
        // Never on a choice that starts a fight: a key held down must not make it.
        if (!first && !o.asked && o.kind !== 'warn') first = b;
      }
      list.append(b);
    }
    const btns = h('div', 'tf-bi-btns');
    const leave = h('button', 'tf-btn tf-btn--small', info.leave) as HTMLButtonElement;
    leave.type = 'button';
    leave.addEventListener('click', () => finish('leave'));
    btns.append(leave);
    card.append(head, said, list, btns);
    el.replaceChildren(card);
    el.onkeydown = (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        finish('leave');
      }
    };
    if (!this.el) this.layer.append(el);
    this.layer.classList.add('is-open', 'tf-pk-open');
    this.el = el;
    list.scrollTop = scroll;
    return new Promise<string>((resolve) => {
      this.done = resolve;
      (first ?? leave).focus({ preventScroll: true });
    });
  }

  close(): void {
    this.done?.('leave');
    this.done = null;
    const el = this.el;
    this.el = null;
    this.layer.classList.remove('is-open', 'tf-pk-open');
    if (!el) return;
    el.classList.add('is-leaving');
    window.setTimeout(() => el.remove(), 200);
  }
}

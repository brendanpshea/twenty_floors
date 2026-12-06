import { getItem } from '../rules';
import type { BossIntroInfo } from '../core/types';
import { h } from './dom';
import { itemGlyph } from './gearView';
import { ensureMonsterAtlas, setMonsterPortrait } from './monsterPortraits';

/**
 * The boss intro card (HOUSE RULE): a portrait, the generated name and epithet, the creature kind in small type, one spoken line, what
 * the hero holds against the boss's trick (or the floor's note about it), and Fight / Talk. It stays until the player taps, clicks, or presses Enter, Space or Esc (or the Fight button);
 * the game waits for it (src/game/combatController.ts). Talk is a parley hook that is off for now.
 */
export class BossIntroCard {
  private el: HTMLElement | null = null;
  private skipNow: (() => void) | null = null;
  private off: (() => void) | null = null;

  constructor(private readonly layer: HTMLElement) {}

  show(info: BossIntroInfo, opts: { short: boolean; reducedMotion: boolean }): Promise<void> {
    this.close();
    ensureMonsterAtlas(info.depth);
    const el = h('div', `tf-bi${opts.short ? ' tf-bi--short' : ''}${opts.reducedMotion ? ' tf-bi--still' : ''}`);
    el.setAttribute('role', 'status');
    el.setAttribute('aria-label', `${info.name} ${info.epithet}, ${info.typeLabel}${info.kindLine ? `, ${info.kindLine}` : ''}`.trim());

    const card = h('div', 'tf-bi-card');
    const head = h('div', 'tf-bi-head');
    const port = h('div', 'tf-bi-port');
    const mp = h('div', 'tf-mport');
    if (setMonsterPortrait(mp, info.defId, info.key, info.depth, 'target')) port.append(mp);
    else {
      // No print for this monster: a letter tile.
      port.append(h('div', 'tf-bi-letter', info.name.charAt(0).toUpperCase()));
    }
    const names = h('div', 'tf-bi-names');
    names.append(h('div', 'tf-bi-name', info.name));
    if (info.epithet) names.append(h('div', 'tf-bi-epithet', info.epithet));
    names.append(h('div', 'tf-bi-type', info.typeLabel));
    if (info.kindLine) names.append(h('div', 'tf-bi-kind', info.kindLine));
    head.append(port, names);
    card.append(head, h('div', 'tf-bi-line', `“${info.line}”`));
    if (info.epitaph) {
      const ep = h('figure', 'tf-epitaph tf-epitaph--card');
      ep.append(h('blockquote', 'tf-epitaph-text', info.epitaph.text), h('figcaption', 'tf-epitaph-by', `— ${info.epitaph.attribution}`));
      card.append(ep);
    }

    if (info.bane) {
      const row = h('div', 'tf-bi-row tf-bi-row--bane');
      const def = getItem(info.bane.itemId);
      const ic = h('span', 'tf-bi-icon');
      ic.append(itemGlyph(def, 28));
      row.append(ic, h('span', 'tf-bi-rowtext', `You have: ${info.bane.name}`));
      card.append(row);
    } else if (info.hint) {
      card.append(h('div', 'tf-bi-row tf-bi-row--hint', info.hint));
    }

    const btns = h('div', 'tf-bi-btns');
    const fight = h('button', 'tf-btn tf-btn--small tf-bi-fight', 'Fight') as HTMLButtonElement;
    fight.type = 'button';
    const talk = h('button', 'tf-btn tf-btn--small tf-bi-talk', 'Talk') as HTMLButtonElement;
    talk.type = 'button';
    talk.disabled = true;
    talk.title = 'Not yet';
    talk.setAttribute('aria-label', 'Talk (not yet)');
    btns.append(fight, talk);
    card.append(btns, h('div', 'tf-bi-hint', 'Tap, or press Enter or Space'));
    el.append(card);
    this.layer.append(el);
    this.layer.classList.add('is-open');
    this.el = el;

    return new Promise<void>((resolve) => {
      const skip = (e?: Event): void => {
        e?.stopPropagation();
        if (e && e.type === 'keydown') e.preventDefault();
        resolve();
      };
      this.skipNow = resolve;
      const shownAt = performance.now();
      const onKey = (e: KeyboardEvent): void => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        // Other keys must not move the hero underneath the card.
        if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Escape') {
          e.stopPropagation();
          e.preventDefault();
          return;
        }
        if (e.repeat || performance.now() - shownAt < 300) {
          e.stopPropagation();
          e.preventDefault();
          return;
        }
        skip(e);
      };
      const onClick = (e: Event): void => {
        if (performance.now() - shownAt < 300) return; // a stray tap from the move that started the fight
        skip(e);
      };
      el.addEventListener('click', onClick);
      window.addEventListener('keydown', onKey, true);
      this.off = () => {
        el.removeEventListener('click', onClick);
        window.removeEventListener('keydown', onKey, true);
      };
    });
  }

  /** Take the card down (a quick fade) and stop listening. */
  close(): void {
    this.off?.();
    this.off = null;
    this.skipNow?.();
    this.skipNow = null;
    const el = this.el;
    this.el = null;
    this.layer.classList.remove('is-open');
    if (!el) return;
    el.classList.add('is-leaving');
    window.setTimeout(() => el.remove(), 200);
  }
}

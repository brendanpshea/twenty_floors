import type { LootEvent } from '../core/types';
import { getItem } from '../rules';
import { h } from './dom';
import { itemGlyph } from './gearView';
import { GOLD_ICONS, itemIconUrl } from './itemIcons';

/**
 * A small card that says what was just picked up. One card at a time; pickups that arrive while it is up wait their turn,
 * and several waiting ones are merged into one. It never takes focus and only the card itself takes taps.
 */

const BASE_MS = 3500;
const EXTRA_MS_PER_LINE = 600;
/** From this much gold the icon is the pouch instead of the pile. */
export const BIG_GOLD = 100;

const TITLES: Record<LootEvent['source'], string> = { chest: 'Chest', boss: 'Boss hoard', found: 'Found', vault: 'Vault', key: 'Key found', gift: 'Yours' };

export function lootTitle(source: LootEvent['source']): string {
  return TITLES[source];
}

/** How long a card with this many lines stays: 3.5 s, longer from four lines. */
export function lootDuration(lines: number): number {
  return BASE_MS + Math.max(0, lines - 3) * EXTRA_MS_PER_LINE;
}

function lineCount(e: LootEvent): number {
  return e.items.length + (e.gold > 0 ? 1 : 0);
}

/** Several pickups as one: gold added, equal items stacked, a mixed source reads "Found". */
export function mergeLoot(events: readonly LootEvent[]): LootEvent {
  const items: LootEvent['items'] = [];
  for (const e of events) {
    for (const it of e.items) {
      const same = items.find((x) => x.itemId === it.itemId);
      if (same) same.quantity += it.quantity;
      else items.push({ ...it });
    }
  }
  const first = events[0]?.source ?? 'found';
  return { source: events.every((e) => e.source === first) ? first : 'found', gold: events.reduce((n, e) => n + e.gold, 0), items };
}

function goldIcon(gold: number): Node {
  const img = document.createElement('img');
  img.className = 'tf-item-img';
  img.src = itemIconUrl(gold >= BIG_GOLD ? GOLD_ICONS[1] : GOLD_ICONS[0]);
  img.alt = '';
  img.width = 32;
  img.height = 32;
  img.draggable = false;
  return img;
}

function row(icon: Node, name: string, cls: string): HTMLElement {
  const li = h('li', `tf-loot-row${cls}`);
  const box = h('span', 'tf-loot-icon');
  box.append(icon);
  li.append(box, h('span', 'tf-loot-name', name));
  return li;
}

export class LootToast {
  private readonly queue: LootEvent[] = [];
  private card: HTMLElement | null = null;
  private timer = 0;
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || !this.card || this.modalOpen()) return;
    e.preventDefault();
    e.stopPropagation();
    this.dismiss();
  };

  /** `modalOpen` says a dialog or screen is up: Esc then belongs to it, not to the card. */
  constructor(
    private readonly layer: HTMLElement,
    private readonly modalOpen: () => boolean = () => false,
  ) {}

  /** The card now showing, if any. */
  get current(): HTMLElement | null {
    return this.card;
  }

  /** Pickups waiting behind the card (after merging, at most one). */
  get waiting(): number {
    return this.queue.length;
  }

  show(event: LootEvent): void {
    if (event.gold <= 0 && event.items.length === 0) return;
    this.queue.push(event);
    if (!this.card) this.next();
    else if (this.queue.length > 1) this.queue.splice(0, this.queue.length, mergeLoot(this.queue));
  }

  /** Close the card now; the waiting pickup (if any) follows. */
  dismiss(): void {
    window.clearTimeout(this.timer);
    window.removeEventListener('keydown', this.onKey, true);
    this.card?.remove();
    this.card = null;
    if (this.queue.length > 0) this.next();
  }

  private next(): void {
    const e = this.queue.shift();
    if (!e) return;
    const card = h('div', 'tf-loot');
    card.setAttribute('role', 'status');
    card.setAttribute('aria-live', 'polite');
    card.append(h('div', 'tf-loot-title', lootTitle(e.source)));
    const list = h('ul', 'tf-loot-list');
    if (e.gold > 0) list.append(row(goldIcon(e.gold), `${e.gold} gold`, ' tf-loot-row--gold'));
    for (const it of e.items) {
      const def = getItem(it.itemId);
      const qty = it.quantity > 1 ? `${it.quantity} x ` : '';
      const rar = def && def.magicBonus !== undefined ? ` tf-loot-rar tf-rar--${def.rarity ?? 'common'}` : '';
      // itemGlyph is the painted icon if the item has one, else the line-drawn glyph gearView shows.
      list.append(row(itemGlyph(def, 32), `${qty}${def?.name ?? it.itemId}`, rar));
    }
    card.append(list);
    card.addEventListener('click', () => this.dismiss());
    this.card = card;
    this.layer.append(card);
    window.addEventListener('keydown', this.onKey, true);
    this.timer = window.setTimeout(() => this.dismiss(), lootDuration(lineCount(e)));
  }
}

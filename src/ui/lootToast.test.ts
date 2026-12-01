import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LootEvent } from '../core/types';
import { LootToast, lootDuration, mergeLoot } from './lootToast';

// A just-enough DOM: the toast only builds elements, sets attributes, listens and removes itself.
class FakeEl {
  tag: string;
  className = '';
  textContent = '';
  innerHTML = '';
  src = '';
  alt = '';
  width = 0;
  height = 0;
  draggable = false;
  loading = '';
  decoding = '';
  title = '';
  parent: FakeEl | null = null;
  children: FakeEl[] = [];
  attrs: Record<string, string> = {};
  dataset: Record<string, string> = {};
  listeners: Record<string, (e: unknown) => void> = {};
  constructor(tag: string) {
    this.tag = tag;
  }
  get classList() {
    return { contains: (c: string) => this.className.split(' ').includes(c) };
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  append(...n: FakeEl[]): void {
    for (const c of n) {
      c.parent = this;
      this.children.push(c);
    }
  }
  addEventListener(t: string, fn: (e: unknown) => void): void {
    this.listeners[t] = fn;
  }
  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  all(): FakeEl[] {
    return [this, ...this.children.flatMap((c) => c.all())];
  }
  byClass(c: string): FakeEl[] {
    return this.all().filter((e) => e.classList.contains(c));
  }
}

let keyHandler: ((e: unknown) => void) | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  keyHandler = undefined;
  const doc = { createElement: (t: string) => new FakeEl(t), createElementNS: (_: string, t: string) => new FakeEl(t) };
  const win = {
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: number) => clearTimeout(id),
    addEventListener: (_t: string, fn: (e: unknown) => void) => {
      keyHandler = fn;
    },
    removeEventListener: () => {
      keyHandler = undefined;
    },
  };
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
  vi.stubGlobal('HTMLElement', FakeEl);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const chest = (gold: number, ...items: LootEvent['items']): LootEvent => ({ source: 'chest', gold, items });
const setup = (modal = () => false) => {
  const layer = new FakeEl('div');
  const toast = new LootToast(layer as unknown as HTMLElement, modal);
  return { layer, toast };
};
const names = (layer: FakeEl) => layer.byClass('tf-loot-name').map((e) => e.textContent);
const esc = () => ({ key: 'Escape', ctrlKey: false, metaKey: false, altKey: false, preventDefault: vi.fn(), stopPropagation: vi.fn() });

describe('loot pop-up', () => {
  it('shows a titled card with a painted icon per item, and gold with the pile or the pouch', () => {
    const { layer, toast } = setup();
    toast.show(chest(40, { itemId: 'potion_healing', quantity: 2 }, { itemId: 'collar_of_protection_1', quantity: 1 }));
    expect(layer.byClass('tf-loot-title')[0]?.textContent).toBe('Chest');
    expect(names(layer)).toEqual(['40 gold', '2 x Potion of Healing', expect.stringMatching(/Collar/)]);
    const imgs = layer.all().filter((e) => e.tag === 'img');
    expect(imgs.map((i) => i.src)).toEqual([expect.stringContaining('gold_pile.webp'), expect.stringContaining('potion_healing.webp')]);
    // The collar has no painted icon: it keeps the line-drawn glyph.
    expect(layer.all().some((e) => e.tag === 'svg')).toBe(true);
    toast.dismiss();
    toast.show(chest(500));
    expect(layer.all().filter((e) => e.tag === 'img')[0]?.src).toContain('coin_pouch.webp');
  });

  it('dismisses on a tap, on Escape, and by itself after 3.5 s (longer with 4+ lines)', () => {
    const { layer, toast } = setup();
    toast.show(chest(5));
    layer.children[0]?.listeners['click']?.({});
    expect(toast.current).toBeNull();

    toast.show(chest(5));
    const e = esc();
    keyHandler?.(e);
    expect(toast.current).toBeNull();
    expect(e.preventDefault).toHaveBeenCalled();

    toast.show(chest(5));
    vi.advanceTimersByTime(3499);
    expect(toast.current).not.toBeNull();
    vi.advanceTimersByTime(2);
    expect(toast.current).toBeNull();
    expect(layer.children).toHaveLength(0);

    expect(lootDuration(3)).toBe(3500);
    expect(lootDuration(5)).toBeGreaterThan(3500);
  });

  it('leaves Escape to an open dialog', () => {
    const { toast } = setup(() => true);
    toast.show(chest(5));
    keyHandler?.(esc());
    expect(toast.current).not.toBeNull();
  });

  it('queues pickups that arrive while it is up, merged into one, and shows them next', () => {
    const { layer, toast } = setup();
    toast.show(chest(10, { itemId: 'potion_healing', quantity: 1 }));
    toast.show(chest(20, { itemId: 'potion_healing', quantity: 1 }));
    toast.show({ source: 'boss', gold: 5, items: [{ itemId: 'potion_healing', quantity: 1 }] });
    expect(layer.children).toHaveLength(1);
    expect(toast.waiting).toBe(1);
    vi.advanceTimersByTime(3600);
    expect(layer.byClass('tf-loot-title')[0]?.textContent).toBe('Found');
    expect(names(layer)).toEqual(['25 gold', '2 x Potion of Healing']);
    expect(toast.waiting).toBe(0);
  });

  it('ignores an empty pickup, and merges by adding', () => {
    const { layer, toast } = setup();
    toast.show(chest(0));
    expect(layer.children).toHaveLength(0);
    expect(mergeLoot([chest(1), chest(2)]).gold).toBe(3);
  });
});

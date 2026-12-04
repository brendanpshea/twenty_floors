import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveSlotView, TitleChoice } from '../core/types';

// A just-enough DOM: the title builds elements, sets attributes, listens, and swaps children for the How to play page.
class FakeText {
  constructor(public textContent: string) {}
}
type Node = FakeEl | FakeText;
class FakeEl {
  className = '';
  textContent = '';
  src = '';
  alt = '';
  type = '';
  draggable = false;
  loading = '';
  decoding = '';
  width = 0;
  height = 0;
  attrs: Record<string, string> = {};
  dataset: Record<string, string> = {};
  vars: Record<string, string> = {};
  style = { setProperty: (k: string, v: string) => void (this.vars[k] = v), width: '', height: '' } as unknown as CSSStyleDeclaration & { setProperty(k: string, v: string): void };
  childNodes: Node[] = [];
  listeners: Record<string, Array<(e: unknown) => void>> = {};
  focused = false;
  constructor(public tag: string) {}
  get classList() {
    const set = (): string[] => this.className.split(' ').filter(Boolean);
    return {
      contains: (c: string) => set().includes(c),
      add: (c: string) => void (this.className = [...new Set([...set(), c])].join(' ')),
      remove: (c: string) => void (this.className = set().filter((x) => x !== c).join(' ')),
    };
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  getAttribute(k: string): string | null {
    return this.attrs[k] ?? null;
  }
  removeAttribute(k: string): void {
    delete this.attrs[k];
  }
  append(...n: Array<Node | string>): void {
    for (const c of n) this.childNodes.push(typeof c === 'string' ? new FakeText(c) : c);
  }
  replaceChildren(...n: Node[]): void {
    this.childNodes = [...n];
  }
  addEventListener(t: string, fn: (e: unknown) => void): void {
    (this.listeners[t] ??= []).push(fn);
  }
  click(): void {
    for (const fn of this.listeners['click'] ?? []) fn({});
  }
  focus(): void {
    this.focused = true;
  }
  all(): FakeEl[] {
    return [this, ...this.childNodes.flatMap((c) => (c instanceof FakeEl ? c.all() : []))];
  }
  byClass(c: string): FakeEl[] {
    return this.all().filter((e) => e.classList.contains(c));
  }
  text(): string {
    return this.textContent + this.childNodes.map((c) => (c instanceof FakeEl ? c.text() : c.textContent)).join('');
  }
}

let buildTitle: typeof import('./title').buildTitle;
beforeEach(async () => {
  vi.stubGlobal('document', {
    createElement: (t: string) => new FakeEl(t),
    createElementNS: (_: string, t: string) => new FakeEl(t),
    createTextNode: (s: string) => new FakeText(s),
    baseURI: 'http://localhost/',
  });
  ({ buildTitle } = await import('./title'));
});
afterEach(() => vi.unstubAllGlobals());

const empty = (slot: 1 | 2 | 3): SaveSlotView => ({ slot, state: 'empty' });
const hero = (slot: 1 | 2 | 3, name: string, depth: number, savedAt: string, face = 'hero_dwarf_6'): SaveSlotView => ({
  slot,
  state: 'filled',
  hero: name,
  className: 'Fighter',
  level: depth,
  depth,
  theme: 'The Foundry',
  themeId: 'foundry',
  speciesId: 'dwarf',
  portrait: face,
  savedAt,
});
const build = (slots: SaveSlotView[], done: (c: TitleChoice) => void = () => undefined, confirm?: (c: TitleChoice) => Promise<boolean>): FakeEl =>
  buildTitle(slots, done, confirm) as unknown as FakeEl;

describe('title screen', () => {
  it('builds with no saves: a new-run button, three empty slots, the whole ruler, the painted still', async () => {
    const picks: TitleChoice[] = [];
    const root = build([empty(1), empty(2), empty(3)], (c) => picks.push(c));
    expect(root.classList.contains('tf-screen--title')).toBe(true);
    expect(root.byClass('tf-slot--empty')).toHaveLength(3);
    expect(root.byClass('tf-slot--filled')).toHaveLength(0);
    const cta = root.byClass('tf-btn--cta')[0]!;
    expect(cta.byClass('tf-cta-label')[0]!.text()).toBe('New run');
    cta.click();
    expect(picks).toEqual([{ action: 'new', slot: 1 }]);
    expect(root.byClass('tf-ruler-notch')).toHaveLength(20);
    expect(root.byClass('is-here')).toHaveLength(0);
    // The still and its dimming layer are always there (the 3D only fades the still out); decorative.
    const bg = root.byClass('tf-tb')[0]!;
    expect(bg.attrs['aria-hidden']).toBe('true');
    expect(bg.byClass('tf-tb-still')).toHaveLength(1);
    expect(bg.byClass('tf-tb-ring')).toHaveLength(9);
    expect(root.byClass('tf-title-name')[0]!.attrs['aria-label']).toBe('Twenty Floors');
    await Promise.resolve();
    expect(cta.focused).toBe(true);
  });

  it('builds with one save: Continue the hero, their face and band colour on the card, the furthest floor marked', () => {
    const picks: TitleChoice[] = [];
    const root = build([hero(1, 'Brenna', 8, '2026-11-27T19:42:00Z'), empty(2), empty(3)], (c) => picks.push(c));
    const cta = root.byClass('tf-btn--cta')[0]!;
    expect(cta.byClass('tf-cta-label')[0]!.text()).toBe('Continue');
    expect(cta.byClass('tf-cta-sub')[0]!.text()).toBe('Brenna, floor 8');
    cta.click();
    expect(picks).toEqual([{ action: 'continue', slot: 1 }]);
    const card = root.byClass('tf-slot--filled')[0]!;
    expect(card.vars['--band']).toBe('#ee8a34');
    expect(card.byClass('tf-slot-face')[0]!.dataset['pid']).toBe('hero_dwarf_6');
    expect(card.text()).toContain('Floor 8, The Foundry');
    const notches = root.byClass('tf-ruler-notch');
    expect(notches[7]!.classList.contains('is-here')).toBe(true);
    expect(notches[3]!.classList.contains('is-reached')).toBe(true);
    expect(notches[12]!.classList.contains('is-ahead')).toBe(true);
    expect(root.byClass('tf-ruler')[0]!.attrs['aria-label']).toContain('floor 8');
  });

  it('builds with three saves and continues the newest; delete asks first', async () => {
    const picks: TitleChoice[] = [];
    const asked: TitleChoice[] = [];
    const root = build(
      [hero(1, 'Old', 3, '2026-01-01T00:00:00Z'), hero(2, 'Newest', 9, '2026-12-01T00:00:00Z', 'hero_whiskerfolk_2'), hero(3, 'Mid', 12, '2026-06-01T00:00:00Z', 'hero_hopling_3')],
      (c) => picks.push(c),
      async (c) => {
        asked.push(c);
        return true;
      },
    );
    expect(root.byClass('tf-slot--filled')).toHaveLength(3);
    root.byClass('tf-btn--cta')[0]!.click();
    expect(picks).toEqual([{ action: 'continue', slot: 2 }]);
    const del = root.all().find((e) => e.dataset['key'] === 'delete-3')!;
    del.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(asked).toEqual([{ action: 'delete', slot: 3 }]);
    expect(picks[1]).toEqual({ action: 'delete', slot: 3 });
    expect(root.byClass('tf-ruler-notch')[11]!.classList.contains('is-here')).toBe(true);
  });

  it('lists focusable controls in reading order: the big button, the inn, How to play, then each slot', () => {
    const root = build([hero(1, 'A', 2, '2026-01-01T00:00:00Z'), empty(2), empty(3)]);
    const keys = root
      .all()
      .filter((e) => e.tag === 'button')
      .map((e) => e.dataset['key']);
    expect(keys).toEqual(['cta', 'inn', 'how', 'continue-1', 'new-1', 'delete-1', 'new-2', 'new-3']);
  });

  it('has a Visit the inn button that goes to the inn, with no slot to confirm', () => {
    const picks: TitleChoice[] = [];
    const asked: TitleChoice[] = [];
    const root = build([empty(1), empty(2), empty(3)], (c) => picks.push(c), async (c) => (asked.push(c), true));
    const inn = root.all().find((e) => e.dataset['key'] === 'inn')!;
    expect(inn.text()).toBe('Visit the inn');
    inn.click();
    expect(picks).toEqual([{ action: 'inn', slot: 1 }]);
    expect(asked).toEqual([]);
  });

  it('has a damaged slot that can only be deleted', () => {
    const root = build([{ slot: 1, state: 'damaged' }, empty(2), empty(3)]);
    expect(root.byClass('tf-slot--damaged')[0]!.all().filter((e) => e.tag === 'button').map((e) => e.dataset['key'])).toEqual(['delete-1']);
  });
});

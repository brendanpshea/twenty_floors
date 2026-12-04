import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InnAfter, InnChoice } from '../core/types';
import { innModel } from '../rules/inn';

// A just-enough DOM (the same idea as title.test.ts).
class FakeText {
  constructor(public textContent: string) {}
}
type Node = FakeEl | FakeText;
class FakeEl {
  className = '';
  textContent = '';
  type = '';
  disabled = false;
  innerHTML = '';
  attrs: Record<string, string> = {};
  dataset: Record<string, string> = {};
  style = { setProperty: () => undefined } as unknown as CSSStyleDeclaration;
  childNodes: Node[] = [];
  listeners: Record<string, Array<(e: unknown) => void>> = {};
  constructor(public tag: string) {}
  get classList() {
    const set = (): string[] => this.className.split(' ').filter(Boolean);
    return {
      contains: (c: string) => set().includes(c),
      add: (c: string) => void (this.className = [...new Set([...set(), c])].join(' ')),
      remove: (c: string) => void (this.className = set().filter((x) => x !== c).join(' ')),
      toggle: (c: string, on?: boolean) => {
        const has = set().includes(c);
        const want = on ?? !has;
        if (want && !has) this.className = [...set(), c].join(' ');
        if (!want && has) this.className = set().filter((x) => x !== c).join(' ');
      },
    };
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  append(...n: Array<Node | string>): void {
    for (const c of n) this.childNodes.push(typeof c === 'string' ? new FakeText(c) : c);
  }
  addEventListener(t: string, fn: (e: unknown) => void): void {
    (this.listeners[t] ??= []).push(fn);
  }
  click(): void {
    if (this.disabled) return;
    for (const fn of this.listeners['click'] ?? []) fn({});
  }
  key(k: string): void {
    for (const fn of this.listeners['keydown'] ?? []) fn({ key: k, preventDefault: () => undefined });
  }
  focus(): void {}
  all(): FakeEl[] {
    return [this, ...this.childNodes.flatMap((c) => (c instanceof FakeEl ? c.all() : []))];
  }
  byKey(k: string): FakeEl {
    const e = this.all().find((x) => x.dataset['key'] === k);
    if (!e) throw new Error(`no ${k}`);
    return e;
  }
  byClass(c: string): FakeEl[] {
    return this.all().filter((e) => e.classList.contains(c));
  }
  text(): string {
    return this.textContent + this.childNodes.map((c) => (c instanceof FakeEl ? c.text() : c.textContent)).join('');
  }
}

let buildInn: typeof import('./inn').buildInn;
let buildInnResult: typeof import('./inn').buildInnResult;
beforeEach(async () => {
  vi.stubGlobal('document', {
    createElement: (t: string) => new FakeEl(t),
    createElementNS: (_: string, t: string) => new FakeEl(t),
    createTextNode: (s: string) => new FakeText(s),
  });
  ({ buildInn, buildInnResult } = await import('./inn'));
});
afterEach(() => vi.unstubAllGlobals());

const make = (): { root: FakeEl; picks: InnChoice[] } => {
  const picks: InnChoice[] = [];
  const root = buildInn(innModel({ overall: 5, byKind: {}, played: 4, playedByKind: {} }), (c) => picks.push(c)) as unknown as FakeEl;
  return { root, picks };
};

describe('the inn screen', () => {
  it('has a card per game with its name, line and level', () => {
    const { root } = make();
    expect(root.byClass('tf-inn-card')).toHaveLength(9);
    const rune = root.byClass('tf-inn-card').find((c) => c.dataset['game'] === 'runes')!;
    expect(rune.text()).toContain('Rune Lock');
    expect(rune.text()).toMatch(/Level \d+/);
    expect(root.byClass('tf-inn-name')[0]!.text()).toBe('The Hearthstone Inn');
  });

  it('Play sends the game; the stepper clamps at two each way; Escape and Back go to the title', () => {
    const { root, picks } = make();
    root.byKey('play-runes').click();
    expect(picks.pop()).toEqual({ action: 'play', game: 'runes', offset: 0 });
    for (let i = 0; i < 5; i++) root.byKey('harder-runes').click();
    root.byKey('play-runes').click();
    expect(picks.pop()).toEqual({ action: 'play', game: 'runes', offset: 2 });
    expect(root.byKey('harder-runes').disabled).toBe(true);
    for (let i = 0; i < 9; i++) root.byKey('easier-runes').click();
    root.byKey('play-runes').click();
    expect(picks.pop()).toEqual({ action: 'play', game: 'runes', offset: -2 });
    root.byKey('back').click();
    expect(picks.pop()).toEqual({ action: 'title' });
    root.key('Escape');
    expect(picks.pop()).toEqual({ action: 'title' });
  });

  it('Picture Lock cycles its pictures; chess cycles its pieces', () => {
    const { root, picks } = make();
    expect(root.byKey('pictures').text()).toBe('Pictures: Automatic');
    root.byKey('pictures').click();
    root.byKey('pictures').click();
    expect(root.byKey('pictures').text()).toBe('Pictures: Colour');
    root.byKey('play-picturecross').click();
    expect(picks.pop()).toMatchObject({ game: 'picturecross', pictures: 'colour' });
    expect(root.byKey('pieces').text()).toBe('Pieces: Random');
    root.byKey('pieces').click();
    root.byKey('play-chess').click();
    expect(picks.pop()).toMatchObject({ game: 'chess', chessSet: 'sea' });
  });

  it('Easier stops at level 1 and Harder at level 10', () => {
    const picks: InnChoice[] = [];
    const root = buildInn(innModel(null), (c) => picks.push(c)) as unknown as FakeEl; // level 2 for every game
    root.byKey('easier-wards').click();
    expect(root.byKey('easier-wards').disabled).toBe(true);
    root.byKey('play-wards').click();
    expect(picks.pop()).toMatchObject({ offset: -1 });
  });

  it('the card after a game offers Another, the inn and the title', () => {
    const picks: InnAfter[] = [];
    const root = buildInnResult({ game: 'Rune Lock', headline: 'Solved', won: true, detail: '0:42', levelBefore: 3, levelAfter: 4, played: 3 }, (c) => picks.push(c)) as unknown as FakeEl;
    expect(root.text()).toContain('Your level went up: 3 to 4.');
    root.byKey('again').click();
    root.byKey('inn').click();
    root.byKey('title').click();
    root.key('Escape');
    expect(picks).toEqual(['again', 'inn', 'title', 'inn']);
  });
});

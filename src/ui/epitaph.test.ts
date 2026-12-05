import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showBanner } from './screens';

// A just-enough DOM: the banner only builds elements, sets attributes, listens and removes itself.
class FakeEl {
  className = '';
  textContent = '';
  attrs: Record<string, string> = {};
  children: FakeEl[] = [];
  parent: FakeEl | null = null;
  constructor(public tag: string) {}
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  append(...n: FakeEl[]): void {
    for (const c of n) {
      c.parent = this;
      this.children.push(c);
    }
  }
  replaceChildren(...n: FakeEl[]): void {
    this.children = [];
    this.append(...n);
  }
  addEventListener(): void {}
  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
  }
  all(): FakeEl[] {
    return [this, ...this.children.flatMap((c) => c.all())];
  }
  byClass(c: string): FakeEl[] {
    return this.all().filter((e) => e.className.split(' ').includes(c));
  }
}

beforeEach(() => {
  vi.stubGlobal('document', { createElement: (t: string) => new FakeEl(t) });
  vi.stubGlobal('window', { setTimeout: () => 0 });
});
afterEach(() => vi.unstubAllGlobals());

describe('floor banner epitaph', () => {
  it('renders the quote and its attribution under the title', () => {
    const layer = new FakeEl('div');
    showBanner(layer as unknown as HTMLElement, 'Floor 9', 'The Burning Pit', { text: 'Better to reign in Hell than serve in Heaven.', attribution: 'John Milton, Paradise Lost' });
    expect(layer.byClass('tf-banner-text')[0]?.textContent).toBe('Floor 9');
    expect(layer.byClass('tf-epitaph-text')[0]?.textContent).toBe('Better to reign in Hell than serve in Heaven.');
    expect(layer.byClass('tf-epitaph-by')[0]?.textContent).toBe('— John Milton, Paradise Lost');
    const order = layer.byClass('tf-banner')[0]?.children.map((c) => c.className);
    expect(order).toEqual(['tf-banner-text', 'tf-banner-sub', 'tf-epitaph']);
  });

  it('renders no epitaph when there is none', () => {
    const layer = new FakeEl('div');
    showBanner(layer as unknown as HTMLElement, 'Floor 2', 'The Crypt');
    expect(layer.byClass('tf-epitaph')).toHaveLength(0);
  });
});

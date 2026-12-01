import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TRACK_TOAST_MS, TrackToast } from './trackToast';

class FakeEl {
  className = '';
  textContent = '';
  parent: FakeEl | null = null;
  children: FakeEl[] = [];
  attrs: Record<string, string> = {};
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
  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { createElement: (t: string) => new FakeEl(t) });
  vi.stubGlobal('window', { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('now playing toast', () => {
  it('shows title and composer for three seconds, then removes itself', () => {
    const layer = new FakeEl('div');
    const t = new TrackToast(layer as unknown as HTMLElement);
    expect(t.show('Gnossienne No. 2', 'Erik Satie')).toBe(true);
    expect(layer.children).toHaveLength(1);
    expect(layer.children[0]!.children[1]!.textContent).toBe('Gnossienne No. 2 — Erik Satie');
    vi.advanceTimersByTime(TRACK_TOAST_MS - 1);
    expect(layer.children).toHaveLength(1);
    vi.advanceTimersByTime(2);
    expect(layer.children).toHaveLength(0);
  });

  it('a new piece replaces the old note', () => {
    const layer = new FakeEl('div');
    const t = new TrackToast(layer as unknown as HTMLElement);
    t.show('A', 'x');
    t.show('B', 'y');
    expect(layer.children).toHaveLength(1);
    expect(layer.children[0]!.children[1]!.textContent).toContain('B');
  });

  it('is suppressed while a menu, dialog or puzzle is open', () => {
    const layer = new FakeEl('div');
    let open = true;
    const t = new TrackToast(layer as unknown as HTMLElement, () => open);
    expect(t.show('A', 'x')).toBe(false);
    expect(layer.children).toHaveLength(0);
    open = false;
    expect(t.show('A', 'x')).toBe(true);
  });
});

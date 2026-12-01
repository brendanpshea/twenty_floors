import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FloorPlan, Renderer3D } from '../core/types';
import { canDrift, pickRoom, startTitleBackdrop } from './titleBackdrop';

interface Calls {
  lite: boolean[];
  loads: number;
  views: number;
  focus: number;
}

function fakeRenderer(drift: boolean): { r: Renderer3D; calls: Calls } {
  const calls: Calls = { lite: [], loads: 0, views: 0, focus: 0 };
  const base = {
    loadFloor: async (_: FloorPlan) => {
      calls.loads++;
    },
    focusCamera: () => {
      calls.focus++;
    },
  };
  const r = drift
    ? { ...base, setView: () => void calls.views++, setLite: (on: boolean) => void calls.lite.push(on) }
    : base;
  return { r: r as unknown as Renderer3D, calls };
}

let frames: Array<() => void> = [];
beforeEach(() => {
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => frames.push(fn));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
});
afterEach(() => vi.unstubAllGlobals());

describe('title backdrop', () => {
  it('skips the 3D on the low tier, with reduced motion, and on renderers that cannot drift', async () => {
    for (const o of [
      { tier: 'low' as const, reducedMotion: false, drift: true },
      { tier: 'high' as const, reducedMotion: true, drift: true },
      { tier: 'medium' as const, reducedMotion: false, drift: false },
    ]) {
      const { r, calls } = fakeRenderer(o.drift);
      const live: boolean[] = [];
      const b = startTitleBackdrop({ renderer: r, tier: o.tier, reducedMotion: o.reducedMotion, setLive: (on) => live.push(on), defer: (fn) => fn() });
      expect(b.mode).toBe('static');
      await b.stop();
      expect(calls.loads).toBe(0);
      expect(calls.lite).toEqual([]);
      expect(live).toEqual([]);
    }
  });

  it('builds the crypt, drifts in lite mode, fades the still out, and gives the renderer back on stop', async () => {
    const { r, calls } = fakeRenderer(true);
    expect(canDrift(r)).toBe(true);
    const live: boolean[] = [];
    const b = startTitleBackdrop({ renderer: r, tier: 'medium', reducedMotion: false, setLive: (on) => live.push(on), defer: (fn) => fn() });
    expect(b.mode).toBe('drift');
    // Let the floor load, then run the frames the controller queued (two rAFs for the fade, one for the drift).
    await vi.waitFor(() => expect(calls.loads).toBe(1));
    expect(calls.lite).toEqual([true]);
    for (let i = 0; i < 6; i++) frames.splice(0).forEach((f) => f());
    expect(calls.views).toBeGreaterThan(0);
    expect(live).toEqual([true]);
    await b.stop();
    expect(calls.lite).toEqual([true, false]);
    expect(live).toEqual([true, false]);
    const before = calls.views;
    frames.splice(0).forEach((f) => f());
    expect(calls.views).toBe(before);
  });

  it('stopped before it began never touches the renderer', async () => {
    const { r, calls } = fakeRenderer(true);
    let begin: () => void = () => undefined;
    const b = startTitleBackdrop({ renderer: r, tier: 'high', reducedMotion: false, defer: (fn) => (begin = fn) });
    await b.stop();
    begin();
    await Promise.resolve();
    expect(calls.loads).toBe(0);
    expect(calls.lite).toEqual([]);
  });

  it('picks a dressed room, not a passage', () => {
    const room = (id: number, role: 'combat' | 'passage', x0: number) => ({ id, role, bounds: { x0, y0: 0, x1: x0 + 3, y1: 3 }, center: { x: x0 + 1, y: 1 }, neighbors: [], distanceFromEntrance: id });
    const plan = {
      rooms: [room(0, 'passage', 0), room(1, 'combat', 10), room(2, 'combat', 20)],
      lights: [{ pos: { x: 21, y: 1 } }, { pos: { x: 22, y: 2 } }, { pos: { x: 1, y: 1 } }],
      props: [{ pos: { x: 11, y: 1 } }],
      entrance: { x: 0, y: 0 },
    } as unknown as FloorPlan;
    expect(pickRoom(plan)).toEqual({ x: 21, y: 1 });
  });
});

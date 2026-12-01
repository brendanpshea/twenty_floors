import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { QualityLevel } from '../core/types';
import { Effects, type EffectsHost } from './effects';
import { SPELL_FX } from './spellFx';

// A canvas that draws nothing: enough for the particle texture in a node test.
const stubCanvas = { width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop: () => undefined }), fillRect: () => undefined, fillStyle: '' }) };
const g = globalThis as unknown as { document?: unknown };
let saved: unknown;
beforeAll(() => {
  saved = g.document;
  g.document = { createElement: () => stubCanvas };
});
afterAll(() => {
  g.document = saved;
});

const host: EffectsHost = {
  point: (a, frac, out) => {
    const p = typeof a === 'string' ? { x: a === 'hero' ? 2 : 8, y: 3 } : a;
    out.set(p.x * 2 + 1, frac * 1.8, p.y * 2 + 1);
    return true;
  },
  hidden: () => false,
  cellRevealed: () => true,
  groundAt: () => 0,
  impact: () => Promise.resolve(),
  shake: () => undefined,
  solid: () => false,
  mapSize: { w: 64, h: 64 },
  hitPause: () => undefined,
  nudge: () => undefined,
};

const cells = Array.from({ length: 40 }, (_, i) => ({ x: 6 + (i % 7), y: 1 + Math.floor(i / 7) }));

function visibleMeshes(fx: Effects): number {
  let n = 0;
  fx.group.traverse((o) => {
    if ((o as { isMesh?: boolean }).isMesh && o.visible && !(o as { isInstancedMesh?: boolean }).isInstancedMesh) n++;
  });
  return n;
}

describe.each(['low', 'high'] as QualityLevel[])('spell effects (%s quality)', (quality) => {
  it('every spell in the table plays, resolves and leaves nothing behind', async () => {
    const fx = new Effects(host);
    fx.setQuality(quality);
    for (const id of Object.keys(SPELL_FX)) {
      const armor = SPELL_FX[id]!.travel === 'none';
      const done = fx.play({ kind: 'spell', id, from: armor ? 'hero' : 'hero', on: armor ? 'hero' : 'mon', cells, hops: [{ x: 10, y: 5 }, { x: 11, y: 2 }] });
      for (let i = 0; i < 150 && fx.busy; i++) fx.update(1 / 30);
      await expect(done, id).resolves.toBeUndefined();
      expect(fx.busy, id).toBe(false);
      expect(visibleMeshes(fx), id).toBe(0);
    }
    fx.dispose();
  });

  it('many at once do not exceed the pool and still all end', async () => {
    const fx = new Effects(host);
    fx.setQuality(quality);
    const all = Object.keys(SPELL_FX).map((id) => fx.play({ kind: 'spell', id, from: 'hero', on: 'mon', cells }));
    for (let i = 0; i < 200 && fx.busy; i++) fx.update(1 / 30);
    await Promise.all(all);
    expect(fx.busy).toBe(false);
    expect(visibleMeshes(fx)).toBe(0);
    fx.dispose();
  });

  it('an unknown spell or a missing anchor resolves at once', async () => {
    const fx = new Effects({ ...host, point: () => false });
    await expect(fx.play({ kind: 'spell', id: 'fireball', from: 'hero', on: 'mon' })).resolves.toBeUndefined();
    await expect(new Effects(host).play({ kind: 'spell', id: 'nope', from: 'hero', on: 'mon' })).resolves.toBeUndefined();
  });
});

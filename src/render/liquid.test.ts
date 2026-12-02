import { describe, expect, it } from 'vitest';
import { generateFloor } from '../gen/generate';
import { CellKind } from '../core/types';
import type { QualityLevel, ThemeId } from '../core/types';
import { maxPoolRise, poolLevels } from '../core/pools';
import { Fow } from './fow';
import { buildFloor } from './floorBuilder';
import { MARSH_FILM_EDGE, LIQUID_KINDS, SHORE_RANGE, highlightYOnLiquid, marshDrift, poolCellHeights, makeLavaMaterial, makeLiquidMaterial, shoreAt, shoreDistances } from './liquid';
import { LOOKS, lookFor } from './themeLooks';

const W = CellKind.Water;
const F = CellKind.Floor;

const pool = (): Uint8Array => {
  // 5x5 pool in a 7x7 map of floor
  const kinds = new Uint8Array(49).fill(F);
  for (let y = 1; y <= 5; y++) for (let x = 1; x <= 5; x++) kinds[y * 7 + x] = W;
  return kinds;
};

describe('shore distance', () => {
  it('counts cells inward from the shore', () => {
    const d = shoreDistances(pool(), 7, 7);
    expect(d[0]).toBe(0);
    expect(d[1 * 7 + 1]).toBe(1);
    expect(d[2 * 7 + 2]).toBe(2);
    expect(d[3 * 7 + 3]).toBe(3);
    expect(d[3 * 7 + 1]).toBe(1);
  });

  it('treats the map edge as shore and caps open water', () => {
    const kinds = new Uint8Array(100).fill(W);
    const d = shoreDistances(kinds, 10, 10, 4);
    expect(d[0]).toBe(1);
    expect(d[5 * 10 + 5]).toBe(4);
  });

  it('gives a world-space distance for vertices', () => {
    const kinds = pool();
    expect(shoreAt(kinds, 7, 7, 2, 7)).toBeCloseTo(0);
    expect(shoreAt(kinds, 7, 7, 3, 7)).toBeCloseTo(1);
    expect(shoreAt(kinds, 7, 7, 7, 7)).toBe(SHORE_RANGE);
  });
});

describe('liquid materials', () => {
  it('builds for every kind and tier with a distinct program key', () => {
    const fow = new Fow(4, 4);
    const keys = new Set<string>();
    for (const tier of ['low', 'medium', 'high'] as QualityLevel[]) {
      for (const kind of LIQUID_KINDS) {
        const m = kind === 'lava' ? makeLavaMaterial(tier, fow, 0xff6a12, 0x3a1408) : makeLiquidMaterial(kind, tier, fow);
        keys.add(m.customProgramCacheKey());
        const shader = {
          uniforms: {} as Record<string, unknown>,
          vertexShader: '#include <common>\n#include <begin_vertex>\n#include <color_vertex>\n#include <project_vertex>',
          fragmentShader: '#include <common>\n#include <color_fragment>\n#include <normal_fragment_maps>\n#include <opaque_fragment>',
        };
        m.onBeforeCompile(shader as never, undefined as never);
        expect(shader.fragmentShader).toContain(kind === 'lava' ? 'uLavaHot' : 'uLqShallow');
        if (kind !== 'lava') expect(shader.fragmentShader.includes('lqNW = normalize(vec3(')).toBe(tier !== 'low');
        m.dispose();
      }
    }
    expect(keys.size).toBe(LIQUID_KINDS.length * 3);
  });
});

describe('liquid on a built floor', () => {
  const DEPTH: Partial<Record<ThemeId, number>> = { warrens: 1, sewers: 4, marsh: 6, depths: 3 };

  it('is one draw call per liquid, with a shore attribute', () => {
    let checked = 0;
    for (const theme of ['warrens', 'sewers', 'marsh', 'depths'] as ThemeId[]) {
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const plan = generateFloor({ seed, depth: DEPTH[theme]!, theme });
        if (!plan.kinds.includes(W)) continue;
        for (const quality of ['low', 'medium', 'high'] as QualityLevel[]) {
          const fb = buildFloor(plan, LOOKS[theme], new Fow(plan.width, plan.height), { rich: quality !== 'low', quality });
          expect(fb.liquid).not.toBeNull();
          let liquidMeshes = 0;
          fb.group.traverse((o) => {
            const m = o as unknown as { isMesh?: boolean; geometry?: { attributes: Record<string, { array: ArrayLike<number> }> }; material?: { customProgramCacheKey?: () => string } };
            if (m.isMesh && m.material?.customProgramCacheKey?.().includes('-lq-')) {
              liquidMeshes++;
              expect(m.geometry!.attributes.aShore!.array.length).toBeGreaterThan(0);
            }
          });
          expect(liquidMeshes).toBe(1);
          fb.dispose();
        }
        checked++;
        break;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('picks the liquid per theme and none for ice', () => {
    expect(lookFor({ theme: 'sewers' }).liquid).toBe('sewage');
    expect(lookFor({ theme: 'marsh' }).liquid).toBe('marsh');
    expect(lookFor({ theme: 'drowned' }).liquid).toBe('tide');
    expect(lookFor({ theme: 'lair', lair: { colour: 'green' } }).liquid).toBe('acid');
    expect(lookFor({ theme: 'warrens' }).liquid).toBeUndefined();
    const plan = generateFloor({ seed: 1, depth: 14, theme: 'ice' });
    const fb = buildFloor(plan, LOOKS.ice, new Fow(plan.width, plan.height), { quality: 'medium' });
    expect(fb.liquid).toBeNull();
    fb.dispose();
  });
});

describe('pools across elevation', () => {
  // 4x1 strip of water at elevations 2,2,3,5 with floor round it
  const kinds = new Uint8Array([F, W, W, W, W, F]);
  const elev = new Uint8Array([2, 2, 2, 3, 5, 5]);
  it('gives every cell of a connected pool the lowest cell as its surface', () => {
    const lv = poolLevels(kinds, elev, 6, 1);
    expect(lv.id[1]).toBe(lv.id[4]);
    expect(lv.minElev[lv.id[1]!]).toBe(2);
    expect(Array.from(lv.rise)).toEqual([0, 0, 0, 1, 3, 0]);
    expect(maxPoolRise(kinds, elev, 6, 1)).toBe(3);
    const ys = [1, 2, 3, 4].map((i) => poolCellHeights(elev[i]!, 2, 1).surface);
    expect(new Set(ys).size).toBe(1);
  });
  it('separates pools split by dry cells', () => {
    const k = new Uint8Array([W, F, W]);
    const lv = poolLevels(k, new Uint8Array([0, 0, 4]), 3, 1);
    expect(lv.id[0]).not.toBe(lv.id[2]);
    expect(lv.rise[2]).toBe(0);
  });
  it('makes a shelf under the surface and an island above it', () => {
    const open = poolCellHeights(2, 2, 1);
    const shelf = poolCellHeights(3, 2, 1);
    const isle = poolCellHeights(5, 2, 1);
    expect([open.cls, shelf.cls, isle.cls]).toEqual(['water', 'shelf', 'island']);
    expect(open.bed).toBeLessThan(open.surface);
    expect(shelf.bed).toBeLessThan(shelf.surface);
    expect(isle.bed).toBeGreaterThan(isle.surface);
  });
  it('puts highlights on the shared surface, or the floor for an island and ice', () => {
    expect(highlightYOnLiquid(1, 1.8, false)).toBeCloseTo(1.82);
    expect(highlightYOnLiquid(4, NaN, false)).toBe(4);
    expect(highlightYOnLiquid(1, 1.8, true)).toBeCloseTo(1.15);
  });
  it('builds every pool of a generated floor at one surface height', () => {
    const plan = generateFloor({ seed: 1, depth: 6, theme: 'marsh' });
    const built = buildFloor(plan, LOOKS.marsh, new Fow(plan.width, plan.height), {});
    const lv = poolLevels(plan.kinds, plan.elevation, plan.width, plan.height);
    const seen = new Map<number, number>();
    for (let i = 0; i < plan.kinds.length; i++) {
      const y = built.liquid?.surfaceY[i];
      if (lv.id[i]! < 0 || y === undefined || y !== y) continue;
      const prev = seen.get(lv.id[i]!);
      if (prev === undefined) seen.set(lv.id[i]!, y);
      else expect(y).toBeCloseTo(prev);
    }
    expect(seen.size).toBeGreaterThan(0);
  });
});

describe('marsh film', () => {
  it('keeps the film patchy with soft edges and a bounded drift', () => {
    expect(MARSH_FILM_EDGE[1] - MARSH_FILM_EDGE[0]).toBeGreaterThanOrEqual(0.1);
    expect(MARSH_FILM_EDGE[0]).toBeGreaterThanOrEqual(0.5);
    let maxD = 0;
    for (let t = 0; t < 600; t += 1) maxD = Math.max(maxD, Math.hypot(...marshDrift(t)));
    expect(maxD).toBeGreaterThan(0.4);
    expect(maxD).toBeLessThan(1.2);
  });
});

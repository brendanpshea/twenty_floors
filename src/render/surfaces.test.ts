import { describe, expect, it } from 'vitest';
import type { ThemeId } from '../core/types';
import { generateFloor } from '../gen';
import { computeWearFields, resolveWear } from './floorWear';
import { LOOKS } from './themeLooks';
import { buildFloor } from './floorBuilder';
import { Fow } from './fow';
import { MASK_TEXELS, SURFACE_SETS, SURFACE_TUNING, computeSurfaceMask, deadEndField, genFloorTile, genSurfaceTiles, genWallTile, surfacesFor } from './surfaceGen';
import { clearSurfaceCache, createSurfaces, surfaceCacheInfo } from './surfaces';

const set = SURFACE_SETS.crypt!;
/** Mean jump across the tile's wrap-around edges relative to the mean jump between interior neighbours. */
const edgeRatio = (data: Uint8Array, res: number, ch: number): number => {
  let wrap = 0;
  let inner = 0;
  for (let i = 0; i < res; i++) {
    wrap += Math.abs(data[i * res * 4 + ch]! - data[(i * res + res - 1) * 4 + ch]!) + Math.abs(data[i * 4 + ch]! - data[((res - 1) * res + i) * 4 + ch]!);
    inner += Math.abs(data[(i * res + 1) * 4 + ch]! - data[(i * res + 2) * 4 + ch]!) + Math.abs(data[(res / 2) * res * 4 + i * 4 + ch]! - data[(res / 2 + 1) * res * 4 + i * 4 + ch]!);
  }
  return wrap / Math.max(1, inner);
};

describe('surface tiles', () => {
  it('floor tiles are seamless, deterministic and vary by variant', () => {
    const a = genFloorTile(set, 0, 128, true);
    const b = genFloorTile(set, 0, 128, true);
    const c = genFloorTile(set, 1, 128, true);
    expect(Array.from(a.albedo)).toEqual(Array.from(b.albedo));
    expect(Array.from(a.normal)).toEqual(Array.from(b.normal));
    expect(Array.from(a.albedo)).not.toEqual(Array.from(c.albedo));
    for (const ch of [0, 3]) expect(edgeRatio(a.normal, 128, ch)).toBeLessThan(2.5);
    expect(edgeRatio(a.albedo, 128, 1)).toBeLessThan(2.5);
  });
  it('wall tiles are seamless and share one block layout across variants', () => {
    const a = genWallTile(set, 0, 128, true);
    const c = genWallTile(set, 1, 128, true);
    expect(edgeRatio(a.albedo, 128, 1)).toBeLessThan(2.5);
    expect(edgeRatio(a.normal, 128, 3)).toBeLessThan(2.5);
    let diff = 0;
    for (let y = 0; y < 128; y++) diff += Math.abs(a.albedo[y * 128 * 4 + 1]! - c.albedo[y * 128 * 4 + 1]!);
    expect(diff / 128).toBeLessThan(14);
  });
  it('low tier makes albedo only, at the lowest resolution', () => {
    const t = genFloorTile(set, 0, 64, false);
    expect(t.normal.length).toBe(0);
    expect(SURFACE_TUNING.tiers.low.normals).toBe(false);
    expect(SURFACE_TUNING.tiers.low.mask).toBe(false);
    expect(SURFACE_TUNING.tiers.low.res).toBeLessThan(SURFACE_TUNING.tiers.medium.res);
    expect(SURFACE_TUNING.tiers.medium.res).toBeLessThan(SURFACE_TUNING.tiers.high.res);
  });
});

describe('surface mask', () => {
  const plan = generateFloor({ seed: 3, depth: 2, theme: 'crypt' });
  const wear = resolveWear(LOOKS.crypt.detail!.wear, true);
  const fields = computeWearFields(plan, wear);
  it('is deterministic and sized 4 texels a cell', () => {
    const a = computeSurfaceMask(plan, fields, wear, set);
    const b = computeSurfaceMask(plan, fields, wear, set);
    expect(a.w).toBe(plan.width * MASK_TEXELS);
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
  });
  it('puts grime at wall seams, soot by fires and wear on lanes', () => {
    const m = computeSurfaceMask(plan, fields, wear, set);
    const L = plan.lights[0]!;
    const o = (Math.floor(((L.pos.y * 2 + 1) / 2) * MASK_TEXELS) * m.w + Math.floor(((L.pos.x * 2 + 1) / 2) * MASK_TEXELS)) * 4;
    expect(m.data[o + 2]).toBeGreaterThan(60);
    let grimy = 0;
    let worn = 0;
    for (let i = 0; i < m.data.length; i += 4) {
      if (m.data[i + 3]! < 80) grimy++;
      if (m.data[i + 1]! > 200) worn++;
    }
    expect(grimy).toBeGreaterThan(100);
    expect(worn).toBeGreaterThan(50);
  });
  it('never marks the stairs as a dead end', () => {
    const d = deadEndField(plan);
    expect(Math.max(...d)).toBeLessThanOrEqual(1);
    for (const c of [plan.entrance, plan.exit]) expect(d[c.y * plan.width + c.x]).toBe(0);
  });
});

describe('every theme', () => {
  const themes = Object.keys(LOOKS) as ThemeId[];
  it('has a surface set and its own grade', () => {
    for (const t of themes) {
      expect(SURFACE_SETS[t], t).toBeDefined();
      expect(surfacesFor(t, 'low'), t).not.toBeNull();
    }
    const grades = new Set(themes.map((t) => JSON.stringify(SURFACE_SETS[t].grade)));
    expect(grades.size).toBe(themes.length);
  });
  it('makes seamless tiles at the low tier, with no wall tiles for foliage', () => {
    for (const t of themes) {
      const set = SURFACE_SETS[t];
      const tiles = genSurfaceTiles(set, SURFACE_TUNING.tiers.low);
      expect(tiles.length, t).toBe(SURFACE_TUNING.tiers.low.floorVariants + (set.wall ? SURFACE_TUNING.tiers.low.wallVariants : 0));
      for (const tile of tiles) expect(edgeRatio(tile.albedo, 128, 1), t).toBeLessThan(3);
    }
    expect(SURFACE_SETS.forest.wall).toBeNull();
    expect(SURFACE_SETS.marsh.wall).toBeNull();
  });
  it('joins floor variants at the tile edge (they only differ in the interior)', () => {
    for (const t of ['crypt', 'sewers', 'peaks'] as const) {
      const set = SURFACE_SETS[t];
      const res = 128;
      const a = genFloorTile(set, 0, res, false);
      const b = genFloorTile(set, 1, res, false);
      let jump = 0;
      let inner = 0;
      for (let y = 0; y < res; y++) {
        jump += Math.abs(a.albedo[(y * res + res - 1) * 4 + 1]! - b.albedo[y * res * 4 + 1]!);
        inner += Math.abs(a.albedo[(y * res + res - 2) * 4 + 1]! - a.albedo[(y * res + res - 1) * 4 + 1]!);
      }
      expect(jump / Math.max(1, inner), t).toBeLessThan(2.5);
    }
  });
  it('keeps pale themes from clipping: albedo gain below 1 and a knee', () => {
    for (const t of ['crypt', 'ice', 'library', 'peaks', 'drowned'] as const) {
      expect(SURFACE_SETS[t].floor.albedo, t).toBeLessThan(0.9);
      expect(SURFACE_SETS[t].grade.knee, t).toBeGreaterThan(0);
    }
  });
});

describe('gating and cache', () => {
  it('the switch turns surfaces off', () => {
    SURFACE_TUNING.enabled = false;
    expect(surfacesFor('crypt', 'high')).toBeNull();
    SURFACE_TUNING.enabled = true;
  });
  it('buildFloor reports surfaces by tier; foliage has no wall surface', () => {
    const plan = generateFloor({ seed: 3, depth: 2, theme: 'crypt' });
    const other = generateFloor({ seed: 3, depth: 4, theme: 'sewers' });
    const forest = generateFloor({ seed: 3, depth: 4, theme: 'forest' });
    const mk = (p: typeof plan, q: 'low' | 'medium' | 'high') => buildFloor(p, LOOKS[p.theme], new Fow(p.width, p.height), { rich: q !== 'low', quality: q });
    const lo = mk(plan, 'low');
    const me = mk(plan, 'medium');
    const sw = mk(other, 'medium');
    const fo = mk(forest, 'medium');
    expect(lo.surfaces?.mask).toBe(false);
    expect(lo.surfaces?.normals).toBe(false);
    expect(me.surfaces?.mask).toBe(true);
    expect(me.surfaces?.res).toBe(256);
    expect(sw.surfaces).not.toBeNull();
    expect(fo.surfaces?.wallVariants).toBe(0);
    for (const f of [lo, me, sw, fo]) f.dispose();
  });
  it('shares generated textures between floors of a theme and keeps only a couple of themes', () => {
    clearSurfaceCache();
    const mk = (theme: ThemeId, seed: number) => {
      const plan = generateFloor({ seed, depth: 3, theme });
      const wear = resolveWear(LOOKS[theme].detail!.wear, true);
      return createSurfaces(plan, theme, 'low', { fields: computeWearFields(plan, wear), wear })!;
    };
    const a1 = mk('crypt', 1);
    const a2 = mk('crypt', 2);
    expect(a1.stats.cached).toBe(false);
    expect(a2.stats.cached).toBe(true);
    expect(a2.stats.tilesMs).toBe(0);
    a1.dispose();
    a2.dispose();
    for (const t of ['sewers', 'hold', 'ice'] as const) mk(t, 1).dispose();
    expect(surfaceCacheInfo().keys.length).toBeLessThanOrEqual(SURFACE_TUNING.cacheSets);
    // A floor still on screen keeps its set while others come and go.
    clearSurfaceCache();
    const keep = mk('ruin', 1);
    for (const t of ['hell', 'lair', 'depths'] as const) mk(t, 1).dispose();
    expect(surfaceCacheInfo().keys).toContain('ruin:low');
    keep.dispose();
    clearSurfaceCache();
  });
});

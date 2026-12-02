import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DECALS, DECAL_TUNING, decalById, deathDecalFor } from '../core/decals';
import type { CreatureType, FloorPlan, ThemeId } from '../core/types';
import { CellKind } from '../core/types';
import { THEMES } from '../audio/ambience';
import { generateFloor } from './index';
import { decalContext, validateDecals } from './decals';

const DIR = new URL('../../public/assets/decals/', import.meta.url);

function webpSize(b: Uint8Array): [number, number] {
  const tag = (o: number): string => String.fromCharCode(b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!);
  const u24 = (o: number): number => b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16);
  const u16 = (o: number): number => b[o]! | (b[o + 1]! << 8);
  expect(tag(8)).toBe('WEBP');
  const kind = tag(12);
  if (kind === 'VP8X') return [1 + u24(24), 1 + u24(27)];
  if (kind === 'VP8L') {
    const bits = (b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24)) >>> 0;
    return [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
  }
  return [u16(26) & 0x3fff, u16(28) & 0x3fff];
}

describe('decal table', () => {
  it('has a row per file with the stated pixel size', () => {
    expect(new Set(DECALS.map((d) => d.id)).size).toBe(DECALS.length);
    const files = readdirSync(DIR).filter((f) => f.endsWith('.webp')).sort();
    expect(files).toEqual(DECALS.map((d) => d.file).sort());
    for (const d of DECALS) {
      expect(d.file).toBe(`${d.id}.webp`);
      const [w, h] = webpSize(readFileSync(new URL(d.file, DIR)));
      expect([d.id, w, h]).toEqual([d.id, d.w, d.h]);
      expect(d.size[0]).toBeLessThanOrEqual(d.size[1]);
    }
  });

  it('maps a death to its decal by creature type', () => {
    const want: Record<CreatureType, string | null> = {
      beast: 'blood_pool', humanoid: 'blood_pool', giant: 'blood_pool', dragon: 'blood_pool', fey: 'blood_pool',
      fiend: 'ichor_splat', aberration: 'ichor_splat', monstrosity: 'ichor_splat',
      ooze: 'slime_toxic',
      undead: null, construct: null, elemental: null, plant: null, celestial: null,
    };
    for (const [t, id] of Object.entries(want)) expect(deathDecalFor(t as CreatureType), t).toBe(id);
    expect(deathDecalFor(undefined)).toBeNull();
    for (const id of Object.values(want)) if (id) expect(decalById(id)).toBeDefined();
  });
});

const themes = THEMES as readonly ThemeId[];
const DEPTH: Record<ThemeId, number> = { warrens: 1, crypt: 2, sewers: 4, fungal: 5, depths: 6, hold: 8, library: 10, foundry: 12, ice: 14, ruin: 16, hell: 18, forest: 7, marsh: 9, peaks: 11, lair: 20, necropolis: 17, drowned: 13 };
const floors: Array<[ThemeId, number, number]> = [];
for (const t of themes) for (const seed of [1, 2, 3, 4, 5, 6]) floors.push([t, seed, DEPTH[t]]);

describe('decal placement', () => {
  const plans = new Map<string, FloorPlan>();
  const plan = (t: ThemeId, seed: number, depth: number): FloorPlan => {
    const k = `${t}:${seed}`;
    let p = plans.get(k);
    if (!p) plans.set(k, (p = generateFloor({ seed, depth, theme: t })));
    return p;
  };

  it('is deterministic', () => {
    for (const [t, seed, depth] of floors.slice(0, 12)) {
      expect(generateFloor({ seed, depth, theme: t }).decals).toEqual(plan(t, seed, depth).decals);
    }
  });

  it('keeps off doors, stairs, rest spots and chests, stays under the cap, on level floor', () => {
    let total = 0;
    for (const [t, seed, depth] of floors) {
      const p = plan(t, seed, depth);
      expect(validateDecals(p), `${t}:${seed}`).toEqual([]);
      const ds = p.decals ?? [];
      expect(ds.length).toBeLessThanOrEqual(DECAL_TUNING.maxStatic);
      total += ds.length;
      const ctx = decalContext(p);
      for (const d of ds) {
        const i = Math.floor(d.y) * p.width + Math.floor(d.x);
        expect(p.kinds[i]).toBe(CellKind.Floor);
        expect(ctx.banned[i]).toBe(0);
      }
      expect(p.props.some((q) => q.type === 'scorch' || q.type === 'slime')).toBe(false);
    }
    expect(total).toBeGreaterThan(30);
  });

  it('uses the themed decals: moss in the sewers, frost on ice, coins in treasure, circles in the library', () => {
    const ids = (t: ThemeId): Set<string> => new Set(floors.filter(([th]) => th === t).flatMap(([th, s, d]) => (plan(th, s, d).decals ?? []).map((x) => x.id)));
    expect(ids('sewers').has('moss_patch')).toBe(true);
    expect(ids('ice').has('frost_patch')).toBe(true);
    expect(ids('library').has('arcane_circle')).toBe(true);
    const all = new Set(themes.flatMap((t) => [...ids(t)]));
    expect(all.has('coin_spill')).toBe(true);
    expect(ids('crypt').has('frost_patch')).toBe(false);
  });

  it('uses the second sheet: hell circles, ice puddles, wet puddles, gems and a lair colour decal', () => {
    const ids = (t: ThemeId): Set<string> => new Set(floors.filter(([th]) => th === t).flatMap(([th, s, d]) => (plan(th, s, d).decals ?? []).map((x) => x.id)));
    expect(ids('hell').has('hell_circle')).toBe(true);
    expect(ids('hell').has('arcane_circle')).toBe(false);
    expect(ids('ice').has('ice_puddle')).toBe(true);
    const wet = new Set([...ids('sewers'), ...ids('marsh'), ...ids('depths')]);
    expect(wet.has('water_puddle')).toBe(true);
    const all = new Set(themes.flatMap((t) => [...ids(t)]));
    expect(all.has('gem_scatter')).toBe(true);
    const lairIds = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) for (const d of generateFloor({ seed, depth: 20, theme: 'lair' }).decals ?? []) lairIds.add(d.id);
    expect(['lava_crack', 'lightning_burn', 'poison_mist', 'acid_pool', 'ice_puddle'].some((id) => lairIds.has(id))).toBe(true);
    for (const id of ['ash_pile', 'tar_puddle', 'bone_scatter', 'dust_rubble']) expect(all.has(id), id).toBe(true);
  });
});

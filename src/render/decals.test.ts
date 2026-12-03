import { describe, expect, it } from 'vitest';
import { DECALS, DECAL_TUNING, DEATH_DECAL_IDS } from '../core/decals';
import { CellKind } from '../core/types';
import { generateFloor } from '../gen';
import { pushCapped, decalsNeeded } from './decals';
import { buildFloor } from './floorBuilder';
import { Fow } from './fow';
import { LOOKS } from './themeLooks';

describe('decals renderer', () => {
  it('keeps the oldest-first cap', () => {
    const l: number[] = [];
    const gone: number[] = [];
    for (let i = 0; i < 50; i++) {
      const r = pushCapped(l, i, 40);
      if (r !== undefined) gone.push(r);
    }
    expect(l.length).toBe(40);
    expect(l[0]).toBe(10);
    expect(gone).toEqual([...Array(10).keys()]);
  });

  it('pre-loads the death decals only when fights make them', () => {
    const plan = { decals: [{ id: 'moss_patch' as const, x: 1, y: 1, s: 1, rot: 0, tone: 0 }] };
    expect(decalsNeeded(plan, false).map((d) => d.id)).toEqual(['moss_patch']);
    expect(decalsNeeded(plan, true).map((d) => d.id).sort()).toEqual(['moss_patch', ...DEATH_DECAL_IDS].sort());
    expect(DECALS.length).toBe(51);
  });

  it('static slime and acid dressing loads the dried copy, a fight still has the bright originals', () => {
    const plan = { decals: [{ id: 'slime_toxic' as const, x: 1, y: 1, s: 1, rot: 0, tone: 0 }] };
    expect(decalsNeeded(plan, false).map((d) => d.id)).toEqual(['slime_toxic_old']);
    const fight = decalsNeeded(plan, true).map((d) => d.id);
    expect(fight).toContain('slime_toxic_old');
    expect(fight).toContain('slime_toxic');
  });

  it('draws one mesh, adds fight decals up to the cap, hides blood, and makes none on the low tier', () => {
    const plan = generateFloor({ seed: 3, depth: 4, theme: 'sewers' });
    const mk = (rich: boolean) => buildFloor(plan, LOOKS[plan.theme], new Fow(plan.width, plan.height), { rich });
    const rich = mk(true);
    expect(rich.decals).not.toBeNull();
    const d = rich.decals!;
    const base = d.count();
    const floorCells: { x: number; y: number }[] = [];
    for (let i = 0; i < plan.kinds.length; i++) if (plan.kinds[i] === CellKind.Floor && Number.isFinite(rich.topH[i]!)) floorCells.push({ x: i % plan.width, y: (i / plan.width) | 0 });
    for (let i = 0; i < 60; i++) expect(d.add('blood_pool', floorCells[i % floorCells.length]!)).toBe(true);
    expect(d.fightCount()).toBe(DECAL_TUNING.deathCap);
    expect(d.count()).toBe(base + DECAL_TUNING.deathCap);
    d.setBlood(false);
    expect(d.count()).toBe(base);
    d.setBlood(true);
    expect(d.count()).toBe(base + DECAL_TUNING.deathCap);
    const low = mk(false);
    if (low.decals) {
      expect(low.decals.add('blood_pool', floorCells[0]!)).toBe(false);
      expect(low.decals.fightCount()).toBe(0);
    }
  });
});

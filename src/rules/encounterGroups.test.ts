import { describe, expect, it } from 'vitest';
import { Rng, floorSeed, hashSeed } from '../core/rng';
import type { MonsterDef } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { generateFloor } from '../gen';
import { ENCOUNTER_TUNING, GROUP_TUNING, buildEncounters, minMonstersAt, pickGroup, varietyWeight, xpNeutralWeights } from './encounters';
import { ENCOUNTER_TEMPLATES } from './encounterTemplates';
import { tacticOf } from './tactics';

const def = (id: string): MonsterDef => {
  const m = MONSTERS.find((x) => x.id === id);
  if (!m) throw new Error(`no monster ${id}`);
  return m;
};
const kinds = (g: MonsterDef[]): number => new Set(g.map((m) => m.id)).size;
const xpOf = (g: MonsterDef[]): number => g.reduce((n, m) => n + m.xp, 0);

/** Every bonus at 1 and no floor context: the picker then weighs by role and monsterWeight only, as before groups were composed. */
function plainPicker<T>(fn: () => T): T {
  const saved = { ...GROUP_TUNING };
  Object.assign(GROUP_TUNING, { sameAsLeader: 1, dearerFollower: 1, packBonus: 1, supportBonus: 1, templateLeaderBonus: 1, templateBonus: 1 });
  try {
    return fn();
  } finally {
    Object.assign(GROUP_TUNING, saved);
  }
}

describe('group composition', () => {
  const warrens = ['goblin_minion', 'goblin_warrior', 'wolf', 'hobgoblin_warrior'].map(def);

  it('mixes kinds when the budget buys several monsters and the pool allows it', () => {
    let mixed = 0;
    let plainMixed = 0;
    const n = 300;
    for (let seed = 1; seed <= n; seed++) {
      const g = pickGroup(warrens, 4, 200, 2, new Rng(seed), { theme: 'warrens' });
      expect(g.length).toBeGreaterThanOrEqual(2);
      if (kinds(g) > 1) mixed++;
      if (kinds(plainPicker(() => pickGroup(warrens, 4, 200, 2, new Rng(seed)))) > 1) plainMixed++;
    }
    expect(mixed / n).toBeGreaterThan(0.85);
    expect(mixed).toBeGreaterThan(plainMixed);
    // A one-kind pool still fills the room with that kind.
    const solo = pickGroup([def('skeleton')], 4, 200, 2, new Rng(1), { theme: 'crypt' });
    expect(solo.length).toBeGreaterThan(1);
    expect(kinds(solo)).toBe(1);
  });

  it('puts a ranged support behind a melee screen when the pool has one', () => {
    const pool = [def('zombie'), def('skeleton')];
    expect(tacticOf(def('zombie'))).not.toBe('archer');
    let withSupport = 0;
    let groups = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const g = pickGroup(pool, 4, 150, 2, new Rng(seed), { theme: 'crypt' });
      if (g.length < 2 || !g.some((m) => m.id === 'zombie')) continue;
      groups++;
      if (g.some((m) => m.id === 'skeleton')) withSupport++;
    }
    expect(groups).toBeGreaterThan(50);
    expect(withSupport / groups).toBeGreaterThan(0.8);
  });

  it('keeps the mean group XP of the role-only picker', () => {
    const pools = [warrens, ['skeleton', 'bugbear_warrior', 'giant_spider'].map(def), ['shadow', 'specter', 'ghast', 'ogre_zombie'].map(def)];
    const budgets = [120, 250, 500];
    for (const pool of pools)
      for (const budget of budgets) {
        let a = 0;
        let b = 0;
        for (let seed = 1; seed <= 300; seed++) {
          a += xpOf(pickGroup(pool, 4, budget, 3, new Rng(seed), { theme: 'warrens' }));
          b += xpOf(plainPicker(() => pickGroup(pool, 4, budget, 3, new Rng(seed))));
        }
        expect(a / b).toBeGreaterThan(0.9);
        expect(a / b).toBeLessThan(1.1);
      }
  });

  it('follows the budget rules', () => {
    const t = ENCOUNTER_TUNING;
    const pools = [warrens, ['skeleton', 'bugbear_warrior', 'giant_spider', 'ogre'].map(def), ['shadow', 'specter', 'ghast', 'wight'].map(def)];
    for (let seed = 1; seed <= 400; seed++) {
      const rng = new Rng(seed);
      const pool = pools[seed % pools.length] as MonsterDef[];
      const depth = 1 + (seed % 4);
      const budget = 40 + rng.int(0, 600);
      const maxCount = 2 + (seed % 4);
      const used = new Map<string, number>([[pool[0]!.id, seed % 3]]);
      const g = pickGroup(pool, maxCount, budget, depth, new Rng(seed * 7), { theme: 'warrens', used });
      expect(g.length).toBeGreaterThanOrEqual(1);
      expect(g.length).toBeLessThanOrEqual(maxCount);
      expect(g.filter((m) => m.cr > depth).length).toBeLessThanOrEqual(t.maxOverLevel);
      const cheapest = Math.min(...pool.map((m) => m.xp));
      const maxMin = Math.ceil(minMonstersAt(depth));
      let spent = 0;
      g.forEach((m, i) => {
        const cap = i === 0 ? budget * t.firstOvershoot : (budget - spent) * t.overshoot;
        // Within the cap, or a top-up with the cheapest monster up to the minimum group size.
        if (m.xp > cap) {
          expect(m.xp).toBe(cheapest);
          expect(i).toBeLessThan(maxMin);
          expect(spent).toBeLessThan(budget * t.topUpLimit);
        }
        spent += m.xp;
      });
    }
  });

  it('is deterministic for a seed', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const used = new Map([['wolf', 1]]);
      const a = pickGroup(warrens, 4, 220, 2, new Rng(seed), { theme: 'warrens', used }).map((m) => m.id);
      const b = pickGroup(warrens, 4, 220, 2, new Rng(seed), { theme: 'warrens', used: new Map(used) }).map((m) => m.id);
      expect(a).toEqual(b);
    }
    const plan = generateFloor({ seed: floorSeed(3, 2), depth: 2, theme: 'depths' });
    const run = (): string[] => buildEncounters(plan, MONSTERS, new Rng(hashSeed(floorSeed(3, 2), 'encounters'))).map((m) => `${m.roomId}:${m.creature.defId}:${m.creature.pos.x},${m.creature.pos.y}`);
    expect(run()).toEqual(run());
  });

  it('tilts weights to a reference mean XP', () => {
    const cands = ['skeleton', 'bugbear_warrior', 'giant_spider'].map(def);
    const ref = [1, 0.5, 0.1];
    const w = [0.25, 1, 0.1];
    const mean = (ws: number[]): number => ws.reduce((a, x, i) => a + x * cands[i]!.xp, 0) / ws.reduce((a, b) => a + b, 0);
    expect(mean(xpNeutralWeights(cands, ref, w))).toBeCloseTo(mean(ref), 3);
    expect(xpNeutralWeights(cands, ref, w, 0)).toEqual(w);
    // Candidates of one cost are left alone.
    const same = [def('skeleton'), def('zombie')];
    expect(xpNeutralWeights(same, [1, 1], [0.2, 1])).toEqual([0.2, 1]);
  });
});

describe('floor variety', () => {
  it('down-weights a kind per room of the floor that already has it, to a floor', () => {
    const used = new Map([['a', 1], ['b', 2], ['c', 9]]);
    expect(varietyWeight('x', used)).toBe(1);
    expect(varietyWeight('a', used)).toBeCloseTo(GROUP_TUNING.varietyDecay);
    expect(varietyWeight('b', used)).toBeCloseTo(GROUP_TUNING.varietyDecay ** 2);
    expect(varietyWeight('c', used)).toBe(GROUP_TUNING.varietyFloor);
  });

  it('makes a used kind lead less often', () => {
    const pool = ['goblin_warrior', 'wolf'].map(def);
    let fresh = 0;
    let worn = 0;
    for (let seed = 1; seed <= 400; seed++) {
      if (pickGroup(pool, 1, 60, 1, new Rng(seed))[0]!.id === 'wolf') fresh++;
      if (pickGroup(pool, 1, 60, 1, new Rng(seed), { used: new Map([['wolf', 3]]) })[0]!.id === 'wolf') worn++;
    }
    expect(worn).toBeLessThan(fresh * 0.5);
  });

  it('shows more kinds per floor than one kind repeated', () => {
    let total = 0;
    for (let s = 1; s <= 10; s++) {
      const plan = generateFloor({ seed: floorSeed(s, 1), depth: 1, theme: 'warrens' });
      const placed = buildEncounters(plan, MONSTERS, new Rng(hashSeed(floorSeed(s, 1), 'encounters')));
      total += new Set(placed.map((m) => m.creature.defId)).size;
    }
    expect(total / 10).toBeGreaterThanOrEqual(3);
  });
});

describe('encounter templates', () => {
  it('only name monsters of their theme', () => {
    for (const [theme, list] of Object.entries(ENCOUNTER_TEMPLATES))
      for (const tp of list ?? [])
        for (const id of [tp.leader, ...tp.members]) expect(def(id).themes, `${id} in ${theme}`).toContain(theme);
  });
});

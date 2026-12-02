import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { BOSS_FAMILIES, bossIdentity, editDistance, familyOf, generateName, rejectReason, trainingNames } from './bossNames';

describe('boss names', () => {
  for (const family of BOSS_FAMILIES) {
    it(`${family}: 10k names are varied, clean and not copies`, () => {
      const rng = new Rng(0xb055 + family.length);
      const train = trainingNames(family);
      const seen = new Set<string>();
      const N = 10_000;
      for (let i = 0; i < N; i++) {
        const n = generateName(family, rng);
        const w = n.toLowerCase();
        seen.add(w);
        expect(n[0]).toBe(n[0]?.toUpperCase());
        expect(w.length).toBeGreaterThanOrEqual(4);
        expect(w.length).toBeLessThanOrEqual(10);
        expect(rejectReason(family, w, train)).toBeNull();
        expect(train.has(w)).toBe(false);
      }
      expect(seen.size / N).toBeGreaterThan(0.1);
      expect(seen.size).toBeGreaterThan(300);
    });

    it(`${family}: enough training names`, () => {
      expect(trainingNames(family).size).toBeGreaterThanOrEqual(140);
    });
  }

  it('is stable for a seed and differs across seeds', () => {
    const a = bossIdentity(1234, 'goblin_boss', 'berserker', 'fey');
    expect(bossIdentity(1234, 'goblin_boss', 'berserker', 'fey')).toEqual(a);
    const names = new Set(Array.from({ length: 50 }, (_, i) => bossIdentity(i * 7919, 'goblin_boss', 'berserker').full));
    expect(names.size).toBeGreaterThan(40);
  });

  it('builds epithets from the kit', () => {
    const e = new Set<string>();
    for (let i = 0; i < 200; i++) e.add(bossIdentity(i, 'ogre', 'berserker').epithet);
    expect(e.has('the Red-Handed') || e.has('Skullsplitter')).toBe(true);
  });

  it('maps stat blocks to families', () => {
    expect(familyOf('goblin_boss')).toBe('goblinoid');
    expect(familyOf('adult_red_dragon')).toBe('dragon');
    expect(familyOf('mystery', 'undead')).toBe('undead');
    expect(familyOf('mystery')).toBe('humanoid');
  });

  it('rejects bad candidates', () => {
    expect(rejectReason('giant', 'ab')).toBe('length');
    expect(rejectReason('hag', 'maieea')).toBe('vowels');
    expect(rejectReason('goblinoid', 'shitak')).toMatch(/block/);
    expect(editDistance('grisk', 'grusk', 1)).toBe(1);
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyLevelUp, createCharacter, previewLevelUp, suggestedLevelChoices } from './character';
import { bondHeroLevel, bondLevelAt, companionInfo, companionLevel, companionOptions, createCompanion, kitAt, newCompanionState, requireCompanion } from './companion';
import { resetItemCatalog, setItemCatalog } from './items';
import { FIXTURE_ITEMS } from './testing/fixtures';
import { heroBuild, rangerBuild } from '../balance/builds';
import type { CharacterBuild, PlayerCharacter } from '../core/types';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

const at = (build: CharacterBuild, level: number): PlayerCharacter => {
  let pc = createCharacter(build);
  while (pc.level < level) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
};
const has = (id: string, kitLevel: number, name: string): boolean => kitAt(requireCompanion(id), kitLevel).some((k) => k.name === name);

describe('Ranger Beast Bond (house rule)', () => {
  it('companion level: Ranger half up to 10, then hero level - 5; others always half', () => {
    const r = rangerBuild('a');
    const f = heroBuild('a');
    for (const [lvl, ranger, other] of [[10, 5, 5], [11, 6, 5], [15, 10, 7], [20, 15, 10]] as const) {
      expect(companionLevel(bondLevelAt(r, lvl))).toBe(ranger);
      expect(companionLevel(bondLevelAt(f, lvl))).toBe(other);
    }
    expect(bondHeroLevel(at(r, 11))).toBe(12);
    expect(bondHeroLevel({ level: 11, build: f })).toBe(11);
  });

  it('level 15 Ranger: kit level 10 features; level 20: kit level 14 or more', () => {
    const r15 = at(rangerBuild('a'), 15);
    expect(createCompanion(requireCompanion('blink_dog'), bondHeroLevel(r15)).level).toBe(10);
    expect(has('blink_dog', 10, 'Double Bite')).toBe(true);
    expect(has('pseudodragon', 10, 'Fireball')).toBe(true);
    expect(has('sphinx_of_wonder', 10, 'Mass Healing Word')).toBe(true);
    expect(newCompanionState('pseudodragon', bondHeroLevel(r15)).resources['spell_fireball']?.max ?? 1).toBeGreaterThan(0);
    const r20 = at(rangerBuild('a'), 20);
    for (const id of ['blink_dog', 'pseudodragon', 'sphinx_of_wonder']) {
      const c = createCompanion(requireCompanion(id), bondHeroLevel(r20));
      expect(c.level).toBe(15);
      expect(c.maxHp).toBeGreaterThan(createCompanion(requireCompanion(id), bondHeroLevel(r15)).maxHp);
    }
    expect(has('pseudodragon', 14, 'Ice Storm')).toBe(true);
  });

  it('hub picker uses the bonded level', () => {
    expect(companionOptions(bondLevelAt(rangerBuild('a'), 13)).every((o) => o.level === 8)).toBe(true);
    expect(companionInfo(requireCompanion('blink_dog'), bondLevelAt(rangerBuild('a'), 20)).level).toBe(15);
  });

  it('the level-up to 11 mentions the feature; the level is derived, not saved', () => {
    expect(previewLevelUp(at(rangerBuild('a'), 10))?.featureSummaries.some((s) => s.startsWith('Beast Bond'))).toBe(true);
    expect(JSON.stringify(at(rangerBuild('a'), 12))).not.toMatch(/bondLevel|companionLevel/);
  });
});

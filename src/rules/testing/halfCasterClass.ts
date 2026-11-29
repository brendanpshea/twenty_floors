import type { PlayerCharacter, RiderDef } from '../../core/types';
import { HALF_CASTER_SLOTS } from '../../data/spellSlots';
import { applyLevelUp, buildFromPreset, createCharacter, migrateEquipment, previewLevelUp, suggestedLevelChoices } from '../character';
import { CLASSES, FIGHTER, type ClassDef } from '../classes';

/**
 * A minimal TEST-ONLY half-caster built on the Fighter, to exercise the half-caster foundation (slots, prepared spells,
 * riders, expertise, recall) without Paladin or Ranger. Call `registerTestClasses()` in beforeAll and
 * `unregisterTestClasses()` in afterAll.
 */


export const SMITE: RiderDef = {
  id: 'smite',
  name: 'Smite',
  trigger: 'onHit',
  cost: 'bonus',
  slot: 'highestOnCritBoss',
  freeUses: 'freeSmite',
  effect: { kind: 'smiteDice', dice: '2d8', perSlotLevel: '1d8', damageType: 'radiant', versus: ['undead', 'fiend'], versusDice: '1d8' },
};
export const MARK: RiderDef = {
  id: 'mark',
  name: 'Mark',
  spell: "Hunter's Mark",
  trigger: 'onAttackTarget',
  cost: 'bonus',
  slot: 'lowest',
  effect: { kind: 'mark', dice: '1d6', damageType: 'force' },
};

export const TEST_CLASS: ClassDef = {
  ...FIGHTER,
  id: 'testcaster',
  name: 'Test Caster',
  spellSlots: HALF_CASTER_SLOTS,
  castingAbility: 'cha',
  preparedSpells: [
    { level: 1, spellId: 'bless', bar: true },
    { level: 1, spellId: 'cure_wounds' },
    { level: 2, spellId: 'guiding_bolt' },
    { level: 3, spellId: 'shield_of_faith' },
  ],
  features: [
    ...FIGHTER.features,
    { level: 1, name: 'Test Smite', summary: 'Smite.', rider: SMITE },
    { level: 1, name: 'Test Mark', summary: 'Mark.', rider: MARK },
    { level: 2, name: 'Test Expertise', summary: 'Expertise.', expertise: ['perception', 'stealth', 'intimidation', 'investigation'] },
    { level: 2, name: 'Test Recall', summary: 'Recall.', recall: { slotLevel: 1 } },
  ],
  resourcesAt: (level) => ({ ...FIGHTER.resourcesAt(level), freeSmite: { name: 'Free Smite', current: 1, max: 1, refresh: 'longRest' } }),
};
/** The same, but the recall costs a use of a pool and not a slot. */
export const POOL_CLASS: ClassDef = {
  ...TEST_CLASS,
  id: 'testpool',
  features: [...FIGHTER.features, { level: 1, name: 'Pool Recall', summary: 'Recall.', recall: { usesPool: 'freeSmite' } }],
};

export function registerTestClasses(): void {
  CLASSES.push(TEST_CLASS, POOL_CLASS);
}
export function unregisterTestClasses(): void {
  CLASSES.splice(CLASSES.indexOf(TEST_CLASS), 1);
  CLASSES.splice(CLASSES.indexOf(POOL_CLASS), 1);
}

/** A hero of one of the test classes ('testcaster', 'testpool') or the Fighter, levelled up with sensible picks. */
export function testHero(level = 1, classId = 'testcaster', background = 'criminal'): PlayerCharacter {
  const preset = FIGHTER.presets[0];
  if (!preset) throw new Error('no preset');
  const build = buildFromPreset(preset, background, { name: 'Tester', classId });
  // The Criminal's old default increases (Con +2, Dex +1), kept so the seeded test fights stay as they were.
  if (background === 'criminal') build.abilityIncreases = { con: 2, dex: 1 };
  let pc = migrateEquipment(createCharacter(build));
  while (pc.level < level && previewLevelUp(pc)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
}


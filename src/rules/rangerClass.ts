import type { ChoiceOption, ChoiceSlot, ResourcePool, RiderDef } from '../core/types';
import { RANGER_LEVELS, RANGER_MAX_LEVEL, rangerFlagsUpTo, rangerLevel } from '../data/ranger';
import { HALF_CASTER_SLOTS } from '../data/spellSlots';
import type { ClassDef, ClassFeature, StartingKit } from './classes';

/**
 * The Ranger (Hunter) ClassDef. Built by a factory so this file needs nothing at run time from classes.ts (which
 * registers it): the shared fighting styles, the ASI options and the Epic Boon choice come in as arguments.
 * The progression itself is data in src/data/ranger.ts.
 */

const FREE_MARKS = 'favoredEnemy';
const RECALL = 'companionRecall';
/** The conjurations share the bar: only the two highest the Ranger has show on it (Cure Wounds is the third button). */
const CONJURE_BAR = { id: 'conjure', keep: 2 } as const;

/** Hunter's Mark through Favored Enemy: free casts first, then the lowest slot. Foe Slayer (20) swaps the die. */
export const HUNTERS_MARK: RiderDef = {
  id: 'mark',
  name: 'Mark',
  spell: "Hunter's Mark",
  trigger: 'onAttackTarget',
  cost: 'bonus',
  slot: 'lowest',
  freeUses: FREE_MARKS,
  effect: { kind: 'mark', dice: '1d6', damageType: 'force' },
};
export const FOE_SLAYER_MARK: RiderDef = { ...HUNTERS_MARK, effect: { kind: 'mark', dice: '1d10', damageType: 'force' } };

const KITS: StartingKit[] = [
  {
    id: 'a',
    name: 'Archer',
    // HOUSE RULE: archers carry a shield (the off-hand shield counts while shooting); two-weapon kits do not.
    description: 'Studded leather, shield, longbow and shortsword.',
    items: [
      { itemId: 'studded_leather', quantity: 1 },
      { itemId: 'longbow', quantity: 1 },
      { itemId: 'shortsword', quantity: 1 },
      { itemId: 'shield', quantity: 1 },
    ],
    equipped: { armor: 'studded_leather', mainHand: 'shortsword', offHand: 'shield', ranged: 'longbow' },
    masteredKinds: ['longbow', 'shortsword'],
  },
  {
    id: 'b',
    name: 'Twin Blades',
    description: 'Studded leather, scimitar and shortsword (a longbow in the pack).',
    items: [
      { itemId: 'studded_leather', quantity: 1 },
      { itemId: 'scimitar', quantity: 1 },
      { itemId: 'shortsword', quantity: 1 },
      { itemId: 'longbow', quantity: 1 },
    ],
    equipped: { armor: 'studded_leather', mainHand: 'shortsword', offHand: 'scimitar' },
    masteredKinds: ['scimitar', 'shortsword'],
  },
];

export function makeRanger(deps: { fightingStyles: ChoiceOption[]; asiOptions: () => ChoiceOption[]; epicBoon: ChoiceSlot[] }): ClassDef {
  const styles = deps.fightingStyles.filter((o) => ['archery', 'twoWeaponFighting', 'defense', 'dueling'].includes(o.id));
  const features: ClassFeature[] = [];
  for (const row of RANGER_LEVELS) {
    for (const f of row.features) {
      const out: ClassFeature = { level: row.level, name: f.name, summary: f.summary };
      if (f.name === 'Favored Enemy') out.rider = HUNTERS_MARK;
      if (f.name === 'Deft Explorer') out.expertise = ['stealth'];
      if (f.name === 'Expertise') out.expertise = ['perception', 'survival'];
      if (f.name === 'Call Companion') out.recall = { usesPool: RECALL };
      if (f.name === 'Beast Bond') out.companionBond = true;
      // HOUSE RULES: a Ranger sees prey coming. Stalker: bosses are not always alert to it. Prepared Hunter: it casts its spells before the fight.
      if (f.name === 'Stalker') out.ambushBosses = true;
      if (f.name === 'Prepared Hunter') out.precast = true;
      if (f.name === 'Foe Slayer') out.rider = FOE_SLAYER_MARK;
      features.push(out);
    }
  }
  const levelChoices: Record<number, ChoiceSlot[]> = {};
  for (const row of RANGER_LEVELS) {
    if (row.abilityScoreImprovement) levelChoices[row.level] = [{ key: `asi${row.level}`, name: 'Ability Score Improvement', options: deps.asiOptions() }];
  }
  levelChoices[19] = deps.epicBoon;
  return {
    id: 'ranger',
    name: 'Ranger',
    description: 'A hunter of the wild with a bow or twin blades and nature magic.',
    subclasses: [{ id: 'hunter', name: 'Hunter', summary: 'Wears prey down and shrugs off crowds.' }],
    hitDie: 10,
    primaryAbilities: ['dex', 'wis'],
    saves: ['str', 'dex'],
    skillChoices: { count: 3, from: ['animalHandling', 'athletics', 'insight', 'investigation', 'nature', 'perception', 'stealth', 'survival'] },
    recommendedAbilities: { dex: 15, con: 14, wis: 13, str: 12, int: 10, cha: 8 },
    presets: [
      {
        id: 'ranger_archer',
        name: 'Ranger Archer',
        description: "Longbow and Hunter's Mark. Shoot from range, mark the toughest foe.",
        abilities: { dex: 15, con: 14, wis: 13, str: 12, int: 10, cha: 8 },
        choices: { fightingStyle: 'archery', startingKit: 'a' },
        abilityPriority: ['dex', 'con', 'wis'],
        skills: ['stealth', 'perception', 'survival'],
      },
      {
        id: 'ranger_blades',
        name: 'Ranger Blades',
        description: 'Two blades in close. Mark a foe, then cut it down.',
        abilities: { dex: 15, con: 14, wis: 13, str: 12, int: 10, cha: 8 },
        choices: { fightingStyle: 'twoWeaponFighting', startingKit: 'b' },
        abilityPriority: ['dex', 'con', 'wis'],
        skills: ['stealth', 'perception', 'athletics'],
      },
    ],
    maxLevel: RANGER_MAX_LEVEL,
    // HOUSE RULE: the SRD gives the Ranger's fighting style at level 2; it is picked at creation like every class here.
    choices: [
      { key: 'fightingStyle', name: 'Fighting Style', group: 'fightingStyle', options: styles },
      { key: 'startingKit', name: 'Starting Kit', options: KITS.map((k) => ({ id: k.id, name: k.name, description: k.description })) },
    ],
    kits: KITS,
    levelChoices,
    features,
    // Always prepared, all on the SRD Ranger list. The SRD list has no Conjure Barrage, Lightning Arrow, Swift Quiver or Conjure Volley;
    // Entangle, Spike Growth, Pass without Trace, Freedom of Movement and Conjure Animals are not in the engine.
    castingAbility: 'wis',
    spellSlots: HALF_CASTER_SLOTS,
    preparedSpells: [
      { level: 1, spellId: 'cure_wounds', bar: true },
      { level: 1, spellId: 'longstrider', prep: true },
      // Locked-cage spells (src/rules/cage.ts), both on the SRD Ranger list; cast between fights at a cage, never as combat actions.
      { level: 1, spellId: 'animal_friendship' },
      { level: 1, spellId: 'speak_with_animals' },
      // Level 2 slots (class level 5). The summon spells (src/rules/summon.ts) are on the SRD Ranger list (Thicket Spirit is original, given
      // to the Ranger like the other nature spirits); they sit in the "More" menu and are prepared like the conjurations.
      { level: 5, spellId: 'call_wild_spirit', prep: true },
      { level: 5, spellId: 'barkskin', prep: true },
      { level: 5, spellId: 'aid', prep: true },
      { level: 5, spellId: 'lesser_restoration' },
      // Level 3 slots (9).
      { level: 9, spellId: 'call_glimmer_spirit', prep: true },
      { level: 9, spellId: 'call_thicket_spirit', prep: true },
      { level: 9, spellId: 'conjure_animals', prep: true, bar: true, barGroup: CONJURE_BAR },
      { level: 9, spellId: 'protection_from_energy' },
      // Level 4 slots (13).
      { level: 13, spellId: 'call_elemental_spirit', prep: true },
      { level: 13, spellId: 'conjure_woodland_beings', prep: true, bar: true, barGroup: CONJURE_BAR },
      { level: 13, spellId: 'stoneskin' },
      // Level 5 slots (17).
      { level: 17, spellId: 'greater_restoration' },
      // HOUSE RULE: Conjure Elemental is a Druid and Wizard spell in the SRD; the Ranger has it from its first 5th-level slot.
      { level: 17, spellId: 'conjure_elemental', prep: true, bar: true, barGroup: CONJURE_BAR },
    ],
    resourcesAt(level) {
      const row = rangerLevel(level);
      const out: Record<string, ResourcePool> = {
        [FREE_MARKS]: { name: "Free Hunter's Mark", current: row.freeMarks, max: row.freeMarks, refresh: 'longRest' },
      };
      if (row.recallUses > 0) out[RECALL] = { name: 'Call Companion', current: row.recallUses, max: row.recallUses, refresh: 'longRest' };
      if (row.tirelessUses > 0) out['tireless'] = { name: 'Tireless', current: row.tirelessUses, max: row.tirelessUses, refresh: 'longRest' };
      if (row.natureVeilUses > 0) out['natureVeil'] = { name: "Nature's Veil", current: row.natureVeilUses, max: row.natureVeilUses, refresh: 'longRest' };
      return out;
    },
    shortRestRecovery: {},
    flagsAt: (level) => rangerFlagsUpTo(level),
    attacksAt: (level) => rangerLevel(level).attacks,
    weaponMasteriesAt: () => 2,
  };
}

/**
 * The Cleric from level 1 to 20: SRD 5.2.1 "Cleric Features" (Divine Order, Channel Divinity with Divine Spark and Turn Undead, Sear
 * Undead, Blessed Strikes) as data, plus one subclass of our own: the Dawnfire Domain, loosely based on the SRD Light Domain (domain spells, Warding Flare, a burst of light and fire).
 * HOUSE RULE: the Dawnfire Domain is not in the SRD. Resources by level, the features gained at each level (in this game's own words)
 * and the fixed prepared-spell lists. `buildCleric` assembles the ClassDef; src/rules/classes.ts calls it with the shared helpers.
 *
 * Engine hooks: full-caster slots, fixed prepared spells (like the Paladin: no picking), flags the combat engine reads (dawnfire,
 * wardingFlare, improvedFlare, dawnStrike), and the class actions of src/rules/clericActions.ts (Divine Spark, Turn Undead, Dawnfire
 * Burst, Warding Flare). Spiritual Weapon is a summon that fights on its own (src/rules/spiritWeapon.ts).
 *
 * HOUSE RULE: the SRD Divine Order picks (Protector, Thaumaturge) are stored under the creation screen's style slot ('fightingStyle'),
 * because the kit follows it. Not yet automated: Greater Divine Intervention (level 20; Divine Intervention is a HOUSE RULE rescue, RESCUE_POOL in src/rules/util.ts), Improved
 * Blessed Strikes' healing half, the spell choices (the list below is fixed), and the SRD spells the engine lacks (Beacon of Hope,
 * Revivify, Guardian of Faith and the level 6+ list).
 */
import type { AbilityScores, ChoiceOption, ChoiceSlot, ResourcePool, Skill } from '../core/types';
import type { ClassDef, ClassFeature, PreparedSpell, StartingKit, SubclassCasting } from '../rules/classes';
import { RESCUE_POOL } from '../rules/util';
import { FULL_CASTER_SLOTS } from './spellSlots';
import { CLERIC_FORM } from './shapeForms';

export const CLERIC_MAX_LEVEL = 20;
export const DAWNFIRE = 'dawnfire';
const ASI_LEVELS_CLERIC: readonly number[] = [4, 8, 12, 16];

/** Channel Divinity uses: 2 from level 2, 3 from level 6, 4 from level 18. */
export const clericChannelUses = (level: number): number => (level >= 18 ? 4 : level >= 6 ? 3 : level >= 2 ? 2 : 0);
/** Divine Spark dice (d8s): 1, then 2, 3, 4 at levels 7, 13, 18. */
export const sparkDice = (level: number): number => (level >= 18 ? 4 : level >= 13 ? 3 : level >= 7 ? 2 : 1);

/** Spells every Cleric has prepared (all implemented and on the SRD Cleric list). */
export const CLERIC_BASE: PreparedSpell[] = [
  { level: 1, spellId: 'sacred_flame', bar: true },
  { level: 1, spellId: 'resistance' },
  { level: 1, spellId: 'guiding_bolt', bar: true },
  { level: 1, spellId: 'healing_word', bar: true },
  { level: 1, spellId: 'cure_wounds', bar: true },
  { level: 1, spellId: 'bless', prep: true },
  { level: 1, spellId: 'shield_of_faith', prep: true },
  { level: 1, spellId: 'command' },
  { level: 1, spellId: 'bane' },
  { level: 1, spellId: 'inflict_wounds' },
  { level: 1, spellId: 'protection_from_evil_and_good', prep: true },
  // Level 2 slots (class level 3).
  { level: 3, spellId: 'spiritual_weapon', bar: true, prep: true },
  { level: 3, spellId: 'aid', prep: true },
  { level: 3, spellId: 'lesser_restoration' },
  { level: 3, spellId: 'hold_person' },
  { level: 3, spellId: 'blindness_deafness' },
  { level: 3, spellId: 'prayer_of_healing' },
  // Level 3 slots (5).
  { level: 5, spellId: 'spirit_guardians', bar: true, prep: true },
  { level: 5, spellId: 'mass_healing_word' },
  { level: 5, spellId: 'bestow_curse' },
  // Level 4 slots (7).
  { level: 7, spellId: 'banishment' },
  { level: 7, spellId: 'death_ward', prep: true },
  { level: 7, spellId: 'aura_of_life', prep: true },
  { level: 7, spellId: 'freedom_of_movement', prep: true },
  // Level 5 slots (9).
  { level: 9, spellId: 'mass_cure_wounds' },
  { level: 9, spellId: 'greater_restoration' },
  { level: 9, spellId: 'call_celestial_spirit' },
  // Level 9 slot (17).
  { level: 17, spellId: 'power_word_heal' },
];

/**
 * HOUSE RULE: the Dawnfire Domain spells (always prepared), after the SRD Light Domain list (Burning Hands, Faerie Fire, Scorching Ray, See
 * Invisibility; Daylight, Fireball; Arcane Eye, Wall of Fire; Flame Strike, Scrying) with the spells the engine plays: Burning Hands, Faerie
 * Fire and Scorching Ray at 3 (See Invisibility is missing), Fireball at 5, Fire Shield at 7 (in place of Wall of Fire and Arcane Eye), Flame
 * Strike at 9.
 */
export const DAWNFIRE_SPELLS: PreparedSpell[] = [
  { level: 3, spellId: 'burning_hands' },
  { level: 3, spellId: 'faerie_fire' },
  { level: 3, spellId: 'scorching_ray' },
  { level: 5, spellId: 'fireball', bar: true },
  { level: 7, spellId: 'fire_shield' },
  { level: 9, spellId: 'flame_strike' },
  // HOUSE RULE: a 9th-level domain spell of our own (class level 17, a 9th-level slot): the gold dragon form (src/data/shapeForms.ts). Nothing on the SRD list is replaced.
  { level: CLERIC_FORM.level, spellId: CLERIC_FORM.id, bar: true, prep: true },
];

const DAWNFIRE_CASTING: SubclassCasting = {
  castingAbility: 'wis',
  spellSlots: FULL_CASTER_SLOTS,
  preparedSpells: [...CLERIC_BASE, ...DAWNFIRE_SPELLS],
};

const ASI_FEATURE = { name: 'Ability Score Improvement', summary: 'Raise one ability score by 2 or two by 1 (max 20).' };

const FEATURES: ClassFeature[] = [
  { level: 1, name: 'Spellcasting', summary: 'Wisdom spells with spell slots: Sacred Flame, Guiding Bolt, Healing Word, Cure Wounds, Bless and more as you grow. HOUSE RULE: you also know Fire Bolt, and your Wisdom modifier is added to cantrip damage.' },
  // HOUSE RULE: True Strike (SRD cantrip) is built in and costs no action.
  // HOUSE RULE: the same pre-fight casting the Paladin's Vigil and the Ranger's Prepared Hunter have, for the cleric's own slots.
  { level: 1, name: 'Rite of Readiness', summary: 'HOUSE RULE: cast your protective spells (Bless, Aid, Spirit Guardians, Death Ward and more) before a fight; they take effect as it starts. They use your spell slots.', precast: true },
  { level: 1, name: 'True Strike', summary: 'HOUSE RULE: your weapon attacks use Wisdom for the attack and damage rolls, and deal radiant damage.' },
  // HOUSE RULE: both Divine Orders are offered; they are the creation choice that also picks the kit.
  { level: 1, name: 'Divine Order', summary: 'Protector: heavy armor and a martial weapon. Thaumaturge: one extra cantrip (Ray of Frost).' },
  { level: 2, name: 'Channel Divinity', summary: 'Two uses (three at 6, four at 18). One returns on a short rest, all on a long rest.' },
  { level: 2, name: 'Divine Spark', summary: 'Channel Divinity: heal an ally within 30 ft for 1d8 + Wisdom modifier, or burn a foe (Constitution save, radiant, half on a save). More dice at 7, 13 and 18.' },
  { level: 2, name: 'Turn Undead', summary: 'Channel Divinity, action: undead and fiends within 30 ft make a Wisdom save or are Frightened for a minute.' },
  { level: 3, name: 'Dawnfire Domain', summary: 'HOUSE RULE (our own domain, after the SRD Light Domain): Burning Hands, Faerie Fire, Scorching Ray, Fireball, Fire Shield and Flame Strike are always prepared, and Dawn Wyrm Form from level 17.', subclass: DAWNFIRE },
  { level: 3, name: 'Warding Flare', summary: 'Reaction, Wisdom modifier uses (about 3 to 5) per long rest: a flare of light makes a foe within 30 ft reroll an attack that would hit you, taking the lower roll.', subclass: DAWNFIRE },
  { level: 3, name: 'Dawnfire Burst', summary: 'Channel Divinity, action: flame and light burst around you. Foes within 30 ft make a Constitution save or take 2d10 + your level fire damage (half on a save).', subclass: DAWNFIRE },
  { level: 4, ...ASI_FEATURE },
  { level: 5, name: 'Sear Undead', summary: 'When you Turn Undead, the undead that fail also take radiant damage (Wisdom modifier d8s).' },
  { level: 6, name: 'Improved Warding Flare', summary: 'Warding Flare uses come back on a short rest (SRD), and each use gives temporary hit points: 2d6 + Wisdom modifier + cleric level (HOUSE RULE).', subclass: DAWNFIRE },
  // HOUSE RULE: the SRD makes Blessed Strikes a choice (Divine Strike or Potent Spellcasting); the Dawnfire cleric gets both, with fire.
  { level: 7, name: 'Blessed Strikes', summary: 'HOUSE RULE: weapon hits and damaging cantrips deal an extra 1d8 fire damage.' },
  { level: 8, ...ASI_FEATURE },
  { level: 10, name: 'Divine Intervention', summary: 'HOUSE RULE: once per long rest, when a fight would drop you to 0 hit points, your god lifts you up with half your hit points instead. It breaks petrification too.' },
  // HOUSE RULE: the SRD improves Blessed Strikes once, at 14. The Cleric's one attack a turn fell far behind the martial classes' three.
  { level: 11, name: 'Improved Blessed Strikes', summary: 'HOUSE RULE: the extra fire damage becomes 2d8, and 3d8 at level 16.' },
  { level: 12, ...ASI_FEATURE },
  { level: 16, ...ASI_FEATURE },
  { level: 17, name: 'Dawn Wyrm Form', summary: 'HOUSE RULE (our own domain spell): with a 9th-level slot, take the form of an adult gold dragon: claws and a fire breath, its hit points as temporary hit points, your own mind. No spells in the form; Channel Divinity and Warding Flare still work.', subclass: DAWNFIRE },
  { level: 17, name: 'Corona of Light', summary: 'HOUSE RULE: your fire and radiant spells and Dawnfire Burst have their save DC raised by 2.', subclass: DAWNFIRE },
  { level: 19, name: 'Epic Boon', summary: 'Boon of Combat Prowess, or an Ability Score Improvement.' },
  { level: 20, name: 'Greater Divine Intervention', summary: 'Not yet in play: the SRD feature is not automated.' },
];

const FLAGS: Array<[level: number, flag: string, subclass?: string]> = [
  [1, 'cleric'],
  [3, 'dawnfire', DAWNFIRE],
  [5, 'searUndead'],
  [6, 'improvedFlare', DAWNFIRE],
  [1, 'potentCantrips'],
  [7, 'dawnStrike'],
  [11, 'dawnStrike2'],
  [16, 'dawnStrike3'],
  [17, 'corona', DAWNFIRE],
];

const KITS: StartingKit[] = [
  {
    id: 'a',
    name: 'Protector',
    description: 'Chain mail, shield, warhammer and a holy symbol (a plain sun-disc focus).',
    items: [
      { itemId: 'chain_mail', quantity: 1 },
      { itemId: 'warhammer', quantity: 1 },
      { itemId: 'shield', quantity: 1 },
      { itemId: 'light_crossbow', quantity: 1 },
    ],
    equipped: { armor: 'chain_mail', mainHand: 'warhammer', offHand: 'shield' },
    masteredKinds: [],
  },
  {
    id: 'b',
    name: 'Thaumaturge',
    description: 'Chain shirt, shield, mace and a holy symbol. One extra cantrip.',
    items: [
      { itemId: 'chain_shirt', quantity: 1 },
      { itemId: 'mace', quantity: 1 },
      { itemId: 'shield', quantity: 1 },
      { itemId: 'light_crossbow', quantity: 1 },
    ],
    equipped: { armor: 'chain_shirt', mainHand: 'mace', offHand: 'shield' },
    masteredKinds: [],
  },
];

const SKILLS: Skill[] = ['history', 'insight', 'medicine', 'persuasion', 'religion'];

export interface ClericHelpers {
  asiOptions(): ChoiceOption[];
  asiKey(level: number): string;
  epicBoon: ChoiceSlot;
}

export function buildCleric(h: ClericHelpers): ClassDef {
  const levelChoices: Record<number, ChoiceSlot[]> = {};
  for (const level of ASI_LEVELS_CLERIC) levelChoices[level] = [{ key: h.asiKey(level), name: 'Ability Score Improvement', options: h.asiOptions() }];
  levelChoices[19] = [h.epicBoon];
  const abilities = (a: Partial<AbilityScores>): AbilityScores => ({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...a });
  return {
    id: 'cleric',
    name: 'Cleric',
    description: 'A spellcaster in medium armor and shield: healing, blessings, a floating weapon, and fire and light.',
    subclasses: [{ id: DAWNFIRE, name: 'Dawnfire Domain', summary: 'HOUSE RULE: light and fire. Fire spells, Warding Flare, Dawnfire Burst.', castingAbility: 'wis' }],
    subclassCasting: { [DAWNFIRE]: DAWNFIRE_CASTING },
    hitDie: 8,
    primaryAbilities: ['wis', 'con'],
    saves: ['wis', 'cha'],
    skillChoices: { count: 2, from: SKILLS },
    recommendedAbilities: abilities({ wis: 15, con: 14, str: 13, cha: 12, dex: 10, int: 8 }),
    presets: [
      {
        id: 'cleric_protector',
        name: 'Protector',
        description: 'Chain mail, shield and warhammer. The sturdy cleric.',
        abilities: abilities({ wis: 15, con: 14, str: 13, cha: 12, dex: 10, int: 8 }),
        choices: { fightingStyle: 'protector', startingKit: 'a' },
        abilityPriority: ['con', 'wis', 'str'],
        skills: ['insight', 'religion'],
      },
      {
        id: 'cleric_thaumaturge',
        name: 'Thaumaturge',
        description: 'Chain shirt, shield and mace, one more cantrip (Ray of Frost).',
        abilities: abilities({ wis: 15, con: 14, dex: 13, str: 12, cha: 10, int: 8 }),
        choices: { fightingStyle: 'thaumaturge', startingKit: 'b' },
        abilityPriority: ['con', 'wis', 'dex'],
        skills: ['insight', 'religion'],
      },
    ],
    maxLevel: CLERIC_MAX_LEVEL,
    // HOUSE RULE: the Divine Order lives in the style slot of the creation screen (it picks the kit like a fighting style does).
    choices: [
      {
        key: 'fightingStyle',
        name: 'Divine Order',
        group: 'fightingStyle',
        options: [
          { id: 'protector', name: 'Protector', description: 'Heavy armor and a martial weapon: chain mail and a warhammer.' },
          { id: 'thaumaturge', name: 'Thaumaturge', description: 'One extra cantrip: Ray of Frost.' },
        ],
      },
      { key: 'startingKit', name: 'Starting Kit', options: KITS.map((k) => ({ id: k.id, name: k.name, description: k.description })) },
    ],
    kits: KITS,
    styleKits: { protector: 'a', thaumaturge: 'b' },
    levelChoices,
    features: FEATURES,
    resourcesAt(level) {
      const out: Record<string, ResourcePool> = {};
      const n = clericChannelUses(level);
      if (n > 0) out['channelDivinity'] = { name: 'Channel Divinity', current: n, max: n, refresh: 'longRest' };
      // Warding Flare: the SRD gives Wisdom modifier uses (at least 1) and, from Improved Warding Flare (level 6), a short rest brings them back.
      // Class pools do not know the ability score, so the count follows the Wisdom a cleric usually has: 3 (WIS 16-17), 4 at level 8 (WIS 18), 5 at level 12 (WIS 20). HOUSE RULE.
      if (level >= 3) {
        const uses = level >= 12 ? 5 : level >= 8 ? 4 : 3;
        out['wardingFlare'] = { name: 'Warding Flare', current: uses, max: uses, refresh: level >= 6 ? 'shortRest' : 'longRest' };
      }
      if (level >= 10) out[RESCUE_POOL] = { name: 'Divine Intervention', current: 1, max: 1, refresh: 'longRest' };
      return out;
    },
    shortRestRecovery: { channelDivinity: 1 },
    flagsAt: (level, subclass = DAWNFIRE) => FLAGS.filter(([from, , sub]) => level >= from && (sub === undefined || sub === subclass)).map(([, f]) => f),
    attacksAt: () => 1,
    weaponMasteriesAt: () => 0,
    spellSlots: FULL_CASTER_SLOTS,
    castingAbility: 'wis',
    preparedSpells: CLERIC_BASE,
  };
}

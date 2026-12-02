/**
 * The Paladin (Oath of Devotion) from level 1 to 20: SRD 5.2.1 "Paladin Features" and the Oath of Devotion subclass, as data.
 * Resources by level (Lay on Hands pool, Channel Divinity uses, the free Smite and Steed uses) and the features gained at each
 * level, in this game's own words. `buildPaladin` assembles the ClassDef; src/rules/classes.ts calls it with the shared Fighter
 * helpers (fighting styles, ASI options), which keeps this file free of imports from the rules layer.
 *
 * Engine hooks (docs/STATUS.md "Half-caster foundation"): spell slots, fixed prepared spells, the Divine Smite rider, the Faithful
 * Steed recall, and `flagsAt` flags that combat.ts / character.ts read: auraProtection, auraDevotion, auraCourage, auraWide,
 * radiantStrikes, restoringTouch, smiteProtection. HOUSE RULE: the auras always cover the paladin's present companion, at any distance
 * (other allies keep the range rule); `precast` (Vigil) lets the hero prepare its protective spells before a fight.
 */
import type { AbilityScores, ChoiceOption, ChoiceSlot, ResourcePool, RiderDef, Skill } from '../core/types';
import type { ClassDef, ClassFeature, PreparedSpell, StartingKit } from '../rules/classes';
import { HALF_CASTER_SLOTS } from './spellSlots';

export const PALADIN_MAX_LEVEL = 20;
const ASI_LEVELS_PALADIN: readonly number[] = [4, 8, 12, 16];

/** Divine Smite (always prepared from level 2; one free cast per long rest, pool `freeSmite`). */
export const PALADIN_SMITE: RiderDef = {
  id: 'smite',
  name: 'Smite',
  spell: 'Divine Smite',
  trigger: 'onHit',
  cost: 'bonus',
  slot: 'highestOnCritBoss',
  freeUses: 'freeSmite',
  effect: { kind: 'smiteDice', dice: '2d8', perSlotLevel: '1d8', damageType: 'radiant', versus: ['undead', 'fiend'], versusDice: '1d8' },
};

/** Channel Divinity uses: 2 from level 3, 3 from level 11. */
export const channelDivinityUses = (level: number): number => (level >= 11 ? 3 : level >= 3 ? 2 : 0);
/** Lay on Hands pool: five times the level. */
export const layOnHandsPool = (level: number): number => 5 * level;

/** Spells (all implemented, all on the SRD Paladin list; Aid is also an Oath of Devotion spell, Shield of Faith too from level 3). */
export const PALADIN_PREPARED: PreparedSpell[] = [
  { level: 1, spellId: 'bless', bar: true, prep: true },
  { level: 1, spellId: 'cure_wounds', bar: true },
  { level: 1, spellId: 'shield_of_faith', prep: true },
  // HOUSE RULE: Protection from Evil and Good is on the SRD Paladin list; it is a prep spell like Bless (see the Vigil feature).
  { level: 1, spellId: 'protection_from_evil_and_good', prep: true },
  // Level 2 slots (class level 5). Prayer of Healing is out of combat only (casting.ts).
  { level: 5, spellId: 'aid', prep: true },
  { level: 5, spellId: 'lesser_restoration' },
  { level: 5, spellId: 'prayer_of_healing' },
  // Level 3 slots (9): the SRD Paladin list has no level 3 spell the engine can play (Dispel Magic, Magic Circle, Revivify, Remove Curse, Daylight, Create Food and Water).
  // Level 4 slots (13). Banishment is skipped (it needs an untargetable state).
  { level: 13, spellId: 'death_ward', prep: true },
  { level: 13, spellId: 'aura_of_life', prep: true },
  // Level 5 slots (17). Call Celestial Spirit is on the SRD Paladin list (as the SRD's Summon Celestial).
  { level: 17, spellId: 'call_celestial_spirit', prep: true, bar: true },
  { level: 17, spellId: 'greater_restoration' },
];

const ASI_FEATURE = { name: 'Ability Score Improvement', summary: 'Raise one ability score by 2 or two by 1 (max 20).' };

const FEATURES: ClassFeature[] = [
  { level: 1, name: 'Lay on Hands', summary: 'Bonus action: heal from a pool of 5 hit points per level. 5 points also cure Poisoned.' },
  { level: 1, name: 'Spellcasting', summary: 'Charisma spells with spell slots: Bless, Cure Wounds and Shield of Faith, more as you grow.' },
  // HOUSE RULE: like the Ranger's Prepared Hunter, protective spells cast before a fight take effect as it starts, at no action cost.
  { level: 1, name: 'Vigil', summary: 'Cast protective spells before a fight.', precast: true },
  { level: 1, name: 'Weapon Mastery', summary: 'Use the mastery property of two weapon kinds.' },
  // HOUSE RULE: the SRD gives the Fighting Style at level 2; every class here picks one at creation.
  { level: 1, name: 'Fighting Style', summary: 'Choose a fighting style.' },
  { level: 2, name: "Paladin's Smite", summary: 'Divine Smite: extra radiant damage on a melee hit, used automatically. One free cast per long rest, then spell slots.', rider: PALADIN_SMITE },
  { level: 3, name: 'Channel Divinity', summary: 'Two uses (three at 11). One returns on a short rest, all on a long rest.' },
  { level: 3, name: 'Oath of Devotion', summary: 'Oath spells always ready: Shield of Faith, later Aid.' },
  { level: 3, name: 'Sacred Weapon', summary: 'Channel Divinity: add your Charisma modifier (at least +1) to melee attack rolls for the rest of the fight.' },
  // HOUSE RULE: the classic turning, as Frightened.
  { level: 3, name: 'Turn the Unholy', summary: 'Channel Divinity, action: undead and fiends within 30 ft make a Wisdom save or are Frightened for a minute.' },
  { level: 4, ...ASI_FEATURE },
  { level: 5, name: 'Extra Attack', summary: 'Attack twice with the Attack action.' },
  { level: 5, name: 'Faithful Steed', summary: 'Once per long rest (then a level 2 slot), call back a dispersed companion between fights.', recall: { slotLevel: 2, usesPool: 'faithfulSteed' } },
  { level: 6, name: 'Aura of Protection', summary: 'You and your companion add your Charisma modifier (at least +1) to saving throws.' },
  { level: 7, name: 'Aura of Devotion', summary: 'You and your companion cannot be Charmed.' },
  { level: 8, ...ASI_FEATURE },
  { level: 9, name: 'Abjure Foes', summary: 'Channel Divinity, action: foes within 60 ft (up to your Charisma modifier) make a Wisdom save or are Frightened and slowed for a minute.' },
  { level: 10, name: 'Aura of Courage', summary: 'You and your companion cannot be Frightened.' },
  { level: 11, name: 'Radiant Strikes', summary: 'Melee weapon and unarmed hits deal an extra 1d8 radiant damage.' },
  { level: 12, ...ASI_FEATURE },
  { level: 14, name: 'Restoring Touch', summary: 'Lay on Hands can also end Blinded, Charmed, Frightened, Paralyzed or Stunned for 5 points each.' },
  { level: 15, name: 'Smite of Protection', summary: 'After a Divine Smite, you and your companion have half cover (+2 AC) until your next turn.' },
  { level: 16, ...ASI_FEATURE },
  { level: 18, name: 'Aura Expansion', summary: 'Your aura reaches 30 ft.' },
  { level: 19, name: 'Epic Boon', summary: 'Boon of Combat Prowess, or an Ability Score Improvement.' },
  { level: 20, name: 'Holy Nimbus', summary: 'Bonus action, once per long rest: for the fight, enemies starting a turn in your aura take radiant damage (Charisma modifier + proficiency).' },
];

const FLAGS: Array<[level: number, flag: string]> = [
  [6, 'auraProtection'],
  [7, 'auraDevotion'],
  [10, 'auraCourage'],
  [11, 'radiantStrikes'],
  [14, 'restoringTouch'],
  [15, 'smiteProtection'],
  [18, 'auraWide'],
];

const KITS: StartingKit[] = [
  {
    id: 'a',
    name: 'Sword and Shield',
    description: 'Chain mail, longsword, shield and 6 javelins.',
    items: [
      { itemId: 'chain_mail', quantity: 1 },
      { itemId: 'longsword', quantity: 1 },
      { itemId: 'shield', quantity: 1 },
      { itemId: 'javelin', quantity: 6 },
    ],
    equipped: { armor: 'chain_mail', mainHand: 'longsword', offHand: 'shield' },
    masteredKinds: ['longsword', 'javelin'],
  },
  {
    id: 'b',
    name: 'Greatsword',
    description: 'Chain mail, greatsword and 6 javelins.',
    items: [
      { itemId: 'chain_mail', quantity: 1 },
      { itemId: 'greatsword', quantity: 1 },
      { itemId: 'javelin', quantity: 6 },
    ],
    equipped: { armor: 'chain_mail', mainHand: 'greatsword' },
    masteredKinds: ['greatsword', 'javelin'],
  },
];

/** SRD choices, in the order a default pick takes them. */
const SKILLS: Skill[] = ['athletics', 'intimidation', 'persuasion', 'insight', 'religion', 'medicine'];

export interface PaladinHelpers {
  fightingStyles: ChoiceOption[];
  asiOptions(): ChoiceOption[];
  asiKey(level: number): string;
  /** The Epic Boon slot of the Fighter (Combat Prowess or an ability increase). */
  epicBoon: ChoiceSlot;
}

export function buildPaladin(h: PaladinHelpers): ClassDef {
  const styles = h.fightingStyles.filter((o) => ['defense', 'dueling', 'greatWeaponFighting', 'twoWeaponFighting'].includes(o.id));
  const levelChoices: Record<number, ChoiceSlot[]> = {};
  for (const level of ASI_LEVELS_PALADIN) levelChoices[level] = [{ key: h.asiKey(level), name: 'Ability Score Improvement', options: h.asiOptions() }];
  levelChoices[19] = [h.epicBoon];
  const abilities = (a: Partial<AbilityScores>): AbilityScores => ({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...a });
  return {
    id: 'paladin',
    name: 'Paladin',
    description: 'A holy warrior: heavy armor, healing hands, radiant smites and protective auras.',
    subclasses: [{ id: 'devotion', name: 'Oath of Devotion', summary: 'Sacred weapon, auras against fear and charm, a holy glow.' }],
    hitDie: 10,
    primaryAbilities: ['str', 'cha'],
    saves: ['wis', 'cha'],
    skillChoices: { count: 2, from: SKILLS },
    recommendedAbilities: abilities({ str: 15, con: 14, cha: 13, wis: 12, dex: 10, int: 8 }),
    presets: [
      {
        id: 'paladin_shield',
        name: 'Shield Paladin',
        description: 'Chain mail, longsword and shield. Sturdy, with Defense.',
        abilities: abilities({ str: 15, con: 14, cha: 13, wis: 12, dex: 10, int: 8 }),
        choices: { fightingStyle: 'defense', startingKit: 'a' },
        abilityPriority: ['cha', 'str', 'con'],
      },
      {
        id: 'paladin_great',
        name: 'Great Weapon Paladin',
        description: 'Chain mail and greatsword. Hits hard.',
        abilities: abilities({ str: 15, con: 14, cha: 13, wis: 12, dex: 10, int: 8 }),
        choices: { fightingStyle: 'greatWeaponFighting', startingKit: 'b' },
        abilityPriority: ['cha', 'str', 'con'],
      },
    ],
    maxLevel: PALADIN_MAX_LEVEL,
    choices: [
      { key: 'fightingStyle', name: 'Fighting Style', group: 'fightingStyle', options: styles },
      { key: 'startingKit', name: 'Starting Kit', options: KITS.map((k) => ({ id: k.id, name: k.name, description: k.description })) },
    ],
    kits: KITS,
    levelChoices,
    features: FEATURES,
    resourcesAt(level) {
      const pool = (name: string, max: number): ResourcePool => ({ name, current: max, max, refresh: 'longRest' });
      const out: Record<string, ResourcePool> = { layOnHands: pool('Lay on Hands', layOnHandsPool(level)) };
      if (level >= 2) out['freeSmite'] = pool('Free Divine Smite', 1);
      if (level >= 3) out['channelDivinity'] = pool('Channel Divinity', channelDivinityUses(level));
      if (level >= 5) out['faithfulSteed'] = pool('Faithful Steed', 1);
      if (level >= 20) out['holyNimbus'] = pool('Holy Nimbus', 1);
      return out;
    },
    shortRestRecovery: { channelDivinity: 1 },
    flagsAt: (level) => FLAGS.filter(([from]) => level >= from).map(([, f]) => f),
    attacksAt: (level) => (level >= 5 ? 2 : 1),
    weaponMasteriesAt: () => 2,
    spellSlots: HALF_CASTER_SLOTS,
    castingAbility: 'cha',
    preparedSpells: PALADIN_PREPARED,
  };
}

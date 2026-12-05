/**
 * The Bound Blade: a second Warlock patron, a melee Charisma fighter. EVERYTHING in this file is an original HOUSE RULE (not SRD); the SRD parts it leans on
 * (Pact of the Blade, Thirsting Blade, Eldritch Smite, Lifedrinker) are the invocations in src/data/warlock.ts.
 *
 * The patron (chosen on the class card at creation, like the Fighter's subclass; the Fiend stays the default for old saves):
 *  - Blade-Bound (level 1): HOUSE RULE. Proficiency with medium armor and shields (the engine has no armor-proficiency checks: the kit and the gear schedule just give
 *    them), and Charisma for the attack and damage rolls of every weapon you wield, plus 3 damage on every weapon hit (a stand-in for a fighting style).
 *  - Brand (level 1): HOUSE RULE. Bonus action: mark a creature within 30 ft until the fight ends. Your weapon hits against it add your proficiency bonus in damage, you
 *    score a critical hit on a 19 or 20 against it, and when it dies you regain hit points equal to your Warlock level + Charisma modifier (minimum 1).
 *    Uses: `BLADE_TUNING.brandUses`, back on a short rest.
 *  - Shade of the Fallen (level 6): HOUSE RULE. When a Branded foe dies, its shade rises as your ally for the rest of the fight (a Guardian: foes favour it as
 *    a target). `BLADE_TUNING.shadeUses` a long rest. The shade is a scaled spirit of the summon engine (src/rules/summon.ts, template 'shade').
 *  - Armour of Curses (level 10): HOUSE RULE. Reaction, once per short rest, when the Branded foe hits you: roll a d6; on a 4 or higher the hit is a miss.
 *  - Master of the Brand (level 14): HOUSE RULE. When the Branded foe dies, the Brand moves for free to the nearest other foe within 30 ft you can see.
 */
import type { AbilityScores, ChoiceOption, ChoiceSlot, ResourcePool } from '../core/types';
import type { ClassFeature, PreparedSpell, StartingKit } from '../rules/classes';

export const BOUND_BLADE = 'bound_blade';
export const BRAND_POOL = 'brand';
export const SHADE_POOL = 'shade';
export const CURSES_POOL = 'armourCurses';

/** The numbers of the patron, in one place for the balance harness (FIT_BRAND_*, see src/balance/floorFit.shared.ts). */
export const BLADE_TUNING = {
  /** Brand uses per short rest: [from level, uses]. */
  brandUses: [[1, 1], [5, 2], [11, 3], [17, 4]] as [number, number][],
  /** Shade of the Fallen uses per long rest: [from level, uses]. */
  shadeUses: [[6, 1], [14, 2]] as [number, number][],
  /** Armour of Curses uses per short rest from level 10. */
  cursesUses: 1,
  /** The d6 result that turns the hit into a miss. */
  cursesOn: 4,
  /** A weapon attack against the Branded creature scores a critical hit on this d20 roll or higher. */
  critFrom: 19,
  /** Auto policy of Eldritch Smite: Pact slots kept back unless the hit is a critical hit or against a boss (RiderDef.keep). */
  smiteKeep: 0,
  /** Brand damage: the proficiency bonus times this. */
  damageFactor: 1,
  /** Flat damage on every weapon hit (HOUSE RULE, Blade-Bound). */
  weaponBonus: 3,
};

const at = (steps: readonly [number, number][], level: number): number => steps.reduce((v, [from, n]) => (level >= from ? n : v), 0);
export const brandUses = (level: number): number => at(BLADE_TUNING.brandUses, level);
export const shadeUses = (level: number): number => at(BLADE_TUNING.shadeUses, level);

/** The pools of the patron at a level (merged over the Warlock's own by `ClassDef.subclassResources`). */
export function bladeResources(level: number): Record<string, ResourcePool> {
  const out: Record<string, ResourcePool> = {};
  const brand = brandUses(level);
  if (brand > 0) out[BRAND_POOL] = { name: 'Brand', current: brand, max: brand, refresh: 'shortRest' };
  const shade = shadeUses(level);
  if (shade > 0) out[SHADE_POOL] = { name: 'Shade of the Fallen', current: shade, max: shade, refresh: 'longRest' };
  if (level >= 10 && BLADE_TUNING.cursesUses > 0) out[CURSES_POOL] = { name: 'Armour of Curses', current: BLADE_TUNING.cursesUses, max: BLADE_TUNING.cursesUses, refresh: 'shortRest' };
  return out;
}

/** The combat flags of the patron at a level (Warlock flags come from the class: pointBlank). */
export function bladeFlags(level: number): string[] {
  return ['pointBlank', 'boundBlade', ...(level >= 6 ? ['shadeOfTheFallen'] : []), ...(level >= 14 ? ['masterOfTheBrand'] : [])];
}

export const BLADE_FEATURES: ClassFeature[] = [
  { level: 1, name: 'Blade-Bound', summary: 'HOUSE RULE: you are at home in medium armor and with a shield, you attack and deal damage with Charisma with any weapon, and your weapon hits deal 3 more damage.', subclass: BOUND_BLADE },
  { level: 1, name: 'Brand', summary: 'HOUSE RULE: bonus action, a short-rest power. Mark a foe within 30 ft until the fight ends: your weapon hits add your proficiency bonus in damage, you crit on 19-20 against it, and you heal when it dies (your level + Charisma modifier).', subclass: BOUND_BLADE },
  { level: 6, name: 'Shade of the Fallen', summary: 'HOUSE RULE: once per long rest, when a Branded foe dies its shade rises as your ally for the rest of the fight. It is a Guardian: foes favour it as a target.', subclass: BOUND_BLADE },
  { level: 10, name: 'Armour of Curses', summary: 'HOUSE RULE: reaction, once per short rest, when the Branded foe hits you: roll a d6. On a 4 or more the hit misses.', subclass: BOUND_BLADE },
  { level: 14, name: 'Master of the Brand', summary: 'HOUSE RULE: when the Branded foe dies, the Brand moves to another foe within 30 ft for free.', subclass: BOUND_BLADE },
];

/** Spells of the Fiend patron the Bound Blade does not get (it casts few: its Pact slots go to the Hex and to Eldritch Smite). */
const FIEND_ONLY = new Set(['scorching_ray', 'burning_hands', 'command', 'fireball', 'fire_shield', 'suggestion']);
export const bladePrepared = (all: readonly PreparedSpell[]): PreparedSpell[] => all.filter((p) => !FIEND_ONLY.has(p.spellId));

/** The Bound Blade's kit: the martial medium-armor and shield path, a longsword to bind. (The gear schedule climbs the armor, +N and shield from here.) */
export const BLADE_KIT: StartingKit = {
  id: 'c',
  name: 'Bound Blade',
  description: 'Scale mail, a shield and a longsword to bind as your pact weapon.',
  items: [
    { itemId: 'scale_mail', quantity: 1 },
    { itemId: 'shield', quantity: 1 },
    { itemId: 'longsword', quantity: 1 },
  ],
  equipped: { armor: 'scale_mail', mainHand: 'longsword', offHand: 'shield' },
  masteredKinds: [],
};

/** Default level-up order of the invocations of a Bound Blade (the slots list them first; the bot takes the first not known). */
export const BLADE_INVOCATION_ORDER: readonly string[] = [
  'pact_of_the_blade', 'lessons_tough', 'eldritch_mind', 'thirsting_blade', 'eldritch_smite', 'fiendish_vigor', 'lifedrinker', 'lessons_alert', 'agonizing_blast',
  'lessons_savage_attacker', 'repelling_blast', 'binding_blast', 'eldritch_spear', 'armor_of_shadows',
];

export const BLADE_ABILITIES = (a: Partial<AbilityScores>): AbilityScores => ({ str: 8, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...a });

/** Sorts invocation options by the Bound Blade's order (unlisted ones last). */
export function bladeOrder(options: ChoiceOption[]): ChoiceOption[] {
  const rank = (id: string): number => {
    const i = BLADE_INVOCATION_ORDER.indexOf(id);
    return i < 0 ? 99 : i;
  };
  return [...options].sort((a, b) => rank(a.id) - rank(b.id));
}

export type { ChoiceSlot };

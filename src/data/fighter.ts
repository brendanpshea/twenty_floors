/**
 * The Fighter (Champion) from level 1 to 20, as data: SRD 5.2.1 "Fighter Features" table and the
 * Champion subclass. One row per level with everything a rules engine needs to build the class
 * (proficiency bonus, attacks per Attack action, uses of each limited feature, critical range,
 * which levels grant an Ability Score Improvement) and the features gained at that level, with
 * summaries in this game's own words.
 *
 * This is the single source for the progression. The balance model (src/balance/model.ts) reads
 * it today; the rules engine's Fighter (src/rules/classes.ts, levels 1 to 3 so far) is meant to
 * be extended from it: `features` maps onto ClassDef.features, the *Uses columns onto
 * resourcesAt(level), and `flags` onto flagsAt(level).
 */

export type FighterSubclass = 'champion' | 'wizard_knight';

export interface FighterFeature {
  name: string;
  summary: string;
  /** Set for features that come from a subclass (Champion, Wizard Knight) rather than the base class. */
  subclass?: FighterSubclass;
}

export interface FighterLevel {
  level: number;
  proficiencyBonus: number;
  /** Attacks made with one Attack action (Extra Attack at 5, two at 11, three at 20). */
  attacks: number;
  /** Second Wind uses (one returns on a short rest, all on a long rest). */
  secondWindUses: number;
  /** Kinds of weapon whose mastery property the Fighter can use. */
  weaponMasteries: number;
  /** Action Surge uses per short or long rest. */
  actionSurgeUses: number;
  /** Indomitable uses per long rest. */
  indomitableUses: number;
  /** Lowest d20 roll that scores a critical hit (Champion). */
  critFrom: number;
  /** True at the levels that grant an Ability Score Improvement (or another feat). */
  abilityScoreImprovement: boolean;
  /** Features gained at exactly this level. */
  features: FighterFeature[];
  /** Engine flags gained at exactly this level (cumulative flags are flagsUpTo(level)). */
  flags: string[];
}

const ASI: FighterFeature = {
  name: 'Ability Score Improvement',
  summary: 'Raise one ability score by 2 or two by 1 (max 20), or take a feat.',
};

const FEATURES: Record<number, FighterFeature[]> = {
  1: [
    { name: 'Fighting Style', summary: 'Choose a fighting style.' },
    { name: 'Second Wind', summary: 'Bonus action: regain 1d10 + fighter level hit points. A short rest restores one use, a long rest all.' },
    { name: 'Weapon Mastery', summary: 'Use the mastery property of weapons you have trained with.' },
  ],
  2: [
    { name: 'Action Surge', summary: 'Once per rest, take one additional action on your turn.' },
    { name: 'Tactical Mind', summary: 'On a failed ability check, spend a Second Wind use to add 1d10. The use is kept if you still fail.' },
  ],
  3: [
    { name: 'Champion: Improved Critical', summary: 'Critical hit on a roll of 19 or 20.', subclass: 'champion' },
    { name: 'Champion: Remarkable Athlete', summary: 'Advantage on initiative. After a critical hit, move half your speed without provoking attacks.', subclass: 'champion' },
    { name: 'Spell Training', summary: 'Cast spells with Intelligence. You get spell slots and a fixed list of spells, and gain more as you level.', subclass: 'wizard_knight' },
    { name: 'Bonded Blade', summary: 'Your weapon is bound to you. Flavour only, no rules.', subclass: 'wizard_knight' },
  ],
  4: [ASI],
  5: [
    { name: 'Extra Attack', summary: 'Attack twice with the Attack action.' },
    { name: 'Tactical Shift', summary: 'After Second Wind, move up to half your speed without provoking opportunity attacks.' },
  ],
  6: [ASI],
  7: [
    { name: 'Champion: Additional Fighting Style', summary: 'Learn a second fighting style.', subclass: 'champion' },
    { name: 'Battle Magic', summary: 'Replace one attack of your Attack action with a cantrip.', subclass: 'wizard_knight' },
  ],
  8: [ASI],
  9: [
    { name: 'Indomitable', summary: 'Reroll a failed save with a bonus equal to your fighter level. Returns on a long rest.' },
    { name: 'Tactical Master', summary: 'Mastered weapons can use Push, Sap or Slow instead of their own property.' },
  ],
  10: [
    { name: 'Champion: Heroic Warrior', summary: 'Gain Heroic Inspiration at the start of any combat turn you lack it.', subclass: 'champion' },
    { name: 'Unbalancing Strike', summary: 'A creature you hit with a weapon has Disadvantage on its next save against your spell, until the end of your next turn.', subclass: 'wizard_knight' },
  ],
  11: [{ name: 'Two Extra Attacks', summary: 'Attack three times with the Attack action.' }],
  12: [ASI],
  13: [{ name: 'Studied Attacks', summary: 'After a miss, advantage on your next attack against that creature before your next turn ends.' }],
  14: [ASI],
  15: [
    { name: 'Champion: Superior Critical', summary: 'Critical hit on a roll of 18 to 20.', subclass: 'champion' },
    { name: 'Surge Step', summary: 'When you use Action Surge, you can first teleport up to 30 ft to an open space you can see.', subclass: 'wizard_knight' },
  ],
  16: [ASI],
  17: [{ name: 'Action Surge (two uses)', summary: 'Action Surge twice between rests, once per turn.' }],
  18: [
    { name: 'Champion: Survivor', summary: 'While bloodied and standing, regain 5 + Constitution modifier hit points at the start of each turn.', subclass: 'champion' },
    { name: 'Greater Battle Magic', summary: 'Replace two attacks of your Attack action with a level 1 or 2 spell.', subclass: 'wizard_knight' },
  ],
  19: [{ name: 'Epic Boon', summary: 'Gain an Epic Boon feat, or another feat.' }],
  20: [{ name: 'Three Extra Attacks', summary: 'Attack four times with the Attack action.' }],
};

/** Flags of the base class. */
const FLAGS: Record<number, string[]> = {
  2: ['tacticalMind'],
  5: ['tacticalShift'],
  9: ['tacticalMaster'],
  13: ['studiedAttacks'],
};

/** Flags of each subclass, by the level they are gained. */
const SUBCLASS_FLAGS: Record<FighterSubclass, Record<number, string[]>> = {
  champion: { 3: ['crit19', 'initAdv'], 10: ['heroicWarrior'], 15: ['crit18'], 18: ['heroicRally'] },
  wizard_knight: { 7: ['battleMagic'], 10: ['unbalancingStrike'], 15: ['surgeStep'], 18: ['greaterBattleMagic'] },
};

/** The highest value whose starting level has been reached. */
const step = (level: number, steps: Array<[from: number, value: number]>): number => {
  let v = (steps[0] as [number, number])[1];
  for (const [from, value] of steps) if (level >= from) v = value;
  return v;
};

export const FIGHTER_MAX_LEVEL = 20;

export const FIGHTER_LEVELS: readonly FighterLevel[] = Array.from({ length: FIGHTER_MAX_LEVEL }, (_, i) => {
  const level = i + 1;
  return {
    level,
    proficiencyBonus: 2 + Math.floor((level - 1) / 4),
    attacks: step(level, [[1, 1], [5, 2], [11, 3], [20, 4]]),
    secondWindUses: step(level, [[1, 2], [4, 3], [10, 4]]),
    weaponMasteries: step(level, [[1, 3], [4, 4], [10, 5], [16, 6]]),
    actionSurgeUses: step(level, [[1, 0], [2, 1], [17, 2]]),
    indomitableUses: step(level, [[1, 0], [9, 1], [13, 2], [17, 3]]),
    critFrom: step(level, [[1, 20], [3, 19], [15, 18]]),
    abilityScoreImprovement: [4, 6, 8, 12, 14, 16].includes(level),
    features: FEATURES[level] ?? [],
    // The Champion's flags are listed here as before (the balance model is a Champion); `fighterFlagsUpTo` takes the subclass.
    flags: [...(FLAGS[level] ?? []), ...(SUBCLASS_FLAGS.champion[level] ?? [])],
  };
});

/** The row for a level, clamped to 1..20. */
export function fighterLevel(level: number): FighterLevel {
  const l = Math.max(1, Math.min(FIGHTER_MAX_LEVEL, Math.floor(level)));
  return FIGHTER_LEVELS[l - 1] as FighterLevel;
}

/** Every engine flag the Fighter has at a level, for a subclass (Champion by default). A later flag can supersede an earlier one (crit18 over crit19). */
export function fighterFlagsUpTo(level: number, subclass: FighterSubclass = 'champion'): string[] {
  const out: string[] = [];
  for (let l = 1; l <= level; l++) out.push(...(FLAGS[l] ?? []), ...(SUBCLASS_FLAGS[subclass]?.[l] ?? []));
  return out;
}

/** How many Ability Score Improvements the Fighter has had by a level. */
export function fighterImprovementsUpTo(level: number): number {
  return FIGHTER_LEVELS.filter((r) => r.level <= level && r.abilityScoreImprovement).length;
}

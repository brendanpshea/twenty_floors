/**
 * The Ranger (Hunter) from level 1 to 20, as data: SRD 5.2.1 "Ranger Features" table and the Hunter subclass.
 * One row per level (proficiency bonus, attacks, free Hunter's Marks, prepared spells, uses of the limited
 * features) and the features gained at that level, in this game's own words. The ClassDef is built from it in
 * src/rules/rangerClass.ts.
 *
 * Simplifications, all noted on the feature or in the class file:
 *  - Tireless and Nature's Veil use "Wisdom modifier" times per long rest in the SRD; a class resource cannot read the
 *    ability score, so they have 3 uses (a Wisdom 16 ranger).
 *  - Hunter's Prey is always Colossus Slayer, Defensive Tactics always Multiattack Defense (no swapping on rests).
 *  - Superior Hunter's Defense halves one hit per round instead of granting resistance for the turn.
 *  - Skipped: Deft Explorer languages, Druidic Warrior, Hunter's Lore, Horde Breaker, Escape the Horde, Roving climb and
 *    swim speeds, Tireless exhaustion, Feral Senses.
 */

export interface RangerFeature {
  name: string;
  summary: string;
  subclass?: 'hunter';
}

export interface RangerLevel {
  level: number;
  proficiencyBonus: number;
  /** Attacks with one Attack action (Extra Attack at 5, a third at 18). */
  attacks: number;
  /** Favored Enemy: casts of Hunter's Mark without a slot per long rest. */
  freeMarks: number;
  /** Prepared spells of level 1+ in the SRD table (the game fixes its own short list). */
  preparedSpells: number;
  /** Tireless and Nature's Veil uses per long rest (0 before they exist). */
  tirelessUses: number;
  natureVeilUses: number;
  /** Companion recall uses per long rest (house rule). */
  recallUses: number;
  abilityScoreImprovement: boolean;
  features: RangerFeature[];
  flags: string[];
}

const ASI: RangerFeature = { name: 'Ability Score Improvement', summary: 'Raise one ability score by 2 or two by 1 (max 20).' };

const FEATURES: Record<number, RangerFeature[]> = {
  1: [
    { name: 'Spellcasting', summary: 'Wisdom spells with spell slots. Cure Wounds is always ready.' },
    { name: 'Favored Enemy', summary: "Hunter's Mark is always ready, with free casts each long rest (2 now, more at levels 5, 9, 13 and 17)." },
    { name: 'Weapon Mastery', summary: 'Use the mastery property of two weapon kinds.' },
    // HOUSE RULES (not in the SRD): see Stalker and Prepared Hunter in src/rules/rangerClass.ts.
    { name: 'Stalker', summary: 'You can surprise bosses.' },
    { name: 'Prepared Hunter', summary: 'Cast conjure spells and buffs before a fight.' },
    // HOUSE RULE: the SRD gives the fighting style at level 2; every class here picks it at creation.
    { name: 'Fighting Style', summary: 'Choose a fighting style now (the SRD gives it at level 2).' },
  ],
  2: [{ name: 'Deft Explorer', summary: 'Expertise in one skill you are trained in (Stealth).' }],
  3: [
    { name: 'Call Companion', summary: 'Between fights, call back a companion that ran off. Once per long rest (twice from level 11).' },
    { name: 'Hunter: Colossus Slayer', summary: 'Once per turn, +1d8 damage when you hit a creature that is missing hit points.', subclass: 'hunter' },
  ],
  4: [ASI],
  5: [{ name: 'Extra Attack', summary: 'Attack twice with the Attack action.' }],
  6: [{ name: 'Roving', summary: '+10 ft speed while not in heavy armor.' }],
  7: [{ name: 'Hunter: Multiattack Defense', summary: 'When a creature hits you, its other attacks against you this turn have disadvantage.', subclass: 'hunter' }],
  8: [ASI],
  // HOUSE RULE (not in the SRD): the Ranger's best spells and its mark fought over the one concentration.
  9: [{ name: 'Second Nature', summary: "Hunter's Mark needs no concentration: keep it up beside a conjuration." }, { name: 'Expertise', summary: 'Expertise in two more skills (Perception, Survival).' }],
  10: [{ name: 'Tireless', summary: 'Bonus action: gain 1d8 + Wisdom + your Ranger level temporary hit points. Three uses per long rest.' }],
  // HOUSE RULE "Beast Bond" (not in the SRD): see bondLevelAt in src/rules/companion.ts.
  11: [{ name: 'Beast Bond', summary: 'Your companion gains a level with each of yours.' }, { name: "Hunter: Superior Hunter's Prey", summary: "Once per turn, Hunter's Mark damage also hits another creature within 30 ft of the first.", subclass: 'hunter' }],
  12: [ASI],
  13: [{ name: 'Relentless Hunter', summary: 'Colossus Slayer deals 2d8.' }],
  14: [{ name: "Nature's Veil", summary: 'Bonus action: Invisible until the end of your next turn. Three uses per long rest.' }],
  15: [{ name: "Hunter: Superior Hunter's Defense", summary: 'Reaction: halve the damage of one hit against you.', subclass: 'hunter' }],
  16: [ASI],
  17: [{ name: 'Precise Hunter', summary: "Advantage on attacks against the creature marked by Hunter's Mark." }],
  // HOUSE RULE: the SRD's Feral Senses has nothing to do here.
  18: [{ name: 'Master Hunter', summary: 'Attack three times with the Attack action.' }],
  19: [{ name: 'Epic Boon', summary: 'Boon of Combat Prowess, or an Ability Score Improvement.' }],
  20: [{ name: 'Foe Slayer', summary: "Hunter's Mark damage becomes 1d10." }],
};

const FLAGS: Record<number, string[]> = {
  3: ['colossusSlayer'],
  6: ['roving'],
  7: ['multiattackDefense'],
  11: ['superiorPrey'],
  9: ['markFree'],
  13: ['colossusSlayer2'],
  15: ['superiorDefense'],
  17: ['preciseHunter'],
};

const step = (level: number, steps: Array<[from: number, value: number]>): number => {
  let v = (steps[0] as [number, number])[1];
  for (const [from, value] of steps) if (level >= from) v = value;
  return v;
};

export const RANGER_MAX_LEVEL = 20;

export const RANGER_LEVELS: readonly RangerLevel[] = Array.from({ length: RANGER_MAX_LEVEL }, (_, i) => {
  const level = i + 1;
  return {
    level,
    proficiencyBonus: 2 + Math.floor((level - 1) / 4),
    attacks: step(level, [[1, 1], [5, 2], [18, 3]]),
    freeMarks: step(level, [[1, 2], [5, 3], [9, 4], [13, 5], [17, 6]]),
    preparedSpells: step(level, [[1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [7, 7], [9, 9], [11, 10], [13, 11], [15, 12], [17, 14], [19, 15]]),
    tirelessUses: level >= 10 ? 3 : 0,
    natureVeilUses: level >= 14 ? 3 : 0,
    recallUses: level >= 11 ? 2 : level >= 3 ? 1 : 0,
    abilityScoreImprovement: [4, 8, 12, 16].includes(level),
    features: FEATURES[level] ?? [],
    flags: FLAGS[level] ?? [],
  };
});

export function rangerLevel(level: number): RangerLevel {
  const l = Math.max(1, Math.min(RANGER_MAX_LEVEL, Math.floor(level)));
  return RANGER_LEVELS[l - 1] as RangerLevel;
}

export function rangerFlagsUpTo(level: number): string[] {
  return RANGER_LEVELS.filter((r) => r.level <= level).flatMap((r) => r.flags);
}

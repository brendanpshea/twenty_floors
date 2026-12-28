import type { AbilityScores, Creature, PlayerCharacter, Skill } from '../core/types';
import { getBackground } from './backgrounds';
import { speciesSkills } from './species';
import { abilityMod, proficiencyForLevel } from './util';
import { BLESSING_RULE, hasBlessing } from './blessings';
import { skillProficiency } from './expertise';

/**
 * Small Intelligence and Charisma rewards (house rules). Pure arithmetic over a hero's numbers; nothing here rolls dice.
 *
 * - Int: a positive modifier gives chest locks more time (+10% of the gold and silver windows per point) and, for locks
 *   with a limit on tries or mistakes, one more per 2 points. A negative modifier costs nothing.
 * - Social skill: the best of Cha + (Persuasion, Deception or Intimidation when trained) and Wis + Insight (only when trained in
 *   Insight: reading people is as good as talking). It is what Haggling, a good customer's early upgrades, talking to a group
 *   (src/rules/disguise.ts) and the parley (src/rules/parley.ts) all use.
 * - Haggling takes 3% off prices per point of it, at most 35%. From TRADE_STEPS on, the merchants also open their next upgrades a
 *   level or two early. Intimidation scares a fallen leader's followers.
 *   Expertise in the skill doubles the proficiency term (the best of them, never stacked).
 */

export const LOCK_TIME_PER_INT = 0.1;
export const LOCK_ATTEMPTS_PER_INT = 2;
export const HAGGLE_PER_POINT = 0.03;
export const HAGGLE_CAP = 0.35;
/** The social skill at which the merchants open an upgrade this many levels early. */
export const TRADE_STEPS: readonly [number, number][] = [[6, 1], [9, 2]];

/** The skills that count for Haggling. */
export const HAGGLE_SKILLS: readonly Skill[] = ['persuasion', 'deception', 'intimidation'];

/** The hero's trained skills: class picks plus the background's. */
export function trainedSkills(pc: PlayerCharacter): Set<Skill> {
  return new Set<Skill>([...pc.build.skills, ...(getBackground(pc.build.backgroundId)?.skills ?? []), ...speciesSkills(pc.build.speciesId)]);
}

/** Lock bonuses from the Intelligence modifier. */
export function lockBonus(intMod: number): { intMod: number; timeMult: number; extraAttempts: number } {
  const pts = Math.max(0, intMod);
  return { intMod, timeMult: 1 + LOCK_TIME_PER_INT * pts, extraAttempts: Math.floor(pts / LOCK_ATTEMPTS_PER_INT) };
}

export interface SocialSkill {
  /** The whole bonus of a check. */
  bonus: number;
  skill: Skill;
  abilityMod: number;
  proficiency: number;
  trained: boolean;
}

/** The hero's best way with people (see the top of the file). `abilities` should be effectiveAbilities(pc). */
export function socialSkill(pc: PlayerCharacter, abilities: AbilityScores): SocialSkill {
  const skills = trainedSkills(pc);
  const cha = abilityMod(abilities.cha);
  const of = (skill: Skill, mod: number): SocialSkill => {
    const proficiency = skills.has(skill) ? skillProficiency(pc, skill) : 0;
    return { bonus: mod + proficiency, skill, abilityMod: mod, proficiency, trained: skills.has(skill) };
  };
  const ways = HAGGLE_SKILLS.map((s) => of(s, cha));
  if (skills.has('insight')) ways.push(of('insight', abilityMod(abilities.wis)));
  return ways.reduce((b, w) => (w.bonus > b.bonus ? w : b));
}

/** How many levels early the merchants open an upgrade for a hero with this social skill. */
export const tradeLevels = (bonus: number): number => TRADE_STEPS.reduce((v, [from, n]) => (bonus >= from ? n : v), 0);

/** Haggling discount as a fraction (0..HAGGLE_CAP). Proficiency counts once, whichever of the three skills the hero has. */
export function haggleDiscount(chaMod: number, proficiency: number, trained: boolean): number {
  const points = Math.max(0, chaMod + (trained ? proficiency : 0));
  return Math.min(HAGGLE_CAP, Math.round(points * HAGGLE_PER_POINT * 1000) / 1000);
}

/** A shop price after the discount: whole gold, never below 1 for a priced item; unchanged when there is no discount. */
export function discountedPrice(cost: number, discount: number): number {
  if (cost <= 0 || discount <= 0) return cost;
  return Math.max(1, Math.round(cost * (1 - discount)));
}

/** The Difficulty Class of the hero's Intimidation: 8 + Cha modifier, plus proficiency if trained in Intimidation. */
export function intimidationDc(chaMod: number, proficiency: number, trained: boolean): number {
  return 8 + chaMod + (trained ? proficiency : 0);
}

export interface HeroPerks {
  intMod: number;
  lock: ReturnType<typeof lockBonus>;
  /** `chaMod` is the modifier of the ability used (Wisdom when `skill` is Insight); `early`: levels early the merchants open an upgrade. */
  haggle: { percent: number; chaMod: number; proficiency: number; trained: boolean; discount: number; skill: Skill; early: number; blessed?: boolean };
  social: SocialSkill;
  intimidationDc: number;
}

/** Everything above for one hero. `abilities` should be effectiveAbilities(pc). */
export function heroPerks(pc: PlayerCharacter, abilities: AbilityScores): HeroPerks {
  const skills = trainedSkills(pc);
  const pb = proficiencyForLevel(pc.level);
  const chaMod = abilityMod(abilities.cha);
  const intMod = abilityMod(abilities.int);
  const social = socialSkill(pc, abilities);
  const blessed = hasBlessing(pc, 'hermes');
  const discount = Math.round((haggleDiscount(social.abilityMod, social.proficiency, social.trained) + (blessed ? BLESSING_RULE.discount : 0)) * 1000) / 1000;
  return {
    intMod,
    lock: lockBonus(intMod),
    haggle: { percent: Math.round(discount * 1000) / 10, chaMod: social.abilityMod, proficiency: social.proficiency || pb, trained: social.trained, discount, skill: social.skill, early: tradeLevels(social.bonus), ...(blessed ? { blessed: true } : {}) },
    social,
    intimidationDc: intimidationDc(chaMod, skillProficiency(pc, 'intimidation'), skills.has('intimidation')),
  };
}

/** Tooltip text for the shop header. */
export function haggleTooltip(h: HeroPerks['haggle']): string {
  const prof = h.trained ? ` + ${h.proficiency} (trained)` : '';
  const early = h.early > 0 ? ` Upgrades open ${h.early} level${h.early === 1 ? '' : 's'} early.` : '';
  return `3% per ${h.skill === 'insight' ? 'Wisdom (Insight)' : 'Charisma'} modifier point (${h.chaMod >= 0 ? '+' : ''}${h.chaMod})${prof}. Max 35%.${h.blessed ? ` Hermes takes off another ${BLESSING_RULE.discount * 100}%.` : ''}${early}`;
}

/** Intimidation does not work on the mindless: Int below 4. */
export function isMindless(c: Creature): boolean {
  return c.abilities.int < 4;
}

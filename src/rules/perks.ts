import type { AbilityScores, Creature, PlayerCharacter, Skill } from '../core/types';
import { getBackground } from './backgrounds';
import { speciesSkills } from './species';
import { abilityMod, proficiencyForLevel } from './util';
import { skillProficiency } from './expertise';

/**
 * Small Intelligence and Charisma rewards (house rules). Pure arithmetic over a hero's numbers; nothing here rolls dice.
 *
 * - Int: a positive modifier gives chest locks more time (+10% of the gold and silver windows per point) and, for locks
 *   with a limit on tries or mistakes, one more per 2 points. A negative modifier costs nothing.
 * - Cha: Haggling takes 2.5% off shop prices per point of (Cha modifier + proficiency if trained in Persuasion, Deception
 *   or Intimidation; the best one, never stacked), at most 25%. Intimidation scares a fallen leader's followers.
 *   Expertise in the skill doubles the proficiency term (the best of the three, never stacked).
 */

export const LOCK_TIME_PER_INT = 0.1;
export const LOCK_ATTEMPTS_PER_INT = 2;
export const HAGGLE_PER_POINT = 0.025;
export const HAGGLE_CAP = 0.25;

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

/** Haggling discount as a fraction (0..0.25). Proficiency counts once, whichever of the three skills the hero has. */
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
  haggle: { percent: number; chaMod: number; proficiency: number; trained: boolean; discount: number };
  intimidationDc: number;
}

/** Everything above for one hero. `abilities` should be effectiveAbilities(pc). */
export function heroPerks(pc: PlayerCharacter, abilities: AbilityScores): HeroPerks {
  const skills = trainedSkills(pc);
  const pb = proficiencyForLevel(pc.level);
  const chaMod = abilityMod(abilities.cha);
  const intMod = abilityMod(abilities.int);
  const trained = HAGGLE_SKILLS.some((s) => skills.has(s));
  const haggleProf = Math.max(0, ...HAGGLE_SKILLS.map((s) => skillProficiency(pc, s)));
  const discount = haggleDiscount(chaMod, haggleProf, trained);
  return {
    intMod,
    lock: lockBonus(intMod),
    haggle: { percent: Math.round(discount * 1000) / 10, chaMod, proficiency: haggleProf || pb, trained, discount },
    intimidationDc: intimidationDc(chaMod, skillProficiency(pc, 'intimidation'), skills.has('intimidation')),
  };
}

/** Tooltip text for the shop header. */
export function haggleTooltip(h: HeroPerks['haggle']): string {
  const prof = h.trained ? ` + ${h.proficiency} (trained)` : '';
  return `2.5% per Charisma modifier point (${h.chaMod >= 0 ? '+' : ''}${h.chaMod})${prof}. Max 25%.`;
}

/** Intimidation does not work on the mindless: Int below 4. */
export function isMindless(c: Creature): boolean {
  return c.abilities.int < 4;
}

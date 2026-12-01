import type { PlayerCharacter, Skill } from '../core/types';
import { getBackground } from './backgrounds';
import { speciesSkills } from './species';
import { expertiseAt, getClass } from './classes';
import { proficiencyForLevel } from './util';

/**
 * Expertise: double the proficiency bonus in a trained skill. A class feature grants it by naming skills
 * (`ClassFeature.expertise`); it only counts for skills the hero is trained in. No class uses it yet.
 */

/** The hero's trained skills: class picks plus the background's. */
export function trainedSkillSet(pc: PlayerCharacter): Set<Skill> {
  return new Set<Skill>([...pc.build.skills, ...(getBackground(pc.build.backgroundId)?.skills ?? []), ...speciesSkills(pc.build.speciesId)]);
}

/** The skills the hero has expertise in (trained, and named by a class feature the hero has reached). */
export function expertSkills(pc: PlayerCharacter): Set<Skill> {
  const cls = getClass(pc.build.classId);
  if (!cls) return new Set();
  const trained = trainedSkillSet(pc);
  return new Set(expertiseAt(cls, pc.level).filter((s) => trained.has(s)));
}

/** The proficiency part of a skill check: 0 untrained, the proficiency bonus when trained, double with expertise. */
export function skillProficiency(pc: PlayerCharacter, skill: Skill): number {
  const pb = proficiencyForLevel(pc.level);
  if (!trainedSkillSet(pc).has(skill)) return 0;
  return expertSkills(pc).has(skill) ? pb * 2 : pb;
}

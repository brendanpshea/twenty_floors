import type { Ability, AbilityScores } from './types';

/** The parts of a class (ClassDef or ClassInfo) the ability plan reads. */
export interface CastingSource {
  castingAbility?: Ability;
  subclasses?: { id: string; castingAbility?: Ability; mainAbility?: Ability }[];
}

/** Spellcasting ability of a class and subclass (the subclass wins), or undefined for a martial one. */
export function castingAbilityFor(cls: CastingSource, subclassId?: string): Ability | undefined {
  return (cls.subclasses ?? []).find((s) => s.id === subclassId)?.castingAbility ?? cls.castingAbility;
}

export interface AbilityPlan {
  /** The standard array assigned to the six abilities. */
  abilities: AbilityScores;
  /** Abilities in order of importance. */
  priority: Ability[];
  /** Free +2 / +1 (house rule: any two different abilities). */
  increases: Partial<Record<Ability, number>>;
}

const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];

/**
 * Default ability plan of a hero: the standard array and the free +1/+2 that bring the main ability and Constitution
 * both to 16 (array 15 and 14). Main ability: Dexterity for Archery and Two-Weapon Fighting, else Strength. The class's
 * casting ability, if any, gets the third value (13); the others follow in a fixed order.
 */
export function defaultAbilityPlan(cls: CastingSource, subclassId: string | undefined, styleId: string | undefined, array: readonly number[] = STANDARD_ARRAY): AbilityPlan {
  const sorted = [...array].sort((a, b) => b - a);
  // A subclass may name its main ability (the Bound Blade Warlock fights with Charisma).
  const main: Ability = (cls.subclasses ?? []).find((s) => s.id === subclassId)?.mainAbility ?? (styleId === 'archery' || styleId === 'twoWeaponFighting' ? 'dex' : 'str');
  const cast = castingAbilityFor(cls, subclassId);
  const order: Ability[] = [main, 'con'];
  if (cast && !order.includes(cast)) order.push(cast);
  for (const a of [main === 'dex' ? 'str' : 'dex', 'cha', 'wis', 'int'] as Ability[]) if (!order.includes(a)) order.push(a);
  const abilities = {} as AbilityScores;
  order.forEach((a, i) => {
    abilities[a] = sorted[Math.min(i, sorted.length - 1)] as number;
  });
  return { abilities, priority: order, increases: { [main]: 1, con: 2 } };
}

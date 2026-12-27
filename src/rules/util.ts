import type { Ability, Creature, GridPos } from '../core/types';

export const ABILITIES: readonly Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

export function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2);
}

/** Proficiency bonus by character level (SRD 5.2): +2 at 1-4, +3 at 5-8, ... */
export function proficiencyForLevel(level: number): number {
  return 2 + Math.floor((Math.max(1, level) - 1) / 4);
}

/** Grid distance: diagonals cost 1, so Chebyshev distance. */
export function chebyshev(a: GridPos, b: GridPos): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

export function samePos(a: GridPos, b: GridPos): boolean {
  return a.x === b.x && a.y === b.y;
}

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Alive: not dead and above 0 HP, or downed (the hero at 0 HP, unconscious and rolling death saves; see Creature.downed). */
export function isAlive(c: Creature): boolean {
  return !c.dead && !c.away && (c.hp > 0 || c.downed !== undefined);
}

/** Player and allies are one side; everything else the other. An object (faction 'object') belongs to neither: it is on the enemy side of the board but never acts. */
export function isFriendlySide(c: Creature): boolean {
  return c.faction === 'player' || c.faction === 'ally';
}

/** An attackable object (src/core/objects.ts): a keg, a jar, an egg sac. */
export function isObject(c: Pick<Creature, 'faction'>): boolean {
  return c.faction === 'object';
}

/** Not hostile and neither an object: a creature that fights on the same side (or is the creature itself). */
export function areAllies(a: Creature, b: Creature): boolean {
  return a.faction !== 'object' && b.faction !== 'object' && isFriendlySide(a) === isFriendlySide(b);
}

/** Hostile sides. An object is hostile to nobody (and nobody to it): the hero's side may still ATTACK it, which the combat engine allows for its own reasons. */
export function areHostile(a: Creature, b: Creature): boolean {
  return a.faction !== 'object' && b.faction !== 'object' && isFriendlySide(a) !== isFriendlySide(b);
}

/**
 * Hidden creature flags are resource pools whose key starts with '_' and whose
 * max is 0 (e.g. '_crit19'). The UI should not list them. They exist because
 * Creature has no field for crit range, save advantage or initiative advantage.
 */
export function hasFlag(c: Creature, name: string): boolean {
  return c.resources['_' + name] !== undefined;
}

export function flagPool(name: string): Creature['resources'][string] {
  return { name, current: 0, max: 0, refresh: 'longRest' };
}

export function isHiddenResource(key: string): boolean {
  return key.startsWith('_');
}

/** Blessed Strikes (Cleric 7, HOUSE RULE dice): 1d8, 2d8 from level 11, 3d8 from 16, on weapon hits (combat.ts) and cantrips (clericActions.ts). */
export const blessedDice = (has: (flag: string) => boolean): string => (has('dawnStrike3') ? '3d8' : has('dawnStrike2') ? '2d8' : '1d8');

/** The pool of the casters' rescue (Divine Intervention, Dark One's Own Luck): dropping to 0 hit points, the hero rises with half instead. */
export const RESCUE_POOL = 'rescue';

/** The hidden flag a parley ally carries (src/rules/parley.ts): a talker that won over by the hero's game and fights for it for the rest of the floor. Not a summon. */
export const PARLEY_FLAG = '_parley';
/** The hidden flag of a creature dominated mid-fight (Dominate Beast / Person / Monster, src/rules/combat.ts): it fights on the caster's side until the spell ends. */
export const DOMINATED_FLAG = '_dominated';
export const isDominated = (c: { resources: Record<string, unknown> }): boolean => c.resources[DOMINATED_FLAG] !== undefined;
export const isParleyAlly = (c: { resources: Record<string, unknown> }): boolean => c.resources[PARLEY_FLAG] !== undefined;

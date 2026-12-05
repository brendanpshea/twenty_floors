import type { Creature, GridPos, FloorPlan, ThemeId } from '../core/types';
import { MONSTERS } from '../data/monsters';

/**
 * Real flight ("aloft"), HOUSE RULE (the SRD has fly speeds but no height). A creature that can fly (a hero with the flight passive: the Fly
 * spell, a Potion of Flying, Winged Boots) may be ALOFT, about 15 feet up, as a free action (Take Off / Land, one change a turn).
 *
 * - Melee attacks between an aloft creature and a grounded one are impossible, unless the attacker has reach 10 ft or more (a stand-in
 *   for 3D height) or both can fly (aloft, or an innate flier such as the Sphinx). Ranged attacks and spells work as ever.
 * - An aloft mover provokes no opportunity attacks from foes that cannot reach it.
 * - Aloft ends (a fall of 1d6, Prone) when flight is lost, or the creature is knocked Prone or Incapacitated, or its speed is 0.
 * - Low ceilings: some floors, corridors and narrow rooms do not allow being aloft (see `ceilingLow`).
 */
export const FLIGHT = {
  /** Master switch (the probe switch): off, nobody can take off. */
  enabled: true,
  /**
   * The Warlock bot goes aloft (Take Off at a melee threat; the Fly spell precast against mostly melee foes). OFF by default: the measured gain is small
   * (see the report in docs or the commit message); FIT_FLY=spell|boots turns it on in the harness. The rules themselves (Take Off, reach, falls) are always on.
   */
  bot: false,
  /** The Warlock bot casts the Fly spell (off: it only uses the flight an item or potion gives; FIT_FLY=boots). */
  castFly: true,
  /** The fall from the air: one d6 for the 15 ft (SRD: 1d6 per 10 ft fallen). */
  fallDice: '1d6',
  /** Themes whose floors are caves and tunnels: no flying there. */
  lowThemes: ['warrens', 'ice'] as ThemeId[],
  /** A room whose shorter side is this many cells or fewer is too cramped (a corridor is no room at all). */
  narrowRoomSide: 3,
  /** Winged Boots: fights of flight per long rest. */
  bootsFights: 3,
  /** Low ceilings on (themes, corridors, narrow rooms). Off only to measure the upper bound of what flight could give (FIT_FLY_CEIL=none). */
  lowCeilings: true,
  /** Counters for the balance harness. */
  stats: { takeOffs: 0, falls: 0, flyCasts: 0, blocked: 0, heroDamage: {} as Record<string, number>, aloftBy: {} as Record<string, number>, groundBy: {} as Record<string, number> },
};

/** Whether the ceiling over this cell of the plan is too low to fly under. */
export function ceilingLow(plan: FloorPlan, p: GridPos): boolean {
  if (!FLIGHT.lowCeilings) return false;
  if (FLIGHT.lowThemes.includes(plan.theme)) return true;
  const id = plan.roomIds[p.y * plan.width + p.x] ?? -1;
  if (id < 0) return true;
  const room = plan.rooms.find((r) => r.id === id);
  if (!room) return true;
  const w = room.bounds.x1 - room.bounds.x0 + 1;
  const h = room.bounds.y1 - room.bounds.y0 + 1;
  return Math.min(w, h) <= FLIGHT.narrowRoomSide;
}

type WithResources = { resources: Record<string, unknown> };
/** Whether the creature is aloft (a hidden `_aloft` pool, set by Take Off). */
export const isAloft = (c: WithResources): boolean => c.resources['_aloft'] !== undefined;
/** An aloft creature, or one that flies by nature (the Sphinx, the Pseudodragon), meets an aloft creature at its height. */
export const atHeight = (c: WithResources): boolean => isAloft(c) || c.resources['_flying'] !== undefined;
/** A melee attack of this reach (cells) cannot be made between an aloft creature and a grounded one, short of reach 10 ft (2 cells) or both at height. */
export const meleeBlocked = (att: WithResources, tgt: WithResources, range: number): boolean => (isAloft(att) || isAloft(tgt)) && range < 2 && !(atHeight(att) && atHeight(tgt));

/** A foe that only fights in melee and has no reach to get at a creature aloft (it cannot touch an aloft hero). */
export function meleeOnlyThreat(h: Creature): boolean {
  if (atHeight(h)) return false;
  const offense = h.actions.filter((a) => (a.attack || a.multiattack || a.damage?.length || a.save) && a.targeting.kind !== 'self');
  return offense.length > 0 && offense.every((a) => a.targeting.kind === 'creature' && a.targeting.melee && a.targeting.range < 2);
}

/** What a foe is worth taking out of the fight, for weighing the melee foes against the ranged ones. */
const worth = (h: Creature): number => h.hp + (h.level >= 1 || h.resources['_boss'] !== undefined || ['boss', 'elite'].includes(MONSTERS.find((m) => m.id === h.defId)?.role ?? '') ? 20 : 0);

/** Flight pays when melee-only foes are the larger share of what stands against the hero (ranged foes ignore the height). */
export function meleeDominant(foes: readonly Creature[]): boolean {
  const live = foes.filter((h) => h.hp > 0 && !h.dead);
  const melee = live.filter(meleeOnlyThreat);
  return melee.length > 0 && melee.reduce((s, h) => s + worth(h), 0) >= live.filter((h) => !meleeOnlyThreat(h)).reduce((s, h) => s + worth(h), 0);
}

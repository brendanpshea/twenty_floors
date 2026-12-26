import type { Rng } from '../core/rng';
import type { FloorPlan, MonsterDef } from '../core/types';
import { isRunnerDef } from './objectives';

/**
 * HOUSE RULE: lookouts. A combat room may be held by two weak foes whose first thought is to run and get help. All of them make for
 * the next room at once (an alarm on foot, src/rules/objectives.ts): stop every one and the room was easy; let one through and that
 * room's fighters come to join the fight.
 */
export const LOOKOUTS = {
  enabled: true,
  /** Chance that a combat room with an ordinary fight next door is a lookout room (own dice). */
  chance: 0.45,
  fromDepth: 3,
  maxPerFloor: 2,
  count: [2, 2] as [number, number],
  /** Members have a challenge rating of at most this share of the strongest of the floor's cast. */
  crFraction: 0.5,
  /** The way out is at least this many walking steps from each of them, where the next room allows it. */
  steps: 15,
};

/** The weak kinds that can run and tell: they understand, and are quick enough. */
export function lookoutKinds(eligible: MonsterDef[], cast: MonsterDef[]): MonsterDef[] {
  const cap = Math.max(0.125, Math.max(...cast.map((m) => m.cr)) * LOOKOUTS.crFraction);
  const fit = eligible.filter((m) => m.role !== 'boss' && isRunnerDef(m) && m.cr <= cap && m.cr >= 0.125);
  // The strongest of the weak: a lookout of the floor, not a leftover from the first one.
  const top = Math.max(...fit.map((m) => m.cr));
  return fit.filter((m) => m.cr >= top / 4);
}

/** A room that could be a lookout room: a combat room next to another one that is not. */
export function canPostLookouts(plan: FloorPlan, roomId: number, posted: ReadonlySet<number>): boolean {
  const room = plan.rooms.find((r) => r.id === roomId);
  if (!room || room.role !== 'combat' || room.neighbors.some((n) => posted.has(n))) return false;
  return room.neighbors.some((n) => plan.rooms.find((r) => r.id === n)?.role === 'combat');
}

export function pickLookouts(kinds: MonsterDef[], places: number, rng: Rng): MonsterDef[] {
  if (kinds.length === 0 || places < LOOKOUTS.count[0]) return [];
  const kind = rng.pick(kinds);
  return Array.from({ length: Math.min(places, rng.int(LOOKOUTS.count[0], LOOKOUTS.count[1])) }, () => kind);
}

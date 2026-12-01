import type { Creature, NavGrid } from '../core/types';
import { hasCondition } from './conditions';
import { areHostile, chebyshev, isAlive } from './util';

/**
 * HOUSE RULE (Downed, not dead): while a companion stands, monsters leave the downed hero alone and turn on the companion.
 *
 * Only while they CAN turn on someone: a monster that has no other foe it can reach (the downed hero lies in the only way through
 * a corridor, the companion keeps its distance on the far side of a wall) would otherwise do nothing for ever, the companion would
 * have nothing to do either, and the fight would never end (the hero stable at 0 HP, round after round). Such a monster does not
 * spare the downed hero: it can be struck, and death saves and the downed rules take their course.
 *
 * A foe is reachable if it is adjacent, or a path to it exists around the other creatures, or the monster has a ranged attack and
 * a clear line to it.
 */
export function sparesDowned(att: Creature, all: readonly Creature[], nav: NavGrid): boolean {
  if (att.faction !== 'enemy') return false;
  const others = all.filter((o) => isAlive(o) && o !== att && areHostile(att, o) && !o.downed && !hasCondition(o, 'petrified'));
  if (others.length === 0) return false;
  const ranged = att.actions.some((a) => a.targeting.kind === 'creature' && !a.targeting.melee && !a.targeting.friendly && (a.attack !== undefined || (a.damage?.length ?? 0) > 0));
  const occupied = (x: number, y: number): boolean => all.some((o) => isAlive(o) && o !== att && o.pos.x === x && o.pos.y === y);
  return others.some((o) => {
    if (chebyshev(att.pos, o.pos) <= 1) return true;
    if (ranged && nav.hasLineOfSight(att.pos, o.pos)) return true;
    return nav.findPath(att.pos, o.pos, { blocked: (p) => !(p.x === o.pos.x && p.y === o.pos.y) && occupied(p.x, p.y) }) !== null;
  });
}

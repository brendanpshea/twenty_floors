import { objectKind } from '../core/objects';
import type { ActionDef, Command, CombatApi, Creature, GridPos, NavGrid } from '../core/types';
import { chebyshev, isAlive, isFriendlySide } from './util';

/**
 * What the bot (the scripted hero) and the companion AI do about attackable objects (src/core/objects.ts). It knows only what a player could see:
 * a hidden spawner is "Sarcophagus" or "Crate", a plain object it has no reason to attack (its area spells may still hit one). Rules of thumb:
 *  - an ANCHOR in reach is broken (it feeds the boss); the hero walks to one when nothing else is in its face,
 *  - a HATCHING spawner in reach is broken before it hatches,
 *  - a VOLATILE object is broken (from outside its blast) when two or more foes, or a boss, stand in it and no friend does,
 *  - a SEALED one is left shut.
 * Returns null when there is nothing worth doing; the caller then plays its ordinary turn.
 */

/** The weapon or cantrip attacks of `c` that could hit this object right now, ranged first (so a keg is shot from outside its blast). */
function attacksOn(combat: CombatApi, c: Creature, o: Creature, ranged: boolean): ActionDef[] {
  const list = c.actions.filter((a) => a.attack !== undefined && a.targeting.kind === 'creature' && !a.targeting.friendly && !a.slot && !a.uses && combat.canUse(a.id).ok && combat.validTargets(a.id, true).includes(o.id));
  const far = (a: ActionDef): boolean => a.targeting.kind === 'creature' && !a.targeting.melee;
  return ranged ? list.filter(far).concat(list.filter((a) => !far(a))) : list;
}

export function objectCommand(combat: CombatApi, nav: NavGrid): Command | null {
  const c = combat.creature(combat.activeId);
  if (!c || !isAlive(c) || !isFriendlySide(c)) return null;
  const objs = combat.objects().filter((o) => isAlive(o) && o.object);
  if (objs.length === 0) return null;
  const all = combat.creatures().filter(isAlive);
  const foes = all.filter((o) => o.faction === 'enemy');
  if (foes.length === 0) return null;
  const friends = all.filter((o) => isFriendlySide(o));
  let best: { o: Creature; a: ActionDef; score: number } | undefined;
  for (const o of objs) {
    const info = o.object as NonNullable<Creature['object']>;
    const k = objectKind(info.kind);
    let score = 0;
    let ranged = false;
    if (info.cls === 'anchor') score = 60;
    else if (info.cls === 'hatching') score = 40;
    else if (info.cls === 'volatile') {
      const r = k?.burst?.radius ?? 1;
      const inBlast = (p: GridPos): boolean => chebyshev(p, o.pos) <= r;
      if (friends.some((f) => inBlast(f.pos))) continue;
      const hit = foes.filter((f) => inBlast(f.pos));
      const big = hit.some((f) => f.resources['_boss'] !== undefined || f.level >= 5);
      if (hit.length < 2 && !big) continue;
      score = 20 + 10 * hit.length;
      ranged = true;
    } else continue;
    // A keg is shot from outside its blast (never from beside it).
    if (ranged && chebyshev(c.pos, o.pos) <= (k?.burst?.radius ?? 1)) continue;
    const a = attacksOn(combat, c, o, ranged)[0];
    if (!a) continue;
    if (!best || score > best.score) best = { o, a, score };
  }
  if (best) return { type: 'action', actionId: best.a.id, targetId: best.o.id };
  // The hero walks up to an anchor when no foe is next to it (the boss is still where it was: this is a few steps, not a chase).
  if (c.id === 'player' && combat.turn.movementLeft > 0 && !combat.turn.actionUsed) {
    const anchor = objs.filter((o) => o.object?.cls === 'anchor').sort((x, y) => chebyshev(c.pos, x.pos) - chebyshev(c.pos, y.pos))[0];
    if (anchor && !foes.some((f) => chebyshev(f.pos, c.pos) <= 1)) {
      const melee = c.actions.find((a) => a.attack !== undefined && a.targeting.kind === 'creature' && a.targeting.melee && combat.canUse(a.id).ok);
      const reach = melee && melee.targeting.kind === 'creature' ? melee.targeting.range : 1;
      const cells = combat.reachable().filter((r) => chebyshev(r.pos, anchor.pos) <= reach && (r.pos.x !== anchor.pos.x || r.pos.y !== anchor.pos.y));
      const target = cells.sort((x, y) => x.cost - y.cost)[0];
      if (target && (target.pos.x !== c.pos.x || target.pos.y !== c.pos.y)) {
        const taken = (p: GridPos): boolean => combat.creatures().some((o) => isAlive(o) && o !== c && o.pos.x === p.x && o.pos.y === p.y);
        const path = nav.findPath(c.pos, target.pos, { blocked: taken, maxCost: combat.turn.movementLeft });
        if (path && path.length > 0) return { type: 'move', path };
      }
    }
  }
  return null;
}

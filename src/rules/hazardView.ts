import type { Command, CombatApi, Creature, NavGrid } from '../core/types';
import type { FloorHazards } from '../core/hazards';
import { hasFlag } from './util';

/** Oozes (slimes, puddings, jellies, cubes), fliers, hoverers, objects and anything immune to acid are not touched by green slime. */
export function slimeProof(c: Creature): boolean {
  return hasFlag(c, 'flying') || hasFlag(c, 'hover') || c.faction === 'object' || c.immunities.includes('acid') || /ooze|slime|pudding|jelly|cube/.test(c.defId);
}

/**
 * What a creature knows of the floor's hazards (src/core/hazards.ts) when it plans a turn. The monsters live there: they know every
 * cracked tile and every patch of thin ice. The hero's side (the hero bot and the companion) knows only what the hero has noticed
 * (passive Perception or Investigation against the notice DC). Glowing vents are plain to see for everyone.
 *
 * `hazardNav` is the nav grid a creature plans on: the same grid, but `hazards.fragileAt` hides what the creature does not know about,
 * so shoves and pushes it plans (`planPush`, `pushValue`) only use the tiles and ice it knows.
 */
export function hazardNav(nav: NavGrid, who: Creature): NavGrid {
  const hz = nav.hazards;
  if (!hz) return nav;
  // Green slime burns whoever steps into it: paths go around it when they can (a path through it is the fallback, never a dead end).
  const around = hz.list.some((h) => h.kind === 'slime') && !slimeProof(who);
  const slimeAware = (n: NavGrid): NavGrid =>
    !around
      ? n
      : {
          ...n,
          findPath: (from, to, opts) => n.findPath(from, to, { ...opts, blocked: (p) => (!(p.x === to.x && p.y === to.y) && hz.slimeAt(p) !== undefined) || (opts?.blocked ? opts.blocked(p) : false) }) ?? n.findPath(from, to, opts),
        };
  if (who.faction === 'enemy') return slimeAware(nav);
  const view = Object.create(hz) as FloorHazards;
  view.fragileAt = (p) => {
    const h = hz.at(p);
    return h && (h.kind === 'crack' || h.kind === 'thinIce') && hz.spotted.has(h.id) ? h.kind : null;
  };
  return slimeAware({ ...nav, hazards: view });
}

/**
 * Turn a command chosen by an AI or the bot into one that does not end on a cell the creature should not stand on (a vent about to
 * erupt, thin ice, a tile that would give way): the path is cut short, or the turn ends when nothing is left.
 */
export function trimMove(combat: CombatApi, cmd: Command): Command {
  if (cmd.type !== 'move' || !combat.unsafeCell) return cmd;
  const path = [...cmd.path];
  while (path.length > 0 && combat.unsafeCell(path[path.length - 1] as { x: number; y: number })) path.pop();
  if (path.length === cmd.path.length) return cmd;
  return path.length > 0 ? { ...cmd, path } : { type: 'endTurn' };
}

/**
 * A creature that starts (or is) in the zone of a glowing vent steps out of it before doing anything else: the nearest cell that is
 * safe, leaning toward the enemy so the turn is not wasted. Null when it is not in danger or cannot get out.
 */
export function evacuate(combat: CombatApi, nav: NavGrid): Command | null {
  const me = combat.creature(combat.activeId);
  if (!me || !combat.unsafeCell?.(me.pos) || combat.turn.movementLeft <= 0) return null;
  const foes = combat.creatures().filter((o) => !o.dead && o.hp > 0 && (o.faction === 'enemy') !== (me.faction === 'enemy'));
  const near = (p: { x: number; y: number }): number => foes.reduce((m, o) => Math.min(m, Math.max(Math.abs(o.pos.x - p.x), Math.abs(o.pos.y - p.y))), 99);
  let best: { pos: { x: number; y: number }; score: number } | undefined;
  for (const cell of combat.reachable()) {
    const score = cell.cost + near(cell.pos) * 0.6;
    if (!best || score < best.score) best = { pos: cell.pos, score };
  }
  if (!best) return null;
  const taken = (p: { x: number; y: number }): boolean => combat.creatures().some((o) => o.id !== me.id && !o.dead && (o.hp > 0 || o.downed !== undefined) && o.pos.x === p.x && o.pos.y === p.y);
  const path = nav.findPath(me.pos, best.pos, { blocked: taken, maxCost: combat.turn.movementLeft });
  return path && path.length > 0 ? { type: 'move', path } : null;
}

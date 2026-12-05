import type { ActionDef, CombatApi, Command, Creature, GridPos, NavGrid } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { archerRetreat } from './sim';
import { slotsLeft } from './slots';
import { isHardFight } from './spellPolicy';
import { areAllies, areHostile, chebyshev, isAlive } from './util';

/**
 * The scripted Warlock (the autoplay bot and the balance harness; called from `spellCommand`). Eldritch Blast every turn at the foe that matters
 * (Hex rides on it by itself: the first beam of the first turn casts it, a bonus action, and it moves to the next target when its target
 * dies), Fireball when it catches a group (three foes, or two with a boss or an elite among them) and no friend, and after the action
 * a step back out of reach (a caster keeps its distance). Pact slots are few: Hex and Fireball first, a Mirror Image or Armor of Agathys opener in a hard fight when a slot is left for the Hex.
 * Null: no Eldritch Blast target from here, so the shared logic walks the hero into range.
 */

const roleOf = (h: Creature): string | undefined => MONSTERS.find((m) => m.id === h.defId)?.role;
const isBig = (h: Creature): boolean => h.level >= 1 || h.resources['_boss'] !== undefined || roleOf(h) === 'boss' || roleOf(h) === 'elite';

/** The Fireball the hero should throw now, or null. */
function fireball(combat: CombatApi, c: Creature, hostiles: Creature[]): Command | null {
  const a: ActionDef | undefined = c.actions.find((x) => x.id === 'spell_fireball');
  if (!a || a.targeting.kind !== 'point' || !combat.canUse(a.id).ok) return null;
  let best: { p: GridPos; score: number } | undefined;
  for (const h of hostiles) {
    if (chebyshev(c.pos, h.pos) > a.targeting.range) continue;
    const cells = combat.areaCells(a.id, h.pos);
    const has = (o: Creature): boolean => cells.some((q) => q.x === o.pos.x && q.y === o.pos.y);
    // Never on the caster or a friend (the companion).
    if (has(c) || combat.creatures().some((o) => o !== c && isAlive(o) && areAllies(c, o) && has(o))) continue;
    const inside = hostiles.filter(has);
    const big = inside.some(isBig);
    if (inside.length < (big ? 2 : 3)) continue;
    const score = inside.reduce((s, o) => s + Math.min(o.hp, 28) + (isBig(o) ? 10 : 0), 0);
    if (!best || score > best.score) best = { p: h.pos, score };
  }
  return best ? { type: 'action', actionId: a.id, point: best.p } : null;
}

/**
 * A hard fight's opening ward, in its first two rounds, only with a Pact slot to spare after it (Hex needs one): Mirror Image (three images),
 * else Armor of Agathys (temporary hit points and cold damage on whoever hits you in melee).
 */
function opener(combat: CombatApi, c: Creature, hostiles: Creature[]): Command | null {
  if (combat.round > 2 || combat.ambushTurn || !isHardFight(hostiles) || slotsLeft(c.resources) < 2) return null;
  const mirror = c.actions.find((x) => x.id === 'spell_mirror_image');
  if (mirror && (c.resources['_mirror']?.current ?? 0) <= 0 && combat.canUse(mirror.id).ok) return { type: 'action', actionId: mirror.id };
  const agathys = c.actions.find((x) => x.id === 'spell_armor_of_agathys');
  if (agathys && !mirror && c.tempHp <= 0 && combat.canUse(agathys.id).ok) return agathys.targeting.kind === 'creature' ? { type: 'action', actionId: agathys.id, targetId: c.id } : { type: 'action', actionId: agathys.id };
  return null;
}

/**
 * The Eldritch Blast target: a boss or elite first, else the foe that is closest to falling (it stops hitting, and Dark One's Blessing and the
 * Hex move on), the nearest on a tie.
 */
function blastTarget(combat: CombatApi, c: Creature, eb: ActionDef): Creature | undefined {
  const targets = combat.validTargets(eb.id).map((id) => combat.creature(id)).filter((t): t is Creature => !!t && isAlive(t));
  if (targets.length === 0) return undefined;
  const rank = (t: Creature): number => (isBig(t) ? 1000 : 0) - t.hp - chebyshev(c.pos, t.pos) * 0.01;
  return [...targets].sort((x, y) => rank(y) - rank(x))[0];
}

export function warlockCommand(combat: CombatApi, c: Creature, nav?: NavGrid): Command | null {
  const eb = c.actions.find((a) => a.id === 'spell_eldritch_blast');
  if (!eb) return null;
  const hostiles = combat.creatures().filter((o) => isAlive(o) && areHostile(c, o));
  if (hostiles.length === 0) return null;
  const turn = combat.turn;
  if (turn.actionUsed) {
    // The turn's action is spent: back away from foes that are not yet on us, else stay put (walking into them gains nothing).
    const away = nav ? archerRetreat(combat, nav, c) : null;
    return away ?? { type: 'endTurn' };
  }
  const ball = fireball(combat, c, hostiles);
  if (ball) return ball;
  const ward = opener(combat, c, hostiles);
  if (ward) return ward;
  if (!combat.canUse(eb.id).ok) return null;
  const target = blastTarget(combat, c, eb);
  return target ? { type: 'action', actionId: eb.id, targetId: target.id } : null;
}

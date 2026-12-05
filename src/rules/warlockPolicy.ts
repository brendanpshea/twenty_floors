import type { ActionDef, CombatApi, Command, Creature, GridPos, NavGrid } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { archerRetreat } from './sim';
import { slotsLeft } from './slots';
import { isHardFight } from './spellPolicy';
import { formOpener } from './formPolicy';
import { controlCommand } from './controlPolicy';
import { concentratingOn, fxVal } from './spells';
import { averageDice } from './dice';
import { abilityMod } from './util';
import { areAllies, areHostile, chebyshev, hasFlag, isAlive } from './util';
import { FLIGHT, isAloft, meleeDominant, meleeOnlyThreat } from './flight';

/**
 * The scripted Warlock (the autoplay bot and the balance harness; called from `spellCommand`). Eldritch Blast every turn at the foe that matters
 * (Hex rides on it by itself: the first beam of the first turn casts it, a bonus action, and it moves to the next target when its target
 * dies), Fireball when it catches a group (three foes, or two with a boss or an elite among them) and no friend, and after the action
 * a step back out of reach (a caster keeps its distance). Pact slots are few: Hex and Fireball first, a Mirror Image or Armor of Agathys opener in a hard fight when a slot is left for the Hex.
 * Null: no Eldritch Blast target from here, so the shared logic walks the hero into range.
 */

const roleOf = (h: Creature): string | undefined => MONSTERS.find((m) => m.id === h.defId)?.role;
const isBig = (h: Creature): boolean => h.level >= 1 || h.resources['_boss'] !== undefined || roleOf(h) === 'boss' || roleOf(h) === 'elite';

/** What this turn's Eldritch Blast deals on average against the foe it is likeliest to hit (the damage a control spell must beat). */
function blastValue(combat: CombatApi, c: Creature, eb: ActionDef): number {
  const beams = parseInt(fxVal(eb, 'beams') ?? '1', 10);
  const per = averageDice(eb.damage?.[0]?.dice ?? '1d10') + Math.max(0, abilityMod(c.abilities.cha));
  const chance = Math.max(0, ...combat.validTargets(eb.id).map((id) => combat.hitChance(eb.id, id) ?? 0.6));
  return beams * per * (chance || 0.6);
}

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
  if (combat.round > 2 || combat.ambushTurn || !isHardFight(hostiles) || slotsLeft(c.resources) < (c.level >= 2 ? 2 : 1)) return null;
  const mirror = c.actions.find((x) => x.id === 'spell_mirror_image');
  if (mirror && (c.resources['_mirror']?.current ?? 0) <= 0 && combat.canUse(mirror.id).ok) return { type: 'action', actionId: mirror.id };
  const agathys = c.actions.find((x) => x.id === 'spell_armor_of_agathys');
  if (agathys && !mirror && c.tempHp <= 0 && combat.canUse(agathys.id).ok) return agathys.targeting.kind === 'creature' ? { type: 'action', actionId: agathys.id, targetId: c.id } : { type: 'action', actionId: agathys.id };
  return null;
}

/**
 * A damage spell from a spare Pact slot (they come back on a short rest, so a hero who rests keeps casting): Scorching Ray (more rays when
 * upcast) at the foe that matters, when the target is worth it (30+ hit points left, a boss or an elite) and a slot is left after it for
 * the Hex (always once the first round is over: the Hex is on by then).
 */
function burst(combat: CombatApi, c: Creature, hostiles: Creature[]): Command | null {
  const ray = c.actions.find((x) => x.id === 'spell_scorching_ray');
  if (!ray || ray.targeting.kind !== 'creature' || !combat.canUse(ray.id).ok) return null;
  if (slotsLeft(c.resources) < (combat.round <= 1 ? 2 : 1)) return null;
  const targets = combat.validTargets(ray.id).map((id) => combat.creature(id)).filter((t): t is Creature => !!t && isAlive(t) && areHostile(c, t) && !t.immunities.includes('fire'));
  const pick = targets.filter((t) => t.hp >= 30 || isBig(t)).sort((x, y) => y.hp - x.hp)[0];
  return pick ? { type: 'action', actionId: ray.id, targetId: pick.id } : null;
}

/**
 * The Eldritch Blast target: a boss or elite first, else the foe that is closest to falling (it stops hitting, and Dark One's Blessing and the
 * Hex move on), the nearest on a tie.
 */
function blastTarget(combat: CombatApi, c: Creature, eb: ActionDef): Creature | undefined {
  const all = combat.validTargets(eb.id).map((id) => combat.creature(id)).filter((t): t is Creature => !!t && isAlive(t));
  // A suggested foe walks away and hurting it would end the spell: only when nothing else is left.
  const targets = all.some((t) => t.resources['_suggested'] === undefined) ? all.filter((t) => t.resources['_suggested'] === undefined) : all;
  if (targets.length === 0) return undefined;
  // HOUSE RULE Binding Blast: a foe still walking up (not yet next to the Warlock, near enough to arrive) is worth a beam, its speed drops 10 ft
  // so it reaches the Warlock a turn later; a foe already adjacent gains nothing from the slow (it stays and hits).
  const binding = eb.effects?.includes('bindingBlastSlow') ?? false;
  const approaching = (t: Creature): number => (binding && chebyshev(c.pos, t.pos) > 1 && chebyshev(c.pos, t.pos) <= 8 ? 25 : 0);
  const rank = (t: Creature): number => (isBig(t) ? 1000 : 0) - t.hp - chebyshev(c.pos, t.pos) * 0.01 + approaching(t);
  return [...targets].sort((x, y) => rank(y) - rank(x))[0];
}

/**
 * No beam from here (no line of sight, or out of range): step to the nearest cell that sees a foe and is in range (the shared logic would walk the hero up to the foe). Standing next to a foe costs the Warlock nothing (HOUSE RULE Point-Blank Pact), so nothing is gained by keeping away.
 */
function stepToSight(combat: CombatApi, nav: NavGrid, c: Creature, hostiles: Creature[], range: number): Command | null {
  const turn = combat.turn;
  if (turn.movementLeft <= 0) return null;
  const occupied = (p: GridPos): boolean => combat.creatures().some((o) => isAlive(o) && o !== c && o.pos.x === p.x && o.pos.y === p.y);
  let best: { pos: GridPos; score: number } | undefined;
  for (const cell of combat.reachable()) {
    if (cell.cost === 0 || occupied(cell.pos)) continue;
    const seen = hostiles.filter((h) => chebyshev(cell.pos, h.pos) <= range && nav.hasLineOfSight(cell.pos, h.pos));
    if (seen.length === 0) continue;
    const nearest = Math.min(...hostiles.map((h) => chebyshev(cell.pos, h.pos)));
    const score = -cell.cost;
    if (!best || score > best.score) best = { pos: cell.pos, score };
  }
  if (!best) return null;
  const path = nav.findPath(c.pos, best.pos, { blocked: occupied, maxCost: turn.movementLeft });
  return path && path.length > 0 ? { type: 'move', path } : null;
}

/**
 * HOUSE RULE (flight, src/rules/flight.ts): with melee-only foes in the room the Warlock goes aloft (a free Take Off) and stays out of their reach, casting
 * Fly first in the early rounds of a fight with several of them when it holds nothing better in concentration (the Hex is dropped for it, a spirit is not).
 * It lands only when it has to (a low ceiling does that by itself). Null: nothing to do about flight this turn.
 */
function flightCommand(combat: CombatApi, c: Creature, hostiles: Creature[], nav?: NavGrid): Command | null {
  if (!FLIGHT.enabled || !FLIGHT.bot) return null;
  if (isAloft(c)) return null;
  // Only a hero that can rise: it flies already (boots, a potion, a spell still on) or has the Fly spell, a Pact slot and the concentration to cast it.
  const flies = hasFlag(c, 'hover');
  const fly0 = c.actions.find((a) => a.id === 'spell_fly');
  if (!flies && (!FLIGHT.castFly || !fly0 || slotsLeft(c.resources) < 1 || combat.round > 2 || !combat.canUse(fly0.id).ok)) return null;
  if (!flies && concentratingOn(c) !== null && !/hex/i.test(String(concentratingOn(c)))) return null;
  const here = nav?.lowCeilingAt?.(c.pos) === true;
  const melee = hostiles.filter(meleeOnlyThreat);
  if (!meleeDominant(hostiles)) return null;
  // Under a low ceiling (a doorway, a corridor): step into the room first, to the nearest cell with air above it.
  if (here && nav) {
    if (combat.turn.movementLeft <= 0) return null;
    const occupied = (p: GridPos): boolean => combat.creatures().some((o) => isAlive(o) && o !== c && o.pos.x === p.x && o.pos.y === p.y);
    const open = combat.reachable().filter((r) => r.cost > 0 && !occupied(r.pos) && !nav.lowCeilingAt?.(r.pos)).sort((a, b) => a.cost - b.cost)[0];
    if (!open) return null;
    const path = nav.findPath(c.pos, open.pos, { blocked: occupied, maxCost: combat.turn.movementLeft });
    return path && path.length > 0 ? { type: 'move', path } : null;
  }
  if (combat.canUse('take_off').ok) return { type: 'action', actionId: 'take_off' };
  // Not flying yet: the Fly spell (an action and a Pact slot, the concentration), early, against a group or a big melee foe.
  const fly = c.actions.find((a) => a.id === 'spell_fly');
  if (!FLIGHT.castFly || !fly || hasFlag(c, 'hover') || combat.turn.actionUsed || combat.round > 2 || !combat.canUse(fly.id).ok) return null;
  const held = concentratingOn(c);
  if (held !== null && !/hex/i.test(String(held))) return null;
  if (melee.length < (held !== null ? 3 : 2) && !melee.some(isBig)) return null;
  if (slotsLeft(c.resources) < 1) return null;
  return { type: 'action', actionId: fly.id };
}

/** Experiment knobs of the Bound Blade bot (the harness sets them from the environment; see src/balance/floorFit.shared.ts). */
export const BLADE_BOT = {
  /** 'brand': the Brand is the first bonus action of a fight (the Hex follows on the next turn); 'hex': the Hex rides on the first attack, the Brand follows. */
  first: 'brand' as 'brand' | 'hex',
  /** Brand only fights that are worth a use: a boss, an elite, a leveled foe, three or more foes, or this many hit points in the room. */
  minRoomHp: 40,
  /** Eldritch Blast when nothing can be reached in melee this turn (off: the shared logic always walks up). */
  blast: true,
};

/**
 * The Bound Blade Warlock (HOUSE RULE patron, src/data/boundBlade.ts): a melee fighter. Round one the Brand (a bonus action, a short-rest power) goes on the biggest threat
 * worth it; the Hex rides on the first attack with the bonus action when it is free (the Brand comes first in the default order), the shared logic closes in and strikes with the pact weapon (Extra Attack
 * from 5, Eldritch Smite by its rider policy: the engine spends the Pact slots on bosses, elites, crits and finishing blows). Eldritch Blast only when no foe can be reached in melee this turn.
 * Null: the shared melee logic plays the turn.
 */
function bladeCommand(combat: CombatApi, c: Creature, hostiles: Creature[], nav?: NavGrid): Command | null {
  const turn = combat.turn;
  if (turn.actionUsed) return null;
  const form = formOpener(combat, c);
  if (form) return form;
  const brand = c.actions.find((a) => a.id === 'brand');
  const worth = isHardFight(hostiles) || hostiles.reduce((n, h) => n + h.hp, 0) >= BLADE_BOT.minRoomHp;
  const hexFirst = BLADE_BOT.first === 'hex' && combat.round <= 1 && c.level >= 2;
  if (brand && !turn.bonusUsed && !hexFirst && c.resources['_brandOn'] === undefined && worth && combat.canUse(brand.id).ok) {
    const targets = combat.validTargets(brand.id).map((id) => combat.creature(id)).filter((t): t is Creature => !!t && isAlive(t) && areHostile(c, t));
    const pick = [...targets].sort((x, y) => (isBig(y) ? 1000 : 0) + y.hp - ((isBig(x) ? 1000 : 0) + x.hp))[0];
    if (pick) return { type: 'action', actionId: brand.id, targetId: pick.id };
  }
  // Out of reach this turn (nothing to hit with the pact weapon now, and no way to close the gap): Eldritch Blast, then the shared logic walks.
  const melee = c.actions.find((a) => a.id.startsWith('atk_') && a.targeting.kind === 'creature' && a.targeting.melee);
  const eb = c.actions.find((a) => a.id === 'spell_eldritch_blast');
  if (BLADE_BOT.blast && melee && eb && combat.validTargets(melee.id).length === 0 && combat.canUse(eb.id).ok) {
    const reach = melee.targeting.kind === 'creature' ? melee.targeting.range : 1;
    const nearest = Math.min(...hostiles.map((h) => chebyshev(c.pos, h.pos)));
    if (nearest - reach > turn.movementLeft || hostiles.every((h) => isAloft(h))) {
      const target = blastTarget(combat, c, eb);
      if (target) return { type: 'action', actionId: eb.id, targetId: target.id };
    }
  }
  void nav;
  return null;
}

export function warlockCommand(combat: CombatApi, c: Creature, nav?: NavGrid): Command | null {
  const eb = c.actions.find((a) => a.id === 'spell_eldritch_blast');
  if (!eb) return null;
  const hostiles = combat.creatures().filter((o) => isAlive(o) && areHostile(c, o));
  if (hostiles.length === 0) return null;
  if (hasFlag(c, 'boundBlade')) return bladeCommand(combat, c, hostiles, nav);
  const turn = combat.turn;
  const up = flightCommand(combat, c, hostiles, nav);
  if (up) return up;
  if (turn.actionUsed) {
    // The turn's action is spent. HOUSE RULE Point-Blank Pact: a foe next to the Warlock costs its spells nothing, so there is no reason to
    // keep away from them (it used to back off for the disadvantage); it stays put. (WL_KITE=1 brings the old retreat back, for measuring.)
    const away = nav && (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['WL_KITE'] ? archerRetreat(combat, nav, c) : null;
    return away ?? { type: 'endTurn' };
  }
  const form = formOpener(combat, c);
  if (form) return form;
  // Control first (Command, Hold Person / Hold Monster, Hypnotic Pattern, Fear): the foe that matters is taken out of the fight while the Pact slot still reaches its best.
  const held = concentratingOn(c);
  const ctl = controlCommand(combat, c, hostiles, blastValue(combat, c, eb), { hexIsHeld: held !== null });
  if (ctl) return ctl;
  const ball = fireball(combat, c, hostiles);
  if (ball) return ball;
  const ward = opener(combat, c, hostiles);
  if (ward) return ward;
  const rays = burst(combat, c, hostiles);
  if (rays) return rays;
  if (!combat.canUse(eb.id).ok) return null;
  const target = blastTarget(combat, c, eb);
  if (target) return { type: 'action', actionId: eb.id, targetId: target.id };
  const range = eb.targeting.kind === 'creature' ? (eb.targeting.longRange ?? eb.targeting.range) : 24;
  return nav ? stepToSight(combat, nav, c, hostiles, range) : null;
}

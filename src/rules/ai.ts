import { sparesDowned } from './sparing';
import type { ActionDef, CombatApi, Command, Creature, DamageType, GameEvent, GridPos, NavGrid } from '../core/types';
import { attacksLeft } from './combat';
import { COMMANDERS_STRIKE_ID, RECKLESS_ID } from './actions';
import { hasCondition, isIncapacitated } from './conditions';
import { averageDice } from './dice';
import { tacticCommand } from './tacticAi';
import { powerWordCommand, summonSpellCommand } from './castPolicy';
import { isHumanoid } from './monster';
import { creatureTactic, seeksSoftTarget } from './tactics';
import { exposedToPush } from './terrain';
import { trimMove } from './hazardView';
import { areAllies, areHostile, chebyshev, isAlive } from './util';
import { OBJECTIVES, RING_ID, TOPPLE_ID } from './objectives';
import { ESCAPES } from './escape';
import { isAloft, meleeBlocked } from './flight';

/** Hard cap on commands per AI turn; reaching it forces endTurn. (A level 20 hero: four attacks, two surges, moves, bonus actions.) */
export const MAX_AI_STEPS = 24;

const UTILITY_EFFECTS = ['dash', 'disengage', 'dodge', 'aggressive', 'actionSurge', 'surgeStep', 'breakFree', 'blink', 'reckless', 'commandersStrike', 'rage', 'inspire'];
/** Effects that begin with one of these are utilities too (Hunter's Mark: `monsterMark:1d6`). */
const isMarkAction = (a: ActionDef): boolean => a.effects?.some((e) => e.startsWith('monsterMark:')) === true;
/** Score given to landing a condition, in "expected damage" units. */
export const CONTROL_VALUE = 4;
export const KILL_BONUS = 20;

/** Multiplier of a damage type against a target: 0 immune, 0.5 resistant, 2 vulnerable. */
export function typeFactor(t: Pick<Creature, 'immunities' | 'resistances' | 'vulnerabilities'>, type: DamageType): number {
  if (t.immunities.includes(type)) return 0;
  let f = 1;
  if (t.resistances.includes(type)) f *= 0.5;
  if (t.vulnerabilities.includes(type)) f *= 2;
  return f;
}

/** Expected damage of an action's dice against a target, with resistances and immunities applied. */
export function damageAgainst(a: ActionDef, t: Pick<Creature, 'immunities' | 'resistances' | 'vulnerabilities'>): number {
  return (a.damage ?? []).reduce((s, p) => s + averageDice(p.dice) * typeFactor(t, p.type), 0);
}

/** Deterministic pseudo-random in [0, 1) from a string and a number, so attention can split without an Rng. */
export function jitter(key: string, n: number): number {
  let h = 2166136261 ^ n;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

/**
 * How much a monster wants to hit this target compared with another of equal worth: the hero draws somewhat
 * more attention than an ally, and a deterministic per-round wobble lets the ally be picked now and then.
 */
/** Monster targeting knobs (mutable so the balance harness can try variants). */
export const AI_TUNING = {
  /** Weight of the hero for monsters that pick the soft target (archers, casters, assassins, sharp minds). */
  heroAttention: 2.6,
  /** Weight of the hero for the rest, which hit whoever is within reach (the hero's armor is usually better than an ally's, so it keeps a small lift). */
  heroAttentionPlain: 1.3,
  /** HOUSE RULE (Guardian): the weight of a guardian next to a plain attacker. */
  guardian: 3,
};

function attention(combat: CombatApi, c: Creature, t: Creature): number {
  if (c.faction !== 'enemy') return 1;
  const soft = seeksSoftTarget(c);
  // The hero's armor is usually better than an ally's, so raw expected damage already favours the ally: the weight corrects for that.
  let base = t.faction === 'player' ? (soft ? AI_TUNING.heroAttention : AI_TUNING.heroAttentionPlain) : 1;
  // HOUSE RULE (Guardian): a plain attacker next to a guardian (a stout summon or companion) favours it over the others in reach.
  if (!soft && t.traits.includes('guardian') && chebyshev(c.pos, t.pos) <= 1) base *= AI_TUNING.guardian;
  return base * (0.5 + jitter(`${c.id}>${t.id}`, combat.round));
}

export function isOffense(a: ActionDef, cost: ActionDef['cost'] = 'action'): boolean {
  if (a.cost !== cost) return false;
  // Spells are chosen by the hero policy (spellPolicy.ts), never by the generic AI.
  if (a.effects?.includes('spell')) return false;
  if (a.effects?.some((e) => UTILITY_EFFECTS.includes(e)) || isMarkAction(a)) return false;
  if (a.targeting.kind === 'self' && !a.multiattack) return false;
  if (a.targeting.kind === 'creature' && a.targeting.friendly) return false;
  return !!(a.attack || a.save || a.multiattack || a.damage?.length || a.applies);
}

/** Turn-denying: Command (Grovel) and anything that applies paralyzed, stunned, incapacitated or unconscious. */
export function denialAction(a: ActionDef): boolean {
  const c = a.applies?.condition;
  return a.id === 'command' || a.effects?.includes('command') === true || c === 'paralyzed' || c === 'stunned' || c === 'incapacitated' || c === 'unconscious';
}

/**
 * HOUSE RULE (solo balance, turn denial): a monster does not use a turn-denying action on the same target on two
 * turns in a row (the first success already costs the hero a turn; the second is not allowed to chain).
 */
const lastDenial = new WeakMap<CombatApi, Map<string, { targetId: string; round: number }>>();
export function denialBlocked(combat: CombatApi, c: Creature, a: ActionDef, targetId: string): boolean {
  if (!denialAction(a)) return false;
  const last = lastDenial.get(combat)?.get(c.id + ':' + a.id);
  return !!last && last.targetId === targetId && last.round >= combat.round - 1;
}
function noteDenial(combat: CombatApi, c: Creature, cmd: Command): void {
  if (cmd.type !== 'action' || !cmd.targetId) return;
  const a = c.actions.find((x) => x.id === cmd.actionId);
  if (!a || !denialAction(a)) return;
  let m = lastDenial.get(combat);
  if (!m) lastDenial.set(combat, (m = new Map()));
  m.set(c.id + ':' + a.id, { targetId: cmd.targetId, round: combat.round });
}

function firstSub(c: Creature, a: ActionDef): ActionDef | undefined {
  for (const id of a.multiattack ?? []) {
    const s = c.actions.find((x) => x.id === id);
    if (s) return s;
  }
  return undefined;
}

export function isMeleeOption(c: Creature, a: ActionDef): boolean {
  const d = a.multiattack ? firstSub(c, a) : a;
  return !!d && d.targeting.kind === 'creature' && d.targeting.melee;
}

export function isRangedOption(c: Creature, a: ActionDef): boolean {
  const d = a.multiattack ? firstSub(c, a) : a;
  return !!d && d.targeting.kind === 'creature' && !d.targeting.melee;
}

/** Distance from which an action can be used, for approach planning (normal range for ranged attacks). */
export function reachOf(c: Creature, a: ActionDef): number {
  const d = a.multiattack ? firstSub(c, a) : a;
  if (!d) return 0;
  if (d.targeting.kind === 'creature') return d.targeting.range;
  if (d.targeting.kind === 'point') return d.targeting.range === 0 ? d.targeting.area.size : d.targeting.range;
  return 0;
}

function singleValue(combat: CombatApi, a: ActionDef, target: Creature): number {
  const chance = combat.hitChance(a.id, target.id) ?? 1;
  const dmg = damageAgainst(a, target);
  let v: number;
  if (a.attack) v = dmg * chance;
  else if (a.save) v = dmg * (chance + (a.save.halfOnSave ? (1 - chance) * 0.5 : 0));
  else v = dmg;
  if (a.applies && !target.conditionImmunities.includes(a.applies.condition) && !hasCondition(target, a.applies.condition)) {
    let control = CONTROL_VALUE;
    // Control that allies can exploit (prone, restrained, paralyzed, stunned) is worth more with allies at the target.
    if (['prone', 'restrained', 'paralyzed', 'stunned', 'incapacitated'].includes(a.applies.condition)) {
      const me = combat.creature(combat.activeId);
      const near = me ? combat.creatures().filter((o) => isAlive(o) && o !== me && areAllies(me, o) && chebyshev(o.pos, target.pos) <= 1).length : 0;
      control += 3 * near + (a.applies.condition === 'paralyzed' || a.applies.condition === 'stunned' ? 6 : 0);
    }
    // A condition that turns into a worse one when its save fails (restrained, then petrified) is a turn-ending threat.
    if (a.applies.thenOnFail) control += CONTROL_VALUE * 4;
    v += control * (a.attack || a.save ? chance : 1);
  }
  for (const e of a.alsoApplies ?? []) {
    if (!target.conditionImmunities.includes(e.condition) && !hasCondition(target, e.condition)) v += CONTROL_VALUE * (a.attack || a.save ? chance : 1);
  }
  return v;
}

export function valueOf(combat: CombatApi, c: Creature, a: ActionDef, target: Creature): number {
  let v = 0;
  if (a.multiattack) {
    for (const id of a.multiattack) {
      const s = c.actions.find((x) => x.id === id);
      if (s) v += singleValue(combat, s, target);
    }
  } else {
    v = singleValue(combat, a, target);
  }
  if (v >= target.hp) v += KILL_BONUS;
  // A boss bound to anchors (soul jars) wants whoever is breaking them: a creature next to one of its anchors is worth more to hit.
  if (c.faction === 'enemy' && c.resources['_boss'] !== undefined && combat.objects().some((o) => o.object?.cls === 'anchor' && o.object.bossId === c.defId && isAlive(o) && chebyshev(o.pos, target.pos) <= 1)) v *= 1.3;
  return v;
}

export function pointOk(nav: NavGrid, c: Creature, a: ActionDef, p: GridPos): boolean {
  if (a.targeting.kind !== 'point') return false;
  if (a.targeting.range === 0) return true;
  const d = chebyshev(c.pos, p);
  return d <= a.targeting.range && (d <= 1 || nav.hasLineOfSight(c.pos, p));
}

/** Vanish: the cell a monster that lost track of the hero last knew it at, or undefined while it tracks the hero. */
export function lastKnown(combat: CombatApi, c: Creature): GridPos | undefined {
  return c.faction === 'enemy' ? combat.lostTrack().find((l) => l.id === c.id)?.cell : undefined;
}

export interface Choice {
  actionId: string;
  targetId?: string;
  point?: GridPos;
  score: number;
  recharge: boolean;
  melee: boolean;
}

export function bestChoices(combat: CombatApi, nav: NavGrid, c: Creature, hostiles: Creature[], cost: ActionDef['cost'] = 'action'): Choice[] {
  const out: Choice[] = [];
  for (const a of c.actions) {
    if (!isOffense(a, cost) || !combat.canUse(a.id).ok) continue;
    const recharge = a.recharge !== undefined;
    const melee = isMeleeOption(c, a);
    if (a.targeting.kind === 'point') {
      // A cone or line from the creature itself is aimed at an enemy (it used to be aimed at its own cell, where it catches no one); every monster.
      const aimed = a.targeting.range === 0 && a.targeting.area.shape !== 'sphere';
      const candidates: GridPos[] = aimed ? hostiles.map((h) => h.pos) : a.targeting.range === 0 ? [c.pos] : [...hostiles.map((h) => h.pos), ...(lastKnown(combat, c) ? [lastKnown(combat, c) as GridPos] : [])];
      let best: Choice | undefined;
      for (const p of candidates) {
        if (!pointOk(nav, c, a, p)) continue;
        let score = 0;
        const cells = combat.areaCells(a.id, p);
        for (const o of combat.creatures()) {
          if (!isAlive(o) || (a.targeting.range === 0 && o === c)) continue;
          // Vanish: an enemy that lost track of the hero aims at where it believes the hero is (the last known cell), not where it is.
          const seen = o.id === 'player' ? (lastKnown(combat, c) ?? o.pos) : o.pos;
          if (!cells.some((q) => q.x === seen.x && q.y === seen.y)) continue;
          const v = valueOf(combat, c, a, o);
          score += areHostile(c, o) ? v : -v;
        }
        // An area that catches two or more enemies beats a single strike; limited-use spells are spent while they are fresh.
        if (cells.length > 0 && combat.creatures().filter((o) => isAlive(o) && areHostile(c, o) && cells.some((q) => q.x === o.pos.x && q.y === o.pos.y)).length >= 2) score *= 1.3;
        if (a.uses && (c.resources[a.uses.resource]?.current ?? 0) > 0) score *= 1.6;
        if (score > 0 && (!best || score > best.score)) best = { actionId: a.id, point: p, score, recharge, melee };
      }
      if (best) out.push(best);
      continue;
    }
    let best: Choice | undefined;
    for (const id of combat.validTargets(a.id)) {
      const t = combat.creature(id);
      if (!t) continue;
      if (denialBlocked(combat, c, a, id)) continue;
      let score = valueOf(combat, c, a, t) * attention(combat, c, t) + (t.id === 'player' ? 0.01 : 0);
      if (a.uses && (c.resources[a.uses.resource]?.current ?? 0) > 0) score *= 1.6;
      // A fight objective (src/rules/objectives.ts): the hero's side goes for the chanter and the runner first.
      if (c.faction !== 'enemy' && combat.objective?.priorityIds.includes(id)) score *= OBJECTIVES.botPriority;
      // An escape (src/rules/escape.ts): a caster about to step through its door is finished first, before it takes the key away.
      if (c.faction !== 'enemy' && ESCAPES.enabled && t.faction === 'enemy' && (t.resources['dimensionDoor']?.current ?? 0) > 0 && t.hp < t.maxHp * (ESCAPES.keyholder.hpFraction + 0.2)) score *= ESCAPES.botPriority;
      if (!best || score > best.score) best = { actionId: a.id, targetId: id, score, recharge, melee };
    }
    if (best) out.push(best);
  }
  return out;
}

/**
 * No walkable way to a target (it stands across a chasm or behind water): step to the reachable cell nearest to it in a straight line,
 * so the monster still closes in, takes the sight lines it can, and does not stand idle until the turn cap.
 */
function closestApproach(combat: CombatApi, nav: NavGrid, c: Creature, target: GridPos, occupied: (p: GridPos) => boolean): Command | undefined {
  let best: { pos: GridPos; d: number; cost: number } | undefined;
  const here = chebyshev(c.pos, target);
  for (const cell of combat.reachable()) {
    if (occupied(cell.pos) || nav.hazardAt(cell.pos) !== 'none') continue;
    const d = chebyshev(cell.pos, target);
    if (d >= here) continue;
    if (!best || d < best.d || (d === best.d && cell.cost < best.cost)) best = { pos: cell.pos, d, cost: cell.cost };
  }
  if (!best) return undefined;
  const path = nav.findPath(c.pos, best.pos, { blocked: occupied, maxCost: combat.turn.movementLeft });
  return path && path.length > 0 ? { type: 'move', path } : undefined;
}

/** Per fight: the cell each searching monster claimed this round, so that several fan out instead of piling on one spot. */
const searchClaims = new WeakMap<object, { round: number; cells: Map<string, GridPos> }>();

/**
 * Searching for a hidden hero (Vanish): the hero is in a cell no enemy sees, within a few moves of where it was last known. A
 * monster walks toward the nearest such cell no fellow searcher has claimed (ranged ones only until they have a line to it), and
 * sees the hero when it gets sight of it. Returns undefined when there is nowhere left to look.
 */
export function searchMove(combat: CombatApi, nav: NavGrid, c: Creature, known: GridPos, occupied: (p: GridPos) => boolean): Command | undefined {
  let claims = searchClaims.get(combat);
  if (!claims || claims.round !== combat.round) searchClaims.set(combat, (claims = { round: combat.round, cells: new Map() }));
  const unseen = (p: GridPos): boolean => combat.creatures().every((o) => !(isAlive(o) && o.faction === 'enemy') || (chebyshev(o.pos, p) > 1 && !nav.hasLineOfSight(o.pos, p)));
  const ranged = c.actions.some((a) => isOffense(a) && isRangedOption(c, a) && reachOf(c, a) >= 4) && !c.actions.some((a) => isOffense(a) && isMeleeOption(c, a) && prefersMelee(c, [a]));
  for (const radius of [8, 14, 30]) {
    const cands: { p: GridPos; d: number }[] = [];
    for (let y = Math.max(0, known.y - radius); y <= Math.min(nav.height - 1, known.y + radius); y++) {
      for (let x = Math.max(0, known.x - radius); x <= Math.min(nav.width - 1, known.x + radius); x++) {
        const p = { x, y };
        if (!nav.isWalkable(p) || occupied(p) || !unseen(p)) continue;
        cands.push({ p, d: chebyshev(c.pos, p) });
      }
    }
    if (cands.length === 0) continue;
    cands.sort((a, b) => a.d - b.d);
    const mine = [...claims.cells.values()];
    const free = cands.filter((x) => mine.every((m) => chebyshev(m, x.p) > 2));
    for (const { p } of (free.length > 0 ? free : cands).slice(0, 8)) {
      const raw = nav.findPath(c.pos, p, { blocked: (q) => !(q.x === p.x && q.y === p.y) && occupied(q) });
      if (!raw || raw.length === 0) continue;
      let path = raw;
      if (ranged) {
        const reach = Math.max(...c.actions.filter((a) => isOffense(a)).map((a) => reachOf(c, a)));
        const stop = raw.findIndex((q) => chebyshev(q, p) <= reach && nav.hasLineOfSight(q, p));
        if (stop >= 0) path = raw.slice(0, stop + 1);
      }
      const walk = pathPrefix(nav, c.pos, path, combat.turn.movementLeft, occupied);
      if (walk.length === 0) continue;
      claims.cells.set(c.id, p);
      return { type: 'move', path: walk };
    }
  }
  return undefined;
}

const turn0 = (combat: CombatApi): number => combat.turn.movementLeft;

/** What an opportunity attack counts for when a monster weighs a way to its target (in cells of walking). */
const OA_COST = 3;

/**
 * Opportunity attacks a walk provokes: the foes (other than the one walked to) that have the walker in reach at the start of a step
 * and do not at its end (leaving reach, SRD 5.2 "Opportunity Attacks"). Foes that cannot react (incapacitated) or that have no melee attack do not count.
 */
export function provokedBy(hostiles: Creature[], from: GridPos, path: GridPos[], goal?: Creature): number {
  const reactors = hostiles.filter((h) => h !== goal && !isIncapacitated(h) && h.actions.some((a) => a.attack && a.targeting.kind === 'creature' && a.targeting.melee));
  let n = 0;
  let cur = from;
  for (const p of path) {
    for (const h of reactors) if (chebyshev(cur, h.pos) <= 1 && chebyshev(p, h.pos) > 1) n += 1;
    cur = p;
  }
  return n;
}

function pathPrefix(nav: NavGrid, from: GridPos, path: GridPos[], budget: number, occupied: (p: GridPos) => boolean): GridPos[] {
  const out: GridPos[] = [];
  let cost = 0;
  let cur = from;
  for (const p of path) {
    const sc = nav.stepCost(cur, p);
    if (!Number.isFinite(sc) || cost + sc > budget + 1e-9 || occupied(p)) break;
    cost += sc;
    out.push(p);
    cur = p;
  }
  return out;
}

function pathCost(nav: NavGrid, from: GridPos, path: GridPos[]): number {
  let cost = 0;
  let cur = from;
  for (const p of path) {
    cost += nav.stepCost(cur, p);
    cur = p;
  }
  return cost;
}

/** Choose the next command for the active creature. Always returns something executable. */
export function chooseCommand(combat: CombatApi, nav: NavGrid): Command {
  const cmd = chooseCommandInner(combat, nav);
  const c = combat.creature(combat.activeId);
  if (c) noteDenial(combat, c, cmd);
  return cmd;
}

function chooseCommandInner(combat: CombatApi, nav: NavGrid): Command {
  const c = combat.creature(combat.activeId);
  const end: Command = { type: 'endTurn' };
  if (!c || combat.isOver || !isAlive(c)) return end;
  const turn = combat.turn;
  const known = lastKnown(combat, c);
  // Vanish: a monster that lost track of the hero sees only the other hostile creatures (the companion).
  // HOUSE RULE (Downed, not dead): while a companion stands, monsters leave the downed hero alone and turn on the companion.
  const sparing = sparesDowned(c, combat.creatures(), nav);
  let hostiles = combat.creatures().filter((o) => isAlive(o) && areHostile(c, o) && !(known && o.id === 'player') && !(sparing && o.downed));
  const occupiedByOther = (p: GridPos): boolean =>
    combat.creatures().some((o) => isAlive(o) && o !== c && o.pos.x === p.x && o.pos.y === p.y);
  if (known) {
    // It fights a visible target within reach of its move and attack; otherwise it walks toward where it last saw the hero.
    const reach = Math.max(1, ...c.actions.filter((a) => isOffense(a)).map((a) => reachOf(c, a)));
    const near = hostiles.filter((h) => chebyshev(c.pos, h.pos) <= turn0(combat) + reach);
    if (near.length > 0) hostiles = near;
    else {
      // An area it can aim at the last known cell comes first.
      if (!turn.actionUsed) {
        const area = bestChoices(combat, nav, c, []).filter((x) => x.point !== undefined).sort((a, b) => b.score - a.score)[0];
        if (area) return { type: 'action', actionId: area.actionId, point: area.point as GridPos };
      }
      if (turn0(combat) <= 0) return end;
      // Not there yet: walk to where it last knew the hero. There: search the cover the hero could be behind.
      if (!(c.pos.x === known.x && c.pos.y === known.y)) {
        const raw = nav.findPath(c.pos, known, { blocked: (p) => !(p.x === known.x && p.y === known.y) && occupiedByOther(p) });
        if (raw && raw.length > 0) {
          const walk = pathPrefix(nav, c.pos, raw, combat.turn.movementLeft, occupiedByOther);
          if (walk.length > 0) return { type: 'move', path: walk };
        }
      }
      return searchMove(combat, nav, c, known, occupiedByOther) ?? closestApproach(combat, nav, c, known, occupiedByOther) ?? end;
    }
  }
  // HOUSE RULE (flight, src/rules/flight.ts): a grounded melee-only creature cannot touch an aloft foe: it turns on the foes it can reach (the companion,
  // a summon, a hero on the ground), and when only aloft ones are left it closes in and waits (the hero's spells and arrows are the fight).
  if (c.faction === 'enemy' && hostiles.some((h) => isAloft(h))) {
    const melee = c.actions.filter((a) => isOffense(a));
    if (melee.length > 0 && melee.every((a) => isMeleeOption(c, a))) {
      const reach = Math.max(1, ...melee.map((a) => reachOf(c, a)));
      const can = hostiles.filter((h) => !meleeBlocked(c, h, reach));
      if (can.length > 0) hostiles = can;
    }
  }
  if (hostiles.length === 0) return end;
  // A fight objective: the runner runs for its gong; the hero's side knocks over a ritual's focus when that beats hitting, and heads for the chanter or runner.
  const run = runnerCommand(combat, nav, c, occupiedByOther);
  if (run) return run;
  if (c.faction !== 'enemy') {
    const topple = toppleCommand(combat, c);
    if (topple) return topple;
    const pri = priorityHostiles(combat, c, hostiles);
    if (pri.length > 0) hostiles = pri;
  }
  // Escape (src/rules/escape.ts): the key-holder caster below its fraction of hit points steps through Dimension Door or Teleport.
  if (c.faction === 'enemy' && !turn.actionUsed) {
    const door = c.actions.find((a) => a.id === 'dimension_door');
    if (door && ESCAPES.enabled && ESCAPES.keyholder.enabled && c.hp < c.maxHp * ESCAPES.keyholder.hpFraction && combat.canUse(door.id).ok) return { type: 'action', actionId: door.id };
  }
  // Boss kit tricks (src/rules/bossKits.ts) are opened with as soon as they can be used, before the role logic.
  const kit = kitCommand(combat, nav, c, hostiles);
  if (kit) return kit;
  const aid = summonAidCommand(combat, c);
  if (aid) return aid;
  // Monster casters given a summon spell (Call ... Spirit) or a Power Word (src/data/monsterSpells.ts; none are attached to a stock monster yet).
  if (c.faction === 'enemy' && !turn.actionUsed) {
    const word = powerWordCommand(combat, c, hostiles);
    if (word) return word;
    const spirit = summonSpellCommand(combat, c, hostiles);
    if (spirit) return spirit;
  }
  const adjacent = hostiles.some((h) => chebyshev(c.pos, h.pos) <= 1);
  const options = c.actions.filter((a) => isOffense(a));
  const rangedOptions = options.filter((a) => isRangedOption(c, a) && combat.canUse(a.id).ok);
  // Extra Attack: attacks left in the current Attack action can be made (and moved between) after the action is used.
  const extra = attacksLeft(combat) > 0 && turn.actionUsed;

  // Commander's Strike (Battle Master) and Reckless Attack (Barbarian) come before the attacks they change.
  if (c.faction === 'enemy') {
    const ordered = commanderCommand(combat, c, hostiles);
    if (ordered) return ordered;
    if (shouldGoReckless(combat, c, hostiles)) return { type: 'action', actionId: RECKLESS_ID };
  }

  // Misty Step (MonsterDef.features.mistyStep): a caster with a foe in melee reach teleports to a cell out of reach with a line of sight to cast from.
  if (c.faction === 'enemy' && !turn.bonusUsed && !turn.actionUsed && adjacent) {
    const step = mistyStepCommand(combat, nav, c, hostiles, occupiedByOther);
    if (step) return step;
  }

  // Bonus actions of monsters (a heal, a gaze, a spiritual weapon): used when sensible, before the main action.
  if (c.faction === 'enemy' && !turn.bonusUsed) {
    const special = specialBonusCommand(combat, nav, c, hostiles);
    if (special) return special;
    const bonus = bonusCommand(combat, nav, c, hostiles);
    if (bonus) return bonus;
  }

  // An action-cost heal (Healing Word and the like) for a friend below half health, before attacking.
  if (c.faction === 'enemy' && !turn.actionUsed) {
    for (const a of c.actions) {
      if (a.cost !== 'action' || !a.heal || a.damage || !combat.canUse(a.id).ok || a.targeting.kind === 'point') continue;
      if (a.targeting.kind === 'self') {
        if (c.hp <= c.maxHp * 0.4) return { type: 'action', actionId: a.id };
      } else if (a.targeting.kind === 'creature') {
        const t = combat.validTargets(a.id).map((id) => combat.creature(id) as Creature).filter((o) => o.hp <= o.maxHp * 0.4).sort((x, y) => x.hp / x.maxHp - y.hp / y.maxHp)[0];
        if (t) return { type: 'action', actionId: a.id, targetId: t.id };
      }
    }
  }

  // A recharging area (a breath weapon) that is ready is spent at once, before any role walks or fights: the SRD has monsters breathe
  // whenever it has recharged. Held back only when it is worth under half of what the monster's other attacks do from here.
  if (c.faction === 'enemy' && !turn.actionUsed && creatureTactic(c) !== 'controller') {
    const picks = bestChoices(combat, nav, c, hostiles);
    const breath = picks.filter((x) => x.recharge && x.point !== undefined).sort((a, b) => b.score - a.score)[0];
    const other = Math.max(0, ...picks.filter((x) => !(x.recharge && x.point !== undefined)).map((x) => x.score));
    if (breath && breath.score >= other * 0.5) return { type: 'action', actionId: breath.actionId, point: breath.point as GridPos };
  }

  // Roles: brute, archer, caster, skirmisher, leader, lurker, guard (tacticAi.ts) decide first; null lets the generic logic act.
  if (c.faction === 'enemy') {
    const roleCmd = tacticCommand(combat, nav, c, hostiles);
    if (roleCmd) return roleCmd;
  }

  // Hit and run: a creature with Nimble Escape and a ranged attack backs off and shoots.
  if (c.traits.includes('nimbleEscape') && adjacent && rangedOptions.length > 0) {
    const retreat = retreatCell(combat, nav, c, hostiles, rangedOptions);
    if (retreat) {
      if (!hasCondition(c, 'disengaged') && combat.canUse('disengage').ok) return { type: 'action', actionId: 'disengage' };
      if (hasCondition(c, 'disengaged')) {
        const path = nav.findPath(c.pos, retreat, { blocked: occupiedByOther, maxCost: turn.movementLeft });
        if (path && path.length > 0) return { type: 'move', path };
      }
    }
  }

  const meleeOptions = options.filter((a) => isMeleeOption(c, a));
  // A spell or area that beats the best melee routine by a clear margin (an area catching two enemies, a fresh limited-use
  // spell, a control effect) is used from where the creature stands instead of first walking up to hit.
  if (c.faction === 'enemy' && (!turn.actionUsed || extra) && !adjacent && options.some((a) => !isMeleeOption(c, a))) {
    const picks = bestChoices(combat, nav, c, hostiles);
    const meleeBest = Math.max(0, ...picks.filter((x) => x.melee).map((x) => x.score));
    const special = picks.filter((x) => !x.melee && x.score > meleeBest * 1.25 && (x.point !== undefined || c.actions.find((a) => a.id === x.actionId)?.uses !== undefined || c.actions.find((a) => a.id === x.actionId)?.applies !== undefined));
    if (special.length > 0) {
      const pick = special.reduce((a, b) => (b.score > a.score ? b : a));
      const out: Command = { type: 'action', actionId: pick.actionId };
      if (pick.targetId !== undefined) out.targetId = pick.targetId;
      if (pick.point !== undefined) out.point = pick.point;
      return out;
    }
  }
  const meleeFirst = prefersMelee(c, options);
  // Melee-minded creatures walk up to their target rather than trading ranged shots at distance.
  if ((!turn.actionUsed || extra) && meleeFirst && !adjacent && meleeOptions.length > 0) {
    const cmd = cellMove(combat, nav, c, hostiles, meleeOptions.filter((a) => combat.canUse(a.id).ok), occupiedByOther);
    if (cmd) return cmd;
  }

  // Attack from where we stand.
  if (!turn.actionUsed || extra) {
    const all = bestChoices(combat, nav, c, hostiles);
    const rech = all.filter((x) => x.recharge);
    let choices = rech.length > 0 ? rech : all;
    // Adjacent: fight in melee, unless nothing melee can hurt anything (immunities): then a ranged or thrown attack of another type.
    if (rech.length === 0 && adjacent && choices.some((x) => x.melee && x.score > 0)) {
      const meleeBest = Math.max(...choices.filter((x) => x.melee).map((x) => x.score));
      // Even next to an enemy, an area or limited-use spell worth clearly more than the melee routine is cast.
      choices = choices.filter((x) => x.melee || (c.faction === 'enemy' && x.point !== undefined && x.score > meleeBest * 1.4));
    }
    if (choices.length > 0) {
      const pool = choices;
      const pick = pool.reduce((a, b) => (b.score > a.score ? b : a));
      const closer = closeToNormalRange(combat, nav, c, pick, occupiedByOther);
      if (closer) return closer;
      const cmd: Command = { type: 'action', actionId: pick.actionId };
      if (pick.targetId !== undefined) cmd.targetId = pick.targetId;
      if (pick.point !== undefined) cmd.point = pick.point;
      return cmd;
    }
  }

  // Move: only before attacking, or after a dash granted extra movement.
  const mayMove = !turn.actionUsed || extra || turn.movementLeft > c.speed || (meleeFirst && !adjacent);
  if (!mayMove || turn.movementLeft <= 0) return end;
  const usable = options.filter((a) => combat.canUse(a.id).ok || turn.actionUsed);
  if (usable.length === 0) return end;

  const cellCmd = cellMove(combat, nav, c, hostiles, meleeFirst && meleeOptions.length > 0 ? meleeOptions : usable, occupiedByOther);
  if (cellCmd) return cellCmd;

  // Close the distance toward the nearest reachable enemy.
  let best: { path: GridPos[]; cost: number; rank: number } | undefined;
  for (const h of hostiles) {
    const raw = nav.findPath(c.pos, h.pos, {
      blocked: (p) => !(p.x === h.pos.x && p.y === h.pos.y) && occupiedByOther(p),
    });
    if (!raw || raw.length === 0) continue;
    const path = raw.slice(0, -1);
    const cost = pathCost(nav, c.pos, path);
    // Monsters that pick the soft target lean toward the hero: an ally has to be clearly closer to be chased instead. The rest walk
    // to the nearest foe, and a way that leaves a foe's reach on the road (an opportunity attack) is worth less.
    const soft = c.faction === 'enemy' && seeksSoftTarget(c);
    const rank = (soft && h.faction !== 'player' ? cost * 1.25 + 1 : cost) + (c.faction === 'enemy' ? OA_COST * provokedBy(hostiles, c.pos, path, h) : 0);
    if (!best || rank < best.rank) best = { path, cost, rank };
  }
  if (!best || best.path.length === 0) {
    // No way to any enemy on foot: close in as far as the ground allows (a hero on a ledge across a chasm).
    const nearest = hostiles.reduce<Creature | undefined>((b, h) => (!b || chebyshev(c.pos, h.pos) < chebyshev(c.pos, b.pos) ? h : b), undefined);
    return (best === undefined && nearest ? closestApproach(combat, nav, c, nearest.pos, occupiedByOther) : undefined) ?? end;
  }

  if (!turn.actionUsed && best.cost > turn.movementLeft) {
    if (combat.canUse('aggressive').ok) return { type: 'action', actionId: 'aggressive' };
    if (combat.canUse('dash').ok) return { type: 'action', actionId: 'dash' };
  }
  const walk = pathPrefix(nav, c.pos, best.path, turn.movementLeft, occupiedByOther);
  if (walk.length === 0) return end;
  return { type: 'move', path: walk };
}

/** The alarm's runner (or each lookout) Dashes for the gong (or the next room), and rings it (an action) when it started its turn next to it. Null for everyone else. */
function runnerCommand(combat: CombatApi, nav: NavGrid, c: Creature, occupied: (p: GridPos) => boolean): Command | null {
  const o = combat.objective;
  if (!o || o.kind !== 'alarm' || !o.priorityIds.includes(c.id)) return null;
  const end: Command = { type: 'endTurn' };
  if (combat.canUse(RING_ID).ok) return { type: 'action', actionId: RING_ID };
  const gong = o.cell;
  if (chebyshev(c.pos, gong) <= 1) return end;
  const raw = nav.findPath(c.pos, gong, { blocked: (p) => !(p.x === gong.x && p.y === gong.y) && occupied(p) });
  if (!raw || raw.length === 0) return end;
  const stop = raw.findIndex((p) => chebyshev(p, gong) <= 1);
  const path = stop >= 0 ? raw.slice(0, stop + 1) : raw;
  if (!combat.turn.actionUsed && combat.canUse('dash').ok) return { type: 'action', actionId: 'dash' };
  const walk = pathPrefix(nav, c.pos, path, combat.turn.movementLeft, occupied);
  return walk.length > 0 ? { type: 'move', path: walk } : end;
}

/**
 * The hero's side knocks over a ritual's focus (an action) when the chanter is next to it and one blow would not finish it (the
 * Strength or Dexterity check is about even odds, and it ends the chant for good).
 */
function toppleCommand(combat: CombatApi, c: Creature): Command | null {
  const o = combat.objective;
  if (!o || o.kind !== 'ritual' || combat.turn.actionUsed || !combat.canUse(TOPPLE_ID).ok) return null;
  const chanter = combat.creature(o.priorityIds[0] ?? '');
  if (!chanter || !isAlive(chanter)) return null;
  let blow = 0;
  for (const a of c.actions) {
    if (!isOffense(a) || !combat.validTargets(a.id).includes(chanter.id)) continue;
    blow = Math.max(blow, valueOf(combat, c, a, chanter));
  }
  return chanter.hp > blow * 1.1 ? { type: 'action', actionId: TOPPLE_ID } : null;
}

/**
 * The hero's side goes for the chanter or the runner: when one can be hit this turn it is the only foe considered; when none can, and nothing
 * stands next to the hero, the walk is toward it. Otherwise (a foe in melee, the chanter far) the usual order stands.
 */
function priorityHostiles(combat: CombatApi, c: Creature, hostiles: Creature[]): Creature[] {
  const ids = combat.objective?.priorityIds ?? [];
  const pri = hostiles.filter((h) => ids.includes(h.id));
  if (pri.length === 0) return [];
  const reach = Math.max(1, ...c.actions.filter((a) => isOffense(a)).map((a) => reachOf(c, a)));
  const near = pri.filter((h) => chebyshev(c.pos, h.pos) <= combat.turn.movementLeft + reach);
  if (near.length > 0) return near;
  return hostiles.some((h) => chebyshev(c.pos, h.pos) <= 1) ? [] : pri;
}

/**
 * Boss kit tricks (actions marked `kitCast`): used the moment they are usable (a trigger such as Bloodied is checked by `canUse`), on the
 * hero first. A turn-denying one is not repeated on the same target on two turns in a row (the solo balance rule above).
 */
function kitCommand(combat: CombatApi, nav: NavGrid, c: Creature, hostiles: Creature[]): Command | null {
  if (c.faction !== 'enemy' || c.resources['_kit'] === undefined) return null;
  for (const a of c.actions) {
    if (!a.effects?.includes('kitCast') || !combat.canUse(a.id).ok) continue;
    const t = a.targeting;
    if (t.kind === 'self') return { type: 'action', actionId: a.id };
    if (t.kind === 'creature') {
      const ids = combat.validTargets(a.id).filter((id) => !denialBlocked(combat, c, a, id) && !(a.effects?.includes('humanoidOnly') && !isHumanoid(combat.creature(id) as Creature)));
      const pick = a.applies ? ids.filter((id) => !hasCondition(combat.creature(id) as Creature, a.applies!.condition)) : ids;
      const id = pick.includes('player') ? 'player' : pick[0];
      if (id !== undefined) return { type: 'action', actionId: a.id, targetId: id };
      continue;
    }
    const aimed = t.range === 0 && t.area.shape !== 'sphere';
    const spots: GridPos[] = t.range === 0 && !aimed ? [c.pos] : hostiles.map((h) => h.pos);
    for (const p of spots) {
      if (!pointOk(nav, c, a, p)) continue;
      const cells = combat.areaCells(a.id, p);
      // A self-centred ring that lasts (Spirit Guardians) is raised when a foe is within a few moves of it, not only when one is inside it.
      const ring = t.range === 0 && t.area.shape === 'sphere' && a.effects?.some((e) => e.startsWith('concentration:'));
      if (hostiles.some((h) => cells.some((q) => q.x === h.pos.x && q.y === h.pos.y) || (ring && chebyshev(c.pos, h.pos) <= t.area.size + 5))) return { type: 'action', actionId: a.id, point: p };
    }
  }
  return null;
}

/**
 * Reckless Attack: used before the first attack while the creature has at least half its hit points, a melee attack is
 * possible this turn (a foe within its move and reach), and no friendly healer or caster plan says otherwise.
 */
function shouldGoReckless(combat: CombatApi, c: Creature, hostiles: Creature[]): boolean {
  if (combat.turn.actionUsed || c.hp < c.maxHp * 0.5 || !combat.canUse(RECKLESS_ID).ok) return false;
  if (!c.actions.some((a) => isOffense(a) && isMeleeOption(c, a) && combat.canUse(a.id).ok)) return false;
  return hostiles.some((h) => chebyshev(c.pos, h.pos) <= combat.turn.movementLeft + 1);
}

/**
 * Commander's Strike: gives up one attack for an ally's free attack plus the superiority die. Used when the best ally that sees the
 * commander has a good hit chance and its expected damage beats the attack given up.
 */
function commanderCommand(combat: CombatApi, c: Creature, hostiles: Creature[]): Command | null {
  const turn = combat.turn;
  if (turn.bonusUsed || hostiles.length === 0 || !combat.canUse(COMMANDERS_STRIKE_ID).ok) return null;
  // The attack given up: the average single attack of the commander's best routine.
  let mine = 0;
  for (const a of c.actions) {
    if (!isOffense(a) || !(a.attack || a.multiattack)) continue;
    const n = a.multiattack?.length ?? 1;
    for (const h of hostiles) mine = Math.max(mine, valueOf(combat, c, a, h) / n);
  }
  let best: { id: string; chance: number; value: number } | undefined;
  for (const id of combat.validTargets(COMMANDERS_STRIKE_ID)) {
    const ally = combat.creature(id);
    const chance = combat.hitChance(COMMANDERS_STRIKE_ID, id);
    if (!ally || chance === null || chance < 0.4) continue;
    const dmg = Math.max(0, ...ally.actions.filter((a) => a.attack && !a.multiattack).map((a) => (a.damage ?? []).reduce((n, p) => n + averageDice(p.dice), 0)));
    const value = chance * (dmg + 4.5);
    if (!best || chance > best.chance + 0.05 || (Math.abs(chance - best.chance) <= 0.05 && value > best.value)) best = { id, chance, value };
  }
  return best && best.value > mine * 1.1 ? { type: 'action', actionId: COMMANDERS_STRIKE_ID, targetId: best.id } : null;
}

/**
 * Rage on the first turn a foe is near; Hunter's Mark on the quarry its best attack is aimed at (again when the quarry fell);
 * Bardic Inspiration on the ally that hits hardest. Each costs the bonus action, so they come before the attacks.
 */
function specialBonusCommand(combat: CombatApi, nav: NavGrid, c: Creature, hostiles: Creature[]): Command | null {
  if (combat.canUse('rage').ok && hostiles.some((h) => chebyshev(c.pos, h.pos) <= combat.turn.movementLeft + 3)) return { type: 'action', actionId: 'rage' };
  for (const a of c.actions) {
    if (a.cost !== 'bonus' || !combat.canUse(a.id).ok) continue;
    if (isMarkAction(a)) {
      const ids = combat.validTargets(a.id);
      const top = bestChoices(combat, nav, c, hostiles).filter((x) => x.targetId !== undefined && ids.includes(x.targetId)).sort((x, y) => y.score - x.score)[0];
      const near = ids.map((id) => combat.creature(id) as Creature).sort((x, y) => chebyshev(c.pos, x.pos) - chebyshev(c.pos, y.pos))[0];
      const id = top?.targetId ?? near?.id;
      if (id) return { type: 'action', actionId: a.id, targetId: id };
    } else if (a.effects?.includes('inspire')) {
      const best = combat
        .validTargets(a.id)
        .map((id) => combat.creature(id) as Creature)
        .map((o) => ({ o, dmg: Math.max(0, ...o.actions.filter((x) => x.attack || x.multiattack).map((x) => (x.multiattack ? x.multiattack.length : 1) * ((x.damage ?? []).reduce((n, p) => n + averageDice(p.dice), 0) || 5))) }))
        .sort((x, y) => y.dmg - x.dmg)[0];
      if (best && hostiles.length > 0) return { type: 'action', actionId: a.id, targetId: best.o.id };
    }
  }
  return null;
}

/** A monster's bonus action: heal itself or a hurt friend below half health, else the best attack, gaze or control effect now in range. */
function bonusCommand(combat: CombatApi, nav: NavGrid, c: Creature, hostiles: Creature[]): Command | null {
  const bonus = c.actions.filter((a) => a.cost === 'bonus' && !a.effects?.some((e) => UTILITY_EFFECTS.includes(e)) && !a.effects?.includes('spell') && combat.canUse(a.id).ok);
  if (bonus.length === 0) return null;
  for (const a of bonus) {
    if (!a.heal) continue;
    if (a.targeting.kind === 'self') {
      if (c.hp <= c.maxHp * 0.5) return { type: 'action', actionId: a.id };
    } else if (a.targeting.kind === 'creature') {
      const t = combat
        .validTargets(a.id)
        .map((id) => combat.creature(id) as Creature)
        .filter((o) => o.hp <= o.maxHp * 0.5)
        .sort((x, y) => x.hp / x.maxHp - y.hp / y.maxHp)[0];
      if (t) return { type: 'action', actionId: a.id, targetId: t.id };
    }
  }
  // A controller chooses its bonus spells itself (tacticAi.ts controllerCommand: never over its own concentration, never into its allies).
  if (creatureTactic(c) === 'controller') return null;
  const pool = bestChoices(combat, nav, c, hostiles, 'bonus').filter((x) => x.score > 0);
  if (pool.length === 0) return null;
  const pick = pool.reduce((a, b) => (b.score > a.score ? b : a));
  const cmd: Command = { type: 'action', actionId: pick.actionId };
  if (pick.targetId !== undefined) cmd.targetId = pick.targetId;
  if (pick.point !== undefined) cmd.point = pick.point;
  return cmd;
}

/** Misty Step away from melee: the best open cell within 30 ft that no foe can reach in one step and from which a foe is in sight (within 60 ft). */
export function mistyStepCommand(combat: CombatApi, nav: NavGrid, c: Creature, hostiles: Creature[], occupied: (p: GridPos) => boolean): Command | null {
  const a = c.actions.find((x) => x.effects?.includes('teleport') && x.cost === 'bonus');
  if (!a || !combat.canUse(a.id).ok || a.targeting.kind !== 'point') return null;
  const range = a.targeting.range;
  let best: { pos: GridPos; score: number } | undefined;
  for (let y = c.pos.y - range; y <= c.pos.y + range; y++) {
    for (let x = c.pos.x - range; x <= c.pos.x + range; x++) {
      const p = { x, y };
      if (!nav.inBounds(p) || !nav.isWalkable(p) || occupied(p) || !nav.hasLineOfSight(c.pos, p)) continue;
      const dists = hostiles.map((h) => chebyshev(p, h.pos));
      const nearest = Math.min(...dists);
      if (nearest < 3) continue;
      const sighted = hostiles.filter((h) => chebyshev(p, h.pos) <= 12 && nav.hasLineOfSight(p, h.pos)).length;
      if (sighted === 0) continue;
      const score = Math.min(nearest, 6) * 2 + sighted - jitter(`${c.id}@${x},${y}`, combat.round) * 0.1;
      if (!best || score > best.score) best = { pos: p, score };
    }
  }
  return best ? { type: 'action', actionId: a.id, point: best.pos } : null;
}

function retreatCell(
  combat: CombatApi,
  nav: NavGrid,
  c: Creature,
  hostiles: Creature[],
  ranged: ActionDef[],
): GridPos | undefined {
  let best: { pos: GridPos; score: number } | undefined;
  for (const cell of combat.reachable()) {
    const dists = hostiles.map((h) => chebyshev(cell.pos, h.pos));
    if (Math.min(...dists) < 2) continue;
    const shootable = ranged.some((a) => {
      const t = a.targeting;
      if (t.kind !== 'creature') return false;
      return hostiles.some((h) => {
        const d = chebyshev(cell.pos, h.pos);
        return d <= t.range && nav.hasLineOfSight(cell.pos, h.pos);
      });
    });
    if (!shootable) continue;
    const score = Math.min(...dists) * 10 - cell.cost;
    if (!best || score > best.score) best = { pos: cell.pos, score };
  }
  return best?.pos;
}

/**
 * Run the active creature's whole turn with the AI. Loops chooseCommand and
 * execute until the turn passes; a hard cap forces endTurn.
 */
/** Summon Aid (MonsterDef.features.summonAid): the monster spends its action to call its ally once the trigger is met ('bloodied': half hit points or fewer; 'start': at once). */
function summonAidCommand(combat: CombatApi, c: Creature): Command | null {
  if (c.faction !== 'enemy' || combat.turn.actionUsed) return null;
  const trigger = c.resources['_summonAid']?.name;
  if (trigger === undefined || (trigger === 'bloodied' && c.hp * 2 > c.maxHp) || !combat.canUse('summon_aid').ok) return null;
  return { type: 'action', actionId: 'summon_aid' };
}

export function runAiTurn(combat: CombatApi, nav: NavGrid): GameEvent[] {
  return runTurnWith(combat, (cb) => {
    // A monster that broke through thin ice (and was shoved there) climbs out first.
    const me = cb.creature(cb.activeId);
    if (me?.conditions.some((x) => x.condition === 'restrained' && x.sourceId === 'thin_ice') && cb.canUse('break_free').ok) return { type: 'action', actionId: 'break_free' };
    if (me && me.resources['_suggested'] !== undefined) return walkAway(cb, nav, me);
    return chooseCommand(cb, nav);
  });
}

/** Suggestion (HOUSE RULE: the suggestion is "leave"): a charmed creature walks away from the party and never attacks. */
function walkAway(combat: CombatApi, nav: NavGrid, c: Creature): Command {
  const foes = combat.creatures().filter((o) => isAlive(o) && areHostile(c, o));
  if (foes.length === 0 || combat.turn.movementLeft <= 0) return { type: 'endTurn' };
  const near = (p: GridPos): number => Math.min(...foes.map((o) => chebyshev(p, o.pos)));
  const occupied = (p: GridPos): boolean => combat.creatures().some((o) => isAlive(o) && o !== c && o.pos.x === p.x && o.pos.y === p.y);
  // The way out, when the floor has one and a path leads there: the reachable cell closest to it by path.
  const way = c.resources['_suggested'];
  if (way && way.name === 'exit') {
    const exit = { x: way.current, y: way.max };
    const left = (p: GridPos): number => (chebyshev(p, exit) <= 1 ? 0 : (nav.findPath(p, exit, { blocked: occupied })?.length ?? Infinity));
    let go: { pos: GridPos; d: number } | undefined;
    for (const cell of combat.reachable()) {
      if (cell.cost === 0 || occupied(cell.pos)) continue;
      const d = left(cell.pos);
      if (Number.isFinite(d) && (!go || d < go.d)) go = { pos: cell.pos, d };
    }
    if (go && go.d < left(c.pos)) {
      const route = nav.findPath(c.pos, go.pos, { blocked: occupied, maxCost: combat.turn.movementLeft });
      if (route && route.length > 0) return { type: 'move', path: route };
    }
    if (Number.isFinite(left(c.pos))) return { type: 'endTurn' };
  }
  let best: { pos: GridPos; d: number } | undefined;
  for (const cell of combat.reachable()) {
    if (cell.cost === 0 || occupied(cell.pos)) continue;
    const d = near(cell.pos);
    if (d > near(c.pos) && (!best || d > best.d)) best = { pos: cell.pos, d };
  }
  if (!best) return { type: 'endTurn' };
  const path = nav.findPath(c.pos, best.pos, { blocked: occupied, maxCost: combat.turn.movementLeft });
  return path && path.length > 0 ? { type: 'move', path } : { type: 'endTurn' };
}

export function runTurnWith(combat: CombatApi, choose: (c: CombatApi) => Command): GameEvent[] {
  const events: GameEvent[] = [];
  if (combat.isOver) return events;
  const startId = combat.activeId;
  const startRound = combat.round;
  const turnPassed = (): boolean => combat.isOver || combat.activeId !== startId || combat.round !== startRound;
  for (let i = 0; i < MAX_AI_STEPS && !turnPassed(); i++) {
    let cmd = choose(combat);
    // Floor hazards: a move chosen under `safeReach` never ends on a vent about to erupt, thin ice or a tile that would give way.
    if (combat.safeReach) cmd = trimMove(combat, cmd);
    try {
      events.push(...combat.execute(cmd));
    } catch {
      cmd = { type: 'endTurn' };
      events.push(...combat.execute(cmd));
    }
    if (cmd.type === 'endTurn') return events;
  }
  if (!turnPassed()) events.push(...combat.execute({ type: 'endTurn' }));
  return events;
}

/** A long-range shot has disadvantage: if a nearby cell is within normal range, walk there first. */
function closeToNormalRange(
  combat: CombatApi,
  nav: NavGrid,
  c: Creature,
  pick: { actionId: string; targetId?: string },
  occupied: (p: GridPos) => boolean,
): Command | null {
  const a = c.actions.find((x) => x.id === pick.actionId);
  const target = pick.targetId ? combat.creature(pick.targetId) : undefined;
  if (!a || !target || a.targeting.kind !== 'creature' || a.targeting.melee || a.targeting.longRange === undefined) return null;
  const normal = a.targeting.range;
  if (chebyshev(c.pos, target.pos) <= normal || combat.turn.movementLeft <= 0) return null;
  let best: { pos: GridPos; cost: number } | undefined;
  for (const cell of combat.reachable()) {
    if (chebyshev(cell.pos, target.pos) > normal || !nav.hasLineOfSight(cell.pos, target.pos)) continue;
    if (!best || cell.cost < best.cost) best = cell;
  }
  if (!best) return null;
  const path = nav.findPath(c.pos, best.pos, { blocked: occupied, maxCost: combat.turn.movementLeft });
  return path && path.length > 0 ? { type: 'move', path } : null;
}

/** Move to the cheapest reachable cell from which one of `opts` could hit something. */
function cellMove(
  combat: CombatApi,
  nav: NavGrid,
  c: Creature,
  hostiles: Creature[],
  opts: ActionDef[],
  occupied: (p: GridPos) => boolean,
): Command | null {
  let bestCell: { pos: GridPos; cost: number } | undefined;
  for (const cell of combat.reachable()) {
    const ok = opts.some((a) => {
      const reach = reachOf(c, a);
      const isPoint = a.targeting.kind === 'point';
      return hostiles.some((h) => {
        const d = chebyshev(cell.pos, h.pos);
        return d <= reach && (d <= 1 || isPoint || nav.hasLineOfSight(cell.pos, h.pos));
      });
    });
    // Hazard awareness: among equally cheap cells, one a shove could send us from into a drop or lava comes last.
    // A cell that must be reached by leaving a foe's reach (an opportunity attack) costs more, (a cell still next to that foe leaves nothing).
    const leaves = c.faction === 'enemy' && ok ? provokedBy(hostiles, c.pos, [cell.pos]) : 0;
    const rank = cell.cost + (ok && exposedToPush(nav, cell.pos, hostiles) ? 0.25 : 0) + OA_COST * leaves;
    if (ok && (!bestCell || rank < bestCell.cost)) bestCell = { pos: cell.pos, cost: rank };
  }
  if (!bestCell) return null;
  const path = nav.findPath(c.pos, bestCell.pos, { blocked: occupied, maxCost: combat.turn.movementLeft });
  return path && path.length > 0 ? { type: 'move', path } : null;
}

/** True if the creature's melee attacks are at least as good as its ranged ones (and it is not a hit-and-run shooter). */
function prefersMelee(c: Creature, options: ActionDef[]): boolean {
  if (c.traits.includes('nimbleEscape')) return false;
  const avg = (a: ActionDef): number => {
    const parts = a.multiattack ? a.multiattack.flatMap((id) => c.actions.find((x) => x.id === id)?.damage ?? []) : (a.damage ?? []);
    return parts.reduce((t, p) => t + averageDice(p.dice), 0);
  };
  let melee = 0;
  let ranged = 0;
  for (const a of options) {
    if (isMeleeOption(c, a)) melee = Math.max(melee, avg(a));
    else if (isRangedOption(c, a)) ranged = Math.max(ranged, avg(a));
  }
  return melee > 0 && melee >= ranged;
}

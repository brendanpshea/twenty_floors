import type { Rng } from '../core/rng';
import type { Creature, DamageType, GameEvent, GridPos, NavGrid, ThemeId } from '../core/types';
import { placeTraps } from '../gen';
import { makeCondition } from '../rules/conditions';
import {
  DETECT_RANGE,
  avoidingNav,
  avoidsTrap,
  computeAreaCells,
  createTrap,
  detectTrap,
  heroTrapSense,
  liveTrapAt,
  plainSave,
  rollTrapDice,
  springTrap,
  syncCompanion,
  trapSummary,
  type TrapInstance,
  type TrapIO,
} from '../rules';
import { cellDistance } from './fog';
import { rebuildCompanion } from './party';
import type { FloorState, SessionCtx } from './floorState';
import { samePos } from './floorState';

/**
 * Traps in play: rolled per attempt, spotted by passive Perception, set off by the hero or the companion, shown on the floor.
 * The rules are in src/rules/traps.ts and, inside a fight, src/rules/combat.ts; this is the glue for exploring.
 */

/** Marks a condition that a trap left on the hero (HOUSE RULE, see TRAP_LINGER in src/data/traps.ts). */
export const TRAP_SOURCE = 'trap';

/** The floor's traps for this attempt: from the floor's rng forked with the attempt number, so a retry re-rolls them. */
export function makeTraps(plan: Parameters<typeof placeTraps>[0], floorRng: Rng, attempt: number, theme: ThemeId): TrapInstance[] {
  return placeTraps(plan, floorRng.fork(`traps:${attempt}:place`)).map((s, i) => createTrap(`trap_${i}`, s.kind, s.pos, plan.depth, theme));
}

/** The rng stream for trap rolls (saves, disarm checks) on this attempt. */
export function trapRngFor(floorRng: Rng, attempt: number): Rng {
  return floorRng.fork(`traps:${attempt}:roll`);
}

export function trapAt(state: FloorState, p: GridPos): TrapInstance | undefined {
  return state.traps.find((t) => samePos(t.pos, p));
}

/** A trap the hero knows about on this cell (including a sprung one). */
export function spottedTrapAt(state: FloorState, p: GridPos): TrapInstance | undefined {
  return state.traps.find((t) => t.spotted && samePos(t.pos, p));
}

/** The hero can see a trap's marker: spotted, or sprung where the hero has been looking. */
export function trapShown(t: TrapInstance): boolean {
  return t.spotted || t.sprung;
}

/** Push a trap's current look to the renderer (or take it away). */
export function showTrap(ctx: SessionCtx, t: TrapInstance, gone = false): void {
  // A trapped cache's trap has its own warning on the cache's glint (src/game/search.ts).
  if (t.id.startsWith('cachetrap_')) return;
  const r = ctx.deps.renderer;
  if (gone) {
    r.removeTrap?.(t.id);
    return;
  }
  if (trapShown(t)) r.setTrap?.(t.id, t.pos, { kind: t.kind, damageType: t.damageType, sprung: t.sprung });
}

/**
 * The hero's chance to notice each hidden trap that has come within DETECT_RANGE in line of sight: passive Perception against
 * its detect DC, once per trap. Called whenever the hero's cell changes.
 */
export function detectTraps(ctx: SessionCtx): void {
  const { state, deps } = ctx;
  if (state.traps.length === 0 || state.player.dead) return;
  const sense = heroTrapSense(state.pc);
  const passive = sense.passive;
  for (const t of state.traps) {
    if (t.checked || t.spent || cellDistance(state.player.pos, t.pos) > DETECT_RANGE || !state.nav.hasLineOfSight(state.player.pos, t.pos)) continue;
    const res = detectTrap(t, passive, sense.skill);
    if (!res.spotted) continue;
    ctx.say(res.line as string);
    showTrap(ctx, t);
    deps.renderer.floatText(t.pos, 'Trap!', 'info');
    deps.audio.play('uiConfirm');
    ctx.hint({ id: 'traps', kind: 'concept', text: 'Trap spotted. Walk around it or click to disarm.' });
  }
}

/** The nav grid a creature's turn is planned on: monsters see trap cells as blocked, and a companion the spotted ones. */
export function navFor(state: FloorState, c: Creature | undefined): NavGrid {
  const live = state.traps.filter((t) => !t.spent);
  if (live.length === 0 || !c) return state.nav;
  return avoidingNav(state.nav, (p) => live.some((t) => samePos(t.pos, p) && avoidsTrap(c, t)));
}

/** One short line about a trap the hero has spotted, for hover and for a click during a fight; null if there is none there. */
export function trapInfoAt(state: FloorState, p: GridPos): string | null {
  const t = spottedTrapAt(state, p);
  return t ? trapSummary(t) : null;
}

// ------------------------------------------------------- out of a fight

/** Damage the way the fight engine deals it (resistance, temporary hit points, Last Stand), without an engine. */
export function plainDamage(c: Creature, raw: number, type: DamageType, events: GameEvent[], spare: boolean): void {
  if (!(c.hp > 0) || c.dead) return;
  let amount = raw;
  let modifier: 'none' | 'resisted' | 'vulnerable' | 'immune' = 'none';
  if (c.immunities.includes(type)) {
    amount = 0;
    modifier = 'immune';
  } else {
    if (c.resistances.includes(type)) {
      amount = Math.floor(amount / 2);
      modifier = 'resisted';
    }
    if (c.vulnerabilities.includes(type)) {
      amount *= 2;
      modifier = modifier === 'resisted' ? 'none' : 'vulnerable';
    }
  }
  let rest = amount;
  if (c.tempHp > 0) {
    const absorbed = Math.min(c.tempHp, rest);
    c.tempHp -= absorbed;
    rest -= absorbed;
  }
  c.hp = Math.max(0, c.hp - rest);
  let note: string | null = null;
  if (c.hp === 0 && spare) {
    // HOUSE RULE (fairness): outside a fight a trap cannot take a creature that was at full hit points to 0.
    c.hp = 1;
    note = `${c.name} survives at 1 HP.`;
  }
  const ls = c.resources['lastStand'];
  if (c.hp === 0 && c.faction === 'player' && ls && ls.current > 0) {
    ls.current -= 1;
    c.hp = 1;
    note = `Last Stand! ${c.name} survives at 1 HP.`;
  }
  events.push({ type: 'damage', targetId: c.id, amount, damageType: type, modifier, crit: false, hpAfter: c.hp });
  if (note) events.push({ type: 'log', text: note });
  if (c.hp === 0) {
    c.dead = true;
    events.push({ type: 'death', creatureId: c.id });
  }
}

/** The trap resolver for exploring: the same rules as in a fight, with plain saves and damage and the fairness clamp. */
function exploreIO(state: FloorState, events: GameEvent[], full: ReadonlySet<string>, rng: Rng): TrapIO {
  const all = (): Creature[] => [state.player, ...(state.companion && !state.companion.dispersed ? [state.companion.creature] : [])];
  return {
    nav: state.nav,
    inCombat: false,
    // HOUSE RULE: a rare lingering condition on the hero (TRAP_LINGER); it is dropped by any rest and at the end of the next fight.
    linger: (c, effect) => {
      if (c.conditions.some((x) => x.condition === effect.condition)) return;
      c.conditions.push(makeCondition(effect.condition, effect.rounds, TRAP_SOURCE));
      events.push({ type: 'conditionAdded', creatureId: c.id, condition: effect.condition });
      events.push({ type: 'log', text: effect.text });
    },
    roll: (dice) => rollTrapDice(rng, dice),
    creaturesIn: (cells) => all().filter((o) => !o.dead && o.hp > 0 && cells.some((p) => samePos(p, o.pos))),
    areaCells: (shape, origin, toward, size) => computeAreaCells(state.nav, origin, toward, 0, { shape, size }),
    save: (c, ability, dc) => {
      const r = plainSave(rng, c, ability, dc);
      events.push({ type: 'saveRoll', creatureId: c.id, ability, d20: r.d20, bonus: r.bonus, total: r.total, dc, success: r.success });
      return r.success;
    },
    damage: (c, amount, type) => plainDamage(c, amount, type, events, full.has(c.id)),
    // Conditions mean nothing out of a fight (nobody has a turn to spend): traps only deal damage here.
    condition: () => undefined,
    isAlive: (c) => !c.dead && c.hp > 0,
    note: (text) => events.push({ type: 'log', text }),
    emit: (e) => events.push(e),
  };
}

/**
 * A hero or companion walked onto a live trap while exploring. Resolves it (saves, damage, conditions), plays the events and
 * updates the marker. A hero at 0 HP ends the floor; a companion at 0 HP is dispersed. Returns true when the hero died.
 * HOUSE RULE: out of a fight a trap only deals damage (a Falling Net is a weighted net), and rarely leaves a short condition.
 */
export async function springOnWalker(
  ctx: SessionCtx,
  play: (events: readonly GameEvent[]) => Promise<void>,
  trap: TrapInstance,
  victim: Creature,
  heading: GridPos,
): Promise<boolean> {
  const { state } = ctx;
  const events: GameEvent[] = [];
  const before = new Set(state.player.conditions);
  const full = new Set<string>();
  for (const c of [state.player, ...(state.companion && !state.companion.dispersed ? [state.companion.creature] : [])]) if (c.hp >= c.maxHp) full.add(c.id);
  springTrap(trap, victim, exploreIO(state, events, full, state.trapRng.fork(`spring:${trap.id}:${trap.charges}`)), heading);
  showTrap(ctx, trap);
  await play(events);
  state.shownHp.clear();
  state.shownDead.clear();
  const rt = state.companion;
  if (rt && !rt.dispersed) {
    rt.state = syncCompanion(rt.state, rt.creature);
    rebuildCompanion(state);
    if (rt.dispersed) {
      ctx.deps.renderer.setEntityState('companion', { dead: true, visible: false, selected: false, targetable: false });
      state.entityVisible.set('companion', false);
    }
  }
  if (state.player.hp <= 0 || state.player.dead) {
    ctx.finish({ type: 'dead', killedBy: trap.name });
    return true;
  }
  const lingered = state.player.conditions.some((x) => x.sourceId === TRAP_SOURCE && !before.has(x));
  if (lingered && !state.player.dead) {
    const poison = state.player.conditions.some((x) => x.sourceId === TRAP_SOURCE && x.condition === 'poisoned');
    ctx.barks?.say(poison ? 'trapPoison' : 'trapSlow');
  }
  ctx.hud();
  return false;
}

/** Drop the lingering trap effects (a rest cleans them). */
export function clearTrapEffects(c: Creature): void {
  c.conditions = c.conditions.filter((x) => x.sourceId !== TRAP_SOURCE);
}

/** The lingering trap effects on a creature (they survive a rebuild of the hero between fights). */
export function trapEffects(c: Creature): Creature['conditions'] {
  return c.conditions.filter((x) => x.sourceId === TRAP_SOURCE);
}

/** The live trap on this cell, for walkers. */
export function liveTrap(state: FloorState, p: GridPos): TrapInstance | undefined {
  return liveTrapAt(state.traps, p);
}

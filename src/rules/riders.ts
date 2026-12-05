import type { MonsterRole, PlayerCharacter, ResourcePool, RiderDef, RiderPolicy, RiderState } from '../core/types';
import { getClass, ridersAt } from './classes';
import { invocationRiders } from '../data/warlock';
import { averageDice, parseDice } from './dice';
import { highestSlot, lowestSlot, slotsLeft } from './slots';

/**
 * Automatic riders (Divine Smite, Hunter's Mark): the declarative part. A class feature carries a `RiderDef`; the hero's
 * policy for it lives on the character; the decisions below are pure so the combat engine (headless included) and the
 * tests share them. The engine itself plays the riders (src/rules/combat.ts).
 */

export { RIDER_POLICIES, POLICY_LABEL, nextRiderPolicy } from '../core/riderPolicy';

/** The hero's policy for a rider; 'smart' when none was chosen. */
export function riderPolicyOf(pc: Pick<PlayerCharacter, 'riderPolicy'>, riderId: string): RiderPolicy {
  const p = pc.riderPolicy?.[riderId];
  return p === 'always' || p === 'off' ? p : 'smart';
}

/** A copy of the hero with a rider's policy set. */
export function withRiderPolicy(pc: PlayerCharacter, riderId: string, policy: RiderPolicy): PlayerCharacter {
  return { ...pc, riderPolicy: { ...(pc.riderPolicy ?? {}), [riderId]: policy } };
}

/** The riders the hero has now (from the class features at the hero's level), with the hero's policies. */
export function heroRiders(pc: PlayerCharacter): RiderState[] {
  const cls = getClass(pc.build.classId);
  if (!cls) return [];
  return [...ridersAt(cls, pc.level), ...invocationRiders(pc.build.choices, pc.level)].map((def) => ({ def, policy: riderPolicyOf(pc, def.id) }));
}

/** One short line for the chip's tooltip: what the rider does and what the current policy means. */
export function riderHint(def: RiderDef, policy: RiderPolicy): string {
  const mark = def.effect.kind === 'mark';
  const what = mark ? `${def.name}: marks a foe for extra ${def.effect.dice} damage.` : `${def.name}: extra ${def.effect.damageType} damage on a melee hit.`;
  const how =
    policy === 'smart'
      ? mark
        ? 'Auto skips easy fights.'
        : 'Auto saves it for crits, bosses, elites, undead, fiends and finishing blows.'
      : policy === 'always'
        ? mark
          ? 'Always marks a foe.'
          : 'Always uses it on every hit.'
        : 'Off: never used.';
  return `${what} ${how} Click to change.`;
}

/** The dice of a smite cast with a slot of `slotLevel` against a creature of `targetType`: "2d8" at level 1, "3d8" at 2, one more against `versus`. */
export function smiteDice(effect: Extract<RiderDef['effect'], { kind: 'smiteDice' }>, slotLevel: number, minLevel: number, targetType: string | undefined): string {
  const above = Math.max(0, slotLevel - minLevel);
  let count = parseDice(effect.dice).count + above * parseDice(effect.perSlotLevel).count;
  if (effect.versusDice && targetType && effect.versus?.includes(targetType)) count += parseDice(effect.versusDice).count;
  return `${count}d${parseDice(effect.dice).sides}`;
}

export interface SmiteContext {
  /** The hero's resources (slots and the free-use pool). */
  resources: Record<string, ResourcePool>;
  crit: boolean;
  targetRole: MonsterRole | undefined;
  targetType: string | undefined;
  /** Hit points the target has left after the weapon blow. */
  targetHp: number;
}

export interface RiderCast {
  /** The spell level the cast has. */
  slotLevel: number;
  /** Spent from the free-use pool, not a slot. */
  free: boolean;
}

/**
 * Whether a smite fires and with what. 'off': never. 'always': every eligible hit while a free use or a slot is left.
 * 'smart': only on a critical hit, against a boss or elite, against `versus` creature types (Undead, Fiends), or when the
 * blow would likely finish a creature that is not a minion; and the last slot is kept unless it is a critical hit or a
 * boss. The cast is the free use if there is one, else the lowest slot; against a boss on a critical hit
 * ('highestOnCritBoss') the highest slot.
 */
export function smiteCast(def: RiderDef, policy: RiderPolicy, ctx: SmiteContext): RiderCast | null {
  if (policy === 'off' || def.effect.kind !== 'smiteDice') return null;
  const minLevel = def.slotLevel ?? 1;
  const freePool = def.freeUses ? ctx.resources[def.freeUses] : undefined;
  const free = (freePool?.current ?? 0) > 0;
  const low = def.slot ? lowestSlot(ctx.resources, minLevel) : null;
  if (!free && low === null) return null;
  const boss = ctx.targetRole === 'boss';
  if (policy === 'smart') {
    const versus = !!ctx.targetType && !!def.effect.versus?.includes(ctx.targetType);
    const level = free ? minLevel : (low as number);
    const expected = averageDice(smiteDice(def.effect, level, minLevel, ctx.targetType));
    const finishes = ctx.targetRole !== 'minion' && expected >= ctx.targetHp;
    if (!(ctx.crit || boss || ctx.targetRole === 'elite' || versus || finishes)) return null;
    if (!free && !(ctx.crit || boss) && slotsLeft(ctx.resources, minLevel) <= (def.keep ?? 1)) return null;
  }
  const high = def.slot === 'highestOnCritBoss' && ctx.crit && boss ? highestSlot(ctx.resources, minLevel) : null;
  if (high !== null) return { slotLevel: high, free: false };
  if (free) return { slotLevel: minLevel, free: true };
  return { slotLevel: low as number, free: false };
}

export interface MarkContext {
  resources: Record<string, ResourcePool>;
  /** All the living enemies are minions, or the fight would likely end this round. */
  trivialFight: boolean;
  /** The hero concentrates on another spell that marking would end. */
  concentratingOther: boolean;
}

/** Whether a new mark is cast, and how it is paid. 'smart' skips an easy fight and keeps another concentration going. */
export function markCast(def: RiderDef, policy: RiderPolicy, ctx: MarkContext): RiderCast | null {
  if (policy === 'off' || def.effect.kind !== 'mark') return null;
  if (policy === 'smart' && (ctx.trivialFight || ctx.concentratingOther)) return null;
  const minLevel = def.slotLevel ?? 1;
  const freePool = def.freeUses ? ctx.resources[def.freeUses] : undefined;
  if ((freePool?.current ?? 0) > 0) return { slotLevel: minLevel, free: true };
  const low = def.slot ? lowestSlot(ctx.resources, minLevel) : null;
  return low === null ? null : { slotLevel: low, free: false };
}

/** An easy fight: every living enemy is a minion, or the enemies' hit points are within what the hero deals in about a round. */
export function trivialFight(foes: readonly { role: MonsterRole | undefined; hp: number }[], heroRoundDamage: number): boolean {
  if (foes.length === 0) return true;
  if (foes.every((f) => f.role === 'minion')) return true;
  return foes.reduce((n, f) => n + f.hp, 0) <= heroRoundDamage;
}

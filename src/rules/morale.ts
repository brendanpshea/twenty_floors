import type { Creature, MonsterDef } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { averageDice, withModifier } from './dice';
import { hasFlag, isAlive, isObject } from './util';
import { isSummon } from './summon';
import { creatureTactic } from './tactics';

/**
 * HOUSE RULES that keep fights short and worth thinking about (docs/DESIGN.md, "Short, sharp fights"):
 *
 *  - PACE: the floor's boss has fewer hit points and hits harder, so its fight is decided in fewer, weightier turns. Every other enemy is its
 *    stat block; ordinary fights are short because they are fewer, stronger creatures (ENCOUNTER_TUNING) or lookouts (src/rules/lookouts.ts).
 *  - MORALE: a fight that is won ends. A group breaks and runs when it is down to a quarter of its hit points, or to half once its leader
 *    has fallen. Creatures without fear (undead, constructs, oozes, plants) fight on, and nobody runs while the floor's boss stands; when
 *    the boss falls the rest scatter at once, the fearless included (what held them is gone).
 */
export const PACE = {
  enabled: true,
  /** Hit points and damage of an ordinary enemy, as a share of its stat block. */
  hp: 1,
  damage: 1,
  /** The same for the boss, on top of the boss rules. */
  bossHp: 0.8,
  bossDamage: 1.35,
  /** Floors whose boss needs no such push: with the gear a hero can really pay for, most classes won these fewer than one time in three. */
  bossDamageAt: { 10: 1.15, 11: 1.1, 13: 1.1, 16: 1, 19: 1 } as Record<number, number>,
};

export const MORALE = {
  enabled: true,
  breakAt: 0.25,
  leaderlessAt: 0.5,
};

/** Fewer hit points, heavier blows (the boss, as tuned). Applied once to each placed enemy, after the boss rules. */
export function quicken(c: Creature, boss = false, depth = 0): void {
  if (!PACE.enabled) return;
  const damage = boss ? (PACE.bossDamageAt[depth] ?? PACE.bossDamage) : PACE.damage;
  c.maxHp = Math.max(1, Math.round(c.maxHp * (boss ? PACE.bossHp : PACE.hp)));
  c.hp = c.maxHp;
  c.actions = c.actions.map((a) => {
    const first = a.damage?.[0];
    if (!first) return a;
    const extra = Math.round((a.damage ?? []).reduce((n, p) => n + averageDice(p.dice), 0) * (damage - 1));
    return extra <= 0 ? a : { ...a, damage: (a.damage ?? []).map((p, i) => (i === 0 ? { ...p, dice: withModifier(p.dice, extra) } : p)) };
  });
}

const FEARLESS: ReadonlySet<MonsterDef['type']> = new Set<MonsterDef['type']>(['undead', 'construct', 'ooze', 'plant']);
const defs = new Map(MONSTERS.map((m) => [m.id, m]));

export const isFearless = (c: Creature): boolean => FEARLESS.has(defs.get(c.defId)?.type ?? 'construct');
const isBoss = (c: Creature): boolean => c.resources['_boss'] !== undefined;

/** Can beg for its life in words (src/game/mercy.ts). */
export function canPlead(c: Creature): boolean {
  const d = defs.get(c.defId);
  return d !== undefined && !FEARLESS.has(d.type) && d.type !== 'beast' && d.type !== 'monstrosity' && d.abilities.int >= 7;
}

/** The enemies that break now (empty: they fight on). `scatter` when it is because the boss fell. */
export function breaking(all: readonly Creature[]): { who: Creature[]; scatter: boolean } {
  const none = { who: [], scatter: false };
  if (!MORALE.enabled) return none;
  const side = all.filter((c) => c.faction === 'enemy' && !isObject(c) && !isSummon(c));
  const up = side.filter(isAlive);
  if (up.length === 0) return none;
  const boss = side.find(isBoss);
  if (boss) return isAlive(boss) || boss.away ? none : { who: up, scatter: true };
  const total = side.reduce((n, c) => n + c.maxHp, 0);
  const left = up.reduce((n, c) => n + c.hp, 0);
  const leaderFell = side.some((c) => !isAlive(c) && !hasFlag(c, 'fled') && creatureTactic(c) === 'leader');
  if (left > total * (leaderFell ? MORALE.leaderlessAt : MORALE.breakAt)) return none;
  return { who: up.filter((c) => !isFearless(c)), scatter: false };
}

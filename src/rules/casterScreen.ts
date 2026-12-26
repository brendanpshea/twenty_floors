import type { Rng } from '../core/rng';
import type { FloorPlan, GridPos, MonsterDef, SpawnSlot, ThemeId } from '../core/types';
import { CellKind } from '../core/types';
import { templatesFor } from './encounterTemplates';
import { SWARM_TUNING, expectedHeroAc, hitChanceAgainst, swarmXpCap } from './swarm';
import { tacticOf } from './tactics';

/**
 * HOUSE RULE: the caster screen. Now and then an ordinary combat room holds a support caster (a Priest, a Druid, a Cultist Fanatic ...,
 * the monsters whose tactic is `controller`) hanging back behind a pack of weaker creatures that block the way to it: "casters are a
 * natural pairing with swarms, who block the hero's access to them". The caster stands on the cell farthest from the room's entry, the
 * screen between the entry and the caster. The group is priced like a swarm (the SRD crowd multiplier, src/rules/swarm.ts). Everything
 * about it is here, so `enabled: false` (or `chance: 0`) restores the old floors exactly: the roll has dice of its own and the
 * floor's other rooms are drawn the same with the template on or off.
 */
export interface CasterScreenTuning {
  enabled: boolean;
  /** Chance that an ordinary combat room (never the boss room, never a swarm room) is a caster screen. */
  chance: number;
  /** First floor with caster screens. */
  fromDepth: number;
  /** At most this many on a floor. */
  maxPerFloor: number;
  /** The caster is worth at least this share of the floor's budget. */
  casterFloorFactor: number;
  /** The screen has this many members (the caster not counted). */
  minScreen: number;
  maxScreen: number;
  /** A screen member costs at most this share of the caster's XP (the screen is weaker than what it guards). */
  memberShare: number;
  /** The group's XP x the crowd multiplier is bought up to the swarm cap of the room budget times this (fine tuning, measured). */
  budgetFactor: number;
  /** Fine tuning by floor (index depth-1, the last value repeats; 0 = none that floor). */
  budgetByDepth: number[];
  /** The group must spend at least this share of its allowance. */
  minFill: number;
  /** A screen member must hit the hero's expected Armor Class on at least this share of attack rolls (swarms ask 0.2: a screen only has to stand in the way). */
  minHitChance: number;
}

export const CASTER_SCREEN: CasterScreenTuning = {
  enabled: true,
  chance: 1 / 10,
  fromDepth: 3,
  casterFloorFactor: 0.12,
  maxPerFloor: 1,
  minScreen: 3,
  maxScreen: 8,
  memberShare: 0.6,
  budgetFactor: 1,
  budgetByDepth: [1],
  minFill: 0.5,
  minHitChance: 0.1,
};

/** The `controller` monsters a floor may field as the caster of a screen: no bosses, not above the floor's number, worth a room's turn. */
export function screenCasters(eligible: MonsterDef[], depth: number, levelBudget: number, castFloorFactor: number): MonsterDef[] {
  return eligible.filter((m) => m.role !== 'boss' && tacticOf(m) === 'controller' && m.cr <= depth && m.xp >= levelBudget * castFloorFactor);
}

/**
 * The kinds a floor may field as a screen: minions and ordinary monsters of the swarm families (SWARM_TUNING.types, no creature of legend,
 * not bigger than a Medium one so a pack fits in a room) that can still hit the hero a little. Costs and the caster's share are checked by the picker.
 */
export function screenKinds(eligible: MonsterDef[], depth: number): MonsterDef[] {
  const sw = SWARM_TUNING;
  const ac = expectedHeroAc(depth);
  const sizes = ['tiny', 'small', 'medium'];
  return eligible.filter((m) => (m.role === 'minion' || m.role === 'standard') && sw.types.includes(m.type) && !sw.never.includes(m.id) && sizes.includes(m.size) && tacticOf(m) !== 'controller' && hitChanceAgainst(m, ac) >= CASTER_SCREEN.minHitChance);
}

export interface ScreenPick {
  caster: MonsterDef;
  screen: MonsterDef[];
}

/**
 * Pick a caster and the kind and number of its screen: for every pair the largest screen (minScreen to min(maxScreen, limit - 1)) whose
 * XP times the crowd multiplier of its size stays within the room's allowance; weighted to the theme's own families and to the groups that
 * fill the allowance. Null when no pair fits. `limit` is the number of places the room has (the caster included).
 */
export function pickCasterScreen(
  casters: MonsterDef[],
  kinds: MonsterDef[],
  theme: ThemeId,
  depth: number,
  roomBudget: number,
  limit: number,
  weights: Record<string, number>,
  rng: Rng,
): ScreenPick | null {
  const s = CASTER_SCREEN;
  const t = s.budgetByDepth;
  const factor = s.budgetFactor * (t[Math.min(Math.max(depth, 1), t.length) - 1] as number);
  if (factor <= 0) return null;
  const cap = (n: number): number => swarmXpCap(roomBudget, n + 1) * factor;
  const family = new Set(templatesFor(theme).flatMap((tp) => [tp.leader, ...tp.members]));
  const opts: { caster: MonsterDef; kind: MonsterDef; n: number; fill: number }[] = [];
  for (const caster of casters) {
    for (const kind of kinds) {
      if (kind.id === caster.id || kind.xp > caster.xp * s.memberShare) continue;
      for (let n = Math.min(s.maxScreen, limit - 1); n >= s.minScreen; n--) {
        const cost = caster.xp + n * kind.xp;
        if (cost > cap(n)) continue;
        const fill = cost / cap(n);
        if (fill >= s.minFill) opts.push({ caster, kind, n, fill });
        break;
      }
    }
  }
  if (opts.length === 0) return null;
  const w = opts.map((o) => (family.has(o.kind.id) ? 2 : 1) * Math.max(weights[o.kind.id] ?? 1, 0.5) * Math.max(weights[o.caster.id] ?? 1, 0.5) * o.fill * o.fill);
  const pick = rng.weighted(opts, w);
  const n = rng.int(Math.max(s.minScreen, Math.ceil(pick.n * 0.75)), pick.n);
  return { caster: pick.caster, screen: Array.from({ length: n }, () => pick.kind) };
}

const walkDistCache = new WeakMap<FloorPlan, Int16Array>();

/** Walking distance, in steps, from the floor's entrance over floor, water and doorways (-1 where it cannot be reached). */
export function walkDistances(plan: FloorPlan): Int16Array {
  const hit = walkDistCache.get(plan);
  if (hit) return hit;
  const { width: w, height: h } = plan;
  const dist = new Int16Array(w * h).fill(-1);
  const walk = (i: number): boolean => plan.kinds[i] === CellKind.Floor || plan.kinds[i] === CellKind.Water || plan.kinds[i] === CellKind.Door;
  const start = plan.entrance.y * w + plan.entrance.x;
  const queue: number[] = [start];
  dist[start] = 0;
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q] as number;
    const x = i % w;
    const y = (i / w) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if ((dx === 0 && dy === 0) || nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (dist[j] !== -1 || !walk(j)) continue;
        dist[j] = (dist[i] as number) + 1;
        queue.push(j);
      }
    }
  }
  walkDistCache.set(plan, dist);
  return dist;
}

export interface ScreenPlacement {
  caster: SpawnSlot;
  /** The screen's places, nearest to the caster first. */
  screen: SpawnSlot[];
}

const cheb = (a: GridPos, b: GridPos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/**
 * Where a caster screen stands: the caster on the formation place farthest (by walking distance from the floor's entrance, so from the way
 * in) from the entry side of the room, a back or high post first among equals; the screen on the `n` places nearest to the caster, those
 * nearer the entry than the caster first (they stand between it and the hero). The places are the formation's own and, for a screen bigger
 * than the formation, free cells next to the caster (`extraFor`). Null when the room cannot hold n + 1.
 */
export function placeScreen(plan: FloorPlan, slots: SpawnSlot[], n: number, extraFor?: (anchor: SpawnSlot, want: number) => SpawnSlot[]): ScreenPlacement | null {
  if (slots.length === 0) return null;
  const dist = walkDistances(plan);
  const d = (s: SpawnSlot): number => {
    const v = dist[s.pos.y * plan.width + s.pos.x] as number;
    return v < 0 ? 9999 : v;
  };
  const postRank = (s: SpawnSlot): number => (s.post === 'back' || s.post === 'high' ? 0 : 1);
  const order = slots.map((s, i) => ({ s, i }));
  const casterAt = order.reduce((b, o) => (d(o.s) > d(b.s) || (d(o.s) === d(b.s) && (postRank(o.s) < postRank(b.s) || (postRank(o.s) === postRank(b.s) && o.i < b.i))) ? o : b));
  const casterD = d(casterAt.s);
  const pool = [...order.filter((o) => o !== casterAt).map((o) => o.s), ...(extraFor ? extraFor(casterAt.s, n * 3 + 4) : [])];
  if (pool.length < n) return null;
  const rest = pool
    .map((s, i) => ({ s, i }))
    .sort((a, b) => Number(d(a.s) >= casterD) - Number(d(b.s) >= casterD) || cheb(a.s.pos, casterAt.s.pos) - cheb(b.s.pos, casterAt.s.pos) || a.i - b.i);
  return { caster: casterAt.s, screen: rest.slice(0, n).map((o) => o.s) };
}

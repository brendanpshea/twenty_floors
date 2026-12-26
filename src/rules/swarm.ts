import type { Rng } from '../core/rng';
import type { FloorPlan, GridPos, MonsterDef, Size, SpawnSlot, ThemeId } from '../core/types';
import { CellKind } from '../core/types';
import { templatesFor } from './encounterTemplates';

/**
 * HOUSE RULE: swarm rooms. Now and then an ordinary combat room holds a crowd of weak monsters of one
 * family (a kobold pack, a rat swarm, a skeleton rank, a goblin war band ...) instead of the usual one to four.
 * Everything about it is in SWARM_TUNING, so `enabled: false` (or `chance: 0`) restores the old floors exactly.
 */
export interface SwarmTuning {
  enabled: boolean;
  /** Chance that an ordinary combat room is a swarm room (own dice, the floor's main stream is untouched). */
  chance: number;
  /** First floor with swarms (floor 1 stays a gentle start). */
  fromDepth: number;
  /** At most this many swarm rooms on a floor. */
  maxPerFloor: number;
  minCount: number;
  maxCount: number;
  /** Members have a challenge rating of at most this share of the strongest monster of the floor's cast (and at least minCr). */
  crFraction: number;
  minCr: number;
  /**
   * Danger of a crowd: the SRD encounter multiplier by group size (2014 DMG: 3-6 monsters x2, 7-10 x2.5). The swarm's
   * XP is bought so that XP x multiplier equals the room budget x `referenceMultiplier` (a normal room is 2-3 monsters,
   * about x1.5), times `budgetFactor` as the measured fine tuning.
   */
  multiplier: { upTo: number; mult: number }[];
  referenceMultiplier: number;
  budgetFactor: number;
  /** Fine tuning of the crowd's size by floor (index depth-1, the last value repeats; 0 = no swarms that floor): a level 2-3 hero faces a crowd's action economy with one attack and few hit points (measured on floors 2-3 against the shield Fighter, Paladin, Ranger and Wizard Knight). */
  budgetByDepth: number[];
  /** A swarm must spend at least this share of its XP allowance (a crowd of rats against a level 9 hero is no encounter). */
  minFill: number;
  /** A member must be able to hit the hero's expected Armor Class on at least this share of attack rolls (20 always hits). */
  minHitChance: number;
  /** The hero's expected AC by floor (kit a: chain mail, shield and Defense, the gear schedule's armor tiers and +N). */
  expectedAc: number[];
  /** Only creatures of these types come in crowds (no lone fey, oozes, plants, constructs ...), and of at most this size (a crowd of Large monsters cannot stand in a room). */
  types: string[];
  maxSize: Size;
  /** Never in a crowd whatever their type (single creatures of legend). */
  never: string[];
  /** Chance that a swarm swaps up to a third of its members for another weak kind of the same family. */
  mixChance: number;
}

export const SWARM_TUNING: SwarmTuning = {
  enabled: true,
  chance: 1 / 10,
  fromDepth: 2,
  maxPerFloor: 1,
  minCount: 5,
  maxCount: 10,
  crFraction: 0.5,
  minCr: 0.125,
  multiplier: [
    { upTo: 2, mult: 1.5 },
    { upTo: 6, mult: 2 },
    { upTo: 10, mult: 2.5 },
    { upTo: 14, mult: 3 },
  ],
  referenceMultiplier: 1.5,
  budgetFactor: 1,
  budgetByDepth: [1, 0.5, 0, 1],
  minFill: 0.5,
  minHitChance: 0.2,
  expectedAc: [19, 19, 20, 21, 22, 22, 22, 22, 22, 23, 23, 23, 23, 23, 23, 25, 25, 25, 25, 26],
  types: ['humanoid', 'beast', 'undead', 'fiend', 'monstrosity', 'fey', 'dragon'],
  never: ['dryad', 'satyr', 'will_o_wisp', 'swarm_of_venomous_snakes'],
  maxSize: 'medium',
  mixChance: 0.5,
};

const SIZES: Size[] = ['tiny', 'small', 'medium', 'large', 'huge'];

export function swarmMultiplier(n: number): number {
  const rows = SWARM_TUNING.multiplier;
  return (rows.find((r) => n <= r.upTo) ?? (rows[rows.length - 1] as { mult: number })).mult;
}

/** Share of attack rolls on which the monster hits an AC; 1 when it has no attack roll (area and save attacks need no bonus). */
export function hitChanceAgainst(m: MonsterDef, ac: number): number {
  const bonuses = m.actions.filter((a) => a.attack).map((a) => (a.attack as { bonus: number }).bonus);
  if (bonuses.length === 0) return 1;
  const need = ac - Math.max(...bonuses);
  return Math.min(1, Math.max(0.05, (21 - need) / 20));
}

/**
 * The chance a crowd member lands a hit on the hero: the plain chance, or with advantage (`1 - (1 - p)^2`) for a kind whose
 * advantage is always on in a crowd (Pack Tactics: allies are always next to the target).
 */
export function swarmHitChance(m: MonsterDef, ac: number): number {
  const p = hitChanceAgainst(m, ac);
  return m.traits.includes('packTactics') ? 1 - (1 - p) * (1 - p) : p;
}

export function expectedHeroAc(depth: number): number {
  const t = SWARM_TUNING.expectedAc;
  return t[Math.min(Math.max(depth, 1), t.length) - 1] as number;
}

/** The weak kinds a floor's swarm may be made of, given the monsters allowed on the floor and its cast. */
export function swarmCandidates(eligible: MonsterDef[], cast: MonsterDef[], depth: number): MonsterDef[] {
  const s = SWARM_TUNING;
  const top = Math.max(...cast.map((m) => m.cr), s.minCr);
  const crCap = Math.max(top * s.crFraction, s.minCr);
  const ac = expectedHeroAc(depth);
  return eligible.filter((m) => m.role !== 'boss' && m.role !== 'elite' && s.types.includes(m.type) && !s.never.includes(m.id) && SIZES.indexOf(m.size) <= SIZES.indexOf(s.maxSize) && m.cr >= s.minCr && m.cr <= crCap && swarmHitChance(m, ac) >= s.minHitChance);
}

/** The room budget a swarm is bought from: the ordinary room's, smaller on floors 2-3. */
export function swarmBudget(depth: number, roomBudget: number): number {
  const t = SWARM_TUNING.budgetByDepth;
  return roomBudget * (t[Math.min(Math.max(depth, 1), t.length) - 1] as number);
}

/** The XP a swarm of n of a kind may cost in a room of this budget (XP x the crowd multiplier stays within the room's reference danger). */
export function swarmXpCap(roomBudget: number, n: number): number {
  const s = SWARM_TUNING;
  return (roomBudget * s.referenceMultiplier * s.budgetFactor * 1.1) / swarmMultiplier(n);
}

/** How many of a kind a room budget buys as a crowd: the largest n in [minCount, limit] within budget. 0 when not even minCount fit. */
export function swarmCount(xp: number, roomBudget: number, limit: number): number {
  const s = SWARM_TUNING;
  for (let n = Math.min(s.maxCount, limit); n >= s.minCount; n--) if (n * xp <= swarmXpCap(roomBudget, n)) return n;
  return 0;
}

/**
 * Pick a swarm: one main kind (weighted to the theme's templates and to the kinds that fill the budget) and, now and then,
 * a few of a related weak kind. `limit` is the number of places the room has. Returns [] when no weak kind fits the budget.
 */
export function pickSwarm(cands: MonsterDef[], theme: ThemeId, roomBudget: number, limit: number, weights: Record<string, number>, rng: Rng): MonsterDef[] {
  const s = SWARM_TUNING;
  const opts = cands.map((m) => ({ m, n: swarmCount(m.xp, roomBudget, limit) })).filter((o) => o.n >= s.minCount && o.n * o.m.xp >= swarmXpCap(roomBudget, o.n) * s.minFill);
  if (opts.length === 0) return [];
  const templates = templatesFor(theme);
  const family = new Set(templates.flatMap((t) => [t.leader, ...t.members]));
  const weighted = opts.map((o) => {
    const fill = Math.min(1, (o.n * o.m.xp) / swarmXpCap(roomBudget, o.n));
    return (family.has(o.m.id) ? 2 : 1) * Math.max(weights[o.m.id] ?? 1, 0.5) * fill * fill;
  });
  const main = rng.weighted(opts, weighted);
  const n = rng.int(Math.max(s.minCount, Math.ceil(main.n * 0.75)), main.n);
  const group: MonsterDef[] = Array.from({ length: n }, () => main.m);
  if (rng.chance(s.mixChance)) {
    const kin = (m: MonsterDef): boolean => m.type === main.m.type || templates.some((t) => [t.leader, ...t.members].includes(main.m.id) && [t.leader, ...t.members].includes(m.id));
    const friends = opts.map((o) => o.m).filter((m) => m.id !== main.m.id && kin(m));
    if (friends.length > 0) {
      const other = rng.pick(friends);
      const swap = Math.min(Math.floor(n / 3), rng.int(1, 3));
      for (let i = 0; i < swap; i++) group[n - 1 - i] = other;
    }
  }
  return group;
}

/**
 * Extra standing places for a swarm that has more members than the room's formation has slots: walkable floor cells of the
 * room, free of props, spawns, doors, stairs and rest sites, nearest to the formation first (the crowd stays together).
 */
export function extraSwarmCells(plan: FloorPlan, roomId: number, taken: SpawnSlot[], want: number): SpawnSlot[] {
  if (want <= 0) return [];
  const { width: w, height: h } = plan;
  const blocked = new Set<number>();
  for (const p of plan.props) if (p.blocking) blocked.add(p.pos.y * w + p.pos.x);
  for (const s of plan.spawns) blocked.add(s.pos.y * w + s.pos.x);
  for (const p of [plan.entrance, plan.exit, ...plan.restSpots]) blocked.add(p.y * w + p.x);
  const room = plan.rooms.find((r) => r.id === roomId);
  const anchors: GridPos[] = taken.length > 0 ? taken.map((s) => s.pos) : room ? [room.center] : [];
  if (anchors.length === 0) return [];
  const nearDoor = (x: number, y: number): boolean => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && plan.kinds[ny * w + nx] === CellKind.Door) return true;
      }
    }
    return false;
  };
  const cands: { pos: GridPos; d: number }[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (plan.roomIds[i] !== roomId || plan.kinds[i] !== CellKind.Floor || blocked.has(i) || nearDoor(x, y)) continue;
      let d = Infinity;
      let e = 0;
      for (const a of anchors) {
        const dd = Math.max(Math.abs(a.x - x), Math.abs(a.y - y));
        if (dd < d) {
          d = dd;
          e = Math.abs((plan.elevation[a.y * w + a.x] as number) - (plan.elevation[i] as number));
        }
      }
      if (e > 1) continue;
      cands.push({ pos: { x, y }, d });
    }
  }
  cands.sort((a, b) => a.d - b.d || a.pos.y - b.pos.y || a.pos.x - b.pos.x);
  return cands.slice(0, want).map((c) => ({ pos: c.pos, roomId, role: 'monster' as const }));
}

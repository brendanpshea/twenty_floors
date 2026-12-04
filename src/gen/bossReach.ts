import { MAX_STEP_UP, type FloorPlan } from '../core/types';
import { isWalkKind } from './grid';
import { buildCost } from './nav';
import { lineOfSight } from './sight';

/** What lies between the entrance and the boss room, along the shortest walk. */
export interface BossReach {
  /** Steps of the shortest walk from the entrance cell to the boss room's doorway (-1: unreachable). */
  walk: number;
  /** Rooms entered on that walk, the entrance and boss rooms excluded. */
  rooms: number;
  /** Of those, the combat rooms. */
  combat: number;
  /** Whether the entrance cell sees any cell of the boss room. */
  seen: boolean;
  /** Graph distance (rooms) from the entrance room to the boss room. */
  graph: number;
  /** Straight-line (Chebyshev) cells from the entrance to the nearest boss-room cell (information only). */
  line: number;
  /** Ids of the rooms entered on the walk. */
  path: number[];
  /** Cells of the shortest walk (indices), entrance first. */
  cells: number[];
}

/** What the way from the entrance to the boss must hold (see bossFarProblems). */
export const BOSS_FAR = {
  /** Rooms (other than entrance and boss) the shortest walk passes through, and how many of them are fights; both are scaled down on small floors. */
  rooms: 3,
  combat: 2,
  /** Walk steps from the entrance cell to the boss doorway. */
  walk: 30,
  /** Share of the floor's monsters (slots outside the entrance and boss rooms) that stand in rooms the shortest walk enters. */
  share: 0.5,
  /** Chest slots in a room the walk enters, or within `chestReach` cells of the walk. */
  chests: 1,
  chestReach: 8,
};

/** Straight-line (Chebyshev) cells from `entrance` to the nearest walkable cell of the boss room, and whether any such cell is in view of it. */
export function bossGap(kinds: Uint8Array, roomIds: Int16Array, w: number, entrance: { x: number; y: number }, bossId: number, b: { x0: number; y0: number; x1: number; y1: number }): { line: number; seen: boolean } {
  let line = 999;
  let seen = false;
  for (let y = b.y0; y <= b.y1; y++) {
    for (let x = b.x0; x <= b.x1; x++) {
      if (roomIds[y * w + x] !== bossId || !isWalkKind(kinds[y * w + x] as number)) continue;
      line = Math.min(line, Math.max(Math.abs(x - entrance.x), Math.abs(y - entrance.y)));
      if (!seen && lineOfSight(kinds, w, entrance.x, entrance.y, x, y)) seen = true;
    }
  }
  return { line, seen };
}

/** Walk, rooms and fights between the entrance and the boss room (shortest walk, the plan's own movement rules). */
export function bossReach(plan: FloorPlan): BossReach | null {
  const boss = plan.rooms.find((r) => r.role === 'boss');
  if (!boss) return null;
  const { width: w, height: h } = plan;
  const cost = buildCost(plan);
  const start = plan.entrance.y * w + plan.entrance.x;
  const dist = new Int32Array(w * h).fill(-1);
  const par = new Int32Array(w * h).fill(-1);
  const q = new Int32Array(w * h);
  let qh = 0;
  let qt = 0;
  q[qt++] = start;
  dist[start] = 0;
  let hit = -1;
  while (qh < qt && hit < 0) {
    const i = q[qh++] as number;
    const x = i % w;
    const y = (i / w) | 0;
    for (let dy = -1; dy <= 1 && hit < 0; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if ((dist[j] as number) >= 0 || !cost[j] || !cost[i]) continue;
        const de = (plan.elevation[j] as number) - (plan.elevation[i] as number);
        if (de > MAX_STEP_UP || de < -MAX_STEP_UP) continue;
        if (dx !== 0 && dy !== 0 && (cost[i + dx] === 0 || cost[i + dy * w] === 0)) continue;
        dist[j] = (dist[i] as number) + 1;
        par[j] = i;
        q[qt++] = j;
        if (plan.roomIds[j] === boss.id) {
          hit = j;
          break;
        }
      }
    }
  }
  const { line, seen } = bossGap(plan.kinds, plan.roomIds, w, plan.entrance, boss.id, boss.bounds);
  const out: BossReach = { walk: -1, rooms: 0, combat: 0, seen, graph: boss.distanceFromEntrance, path: [], cells: [], line };
  const ent = plan.rooms.find((r) => r.role === 'entrance');
  if (hit < 0) return out;
  out.walk = dist[hit] as number;
  const rooms = new Set<number>();
  for (let i = par[hit] as number; i >= 0; i = par[i] as number) {
    const id = plan.roomIds[i] as number;
    if (id >= 0 && id !== boss.id && id !== ent?.id) rooms.add(id);
  }
  out.rooms = rooms.size;
  out.path = [...rooms];
  for (let i = hit; i >= 0; i = par[i] as number) out.cells.push(i);
  out.cells.reverse();
  for (const id of rooms) if (plan.rooms[id]?.role === 'combat') out.combat++;
  return out;
}

/** What the shortest walk must contain: scaled down for floors with few fights. */
export function bossFarNeeds(plan: FloorPlan): { rooms: number; combat: number; walk: number } {
  const fights = plan.rooms.filter((r) => r.role === 'combat').length;
  return { rooms: Math.min(BOSS_FAR.rooms, Math.max(1, fights - 1)), combat: Math.min(BOSS_FAR.combat, Math.max(1, fights - 2)), walk: BOSS_FAR.walk };
}

/** Problems with the way to the boss: too short, too empty, no chest near it, or the boss in view of the entrance. Empty when fair. */
export function bossFarProblems(plan: FloorPlan): string[] {
  const r = bossReach(plan);
  if (!r || r.walk < 0) return [];
  const need = bossFarNeeds(plan);
  const errs: string[] = [];
  if (r.seen) errs.push('boss room is in view of the entrance');
  if (r.graph < 2) errs.push('boss room is next to the entrance room');
  if (r.rooms < need.rooms) errs.push(`only ${r.rooms} rooms between entrance and boss (need ${need.rooms})`);
  if (r.combat < need.combat) errs.push(`only ${r.combat} fights between entrance and boss (need ${need.combat})`);
  if (r.walk < need.walk) errs.push(`boss doorway only ${r.walk} steps from the entrance (need ${need.walk})`);
  // A fair share of the floor lies on the way: most of its monsters, and a chest within reach of the walk.
  const slots = new Map<number, number>();
  for (const sp of plan.spawns) if (sp.role === 'monster') slots.set(sp.roomId, (slots.get(sp.roomId) ?? 0) + 1);
  const ent = plan.rooms.find((x) => x.role === 'entrance')?.id;
  let all = 0;
  for (const [id, n] of slots) if (id !== ent && plan.rooms[id]?.role !== 'boss') all += n;
  const on = r.path.reduce((a, id) => a + (slots.get(id) ?? 0), 0);
  if (all > 0 && on < BOSS_FAR.share * all) errs.push(`only ${on} of ${all} monsters lie on the way to the boss (need ${BOSS_FAR.share * 100}%)`);
  const w = plan.width;
  const onWalk = new Set(r.path);
  const near = plan.spawns.filter(
    (sp) => sp.role === 'chest' && (onWalk.has(sp.roomId) || r.cells.some((i) => Math.max(Math.abs((i % w) - sp.pos.x), Math.abs(((i / w) | 0) - sp.pos.y)) <= BOSS_FAR.chestReach)),
  ).length;
  if (near < BOSS_FAR.chests) errs.push(`only ${near} chests on or near the way to the boss (need ${BOSS_FAR.chests})`);
  return errs;
}

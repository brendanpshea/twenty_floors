import { MAX_STEP_UP, type FloorPlan } from '../core/types';
import { isWalkKind } from './grid';
import { buildCost } from './nav';
import { lineOfSight } from './sight';

/** How far the boss room lies from the entrance, along the shortest walk. */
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
  /** Straight-line (Chebyshev) cells from the entrance to the nearest boss-room cell. */
  line: number;
  /** Ids of the rooms entered on the walk. */
  path: number[];
}

/** The distance the boss room must keep from the entrance (see bossFarProblems). */
export const BOSS_FAR = {
  /** Rooms (other than entrance and boss) the shortest walk passes through, and how many of them are fights; both are scaled down on small floors. */
  rooms: 3,
  combat: 2,
  /** Walk steps from the entrance cell to the boss doorway. */
  walk: 30,
  /** Straight-line cells from the entrance to the nearest boss-room cell (the hero must not start next door through a wall, or across a chasm). */
  line: 10,
};

/** Smallest straight-line gap the entrance may leave to the boss room, in cells: scaled down for small grids. */
export function bossLineNeed(width: number, height: number): number {
  return Math.min(BOSS_FAR.line, Math.max(6, Math.floor(Math.max(width, height) * 0.34)));
}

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
  const out: BossReach = { walk: -1, rooms: 0, combat: 0, seen, graph: boss.distanceFromEntrance, path: [], line };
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
  for (const id of rooms) if (plan.rooms[id]?.role === 'combat') out.combat++;
  return out;
}

/** What the shortest walk must contain: scaled down for floors with few fights. */
export function bossFarNeeds(plan: FloorPlan): { rooms: number; combat: number; walk: number } {
  const fights = plan.rooms.filter((r) => r.role === 'combat').length;
  return { rooms: Math.min(BOSS_FAR.rooms, Math.max(1, fights - 1)), combat: Math.min(BOSS_FAR.combat, Math.max(1, fights - 2)), walk: BOSS_FAR.walk };
}

/** Problems with the boss room being too close to (or in view of) the entrance; empty when it is far enough. */
export function bossFarProblems(plan: FloorPlan): string[] {
  const r = bossReach(plan);
  if (!r || r.walk < 0) return [];
  const need = bossFarNeeds(plan);
  const errs: string[] = [];
  const lineNeed = bossLineNeed(plan.width, plan.height);
  if (r.seen) errs.push('boss room is in view of the entrance');
  if (r.line < lineNeed) errs.push(`boss room only ${r.line} cells from the entrance (need ${lineNeed})`);
  if (r.graph < 2) errs.push('boss room is next to the entrance room');
  if (r.rooms < need.rooms) errs.push(`only ${r.rooms} rooms between entrance and boss (need ${need.rooms})`);
  if (r.combat < need.combat) errs.push(`only ${r.combat} fights between entrance and boss (need ${need.combat})`);
  if (r.walk < need.walk) errs.push(`boss doorway only ${r.walk} steps from the entrance (need ${need.walk})`);
  return errs;
}

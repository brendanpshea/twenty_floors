import type { Rng } from '../core/rng';
import { CellKind, type FloorPlan, type GridPos, type LockedRoom } from '../core/types';
import { LOCK_RULE } from '../rules/vault';
import { buildCost, floodReach } from './nav';

/**
 * The floor's locked side room (rules: src/rules/vault.ts). A small dead-end treasure room, off the route from the entrance to the
 * boss, whose doorway is sealed by a locked door; the vault chest stands inside next to the room's ordinary chest. The floor's key
 * waits in one of its search caches (marked `holds: 'key'`, never one inside the sealed room) or, failing that, on the boss's body.
 *
 * A step after the caches, from its own rng stream, moving nothing: the layout, props and caches are as they were. The room must be
 * truly sealed by the door cells (a flood from the entrance with them blocked reaches none of the room) and the rest of the floor
 * (the stairs, every rest site, the key's cache) must stay reachable with the door shut, so the key is never behind its own lock.
 * Floors 1 and 20 (and any with no suitable room) have none.
 */

const walkable = (k: number): boolean => k === CellKind.Floor || k === CellKind.Water || k === CellKind.Door;

const cheb = (a: GridPos, b: GridPos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

interface Candidate {
  room: number;
  cells: number[];
  gate: number[];
}

/** The sealed rooms this floor could have: dead-end treasure rooms that a few cells of doorway seal off. Exposed for tests. */
export function lockCandidates(plan: FloorPlan): Candidate[] {
  const { width: w, height: h } = plan;
  const out: Candidate[] = [];
  const open = floodReach(plan, plan.entrance);
  const free = buildCost(plan);
  for (const r of plan.rooms) {
    if (r.role !== 'treasure' || r.neighbors.length !== 1) continue;
    const cells: number[] = [];
    for (let i = 0; i < plan.roomIds.length; i++) if (plan.roomIds[i] === r.id && walkable(plan.kinds[i] as number) && free[i] !== 0) cells.push(i);
    if (cells.length === 0 || cells.length > LOCK_RULE.maxArea) continue;
    // The doorway: the room's own cells with a walkable cell of another room straight beside them (a diagonal touch across a wall
    // corner is no way through); if that leaves a way in, the diagonal ones are shut too.
    const touching = (i: number, diagonal: boolean): boolean => {
      const x = i % w;
      const y = (i / w) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx === 0 && dy === 0) || (!diagonal && dx !== 0 && dy !== 0)) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (plan.roomIds[j] !== r.id && walkable(plan.kinds[j] as number)) return true;
        }
      }
      return false;
    };
    const inside = new Set(cells);
    const seals = (gate: number[]): boolean => {
      if (gate.length === 0 || gate.length > LOCK_RULE.maxGate) return false;
      const cost = buildCost(plan);
      for (const i of gate) cost[i] = 0;
      const sealed = floodReach(plan, plan.entrance, cost);
      if (cells.some((i) => sealed[i] === 1 && !gate.includes(i))) return false;
      for (let i = 0; i < sealed.length; i++) if (open[i] === 1 && sealed[i] !== 1 && !inside.has(i)) return false;
      return true;
    };
    let gate = cells.filter((i) => touching(i, false));
    if (!seals(gate)) gate = cells.filter((i) => touching(i, true));
    if (!seals(gate)) continue;
    // Nothing the hero needs may be inside.
    const at = (p: GridPos): boolean => inside.has(p.y * w + p.x);
    if (at(plan.entrance) || at(plan.exit) || plan.restSpots.some(at)) continue;
    if (!cells.every((i) => open[i] === 1)) continue;
    out.push({ room: r.id, cells, gate });
  }
  return out;
}

/** Choose the locked room, its vault chest cell and its key's hiding place; null when the floor has none. Sets `holds: 'key'` on the cache. */
export function placeLock(plan: FloorPlan, rng: Rng): LockedRoom | null {
  const depth = plan.depth;
  if (depth < LOCK_RULE.minDepth || depth > LOCK_RULE.maxDepth || plan.theme === 'lair' || plan.lair) return null;
  const { width: w } = plan;
  if (!rng.fork('chance').chance(LOCK_RULE.chance)) return null;
  const cands = lockCandidates(plan);
  if (cands.length === 0) return null;
  // The smallest rooms first (a closet, not a hall); among those about as small, a random one.
  const smallest = Math.min(...cands.map((c) => c.cells.length));
  const near = cands.filter((c) => c.cells.length <= smallest * 1.4 + 2);
  const pick = rng.fork('room').pick(near);

  // The vault chest: a free floor cell inside, away from the door and the ordinary chest.
  const gateSet = new Set(pick.gate);
  const gatePos = pick.gate.map((i) => ({ x: i % w, y: (i / w) | 0 }));
  const chestSlots = plan.spawns.filter((s) => s.role === 'chest' && pick.cells.includes(s.pos.y * w + s.pos.x)).map((s) => s.pos);
  const propAt = new Set(plan.props.map((p) => p.pos.y * w + p.pos.x));
  const hazards = new Set((plan.hazards ?? []).map((p) => p.pos.y * w + p.pos.x));
  const crng = rng.fork('chest');
  const spots = pick.cells
    .filter((i) => plan.kinds[i] === CellKind.Floor && !gateSet.has(i) && !propAt.has(i) && !hazards.has(i))
    .map((i) => ({ i, pos: { x: i % w, y: (i / w) | 0 } }))
    .filter((c) => gatePos.every((g) => cheb(g, c.pos) >= 2) && chestSlots.every((s) => cheb(s, c.pos) >= 2))
    .map((c) => ({ ...c, score: Math.min(...gatePos.map((g) => cheb(g, c.pos))) + crng.next() * 1.5 }))
    .sort((a, b) => b.score - a.score || a.i - b.i);
  let chest: GridPos | null = null;
  for (const s of spots) {
    // Both chests must stay reachable from the doorway with each standing in its cell.
    const cost = buildCost(plan);
    cost[s.i] = 0;
    for (const c of chestSlots) cost[c.y * w + c.x] = 0;
    const reach = floodReach(plan, gatePos[0] as GridPos, cost);
    const beside = (p: GridPos): boolean => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx !== 0 || dy !== 0) && reach[(p.y + dy) * w + p.x + dx] === 1) return true;
      return false;
    };
    if (beside(s.pos) && chestSlots.every(beside)) {
      chest = s.pos;
      break;
    }
  }
  if (!chest) return null;

  // The key: a cache the hero can reach with the door shut, else the boss.
  const cost = buildCost(plan);
  for (const i of pick.gate) cost[i] = 0;
  const sealed = floodReach(plan, plan.entrance, cost);
  const caches = plan.caches ?? [];
  const usable: number[] = [];
  caches.forEach((c, i) => {
    if (pick.cells.includes(c.pos.y * w + c.pos.x)) return;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx !== 0 || dy !== 0) && sealed[(c.pos.y + dy) * w + c.pos.x + dx] === 1) { usable.push(i); return; }
  });
  const krng = rng.fork('key');
  let key: LockedRoom['key'] = { in: 'boss' };
  if (usable.length > 0 && krng.chance(LOCK_RULE.keyInCache)) {
    const i = krng.weighted(usable, usable.map((u) => (caches[u]?.trap ? LOCK_RULE.trappedWeight : 1)));
    (caches[i] as NonNullable<FloorPlan['caches']>[number]).holds = 'key';
    key = { in: 'cache', cache: i };
  }
  return { room: pick.room, gate: gatePos.sort((a, b) => a.y - b.y || a.x - b.x), chest, key, forceDc: LOCK_RULE.forceDc(depth) };
}

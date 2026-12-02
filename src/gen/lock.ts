import type { Rng } from '../core/rng';
import { CellKind, type FloorPlan, type GridPos, type KeySource, type LockedRoom, type Room } from '../core/types';
import { LOCK_RULE } from '../rules/vault';
import { buildCost, floodReach } from './nav';

/**
 * The floor's lock (rules: src/rules/vault.ts). Two kinds, one door: a VAULT (a small dead-end treasure room off the route, the vault
 * chest inside next to the room's ordinary chest) or, on some floors from 3, the BOSS door (the boss room's doorway, with the stairs
 * beyond it). The key is earned in plain sight, never hidden: a guard room (a combat room that, once cleared, shows a small key chest on
 * a cell chosen here) or a key-carrier (a combat room whose strongest foe wears it; the game picks the foe once monsters are placed).
 *
 * A step after the caches, from its own rng stream, moving nothing: the layout, props and caches are as they were. The room must be
 * truly sealed by the door cells (a flood from the entrance with them blocked reaches none of the room) and the rest of the floor
 * (every rest site, the key's room, and on a vault floor the stairs) must stay reachable with the door shut, so the key is never behind
 * its own lock. Floors 1 and 20 (and any with no suitable room or key room) have none.
 */

const walkable = (k: number): boolean => k === CellKind.Floor || k === CellKind.Water || k === CellKind.Door;

const cheb = (a: GridPos, b: GridPos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

interface Candidate {
  room: number;
  cells: number[];
  gate: number[];
}

/**
 * The room `r` sealed by a few cells of doorway, or null. `boss` rooms may be big and hold the stairs; a vault is a small room that holds
 * nothing the hero needs (not the entrance, the stairs or a rest site).
 */
function sealed(plan: FloorPlan, r: Room, open: Uint8Array, free: Uint8Array, boss: boolean): Candidate | null {
  const { width: w, height: h } = plan;
  const cells: number[] = [];
  for (let i = 0; i < plan.roomIds.length; i++) if (plan.roomIds[i] === r.id && walkable(plan.kinds[i] as number) && free[i] !== 0) cells.push(i);
  if (cells.length === 0 || (!boss && cells.length > LOCK_RULE.maxArea)) return null;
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
    const cost = free.slice();
    for (const i of gate) cost[i] = 0;
    const shut = floodReach(plan, plan.entrance, cost);
    if (cells.some((i) => shut[i] === 1 && !gate.includes(i))) return false;
    for (let i = 0; i < shut.length; i++) if (open[i] === 1 && shut[i] !== 1 && !inside.has(i)) return false;
    return true;
  };
  let gate = cells.filter((i) => touching(i, false));
  if (!seals(gate)) gate = cells.filter((i) => touching(i, true));
  if (!seals(gate)) return null;
  // Nothing the hero needs may be inside (the boss room holds the stairs by design, but never the way in or a rest site).
  const at = (p: GridPos): boolean => inside.has(p.y * w + p.x);
  if (at(plan.entrance) || plan.restSpots.some(at)) return null;
  if (!boss && at(plan.exit)) return null;
  if (!cells.every((i) => open[i] === 1)) return null;
  return { room: r.id, cells, gate };
}

/** The sealed rooms this floor could have as a vault: dead-end treasure rooms that a few cells of doorway seal off. Exposed for tests. */
export function lockCandidates(plan: FloorPlan): Candidate[] {
  const open = floodReach(plan, plan.entrance);
  const free = buildCost(plan);
  const out: Candidate[] = [];
  for (const r of plan.rooms) {
    if (r.role !== 'treasure' || r.neighbors.length !== 1) continue;
    const c = sealed(plan, r, open, free, false);
    if (c) out.push(c);
  }
  return out;
}

/** The boss room as a sealed room (its doorway the gate), or null. The boss room is a dead end that holds the stairs. Exposed for tests. */
export function bossDoorCandidate(plan: FloorPlan): Candidate | null {
  const r = plan.rooms.find((x) => x.role === 'boss');
  if (!r || r.neighbors.length !== 1) return null;
  return sealed(plan, r, floodReach(plan, plan.entrance), buildCost(plan), true);
}

/** Where a guard room's key chest stands: a free floor cell of the room, off the doorways, that blocks nothing; null when there is none. */
function chestCellFor(plan: FloorPlan, room: Room, shut: Uint8Array, cost: Uint8Array, rng: Rng): GridPos | null {
  const { width: w } = plan;
  const taken = new Set<number>([...plan.props.map((p) => p.pos.y * w + p.pos.x), ...plan.spawns.map((s) => s.pos.y * w + s.pos.x), ...(plan.hazards ?? []).map((p) => p.pos.y * w + p.pos.x)]);
  for (const p of [plan.entrance, plan.exit, ...plan.restSpots, ...(plan.caches ?? []).map((c) => c.pos)]) taken.add(p.y * w + p.x);
  const doors: GridPos[] = [];
  for (let i = 0; i < plan.kinds.length; i++) if (plan.kinds[i] === CellKind.Door) doors.push({ x: i % w, y: (i / w) | 0 });
  const spots: { i: number; pos: GridPos; score: number }[] = [];
  for (let i = 0; i < plan.roomIds.length; i++) {
    if (plan.roomIds[i] !== room.id || plan.kinds[i] !== CellKind.Floor || taken.has(i) || shut[i] !== 1 || cost[i] === 0) continue;
    const pos = { x: i % w, y: (i / w) | 0 };
    if (doors.some((d) => cheb(d, pos) <= 1)) continue;
    spots.push({ i, pos, score: -cheb(pos, room.center) + rng.next() * 1.5 });
  }
  spots.sort((a, b) => b.score - a.score || a.i - b.i);
  for (const s of spots.slice(0, 12)) {
    // The chest is a body in the way: everything the hero could reach with the door shut must still be reachable, with a free cell beside it.
    const c2 = cost.slice();
    c2[s.i] = 0;
    const reach = floodReach(plan, plan.entrance, c2);
    let ok = true;
    for (let i = 0; i < reach.length && ok; i++) if (shut[i] === 1 && i !== s.i && reach[i] !== 1) ok = false;
    let beside = false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && reach[(s.pos.y + dy) * w + s.pos.x + dx] === 1) beside = true;
    if (ok && beside) return s.pos;
  }
  return null;
}

/** Choose where the key is earned: a guard room's chest or a key-carrier, in a combat room the hero reaches with the door shut. Null when none. */
function placeKey(plan: FloorPlan, gate: number[], lockRoom: number, rng: Rng): KeySource | null {
  const w = plan.width;
  const cost = buildCost(plan);
  for (const i of gate) cost[i] = 0;
  // The floor's closed chests and campfires stand in the hero's way until it opens or rests at them: the key's room must be reachable round them.
  for (const b of [...plan.spawns.filter((x) => x.role === 'chest').map((x) => x.pos), ...plan.restSpots]) cost[b.y * w + b.x] = 0;
  const shut = floodReach(plan, plan.entrance, cost);
  const rooms = plan.rooms.filter((r) => r.role === 'combat' && r.id !== lockRoom && shut[r.center.y * w + r.center.x] === 1 && plan.spawns.some((s) => s.roomId === r.id && s.role === 'monster'));
  if (rooms.length === 0) return null;
  const krng = rng.fork('key');
  const wantGuard = krng.chance(LOCK_RULE.guardShare);
  if (wantGuard) {
    const guards: { room: Room; chest: GridPos }[] = [];
    for (const r of rooms) {
      const chest = chestCellFor(plan, r, shut, cost, krng.fork(`chest:${r.id}`));
      if (chest) guards.push({ room: r, chest });
    }
    if (guards.length > 0) {
      const g = krng.pick(guards);
      return { in: 'guard', room: g.room.id, chest: g.chest };
    }
  }
  return { in: 'carrier', room: krng.pick(rooms).id };
}

/** Choose the floor's lock (a vault or the boss door), its door cells and where its key is earned; null when the floor has none. */
export function placeLock(plan: FloorPlan, rng: Rng): LockedRoom | null {
  const depth = plan.depth;
  if (depth < LOCK_RULE.minDepth || depth > LOCK_RULE.maxDepth || plan.theme === 'lair' || plan.lair) return null;
  const { width: w } = plan;
  const forceDc = LOCK_RULE.forceDc(depth);
  const toPos = (gate: number[]): GridPos[] => gate.map((i) => ({ x: i % w, y: (i / w) | 0 })).sort((a, b) => a.y - b.y || a.x - b.x);

  // The boss door: on some floors the boss room's doorway is the lock.
  if (depth >= LOCK_RULE.bossDoorMinDepth && rng.fork('kind').chance(LOCK_RULE.bossDoorChance)) {
    const c = bossDoorCandidate(plan);
    const key = c ? placeKey(plan, c.gate, c.room, rng) : null;
    if (c && key) return { kind: 'boss', room: c.room, gate: toPos(c.gate), key, forceDc };
  }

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
  const key = placeKey(plan, pick.gate, pick.room, rng);
  if (!key) return null;
  return { kind: 'vault', room: pick.room, gate: gatePos.sort((a, b) => a.y - b.y || a.x - b.x), chest, key, forceDc };
}

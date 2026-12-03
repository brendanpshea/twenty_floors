import { HAZARD_TUNING, hazardsFor, slimeFor, type PlacedHazard } from '../core/hazards';
import { Rng, hashSeed } from '../core/rng';
import { CellKind, type FloorPlan, type GridPos } from '../core/types';
import { floodReach, buildCost } from './nav';

/**
 * Placement of the deep floors' hazards (src/core/hazards.ts): a step at the end of floor generation, from its own rng stream
 * (hashSeed of the floor seed), so it never moves anything else and the same seed always gives the same hazards. With the switch
 * off, on floors above HAZARD_TUNING.minDepth or on a theme without an entry in the table, it does nothing.
 *
 * Rules, for every kind: only on plain Floor cells with no prop; never on a door cell, on or beside the stairs, the entrance, a
 * rest site, a chest or a monster's formation slot; never in the entrance room; and the floor must stay connected with every
 * hazard cell treated as blocked (the same flood the validator runs), so nobody is ever forced to step on one.
 */

const cheb = (a: GridPos, b: GridPos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

interface Ctx {
  plan: FloorPlan;
  rng: Rng;
  w: number;
  h: number;
  /** Cells that may never hold a hazard (props, doors, stairs, entrance, rest spots, chests, formation slots). */
  banned: Uint8Array;
  /** Cells within the keep-clear distance of those that matter (the vent's blast must not reach them). */
  near: Uint8Array;
  /** Cells taken by a hazard already. */
  taken: Uint8Array;
  roleOf: Map<number, string>;
}

function idx(c: Ctx, p: GridPos): number {
  return p.y * c.w + p.x;
}

function buildCtx(plan: FloorPlan, rng: Rng): Ctx {
  const { width: w, height: h } = plan;
  const banned = new Uint8Array(w * h);
  const near = new Uint8Array(w * h);
  const mark = (arr: Uint8Array, p: GridPos, r: number): void => {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = p.x + dx;
        const y = p.y + dy;
        if (x >= 0 && y >= 0 && x < w && y < h) arr[y * w + x] = 1;
      }
    }
  };
  for (const p of plan.props) mark(banned, p.pos, 0);
  for (let i = 0; i < w * h; i++) if (plan.kinds[i] === CellKind.Door) banned[i] = 1;
  mark(banned, plan.entrance, 2);
  mark(banned, plan.exit, 2);
  for (const r of plan.restSpots) mark(banned, r, 1);
  for (const s of plan.spawns) mark(banned, s.pos, s.role === 'chest' || s.role === 'boss' ? 1 : 0);
  // The blast of a vent covers its neighbours: slots and doors are kept out of the blast, not just off the vent cell.
  for (const s of plan.spawns) mark(near, s.pos, 1);
  for (let i = 0; i < w * h; i++) if (plan.kinds[i] === CellKind.Door) mark(near, { x: i % w, y: (i / w) | 0 }, 1);
  return { plan, rng, w, h, banned, near, taken: new Uint8Array(w * h), roleOf: new Map(plan.rooms.map((r) => [r.id, r.role])) };
}

/** Plain floor cells a hazard may stand on, in rooms other than the entrance room. */
function candidates(c: Ctx, opts: { passages?: boolean } = {}): GridPos[] {
  const out: GridPos[] = [];
  for (let y = 0; y < c.h; y++) {
    for (let x = 0; x < c.w; x++) {
      const i = y * c.w + x;
      if (c.plan.kinds[i] !== CellKind.Floor || c.banned[i] || c.taken[i]) continue;
      const room = c.plan.roomIds[i] as number;
      const role = room >= 0 ? c.roleOf.get(room) : undefined;
      if (role === 'entrance') continue;
      if (room < 0 && !opts.passages) continue;
      // The lair's own hazards stay in the dragon's room.
      if (c.plan.lair && room !== c.plan.lair.bossRoom) continue;
      out.push({ x, y });
    }
  }
  return out;
}

function walkNeighbours(c: Ctx, p: GridPos): number {
  let n = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const x = p.x + dx;
      const y = p.y + dy;
      if (x < 0 || y < 0 || x >= c.w || y >= c.h) continue;
      const k = c.plan.kinds[y * c.w + x];
      if (k === CellKind.Floor || k === CellKind.Water || k === CellKind.Door) n++;
    }
  }
  return n;
}

function nextTo(c: Ctx, p: GridPos, kind: number): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = p.x + dx;
      const y = p.y + dy;
      if ((dx !== 0 || dy !== 0) && x >= 0 && y >= 0 && x < c.w && y < c.h && c.plan.kinds[y * c.w + x] === kind) return true;
    }
  }
  return false;
}

/**
 * True when everything the entrance could reach before is still reachable with `blocked` (hazard cells) closed: the exit, every
 * rest spot and every spawn slot stay on the same island.
 */
export function stillConnected(plan: FloorPlan, blocked: readonly GridPos[], base?: Uint8Array): boolean {
  const cost = buildCost(plan);
  const open = base ?? floodReach(plan, plan.entrance, cost);
  for (const p of blocked) cost[p.y * plan.width + p.x] = 0;
  const now = floodReach(plan, plan.entrance, cost);
  const hz = new Set(blocked.map((p) => p.y * plan.width + p.x));
  for (let i = 0; i < open.length; i++) if (open[i] && !now[i] && !hz.has(i)) return false;
  return true;
}

/** Roll the floor's hazards and store them on the plan (`plan.hazards`, absent when there are none). */
export function placeHazards(plan: FloorPlan): void {
  const spec = hazardsFor(plan.depth, plan.theme, plan.lair?.colour) ?? {};
  const slime = slimeFor(plan.depth, plan.theme, plan.lair?.colour);
  if (Object.keys(spec).length === 0 && !slime) return;
  const rng = new Rng(hashSeed(plan.seed, `hazards:${plan.theme}:${plan.depth}`));
  const c = buildCtx(plan, rng);
  const base = floodReach(plan, plan.entrance);
  const placed: PlacedHazard[] = [];
  const blockedCells = (): GridPos[] => placed.map((h) => h.pos);
  const tryAdd = (h: Omit<PlacedHazard, 'id'>): boolean => {
    const next = [...blockedCells(), h.pos];
    if (!stillConnected(plan, next, base)) return false;
    placed.push({ ...h, id: `hz_${placed.length}` });
    c.taken[idx(c, h.pos)] = 1;
    return true;
  };
  const count = (r: [number, number]): number => rng.int(r[0], r[1]);

  if (spec.vents && spec.vents.count[1] > 0) {
    const want = count(spec.vents.count);
    const pool = candidates(c).filter((p) => !c.near[idx(c, p)] && walkNeighbours(c, p) >= 5);
    // Vents sit in different rooms where they can: take cells in random order, preferring rooms without a vent yet.
    const used = new Set<number>();
    for (let tries = 0; placed.filter((x) => x.kind === 'vent').length < want && pool.length > 0 && tries < 400; tries++) {
      const fresh = pool.filter((p) => !used.has(plan.roomIds[idx(c, p)] as number));
      const p = rng.pick(fresh.length > 0 ? fresh : pool);
      pool.splice(pool.indexOf(p), 1);
      if (placed.some((o) => o.kind === 'vent' && cheb(o.pos, p) < 3)) continue;
      const period = rng.pick(HAZARD_TUNING.vent.periods);
      if (tryAdd({ kind: 'vent', pos: p, element: spec.vents.element, period, phase: rng.int(0, period - 1), label: spec.vents.label })) used.add(plan.roomIds[idx(c, p)] as number);
    }
  }

  if (spec.cracks && spec.cracks.count[1] > 0) {
    const want = count(spec.cracks.count);
    const all = candidates(c);
    // Cracked tiles go where the fighting is: weighted toward the middle of a room (within 4 cells of its centre), then toward chasm
    // and pool edges (the floor over a void); a tile often gets a cracked neighbour.
    const centre = (p: GridPos): number => {
      const room = plan.rooms[plan.roomIds[idx(c, p)] as number];
      return room ? cheb(room.center, p) : 9;
    };
    const weight = (p: GridPos): number => (centre(p) <= 4 ? 3 : 1) * (nextTo(c, p, CellKind.Chasm) || nextTo(c, p, CellKind.Water) ? 2 : 1);
    const pool = all.slice();
    let made = 0;
    for (let tries = 0; made < want && tries < 400 && pool.length > 0; tries++) {
      const p = rng.weighted(pool, pool.map(weight));
      pool.splice(pool.indexOf(p), 1);
      if (c.taken[idx(c, p)] || c.banned[idx(c, p)]) continue;
      if (tryAdd({ kind: 'crack', pos: p, label: spec.cracks.label })) made++;
      if (made < want && rng.chance(0.5)) {
        const nb = pool.filter((q) => cheb(q, p) === 1 && plan.roomIds[idx(c, q)] === plan.roomIds[idx(c, p)]);
        const q = nb.length > 0 ? rng.pick(nb) : undefined;
        if (q && !c.taken[idx(c, q)] && tryAdd({ kind: 'crack', pos: q, label: spec.cracks.label })) {
          pool.splice(pool.indexOf(q), 1);
          made++;
        }
      }
    }
  }

  if (spec.thin && spec.thin.count[1] > 0) {
    const total = count(spec.thin.count);
    const patches = Math.max(1, Math.min(count(spec.thin.patches), Math.floor(total / 2)));
    const pool = candidates(c);
    const sizes = Array.from({ length: patches }, (_, i) => Math.floor(total / patches) + (i < total % patches ? 1 : 0));
    const usedRooms = new Set<number>();
    for (let pi = 0; pi < patches; pi++) {
      for (let attempt = 0; attempt < 30; attempt++) {
        const fresh = pool.filter((p) => !c.taken[idx(c, p)] && !usedRooms.has(plan.roomIds[idx(c, p)] as number));
        const from = fresh.length > 0 ? fresh : pool.filter((p) => !c.taken[idx(c, p)]);
        if (from.length === 0) break;
        const seed = rng.pick(from);
        // Grow a blob from the seed over free candidate cells of the same room.
        const room = plan.roomIds[idx(c, seed)] as number;
        const blob: GridPos[] = [seed];
        const inBlob = new Set([idx(c, seed)]);
        for (let guard = 0; blob.length < sizes[pi]! && guard < 60; guard++) {
          const from2 = rng.pick(blob);
          const d = rng.pick([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const);
          const q = { x: from2.x + d[0], y: from2.y + d[1] };
          if (q.x < 0 || q.y < 0 || q.x >= c.w || q.y >= c.h) continue;
          const qi = idx(c, q);
          if (inBlob.has(qi) || c.taken[qi] || c.banned[qi] || plan.kinds[qi] !== CellKind.Floor || plan.roomIds[qi] !== room) continue;
          inBlob.add(qi);
          blob.push(q);
        }
        if (blob.length < Math.min(2, sizes[pi]!)) continue;
        if (!stillConnected(plan, [...blockedCells(), ...blob], base)) continue;
        for (const q of blob) {
          placed.push({ id: `hz_${placed.length}`, kind: 'thinIce', pos: q, patch: pi, label: spec.thin.label });
          c.taken[idx(c, q)] = 1;
        }
        usedRooms.add(room);
        break;
      }
    }
  }

  if (slime) placeSlime(c, slime, placed, base);

  if (placed.length > 0) plan.hazards = placed;
}

/**
 * Green slime patches: a few per floor, in damp corners. Blobs of `size` cells grown in one room from a seed cell that likes walls
 * (the more wall around a cell, the likelier), on plain floor with no prop, never on or next to a door, the stairs, the entrance, a rest
 * spot, a chest or a formation slot, never in the entrance room; the floor must stay connected with every slime cell closed, so no
 * required path crosses it. Its own rng stream, so nothing else on the floor moves.
 */
function placeSlime(c: Ctx, spec: NonNullable<ReturnType<typeof slimeFor>>, placed: PlacedHazard[], base: Uint8Array): void {
  const { plan } = c;
  const rng = new Rng(hashSeed(plan.seed, `slime:${plan.theme}:${plan.depth}`));
  const doorNear = new Uint8Array(c.w * c.h);
  for (let i = 0; i < c.w * c.h; i++) {
    if (plan.kinds[i] !== CellKind.Door) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = (i % c.w) + dx;
      const y = ((i / c.w) | 0) + dy;
      if (x >= 0 && y >= 0 && x < c.w && y < c.h) doorNear[y * c.w + x] = 1;
    }
  }
  const slots = new Uint8Array(c.w * c.h);
  for (const s of plan.spawns) slots[s.pos.y * c.w + s.pos.x] = 1;
  const ok = (p: GridPos): boolean => {
    const i = idx(c, p);
    return plan.kinds[i] === CellKind.Floor && !c.banned[i] && !c.taken[i] && !doorNear[i] && !slots[i];
  };
  const pool = candidates(c, {}).filter((p) => ok(p) && walkNeighbours(c, p) >= 3);
  const patches = rng.int(spec.patches[0], spec.patches[1]);
  const usedRooms = new Set<number>();
  for (let pi = 0; pi < patches; pi++) {
    for (let attempt = 0; attempt < 30; attempt++) {
      const free = pool.filter((p) => ok(p));
      const fresh = free.filter((p) => !usedRooms.has(plan.roomIds[idx(c, p)] as number));
      const from = fresh.length > 0 ? fresh : free;
      if (from.length === 0) return;
      // Damp corners first: weight by how much wall is around the cell.
      const seed = rng.weighted(from, from.map((p) => 1 + Math.max(0, 8 - walkNeighbours(c, p)) ** 2));
      const room = plan.roomIds[idx(c, seed)] as number;
      const want = rng.int(spec.size[0], spec.size[1]);
      const blob: GridPos[] = [seed];
      const inBlob = new Set([idx(c, seed)]);
      for (let guard = 0; blob.length < want && guard < 60; guard++) {
        const from2 = rng.pick(blob);
        const d = rng.pick([[1, 0], [-1, 0], [0, 1], [0, -1]] as const);
        const q = { x: from2.x + d[0], y: from2.y + d[1] };
        if (q.x < 0 || q.y < 0 || q.x >= c.w || q.y >= c.h || inBlob.has(idx(c, q))) continue;
        if (!ok(q) || plan.roomIds[idx(c, q)] !== room) continue;
        inBlob.add(idx(c, q));
        blob.push(q);
      }
      if (blob.length < Math.min(2, want)) continue;
      if (!stillConnected(plan, [...placed.map((h) => h.pos), ...blob], base)) continue;
      for (const q of blob) {
        placed.push({ id: `hz_${placed.length}`, kind: 'slime', pos: q, patch: pi, label: spec.label });
        c.taken[idx(c, q)] = 1;
      }
      usedRooms.add(room);
      break;
    }
  }
}

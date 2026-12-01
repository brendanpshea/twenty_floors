import { maxPoolRise } from '../core/pools';
import { CellKind, type FloorPlan } from '../core/types';
import { rugFootprint } from './rugs';

/**
 * Plan-level composition audit (pure, no rendering): scores every room of a finished FloorPlan for visual busyness.
 * Used by src/gen/audit.test.ts (thresholds that keep the dressing from drifting back) and tools/audit.ts (the report).
 *
 * "Clutter" is everything lying or standing loose on a room's floor: dressing props (not wall-mounted ones, pillars or
 * the landmark) and floor decals. Wall-mounted pieces, rugs and structural pillars are not counted as clutter, but rugs
 * matter for layering.
 */

/** Hung on a wall or a ceiling: never counted as floor clutter. */
export const WALL_PROPS = new Set(['torch', 'banner', 'pipe', 'vines', 'chain', 'sword_mount', 'weapon_rack', 'lantern', 'iron_bars']);
/** Structural or fixed furniture that is part of the room shape rather than decoration. */
export const STRUCTURE_PROPS = new Set(['pillar', 'broken_pillar', 'palisade']);

/** Flat ground-cover decals: floor texture rather than objects, so they never count as stragglers or toward a crowded window. */
export const TEXTURE_DECALS = new Set(['moss_patch', 'frost_patch', 'sand_drift', 'water_puddle', 'ice_puddle', 'dust_rubble', 'tar_puddle', 'ash_pile']);
/** Big painted circles: focal pieces, exempt from the layering rules. */
export const CIRCLE_DECALS = new Set(['arcane_circle', 'hell_circle']);

export interface Item {
  kind: 'prop' | 'decal';
  type: string;
  /** Cell index. */
  i: number;
  /** Centre in cell units. */
  x: number;
  y: number;
  /** Footprint radius in cells (props 0.5). */
  r: number;
  /** Floor texture (see TEXTURE_DECALS). */
  tex: boolean;
}

export interface RoomScore {
  id: number;
  role: string;
  purpose: string;
  floorCells: number;
  items: number;
  props: number;
  decals: number;
  /** Fraction of the room's floor cells with no clutter on them. */
  clear: number;
  density: number;
  /** Distinct clutter types in the room. */
  types: number;
  /** Items with no other item within 2 cells. */
  stragglers: number;
  /** 3x3 windows holding more than MAX_WINDOW_TYPES distinct types (counted at their centre item). */
  crowded: number;
  maxWindowTypes: number;
  /** Size of the biggest group of items (each within 2 cells of another). */
  maxCluster: number;
  decalOnDecal: number;
  decalUnderProp: number;
  propOnRug: number;
  propOnLiquid: number;
  /** Sorted distinct types: the room's arrangement signature. */
  sig: string;
  /** Another room of the floor has the same signature (rooms with >= 3 types only). */
  repeated: boolean;
  /** Weighted badness; higher is worse. */
  score: number;
}

export interface FloorScore {
  theme: string;
  seed: number;
  depth: number;
  rooms: RoomScore[];
}

export const MAX_WINDOW_TYPES = 4;
/** Rooms smaller than this many floor cells are not scored (alcoves, closets). */
export const MIN_ROOM_CELLS = 12;

export function roomItems(plan: FloorPlan): Map<number, Item[]> {
  const W = plan.width;
  const by = new Map<number, Item[]>();
  const add = (room: number, it: Item): void => {
    let a = by.get(room);
    if (!a) by.set(room, (a = []));
    a.push(it);
  };
  for (const p of plan.props) {
    if (WALL_PROPS.has(p.type) || STRUCTURE_PROPS.has(p.type) || p.type.startsWith('lm_') || p.type === 'rug') continue;
    const i = p.pos.y * W + p.pos.x;
    const room = plan.roomIds[i] as number;
    if (room < 0) continue;
    add(room, { kind: 'prop', type: p.type, i, x: p.pos.x + 0.5, y: p.pos.y + 0.5, r: 0.5, tex: false });
  }
  for (const d of plan.decals ?? []) {
    const cx = Math.floor(d.x);
    const cy = Math.floor(d.y);
    if (cx < 0 || cy < 0 || cx >= W || cy >= plan.height) continue;
    const i = cy * W + cx;
    const room = plan.roomIds[i] as number;
    if (room < 0) continue;
    add(room, { kind: 'decal', type: d.id, i, x: d.x, y: d.y, r: d.s * 0.3, tex: TEXTURE_DECALS.has(d.id) });
  }
  return by;
}

/**
 * Pool levels: the most steps any cell of a connected pool stands above the pool's lowest cell. Up to 1 is a shallow shelf under
 * one shared surface; more would need a waterfall (the generator never makes one: it dries such cells instead), so the audit wants <= 1.
 */
export function poolSpan(plan: FloorPlan): number {
  return maxPoolRise(plan.kinds, plan.elevation, plan.width, plan.height);
}

export function scoreFloor(plan: FloorPlan): FloorScore {
  const W = plan.width;
  const items = roomItems(plan);
  const rugCells = new Set<number>();
  for (const r of plan.rugs ?? []) for (const i of rugFootprint(plan, r)) rugCells.add(i);
  const floorBy = new Map<number, number>();
  for (let i = 0; i < plan.kinds.length; i++) {
    if (plan.kinds[i] !== CellKind.Floor) continue;
    const r = plan.roomIds[i] as number;
    if (r >= 0) floorBy.set(r, (floorBy.get(r) ?? 0) + 1);
  }
  const rooms: RoomScore[] = [];
  for (const room of plan.rooms) {
    const floorCells = floorBy.get(room.id) ?? 0;
    if (floorCells < MIN_ROOM_CELLS || room.role === 'passage') continue;
    const its = items.get(room.id) ?? [];
    const cells = new Set<number>();
    for (const it of its) cells.add(it.i);
    // A big decal also covers neighbours it lies over.
    for (const it of its) {
      if (it.kind !== 'decal' || it.r < 0.5) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = Math.floor(it.x + dx * (it.r - 0.15));
        const ny = Math.floor(it.y + dy * (it.r - 0.15));
        if (nx >= 0 && ny >= 0 && nx < W && ny < plan.height && plan.roomIds[ny * W + nx] === room.id) cells.add(ny * W + nx);
      }
    }
    const clear = 1 - Math.min(cells.size, floorCells) / floorCells;
    const types = new Set(its.map((t) => t.type));
    let stragglers = 0;
    let crowded = 0;
    let maxWin = 0;
    const solid = its.filter((t) => !t.tex);
    for (const a of solid) {
      const ax = a.i % W;
      const ay = (a.i / W) | 0;
      let near = 0;
      const win = new Set<string>([a.type]);
      for (const b of solid) {
        if (a === b) continue;
        const dx = Math.abs((b.i % W) - ax);
        const dy = Math.abs(((b.i / W) | 0) - ay);
        if (Math.max(dx, dy) <= 2) near++;
        if (Math.max(dx, dy) <= 1) win.add(b.type);
      }
      if (near === 0) stragglers++;
      maxWin = Math.max(maxWin, win.size);
      if (win.size > MAX_WINDOW_TYPES) crowded++;
    }
    // Groups: items within 2 cells of one another, chained.
    let maxCluster = 0;
    const seenIt = new Set<Item>();
    for (const a of solid) {
      if (seenIt.has(a)) continue;
      const q = [a];
      seenIt.add(a);
      for (let k = 0; k < q.length; k++) {
        const c = q[k] as Item;
        for (const b of solid) {
          if (seenIt.has(b)) continue;
          if (Math.max(Math.abs((b.i % W) - (c.i % W)), Math.abs(((b.i / W) | 0) - ((c.i / W) | 0))) <= 2) {
            seenIt.add(b);
            q.push(b);
          }
        }
      }
      maxCluster = Math.max(maxCluster, q.length);
    }
    let decalOnDecal = 0;
    let decalUnderProp = 0;
    let propOnRug = 0;
    let propOnLiquid = 0;
    const decals = its.filter((t) => t.kind === 'decal');
    const props = its.filter((t) => t.kind === 'prop');
    for (let a = 0; a < decals.length; a++) {
      for (let b = a + 1; b < decals.length; b++) {
        const A = decals[a] as Item;
        const B = decals[b] as Item;
        if (CIRCLE_DECALS.has(A.type) || CIRCLE_DECALS.has(B.type)) continue;
        if (Math.hypot(A.x - B.x, A.y - B.y) < (A.r + B.r) * 0.8) decalOnDecal++;
      }
      const A = decals[a] as Item;
      if (CIRCLE_DECALS.has(A.type)) continue;
      for (const p of props) if (Math.hypot(A.x - p.x, A.y - p.y) < A.r + 0.2) decalUnderProp++;
    }
    for (const p of props) {
      if (rugCells.has(p.i)) propOnRug++;
      const k = plan.kinds[p.i];
      if ((k === CellKind.Water || k === CellKind.Chasm) && p.type !== 'reeds') propOnLiquid++;
    }
    const sig = [...types].sort().join(',');
    const rs: RoomScore = {
      id: room.id,
      role: room.role,
      purpose: room.purpose ?? '-',
      floorCells,
      items: its.length,
      props: props.length,
      decals: decals.length,
      clear,
      density: its.length / floorCells,
      types: types.size,
      stragglers,
      crowded,
      maxWindowTypes: maxWin,
      maxCluster,
      decalOnDecal,
      decalUnderProp,
      propOnRug,
      propOnLiquid,
      sig,
      repeated: false,
      score: 0,
    };
    rooms.push(rs);
  }
  const seen = new Map<string, number>();
  for (const r of rooms) if (r.types >= 3) seen.set(r.sig, (seen.get(r.sig) ?? 0) + 1);
  for (const r of rooms) {
    r.repeated = r.types >= 3 && (seen.get(r.sig) ?? 0) > 1;
    r.score = roomBadness(r);
  }
  return { theme: plan.theme, seed: plan.seed, depth: plan.depth, rooms };
}

export function roomBadness(r: RoomScore): number {
  return (
    Math.max(0, 0.5 - r.clear) * 20 +
    Math.max(0, r.types - 4) * 1.5 +
    r.stragglers * 1.0 +
    Math.max(0, r.maxCluster - 6) * 0.7 +
    r.crowded * 1.5 +
    r.decalOnDecal * 1.5 +
    r.decalUnderProp * 1.0 +
    r.propOnLiquid * 2 +
    r.propOnRug * 0.3 +
    (r.repeated ? 2 : 0)
  );
}

/** Clutter-type sets of a floor's rooms (for the consecutive-floor repetition check). */
export function floorSignatures(f: FloorScore): Set<string> {
  return new Set(f.rooms.filter((r) => r.types >= 3).map((r) => r.sig));
}

/** Share of rooms (3+ types) whose exact type set also appears on the next floor. */
export function carryOver(a: FloorScore, b: FloorScore): { shared: number; total: number } {
  const sb = floorSignatures(b);
  const ra = a.rooms.filter((r) => r.types >= 3);
  return { shared: ra.filter((r) => sb.has(r.sig)).length, total: ra.length };
}

export interface ThemeSummary {
  theme: string;
  rooms: number;
  clear: number;
  types: number;
  stragglers: number;
  crowded: number;
  density: number;
  layering: number;
  repeated: number;
  worst: number;
}

export function summarize(floors: FloorScore[]): ThemeSummary[] {
  const by = new Map<string, RoomScore[]>();
  for (const f of floors) {
    let a = by.get(f.theme);
    if (!a) by.set(f.theme, (a = []));
    a.push(...f.rooms);
  }
  const mean = (a: number[]): number => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
  return [...by].map(([theme, rs]) => ({
    theme,
    rooms: rs.length,
    clear: mean(rs.map((r) => r.clear)),
    types: mean(rs.map((r) => r.types)),
    stragglers: mean(rs.map((r) => r.stragglers)),
    crowded: mean(rs.map((r) => r.crowded)),
    density: mean(rs.map((r) => r.density)),
    layering: mean(rs.map((r) => r.decalOnDecal + r.decalUnderProp + r.propOnRug + r.propOnLiquid)),
    repeated: mean(rs.map((r) => (r.repeated ? 1 : 0))),
    worst: Math.max(...rs.map((r) => r.score)),
  }));
}

import type { Rng } from '../core/rng';
import { CellKind, type FloorPlan, type GridPos } from '../core/types';
import { trapsForDepth, type TrapId } from '../data/traps';

/**
 * Trap placement: a step after floor generation. The layout is never touched; traps are rolled from their own rng stream
 * (the game forks the floor's rng with the attempt number, so dying and retrying re-rolls the traps and keeps the floor).
 *
 * Rules: one trap on floor 1, one or two on floors 2-4, two or three on 5-8, three or four deeper. Mostly in passages, corridors and doorways,
 * some inside ordinary rooms. Never in the entrance room or the boss room, on the stairs, near the hero's start, on or next to a
 * rest site or a chest, on a monster's post, on a prop, or on water or a drop. Traps keep their distance from each other.
 */

export interface TrapSpot {
  kind: TrapId;
  pos: GridPos;
}

/** How many traps a floor gets, as [min, max]. */
export function trapCountRange(depth: number): [number, number] {
  if (depth <= 1) return [1, 1];
  if (depth <= 4) return [1, 2];
  if (depth <= 8) return [2, 3];
  return [3, 4];
}

/** Cells nearer than this to the entrance, a chest or a rest site are never trapped. */
const KEEP_CLEAR = 2;
/** Traps are at least this far apart (cells). */
const MIN_SPACING = 4;
/** Share of traps that go inside rooms rather than passages. */
const ROOM_SHARE = 0.3;

const cheb = (a: GridPos, b: GridPos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** The cells a trap could go on, split into passage cells (corridors, passages, doorways) and room cells. */
export function trapCandidates(plan: FloorPlan): { passage: GridPos[]; room: GridPos[] } {
  const { width: w, height: h } = plan;
  const roleOf = new Map(plan.rooms.map((r) => [r.id, r.role]));
  const blockedProp = new Set(plan.props.filter((p) => p.blocking).map((p) => p.pos.y * w + p.pos.x));
  const anyProp = new Set(plan.props.map((p) => p.pos.y * w + p.pos.x));
  for (const i of plan.clutterCleared ?? []) anyProp.add(i);
  const slots = plan.spawns.map((s) => s.pos);
  const hazardCells = new Set((plan.hazards ?? []).map((h) => h.pos.y * w + h.pos.x));
  const chests = plan.spawns.filter((s) => s.role === 'chest' || s.role === 'boss').map((s) => s.pos);
  const out = { passage: [] as GridPos[], room: [] as GridPos[] };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const kind = plan.kinds[i];
      if (kind !== CellKind.Floor && kind !== CellKind.Door) continue;
      if (blockedProp.has(i) || anyProp.has(i) || hazardCells.has(i)) continue;
      const p = { x, y };
      if (cheb(p, plan.entrance) <= KEEP_CLEAR || cheb(p, plan.exit) <= 1) continue;
      if (plan.restSpots.some((r) => cheb(p, r) <= KEEP_CLEAR - 1)) continue;
      if (chests.some((c) => cheb(p, c) <= KEEP_CLEAR - 1)) continue;
      if (slots.some((s) => s.x === x && s.y === y)) continue;
      const roomId = plan.roomIds[i] as number;
      const role = roomId >= 0 ? roleOf.get(roomId) : undefined;
      if (role === 'entrance' || role === 'boss') continue;
      if (roomId < 0 || role === 'passage' || kind === CellKind.Door) out.passage.push(p);
      else out.room.push(p);
    }
  }
  return out;
}

/** Roll the floor's traps. Deterministic for a given plan and rng. */
export function placeTraps(plan: FloorPlan, rng: Rng): TrapSpot[] {
  const [lo, hi] = trapCountRange(plan.depth);
  // The necropolis is the trapped floor: a trap more than the depth gives, nearly all of them in its long corridors.
  const tomb = plan.theme === 'necropolis';
  const want = rng.int(lo, hi) + (tomb ? 1 : 0);
  const roomShare = tomb ? 0.12 : ROOM_SHARE;
  const pool = trapCandidates(plan);
  const kinds = trapsForDepth(plan.depth).map((d) => d.id);
  const weight = new Map(trapsForDepth(plan.depth).map((d) => [d.id, d.weight ?? 1]));
  const out: TrapSpot[] = [];
  const used = new Set<TrapId>();
  const far = (p: GridPos): boolean => out.every((t) => cheb(t.pos, p) >= MIN_SPACING);
  for (let n = 0; n < want; n++) {
    const wantRoom = rng.chance(roomShare);
    const order = wantRoom ? [pool.room, pool.passage] : [pool.passage, pool.room];
    let pos: GridPos | undefined;
    for (const cells of order) {
      const ok = cells.filter(far);
      if (ok.length > 0) {
        pos = rng.pick(ok);
        break;
      }
    }
    if (!pos) break;
    const fresh = kinds.filter((k) => !used.has(k));
    const from = fresh.length > 0 ? fresh : kinds;
    const kind = rng.weighted(from, from.map((k) => weight.get(k) ?? 1));
    used.add(kind);
    out.push({ kind, pos });
  }
  return out;
}

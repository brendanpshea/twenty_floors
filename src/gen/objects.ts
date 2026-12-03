import { OBJECT_KINDS, OBJECT_TUNING, anchorKindFor, type ObjectKindDef, type PlacedObject } from '../core/objects';
import { Rng, hashSeed } from '../core/rng';
import { CellKind, type FloorPlan, type GridPos } from '../core/types';
import { floodReach } from './nav';
import { stillConnected } from './hazards';

/**
 * Placement of attackable objects (src/core/objects.ts): volatile ones and spawners in ordinary combat rooms (a few a floor), a boss's anchors
 * in the boss room. Called by the game (and the balance harness) once the floor's boss is known; it moves nothing else and is deterministic by
 * the floor's seed. Cells: plain Floor, no prop, not a door, not near the entrance, stairs, rest spots, chests or a monster's slot; the
 * floor must stay connected with every object cell closed (the same flood the hazards use).
 */

const cheb = (a: GridPos, b: GridPos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

export function placeObjects(plan: FloorPlan, opts: { bossId?: string } = {}): PlacedObject[] {
  if (!OBJECT_TUNING.enabled || plan.depth < OBJECT_TUNING.minDepth || plan.lair) return [];
  const rng = new Rng(hashSeed(plan.seed, `objects:${plan.theme}:${plan.depth}`));
  const { width: w, height: h } = plan;
  const banned = new Uint8Array(w * h);
  const mark = (p: GridPos, r: number): void => {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = p.x + dx;
        const y = p.y + dy;
        if (x >= 0 && y >= 0 && x < w && y < h) banned[y * w + x] = 1;
      }
    }
  };
  for (const p of plan.props) mark(p.pos, 0);
  for (let i = 0; i < w * h; i++) if (plan.kinds[i] === CellKind.Door) mark({ x: i % w, y: (i / w) | 0 }, 1);
  mark(plan.entrance, 3);
  mark(plan.exit, 2);
  for (const r of plan.restSpots) mark(r, 1);
  for (const s of plan.spawns) mark(s.pos, s.role === 'chest' ? 1 : 0);
  for (const hz of plan.hazards ?? []) mark(hz.pos, 0);
  for (const c of plan.caches ?? []) mark(c.pos, 0);
  const base = floodReach(plan, plan.entrance);
  const placed: PlacedObject[] = [];
  const taken: GridPos[] = [];
  const open = (p: GridPos): number => {
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const k = plan.kinds[(p.y + dy) * w + p.x + dx];
        if ((dx || dy) && (k === CellKind.Floor || k === CellKind.Water || k === CellKind.Door)) n++;
      }
    }
    return n;
  };
  const roomCells = (roomId: number): GridPos[] => {
    const out: GridPos[] = [];
    const r = plan.rooms[roomId];
    if (!r) return out;
    for (let y: number = r.bounds.y0; y <= r.bounds.y1; y++) {
      for (let x: number = r.bounds.x0; x <= r.bounds.x1; x++) {
        const i = y * w + x;
        if (plan.roomIds[i] === roomId && plan.kinds[i] === CellKind.Floor && !banned[i] && open({ x, y }) >= 5 && !taken.some((t) => cheb(t, { x, y }) < 2)) out.push({ x, y });
      }
    }
    return out;
  };
  const put = (k: ObjectKindDef, roomId: number, pool: GridPos[]): PlacedObject | undefined => {
    const cand = pool.slice();
    for (let tries = 0; tries < 30 && cand.length > 0; tries++) {
      const p = cand.splice(rng.int(0, cand.length - 1), 1)[0] as GridPos;
      if (taken.some((t) => cheb(t, p) < 2)) continue;
      if (!stillConnected(plan, [...taken, p], base)) continue;
      const o: PlacedObject = { id: `obj_${placed.length}`, kind: k.id, pos: p, roomId };
      placed.push(o);
      taken.push(p);
      return o;
    }
    return undefined;
  };
  const fits = (k: ObjectKindDef): boolean => k.themes.includes(plan.theme);

  // Anchors: the boss room, off the middle where the boss stands.
  const anchorKind = opts.bossId ? anchorKindFor(opts.bossId) : undefined;
  const bossRoom = plan.rooms.find((r) => r.role === 'boss');
  if (anchorKind && bossRoom) {
    const want = rng.int(OBJECT_TUNING.anchorsPerRoom[0], OBJECT_TUNING.anchorsPerRoom[1]);
    const pool = roomCells(bossRoom.id).filter((p) => cheb(p, bossRoom.center) >= 2);
    for (let i = 0; i < want; i++) put(anchorKind, bossRoom.id, pool);
  }

  // Volatile objects: ordinary combat rooms.
  const band = OBJECT_TUNING.volatilePerFloor.find((b) => plan.depth <= b.upTo) ?? OBJECT_TUNING.volatilePerFloor[OBJECT_TUNING.volatilePerFloor.length - 1];
  const volatile = OBJECT_KINDS.filter((k) => k.cls === 'volatile' && fits(k));
  const rooms = plan.rooms.filter((r) => r.role === 'combat');
  if (band && volatile.length > 0) {
    let want = rng.int(band.count[0], band.count[1]);
    for (const r of rng.shuffle(rooms.slice())) {
      if (want <= 0) break;
      if (!rng.chance(OBJECT_TUNING.volatileRoomChance + 0.25)) continue;
      const first = put(rng.pick(volatile), r.id, roomCells(r.id));
      if (!first) continue;
      want--;
      // A second one close by (a chain waiting to happen).
      if (want > 0 && rng.chance(0.3)) {
        const near = roomCells(r.id).filter((p) => cheb(p, first.pos) <= 3);
        if (put(rng.pick(volatile), r.id, near)) want--;
      }
    }
  }

  // Spawners: a minority are hidden ones (plain dressing).
  if (plan.depth >= OBJECT_TUNING.spawnerMinDepth) {
    const want = rng.int(OBJECT_TUNING.spawnerPerFloor[0], OBJECT_TUNING.spawnerPerFloor[1]);
    const visible = OBJECT_KINDS.filter((k) => (k.cls === 'hatching' || k.cls === 'sealed') && fits(k));
    const hidden = OBJECT_KINDS.filter((k) => k.cls === 'hidden' && fits(k));
    let made = 0;
    for (const r of rng.shuffle(rooms.slice())) {
      if (made >= want) break;
      const hide = hidden.length > 0 && (visible.length === 0 || rng.chance(OBJECT_TUNING.hiddenShare));
      const list = hide ? hidden : visible;
      if (list.length === 0) continue;
      if (put(rng.pick(list), r.id, roomCells(r.id))) made++;
    }
  }
  return placed;
}

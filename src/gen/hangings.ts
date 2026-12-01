import type { Rng } from '../core/rng';
import { HANGING_PURPOSES, HANGING_SET_WEIGHT, isWide, HANGING_TUNING, NO_HANGING_PURPOSES, SIDE_DELTA, hangingById, hangingsFor, type HangingDef, type HangingSide, type PlacedHanging } from '../core/hangings';
import type { FloorPlan, Room } from '../core/types';
import { CellKind } from '../core/types';

/**
 * Wall hangings: where they go. Runs last in finalize() (after the dressing, the landmark, the hazards and the rugs), so it
 * can never move anything, and it only reads the plan.
 *
 * Hold, crypt and library floors only. A hanging is centred on the wall face in front of one floor cell: that cell is plain
 * Floor of its room, the cell beyond it on the hanging's side is Wall, it holds no prop, the cell in front of it holds no
 * blocking prop, neither the cell nor its two neighbours along the wall are doors, and it is not the entrance, the exit or a
 * rest spot. Only the north and west faces are used (the ones the default camera looks at). Never two on the same wall run
 * closer than HANGING_TUNING.minGap cells. Deterministic: the same plan and rng give the same hangings.
 */

/** Props hung on a wall (a hanging would hide or clash with them). */
const WALL_MOUNTED = new Set(['torch', 'pipe', 'banner', 'vines', 'weapon_rack', 'chain', 'sword_mount', 'lectern']);

const inB = (plan: FloorPlan, x: number, y: number): boolean => x >= 0 && y >= 0 && x < plan.width && y < plan.height;

/** Whether a (cell, side) can carry a hanging: '' when fine, else the reason. Shared by the generator and the validator. */
export function hangingProblem(plan: FloorPlan, x: number, y: number, side: HangingSide): string {
  const W = plan.width;
  if (!inB(plan, x, y)) return 'outside the plan';
  const i = y * W + x;
  if (plan.kinds[i] !== CellKind.Floor) return 'not on a floor cell';
  const room = plan.roomIds[i]!;
  if (room < 0) return 'not in a room';
  const [dx, dy] = SIDE_DELTA[side];
  const wx = x + dx;
  const wy = y + dy;
  if (!inB(plan, wx, wy) || plan.kinds[wy * W + wx] !== CellKind.Wall) return 'no wall on that side';
  const [px, py] = dx === 0 ? [1, 0] : [0, 1];
  for (const s of [-1, 0, 1]) {
    const ax = x + px * s;
    const ay = y + py * s;
    if (!inB(plan, ax, ay)) return 'at the plan edge';
    if (plan.kinds[ay * W + ax] === CellKind.Door) return 'beside a door';
    const bx = wx + px * s;
    const by = wy + py * s;
    if (inB(plan, bx, by) && plan.kinds[by * W + bx] === CellKind.Door) return 'on a door';
  }
  if (plan.exit.x === x && plan.exit.y === y) return 'on the exit';
  if (plan.entrance.x === x && plan.entrance.y === y) return 'on the entrance';
  for (const r of plan.restSpots) if (r.x === x && r.y === y) return 'on a rest spot';
  for (const p of plan.props) {
    if (p.pos.x === x && p.pos.y === y) return `behind prop ${p.type}`;
    if (p.blocking && p.pos.x === x - dx && p.pos.y === y - dy) return `behind prop ${p.type}`;
    // A wall-mounted prop on a neighbouring cell of the same wall (a torch beside it).
    if (WALL_MOUNTED.has(p.type) && ((p.pos.x === x + px && p.pos.y === y + py) || (p.pos.x === x - px && p.pos.y === y - py))) return `beside prop ${p.type}`;
  }
  for (const h of plan.hazards ?? []) if (h.pos.x === x && h.pos.y === y) return 'on a hazard';
  return '';
}

function pickDef(defs: HangingDef[], used: Map<string, number>, rng: Rng): HangingDef | null {
  if (defs.length === 0) return null;
  // Prefer hangings not yet on this floor.
  return rng.weighted(defs, defs.map((d) => (d.weight ?? 1) / (1 + 2.5 * (used.get(d.id) ?? 0))));
}

/** The hangings one floor may use: ONE style set picked by the seed (every hanging of the theme when that set has fewer than 2). */
export function floorHangingDefs(theme: FloorPlan['theme'], rng: Rng): HangingDef[] {
  const all = hangingsFor(theme);
  if (all.length === 0) return [];
  const sets = [...new Set(all.map((d) => d.set))].sort();
  const w = HANGING_SET_WEIGHT[theme] ?? {};
  const chosen = rng.fork('set').weighted(sets, sets.map((x) => w[x] ?? 1));
  const inSet = all.filter((d) => d.set === chosen);
  return inSet.length >= 2 ? inSet : all;
}

export function placeHangings(plan: FloorPlan, rng: Rng): PlacedHanging[] {
  const out: PlacedHanging[] = [];
  const T = HANGING_TUNING;
  if (!T.enabled || !T.themes.includes(plan.theme)) return out;
  const defs = floorHangingDefs(plan.theme, rng);
  if (defs.length === 0) return out;
  const W = plan.width;
  const preferred = HANGING_PURPOSES[plan.theme] ?? [];
  const used = new Map<string, number>();
  /** Wall positions that carry a hanging, keyed side:line:along. */
  const taken = new Set<string>();

  const cellCount = (room: Room): number => {
    let n = 0;
    for (let i = 0; i < plan.roomIds.length; i++) if (plan.roomIds[i] === room.id && plan.kinds[i] === CellKind.Floor) n++;
    return n;
  };
  const rr = rng.fork('rooms');
  const rooms = plan.rooms.filter((r) => r.role !== 'passage');
  // Boss hall first (so the cap never starves it), then in a shuffled order.
  const order = rooms.map((r) => ({ r, k: (r.role === 'boss' ? -1 : 0) + rr.next() })).sort((a, b) => a.k - b.k).map((e) => e.r);
  for (const room of order) {
    if (out.length >= T.maxPerFloor) break;
    if (room.purpose && NO_HANGING_PURPOSES.includes(room.purpose)) continue;
    if (cellCount(room) < T.minRoomCells) continue;
    const likes = room.purpose !== undefined && preferred.includes(room.purpose);
    let chance = room.role === 'boss' ? T.bossChance : room.role === 'entrance' ? T.entranceChance : T.roomChance * (likes ? T.preferredBoost : T.otherFactor);
    if (room.role === 'treasure') chance *= 1.2;
    const rp = rr.fork(`room${room.id}`);
    if (!rp.chance(chance)) continue;
    const cap = Math.min(room.role === 'boss' ? T.maxPerBossHall : T.maxPerRoom, T.maxPerFloor - out.length);
    const want = room.role === 'boss' ? cap : Math.min(cap, rp.chance(0.45) ? 2 : 1);
    const cands: { x: number; y: number; side: HangingSide; score: number }[] = [];
    const b = room.bounds;
    for (let y = b.y0; y <= b.y1; y++) {
      for (let x = b.x0; x <= b.x1; x++) {
        if (plan.roomIds[y * W + x] !== room.id) continue;
        for (const side of T.sides) {
          if (hangingProblem(plan, x, y, side)) continue;
          // A longer run of this room's floor along the wall reads as a wall, not a nook.
          const [dx] = SIDE_DELTA[side];
          const [px, py] = dx === 0 ? [1, 0] : [0, 1];
          let run = 1;
          for (const s of [-1, 1]) {
            const ax = x + px * s;
            const ay = y + py * s;
            if (inB(plan, ax, ay) && plan.roomIds[ay * W + ax] === room.id && plan.kinds[ay * W + ax] === CellKind.Floor) run++;
          }
          const mid = Math.abs(x - room.center.x) * px + Math.abs(y - room.center.y) * py;
          cands.push({ x, y, side, score: run - mid * 0.15 + rp.next() * 1.4 + (side === 'n' ? 0.8 : 0) });
        }
      }
    }
    cands.sort((a, c) => c.score - a.score);
    let placed = 0;
    for (const c of cands) {
      if (placed >= want || out.length >= T.maxPerFloor) break;
      const horizontal = c.side === 'n' || c.side === 's';
      const along = horizontal ? c.x : c.y;
      const line = horizontal ? c.y : c.x;
      let clash = false;
      for (let g = -(T.minGap - 1); g <= T.minGap - 1; g++) if (taken.has(`${c.side}:${line}:${along + g}`)) clash = true;
      if (clash) continue;
      // A wide piece wants two or more clear wall cells: the next cell along the wall must be free of problems too (and not taken).
      const [pdx] = SIDE_DELTA[c.side];
      const [qx, qy] = pdx === 0 ? [1, 0] : [0, 1];
      const roomy = [-1, 1].some((s) => !hangingProblem(plan, c.x + qx * s, c.y + qy * s, c.side) && plan.roomIds[(c.y + qy * s) * W + c.x + qx * s] === room.id);
      const pool = defs.filter((d) => (d.kind !== 'shield' || rp.chance(0.7)) && (!isWide(d) || roomy));
      const def = pickDef(pool.length ? pool : defs, used, rp);
      if (!def) break;
      used.set(def.id, (used.get(def.id) ?? 0) + 1);
      taken.add(`${c.side}:${line}:${along}`);
      out.push({ id: def.id, x: c.x, y: c.y, side: c.side, tone: +rp.next().toFixed(3) });
      placed++;
    }
  }
  return out;
}

/** Rule check for a plan's hangings (the generator's tests and the validator): problems, empty when fine. */
export function validateHangings(plan: FloorPlan): string[] {
  const bad: string[] = [];
  const hs = plan.hangings ?? [];
  if (hs.length > 0 && !HANGING_TUNING.themes.includes(plan.theme)) bad.push(`hangings on a ${plan.theme} floor`);
  if (hs.length > HANGING_TUNING.maxPerFloor) bad.push(`${hs.length} hangings, over the cap`);
  const perRoom = new Map<number, number>();
  const seen = new Set<string>();
  for (const h of hs) {
    const def = hangingById(h.id);
    if (!def) {
      bad.push(`unknown hanging ${h.id}`);
      continue;
    }
    if (!def.themes.includes(plan.theme)) bad.push(`hanging ${h.id} on a ${plan.theme} floor`);
    const why = hangingProblem(plan, h.x, h.y, h.side);
    if (why) bad.push(`hanging ${h.id} at ${h.x},${h.y}${h.side}: ${why}`);
    const room = plan.roomIds[h.y * plan.width + h.x] ?? -1;
    perRoom.set(room, (perRoom.get(room) ?? 0) + 1);
    const horizontal = h.side === 'n' || h.side === 's';
    const key = `${h.side}:${horizontal ? h.y : h.x}`;
    const along = horizontal ? h.x : h.y;
    for (let g = -(HANGING_TUNING.minGap - 1); g <= HANGING_TUNING.minGap - 1; g++) if (seen.has(`${key}:${along + g}`)) bad.push(`adjacent hangings at ${h.x},${h.y}${h.side}`);
    seen.add(`${key}:${along}`);
  }
  for (const [room, n] of perRoom) {
    const cap = plan.rooms[room]?.role === 'boss' ? HANGING_TUNING.maxPerBossHall : HANGING_TUNING.maxPerRoom;
    if (n > cap) bad.push(`room ${room} has ${n} hangings`);
  }
  return bad;
}

export type { PlacedHanging };

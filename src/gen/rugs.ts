import type { Rng } from '../core/rng';
import { RUG_TUNING, NO_RUG_PURPOSES, rugExtent, rugRoles, rugsFor, type PlacedRug, type RugDef, type RugSlot } from '../core/rugs';
import type { FloorPlan, Room } from '../core/types';
import { CellKind } from '../core/types';
import { NEI4 } from './grid';

/**
 * Floor rugs: where they go. Runs last in finalize() (after the dressing, the landmark and the hazards are known), so
 * it can never move anything, and it only reads the plan.
 *
 *  - Boss hall (always, when one fits): the theme's big rug in the middle (owner's choice, 30 November 2026: most halls have a
 *    dais, so a runner from the door only ever had about 3 flat cells). RUG_TUNING.bossRunners brings the runner back.
 *  - The landmark (usually): a rug centred on it, when the cells round it are free.
 *  - Ordinary rooms (some): a rug by the room's purpose and theme, near the middle, never in a wet, broken or overgrown room.
 *
 * A rug lies on cells that are plain floor of ONE elevation in ONE room: no door cell, no hazard, no prop (the landmark's own
 * cell excepted), not the entrance, the exit or a rest spot, nothing next to a drop, and, unless it is the boss runner, not the
 * cells just inside a doorway. Rugs never overlap each other. At most RUG_TUNING.maxPerFloor per floor. Rugs never block movement.
 * Deterministic: the same plan and rng give the same rugs.
 */

const EPS = 1e-6;
/** Props hung on a wall: a rug may lie under them. */
const WALL_HUNG = new Set(['torch', 'banner', 'pipe', 'vines', 'chain', 'sword_mount']);
/** Flat or growing things that would clash with a rug (decals lie in the same plane). Small loose clutter (bones, rubble, sacks...) may lie on one. */
const NOT_ON_RUG = new Set(['rug', 'scorch', 'slime', 'ashes', 'sigil', 'grate', 'husk', 'bush', 'reeds']);
/** Whether a prop keeps a rug off its cell: anything that blocks, and the flat or growing things above. */
const keepsRugOff = (p: { type: string; blocking: boolean }): boolean => !WALL_HUNG.has(p.type) && (p.blocking || NOT_ON_RUG.has(p.type));

interface Ctx {
  plan: FloorPlan;
  W: number;
  H: number;
  /** Cells no rug may cover (props, hazards, entrance, exit, rest spots). */
  banned: Uint8Array;
  /** Cells just inside a doorway (4-adjacent to a Door cell). */
  doorInner: Uint8Array;
  /** Cells 4-adjacent to a chasm. */
  edge: Uint8Array;
  used: Uint8Array;
}

function context(plan: FloorPlan): Ctx {
  const { width: W, height: H, kinds } = plan;
  const n = W * H;
  const banned = new Uint8Array(n);
  const doorInner = new Uint8Array(n);
  const edge = new Uint8Array(n);
  for (const p of plan.props) if (keepsRugOff(p) && p.pos.x >= 0 && p.pos.y >= 0 && p.pos.x < W && p.pos.y < H) banned[p.pos.y * W + p.pos.x] = 1;
  for (const h of plan.hazards ?? []) banned[h.pos.y * W + h.pos.x] = 1;
  for (const c of [plan.entrance, plan.exit, ...plan.restSpots]) banned[c.y * W + c.x] = 1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      for (const [dx, dy] of NEI4) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const k = kinds[ny * W + nx];
        if (k === CellKind.Door) doorInner[i] = 1;
        if (k === CellKind.Chasm) edge[i] = 1;
      }
    }
  }
  return { plan, W, H, banned, doorInner, edge, used: new Uint8Array(n) };
}

/** Cells (indices) a rectangle [x0, x1) x [y0, y1) in cell units touches. */
function cellsOf(W: number, x0: number, y0: number, x1: number, y1: number): number[] | null {
  const out: number[] = [];
  const ix0 = Math.floor(x0 + EPS);
  const iy0 = Math.floor(y0 + EPS);
  const ix1 = Math.ceil(x1 - EPS) - 1;
  const iy1 = Math.ceil(y1 - EPS) - 1;
  if (ix0 < 0 || iy0 < 0) return null;
  for (let y = iy0; y <= iy1; y++) for (let x = ix0; x <= ix1; x++) out.push(y * W + x);
  return out;
}

/** The cells a placed rug lies on. */
export function rugFootprint(plan: FloorPlan, r: Pick<PlacedRug, 'x' | 'y' | 'ex' | 'ey'>): number[] {
  return cellsOf(plan.width, r.x - r.ex / 2, r.y - r.ey / 2, r.x + r.ex / 2, r.y + r.ey / 2) ?? [];
}

interface Spot {
  cx: number;
  cy: number;
  ex: number;
  ey: number;
  rot: 0 | 1;
  cells: number[];
}

/** Whether a rectangle can carry a rug in `room`; the footprint when so. `allowProp` is one prop cell it may cover (the landmark's). */
function fit(c: Ctx, room: number, cx: number, cy: number, ex: number, ey: number, o: { doorOk?: boolean; allowProp?: number } = {}): number[] | null {
  const { plan, W, H } = c;
  const cells = cellsOf(W, cx - ex / 2, cy - ey / 2, cx + ex / 2, cy + ey / 2);
  if (!cells || cells.length === 0) return null;
  const e0 = plan.elevation[cells[0]!]!;
  for (const i of cells) {
    const x = i % W;
    const y = (i / W) | 0;
    if (x >= W || y >= H) return null;
    if (plan.kinds[i] !== CellKind.Floor || plan.roomIds[i] !== room || plan.elevation[i] !== e0) return null;
    if (c.used[i] || c.edge[i]) return null;
    if (c.banned[i] && i !== o.allowProp) return null;
    if (c.doorInner[i] && !o.doorOk) return null;
  }
  return cells;
}

const half = (v: number): number => Math.round(v * 2) / 2;

/**
 * The best spot for a rug of `def` in a room: the largest size in `size` that fits, both rotations, as near `target`
 * (cell units) as it gets, with a little rng jitter so rooms differ.
 */
function bestSpot(c: Ctx, room: Room, def: RugDef, size: readonly [number, number], target: { x: number; y: number }, rng: Rng, o: { maxShare?: number; mustCover?: number; allowProp?: number } = {}): Spot | null {
  const b = room.bounds;
  const bw = b.x1 - b.x0 + 1;
  const bh = b.y1 - b.y0 + 1;
  const roomCells = c.plan.roomIds.reduce((n, r) => n + (r === room.id ? 1 : 0), 0);
  const rots: (0 | 1)[] = [0, 1];
  // Long axis along the room's longer side first.
  const longAlongX = def.w >= def.h;
  const preferRot0 = longAlongX === bw >= bh;
  if (!preferRot0) rots.reverse();
  for (let L = size[1]; L >= size[0] - EPS; L -= 0.5) {
    let best: Spot | null = null;
    let bestScore = Infinity;
    for (const rot of rots) {
      const [ex, ey] = rugExtent(def, L, rot);
      for (let ty = b.y0; ty <= b.y1 + 1; ty += 0.5) {
        for (let tx = b.x0; tx <= b.x1 + 1; tx += 0.5) {
          const cx = tx;
          const cy = ty;
          const cells = fit(c, room.id, cx, cy, ex, ey, o.allowProp !== undefined ? { allowProp: o.allowProp } : {});
          if (!cells) continue;
          if (o.maxShare !== undefined && cells.length > o.maxShare * roomCells) continue;
          if (o.mustCover !== undefined) {
            const mx = o.mustCover % c.W;
            const my = (o.mustCover / c.W) | 0;
            if (!cells.includes(o.mustCover) || Math.abs(cx - (mx + 0.5)) > 1 || Math.abs(cy - (my + 0.5)) > 1) continue;
          }
          const score = Math.hypot(cx - target.x, cy - target.y) + rng.next() * 0.9 + (rot === rots[0] ? 0 : 0.6) + cells.length * 0.05;
          if (score < bestScore) {
            bestScore = score;
            best = { cx, cy, ex, ey, rot, cells };
          }
        }
      }
    }
    if (best) return best;
  }
  return null;
}

function commit(c: Ctx, out: PlacedRug[], def: RugDef, s: Spot, rng: Rng): void {
  for (const i of s.cells) c.used[i] = 1;
  out.push({ id: def.id, x: s.cx, y: s.cy, ex: +s.ex.toFixed(4), ey: +s.ey.toFixed(4), rot: s.rot, tone: +rng.next().toFixed(3) });
}

const pickDef = (defs: RugDef[], rng: Rng): RugDef | null => (defs.length ? rng.weighted(defs, defs.map((d) => d.weight ?? 1)) : null);
const isRunner = (d: RugDef): boolean => d.w / d.h < 0.6;

/** A runner from a door of the hall straight into it. */
function bossRunner(c: Ctx, hall: Room, def: RugDef, bossAt: { x: number; y: number }): Spot | null {
  const { W, plan } = c;
  const size = def.bossSize ?? def.size;
  let best: Spot | null = null;
  let bestScore = -Infinity;
  for (let i = 0; i < W * plan.height; i++) {
    if (plan.roomIds[i] !== hall.id || !c.doorInner[i] || plan.kinds[i] !== CellKind.Floor) continue;
    const x = i % W;
    const y = (i / W) | 0;
    for (const [dx, dy] of NEI4) {
      if (plan.kinds[(y - dy) * W + (x - dx)] !== CellKind.Door) continue; // the door is behind the cell, so the runner runs away from it
      const rot: 0 | 1 = dx !== 0 ? 1 : 0;
      for (let L = Math.floor(size[1]); L >= size[0]; L--) {
        const [ex, ey] = rugExtent(def, L, rot);
        const cx = dx !== 0 ? (dx > 0 ? x + L / 2 : x + 1 - L / 2) : x + 0.5;
        const cy = dy !== 0 ? (dy > 0 ? y + L / 2 : y + 1 - L / 2) : y + 0.5;
        const hx = half(cx);
        const hy = half(cy);
        if (Math.abs(hx - cx) > EPS || Math.abs(hy - cy) > EPS) continue;
        const cells = fit(c, hall.id, cx, cy, ex, ey, { doorOk: true });
        if (!cells) continue;
        const endX = dx !== 0 ? cx + (dx * L) / 2 : cx;
        const endY = dy !== 0 ? cy + (dy * L) / 2 : cy;
        const score = L * 10 - Math.hypot(endX - (bossAt.x + 0.5), endY - (bossAt.y + 0.5));
        if (score > bestScore) {
          bestScore = score;
          best = { cx, cy, ex, ey, rot, cells };
        }
        break; // the longest fit for this door
      }
    }
  }
  return best;
}

export function placeRugs(plan: FloorPlan, rng: Rng): PlacedRug[] {
  const out: PlacedRug[] = [];
  if (!RUG_TUNING.enabled || RUG_TUNING.excludedThemes.includes(plan.theme)) return out;
  const c = context(plan);
  const cap = RUG_TUNING.maxPerFloor;
  const theme = plan.theme;
  const cellCount = (room: Room): number => {
    let n = 0;
    for (let i = 0; i < plan.roomIds.length; i++) if (plan.roomIds[i] === room.id && plan.kinds[i] === CellKind.Floor) n++;
    return n;
  };
  const centre = (room: Room): { x: number; y: number } => ({ x: room.center.x + 0.5, y: room.center.y + 0.5 });
  const taken = new Set<number>(); // rooms that have a rug

  // ---- the boss hall ----
  const hall = plan.rooms.find((r) => r.role === 'boss');
  const rb = rng.fork('boss');
  if (hall && rb.chance(RUG_TUNING.bossChance)) {
    const boss = plan.spawns.find((s) => s.role === 'boss')?.pos ?? centre(hall);
    const defs = rugsFor(theme, 'boss');
    let spot: Spot | null = null;
    let def: RugDef | null = null;
    for (const d of RUG_TUNING.bossRunners ? defs.filter(isRunner) : []) {
      spot = bossRunner(c, hall, d, boss);
      if (spot) {
        def = d;
        break;
      }
    }
    const rest = defs.filter((d) => !isRunner(d));
    while (!spot && rest.length) {
      const d = pickDef(rest, rb)!;
      rest.splice(rest.indexOf(d), 1);
      spot = bestSpot(c, hall, d, [Math.min(3, d.size[0]), (d.bossSize ?? d.size)[1]], centre(hall), rb, { maxShare: 0.7 });
      if (spot) def = d;
    }
    if (spot && def) {
      commit(c, out, def, spot, rb);
      taken.add(hall.id);
    }
  }

  // ---- the landmark ----
  const lm = plan.props.find((p) => p.type.startsWith('lm_'));
  const rl = rng.fork('landmark');
  if (lm && out.length < cap && rl.chance(RUG_TUNING.landmarkChance)) {
    const room = plan.roomIds[lm.pos.y * plan.width + lm.pos.x]!;
    const r = room >= 0 ? plan.rooms[room] : undefined;
    if (r && r.role !== 'boss') {
      const defs = rugsFor(theme, 'landmark').filter((d) => !isRunner(d) && !(d.purposes && r.purpose && !d.purposes.includes(r.purpose)));
      for (let tries = 0; tries < 3 && defs.length; tries++) {
        const d = pickDef(defs, rl)!;
        defs.splice(defs.indexOf(d), 1);
        const at = lm.pos.y * plan.width + lm.pos.x;
        const spot = bestSpot(c, r, d, d.size, { x: lm.pos.x + 0.5, y: lm.pos.y + 0.5 }, rl, { mustCover: at, allowProp: at });
        if (spot) {
          commit(c, out, d, spot, rl);
          taken.add(r.id);
          break;
        }
      }
    }
  }

  // ---- ordinary rooms ----
  const rr = rng.fork('rooms');
  const rooms = plan.rooms.filter((r) => r.role !== 'boss' && r.role !== 'passage' && !taken.has(r.id));
  const order = rooms.map((r) => ({ r, k: rr.next() })).sort((a, b) => a.k - b.k).map((e) => e.r);
  for (const r of order) {
    if (out.length >= cap) break;
    if (r.purpose && NO_RUG_PURPOSES.includes(r.purpose)) continue;
    if (cellCount(r) < RUG_TUNING.minRoomCells) continue;
    const chance = RUG_TUNING.roomChance * (r.role === 'treasure' ? 1.4 : r.role === 'entrance' ? 0.7 : 1);
    if (!rr.chance(chance)) continue;
    const defs = rugsFor(theme, 'room').filter((d) => rugRoles(d).includes(r.role) && (!d.purposes || (r.purpose !== undefined && d.purposes.includes(r.purpose))));
    for (let tries = 0; tries < 3 && defs.length; tries++) {
      const d = pickDef(defs, rr)!;
      defs.splice(defs.indexOf(d), 1);
      const spot = bestSpot(c, r, d, d.size, centre(r), rr, { maxShare: 0.5 });
      if (spot) {
        commit(c, out, d, spot, rr);
        break;
      }
    }
  }
  return out;
}

/** Rule check for a plan's rugs (the generator's tests and the validator): problems, empty when fine. */
export function validateRugs(plan: FloorPlan): string[] {
  const bad: string[] = [];
  const rugs = plan.rugs ?? [];
  if (rugs.length > RUG_TUNING.maxPerFloor) bad.push(`${rugs.length} rugs, over the cap`);
  const seen = new Set<number>();
  const lmCells = new Set(plan.props.filter((p) => p.type.startsWith('lm_')).map((p) => p.pos.y * plan.width + p.pos.x));
  const propCells = new Set(plan.props.filter(keepsRugOff).map((p) => p.pos.y * plan.width + p.pos.x));
  const hazard = new Set((plan.hazards ?? []).map((h) => h.pos.y * plan.width + h.pos.x));
  for (const r of rugs) {
    const cells = rugFootprint(plan, r);
    if (cells.length === 0) bad.push(`rug ${r.id} has no cells`);
    const room = plan.roomIds[cells[0] ?? 0]!;
    const e0 = plan.elevation[cells[0] ?? 0];
    for (const i of cells) {
      if (plan.kinds[i] !== CellKind.Floor) bad.push(`rug ${r.id} on a non-floor cell ${i}`);
      if (plan.roomIds[i] !== room) bad.push(`rug ${r.id} spans rooms`);
      if (plan.elevation[i] !== e0) bad.push(`rug ${r.id} is not flat`);
      if (hazard.has(i)) bad.push(`rug ${r.id} covers a hazard`);
      if (propCells.has(i) && !lmCells.has(i)) bad.push(`rug ${r.id} covers a blocking prop`);
      if (i === plan.exit.y * plan.width + plan.exit.x || i === plan.entrance.y * plan.width + plan.entrance.x) bad.push(`rug ${r.id} covers the entrance or exit`);
      if (seen.has(i)) bad.push(`rugs overlap at ${i}`);
      seen.add(i);
    }
  }
  return bad;
}

export type { PlacedRug, RugSlot };

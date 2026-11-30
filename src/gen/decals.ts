import type { Rng } from '../core/rng';
import { DECAL_TUNING, MOSS_THEMES, decalById, type DecalId, type PlacedDecal } from '../core/decals';
import type { FloorPlan, Room } from '../core/types';
import { CellKind } from '../core/types';
import { NEI8 } from './grid';
import { rugFootprint } from './rugs';

/**
 * Floor decals: where they go (the painted stains of public/assets/decals, see core/decals.ts). Runs after the rugs in
 * finalize(), and only reads the plan except for plan.props (the old flat `scorch` and `slime` props become decals) and
 * plan.decals. dressEncounters (gen/dress.ts) adds the fight-linked ones later through `tryAddDecal`.
 *
 * Rules: the decal's centre lies on plain floor that is not a door, the entrance, the exit, a rest spot or a chest; its
 * footprint (the long side, a little shrunk) covers only floor of ONE elevation and wall (a decal may run up under a wall),
 * never a door, water, a drop or a step. Decals may lie under props and creatures and over a rug (stains only); moss, frost,
 * circles and coins keep off rugs. At most DECAL_TUNING.maxStatic per floor, none of the same sort overlapping closely.
 * Deterministic: the same plan and rng give the same decals.
 */

export interface DecalCtx {
  /** Cells whose centre may not carry a decal. */
  banned: Uint8Array;
  /** Cells under a rug. */
  rug: Uint8Array;
}

const FOOT = 0.45;

export function decalContext(plan: FloorPlan): DecalCtx {
  const { width: W, height: H } = plan;
  const banned = new Uint8Array(W * H);
  const rug = new Uint8Array(W * H);
  for (const c of [plan.entrance, plan.exit, ...plan.restSpots]) banned[c.y * W + c.x] = 1;
  for (const s of plan.spawns) if (s.role === 'chest') banned[s.pos.y * W + s.pos.x] = 1;
  for (const p of plan.props) if (/chest/.test(p.type) && p.pos.x >= 0 && p.pos.y >= 0 && p.pos.x < W && p.pos.y < H) banned[p.pos.y * W + p.pos.x] = 1;
  for (const r of plan.rugs ?? []) for (const i of rugFootprint(plan, r)) if (i >= 0 && i < W * H) rug[i] = 1;
  return { banned, rug };
}

/** Whether a decal of long side `s` centred at (x, y) (cell units) may lie there. */
export function decalFits(plan: FloorPlan, ctx: DecalCtx, id: DecalId, x: number, y: number, s: number, o: { onRug?: boolean } = {}): boolean {
  const { width: W, height: H } = plan;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  if (cx < 0 || cy < 0 || cx >= W || cy >= H) return false;
  const ci = cy * W + cx;
  if (plan.kinds[ci] !== CellKind.Floor || ctx.banned[ci]) return false;
  const e0 = plan.elevation[ci];
  const h = s * FOOT;
  for (let yy = Math.floor(y - h); yy <= Math.floor(y + h); yy++) {
    for (let xx = Math.floor(x - h); xx <= Math.floor(x + h); xx++) {
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) return false;
      const i = yy * W + xx;
      const k = plan.kinds[i];
      if (k === CellKind.Wall) continue;
      if (k !== CellKind.Floor || plan.elevation[i] !== e0) return false;
      if (ctx.rug[i] && !o.onRug) return false;
    }
  }
  for (const d of plan.decals ?? []) {
    if (d.id === id && Math.hypot(d.x - x, d.y - y) < 0.4 * (d.s + s)) return false;
  }
  return true;
}

const STAINS: ReadonlySet<DecalId> = new Set(['blood_pool', 'blood_smear', 'scorch_blast', 'ember_burn', 'slime_toxic', 'slime_trail', 'ichor_splat', 'claw_marks']);

/** Adds a decal at a point if it fits and the floor is under the cap; true when added. Size and turn come from `rng`. */
export function tryAddDecal(plan: FloorPlan, ctx: DecalCtx, id: DecalId, x: number, y: number, rng: Rng, o: { s?: number } = {}): boolean {
  const def = decalById(id);
  if (!def) return false;
  const list = plan.decals ?? (plan.decals = []);
  if (list.length >= DECAL_TUNING.maxStatic) return false;
  const s = o.s ?? +(def.size[0] + rng.next() * (def.size[1] - def.size[0])).toFixed(2);
  if (!decalFits(plan, ctx, id, x, y, s, { onRug: STAINS.has(id) })) return false;
  list.push({ id, x: +x.toFixed(2), y: +y.toFixed(2), s, rot: +(rng.next() * Math.PI * 2).toFixed(3), tone: +rng.next().toFixed(3) });
  return true;
}

/** A point inside cell `i`, a little off its centre. */
const jitterIn = (W: number, i: number, rng: Rng): [number, number] => [(i % W) + 0.5 + (rng.next() - 0.5) * 0.5, ((i / W) | 0) + 0.5 + (rng.next() - 0.5) * 0.5];

export function placeDecals(plan: FloorPlan, rng: Rng): void {
  plan.decals = [];
  if (!DECAL_TUNING.enabled) return;
  const W = plan.width;
  const ctx = decalContext(plan);
  const theme = plan.theme;

  // ---- the old flat props become decals ----
  const rc = rng.fork('convert');
  const kept = [];
  for (const p of plan.props) {
    if (p.type !== 'scorch' && p.type !== 'slime') {
      kept.push(p);
      continue;
    }
    const id: DecalId = p.type === 'scorch' ? (rc.chance(0.4) ? 'scorch_blast' : 'ember_burn') : rc.chance(0.5) ? 'slime_toxic' : 'slime_trail';
    const [x, y] = jitterIn(W, p.pos.y * W + p.pos.x, rc);
    tryAddDecal(plan, ctx, id, x, y, rc);
  }
  plan.props = kept;

  const cellsOf = (room: Room): number[] => {
    const out: number[] = [];
    for (let i = 0; i < plan.roomIds.length; i++) if (plan.roomIds[i] === room.id && plan.kinds[i] === CellKind.Floor) out.push(i);
    return out;
  };
  const wallSide = (i: number): number => NEI8.filter(([dx, dy]) => plan.kinds[((((i / W) | 0) + dy) * W) + (i % W) + dx] === CellKind.Wall).length;
  const rr = rng.fork('rooms');
  const rooms = plan.rooms.filter((r) => r.role !== 'passage');
  const chest = plan.spawns.filter((s) => s.role === 'chest');
  /** Tries up to `want` decals of `id` on random cells of the list (the favoured ones first when `score` is given). */
  const scatter = (id: DecalId, cells: number[], want: number, rg: Rng, score?: (i: number) => number): number => {
    const order = rg.shuffle(cells.slice());
    if (score) order.sort((a, b) => score(b) - score(a));
    let n = 0;
    for (const i of order) {
      if (n >= want) break;
      const [x, y] = jitterIn(W, i, rg);
      if (tryAddDecal(plan, ctx, id, x, y, rg)) n++;
    }
    return n;
  };

  for (const room of rooms) {
    const cells = cellsOf(room);
    if (cells.length < 6) continue;
    const rg = rr.fork(`room:${room.id}`);
    const chance = DECAL_TUNING.roomChance;
    const purpose = room.purpose;
    // Moss: wet, overgrown and ruined floors, along the walls.
    if (MOSS_THEMES.includes(theme) && room.role !== 'boss' && rg.chance(chance * 1.1)) scatter('moss_patch', cells, rg.int(1, 2), rg, (i) => wallSide(i) * 2 + rg.next());
    // Frost: ice floors, scattered.
    if (theme === 'ice' && rg.chance(chance * 1.2)) scatter('frost_patch', cells, rg.int(1, 3), rg);
    // A spell circle: study and archive halls, shrines and reliquaries, near the middle.
    const arcane = ((theme === 'library' && (purpose === 'study' || purpose === 'archive')) || purpose === 'shrine' || purpose === 'reliquary') && rg.chance(0.65);
    if (arcane) {
      const near = cells.slice().sort((a, b) => Math.hypot((a % W) - room.center.x, ((a / W) | 0) - room.center.y) - Math.hypot((b % W) - room.center.x, ((b / W) | 0) - room.center.y));
      for (const size of [2.4, 2.0]) {
        let done = false;
        for (const i of near.slice(0, 14)) {
          const [x, y] = [(i % W) + 0.5, ((i / W) | 0) + 0.5];
          if (tryAddDecal(plan, ctx, 'arcane_circle', x, y, rg, { s: size })) {
            done = true;
            break;
          }
        }
        if (done) break;
      }
    }
    // Coins: treasure rooms, hoards and the lair, by the chests where there are some.
    const coins = room.role === 'treasure' || purpose === 'hoard' || (theme === 'lair' && room.role === 'boss');
    if (coins) {
      const want = theme === 'lair' && room.role === 'boss' ? 3 : rg.int(1, 2);
      const mine = chest.filter((c) => c.roomId === room.id);
      const beside = mine.flatMap((c) => NEI8.map(([dx, dy]) => (c.pos.y + dy) * W + c.pos.x + dx)).filter((i) => cells.includes(i));
      let n = scatter('coin_spill', beside, Math.min(want, 2), rg);
      if (n < want) n += scatter('coin_spill', cells, want - n, rg, (i) => wallSide(i) + rg.next());
    }
  }

  // Frost round the cold vents.
  const rv = rng.fork('vents');
  for (const h of plan.hazards ?? []) if (h.kind === 'vent' && h.element === 'cold') tryAddDecal(plan, ctx, 'frost_patch', h.pos.x + 0.5, h.pos.y + 0.5, rv, { s: 2 });
}

/** Rule check for a plan's decals (the generator's tests and the validator): problems, empty when fine. */
export function validateDecals(plan: FloorPlan): string[] {
  const bad: string[] = [];
  const ds: PlacedDecal[] = plan.decals ?? [];
  if (ds.length > DECAL_TUNING.maxStatic) bad.push(`${ds.length} decals, over the cap`);
  const ctx = decalContext(plan);
  for (const d of ds) {
    const def = decalById(d.id);
    if (!def) {
      bad.push(`unknown decal ${d.id}`);
      continue;
    }
    const cx = Math.floor(d.x);
    const cy = Math.floor(d.y);
    const ci = cy * plan.width + cx;
    if (cx < 0 || cy < 0 || cx >= plan.width || cy >= plan.height) bad.push(`decal ${d.id} off the map`);
    else if (plan.kinds[ci] !== CellKind.Floor) bad.push(`decal ${d.id} on a non-floor cell`);
    else if (ctx.banned[ci]) bad.push(`decal ${d.id} on the entrance, exit, a rest spot or a chest`);
  }
  return bad;
}

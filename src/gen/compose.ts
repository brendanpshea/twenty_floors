import type { Rng } from '../core/rng';
import type { FloorPlan, PropPlacement } from '../core/types';
import { CellKind } from '../core/types';
import { CIRCLE_DECALS, STRUCTURE_PROPS, TEXTURE_DECALS, WALL_PROPS, MAX_WINDOW_TYPES } from './audit';
import { THEME_DRESS, VIGNETTES } from './dressData';
import { Balance, TALL_PROPS, anchorScore, farBias, inClearCentre, visualWeight, wallDistance } from './composition';

/**
 * Room composition: the last say on how much loose clutter a room keeps (runs at the end of finalize(), after the dressing,
 * the rugs and the decals, before the caches). Dressing, theme litter and decals are each placed by their own rules; this pass
 * makes the sum read as a composed room instead of a pile:
 *
 *  - Budget: loose clutter (flat props and decals) may cover at most COMPOSE.share of a room's floor, counting the props that
 *    stay anyway, so most of the floor is left open.
 *  - One story: an item whose type does not belong to the room's purpose (its vignettes' pieces, the theme's touches, the decal
 *    sorts that go with it) is dropped first and, below COMPOSE.minAffinity, always.
 *  - Clusters: what is kept grows out of the props that stay (blocking furniture, the landmark, lights) or out of a seed with
 *    company; no lone straggler, at most COMPOSE.cluster items round a spot, at most COMPOSE.types distinct types in the room and
 *    COMPOSE.window in any 3x3.
 *  - Layers: no decal stacked on a decal, none under a prop, at most COMPOSE.decals per room (floor textures included).
 *  - No two rooms of a floor keep the same set of types.
 *
 * Only non-blocking props and decals are ever removed, so walking, sight, cover, chests, caches, hazards, rest
 * spots, lights and the landmark are untouched. Deterministic by the rng it is given.
 */

/** Master switch (the audit turns it off to measure the uncomposed floors). */
export const composeSwitch = { enabled: true };

export const COMPOSE = {
  /** Share of a room's floor cells that loose clutter may cover (props that stay included). */
  share: 0.36,
  /** Items kept round one spot. */
  cluster: 5,
  /** Distinct clutter types per room. */
  types: 5,
  /** Distinct types in a 3x3 window (the audit's limit). */
  window: MAX_WINDOW_TYPES,
  /** Decals per room besides circles and the ones at hazards. */
  decals: 3,
  /** Items below this affinity to the room's purpose are dropped. */
  minAffinity: 0.3,
} as const;

/** Props that stay wherever they are even though they do not block. */
export const KEEP_TYPES = new Set(['sigil', 'grate', 'rug', 'altar', 'campfire', 'brazier']);
const BONY = new Set(['ossuary', 'tomb', 'den', 'nest', 'larder', 'reliquary', 'hoard', 'prison']);
const BEDDING = new Set(['camp', 'barracks', 'den', 'nest', 'bedrolls', 'larder']);
const LAB = new Set(['study', 'archive', 'smithy', 'sacrifice', 'brew', 'alchemy']);
const STAIN = new Set(['blood_pool', 'blood_smear', 'ichor_splat', 'claw_marks', 'scorch_blast', 'ember_burn', 'slime_toxic', 'slime_trail', 'acid_pool', 'poison_mist', 'lightning_burn', 'lava_crack', 'spider_web']);

const purposeSet = (theme: string, purpose: string | undefined): Set<string> | null => {
  const td = THEME_DRESS[theme as keyof typeof THEME_DRESS];
  if (!td || !purpose) return null;
  const p = td.purposes.find((q) => q.id === purpose);
  if (!p) return null;
  const out = new Set<string>();
  for (const id of p.v) {
    const v = VIGNETTES[id];
    if (!v) continue;
    for (const pc of v.pieces) {
      out.add(pc.t);
      if (pc.alt) out.add(pc.alt);
    }
    for (const t of v.scatter?.t ?? []) out.add(t);
  }
  return out;
};

interface Cand {
  kind: 'prop' | 'decal';
  ref: PropPlacement | NonNullable<FloorPlan['decals']>[number];
  type: string;
  i: number;
  x: number;
  y: number;
  r: number;
  tex: boolean;
  aff: number;
  keep: boolean;
}

const cheb = (a: number, b: number, w: number): number => Math.max(Math.abs((a % w) - (b % w)), Math.abs(((a / w) | 0) - ((b / w) | 0)));

export function composePlan(plan: FloorPlan, rng: Rng): void {
  if (!composeSwitch.enabled) return;
  const W = plan.width;
  const td = THEME_DRESS[plan.theme];
  const lightAt = new Set(plan.lights.map((l) => l.pos.y * W + l.pos.x));
  const special = [plan.entrance, plan.exit, ...plan.restSpots, ...plan.spawns.filter((s) => s.role === 'chest').map((s) => s.pos)].map((p) => p.y * W + p.x);
  const cacheAt = new Set((plan.caches ?? []).map((c) => c.pos.y * W + c.pos.x));
  const chestAt = plan.spawns.filter((s) => s.role === 'chest').map((s) => s.pos.y * W + s.pos.x);
  const hazardAt = (plan.hazards ?? []).map((h) => h.pos.y * W + h.pos.x);
  const floorBy = new Map<number, number>();
  for (let i = 0; i < plan.kinds.length; i++) if (plan.kinds[i] === CellKind.Floor && (plan.roomIds[i] as number) >= 0) floorBy.set(plan.roomIds[i] as number, (floorBy.get(plan.roomIds[i] as number) ?? 0) + 1);

  const cands = new Map<number, Cand[]>();
  const push = (room: number, c: Cand): void => {
    let a = cands.get(room);
    if (!a) cands.set(room, (a = []));
    a.push(c);
  };
  for (const p of plan.props) {
    if (WALL_PROPS.has(p.type) || STRUCTURE_PROPS.has(p.type) || p.type.startsWith('lm_')) continue;
    const i = p.pos.y * W + p.pos.x;
    const room = plan.roomIds[i] as number;
    if (room < 0) continue;
    const keep = p.blocking || p.scale !== undefined || KEEP_TYPES.has(p.type) || lightAt.has(i) || cacheAt.has(i) || special.some((s) => cheb(s, i, W) <= 1);
    push(room, { kind: 'prop', ref: p, type: p.type, i, x: p.pos.x + 0.5, y: p.pos.y + 0.5, r: 0.5, tex: false, aff: 1, keep });
  }
  for (const d of plan.decals ?? []) {
    const i = Math.floor(d.y) * W + Math.floor(d.x);
    const room = plan.roomIds[i] as number;
    if (room < 0) continue;
    const keep = CIRCLE_DECALS.has(d.id) || hazardAt.some((h) => cheb(h, i, W) <= 1) || ((d.id === 'coin_spill' || d.id === 'gem_scatter') && chestAt.some((c) => cheb(c, i, W) <= 2));
    push(room, { kind: 'decal', ref: d, type: d.id, i, x: d.x, y: d.y, r: d.s * 0.3, tex: TEXTURE_DECALS.has(d.id), aff: 1, keep });
  }

  const dropProps = new Set<PropPlacement>();
  const dropDecals = new Set<object>();
  const sigs = new Map<string, number>();
  for (const room of plan.rooms) {
    const list = cands.get(room.id);
    const cells = floorBy.get(room.id) ?? 0;
    if (!list || cells < 6 || room.role === 'passage') continue;
    const rr = rng.fork(`room:${room.id}`);
    const pset = purposeSet(plan.theme, room.purpose);
    const loot = room.role === 'treasure' || room.purpose === 'hoard' || (plan.theme === 'lair' && room.role === 'boss');
    const affinity = (c: Cand): number => {
      if (c.kind === 'prop') {
        if (pset?.has(c.type)) return 1;
        if (!pset) return 0.55;
        if (td.touch.includes(c.type)) return 0.45;
        if (c.type === 'rubble' || c.type === 'cobweb') return 0.35;
        return 0.15;
      }
      if (c.type === 'coin_spill' || c.type === 'gem_scatter') return loot ? 1 : 0.1;
      if (c.type === 'bone_scatter') return BONY.has(room.purpose ?? '') ? 1 : 0.2;
      if (c.type === 'straw_scatter') return BEDDING.has(room.purpose ?? '') ? 1 : 0.2;
      if (c.type === 'potion_spill') return LAB.has(room.purpose ?? '') ? 1 : 0.2;
      if (c.tex) return 0.6;
      if (STAIN.has(c.type)) return 0.55;
      return 0.5;
    };
    for (const c of list) c.aff = c.keep ? 1 : affinity(c);
    const kept = list.filter((c) => c.keep);
    const pool = list.filter((c) => !c.keep && c.aff >= COMPOSE.minAffinity);
    // Budget: the share of the floor, less what stays anyway.
    const solidKept = kept.filter((c) => !c.tex && c.kind === 'prop');
    const keptDecals = kept.filter((c) => !c.tex && c.kind === 'decal').length;
    const target = Math.max(3, Math.floor(cells * COMPOSE.share * (room.role === 'boss' ? 0.8 : 1)));
    const minCap = cells >= 20 ? 2 : 1;
    const maxClusters = 1 + (cells >= 30 ? 1 : 0) + (cells >= 60 ? 1 : 0);
    const accepted: Cand[] = [];
    const typeSet = new Set(kept.filter((c) => c.kind === 'prop').map((c) => c.type));
    const near2 = (a: Cand, b: Cand): boolean => cheb(a.i, b.i, W) <= 2;
    let seeds = 0;
    let decalsIn = 0;
    const live = (): Cand[] => kept.concat(accepted);
    /** Grows clusters out of what stays: props first (their own rng stream, so decals never change which props stay), then decals. */
    const grow = (pool: Cand[], cap: number, rg: Rng): void => {
      const start = accepted.length;
      for (let guard = 0; guard < 80 && accepted.length - start < cap; guard++) {
        let best: Cand | null = null;
        let bs = -Infinity;
        for (const c of pool) {
          if (accepted.includes(c)) continue;
          if (!typeSet.has(c.type) && typeSet.size >= COMPOSE.types) continue;
          const all = c.kind === 'decal' ? live() : live().filter((o) => o.kind === 'prop');
          if (c.kind === 'decal') {
            if (decalsIn >= COMPOSE.decals) continue;
            if (all.some((o) => o.kind === 'decal' && !CIRCLE_DECALS.has(o.type) && Math.hypot(o.x - c.x, o.y - c.y) < (o.r + c.r) * 0.8 + 0.35)) continue;
            if (all.some((o) => o.kind === 'prop' && Math.hypot(o.x - c.x, o.y - c.y) < c.r + 0.35)) continue;
          }
          const company = all.filter((o) => !o.tex && o !== c && near2(o, c));
          const sup = company.length > 0;
          let seedOk = false;
          if (!sup && !c.tex) seedOk = seeds < maxClusters && c.aff >= 0.6 && pool.some((o) => o !== c && !o.tex && near2(o, c) && o.aff >= COMPOSE.minAffinity);
          if (!sup && !seedOk && !c.tex) continue;
          if (company.length >= COMPOSE.cluster) continue;
          const win = new Set<string>([c.type]);
          for (const o of all) if (!o.tex && cheb(o.i, c.i, W) <= 1) win.add(o.type);
          if (win.size > COMPOSE.window && !c.tex) continue;
          const score = c.aff * 2 + (sup ? 1.5 : 0) + (c.kind === 'prop' ? 0.3 : 0) + rg.next() * 0.5 - company.length * 0.25;
          if (score > bs) {
            bs = score;
            best = c;
          }
        }
        if (!best) break;
        if (!best.tex && !live().filter((o) => best?.kind === 'decal' || o.kind === 'prop').some((o) => !o.tex && near2(o, best as Cand))) seeds++;
        accepted.push(best);
        typeSet.add(best.type);
        if (best.kind === 'decal') decalsIn++;
      }
    };
    const propPool = pool.filter((c) => c.kind === 'prop');
    grow(propPool, Math.min(COMPOSE.cluster * maxClusters, Math.max(minCap, target - solidKept.length)), rr);
    const propsIn = accepted.length;
    for (const c of kept) typeSet.add(c.type);
    grow(pool.filter((c) => c.kind === 'decal'), Math.max(cells >= 20 ? 1 : 0, Math.min(COMPOSE.decals, target - solidKept.length - propsIn - keptDecals)), rr.fork('decals'));
    const finalList = kept.concat(accepted);
    // Repetition on one floor: a room with the same type set as an earlier one loses its rarest removable type.
    const sig = (): string => [...new Set(finalList.filter((c) => c.kind === 'prop').map((c) => c.type))].sort().join(',');
    let s = sig();
    if (new Set(finalList.filter((c) => c.kind === 'prop').map((c) => c.type)).size >= 3 && (sigs.get(s) ?? 0) > 0) {
      const count = new Map<string, number>();
      for (const c of accepted) if (c.kind === 'prop') count.set(c.type, (count.get(c.type) ?? 0) + 1);
      const rare = [...count].sort((a, b) => a[1] - b[1])[0];
      if (rare) {
        for (let k = accepted.length - 1; k >= 0; k--) {
          if ((accepted[k] as Cand).kind === 'prop' && (accepted[k] as Cand).type === rare[0]) {
            finalList.splice(finalList.indexOf(accepted[k] as Cand), 1);
            accepted.splice(k, 1);
          }
        }
        s = sig();
      }
    }
    sigs.set(s, (sigs.get(s) ?? 0) + 1);
    for (const c of pool) {
      if (accepted.includes(c)) continue;
      if (c.kind === 'prop') dropProps.add(c.ref as PropPlacement);
      else dropDecals.add(c.ref);
    }
    // Candidates below the affinity floor go too.
    for (const c of list) {
      if (c.keep || c.aff >= COMPOSE.minAffinity) continue;
      if (c.kind === 'prop') dropProps.add(c.ref as PropPlacement);
      else dropDecals.add(c.ref);
    }
  }
  if (dropProps.size) plan.clutterCleared = [...dropProps].map((p) => p.pos.y * W + p.pos.x);
  if (dropProps.size) plan.props = plan.props.filter((p) => !dropProps.has(p));
  if (plan.decals && dropDecals.size) plan.decals = plan.decals.filter((d) => !dropDecals.has(d));
  pruneOpenDecals(plan);
}

/** What loose clutter a finished room carries: floor cells it covers, the room's floor size and its distinct types. */
export function roomClutter(plan: FloorPlan, roomId: number): { cells: number; floor: number; types: Set<string> } {
  const W = plan.width;
  const cells = new Set<number>();
  const types = new Set<string>();
  let floor = 0;
  for (let i = 0; i < plan.kinds.length; i++) if (plan.roomIds[i] === roomId && plan.kinds[i] === CellKind.Floor) floor++;
  for (const p of plan.props) {
    if (WALL_PROPS.has(p.type) || STRUCTURE_PROPS.has(p.type) || p.type.startsWith('lm_') || p.type === 'rug') continue;
    const i = p.pos.y * W + p.pos.x;
    if (plan.roomIds[i] !== roomId) continue;
    cells.add(i);
    types.add(p.type);
  }
  for (const d of plan.decals ?? []) {
    const i = Math.floor(d.y) * W + Math.floor(d.x);
    if (plan.roomIds[i] !== roomId) continue;
    cells.add(i);
    types.add(d.id);
  }
  return { cells: cells.size, floor, types };
}

// ---------------------------------------------------------------------------
// Arrangement: what is left is moved to where a designer would put it (see composition.ts).

const OWN_DECALS = new Set(['gilded_seal', 'tile_mosaic_broken', 'coin_spill', 'gem_scatter']);
const FIRE_DECALS = new Set(['scorch_blast', 'ember_burn', 'ash_pile', 'lava_crack']);
const FIRE_TYPES = new Set(['brazier', 'forge', 'campfire', 'lm_cauldron', 'cauldron', 'lm_works']);
/** How far (cells) a loose prop may be carried to its new place. */
const MOVE_RADIUS = 6;

/**
 * Loose, non-blocking clutter standing in open floor is carried to a wall or corner (beside other clutter where there is some,
 * in the part of the room that is lightest, tall pieces toward the far north-west walls); in a big room it never stays in the
 * middle (carried out, or dropped when there is no place). Blocking props, lights, rugs, landmarks and everything beside a
 * special cell or a doorway stay where they are, nothing is carried onto a room's walk route (`routes`, from dress.ts), nor into a cell the dressing keeps free (`keepFree`: the landmark's ring, rest spots), so no path, spawn, chest, trap or object cell changes. Runs in finalize()
 * after the dressing and the lights and before the hazards, rugs, decals and caches, which all read the props as they then
 * stand (a hazard never lands on a prop, so nothing here depends on one).
 */
export function arrangeProps(plan: FloorPlan, rng: Rng, routes: ReadonlySet<number>, keepFree: Uint8Array): void {
  const W = plan.width;
  const occ = new Set<number>(plan.props.map((p) => p.pos.y * W + p.pos.x));
  const lightAt = new Set(plan.lights.map((l) => l.pos.y * W + l.pos.x));
  const cacheAt = new Set((plan.caches ?? []).map((c) => c.pos.y * W + c.pos.x));
  const special = [plan.entrance, plan.exit, ...plan.restSpots, ...plan.spawns.map((s) => s.pos)].map((p) => p.y * W + p.x);
  const near = (i: number, list: number[], r: number): boolean => list.some((s) => cheb(s, i, W) <= r);
  const doors: number[] = [];
  for (let i = 0; i < plan.kinds.length; i++) if (plan.kinds[i] === CellKind.Door) doors.push(i);
  const floorBy = new Map<number, number[]>();
  for (let i = 0; i < plan.kinds.length; i++) if (plan.kinds[i] === CellKind.Floor && (plan.roomIds[i] as number) >= 0) (floorBy.get(plan.roomIds[i] as number) ?? floorBy.set(plan.roomIds[i] as number, []).get(plan.roomIds[i] as number) as number[]).push(i);
  const isLoose = (p: PropPlacement): boolean => {
    if (p.blocking || WALL_PROPS.has(p.type) || STRUCTURE_PROPS.has(p.type) || p.type.startsWith('lm_') || KEEP_TYPES.has(p.type)) return false;
    const i = p.pos.y * W + p.pos.x;
    return !lightAt.has(i) && !cacheAt.has(i) && !near(i, special, 1);
  };
  const dropped = new Set<PropPlacement>();
  for (const room of plan.rooms) {
    const cells = floorBy.get(room.id);
    if (!cells || cells.length < 10 || room.role === 'passage') continue;
    const rg = rng.fork(`room:${room.id}`);
    const inRoom = plan.props.filter((p) => plan.roomIds[p.pos.y * W + p.pos.x] === room.id && !WALL_PROPS.has(p.type));
    const bal = new Balance(room.bounds);
    for (const p of inRoom) bal.add(p.pos.x + 0.5, p.pos.y + 0.5, visualWeight(p.type, p.scale ?? 1));
    const loose = inRoom.filter(isLoose).sort((a, b) => visualWeight(b.type) - visualWeight(a.type) || a.pos.y * W + a.pos.x - (b.pos.y * W + b.pos.x));
    for (const p of loose) {
      const x = p.pos.x;
      const y = p.pos.y;
      const i = y * W + x;
      const centre = inClearCentre(room.bounds, cells.length, x + 0.5, y + 0.5);
      if (!centre && wallDistance(plan, x, y, 2) < 2) continue;
      const tall = TALL_PROPS.has(p.type);
      const w0 = visualWeight(p.type, p.scale ?? 1);
      let best = -1;
      let bs = -Infinity;
      for (const j of cells) {
        const jx = j % W;
        const jy = (j / W) | 0;
        const d = Math.hypot(jx - x, jy - y);
        if (d > MOVE_RADIUS || occ.has(j) || routes.has(j) || keepFree[j] === 1 || plan.elevation[j] !== plan.elevation[i] || near(j, special, 1) || near(j, doors, 2)) continue;
        if (wallDistance(plan, jx, jy, 2) > 0 || inClearCentre(room.bounds, cells.length, jx + 0.5, jy + 0.5)) continue;
        let corner = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (plan.kinds[(jy + dy) * W + jx + dx] !== CellKind.Floor && plan.kinds[(jy + dy) * W + jx + dx] !== CellKind.Door) corner++;
        let company = 0;
        for (const o of inRoom) if (o !== p && !o.blocking && cheb(o.pos.y * W + o.pos.x, j, W) <= 2 && o.type !== 'rug') company++;
        const sc = anchorScore(0, corner) + Math.min(company, 3) * 0.9 + bal.bonus(jx + 0.5, jy + 0.5) - d * 0.3 + (tall ? farBias(room.bounds, jx + 0.5, jy + 0.5) * 1.4 : 0) + rg.next() * 0.6;
        if (sc > bs) {
          bs = sc;
          best = j;
        }
      }
      if (best >= 0) {
        occ.delete(i);
        occ.add(best);
        bal.add(x + 0.5, y + 0.5, -w0);
        p.pos = { x: best % W, y: (best / W) | 0 };
        p.rotation = rg.int(0, 3);
        bal.add(p.pos.x + 0.5, p.pos.y + 0.5, w0);
      } else if (centre) dropped.add(p);
    }
  }
  if (dropped.size) {
    plan.clutterCleared = (plan.clutterCleared ?? []).concat([...dropped].map((p) => p.pos.y * W + p.pos.x));
    plan.props = plan.props.filter((p) => !dropped.has(p));
  }
}

/** Decals lying in open floor need a reason: a wall, water, a fire, a prop or something special close by; the rest are dropped. */
function pruneOpenDecals(plan: FloorPlan): void {
  if (!plan.decals?.length) return;
  const W = plan.width;
  const H = plan.height;
  const special = [plan.entrance, plan.exit, ...plan.restSpots, ...plan.spawns.map((s) => s.pos), ...(plan.hazards ?? []).map((h) => h.pos)];
  plan.decals = plan.decals.filter((d) => {
    const x = Math.floor(d.x);
    const y = Math.floor(d.y);
    const room = plan.roomIds[y * W + x] as number;
    if (room < 0 || plan.rooms[room]?.role === 'passage' || CIRCLE_DECALS.has(d.id) || OWN_DECALS.has(d.id)) return true;
    if (special.some((c) => Math.max(Math.abs(c.x - x), Math.abs(c.y - y)) <= 1) || wallDistance(plan, x, y, 3) <= 1) return true;
    const near = (p: PropPlacement, r: number): boolean => Math.hypot(p.pos.x + 0.5 - d.x, p.pos.y + 0.5 - d.y) <= r;
    if (FIRE_DECALS.has(d.id) && plan.props.some((p) => FIRE_TYPES.has(p.type) && near(p, 3))) return true;
    for (let yy = -2; yy <= 2; yy++) {
      for (let xx = -2; xx <= 2; xx++) {
        const cx = x + xx;
        const cy = y + yy;
        if (cx >= 0 && cy >= 0 && cx < W && cy < H && plan.kinds[cy * W + cx] === CellKind.Water) return true;
      }
    }
    return plan.props.some((p) => !WALL_PROPS.has(p.type) && near(p, 2.2));
  });
}

import type { Rng } from '../core/rng';
import { AMBIENT_DECALS, DECAL_TUNING, MOSS_THEMES, decalById, type DecalId, type PlacedDecal } from '../core/decals';
import type { FloorPlan, Room } from '../core/types';
import { CellKind } from '../core/types';
import { NEI4, NEI8 } from './grid';
import { rugFootprint } from './rugs';
import { anchorScore, inClearCentre, satelliteOffsets, wallDistance } from './composition';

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
/** Props hung on a wall: a decal may lie under them. */
const WALL_HUNG = new Set(['torch', 'banner', 'pipe', 'vines', 'chain', 'sword_mount', 'weapon_rack', 'lantern', 'iron_bars']);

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

const STAINS: ReadonlySet<DecalId> = new Set(['blood_pool', 'blood_smear', 'scorch_blast', 'ember_burn', 'slime_toxic', 'slime_trail', 'ichor_splat', 'claw_marks', 'ash_pile', 'lava_crack', 'lightning_burn', 'acid_pool', 'tar_puddle', 'water_puddle', 'ice_puddle', 'potion_spill', 'poison_mist']);

/** Adds a decal at a point if it fits and the floor is under the cap; true when added. Size and turn come from `rng`. */
export function tryAddDecal(plan: FloorPlan, ctx: DecalCtx, id: DecalId, x: number, y: number, rng: Rng, o: { s?: number } = {}): boolean {
  const def = decalById(id);
  if (!def) return false;
  // Round first: the stored point (two decimals) is what must lie on floor.
  x = +x.toFixed(2);
  y = +y.toFixed(2);
  const list = plan.decals ?? (plan.decals = []);
  if (list.length >= DECAL_TUNING.maxStatic) return false;
  const s = o.s ?? +(def.size[0] + rng.next() * (def.size[1] - def.size[0])).toFixed(2);
  if (!decalFits(plan, ctx, id, x, y, s, { onRug: STAINS.has(id) })) return false;
  // Layering: a decal never lies on another decal or under a prop (circles are focal pieces and exempt).
  if (id !== 'arcane_circle' && id !== 'hell_circle') {
    const r = s * 0.3;
    for (const d of list) {
      if (d.id === 'arcane_circle' || d.id === 'hell_circle') continue;
      if (Math.hypot(d.x - x, d.y - y) < (d.s * 0.3 + r) * 0.8 + 0.35) return false;
    }
    for (const p of plan.props) if (!WALL_HUNG.has(p.type) && Math.hypot(p.pos.x + 0.5 - x, p.pos.y + 0.5 - y) < r + 0.35) return false;
  }
  list.push({ id, x: +x.toFixed(2), y: +y.toFixed(2), s, rot: +(rng.next() * Math.PI * 2).toFixed(3), tone: +rng.next().toFixed(3) });
  return true;
}

/** A point inside cell `i`, a little off its centre. */
const jitterIn = (W: number, i: number, rng: Rng): [number, number] => [(i % W) + 0.5 + (rng.next() - 0.5) * 0.5, ((i / W) | 0) + 0.5 + (rng.next() - 0.5) * 0.5];


// ---------------------------------------------------------------------------
// Composition: decals follow logic (see composition.ts). A decal group grows from a seed that is anchored to the room (a wall
// run, a corner, the edge of water, the foot of the thing that made the stain), a hero with smaller satellites round it;
// open floor, and in a big room above all the middle, stays clear.

/** Decals that are deliberate centrepieces or loot piles placed by their own rules: never clustered or pushed to the walls. */
const OWN_RULES: ReadonlySet<string> = new Set(['arcane_circle', 'hell_circle', 'gilded_seal', 'tile_mosaic_broken', 'coin_spill', 'gem_scatter']);
/** Stains left by a fire: they gather round the things that burn. */
const FIRE_STAINS: ReadonlySet<string> = new Set(['scorch_blast', 'ember_burn', 'ash_pile', 'lava_crack']);
const FIRE_PROPS: ReadonlySet<string> = new Set(['brazier', 'forge', 'campfire', 'lm_cauldron', 'cauldron', 'lm_works']);
/** Trails and streaks lie along a wall (they run with the room's edge). */
const TRAILS: ReadonlySet<string> = new Set(['slime_trail', 'blood_smear', 'silt_streak', 'beetle_trail']);

/** Score of putting a decal of `id` on cell i (higher is better): anchored to walls, corners, water, fires; open floor loses. */
function decalAppeal(plan: FloorPlan, id: DecalId, i: number, fires: Array<[number, number]>): number {
  const W = plan.width;
  const x = i % W;
  const y = (i / W) | 0;
  const wd = wallDistance(plan, x, y, 3);
  let corner = 0;
  for (const [dx, dy] of NEI4) if (plan.kinds[(y + dy) * W + x + dx] !== CellKind.Floor && plan.kinds[(y + dy) * W + x + dx] !== CellKind.Door) corner++;
  let s = anchorScore(wd, corner) * (TRAILS.has(id) ? 0.7 : 1);
  if (FIRE_STAINS.has(id) && fires.length) {
    const d = Math.min(...fires.map((f) => Math.hypot(f[0] - x, f[1] - y)));
    s += d <= 2.5 ? 2.5 - d : -1;
  }
  return s;
}

/**
 * Places `want` decals of `id` as one group: the seed on the best cell (caller's `score` plus anchoring plus noise), then smaller
 * satellites at spaced offsets round it. A single wanted decal sometimes brings two small companions along (puddles and
 * moss seldom lie alone). Returns how many were placed.
 */
function clusterScatter(plan: FloorPlan, ctx: DecalCtx, id: DecalId, cells: number[], want: number, rg: Rng, score: ((i: number) => number) | undefined, limit: number): number {
  const W = plan.width;
  const def = decalById(id);
  if (!def || want <= 0) return 0;
  const roomId = cells.length ? (plan.roomIds[cells[0] as number] as number) : -1;
  const bounds = plan.rooms[roomId]?.bounds;
  const fires = plan.props.filter((p) => FIRE_PROPS.has(p.type)).map((p) => [p.pos.x, p.pos.y] as [number, number]);
  const own = OWN_RULES.has(id);
  const total = (): number => plan.decals?.length ?? 0;
  const scored = cells
    .filter((i) => own || !bounds || !inClearCentre(bounds, floorCount(plan, roomId), (i % W) + 0.5, ((i / W) | 0) + 0.5))
    .map((i) => ({ i, s: (score ? score(i) : 0) + (own ? 0 : decalAppeal(plan, id, i, fires)) + rg.next() * 1.2 }))
    .sort((a, b) => b.s - a.s);
  let n = 0;
  let hero: [number, number, number] | null = null;
  for (const c of scored.slice(0, 40)) {
    if (total() >= limit) break;
    const [x, y] = jitterIn(W, c.i, rg);
    const s = own ? undefined : +(def.size[0] + (0.55 + rg.next() * 0.45) * (def.size[1] - def.size[0])).toFixed(2);
    if (tryAddDecal(plan, ctx, id, x, y, rg, s === undefined ? {} : { s })) {
      hero = [x, y, s ?? (plan.decals?.[total() - 1]?.s as number)];
      n++;
      break;
    }
  }
  if (!hero || own) return n;
  const extra = want > 1 ? want - 1 : rg.chance(0.4) ? 2 : 0;
  const offs = satelliteOffsets(rg, extra + 1);
  for (const o of offs) {
    if (total() >= limit) break;
    const s = +Math.max(def.size[0] * 0.75, hero[2] * (0.45 + rg.next() * 0.25)).toFixed(2);
    // Satellites hug the hero: pushed out far enough that the pair do not overlap.
    const reach = hero[2] * 0.3 + s * 0.3 + 0.5;
    const len = Math.hypot(o[0], o[1]) || 1;
    const k = Math.max(1, reach / len);
    if (tryAddDecal(plan, ctx, id, hero[0] + o[0] * k, hero[1] + o[1] * k, rg, { s })) n++;
  }
  return n;
}

const floorCounts = new WeakMap<FloorPlan, Map<number, number>>();
function floorCount(plan: FloorPlan, roomId: number): number {
  let m = floorCounts.get(plan);
  if (!m) {
    m = new Map();
    for (let i = 0; i < plan.roomIds.length; i++) if (plan.kinds[i] === CellKind.Floor) m.set(plan.roomIds[i] as number, (m.get(plan.roomIds[i] as number) ?? 0) + 1);
    floorCounts.set(plan, m);
  }
  return m.get(roomId) ?? 0;
}

export function placeDecals(plan: FloorPlan, rng: Rng): void {
  plan.decals = [];
  if (!DECAL_TUNING.enabled) return;
  const W = plan.width;
  const ctx = decalContext(plan);
  const theme = plan.theme;
  const thin = DECAL_TUNING.scatter[theme];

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
  const scatter = (id: DecalId, cells: number[], want: number, rg: Rng, score?: (i: number) => number): number => clusterScatter(plan, ctx, id, cells, want, rg, score, DECAL_TUNING.maxStatic);

  for (const room of rooms) {
    const cells = cellsOf(room);
    if (cells.length < 6) continue;
    const rg = rr.fork(`room:${room.id}`);
    const chance = DECAL_TUNING.roomChance;
    const purpose = room.purpose;
    // Moss: wet, overgrown and ruined floors, along the walls.
    if (MOSS_THEMES.includes(theme) && room.role !== 'boss' && rg.chance(chance * 1.1 * thin)) scatter('moss_patch', cells, rg.int(1, 2), rg, (i) => wallSide(i) * 2 + rg.next());
    // Frost: ice floors, scattered.
    if (theme === 'ice' && rg.chance(chance * 1.2 * thin)) scatter('frost_patch', cells, rg.int(1, 3), rg);
    // A spell circle: study and archive halls, shrines and reliquaries, near the middle.
    const arcane = ((theme === 'library' && (purpose === 'study' || purpose === 'archive')) || purpose === 'shrine' || purpose === 'reliquary') && rg.chance(0.65);
    if (arcane) {
      const near = cells.slice().sort((a, b) => Math.hypot((a % W) - room.center.x, ((a / W) | 0) - room.center.y) - Math.hypot((b % W) - room.center.x, ((b / W) | 0) - room.center.y));
      for (const size of [2.4, 2.0]) {
        let done = false;
        for (const i of near.slice(0, 14)) {
          const [x, y] = [(i % W) + 0.5, ((i / W) | 0) + 0.5];
          if (tryAddDecal(plan, ctx, theme === 'hell' ? 'hell_circle' : 'arcane_circle', x, y, rg, { s: size })) {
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

  placeExtraDecals(plan, ctx, rng.fork('extra'));

  // Frost round the cold vents.
  const rv = rng.fork('vents');
  for (const h of plan.hazards ?? []) if (h.kind === 'vent' && h.element === 'cold') tryAddDecal(plan, ctx, 'frost_patch', h.pos.x + 0.5, h.pos.y + 0.5, rv, { s: 2 });
}

/** Static decals left free for the encounter dressing (spider webs, acid pools) when the extras are placed. */
const ENCOUNTER_RESERVE = 6;

/**
 * The second sheet (December 2026): themed floor litter. Runs after the first sheet's rules, on its own forks, so the older
 * decals of a seed do not move; modest per room (0..2 each, chance-gated) and held under maxStatic - ENCOUNTER_RESERVE.
 */
function placeExtraDecals(plan: FloorPlan, ctx: DecalCtx, rng: Rng): void {
  const W = plan.width;
  const theme = plan.theme;
  const thin = DECAL_TUNING.scatter[theme];
  const limit = DECAL_TUNING.maxStatic - ENCOUNTER_RESERVE;
  const cellsOf = (room: Room): number[] => {
    const out: number[] = [];
    for (let i = 0; i < plan.roomIds.length; i++) if (plan.roomIds[i] === room.id && plan.kinds[i] === CellKind.Floor) out.push(i);
    return out;
  };
  const wallN = (i: number): number => NEI8.filter(([dx, dy]) => plan.kinds[((((i / W) | 0) + dy) * W) + (i % W) + dx] === CellKind.Wall).length;
  const cornerN = (i: number): number => NEI4.filter(([dx, dy]) => plan.kinds[((((i / W) | 0) + dy) * W) + (i % W) + dx] === CellKind.Wall).length;
  const nearKind = (i: number, k: CellKind): number => NEI8.filter(([dx, dy]) => plan.kinds[((((i / W) | 0) + dy) * W) + (i % W) + dx] === k).length;
  const scatter = (id: DecalId, cells: number[], want: number, rg: Rng, score?: (i: number) => number): number => clusterScatter(plan, ctx, id, cells, want, rg, score, limit);
  const lair = plan.lair?.colour;
  const rooms = plan.rooms.filter((r) => r.role !== 'passage');
  const chest = plan.spawns.filter((s) => s.role === 'chest');
  const WET: readonly string[] = ['sewers', 'marsh', 'depths', 'fungal', 'drowned'];
  const FIERY: readonly string[] = ['foundry', 'hell'];
  const BONY: readonly string[] = ['crypt', 'warrens', 'hold'];
  for (const room of rooms) {
    const cells = cellsOf(room);
    if (cells.length < 6) continue;
    const rg = rng.fork(`room:${room.id}`);
    const purpose = room.purpose;
    const boss = room.role === 'boss';
    const near = (id: DecalId, chance: number, max: number, score?: (i: number) => number): void => {
      if (rg.chance(chance * (AMBIENT_DECALS.has(id) ? thin : 1))) scatter(id, cells, rg.int(1, max), rg, score);
    };
    if (WET.includes(theme) || purpose === 'cistern' || purpose === 'flooded' || purpose === 'reedbed') {
      // Puddles, favouring cells beside water.
      near('water_puddle', purpose === 'cistern' || purpose === 'flooded' ? 0.7 : 0.35, 2, (i) => nearKind(i, CellKind.Water) * 2 + rg.next());
    }
    if (FIERY.includes(theme)) {
      near('ash_pile', 0.4, 2, (i) => wallN(i) + rg.next());
      if (theme === 'hell' || purpose === 'slagpit' || purpose === 'smithy') near('lava_crack', 0.4, 2);
    }
    if (theme === 'foundry' || theme === 'sewers') near('tar_puddle', 0.3, 1);
    if (theme === 'ruin' || theme === 'depths' || purpose === 'collapsed' || purpose === 'rockfall' || purpose === 'toppled') near('dust_rubble', 0.4, 2, (i) => wallN(i) + rg.next());
    if (theme === 'ruin') near('sand_drift', 0.3, 1, (i) => wallN(i) + rg.next());
    // The necropolis is buried in sand and gravel, and its dead are old: drifts along the walls, fallen stone, scattered bone.
    if (theme === 'necropolis') {
      near('sand_drift', 0.7, 2, (i) => wallN(i) + rg.next());
      near('dust_rubble', 0.3, 1, (i) => wallN(i) + rg.next());
      if (purpose === 'burial' || purpose === 'embalming' || purpose === 'reliquary') near('bone_scatter', 0.4, 1, (i) => wallN(i) + rg.next());
      near('sand_spill', 0.35, 1, (i) => wallN(i) + rg.next());
      near('beetle_trail', 0.2, 1);
      if (boss || purpose === 'reliquary' || purpose === 'frieze') near('gilded_seal', boss ? 0.8 : 0.3, 1, (i) => -wallN(i) + rg.next());
      near('tile_mosaic_broken', 0.15, 1, (i) => -wallN(i) + rg.next());
    }
    if (theme === 'ice') near('ice_puddle', 0.4, 2);
    if (theme === 'drowned') {
      near('dust_rubble', 0.2, 1, (i) => wallN(i) + rg.next());
      near('silt_algae', 0.4, 2, (i) => nearKind(i, CellKind.Water) * 2 + rg.next());
      near('barnacle_crust', 0.35, 2, (i) => wallN(i) + rg.next());
      near('kelp_tangle', 0.3, 1, (i) => nearKind(i, CellKind.Water) * 2 + rg.next());
      near('silt_streak', 0.25, 1);
      near('tile_mosaic_broken', boss ? 0.7 : 0.15, 1, (i) => -wallN(i) + rg.next());
    }
    // A web in a corner (crypt, depths and forest stand for the cave-like themes).
    if ((theme === 'crypt' || theme === 'depths' || theme === 'forest') && rg.chance(0.25)) scatter('spider_web', cells.filter((i) => cornerN(i) >= 2), 1, rg);
    if (BONY.includes(theme) && (purpose === 'ossuary' || purpose === 'tomb' || purpose === 'den' || purpose === 'larder' || purpose === 'reliquary' || (theme === 'crypt' && rg.chance(0.25 * thin)))) near('bone_scatter', 0.5, 2, (i) => wallN(i) + rg.next());
    else if (purpose === 'den' || purpose === 'nest') near('bone_scatter', 0.5, 2);
    if (purpose === 'barracks' || purpose === 'camp' || purpose === 'den' || purpose === 'nest') near('straw_scatter', 0.5, 2, (i) => wallN(i) + rg.next());
    if (purpose === 'study' || purpose === 'archive' || purpose === 'smithy' || purpose === 'sacrifice') near('potion_spill', purpose === 'study' ? 0.5 : 0.25, 1);
    if (room.role === 'treasure' || purpose === 'hoard' || (theme === 'lair' && boss)) {
      const coins = (plan.decals ?? []).filter((d) => d.id === 'coin_spill' && plan.roomIds[Math.floor(d.y) * W + Math.floor(d.x)] === room.id);
      const mine = chest.filter((c) => c.roomId === room.id);
      const beside = mine.flatMap((c) => NEI8.map(([dx, dy]) => (c.pos.y + dy) * W + c.pos.x + dx)).filter((i) => cells.includes(i));
      const want = theme === 'lair' && boss ? 2 : rg.int(1, 2);
      let n = 0;
      for (const c of coins) if (n < want) n += scatter('gem_scatter', cells.filter((i) => Math.abs((i % W) + 0.5 - c.x) <= 2 && Math.abs(((i / W) | 0) + 0.5 - c.y) <= 2), 1, rg);
      if (n < want) n += scatter('gem_scatter', beside.length ? beside : cells, want - n, rg);
    }
    if (theme === 'lair' && lair) {
      const colourDecal: Record<string, DecalId> = { red: 'lava_crack', blue: 'lightning_burn', green: 'poison_mist', black: 'acid_pool', white: 'ice_puddle' };
      const id = colourDecal[lair] as DecalId;
      if (boss) {
        scatter(id, cells, 3, rg);
        scatter('bone_scatter', cells, 2, rg, (i) => wallN(i) + rg.next());
      } else near(id, 0.35, 1);
    }
  }

  // Hazards: rubble by rotten floors, ash and cracks by fire vents, ice by thin ice and cold vents.
  const rv = rng.fork('hazards');
  for (const h of plan.hazards ?? []) {
    if ((plan.decals?.length ?? 0) >= limit) break;
    const [x, y] = [h.pos.x + 0.5, h.pos.y + 0.5];
    if (h.kind === 'crack' && rv.chance(0.6 * DECAL_TUNING.scatter[theme])) tryAddDecal(plan, ctx, 'dust_rubble', x, y, rv, { s: 1.6 });
    else if (h.kind === 'thinIce' && rv.chance(0.35)) tryAddDecal(plan, ctx, 'ice_puddle', x, y, rv);
    else if (h.kind === 'vent' && h.element === 'cold' && rv.chance(0.5)) tryAddDecal(plan, ctx, 'ice_puddle', x + (rv.next() - 0.5), y + (rv.next() - 0.5), rv);
    else if (h.kind === 'vent' && h.element === 'fire') {
      if (rv.chance(0.5)) tryAddDecal(plan, ctx, 'ash_pile', x + (rv.next() - 0.5), y + (rv.next() - 0.5), rv);
      if (rv.chance(0.4)) tryAddDecal(plan, ctx, 'lava_crack', x, y, rv, { s: 1.5 });
    }
  }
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

import { Rng, hashSeed } from '../core/rng';
import type { FloorPlan, GridPos, MonsterDef, PropPlacement, RoomRole, ThemeId } from '../core/types';
import { LANDMARKS, THEME_DRESS, VIGNETTES, type Anchor, type Purpose, type Vignette } from './dressData';
import { Grid, K, NEI4, NEI8, isWalkKind } from './grid';
import type { PropLayer, RoomInfo } from './layout';
import { rugFootprint } from './rugs';
import { decalContext, tryAddDecal } from './decals';
import { COMPOSE, roomClutter } from './compose';
import { Balance, COMPOSITION, TALL_PROPS, farBias, visualWeight } from './composition';
import type { DecalId } from '../core/decals';
import { PROP_OBSTACLE } from './obstacles';
import { PROP_BLOCKING, propAllowed } from './validate';

/**
 * Set dressing: composed rooms instead of props sprinkled cell by cell.
 *
 * Landmarks: each floor gets at most ONE large centrepiece (a mausoleum, a fountain, a siege engine, a great tree...; the
 * type is per theme, see LANDMARKS). It goes into the largest room that has a clear spot: a 3x3 of free floor of one level,
 * off every walk route (and one cell away from them), at least two cells from every spawn slot, chest, rest spot, the
 * entrance and the exit. It is a blocking prop on its own cell only; the ring round it stays free of other dressing so the
 * model can spread over it. Never in the boss hall.
 *
 * Runs in finalize() once spawns, rest spots, chests and torches are known, so it can never move a fight:
 *  - Litter the theme scattered over room floors (lone rubble, bones, cobwebs, drifts, book piles) is lifted first;
 *    litter that belongs to something (beside furniture, a drop or water) and every passage strip stays.
 *  - Each room but the boss hall gets a purpose from the theme's list (storeroom, shrine, barracks, nest...), stored on
 *    the plan's Room. It picks the room's vignettes, scales its budget and biases its light colour.
 *  - Each room gets a level (bare, light, normal, dense) and a prop budget from its size, level and purpose. Most of the
 *    budget goes to one or two focal vignettes (authored clusters, see dressData.ts) placed at their preferred anchor
 *    (corner, wall, beside a door, centre, open floor); built themes may mirror a focal vignette across the room's axis.
 *    What is left touches a quiet corner or two. The middle of the room stays empty.
 *  - The walk routes between a room's doorways (and to its centre, entrance, exit and chests) are kept clear of every
 *    dressing prop, and blocking dressing never stands beside them.
 *  - Blocking dressing goes only where it cannot change a fight or a route: against a wall in entrance and treasure
 *    rooms, and only into a room's inner corners (never a hazardous prop, never in a room with a chest) in combat and
 *    boss rooms. A blocking piece refused there falls back to its non-blocking `alt` or is left out.
 */

export type DressLevel = 'bare' | 'light' | 'normal' | 'dense';

export interface RoomDress {
  id: number;
  role: RoomRole;
  purpose?: string;
  level: DressLevel;
  budget: number;
  /** Dressing props placed in the room (vignettes, children and touches). */
  placed: number;
  /** Focal vignettes placed (a mirrored copy counts once). */
  focal: number;
  /** The landmark prop type standing in this room, if it is the floor's landmark room. */
  landmark?: string;
  /** Cells of the room kept clear for walking between its doorways. */
  route: number[];
}

export interface DressReport {
  rooms: RoomDress[];
  /** The props the dressing pass placed (as they stand after any were taken back). */
  props: PropPlacement[];
  /** Litter props lifted before dressing. */
  stripped: number;
}

export interface DressEnv {
  g: Grid;
  plan: FloorPlan;
  props: PropLayer;
  infos: RoomInfo[];
  doorDist: Int16Array;
  edge: Uint8Array;
  theme: ThemeId;
}

const LEVEL_MULT: Record<DressLevel, number> = { bare: 0.3, light: 0.65, normal: 1, dense: 1.9 };
/** Props per walkable cell at level 'normal' before the purpose's density. */
const BASE_DENSITY = 0.15;
const MAX_BUDGET = 22;
/** Smallest room (floor cells) that gets the landmark. */
const LANDMARK_MIN_CELLS = 24;
/** Smallest room for the compact landmark. */
const LANDMARK_MIN_CELLS_SMALL = 12;
/** Drawing scale of the landmark by size tier (full, compact, micro). */
export const LANDMARK_SCALE = [1, 0.7, 0.55] as const;
/** Purposes that suit a room's formation (see formations.ts). */
const FORMATION_PURPOSE: Record<string, string[]> = { camp: ['camp', 'barracks', 'mess'], den: ['den', 'nest', 'hoard'], lair: ['den', 'nest', 'hoard'] };
const FIRES = new Set(['campfire', 'ashes', 'forge', 'brazier']);
const WALL_MOUNTED = new Set(['torch', 'pipe', 'banner', 'vines', 'weapon_rack', 'chain', 'sword_mount']);

// ---------------------------------------------------------------------------
// Litter

const LITTER = new Set(['rubble', 'bones', 'cobweb', 'snow_drift', 'book_pile', 'mushrooms']);
const KEEP_MUSHROOMS = new Set<ThemeId>(['fungal', 'forest', 'marsh']);

/** Lift lone litter the theme scattered over room floors (only props in `original`, i.e. placed by the theme). */
export function stripLitter(env: DressEnv, original: Set<PropPlacement>): number {
  const { g, props, theme } = env;
  const w = g.w;
  let n = 0;
  for (let k = props.list.length - 1; k >= 0; k--) {
    const p = props.list[k] as PropPlacement;
    if (p.blocking || p.scale !== undefined || !original.has(p) || !LITTER.has(p.type)) continue;
    if (p.type === 'mushrooms' && KEEP_MUSHROOMS.has(theme)) continue;
    const i = p.pos.y * w + p.pos.x;
    if ((g.room[i] as number) < 0) continue;
    let keep = false;
    for (const [dx, dy] of NEI8) {
      const x = p.pos.x + dx;
      const y = p.pos.y + dy;
      if (!g.inb(x, y)) continue;
      const j = y * w + x;
      const k2 = g.kinds[j];
      if (k2 === K.Chasm || k2 === K.Water || props.occ[j] === 2) {
        keep = true;
        break;
      }
    }
    if (keep) continue;
    props.list.splice(k, 1);
    props.occ[i] = 0;
    props.tint.delete(i);
    n++;
  }
  return n;
}

// ---------------------------------------------------------------------------
// Rooms

interface Frame {
  /** Unit step out of the wall into the room. */
  ox: number;
  oy: number;
  /** Unit step along the wall. */
  ax: number;
  ay: number;
}

interface Cand {
  i: number;
  f: Frame;
  score: number;
}

const dirOf = (dx: number, dy: number): number => NEI4.findIndex(([x, y]) => x === dx && y === dy);

/** Dress every room; returns what was done per room. Assigns `purpose` on plan.rooms. */
export function dressRooms(env: DressEnv, rng: Rng): RoomDress[] {
  const { g, plan, infos } = env;
  const td = THEME_DRESS[env.theme];
  const w = g.w;
  const spawnAt = new Set(plan.spawns.map((s) => s.pos.y * w + s.pos.x));
  const chestRooms = new Set(plan.spawns.filter((s) => s.role === 'chest').map((s) => s.roomId));
  const near = (i: number, pts: GridPos[], r: number): boolean => pts.some((p) => Math.max(Math.abs(p.x - (i % w)), Math.abs(p.y - ((i / w) | 0))) <= r);
  const chests = plan.spawns.filter((s) => s.role === 'chest').map((s) => s.pos);
  const slots = plan.spawns.filter((s) => s.role !== 'chest').map((s) => s.pos);

  // Purposes: weighted, a used purpose is much less likely to come up again on the same floor.
  const used = new Map<string, number>();
  const purposeOf = new Map<number, Purpose>();
  for (const r of infos) {
    if (r.role === 'boss' || r.role === 'passage') continue;
    const pool = td.purposes.filter((p) => (p.roles ?? ['entrance', 'combat', 'treasure']).includes(r.role));
    if (pool.length === 0) continue;
    // A room whose monsters camp or den is dressed to match.
    const formation = plan.rooms[r.id]?.formation;
    const fits = FORMATION_PURPOSE[formation ?? ''] ?? [];
    const wt = (p: Purpose): number => p.w * 0.2 ** (used.get(p.id) ?? 0) * (fits.includes(p.id) ? 6 : 1);
    const pick = rng.weighted(pool, pool.map(wt));
    used.set(pick.id, (used.get(pick.id) ?? 0) + 1);
    purposeOf.set(r.id, pick);
    (plan.rooms[r.id] as FloorPlan['rooms'][number]).purpose = pick.id;
  }

  // Levels: varied across the floor, at least one bare and one dense room where there are enough rooms.
  const levelOf = new Map<number, DressLevel>();
  const order = rng.shuffle(infos.filter((r) => r.role === 'combat').map((r) => r.id));
  order.forEach((id, k) => levelOf.set(id, k === 0 ? 'dense' : k === 1 && order.length >= 4 ? 'bare' : rng.weighted<DressLevel>(['bare', 'light', 'normal', 'dense'], [0.1, 0.3, 0.38, 0.22])));
  for (const r of infos) {
    if (r.role === 'entrance') levelOf.set(r.id, rng.chance(0.5) ? 'light' : 'normal');
    else if (r.role === 'treasure') levelOf.set(r.id, rng.chance(0.5) ? 'normal' : 'dense');
    else if (r.role === 'boss') levelOf.set(r.id, 'light');
  }

  // The landmark: the largest room with a clear spot (a second-largest one now and then, so it is not always the same room).
  const lmType = LANDMARKS[env.theme];
  const entranceExit = [plan.entrance, plan.exit];
  /**
   * A spot for the landmark in room r, by size tier. Tier 0 (full size) needs a clear 3x3 of one level, the model spreads
   * over it. Tier 1 (compact, scale LANDMARK_SCALE[1]) needs the cell and its four neighbours clear; walls may touch its
   * diagonals. Tier 2 (micro) needs only its own cell, with no blocking prop
   * round it. Tier 3 is a micro landmark in the boss hall, three cells from every slot and the exit. Every tier stays off the walk routes (tier 0 and 1 also off their 4-neighbours), clear of the doorways, and
   * away from spawn slots, chests, rest spots, the entrance and the exit; PropLayer.can() still refuses a cell whose
   * ring it would cut.
   */
  const landmarkSpot = (r: RoomInfo, route: Set<number>, rr: Rng, tier: number): number | null => {
    const centre = r.center.y * w + r.center.x;
    let best = -1;
    let bestScore = -Infinity;
    const clr = tier === 3 ? 3 : tier === 0 ? 2 : 1;
    for (const i of r.cells) {
      const x = i % w;
      const y = (i / w) | 0;
      if (g.kinds[i] !== K.Floor || route.has(i) || spawnAt.has(i) || (env.edge[i] as number) < (tier === 0 ? 2 : 1) || (env.doorDist[i] as number) < 2) continue;
      if (env.props.reserved[i]) continue;
      if (near(i, plan.restSpots, clr) || near(i, chests, clr) || near(i, slots, clr) || near(i, entranceExit, clr)) continue;
      let clear = true;
      for (let dy = -1; dy <= 1 && clear; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const j = i + dy * w + dx;
          const diag = dx !== 0 && dy !== 0;
          if (tier >= 2 || (tier === 1 && diag)) {
            if (env.props.occ[j] === 2 || (tier === 1 && route.has(j))) {
              clear = false;
              break;
            }
            continue;
          }
          if (g.kinds[j] !== K.Floor || g.room[j] !== r.id || env.props.occ[j] === 2 || env.props.keepFree[j] || g.elev[j] !== g.elev[i] || route.has(j)) {
            clear = false;
            break;
          }
        }
      }
      if (!clear) continue;
      if (!env.props.can(x, y, true)) continue;
      let far = 9;
      for (const c of route) far = Math.min(far, cheb(c, i, w));
      const score = Math.min(far, 4) * 0.8 - cheb(i, centre, w) * 0.5 + rr.next() * 1.2;
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    return best < 0 ? null : best;
  };
  let lm: { room: number; cell: number; tier: number } | null = null;
  if (lmType && propAllowed(env.theme, lmType)) {
    const lr = rng.fork('landmark');
    const cands = infos
      .filter((r) => r.role !== 'boss' && r.role !== 'passage')
      .map((r) => ({ r, n: r.cells.filter((i) => g.kinds[i] === K.Floor).length }))
      .sort((a, b) => b.n - a.n || a.r.id - b.r.id);
    // The big rooms, in the order the full-size landmark tries them (the first two swapped now and then); the compact
    // and micro variants then also try the smaller rooms.
    const big = cands.filter((c) => c.n >= LANDMARK_MIN_CELLS);
    if (big.length > 1 && lr.chance(0.3)) big.splice(0, 2, big[1] as (typeof big)[number], big[0] as (typeof big)[number]);
    const smaller = [...big, ...cands.filter((c) => c.n < LANDMARK_MIN_CELLS && c.n >= LANDMARK_MIN_CELLS_SMALL)];
    // Full size first, anywhere on the floor; only then the compact and micro variants.
    // Last resort, tier 3: a micro landmark in the boss hall, three cells from every slot and the exit.
    const bossCands = infos.filter((r) => r.role === 'boss').map((r) => ({ r, n: r.cells.filter((i) => g.kinds[i] === K.Floor).length }));
    for (let tier = 0; tier <= 3 && !lm; tier++) {
      for (const c of tier === 3 ? bossCands : tier === 0 ? big : smaller) {
        const cell = landmarkSpot(c.r, roomRoute(env, c.r), lr.fork(tier === 0 ? `r${c.r.id}` : `r${c.r.id}t${tier}`), tier);
        if (cell !== null) {
          lm = { room: c.r.id, cell, tier };
          break;
        }
      }
    }
  }


  const out: RoomDress[] = [];
  for (const r of infos) {
    if (r.role === 'passage') continue;
    const purpose = purposeOf.get(r.id);
    const level = levelOf.get(r.id) ?? 'normal';
    const floorCells = r.cells.filter((i) => g.kinds[i] === K.Floor).length;
    const budget = Math.max(level === 'bare' ? 1 : 3, Math.min(MAX_BUDGET, Math.round(floorCells * BASE_DENSITY * LEVEL_MULT[level] * (purpose?.density ?? 0.6))));
    const route = roomRoute(env, r);
    const rec: RoomDress = { id: r.id, role: r.role, purpose: purpose?.id, level, budget, placed: 0, focal: 0, route: [...route] };
    out.push(rec);
    const rr = rng.fork(`room:${r.id}`);
    const nearRoute = new Set<number>();
    for (const c of route) {
      nearRoute.add(c);
      for (const [dx, dy] of NEI8) nearRoute.add(c + dy * w + dx);
    }
    const hasChest = chestRooms.has(r.id);
    const fight = r.role === 'combat' || r.role === 'boss';

    const fireNear = (i: number): boolean => env.props.list.some((p) => FIRES.has(p.type) && Math.max(Math.abs(p.pos.x - (i % w)), Math.abs(p.pos.y - ((i / w) | 0))) <= 3);
    /** Whether a prop of this type may stand on cell i of this room (`facing`: rotation it would get). */
    const ok = (type: string, i: number, facing: number): boolean => {
      if (!propAllowed(env.theme, type)) return false;
      const x = i % w;
      const y = (i / w) | 0;
      if (!g.inb(x, y) || g.room[i] !== r.id || route.has(i) || spawnAt.has(i)) return false;
      if (near(i, plan.restSpots, 1)) return false;
      const blocking = PROP_BLOCKING[type] as boolean;
      if (WALL_MOUNTED.has(type) && type !== 'chain') {
        const [dx, dy] = NEI4[facing] as readonly [number, number];
        if (g.kind(x + dx, y + dy) !== K.Wall) return false;
      }
      // One fire pit (lit or dead) to a spot.
      if (FIRES.has(type) && fireNear(i)) return false;
      if (!blocking) return env.props.can(x, y, false);
      if (nearRoute.has(i) || near(i, chests, 1) || (env.doorDist[i] as number) < 2) return false;
      if (fight) {
        if (hasChest || PROP_OBSTACLE[type] || near(i, slots, 1)) return false;
        let walls = 0;
        for (const [dx, dy] of NEI4) if (g.kind(x + dx, y + dy) === K.Wall) walls++;
        if (walls < 2) return false;
      } else if ((env.edge[i] as number) !== 1) return false;
      return env.props.can(x, y, true);
    };

    let left = budget;
    const anchors: number[] = [];
    const bal = new Balance(r.bounds);
    const bigRoom = r.cells.filter((i) => g.kinds[i] === K.Floor).length >= COMPOSITION.bigRoom;
    let centrepiece = false;
    const weigh = (from: number): void => {
      for (const p of env.props.list.slice(from)) bal.add(p.pos.x + 0.5, p.pos.y + 0.5, visualWeight(p.type, p.scale ?? 1));
    };
    if (lm && lm.room === r.id && lmType) {
      const x = lm.cell % w;
      const y = (lm.cell / w) | 0;
      if (env.props.place(lmType, x, y, rr.int(0, 3), true)) {
        rec.landmark = lmType;
        if (lm.tier > 0) (env.props.list[env.props.list.length - 1] as PropPlacement).scale = LANDMARK_SCALE[Math.min(lm.tier, 2)] as number;
        anchors.push(lm.cell);
        centrepiece = true;
        weigh(env.props.list.length - 1);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) env.props.keepFree[lm.cell + dy * w + dx] = 1;
      }
    }
    if (purpose && level !== 'bare') {
      const foci = level === 'dense' ? 3 : level === 'normal' && rr.chance(0.6) ? 2 : 1;
      const names = purpose.v.slice();
      for (let f = 0; f < foci && left >= 2; f++) {
        const name = f === 0 ? (names[0] as string) : rr.pick(names.length > 1 ? names.slice(1) : names);
        const vig = VIGNETTES[name];
        if (!vig) continue;
        // One deliberate centrepiece in a big room (the landmark counts); the middle is otherwise left clear.
        const mid = vig.anchor === 'centre' || vig.anchor === 'open';
        if (mid && bigRoom && centrepiece) continue;
        const tall = vig.pieces.some((pc) => TALL_PROPS.has(pc.t));
        const cands = anchorCands(env, r, vig.anchor, route, rr, anchors, slots, { bal, tall });
        for (const c of cands.slice(0, 14)) {
          const rolls = vig.pieces.map(() => rr.next());
          const before = env.props.list.length;
          const got = placeVignette(env, vig, c.i, c.f, rolls, Math.min(left, f === 0 ? Math.ceil(budget * (td.mirror ? 0.5 : 0.75)) : left), ok);
          if (got === 0) continue;
          left -= got;
          rec.placed += got;
          rec.focal++;
          anchors.push(c.i);
          if (mid) centrepiece = true;
          weigh(before);
          // Built rooms: the same vignette mirrored across the room's axis, if it fits.
          if (td.mirror && left >= got) {
            const m = mirrorCand(env, r, c, vig.anchor);
            if (m && Math.max(Math.abs((m.i % w) - (c.i % w)), Math.abs(((m.i / w) | 0) - ((c.i / w) | 0))) >= 3) {
              const got2 = placeVignette(env, vig, m.i, m.f, rolls, left, ok);
              left -= got2;
              rec.placed += got2;
              if (got2 > 0) anchors.push(m.i);
            }
          }
          // Children: small clutter round the parent, thinning with distance.
          if (vig.scatter && left > 0) {
            const got3 = scatterAround(env, r, c.i, vig.scatter, Math.min(left, rr.int(vig.scatter.n[0], vig.scatter.n[1])), ok, rr);
            left -= got3;
            rec.placed += got3;
          }
          break;
        }
      }
    }
    // Touches: one prop in a quiet inner corner, away from the focal spots.
    const touches = Math.min(left, r.role === 'boss' ? 2 : level === 'bare' ? 1 : 2);
    if (touches > 0 && td.touch.length > 0) {
      const corners = anchorCands(env, r, 'corner', route, rr, anchors, slots, { bal, tall: false }).filter((c) => anchors.every((a) => cheb(a, c.i, w) >= 3));
      let n = 0;
      for (const c of corners) {
        if (n >= touches) break;
        const type = rr.pick(td.touch);
        const rot = wallFacing(g, c.i) ?? 0;
        if (!ok(type, c.i, rot)) continue;
        if (env.props.place(type, c.i % w, (c.i / w) | 0, rot, PROP_BLOCKING[type] as boolean)) {
          n++;
          anchors.push(c.i);
        }
      }
      rec.placed += n;
      left -= n;
    }
  }
  return out;
}

function cheb(a: number, b: number, w: number): number {
  return Math.max(Math.abs((a % w) - (b % w)), Math.abs(((a / w) | 0) - ((b / w) | 0)));
}

function wallFacing(g: Grid, i: number): number | null {
  const x = i % g.w;
  const y = (i / g.w) | 0;
  for (let d = 0; d < 4; d++) {
    const [dx, dy] = NEI4[d] as readonly [number, number];
    if (g.kind(x + dx, y + dy) === K.Wall) return d;
  }
  return null;
}

/**
 * The room's walk route: cheapest paths (preferring cells off the walls) linking its doorways to each other (or, in a
 * dead end, its doorway to its centre), and to the entrance, the exit and any chest in it. Doorway cells are on it.
 */
export function roomRoute(env: DressEnv, r: RoomInfo): Set<number> {
  const { g, plan, props, doorDist, edge } = env;
  const w = g.w;
  const mine = (i: number): boolean => g.room[i] === r.id && isWalkKind(g.kinds[i] as number) && props.occ[i] !== 2;
  const thresholds = r.cells.filter((i) => doorDist[i] === 0);
  // Doorways: 8-connected groups of threshold cells.
  const groupOf = new Map<number, number>();
  const groups: number[][] = [];
  for (const t of thresholds) {
    if (groupOf.has(t)) continue;
    const gi = groups.length;
    const grp = [t];
    groupOf.set(t, gi);
    for (let q = 0; q < grp.length; q++) {
      const c = grp[q] as number;
      for (const [dx, dy] of NEI8) {
        const j = c + dy * w + dx;
        if (doorDist[j] === 0 && g.room[j] === r.id && !groupOf.has(j)) {
          groupOf.set(j, gi);
          grp.push(j);
        }
      }
    }
    groups.push(grp);
  }
  const route = new Set<number>(thresholds);
  const idx = (p: GridPos): number => p.y * w + p.x;
  // A room passed through needs its doorways linked; a dead end needs a way in to its middle.
  const targets: number[] = groups.length <= 1 ? [idx(r.center)] : [];
  for (const p of [plan.entrance, plan.exit]) if (g.room[idx(p)] === r.id) targets.push(idx(p));
  for (const s of plan.spawns) if (s.role === 'chest' && s.roomId === r.id) targets.push(idx(s.pos));
  for (const k of groups.keys()) if (k > 0) targets.push((groups[k] as number[])[0] as number);
  if (groups.length === 0) return route;
  // Dijkstra from the first doorway; every target's path back is on the route.
  const dist = new Map<number, number>();
  const prev = new Map<number, number>();
  const open: Array<[number, number]> = [];
  for (const s of groups[0] as number[]) {
    dist.set(s, 0);
    open.push([0, s]);
  }
  while (open.length) {
    let bi = 0;
    for (let k = 1; k < open.length; k++) if ((open[k] as [number, number])[0] < (open[bi] as [number, number])[0]) bi = k;
    const [d, c] = open.splice(bi, 1)[0] as [number, number];
    if (d > (dist.get(c) ?? Infinity)) continue;
    const cx = c % w;
    const cy = (c / w) | 0;
    for (const [dx, dy] of NEI8) {
      if (!g.inb(cx + dx, cy + dy)) continue;
      const j = c + dy * w + dx;
      if (!mine(j)) continue;
      if (dx !== 0 && dy !== 0 && (!mine(c + dx) || !mine(c + dy * w))) continue;
      const nd = d + (dx !== 0 && dy !== 0 ? 1.41 : 1) + ((edge[j] as number) <= 1 ? 0.7 : 0);
      if (nd < (dist.get(j) ?? Infinity)) {
        dist.set(j, nd);
        prev.set(j, c);
        open.push([nd, j]);
      }
    }
  }
  for (const t of targets) {
    if (!dist.has(t)) continue;
    for (let c: number | undefined = t; c !== undefined; c = prev.get(c)) route.add(c);
  }
  return route;
}

/** Anchor cells of a kind in a room, with the frame a vignette is laid out in, best first. */
function anchorCands(env: DressEnv, r: RoomInfo, anchor: Anchor, route: Set<number>, rng: Rng, avoid: number[], slots: GridPos[], comp?: { bal: Balance; tall: boolean }): Cand[] {
  const { g, doorDist, edge } = env;
  const w = g.w;
  const out: Cand[] = [];
  const centre = r.center.y * w + r.center.x;
  for (const i of r.cells) {
    if (g.kinds[i] !== K.Floor || route.has(i)) continue;
    const x = i % w;
    const y = (i / w) | 0;
    const walls: number[] = [];
    for (let d = 0; d < 4; d++) {
      const [dx, dy] = NEI4[d] as readonly [number, number];
      if (g.kind(x + dx, y + dy) === K.Wall) walls.push(d);
    }
    const dd = Math.min(doorDist[i] as number, 8);
    let frames: Frame[] = [];
    let base = 0;
    if (anchor === 'corner') {
      for (const d1 of walls) {
        for (const d2 of walls) {
          if ((d1 + 1) % 4 !== d2 && (d1 + 3) % 4 !== d2) continue;
          const [wx, wy] = NEI4[d1] as readonly [number, number];
          const [vx, vy] = NEI4[d2] as readonly [number, number];
          frames.push({ ox: -wx, oy: -wy, ax: -vx, ay: -vy });
        }
      }
      base = dd * 0.6;
    } else if (anchor === 'wall' || anchor === 'door') {
      if (walls.length !== 1) continue;
      if (anchor === 'door' && (dd < 1 || dd > 2)) continue;
      const [wx, wy] = NEI4[walls[0] as number] as readonly [number, number];
      let s = rng.chance(0.5) ? 1 : -1;
      // Beside a doorway the vignette runs along the wall away from the door.
      if (anchor === 'door' && g.inb(x - s * wy, y + s * wx) && (doorDist[(y + s * wx) * w + x - s * wy] as number) < dd) s = -s;
      frames = [{ ox: -wx, oy: -wy, ax: s * -wy, ay: s * wx }];
      base = anchor === 'door' ? 2 : dd * 0.4;
    } else if (anchor === 'centre') {
      if (cheb(i, centre, w) > 1 || (edge[i] as number) < 3) continue;
      const d = rng.int(0, 3);
      const [ox, oy] = NEI4[d] as readonly [number, number];
      frames = [{ ox, oy, ax: -oy, ay: ox }];
      base = 3 - cheb(i, centre, w);
    } else {
      if ((edge[i] as number) < 2 || dd < 2) continue;
      const d = rng.int(0, 3);
      const [ox, oy] = NEI4[d] as readonly [number, number];
      frames = [{ ox, oy, ax: -oy, ay: ox }];
      let far = 9;
      for (const c of route) far = Math.min(far, cheb(c, i, w));
      base = Math.min(far, 3) * 0.8;
    }
    if (frames.length === 0) continue;
    let score = base + rng.next() * 2.5;
    for (const a of avoid) {
      const d = cheb(a, i, w);
      score += d < 4 ? -8 : Math.min(d, 10) * 0.25;
    }
    for (const s of slots) if (Math.max(Math.abs(s.x - x), Math.abs(s.y - y)) <= 1) score -= 1.5;
    // Composition: toward the lightest part of the room; tall pieces toward the far (north-west) walls, which the camera does not hide.
    if (comp) score += comp.bal.bonus(x + 0.5, y + 0.5) * 2.5 + (comp.tall ? farBias(r.bounds, x + 0.5, y + 0.5) * 3 : 0);
    out.push({ i, f: rng.pick(frames), score });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** The anchor mirrored across the room's axis along the vignette's wall, with the frame flipped. */
function mirrorCand(env: DressEnv, r: RoomInfo, c: Cand, anchor: Anchor): Cand | null {
  const { g } = env;
  const w = g.w;
  const x = c.i % w;
  const y = (c.i / w) | 0;
  const { x0, y0, x1, y1 } = r.bounds;
  let mx = x;
  let my = y;
  if (anchor === 'centre') return null;
  if (c.f.ax !== 0) mx = x0 + x1 - x;
  else my = y0 + y1 - y;
  if (!g.inb(mx, my)) return null;
  const i = my * w + mx;
  if (g.room[i] !== r.id || g.kinds[i] !== K.Floor) return null;
  const f: Frame = { ox: c.f.ox, oy: c.f.oy, ax: -c.f.ax, ay: -c.f.ay };
  if (anchor === 'corner' || anchor === 'wall' || anchor === 'door') {
    if (g.kind(mx - f.ox, my - f.oy) !== K.Wall) return null;
    if (anchor === 'corner' && g.kind(mx - f.ax, my - f.ay) !== K.Wall) return null;
  }
  return { i, f, score: 0 };
}

/** Lay a vignette out at an anchor. Returns the props placed (0: the parent could not stand, nothing placed). */
function placeVignette(env: DressEnv, v: Vignette, at: number, f: Frame, rolls: number[], budget: number, ok: (t: string, i: number, rot: number) => boolean): number {
  const { g, props } = env;
  const w = g.w;
  const x = at % w;
  const y = (at / w) | 0;
  const wallDir = dirOf(-f.ox, -f.oy);
  const placed: number[] = [];
  let parent = false;
  for (let k = 0; k < v.pieces.length && placed.length < budget; k++) {
    const pc = v.pieces[k] as Vignette['pieces'][number];
    if (k > 0 && (rolls[k] as number) >= (pc.p ?? 1)) continue;
    const a = pc.a ?? 0;
    const o = pc.o ?? 0;
    const cx = x + a * f.ax + o * f.ox;
    const cy = y + a * f.ay + o * f.oy;
    if (!g.inb(cx, cy)) {
      if (k === 0) break;
      continue;
    }
    const i = cy * w + cx;
    const rotFor = (t: string): number => {
      if (WALL_MOUNTED.has(t)) return wallFacing(g, i) ?? wallDir;
      if (pc.rot === 'wall') return wallDir;
      if (pc.rot === 'out') return (wallDir + 2) % 4;
      if (pc.rot === 'along') return Math.max(0, dirOf(f.ax, f.ay));
      return Math.floor((rolls[k] as number) * 997) % 4;
    };
    let type: string | null = null;
    for (const t of pc.alt ? [pc.t, pc.alt] : [pc.t]) {
      if (ok(t, i, rotFor(t))) {
        type = t;
        break;
      }
    }
    if (!type) {
      if (k === 0) break;
      continue;
    }
    if (props.place(type, cx, cy, rotFor(type), PROP_BLOCKING[type] as boolean)) {
      placed.push(i);
      if (k === 0) parent = true;
    } else if (k === 0) break;
  }
  // A vignette of several pieces that came down to its parent alone is not worth keeping.
  if (!parent || (placed.length === 1 && v.pieces.length > 2)) {
    for (const i of placed) removeAt(props, i);
    return 0;
  }
  return placed.length;
}

function removeAt(props: PropLayer, i: number): void {
  const w = props.g.w;
  for (let k = props.list.length - 1; k >= 0; k--) {
    const p = props.list[k] as PropPlacement;
    if (p.pos.y * w + p.pos.x === i) {
      props.list.splice(k, 1);
      props.occ[i] = 0;
      return;
    }
  }
}

/** Small non-blocking clutter round a parent cell, more likely close in. */
function scatterAround(env: DressEnv, r: RoomInfo, at: number, s: NonNullable<Vignette['scatter']>, n: number, ok: (t: string, i: number, rot: number) => boolean, rng: Rng): number {
  const { g, props } = env;
  const w = g.w;
  const cands: Array<{ i: number; wt: number }> = [];
  for (let dy = -s.r; dy <= s.r; dy++) {
    for (let dx = -s.r; dx <= s.r; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      if (d === 0) continue;
      const x = (at % w) + dx;
      const y = ((at / w) | 0) + dy;
      if (!g.inb(x, y) || g.room[y * w + x] !== r.id) continue;
      cands.push({ i: y * w + x, wt: 1 / (d * d * d) });
    }
  }
  let got = 0;
  while (got < n && cands.length) {
    const c = rng.weighted(cands, cands.map((q) => q.wt));
    cands.splice(cands.indexOf(c), 1);
    const types = s.t.filter((t) => !PROP_BLOCKING[t]);
    if (!types.length) break;
    const t = rng.pick(types);
    const rot = rng.int(0, 3);
    if (!ok(t, c.i, rot)) continue;
    if (props.place(t, c.i % w, (c.i / w) | 0, rot, false)) got++;
  }
  return got;
}

/** Light colour and gain bias of a room's purpose, if it has one. */
export function purposeLight(theme: ThemeId, purpose: string | undefined): Purpose['light'] | null {
  if (!purpose) return null;
  return THEME_DRESS[theme].purposes.find((p) => p.id === purpose)?.light ?? null;
}

// ---------------------------------------------------------------------------
// Encounter-linked dressing

export type MonsterFamily = 'spider' | 'ooze' | 'fire' | 'beast';

/** The dressing family of a monster: webs for spiders, slime for oozes, scorch for fire creatures, gnawed bones for beasts. */
export function familyOf(def: Pick<MonsterDef, 'id' | 'type' | 'immunities'>): MonsterFamily | null {
  if (/spider|ettercap/.test(def.id)) return 'spider';
  if (def.type === 'ooze') return 'ooze';
  if (def.immunities.includes('fire') || /fire|magma|hell_hound|salamander|azer|efreet/.test(def.id)) return 'fire';
  if (def.type === 'beast' || /rat|wolf|dog|hound/.test(def.id)) return 'beast';
  return null;
}

const FAMILY_ORDER: MonsterFamily[] = ['spider', 'ooze', 'fire', 'beast'];

/**
 * Dress rooms after the monsters that hold them (the encounter roll happens after generation, from the floor's seed, so
 * this is a hook the game calls once it knows them). Only flat, non-blocking props on free floor away from the
 * entrance, the exit, rest spots, doorways and every spawn slot, so nothing about the fight or the floor's rules changes.
 * Deterministic for a given plan and monster list. Returns the number of props added.
 */
export function dressEncounters(plan: FloorPlan, monsters: Array<{ roomId: number; def?: Pick<MonsterDef, 'id' | 'type' | 'immunities'> & { tactic?: string }; pos?: GridPos }>): number {
  const { width: w, height: h } = plan;
  const rng = new Rng(hashSeed(plan.seed, `encdress:${plan.depth}`));
  const taken = new Uint8Array(w * h);
  for (const p of plan.props) taken[p.pos.y * w + p.pos.x] = 1;
  for (const s of plan.spawns) taken[s.pos.y * w + s.pos.x] = 1;
  // Where the monsters really stand (a swarm room's crowd fills cells beyond the formation's slots).
  for (const m of monsters) if (m.pos) taken[m.pos.y * w + m.pos.x] = 1;
  // Husks would lie in a rug's plane: keep them off the rugs (the painted decals may lie over one).
  const dctx = decalContext(plan);
  const decal = (id: DecalId, i: number, rg: Rng, s?: number): boolean => tryAddDecal(plan, dctx, id, (i % w) + 0.5 + (rg.next() - 0.5) * 0.5, ((i / w) | 0) + 0.5 + (rg.next() - 0.5) * 0.5, rg, s !== undefined ? { s } : {});
  for (const r of plan.rugs ?? []) for (const i of rugFootprint(plan, r)) taken[i] = 1;
  for (const p of [plan.entrance, plan.exit, ...plan.restSpots]) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = p.x + dx;
      const y = p.y + dy;
      if (x >= 0 && y >= 0 && x < w && y < h) taken[y * w + x] = 1;
    }
  }
  const kind = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? K.Void : (plan.kinds[y * w + x] as number));
  const walls = (x: number, y: number): number => NEI4.filter(([dx, dy]) => kind(x + dx, y + dy) === K.Wall).length;
  const doorNear = (x: number, y: number): boolean =>
    NEI8.some(([dx, dy]) => {
      const k = kind(x + dx, y + dy);
      return k === K.Door || (isWalkKind(k) && plan.roomIds[(y + dy) * w + x + dx] !== plan.roomIds[y * w + x]);
    });
  const free = (i: number, room: number): boolean => i >= 0 && i < w * h && !taken[i] && plan.kinds[i] === K.Floor && plan.roomIds[i] === room && !doorNear(i % w, (i / w) | 0);
  const put = (type: string, i: number, rot: number): boolean => {
    if (!propAllowed(plan.theme, type)) return false;
    plan.props.push({ type, pos: { x: i % w, y: (i / w) | 0 }, rotation: rot, blocking: false });
    taken[i] = 1;
    return true;
  };
  const byRoom = new Map<number, Array<(typeof monsters)[number]>>();
  for (const m of monsters) {
    let a = byRoom.get(m.roomId);
    if (!a) byRoom.set(m.roomId, (a = []));
    a.push(m);
  }
  let total = 0;
  for (const roomId of [...byRoom.keys()].sort((a, b) => a - b)) {
    const list = byRoom.get(roomId) as Array<(typeof monsters)[number]>;
    const counts = new Map<MonsterFamily, number>();
    for (const m of list) {
      const f = m.def ? familyOf(m.def) : null;
      if (f) counts.set(f, (counts.get(f) ?? 0) + 1);
    }
    // A spell circle under a controller that holds the back of the room (one per room, half the time).
    const ctl = list.find((m) => m.def?.tactic === 'controller' && m.pos);
    if (ctl?.pos && new Rng(hashSeed(plan.seed, `arc:${plan.depth}:${roomId}`)).chance(0.5) && tryAddDecal(plan, dctx, plan.theme === 'hell' ? 'hell_circle' : 'arcane_circle', ctl.pos.x + 0.5, ctl.pos.y + 0.5, new Rng(hashSeed(plan.seed, `arcr:${plan.depth}:${roomId}`)), { s: 2.2 })) total++;
    let fam: MonsterFamily | null = null;
    for (const f of FAMILY_ORDER) if ((counts.get(f) ?? 0) > (fam ? (counts.get(fam) ?? 0) : 0)) fam = f;
    if (!fam) continue;
    // The room's clutter budget (compose.ts): a room that is already full gets no fight-linked extras; the rest gets at most 3 pieces.
    const load = roomClutter(plan, roomId);
    const room = plan.rooms[roomId];
    const bonyRoom = ['ossuary', 'tomb', 'den', 'nest', 'larder', 'reliquary', 'hoard', 'prison'].includes(room?.purpose ?? '');
    const budget = Math.max(3, Math.floor(load.floor * COMPOSE.share));
    const allow = Math.min(3, budget - load.cells, COMPOSE.types + 2 - load.types.size);
    if (allow <= 0) continue;
    const cells: number[] = [];
    for (let i = 0; i < w * h; i++) if (plan.roomIds[i] === roomId && free(i, roomId)) cells.push(i);
    if (cells.length === 0) continue;
    const posOf = list.map((m) => m.pos).filter((p): p is GridPos => !!p);
    const slots = posOf.length ? posOf : plan.spawns.filter((s) => s.roomId === roomId && s.role !== 'chest').map((s) => s.pos);
    const rr = rng.fork(`room:${roomId}`);
    const distTo = (i: number): number => Math.min(...slots.map((p) => Math.max(Math.abs(p.x - (i % w)), Math.abs(p.y - ((i / w) | 0)))));
    let n = 0;
    const wallCells = rr.shuffle(cells.filter((i) => walls(i % w, (i / w) | 0) >= 1));
    if (fam === 'spider') {
      // One story: a web in a corner, a painted web beside it and a husk in it (own fork for the decal: the other dressing is unchanged).
      const corners = wallCells.filter((i) => walls(i % w, (i / w) | 0) >= 2);
      const cob = corners[0];
      if (cob !== undefined && put('cobweb', cob, 0)) n++;
      const rw = new Rng(hashSeed(plan.seed, `webdec:${plan.depth}:${roomId}`));
      const nearCob = cob === undefined ? wallCells : wallCells.slice().sort((a, b) => Math.abs((a % w) - (cob % w)) + Math.abs(((a / w) | 0) - ((cob / w) | 0)) - (Math.abs((b % w) - (cob % w)) + Math.abs(((b / w) | 0) - ((cob / w) | 0))));
      for (const i of nearCob.slice(0, 8)) if (n < allow && i !== cob && decal('spider_web', i, rw)) { n++; break; }
      for (const i of nearCob) {
        if (n >= allow) break;
        if (!taken[i] && put('husk', i, rr.int(0, 3))) n++;
      }
    } else if (fam === 'beast') {
      // One story: a gnawed heap by the wall nearest the pack (a bony room already has one) with claw marks beside it.
      const at = wallCells.sort((a, b) => distTo(a) - distTo(b))[0];
      let heap = -1;
      if (at !== undefined && !bonyRoom && put('bones', at, rr.int(0, 3))) {
        n++;
        heap = at;
        if (allow >= 3) for (const [dx, dy] of rr.shuffle(NEI8.slice())) {
          const j = at + dy * w + dx;
          if (free(j, roomId) && walls(j % w, (j / w) | 0) >= 1 && put('skull_pile', j, rr.int(0, 3))) {
            n++;
            break;
          }
        }
      }
      const clawAt = (heap >= 0 ? wallCells.slice().sort((a, b) => Math.hypot((a % w) - (heap % w), ((a / w) | 0) - ((heap / w) | 0)) - Math.hypot((b % w) - (heap % w), ((b / w) | 0) - ((heap / w) | 0))) : wallCells).filter((i) => i !== heap);
      for (const i of clawAt.slice(0, 8)) if (n < allow && decal('claw_marks', i, rr)) {
        n++;
        break;
      }
    } else if (fam === 'fire') {
      // Scorched floor along the walls near where the fire creatures wait.
      const byWall = wallCells.filter((i) => distTo(i) <= 3).sort((a, b) => distTo(a) - distTo(b));
      for (const i of byWall.slice(0, 4)) if (n < 1 && decal('ember_burn', i, rr)) n++;
      if (allow >= 2) for (const i of rr.shuffle(cells.filter((c) => distTo(c) >= 1 && distTo(c) <= 2))) if (decal('scorch_blast', i, rr)) {
        n++;
        break;
      }
    } else {
      // Acid-ish oozes (acid, vitriol, corrosive, etc.) leave a caustic pool as well.
      if (allow >= 3 && list.some((m) => m.def && /acid|vitriol|corro|etch|black_pudding|gelatinous/.test(m.def.id)) && new Rng(hashSeed(plan.seed, `acidd:${plan.depth}:${roomId}`)).chance(0.6)) {
        const ra = new Rng(hashSeed(plan.seed, `acidr:${plan.depth}:${roomId}`));
        for (const i of ra.shuffle(cells.filter((c) => distTo(c) >= 1 && distTo(c) <= 3))) if (decal('acid_pool', i, ra)) {
          n++;
          break;
        }
      }
      // Ooze: a trail from beside the monster toward the nearest wall.
      const start = rr.shuffle(cells.filter((i) => distTo(i) === 1))[0];
      if (start !== undefined) {
        let c = start;
        for (let step = 0; step < 5 && n < allow; step++) {
          // A toxic pool where the ooze waits, then the trail it leaves (the trail's long decals sit every other cell).
          if (step % 2 === 0 && decal(step === 0 ? 'slime_toxic' : 'slime_trail', c, rr)) n++;
          taken[c] = 1;
          let best = -1;
          let bs = -Infinity;
          for (const [dx, dy] of NEI4) {
            const j = c + dy * w + dx;
            if (!free(j, roomId)) continue;
            const s = walls(j % w, (j / w) | 0) * 2 + distTo(j) + rr.next();
            if (s > bs) {
              bs = s;
              best = j;
            }
          }
          if (best < 0) break;
          c = best;
        }
      }
    }
    total += n;
  }
  return total;
}

/**
 * Fight objectives (src/rules/objectives.ts): the places they use get a mark the hero can read. A ritual's focus (where the chanter stands)
 * is a spell circle on the floor with a brazier beside it; an alarm's gong is a lone prop of the theme's (placeholders: a brazier, a
 * campfire, an urn or a standing stone, until there is a gong of its own). Flat props only (nothing blocks), so nothing else changes.
 * Returns how many marks were added.
 */
export function dressObjectives(plan: FloorPlan, marks: ReadonlyArray<{ kind: 'ritual' | 'alarm'; cell: GridPos }>): number {
  const { width: w, height: h } = plan;
  let total = 0;
  const dctx = decalContext(plan);
  const has = (x: number, y: number): boolean => plan.props.some((p) => p.pos.x === x && p.pos.y === y);
  for (const m of marks) {
    const rng = new Rng(hashSeed(plan.seed, `objdress:${plan.depth}:${m.cell.x},${m.cell.y}`));
    if (m.kind === 'ritual') {
      if (tryAddDecal(plan, dctx, plan.theme === 'hell' ? 'hell_circle' : 'arcane_circle', m.cell.x + 0.5, m.cell.y + 0.5, rng, { s: 2.2 })) total++;
      const room = plan.roomIds[m.cell.y * w + m.cell.x];
      const beside = rng
        .shuffle(NEI4.slice())
        .map(([dx, dy]) => ({ x: m.cell.x + dx, y: m.cell.y + dy }))
        .find((p) => p.x >= 0 && p.y >= 0 && p.x < w && p.y < h && plan.kinds[p.y * w + p.x] === K.Floor && plan.roomIds[p.y * w + p.x] === room && !has(p.x, p.y) && !plan.spawns.some((s) => s.pos.x === p.x && s.pos.y === p.y));
      const type = ['brazier', 'candles', 'urn'].find((t) => propAllowed(plan.theme, t));
      if (beside && type) {
        plan.props.push({ type, pos: beside, rotation: rng.int(0, 3), blocking: false });
        total++;
      }
    } else if (!has(m.cell.x, m.cell.y)) {
      const type = ['brazier', 'campfire', 'urn', 'standing_stone'].find((t) => propAllowed(plan.theme, t));
      if (type) {
        plan.props.push({ type, pos: { x: m.cell.x, y: m.cell.y }, rotation: rng.int(0, 3), blocking: false });
        total++;
      }
    }
  }
  return total;
}

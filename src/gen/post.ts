import { placeHazards } from './hazards';
import { placeRugs } from './rugs';
import { placeHangings } from './hangings';
import { placeDecals } from './decals';
import { arrangeProps, composePlan } from './compose';
import { placeDifficult } from './difficult';
import { poolLevels } from '../core/pools';
import { LAIR_TUNING, lairColourFor } from '../core/lair';
import type { Rng } from '../core/rng';
import type { FloorPlan, GridPos, LightPlacement, Room, SpawnSlot, ThemeId } from '../core/types';
import { GenFail, Grid, K, NEI8, isWalkKind } from './grid';
import { LIGHT_TYPES, PropLayer, type DecorCtx, type Layout, type RoomInfo } from './layout';
import { dressRooms, purposeLight, stripLitter, type DressEnv, type DressReport } from './dress';
import { roomFeatures } from './features';
import { buildFormation } from './formations';
import { buildCost, createNavGrid, floodReach } from './nav';
import { REST_LIGHT, dressNook, placeRestSpots, restSetProblems } from './rest';
import { buildView, entranceFields, refreshReach, type StageEnv } from './roomview';
import { chestCell, enrichRoom, seedHazards } from './stage';
import { addWalls } from './walls';
import { bossGap, bossLineNeed } from './bossReach';
import { placeCaches } from './caches';
import { placeLock } from './lock';
import { parleyFloor } from '../rules/parley';

export interface FloorRequest {
  seed: number;
  depth: number;
  theme: ThemeId;
}

/**
 * Shared post-processing: normalise elevation, raise walls, derive the Room
 * list, pick entrance and exit, let the theme decorate, place spawn slots,
 * repair prop-induced disconnections, then add torches and lights.
 */
/** Optional out-parameter collecting generation diagnostics. */
export interface FinalizeReport {
  restTiers: number[];
  setPiece?: string;
  dress?: DressReport;
  /** Reject (GenFail) a layout whose boss room lies close to the entrance, before the costly steps. Set by generateFloorReport; the fixed fallback layout is exempt. */
  requireFar?: boolean;
}

export function finalize(layout: Layout, req: FloorRequest, rng: Rng, report?: FinalizeReport): FloorPlan {
  const g = layout.grid;
  const { w, h } = g;

  normalizeElevation(g);
  addWalls(g);

  const infos = buildRoomInfos(g, layout.roles);
  const rooms = buildRooms(infos, layout.edges);

  const edge = edgeDistance(g);
  const doorDist = doorDistance(g, infos);
  const props = new PropLayer(g);

  const entranceRoom = infos.find((r) => r.role === 'entrance') as RoomInfo;
  const bossRoom = infos.find((r) => r.role === 'boss') as RoomInfo;
  const entrance = farthestFromDoor(g, entranceRoom, doorDist, edge, rng, bossRoom);
  const exit = farthestFromDoor(g, bossRoom, doorDist, edge, rng);
  if (report?.requireFar) {
    const gap = bossGap(g.kinds, g.room, w, entrance, bossRoom.id, bossRoom.bounds);
    if (gap.seen) throw new GenFail('boss room in view of the entrance');
    if (gap.line < bossLineNeed(w, h)) throw new GenFail('boss room too close to the entrance');
  }

  // Reserve cells where blocking props are banned.
  const reserve = (x: number, y: number, r: number): void => {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (g.inb(x + dx, y + dy)) props.reserved[g.idx(x + dx, y + dy)] = 1;
      }
    }
  };
  for (const r of infos) {
    for (const i of r.cells) {
      if ((doorDist[i] as number) === 0) reserve(i % w, (i / w) | 0, 1);
    }
    reserve(r.center.x, r.center.y, 0);
  }
  reserve(entrance.x, entrance.y, 1);
  reserve(exit.x, exit.y, 1);
  props.keepFree[g.idx(entrance.x, entrance.y)] = 1;
  props.keepFree[g.idx(exit.x, exit.y)] = 1;

  flattenPools(g);

  const ctx: DecorCtx = {
    grid: g,
    rng: rng.fork('decor'),
    depth: req.depth,
    rooms: infos,
    props,
    edge,
    doorDist,
    entrance,
    exit,
  };
  layout.decorate(ctx);
  const themed = new Set(props.list);

  // The lair's chasms are lava only for the red dragon (the other colours' caves have plain pits).
  const lairColour = req.theme === 'lair' && req.depth >= 20 && LAIR_TUNING.enabled ? lairColourFor(req.seed) : null;
  const lava = req.theme === 'foundry' || req.theme === 'hell' || (req.theme === 'lair' && (lairColour === null || lairColour === 'red'));
  const plan: FloorPlan = {
    seed: req.seed,
    depth: req.depth,
    theme: req.theme,
    width: w,
    height: h,
    chasmHazard: lava ? 'lava' : 'fall',
    waterHazard: req.theme === 'ice' || lairColour === 'white' ? 'ice' : 'water',
    kinds: g.kinds,
    elevation: g.elev,
    roomIds: g.room,
    rooms,
    entrance,
    exit,
    spawns: [],
    props: props.list,
    lights: [],
    restSpots: [],
  };

  const nav = createNavGrid(plan);
  const fields = entranceFields(g, infos);
  const env: StageEnv = {
    g,
    plan,
    props,
    infos,
    doorDist,
    edge,
    nav,
    entrance,
    exit,
    theme: req.theme,
    depth: req.depth,
    entranceDist: fields.entranceDist,
    entranceCells: fields.entranceCells,
    nearEntrance: fields.nearEntrance,
  };
  const spawns = placeSpawns(env, rng.fork('spawns'), rooms);
  plan.spawns = spawns;

  const rest = placeRestSpots(g, plan, props, infos, rng.fork('rest'));
  const dressRng = rng.fork('restdress');
  for (const nook of rest.nooks) dressNook(g, props, nook, req.theme, dressRng);
  for (const s of plan.restSpots) props.keepFree[g.idx(s.x, s.y)] = 1;
  if (report) {
    report.restTiers = rest.tiers;
    report.setPiece = layout.setPiece;
  }

  repairConnectivity(plan, props);
  // Set dressing (see dress.ts): lone litter goes before the torches, composed vignettes after them.
  const denv: DressEnv = { g, plan, props, infos, doorDist, edge, theme: req.theme };
  const stripped = stripLitter(denv, themed);
  const spawnCells = new Set(spawns.map((s) => g.idx(s.pos.x, s.pos.y)));
  for (const s of plan.restSpots) spawnCells.add(g.idx(s.x, s.y));
  const route = new Set(rest.path);
  addTorches(g, infos, props, spawnCells, rng.fork('torches'), route, exit);
  const mark = props.list.length;
  const dressed = dressRooms(denv, rng.fork('dress'));
  settleDressing(plan, props, mark);
  if (report) report.dress = { rooms: dressed, stripped, props: props.list.slice(mark) };
  plan.lights = buildLights(props, rng.fork('lights'), plan.restSpots, rest.path, exit, (p) => {
    const id = g.room[g.idx(p.x, p.y)] as number;
    return id >= 0 ? purposeLight(req.theme, plan.rooms[id]?.purpose) : null;
  });
  // Composition (src/gen/compose.ts): loose clutter in open floor is carried to the walls and corners, the middle of big rooms cleared.
  arrangeProps(plan, rng.fork('arrange'), new Set(dressed.flatMap((d) => d.route)), props.keepFree);
  // The deep floors' hazards (vents, cracked tiles, thin ice): their own rng stream, after everything else is placed.
  // The final floor: the dragon's colour (from the floor seed) and its stages (src/core/lair.ts). Before the hazards, which follow the colour.
  if (req.theme === 'lair' && req.depth >= 20 && LAIR_TUNING.enabled) {
    const boss = rooms.find((r) => r.role === 'boss');
    const ante = boss ? [...boss.neighbors].sort((a, b) => (rooms[b]?.distanceFromEntrance ?? 0) - (rooms[a]?.distanceFromEntrance ?? 0))[0] : undefined;
    if (boss && ante !== undefined) plan.lair = { colour: lairColourFor(req.seed), bossRoom: boss.id, antechamber: ante };
  }
  placeHazards(plan);
  // Floor rugs (flat decoration, last: they read the props, landmark and hazards and move nothing).
  const rugs = placeRugs(plan, rng.fork('rugs'));
  if (rugs.length) plan.rugs = rugs;
  // Floor decals (the old flat scorch and slime props become decals here; stains may lie over rugs).
  placeDecals(plan, rng.fork('decals'));
  if (plan.decals && plan.decals.length === 0) delete plan.decals;
  // Wall hangings (after everything else, own rng stream; they read the props and move nothing).
  const hangings = placeHangings(plan, rng.fork('hangings'));
  if (hangings.length) plan.hangings = hangings;
  // Searchable caches (src/gen/caches.ts): chosen from the finished props, own rng stream, nothing moved.
  const caches = placeCaches(plan, rng.fork('caches'));
  if (caches.length) plan.caches = caches;
  // The locked side room and its key (src/gen/lock.ts): after the caches (the key hides in one), own rng stream, nothing moved.
  const lock = placeLock(plan, rng.fork('lock'));
  if (lock) plan.lock = lock;
  // Parley (HOUSE RULE, src/rules/parley.ts): on some floors whose key a foe carries, that foe offers a game instead of a fight, and parley replaces the
  // boss's bane (the cache that held it stays an ordinary cache). From the seed alone, so a resumed floor and the balance harness agree.
  if (parleyFloor(plan)) {
    plan.parley = true;
    for (const c of plan.caches ?? []) delete c.bane;
  }
  // Room composition: clutter budget, one story per room, clusters instead of stragglers (src/gen/compose.ts).
  composePlan(plan, rng.fork('compose'));
  if (plan.decals && plan.decals.length === 0) delete plan.decals;
  // Difficult terrain (src/gen/difficult.ts): the cells under the rubble, undergrowth, drifts and webs that survived composition.
  placeDifficult(plan, rng.fork('difficult'));
  return plan;
}

// ---------------------------------------------------------------------------

/**
 * A pool is one water surface: cells two or more steps above its lowest cell cannot be wet, so they become dry floor
 * (the stepping-stones round a pool's edge). Cells one step up stay as a shallow shelf.
 */
export function flattenPools(g: Grid): void {
  const { id, rise } = poolLevels(g.kinds, g.elev, g.w, g.h);
  for (let i = 0; i < id.length; i++) if (id[i]! >= 0 && rise[i]! >= 2) g.kinds[i] = K.Floor;
}

function normalizeElevation(g: Grid): void {
  const n = g.w * g.h;
  let min = 127;
  for (let i = 0; i < n; i++) if (isWalkKind(g.kinds[i] as number)) min = Math.min(min, g.elev[i] as number);
  if (min === 127) throw new GenFail('no walkable cells');
  for (let i = 0; i < n; i++) {
    g.elev[i] = isWalkKind(g.kinds[i] as number) ? (g.elev[i] as number) - min : 0;
  }
}

function buildRoomInfos(g: Grid, roles: Layout['roles']): RoomInfo[] {
  const { w, h } = g;
  const infos: RoomInfo[] = roles.map((role, id) => ({
    id,
    role,
    cells: [],
    bounds: { x0: w, y0: h, x1: -1, y1: -1 },
    center: { x: 0, y: 0 },
  }));
  for (let i = 0; i < w * h; i++) {
    const id = g.room[i] as number;
    if (id < 0 || !isWalkKind(g.kinds[i] as number)) continue;
    const info = infos[id];
    if (!info) throw new GenFail('room id out of range');
    info.cells.push(i);
    const x = i % w;
    const y = (i / w) | 0;
    info.bounds.x0 = Math.min(info.bounds.x0, x);
    info.bounds.y0 = Math.min(info.bounds.y0, y);
    info.bounds.x1 = Math.max(info.bounds.x1, x);
    info.bounds.y1 = Math.max(info.bounds.y1, y);
  }
  for (const r of infos) {
    if (r.cells.length < 4) throw new GenFail(`room ${r.id} too small`);
    let sx = 0;
    let sy = 0;
    for (const i of r.cells) {
      sx += i % w;
      sy += (i / w) | 0;
    }
    const cx = sx / r.cells.length;
    const cy = sy / r.cells.length;
    let best = -1;
    let bd = Infinity;
    for (const i of r.cells) {
      if (g.kinds[i] !== K.Floor) continue;
      const d = ((i % w) - cx) ** 2 + (((i / w) | 0) - cy) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    if (best < 0) throw new GenFail('room without floor');
    r.center = { x: best % w, y: (best / w) | 0 };
  }
  return infos;
}

function buildRooms(infos: RoomInfo[], edges: Array<[number, number]>): Room[] {
  const nb: number[][] = infos.map(() => []);
  for (const [a, b] of edges) {
    if (!nb[a]?.includes(b)) nb[a]?.push(b);
    if (!nb[b]?.includes(a)) nb[b]?.push(a);
  }
  const dist = new Array<number>(infos.length).fill(-1);
  const start = infos.findIndex((r) => r.role === 'entrance');
  dist[start] = 0;
  const q = [start];
  for (let hd = 0; hd < q.length; hd++) {
    const i = q[hd] as number;
    for (const j of nb[i] as number[]) {
      if (dist[j] === -1) {
        dist[j] = (dist[i] as number) + 1;
        q.push(j);
      }
    }
  }
  return infos.map((r) => ({
    id: r.id,
    role: r.role,
    bounds: r.bounds,
    center: r.center,
    neighbors: (nb[r.id] as number[]).slice().sort((a, b) => a - b),
    distanceFromEntrance: dist[r.id] as number,
  }));
}

/** Distance from each walkable cell to the nearest non-walkable cell (1 = touching one). */
function edgeDistance(g: Grid): Uint8Array {
  const { w, h } = g;
  const out = new Uint8Array(w * h);
  const q: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!g.walkable(x, y)) continue;
      for (const [dx, dy] of NEI8) {
        if (!g.walkable(x + dx, y + dy)) {
          out[y * w + x] = 1;
          q.push(y * w + x);
          break;
        }
      }
    }
  }
  for (let hd = 0; hd < q.length; hd++) {
    const i = q[hd] as number;
    const x = i % w;
    const y = (i / w) | 0;
    for (const [dx, dy] of NEI8) {
      if (!g.walkable(x + dx, y + dy)) continue;
      const j = (y + dy) * w + x + dx;
      if (out[j] === 0) {
        out[j] = Math.min(250, (out[i] as number) + 1);
        q.push(j);
      }
    }
  }
  return out;
}

/** For room cells: steps from the nearest doorway cell (0 at a doorway); -1 for non-room cells. */
function doorDistance(g: Grid, infos: RoomInfo[]): Int16Array {
  const { w, h } = g;
  const out = new Int16Array(g.w * g.h).fill(-1);
  for (const r of infos) {
    for (const i of r.cells) out[i] = 99;
    const q: number[] = [];
    for (const i of r.cells) {
      const x = i % w;
      const y = (i / w) | 0;
      for (const [dx, dy] of NEI8) {
        if (g.walkable(x + dx, y + dy) && g.room[(y + dy) * w + x + dx] !== r.id) {
          out[i] = 0;
          q.push(i);
          break;
        }
      }
    }
    for (let hd = 0; hd < q.length; hd++) {
      const i = q[hd] as number;
      const x = i % w;
      const y = (i / w) | 0;
      for (const [dx, dy] of NEI8) {
        const j = (y + dy) * w + x + dx;
        if (g.walkable(x + dx, y + dy) && g.room[j] === r.id && (out[j] as number) > (out[i] as number) + 1) {
          out[j] = (out[i] as number) + 1;
          q.push(j);
        }
      }
    }
  }
  return out;
}

/**
 * A quiet cell of the room, far from its doorways. With `away` (the entrance: the boss room), cells nearly as quiet as the best are
 * allowed and the one farthest in a straight line from that room wins, so the hero starts as far from the boss as the room allows.
 */
function farthestFromDoor(g: Grid, room: RoomInfo, doorDist: Int16Array, edge: Uint8Array, rng: Rng, away?: RoomInfo): GridPos {
  const cand: Array<{ i: number; score: number }> = [];
  let bs = -1;
  for (const i of room.cells) {
    if (g.kinds[i] !== K.Floor) continue;
    const d = doorDist[i] as number;
    if (d >= 99) continue;
    const score = d * 2 + ((edge[i] as number) <= 1 ? 1 : 0);
    bs = Math.max(bs, score);
    cand.push({ i, score });
  }
  const slack = away ? 6 : 0;
  const pool = cand.filter((c) => c.score >= bs - slack);
  if (pool.length === 0) throw new GenFail('no entrance/exit cell');
  let best = pool.map((c) => c.i);
  if (away) {
    const gap = (i: number): number => {
      let m = 999;
      for (const j of away.cells) m = Math.min(m, Math.max(Math.abs((i % g.w) - (j % g.w)), Math.abs(((i / g.w) | 0) - ((j / g.w) | 0))));
      return m;
    };
    const score = new Map(pool.map((c) => [c.i, gap(c.i) * 4 + c.score] as const));
    const top = Math.max(...score.values());
    best = pool.map((c) => c.i).filter((i) => score.get(i) === top);
  }
  const i = rng.pick(best);
  return { x: i % g.w, y: (i / g.w) | 0 };
}

// ---------------------------------------------------------------------------
// Spawn slots

function placeSpawns(env: StageEnv, rng: Rng, rooms: FloorPlan['rooms']): SpawnSlot[] {
  const { g, infos, props, doorDist, edge, entrance, exit, depth } = env;
  const out: SpawnSlot[] = [];
  const ei = g.idx(entrance.x, entrance.y);
  const xi = g.idx(exit.x, exit.y);
  const used = new Map<string, number>();
  const chestCands: Array<{ room: number; cell: number; weight: number }> = [];
  // Rooms off the main route (not on the shortest room path from the entrance to the boss).
  const side = new Set<number>(rooms.map((r) => r.id));
  {
    const bossId = rooms.find((r) => r.role === 'boss')?.id ?? 0;
    for (let at = bossId; at >= 0; ) {
      side.delete(at);
      const here = rooms[at] as FloorPlan['rooms'][number];
      const prev = here.neighbors.find((n) => (rooms[n] as FloorPlan['rooms'][number]).distanceFromEntrance === here.distanceFromEntrance - 1);
      at = prev === undefined ? -1 : prev;
    }
  }
  for (const r of infos) {
    if (r.role === 'entrance' || r.role === 'passage') continue;
    if (r.role === 'combat' || r.role === 'boss') {
      const rr = rng.fork(`room:${r.id}`);
      let view = buildView(env, r);
      const rf = roomFeatures(env.plan, r.id, r.cells);
      if (enrichRoom(view, rr.fork('terrain'), rf)) refreshReach(view);
      const boss = r.role === 'boss';
      const want = boss ? clamp(2 + (depth >= 4 ? 1 : 0) + (rr.chance(0.4) ? 1 : 0), 2, 4) : clamp(3 + rr.int(0, 1) + (r.cells.length >= 60 ? 1 : 0) + (depth >= 6 ? 1 : 0), 3, 6);
      const res = buildFormation(view, rr, used, boss, want);
      used.set(res.name, (used.get(res.name) ?? 0) + 1);
      seedHazards(view, rr.fork('hazards'), res.picks.map((p) => p.i));
      (rooms[r.id] as FloorPlan['rooms'][number]).formation = res.name;
      if (!boss) {
        const cells = res.picks.map((p) => p.i);
        const cc = chestCell(view, rr.fork('chest'), cells);
        const spare = cc === null ? chestCell(view, rr.fork('chest2'), cells, true) : null;
        if (spare !== null) chestCands.push({ room: r.id, cell: spare, weight: 0 });
        if (cc !== null) chestCands.push({ room: r.id, cell: cc, weight: (side.has(r.id) ? 1.5 : 0.7) + (HARD.includes(res.name) ? 0.8 : 0) + rr.next() });
      }
      for (const p of res.picks) {
        out.push({ pos: { x: p.i % g.w, y: (p.i / g.w) | 0 }, roomId: r.id, role: p.boss ? 'boss' : 'monster', post: p.post });
      }
    } else if (r.role === 'treasure') {
      const usable = (i: number): boolean => i !== ei && i !== xi && props.occ[i] !== 2 && !props.keepFree[i];
      const floorCells = r.cells.filter((i) => g.kinds[i] === K.Floor && usable(i));
      const all = floorCells.concat(r.cells.filter((i) => g.kinds[i] === K.Water && usable(i)));
      const cand = floorCells.length ? floorCells : all;
      let bi = -1;
      let bs = -Infinity;
      for (const i of cand) {
        const score = Math.min(doorDist[i] as number, 8) + ((edge[i] as number) <= 1 ? 2 : 0) + rng.next();
        if (score > bs) {
          bs = score;
          bi = i;
        }
      }
      if (bi < 0) throw new GenFail('no chest slot');
      out.push({ pos: { x: bi % g.w, y: (bi / g.w) | 0 }, roomId: r.id, role: 'chest' });
    }
  }
  // About 40% of combat rooms hold a reward chest; a floor has 3 to 6 chests in all (boss rooms none).
  let total = out.filter((s) => s.role === 'chest').length;
  const crng = rng.fork('chests');
  const order = chestCands.slice().sort((a, b) => b.weight - a.weight);
  const take = new Set<number>();
  for (const c of order) if (c.weight > 0 && crng.chance(0.36 + 0.24 * Math.min(1, c.weight / 2.5))) take.add(c.room);
  const chosen = order.filter((c) => take.has(c.room));
  for (const c of order) if (!take.has(c.room) && total + chosen.length < 3) chosen.push(c);
  while (total + chosen.length > 6) chosen.pop();
  if (total + chosen.length < 3) throw new GenFail('too few chest slots');
  chosen.sort((a, b) => a.room - b.room);
  for (const c of chosen) out.push({ pos: { x: c.cell % g.w, y: (c.cell / g.w) | 0 }, roomId: c.room, role: 'chest' });
  total += chosen.length;
  return out;
}

const HARD = ['snipers', 'ambush', 'gauntlet', 'chokehold', 'den'];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

// ---------------------------------------------------------------------------

/** If blocking props cut anything off, remove the most recently placed ones until everything is reachable again. */
function repairConnectivity(plan: FloorPlan, props: PropLayer): void {
  const w = plan.width;
  const targets: GridPos[] = [plan.exit, ...plan.rooms.map((r) => r.center), ...plan.spawns.map((s) => s.pos)];
  for (let guard = 0; guard < 400; guard++) {
    const cost = buildCost(plan);
    for (const r of plan.restSpots) cost[r.y * w + r.x] = 0;
    const reach = floodReach(plan, plan.entrance, cost);
    if (targets.every((t) => reach[t.y * w + t.x] === 1)) return;
    let removed = false;
    for (let k = props.list.length - 1; k >= 0; k--) {
      const p = props.list[k] as FloorPlan['props'][number];
      if (!p.blocking) continue;
      props.list.splice(k, 1);
      props.occ[p.pos.y * w + p.pos.x] = 0;
      removed = true;
      break;
    }
    if (!removed) throw new GenFail('layout itself is disconnected');
  }
  throw new GenFail('connectivity repair did not converge');
}

/**
 * Dressing never costs a floor: if its blocking props (all after `mark` in the list) cut a route or upset the rest
 * spots, they go again, newest first, and as a last resort all of them.
 */
function settleDressing(plan: FloorPlan, props: PropLayer, mark: number): void {
  const w = plan.width;
  const mine = (): number[] => {
    const out: number[] = [];
    for (let k = mark; k < props.list.length; k++) if ((props.list[k] as FloorPlan['props'][number]).blocking) out.push(k);
    return out;
  };
  if (mine().length === 0) return;
  const targets: GridPos[] = [plan.exit, ...plan.rooms.map((r) => r.center), ...plan.spawns.map((s) => s.pos)];
  const connected = (): boolean => {
    const cost = buildCost(plan);
    for (const r of plan.restSpots) cost[r.y * w + r.x] = 0;
    const reach = floodReach(plan, plan.entrance, cost);
    return targets.every((t) => reach[t.y * w + t.x] === 1);
  };
  const drop = (k: number): void => {
    const p = props.list[k] as FloorPlan['props'][number];
    props.list.splice(k, 1);
    props.occ[p.pos.y * w + p.pos.x] = 0;
  };
  for (let guard = 0; guard < 40 && !connected(); guard++) {
    const k = mine().pop();
    if (k === undefined) break;
    drop(k);
  }
  if (restSetProblems(plan).length > 0 || !connected()) for (const k of mine().reverse()) drop(k);
}

// ---------------------------------------------------------------------------
// Torches and lights

function addTorches(g: Grid, infos: RoomInfo[], props: PropLayer, avoid: Set<number>, rng: Rng, route: Set<number>, exit: GridPos): void {
  const placed: number[] = [];
  const spacingOk = (i: number, d: number): boolean => {
    for (const p of placed) {
      if (((p % g.w) - (i % g.w)) ** 2 + (((p / g.w) | 0) - ((i / g.w) | 0)) ** 2 < d * d) return false;
    }
    return true;
  };
  const tryRoom = (cells: number[], count: number, spacing: number): void => {
    const cand = rng.shuffle(cells.filter((i) => g.kinds[i] === K.Floor && !avoid.has(i) && props.free(i % g.w, (i / g.w) | 0)));
    let got = 0;
    for (const i of cand) {
      if (got >= count) break;
      const x = i % g.w;
      const y = (i / g.w) | 0;
      const dir = props.wallDir(x, y, rng);
      if (dir < 0 || !spacingOk(i, spacing)) continue;
      if (props.place('torch', x, y, dir, false)) {
        placed.push(i);
        got++;
      }
    }
  };
  // The exit is lit so it reads from across the boss room.
  const near: number[] = [];
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) near.push((exit.y + dy) * g.w + exit.x + dx);
  tryRoom(near.filter((i) => i >= 0 && i < g.w * g.h), 2, 3);
  // Rooms on the main route are lit well; side rooms get a single torch.
  for (const r of infos) {
    const area = r.cells.length;
    const onRoute = r.cells.some((i) => route.has(i));
    const count = r.role === 'boss' ? 4 : r.role === 'entrance' ? 2 : onRoute ? (area > 70 ? 3 : 2) : 1;
    tryRoom(r.cells, count, 5);
  }
  // Only passages on the main route get torches; branches stay dark.
  const passage: number[] = [];
  for (const i of route) if (g.room[i] === -1 && g.kinds[i] === K.Floor) passage.push(i);
  tryRoom(passage, 5, 7);
  // Make sure there are enough torches to reach the minimum light count even on sparse floors.
  const lit = props.list.filter((p) => LIGHT_TYPES.has(p.type)).length;
  if (lit < 8) {
    const all: number[] = [];
    for (let i = 0; i < g.w * g.h; i++) if (g.kinds[i] === K.Floor) all.push(i);
    tryRoom(all, 8 - lit + 2, 4);
  }
}

const LIGHT_DEFS: Record<string, { color: number; intensity: [number, number]; radius: [number, number] }> = {
  torch: { color: 0xffa040, intensity: [0.9, 1.2], radius: [4.5, 5.5] },
  campfire: { color: 0xff7a2a, intensity: [1.3, 1.6], radius: [6, 7] },
  brazier: { color: 0xffa040, intensity: [1.1, 1.4], radius: [5.5, 6.5] },
  mushrooms: { color: 0x55ff99, intensity: [0.6, 0.8], radius: [4, 4.5] },
  giant_mushroom: { color: 0x58f0d0, intensity: [1, 1.3], radius: [5.5, 6.5] },
  candelabra: { color: 0xa8b8ff, intensity: [1, 1.3], radius: [5, 6] },
  forge: { color: 0xff7a2a, intensity: [1.3, 1.6], radius: [6, 7] },
  crucible: { color: 0xffa030, intensity: [1, 1.3], radius: [5, 6] },
  sigil: { color: 0xff3a2a, intensity: [1, 1.3], radius: [5, 6] },
  gold_pile: { color: 0xffc850, intensity: [0.6, 0.8], radius: [3.5, 4.5] },
  crystal: { color: 0x55d8ff, intensity: [1, 1.4], radius: [5, 6.5] },
  glow_anemone: { color: 0x40e8d8, intensity: [0.8, 1.1], radius: [4, 5] },
  giant_clam: { color: 0x80f0e0, intensity: [0.7, 1], radius: [3.5, 4.5] },
  lm_drowned_shrine: { color: 0x40e8e0, intensity: [1.4, 1.7], radius: [6.5, 7.5] },
  candles: { color: 0xffc070, intensity: [0.6, 0.8], radius: [3, 3.8] },
  ashes: { color: 0xff6a28, intensity: [0.5, 0.7], radius: [3, 3.5] },
  // Landmarks that glow (one per floor, so at most one extra light)
  lm_tent: { color: 0xff7a2a, intensity: [1.2, 1.5], radius: [6, 7] },
  lm_obelisk: { color: 0x55d8ff, intensity: [1.3, 1.6], radius: [6.5, 7.5] },
  lm_reading: { color: 0xffd890, intensity: [1, 1.3], radius: [5.5, 6.5] },
  lm_works: { color: 0xff7a2a, intensity: [1.5, 1.8], radius: [6.5, 7.5] },
  lm_ice_spire: { color: 0x66ccff, intensity: [1.4, 1.7], radius: [6.5, 7.5] },
  lm_tomb_gate: { color: 0x58d8c8, intensity: [1.1, 1.4], radius: [6, 7] },
  lm_dead_tree: { color: 0x7affb0, intensity: [1, 1.3], radius: [5.5, 6.5] },
  lm_great_tree: { color: 0xc8ff90, intensity: [0.9, 1.2], radius: [5.5, 6.5] },
};

function buildLights(props: PropLayer, rng: Rng, restSpots: GridPos[], path: number[], exit: GridPos, bias: (p: GridPos) => { color: number; gain: number } | null): LightPlacement[] {
  const w = props.g.w;
  const cands = props.list.filter((p) => LIGHT_TYPES.has(p.type));
  const nearExit = (p: GridPos): boolean => Math.max(Math.abs(p.x - exit.x), Math.abs(p.y - exit.y)) <= 3;
  const major = cands.filter((p) => p.type === 'campfire' || p.type === 'brazier' || p.type === 'crystal' || p.type.startsWith('lm_') || nearExit(p.pos));
  const minor = cands.filter((p) => !major.includes(p));
  const selected: typeof cands = [];
  const cap = 24 - restSpots.length;
  const d2 = (a: GridPos, b: GridPos): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
  for (const pool of [major, minor]) {
    const left = pool.slice();
    while (selected.length < cap && left.length > 0) {
      let bi = 0;
      let bs = -1;
      for (let k = 0; k < left.length; k++) {
        const p = left[k] as (typeof cands)[number];
        let d = 1e9;
        for (const s of selected) d = Math.min(d, d2(p.pos, s.pos));
        const score = d + rng.next() * 0.5;
        if (score > bs) {
          bs = score;
          bi = k;
        }
      }
      selected.push(left.splice(bi, 1)[0] as (typeof cands)[number]);
    }
  }
  const restLights: LightPlacement[] = restSpots.map((s) => ({ pos: { x: s.x, y: s.y }, ...REST_LIGHT }));
  return restLights.concat(selected.map((p) => {
    const def = LIGHT_DEFS[p.type] as (typeof LIGHT_DEFS)[string];
    const tint = props.tint.get(p.pos.y * w + p.pos.x);
    // Brighter along the main route, dimmer on branches.
    let onRoute = false;
    for (const c of path) {
      if (Math.abs((c % w) - p.pos.x) <= 4 && Math.abs(((c / w) | 0) - p.pos.y) <= 4) {
        onRoute = true;
        break;
      }
    }
    const b = bias(p.pos);
    const gain = (onRoute ? 1.15 : 0.8) * (b?.gain ?? 1);
    // A room's purpose tints its lights (a shrine colder, a smithy hotter) without hiding what the light is.
    const base = tint ?? def.color;
    return {
      pos: { x: p.pos.x, y: p.pos.y },
      color: b && tint === undefined ? mixColor(base, b.color, 0.4) : base,
      intensity: round2(rng.range(def.intensity[0], def.intensity[1]) * gain),
      radius: round2(rng.range(def.radius[0], def.radius[1])),
    };
  }));
}

function mixColor(a: number, b: number, t: number): number {
  const ch = (sh: number): number => Math.round(((a >> sh) & 255) * (1 - t) + ((b >> sh) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}


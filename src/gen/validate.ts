import { validateRugs } from './rugs';
import { validateHangings } from './hangings';
import { validateDecals } from './decals';
import type { FloorPlan, GridPos } from '../core/types';
import { CellKind } from '../core/types';
import { MAX_GRID, NEI4, NEI8, isWalkKind } from './grid';
import { LIGHT_TYPES } from './layout';
import { stillConnected } from './hazards';
import { buildCost, createNavGrid, floodReach } from './nav';
import { bossFarProblems } from './bossReach';
import { restSetProblems } from './rest';
import { entryDoorways, roomThresholds } from './roomview';

export const PROP_BLOCKING: Record<string, boolean> = {
  torch: false,
  rubble: false,
  pillar: true,
  crate: true,
  barrel: true,
  bones: false,
  stalagmite: true,
  mushrooms: false,
  campfire: true,
  sarcophagus: true,
  brazier: true,
  statue: true,
  urn: true,
  cobweb: false,
  crystal: true,
  broken_pillar: true,
  chain: false,
  grate: false,
  pipe: false,
  giant_mushroom: true,
  bunk: true,
  table: true,
  weapon_rack: true,
  banner: false,
  palisade: true,
  dummy: true,
  bookshelf: true,
  desk: true,
  lectern: true,
  book_pile: false,
  candelabra: true,
  forge: true,
  anvil: true,
  crucible: true,
  ingots: true,
  ice_spike: true,
  snow_drift: false,
  gnarled_tree: true,
  bush: false,
  vines: false,
  fallen_column: true,
  altar: true,
  iron_bars: true,
  sigil: false,
  gold_pile: true,
  dragon_bones: true,
  log: true,
  standing_stone: true,
  reeds: false,
  boulder: true,
  // The drowned temple (src/render/propsTheme/drowned*.ts)
  coral: true,
  kelp: false,
  shell_pile: false,
  anchor: true,
  sunken_altar: true,
  drowned_statue: true,
  giant_clam: true,
  glow_anemone: false,
  sunken_chest: false,
  // Set dressing (src/gen/dress.ts): small floor clutter, never in the way.
  skull_pile: false,
  candles: false,
  bedroll: false,
  pot: false,
  sack: false,
  ashes: false,
  scorch: false,
  slime: false,
  husk: false,
  planks: false,
  rug: false,
  // KayKit-backed furniture (src/render/propModels.ts); procedural stand-ins in props.ts
  keg: true,
  trunk: true,
  coffin: true,
  gravestone: true,
  lantern: false,
  // Richer dressing (cauldron, cage and workbench stand like furniture; pallets and the wall mount follow the same rules)
  cauldron: true,
  cage: true,
  workbench: true,
  pallet: true,
  sword_mount: false,
  // Landmarks (src/gen/dress.ts places at most one per floor, in a big room, never on a route): one large blocking centrepiece
  lm_tent: true,
  lm_mausoleum: true,
  lm_obelisk: true,
  lm_fountain: true,
  lm_mushroom_tree: true,
  lm_siege: true,
  lm_reading: true,
  lm_works: true,
  lm_ice_spire: true,
  lm_statue: true,
  lm_cauldron: true,
  lm_hoard: true,
  lm_drowned_shrine: true,
  lm_great_tree: true,
  lm_dead_tree: true,
  lm_cairn: true,
  // The necropolis
  canopic_jar: true,
  sand_drift: false,
  bundle_pillar: true,
  burial_case: true,
  stele: true,
  burial_goods: false,
  scarab_cluster: false,
  bier: true,
  lm_tomb_gate: true,
};

/** Landmark prop types (one per theme, see dressData LANDMARKS). */
export const LANDMARK_TYPES: readonly string[] = Object.keys(PROP_BLOCKING).filter((t) => t.startsWith('lm_'));

const THEME_PROPS: Record<string, string[]> = {
  warrens: ['stalagmite', 'mushrooms', 'campfire', 'lm_tent'],
  crypt: ['sarcophagus', 'brazier', 'statue', 'urn', 'cobweb', 'coffin', 'gravestone', 'sword_mount', 'lm_mausoleum'],
  depths: ['crystal', 'broken_pillar', 'chain', 'cage', 'lm_obelisk'],
  sewers: ['grate', 'pipe', 'mushrooms', 'brazier', 'cobweb', 'lm_fountain'],
  fungal: ['giant_mushroom', 'mushrooms', 'stalagmite', 'cobweb', 'lm_mushroom_tree'],
  hold: ['bunk', 'table', 'weapon_rack', 'banner', 'palisade', 'dummy', 'brazier', 'campfire', 'workbench', 'sword_mount', 'lm_siege'],
  library: ['bookshelf', 'desk', 'lectern', 'book_pile', 'candelabra', 'statue', 'cobweb', 'workbench', 'lm_reading'],
  foundry: ['forge', 'anvil', 'crucible', 'ingots', 'chain', 'brazier', 'broken_pillar', 'cauldron', 'workbench', 'lm_works'],
  ice: ['ice_spike', 'snow_drift', 'crystal', 'campfire', 'lm_ice_spire'],
  forest: ['gnarled_tree', 'bush', 'log', 'standing_stone', 'mushrooms', 'campfire', 'lm_great_tree'],
  marsh: ['gnarled_tree', 'bush', 'reeds', 'log', 'mushrooms', 'campfire', 'lm_dead_tree'],
  peaks: ['boulder', 'standing_stone', 'gnarled_tree', 'snow_drift', 'crystal', 'campfire', 'lm_cairn'],
  hell: ['altar', 'iron_bars', 'sigil', 'chain', 'brazier', 'statue', 'broken_pillar', 'cauldron', 'cage', 'lm_cauldron'],
  lair: ['gold_pile', 'dragon_bones', 'stalagmite', 'brazier', 'lm_hoard'],
  drowned: ['coral', 'kelp', 'shell_pile', 'anchor', 'sunken_altar', 'drowned_statue', 'giant_clam', 'glow_anemone', 'sunken_chest', 'broken_pillar', 'fallen_column', 'chain', 'statue', 'lm_drowned_shrine'],
  necropolis: ['sarcophagus', 'statue', 'brazier', 'fallen_column', 'broken_pillar', 'urn', 'canopic_jar', 'sand_drift', 'bundle_pillar', 'burial_case', 'stele', 'burial_goods', 'scarab_cluster', 'bier', 'lm_tomb_gate'],
  ruin: ['gnarled_tree', 'bush', 'vines', 'fallen_column', 'broken_pillar', 'statue', 'mushrooms', 'brazier', 'campfire', 'gravestone', 'lm_statue'],
};
const COMMON_PROPS = ['torch', 'rubble', 'pillar', 'crate', 'barrel', 'bones', 'cobweb', 'skull_pile', 'candles', 'bedroll', 'pot', 'sack', 'ashes', 'scorch', 'slime', 'husk', 'planks', 'rug', 'keg', 'trunk', 'lantern', 'pallet'];

/** Whether a floor of this theme may hold a prop of this type. */
export function propAllowed(theme: string, type: string): boolean {
  return PROP_BLOCKING[type] !== undefined && (COMMON_PROPS.includes(type) || (THEME_PROPS[theme] ?? []).includes(type));
}

/** Returns a list of problems with a floor; empty means valid. */
export function validateFloor(plan: FloorPlan): string[] {
  const errs: string[] = [];
  const { width: w, height: h } = plan;
  const n = w * h;
  const fail = (s: string): void => {
    if (errs.length < 40) errs.push(s);
  };

  if (w > MAX_GRID || h > MAX_GRID || w < 8 || h < 8) fail(`bad size ${w}x${h}`);
  if (plan.kinds.length !== n || plan.elevation.length !== n || plan.roomIds.length !== n) {
    fail('array sizes do not match width*height');
    return errs;
  }
  for (let i = 0; i < n; i++) {
    const k = plan.kinds[i] as number;
    if (k < 0 || k > 5) {
      fail(`invalid kind ${k} at ${i}`);
      return errs;
    }
  }
  const at = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? CellKind.Void : (plan.kinds[y * w + x] as number));

  // Walls and enclosure; elevation rules.
  let minWalk = 127;
  for (let i = 0; i < n; i++) if (isWalkKind(plan.kinds[i] as number)) minWalk = Math.min(minWalk, plan.elevation[i] as number);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const k = plan.kinds[i] as number;
      const walk = isWalkKind(k);
      if (walk || k === CellKind.Chasm) {
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) fail(`walkable/chasm cell on border at ${x},${y}`);
        for (const [dx, dy] of NEI8) {
          const nk = at(x + dx, y + dy);
          if (nk === CellKind.Void) {
            fail(`${walk ? 'walkable' : 'chasm'} cell ${x},${y} touches void`);
            break;
          }
        }
      }
      if (walk) {
        const e = plan.elevation[i] as number;
        for (const [dx, dy] of NEI8) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (isWalkKind(plan.kinds[j] as number) && Math.abs((plan.elevation[j] as number) - e) > 1) {
            fail(`elevation step >1 between ${x},${y} and ${nx},${ny}`);
            break;
          }
        }
      } else if (k === CellKind.Wall) {
        let best = -999;
        for (const [dx, dy] of NEI8) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (isWalkKind(plan.kinds[j] as number)) best = Math.max(best, plan.elevation[j] as number);
        }
        if (best !== -999 && best !== plan.elevation[i]) fail(`wall ${x},${y} elevation ${plan.elevation[i]} != ${best}`);
      } else if (k === CellKind.Chasm) {
        if (plan.elevation[i] !== minWalk) fail(`chasm ${x},${y} elevation not minimum`);
      }
    }
  }

  // Entrance / exit.
  const cellOk = (p: GridPos): boolean => p.x >= 0 && p.y >= 0 && p.x < w && p.y < h;
  const blockAt = new Set<number>();
  for (const p of plan.props) if (p.blocking) blockAt.add(p.pos.y * w + p.pos.x);
  for (const [name, p] of [
    ['entrance', plan.entrance],
    ['exit', plan.exit],
  ] as const) {
    if (!cellOk(p) || !isWalkKind(plan.kinds[p.y * w + p.x] as number)) fail(`${name} not walkable`);
    else if (blockAt.has(p.y * w + p.x)) fail(`${name} on a blocking prop`);
  }
  if (plan.entrance.x === plan.exit.x && plan.entrance.y === plan.exit.y) fail('entrance equals exit');

  // Rooms.
  const rooms = plan.rooms;
  rooms.forEach((r, i) => {
    if (r.id !== i) fail(`room ${i} has id ${r.id}`);
  });
  const count = (role: string): number => rooms.filter((r) => r.role === role).length;
  if (count('entrance') !== 1) fail('need exactly one entrance room');
  if (count('boss') !== 1) fail('need exactly one boss room');
  if (count('combat') < 3) fail('need at least 3 combat rooms');
  if (count('treasure') < 1) fail('need at least 1 treasure room');
  for (const r of rooms) {
    for (const nb of r.neighbors) {
      const o = rooms[nb];
      if (!o || !o.neighbors.includes(r.id)) fail(`neighbors of ${r.id} not symmetric (${nb})`);
    }
    if (!cellOk(r.center) || !isWalkKind(plan.kinds[r.center.y * w + r.center.x] as number)) fail(`room ${r.id} center not walkable`);
    else if (blockAt.has(r.center.y * w + r.center.x)) fail(`room ${r.id} center on a blocking prop`);
    else if (plan.roomIds[r.center.y * w + r.center.x] !== r.id) fail(`room ${r.id} center is in another room`);
    if (r.role === 'passage') fail('passage rooms are not used; passages have roomId -1');
  }
  const entranceRoom = rooms.find((r) => r.role === 'entrance');
  const bossRoom = rooms.find((r) => r.role === 'boss');
  if (entranceRoom && cellOk(plan.entrance) && plan.roomIds[plan.entrance.y * w + plan.entrance.x] !== entranceRoom.id) {
    fail('entrance not in entrance room');
  }
  if (bossRoom && cellOk(plan.exit) && plan.roomIds[plan.exit.y * w + plan.exit.x] !== bossRoom.id) fail('exit not in boss room');
  for (let i = 0; i < n; i++) {
    const id = plan.roomIds[i] as number;
    if (id < -1 || id >= rooms.length) {
      fail(`bad room id ${id}`);
      break;
    }
  }
  if (entranceRoom) {
    const dist = new Array<number>(rooms.length).fill(-1);
    dist[entranceRoom.id] = 0;
    const q = [entranceRoom.id];
    for (let hd = 0; hd < q.length; hd++) {
      const r = rooms[q[hd] as number];
      if (!r) continue;
      for (const nb of r.neighbors) {
        if (dist[nb] === -1) {
          dist[nb] = (dist[r.id] as number) + 1;
          q.push(nb);
        }
      }
    }
    let far = 0;
    for (const r of rooms) {
      if (r.distanceFromEntrance !== dist[r.id]) fail(`room ${r.id} distanceFromEntrance ${r.distanceFromEntrance} != ${dist[r.id]}`);
      far = Math.max(far, dist[r.id] as number);
    }
    if (bossRoom && (dist[bossRoom.id] as number) < far - 1) fail('boss room is not near-farthest');
    if (bossRoom) {
      // Every route to the boss goes through combat rooms: no non-combat neighbour but the last combat room.
      for (const nb of bossRoom.neighbors) if (rooms[nb]?.role !== 'combat') fail('boss room adjacent to a non-combat room');
    }
  }

  // Reachability through the real nav rules.
  const nav = createNavGrid(plan);
  if (cellOk(plan.entrance) && nav.isWalkable(plan.entrance)) {
    const reach = floodReach(plan, plan.entrance);
    const ok = (p: GridPos): boolean => cellOk(p) && reach[p.y * w + p.x] === 1;
    if (!ok(plan.exit)) fail('exit unreachable from entrance');
    for (const r of rooms) if (!ok(r.center)) fail(`room ${r.id} center unreachable`);
    for (const s of plan.spawns) if (!ok(s.pos)) fail(`spawn at ${s.pos.x},${s.pos.y} unreachable`);
    // The boss must be sealed behind combat rooms: with every combat room blocked it cannot be reached.
    if (bossRoom && ok(bossRoom.center)) {
      const cost = buildCost(plan);
      for (let i = 0; i < n; i++) {
        const id = plan.roomIds[i] as number;
        if (id >= 0 && rooms[id]?.role === 'combat') cost[i] = 0;
      }
      const sealed = floodReach(plan, plan.entrance, cost);
      if (sealed[bossRoom.center.y * w + bossRoom.center.x] === 1) fail('boss room reachable without crossing a combat room');
    }
  }

  // The boss room is far from the entrance: by walk, rooms, fights, straight line, and out of sight (src/gen/bossReach.ts).
  for (const e of bossFarProblems(plan)) fail(e);

  // Spawn slots.
  const seen = new Set<number>();
  const perRoom = new Map<number, { monster: number; boss: number; chest: number }>();
  for (const s of plan.spawns) {
    if (!cellOk(s.pos)) {
      fail('spawn out of bounds');
      continue;
    }
    const i = s.pos.y * w + s.pos.x;
    const k = plan.kinds[i] as number;
    if (k !== CellKind.Floor && k !== CellKind.Water) fail(`spawn at ${s.pos.x},${s.pos.y} on kind ${k}`);
    if (blockAt.has(i)) fail(`spawn at ${s.pos.x},${s.pos.y} on blocking prop`);
    if (seen.has(i)) fail(`duplicate spawn at ${s.pos.x},${s.pos.y}`);
    seen.add(i);
    if (i === plan.entrance.y * w + plan.entrance.x || i === plan.exit.y * w + plan.exit.x) fail('spawn on entrance/exit');
    if (plan.roomIds[i] !== s.roomId) fail(`spawn roomId mismatch at ${s.pos.x},${s.pos.y}`);
    const c = perRoom.get(s.roomId) ?? { monster: 0, boss: 0, chest: 0 };
    c[s.role]++;
    perRoom.set(s.roomId, c);
  }
  for (const r of rooms) {
    const c = perRoom.get(r.id) ?? { monster: 0, boss: 0, chest: 0 };
    if (r.role === 'combat' && (c.monster < 3 || c.monster > 6 || c.boss || c.chest > 1)) fail(`combat room ${r.id} spawns ${JSON.stringify(c)}`);
    if (r.role === 'boss' && (c.boss !== 1 || c.monster < 2 || c.monster > 4 || c.chest)) fail(`boss room ${r.id} spawns ${JSON.stringify(c)}`);
    if (r.role === 'treasure' && (c.chest !== 1 || c.monster || c.boss)) fail(`treasure room ${r.id} spawns ${JSON.stringify(c)}`);
    if (r.role === 'entrance' && (c.monster || c.boss || c.chest)) fail('entrance room has spawns');
  }

  // Chests: 3 to 6 on a floor; a reward chest in a combat room is against a wall, off the drops and in sight of a doorway.
  const chests = plan.spawns.filter((s) => s.role === 'chest');
  if (chests.length < 3 || chests.length > 6) fail(`${chests.length} chest slots (need 3..6)`);
  for (const s of chests) {
    if (rooms[s.roomId]?.role !== 'combat') continue;
    const { x, y } = s.pos;
    let free = 0;
    let seesDoor = false;
    for (const [dx, dy] of NEI8) {
      const k = at(x + dx, y + dy);
      if (k === CellKind.Chasm) fail(`chest at ${x},${y} is beside a drop`);
      if ((k === CellKind.Floor || k === CellKind.Water) && !blockAt.has((y + dy) * w + x + dx)) free++;
    }
    if (free < 2) fail(`chest at ${x},${y} has no room to open`);
    const own: number[] = [];
    for (let i = 0; i < n; i++) if (plan.roomIds[i] === s.roomId && isWalkKind(plan.kinds[i] as number)) own.push(i);
    const entry = entryDoorways(plan.kinds, plan.elevation, plan.roomIds, w, h, plan.entrance.y * w + plan.entrance.x, s.roomId, roomThresholds(plan.kinds, plan.roomIds, w, h, s.roomId, own));
    const probe = createNavGrid(plan);
    for (const t of entry) {
      for (let dy = -3; dy <= 3 && !seesDoor; dy++) for (let dx = -3; dx <= 3; dx++) {
        if (probe.isWalkable({ x: x + dx, y: y + dy }) || (x + dx === x && y + dy === y)) {
          if (probe.hasLineOfSight({ x: t % w, y: (t / w) | 0 }, { x: x + dx, y: y + dy })) {
            seesDoor = true;
            break;
          }
        }
      }
      if (seesDoor) break;
    }
    if (!seesDoor) fail(`chest at ${x},${y} is out of sight of every doorway`);
  }

  // Formations: every monster has a post, every room with monsters a formation, and the posts keep their promise.
  const POSTS = ['front', 'back', 'flank', 'high', 'hidden', 'guard', 'escort'];
  const FORMATIONS = ['shieldWall', 'snipers', 'ambush', 'camp', 'gauntlet', 'pincer', 'den', 'chokehold', 'throne', 'lair', 'scattered'];
  const withMonsters = new Set<number>();
  for (const s of plan.spawns) {
    if (s.role === 'chest') continue;
    withMonsters.add(s.roomId);
    if (!s.post || !POSTS.includes(s.post)) fail(`monster slot at ${s.pos.x},${s.pos.y} has no valid post`);
  }
  for (const r of rooms) {
    const has = withMonsters.has(r.id);
    if (has && (!r.formation || !FORMATIONS.includes(r.formation))) fail(`room ${r.id} has monsters but formation ${r.formation}`);
    if (!has && r.formation) fail(`room ${r.id} has a formation but no monsters`);
  }
  if (cellOk(plan.entrance) && nav.isWalkable(plan.entrance)) {
    const entranceRoomId = entranceRoom?.id ?? -1;
    const roomCells = new Map<number, number[]>();
    const cellsOf = (id: number): number[] => {
      let c = roomCells.get(id);
      if (!c) {
        c = [];
        for (let i = 0; i < n; i++) if (plan.roomIds[i] === id && isWalkKind(plan.kinds[i] as number)) c.push(i);
        roomCells.set(id, c);
      }
      return c;
    };
    const entries = new Map<number, number[]>();
    const entryOf = (id: number): number[] => {
      let e = entries.get(id);
      if (!e) {
        e = entryDoorways(plan.kinds, plan.elevation, plan.roomIds, w, h, plan.entrance.y * w + plan.entrance.x, id, roomThresholds(plan.kinds, plan.roomIds, w, h, id, cellsOf(id)));
        entries.set(id, e);
      }
      return e;
    };
    for (const s of plan.spawns) {
      if (s.role === 'chest' || !s.post) continue;
      const sp = s.pos;
      if (s.post === 'hidden') {
        for (const t of entryOf(s.roomId)) {
          if (nav.hasLineOfSight({ x: t % w, y: (t / w) | 0 }, sp)) {
            fail(`hidden slot at ${sp.x},${sp.y} is in sight of a doorway`);
            break;
          }
        }
      } else if (s.post === 'high') {
        // Above a doorway the hero arrives by, or across a drop from one.
        let ok = false;
        for (const t of entryOf(s.roomId)) {
          if ((plan.elevation[sp.y * w + sp.x] as number) > (plan.elevation[t] as number)) {
            ok = true;
            break;
          }
          const mx = t % w;
          const my = (t / w) | 0;
          const steps = Math.max(Math.abs(sp.x - mx), Math.abs(sp.y - my));
          for (let k = 1; k < steps && !ok; k++) {
            const x = Math.round(mx + ((sp.x - mx) * k) / steps);
            const y = Math.round(my + ((sp.y - my) * k) / steps);
            if (plan.kinds[y * w + x] === CellKind.Chasm) ok = true;
          }
          if (ok) break;
        }
        if (!ok) fail(`high slot at ${sp.x},${sp.y} is not above a doorway or across a drop`);
      } else if (s.post === 'guard' && entranceRoomId >= 0) {
        // A guard may stand near a doorway, but a fight must not start while the hero is still in the entrance room.
        for (const c of nav.reachable(sp, 7)) {
          const i = c.pos.y * w + c.pos.x;
          if (plan.roomIds[i] === entranceRoomId && nav.hasLineOfSight(c.pos, sp)) {
            fail(`guard slot at ${sp.x},${sp.y} is within 7 cells and sight of the entrance room`);
            break;
          }
        }
      }
    }
  }

  for (const m of validateRugs(plan)) fail(m);
  for (const m of validateHangings(plan)) fail(m);
  for (const m of validateDecals(plan)) fail(m);

  // Props and lights.
  const propAt = new Map<string, boolean>();
  const blockingAt = new Set<number>();
  if (plan.props.filter((p) => p.type.startsWith('lm_')).length > 1) fail('more than one landmark');
  for (const p of plan.props) {
    if (!propAllowed(plan.theme, p.type)) fail(`prop ${p.type} not allowed in ${plan.theme}`);
    if (PROP_BLOCKING[p.type] !== p.blocking) fail(`prop ${p.type} blocking flag wrong`);
    if (!cellOk(p.pos)) {
      fail('prop out of bounds');
      continue;
    }
    const i = p.pos.y * w + p.pos.x;
    const k = plan.kinds[i] as number;
    if (k !== CellKind.Floor) fail(`prop ${p.type} at ${p.pos.x},${p.pos.y} not on a floor cell`);
    if (p.rotation < 0 || p.rotation > 3 || !Number.isInteger(p.rotation)) fail('bad prop rotation');
    if (p.blocking) {
      if (blockingAt.has(i)) fail(`two blocking props at ${p.pos.x},${p.pos.y}`);
      blockingAt.add(i);
    }
    if (p.type === 'torch') {
      const [dx, dy] = NEI4[p.rotation] as readonly [number, number];
      if (at(p.pos.x + dx, p.pos.y + dy) !== CellKind.Wall) fail(`torch at ${p.pos.x},${p.pos.y} does not face a wall`);
    }
    const key = `${p.pos.x},${p.pos.y}`;
    propAt.set(key, (propAt.get(key) ?? false) || LIGHT_TYPES.has(p.type));
  }
  if (plan.lights.length < 8 || plan.lights.length > 24) fail(`${plan.lights.length} lights (need 8..24)`);
  for (const l of plan.lights) {
    const atRest = (plan.restSpots ?? []).some((r) => r.x === l.pos.x && r.y === l.pos.y);
    if (!atRest && propAt.get(`${l.pos.x},${l.pos.y}`) !== true) fail(`light at ${l.pos.x},${l.pos.y} has no light-giving prop`);
  }
  for (const e of restSetProblems(plan)) fail(e);
  for (const e of hazardProblems(plan)) fail(e);
  return errs;
}

/**
 * Floor hazards (src/core/hazards.ts): each on a plain Floor cell with no prop, never in the entrance room or on a door, the stairs,
 * the entrance, a rest spot, a chest or a formation slot, and the floor stays connected with every hazard cell closed (so the exit,
 * the rest spots and every room can be reached without stepping on a vent, a cracked tile or thin ice, even after every tile collapses).
 */
export function hazardProblems(plan: FloorPlan): string[] {
  const errs: string[] = [];
  const hz = plan.hazards;
  if (!hz || hz.length === 0) return errs;
  const { width: w } = plan;
  const propCells = new Set(plan.props.map((p) => p.pos.y * w + p.pos.x));
  const seen = new Set<number>();
  const entranceRoom = plan.rooms.find((r) => r.role === 'entrance')?.id;
  for (const h of hz) {
    const i = h.pos.y * w + h.pos.x;
    const here = `${h.kind} at ${h.pos.x},${h.pos.y}`;
    if (h.pos.x < 0 || h.pos.y < 0 || h.pos.x >= w || h.pos.y >= plan.height) {
      errs.push(`${here} out of bounds`);
      continue;
    }
    if (seen.has(i)) errs.push(`${here} twice`);
    seen.add(i);
    if (plan.kinds[i] !== CellKind.Floor) errs.push(`${here} not on a floor cell`);
    if (propCells.has(i)) errs.push(`${here} on a prop`);
    if (plan.roomIds[i] === entranceRoom) errs.push(`${here} in the entrance room`);
    const same = (p: GridPos): boolean => p.x === h.pos.x && p.y === h.pos.y;
    if (same(plan.entrance) || same(plan.exit)) errs.push(`${here} on the entrance or the stairs`);
    if (plan.restSpots.some(same)) errs.push(`${here} on a rest spot`);
    if (plan.spawns.some((s) => same(s.pos))) errs.push(`${here} on a spawn slot or chest`);
  }
  if (!stillConnected(plan, hz.map((h) => h.pos))) errs.push('a hazard cell cuts the floor in two');
  return errs;
}

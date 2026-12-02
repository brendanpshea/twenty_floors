import type { Rng } from '../../core/rng';
import type { RoomRole } from '../../core/types';
import { solveElevation } from '../elevation';
import { GenFail, Grid, K, NEI4 } from '../grid';
import type { MissionGraph } from '../graph';
import type { DecorCtx, Layout } from '../layout';
import { embedLattice, spaceAxis } from './crypt';

/**
 * The Drowned Temple: halls half under green water.
 *
 * Rooms and corridors on the crypt's lattice, like the library, but here the floor is
 * the problem: the sea took the low halls and left the colonnades standing. Water is
 * walkable but slow (it costs two moves a cell), so every room keeps a dry way through.
 *
 *   narthex   the way in: drowned statues and a few shells
 *   nave      a channel down the long axis, a dry cross-walk, pillars along both banks
 *   cloister  a ring of pillars round a small tide pool
 *   flooded   a hall whose side aisles lie under water
 *   vault     the treasure room: coral, shells and a sunken chest
 *   sanctum   the boss's shrine: a dais ringed by a moat, crossed by a dry walk
 *
 * One combat room per floor is a set piece: the tide hall (water wall to wall but for a
 * cross of raised floor and four islands), the sunken court (a square basin inside a
 * ring of pillars) or the long colonnade (two pillar rows either side of a channel).
 *
 * Tunables: room size sets, VARIANT weights, raise chance, litter counts.
 */

type Variant = 'narthex' | 'nave' | 'cloister' | 'flooded' | 'vault' | 'sanctum' | 'tideHall' | 'sunkenCourt' | 'colonnade';

interface RoomGeo {
  id: number;
  role: RoomRole;
  col: number;
  row: number;
  cx: number;
  cy: number;
  hw: number;
  hh: number;
  variant: Variant;
  base: number;
}

export function genDrowned(graph: MissionGraph, rng: Rng): Layout {
  const n = graph.roles.length;
  const pos = embedLattice(graph, rng);

  // Keep shortcut edges only when the two rooms are lattice-neighbours.
  const edges = graph.edges.slice();
  for (const [a, b] of graph.optional) {
    const pa = pos[a] as [number, number];
    const pb = pos[b] as [number, number];
    if (Math.abs(pa[0] - pb[0]) + Math.abs(pa[1] - pb[1]) === 1 && rng.chance(0.85)) edges.push([a, b]);
  }

  interface Spec {
    w: number;
    h: number;
    variant: Variant;
  }
  const specs: Spec[] = [];
  for (let i = 0; i < n; i++) {
    const role = graph.roles[i] as RoomRole;
    switch (role) {
      case 'entrance':
        specs.push({ w: rng.pick([6, 8]), h: rng.pick([6, 8]), variant: 'narthex' });
        break;
      case 'boss':
        specs.push({ w: 10, h: 10, variant: 'sanctum' });
        break;
      case 'treasure':
        specs.push({ w: 6, h: 6, variant: 'vault' });
        break;
      default: {
        const variant = rng.weighted<Variant>(['nave', 'cloister', 'flooded'], [0.4, 0.3, 0.3]);
        specs.push(rng.chance(0.5) ? { w: 10, h: 8, variant } : { w: 8, h: 10, variant });
      }
    }
  }

  // Set piece: one memorable room per floor.
  const combatIds = graph.roles.map((r, i) => (r === 'combat' ? i : -1)).filter((i) => i >= 0);
  const pieceName = rng.pick<Variant>(['tideHall', 'sunkenCourt', 'colonnade']);
  {
    const sp = specs[rng.pick(combatIds)] as Spec;
    sp.w = 10;
    sp.h = 10;
    sp.variant = pieceName;
  }

  // Heights: mostly one level, with the odd room a step up or down from its neighbour.
  const base: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = graph.parent[i] as number;
    if (p < 0) base.push(1);
    else base.push(Math.max(0, Math.min(2, (base[p] as number) + rng.weighted([0, 1, -1], [0.6, 0.15, 0.25]))));
  }

  let cmin = 99;
  let cmax = -1;
  let rmin = 99;
  let rmax = -1;
  for (const [c, r] of pos) {
    cmin = Math.min(cmin, c);
    cmax = Math.max(cmax, c);
    rmin = Math.min(rmin, r);
    rmax = Math.max(rmax, r);
  }
  const halves = (count: number, idxOf: (i: number) => number, half: (s: Spec) => number): number[] => {
    const out = new Array<number>(count).fill(3);
    for (let i = 0; i < n; i++) out[idxOf(i)] = Math.max(out[idxOf(i)] as number, half(specs[i] as Spec));
    return out;
  };
  const xs = spaceAxis(halves(cmax - cmin + 1, (i) => (pos[i] as [number, number])[0] - cmin, (s) => s.w / 2), rng);
  const ys = spaceAxis(halves(rmax - rmin + 1, (i) => (pos[i] as [number, number])[1] - rmin, (s) => s.h / 2), rng);
  const W = xs.size;
  const H = ys.size;
  const ox = Math.max(0, Math.floor((W - (xs.at[cmax - cmin] as number) - 8) / 2));
  const oy = Math.max(0, Math.floor((H - (ys.at[rmax - rmin] as number) - 8) / 2));
  const g = new Grid(W, H);

  const geo: RoomGeo[] = [];
  for (let i = 0; i < n; i++) {
    const [col, row] = pos[i] as [number, number];
    const spec = specs[i] as Spec;
    geo.push({
      id: i,
      role: graph.roles[i] as RoomRole,
      col,
      row,
      cx: ox + (xs.at[col - cmin] as number),
      cy: oy + (ys.at[row - rmin] as number),
      hw: spec.w / 2,
      hh: spec.h / 2,
      variant: spec.variant,
      base: base[i] as number,
    });
  }

  for (const r of geo) carveRoom(g, r);
  for (const [a, b] of edges) carveCorridor(g, geo[a] as RoomGeo, geo[b] as RoomGeo);

  const fixed = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if ((g.room[i] as number) >= 0 && g.kinds[i] === K.Floor) fixed[i] = 1;
  if (!solveElevation(g, fixed, () => 'mid')) throw new GenFail('drowned elevation unsolved');

  // Flood last, so the solver saw plain floor everywhere.
  for (const r of geo) floodRoom(g, r);

  return {
    grid: g,
    roles: graph.roles,
    edges,
    decorate: (ctx) => decorate(ctx, geo),
    setPiece: pieceName,
  };
}

// ---------------------------------------------------------------------------
// Geometry. Rooms have even sizes, centred between cells (cx, cx+1) and (cy, cy+1);
// ax / ay are 0 on the two centre columns / rows.

function eachCell(r: RoomGeo, fn: (x: number, y: number, ax: number, ay: number) => void): void {
  for (let y = r.cy - r.hh + 1; y <= r.cy + r.hh; y++) {
    for (let x = r.cx - r.hw + 1; x <= r.cx + r.hw; x++) {
      fn(x, y, Math.max(r.cx - x, x - (r.cx + 1)), Math.max(r.cy - y, y - (r.cy + 1)));
    }
  }
}

function carveRoom(g: Grid, r: RoomGeo): void {
  eachCell(r, (x, y, ax, ay) => {
    const m = Math.max(ax, ay);
    let e = r.base;
    if (r.variant === 'sanctum' && m <= 1) e += 1; // the dais
    g.floor(x, y, e, r.id);
  });
}

/** A straight two-cell corridor between lattice-neighbours, with a doorway at each end. */
function carveCorridor(g: Grid, a: RoomGeo, b: RoomGeo): void {
  const horizontal = a.row === b.row;
  const [lo, hi] = (horizontal ? a.col < b.col : a.row < b.row) ? [a, b] : [b, a];
  const start = horizontal ? lo.cx + lo.hw + 1 : lo.cy + lo.hh + 1;
  const end = horizontal ? hi.cx - hi.hw : hi.cy - hi.hh;
  const axis = horizontal ? lo.cy : lo.cx;
  if (end - start < 3) throw new GenFail('corridor too short');
  for (let t = start; t <= end; t++) {
    for (let s = 0; s < 2; s++) {
      const x = horizontal ? t : axis + s;
      const y = horizontal ? axis + s : t;
      g.floor(x, y, 0, -1);
      if (t === start || t === end) g.kinds[g.idx(x, y)] = K.Door;
    }
  }
}

function floodRoom(g: Grid, r: RoomGeo): void {
  const horiz = r.hw >= r.hh;
  const shortHalf = horiz ? r.hh : r.hw;
  eachCell(r, (x, y, ax, ay) => {
    const along = horiz ? ax : ay;
    const across = horiz ? ay : ax;
    const m = Math.max(ax, ay);
    let wet = false;
    switch (r.variant) {
      case 'nave':
        // A two-cell channel down the middle, crossed by a dry walk in the middle of the hall.
        wet = across === 0 && along > 0;
        break;
      case 'cloister':
        // A small tide pool in the middle.
        wet = m === 0;
        break;
      case 'flooded':
        // The two side aisles, against the long walls, lie under water.
        wet = across >= shortHalf - 2;
        break;
      case 'sanctum':
        // A moat round the dais, with the dry walk across it on both axes and a dry rim by the walls.
        wet = (m === 2 || m === 3) && ax !== 0 && ay !== 0;
        break;
      case 'tideHall':
        // Everything but the centre cross and an island in each quarter.
        wet = ax !== 0 && ay !== 0 && !(ax >= 2 && ax <= 3 && ay >= 2 && ay <= 3);
        break;
      case 'sunkenCourt':
        // A square basin, crossed by the dry walk.
        wet = m <= 2 && ax !== 0 && ay !== 0;
        break;
      case 'colonnade':
        // A channel along the middle, with two dry crossings.
        wet = across <= 1 && along !== 0 && along !== 3;
        break;
      default:
        break;
    }
    const i = g.idx(x, y);
    if (wet && g.room[i] === r.id && g.kinds[i] === K.Floor) g.kinds[i] = K.Water;
  });
}

// ---------------------------------------------------------------------------
// Decoration

function decorate(ctx: DecorCtx, geo: RoomGeo[]): void {
  const { props, grid: g, rng, edge } = ctx;
  const w = g.w;
  const at = (i: number): [number, number] => [i % w, (i / w) | 0];
  const wetNear = (x: number, y: number): boolean => NEI4.some(([dx, dy]) => g.kind(x + dx, y + dy) === K.Water);

  for (const r of geo) {
    const cells = (ctx.rooms[r.id]?.cells ?? []).filter((i) => g.kinds[i] === K.Floor);
    const horiz = r.hw >= r.hh;
    const longHalf = horiz ? r.hw : r.hh;
    const shortHalf = horiz ? r.hh : r.hw;
    /** The four mirrored cells at `la` along the long axis and `lb` across it (0 = the centre lines). */
    const quad = (la: number, lb: number): Array<[number, number]> => {
      const [ia, ib] = horiz ? [la, lb] : [lb, la];
      return [
        [r.cx - ia, r.cy - ib],
        [r.cx + 1 + ia, r.cy - ib],
        [r.cx - ia, r.cy + 1 + ib],
        [r.cx + 1 + ia, r.cy + 1 + ib],
      ];
    };
    /** Place a prop in each of the four mirrored cells that will take it. */
    const put = (type: string, la: number, lb: number, blocking: boolean, rot = 0): void => {
      for (const [x, y] of quad(la, lb)) props.place(type, x, y, rot, blocking);
    };
    /** `count` of a prop on random dry cells of the room, optionally only beside water or only against a wall. */
    const scatter = (type: string, count: number, blocking: boolean, where: 'any' | 'wet' | 'wall' = 'any'): void => {
      for (let k = 0; k < count; k++) {
        const spots = cells.filter((i) => {
          const [x, y] = at(i);
          if (!props.can(x, y, blocking)) return false;
          if (where === 'wet') return wetNear(x, y);
          if (where === 'wall') return (edge[i] as number) === 1;
          return (edge[i] as number) >= 1;
        });
        if (!spots.length) return;
        const [x, y] = at(rng.pick(spots));
        props.place(type, x, y, rng.int(0, 3), blocking);
      }
    };

    switch (r.variant) {
      case 'narthex':
        put('drowned_statue', longHalf - 1, shortHalf - 1, true, 2);
        scatter('shell_pile', 2, false);
        scatter('kelp', 1, false, 'wall');
        break;
      case 'nave':
        // Pillars along both banks, a lamp-anemone at the channel's end, kelp on the walls.
        for (let la = 2; la <= longHalf - 2; la += 2) put('pillar', la, 2, true);
        put('glow_anemone', longHalf - 1, 0, false);
        scatter('shell_pile', 2, false, 'wet');
        scatter('kelp', 2, false, 'wall');
        break;
      case 'cloister':
        put('pillar', 2, 2, true);
        put('coral', longHalf - 1, shortHalf - 1, true);
        put('glow_anemone', 0, 1, false);
        scatter('shell_pile', 2, false, 'wet');
        scatter('kelp', 1, false, 'wall');
        break;
      case 'flooded':
        put('broken_pillar', longHalf - 2, 1, true);
        put('coral', longHalf - 1, 0, true);
        scatter('glow_anemone', 1, false, 'wet');
        scatter('shell_pile', 2, false, 'wet');
        scatter('kelp', 1, false, 'wall');
        break;
      case 'vault':
        put('coral', 2, 2, true);
        scatter('sunken_chest', 1, false, 'wall');
        scatter('shell_pile', 3, false);
        scatter('glow_anemone', 1, false);
        break;
      case 'sanctum':
        // The altar stands against the far wall, statues in the corners, lamps on the dais.
        props.place('sunken_altar', r.cx, r.cy - r.hh + 1, 0, true);
        put('drowned_statue', longHalf - 1, shortHalf - 1, true, 2);
        put('glow_anemone', 1, 1, false);
        scatter('kelp', 2, false, 'wall');
        scatter('shell_pile', 2, false, 'wet');
        break;
      case 'tideHall':
        // A cluster of coral and a lamp on each island; the rest is under water.
        put('coral', 2, 2, true);
        put('glow_anemone', 3, 3, false);
        put('shell_pile', 3, 2, false);
        put('drowned_statue', longHalf - 1, 0, true, 2);
        break;
      case 'sunkenCourt':
        // A ring of pillars round the basin, open on both axes.
        put('pillar', 3, 3, true);
        put('pillar', 3, 1, true);
        put('pillar', 1, 3, true);
        put('glow_anemone', 4, 4, false);
        scatter('shell_pile', 2, false, 'wet');
        break;
      case 'colonnade':
        // Two ranks of pillars, one a bank, with a fallen one and some coral on the way.
        for (let la = 1; la <= longHalf - 2; la += 2) put('pillar', la, 3, true);
        put('broken_pillar', longHalf - 1, 2, true);
        put('coral', longHalf - 1, shortHalf - 1, true);
        scatter('glow_anemone', 2, false, 'wet');
        scatter('shell_pile', 1, false, 'wet');
        break;
    }
  }
}

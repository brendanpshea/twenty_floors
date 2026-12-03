import type { Rng } from '../core/rng';
import { CellKind } from '../core/types';
import type { FloorPlan } from '../core/types';

/**
 * Composition helpers shared by the placement passes (dress.ts, decals.ts, compose.ts, themes/depths.ts): the rules of a
 * well-balanced room, as small pure functions. Everything here is deterministic given the rng it is handed.
 *
 *  - Clusters: items of a kind come in groups of 1, 3 or 5 (odd), one large hero and smaller satellites at Poisson-disc-like
 *    offsets grown from a seed point (`clusterSizes`, `satelliteOffsets`).
 *  - Anchors: groups prefer corners, wall runs and the foot of a pillar; open floor stays clear (`wallDistance`, `anchorScore`).
 *  - Balance: every placed item adds visual weight (size x contrast) to a quadrant of its room; the next group goes where the
 *    room is lightest (`Balance`), which gives asymmetric balance (one heavy group against two light ones).
 *  - Camera: the game camera looks from +x,+z, so tall pieces on the south and east edges hide the room; `farBias` favours the
 *    north and west walls for them.
 */

export const COMPOSITION = {
  /** Rooms with at least this many floor cells keep their middle clear (one deliberate centrepiece apart). */
  bigRoom: 30,
  /** In a big room, the middle is the part within this share of the half-extent of the room's centre. */
  centreShare: 0.34,
  /** Group size odds: 1, 3, 5 (the hero is the first). */
  sizeOdds: [0.1, 0.55, 0.35] as readonly number[],
  /** Closest two satellites may stand (cells). */
  satelliteGap: 0.9,
  /** Furthest a satellite stands from its hero (cells). */
  satelliteReach: 2.3,
} as const;

/** Props tall enough to hide the floor behind them from the game camera. */
export const TALL_PROPS = new Set(['crystal', 'pillar', 'broken_pillar', 'statue', 'bookshelf', 'obelisk', 'stalagmite', 'tree', 'coffin', 'sarcophagus', 'gravestone', 'tent', 'forge', 'cauldron', 'totem', 'mushroom_tree']);

/** Rough visual weight (size x contrast/glow) of a prop type. */
const WEIGHT: Record<string, number> = {
  crystal: 2.4,
  pillar: 2,
  broken_pillar: 1.2,
  statue: 2.4,
  bookshelf: 2,
  coffin: 2,
  sarcophagus: 2.2,
  altar: 2,
  brazier: 2.4,
  campfire: 2.4,
  forge: 2.6,
  cauldron: 2,
  table: 1.6,
  crate: 1.2,
  barrel: 1.2,
  trunk: 1.2,
  gravestone: 1.4,
  mushrooms: 1,
  rubble: 0.6,
  bones: 0.5,
  sack: 0.7,
  pot: 0.7,
};

export function visualWeight(type: string, scale = 1): number {
  if (type.startsWith('lm_')) return 4 * scale;
  return (WEIGHT[type] ?? 0.9) * scale;
}

/** Pick a group size (1, 3 or 5) by the odds, capped at `max` (rounded down to an odd number; a budget of exactly 2 makes a pair). */
export function clusterSize(rng: Rng, max: number): number {
  if (max === 2) return 2;
  const cap = max >= 5 ? 5 : max >= 3 ? 3 : 1;
  const sizes = [1, 3, 5].filter((n) => n <= cap);
  return rng.weighted(sizes, sizes.map((_, k) => COMPOSITION.sizeOdds[k] as number));
}

/** Drawing scales for a group of n: the hero big, the satellites smaller and varied. */
export function groupScales(rng: Rng, n: number, hero = 1.18): number[] {
  const out = [hero + rng.next() * 0.1];
  for (let k = 1; k < n; k++) out.push(0.62 + rng.next() * 0.3);
  return out;
}

/**
 * Offsets (cell units, relative to the hero) for `n - 1` satellites: rejection-sampled so none stands closer than the gap to
 * another or to the hero, none further than the reach. Pure rng; the caller checks the cells.
 */
export function satelliteOffsets(rng: Rng, n: number): Array<[number, number]> {
  const out: Array<[number, number]> = [[0, 0]];
  const gap = COMPOSITION.satelliteGap;
  for (let k = 1; k < n; k++) {
    let best: [number, number] | null = null;
    for (let tries = 0; tries < 24 && !best; tries++) {
      const a = rng.next() * Math.PI * 2;
      const r = gap + rng.next() * (COMPOSITION.satelliteReach - gap);
      const p: [number, number] = [Math.cos(a) * r, Math.sin(a) * r];
      if (out.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) >= gap)) best = p;
    }
    out.push(best ?? [(k % 2 ? 1 : -1) * gap * Math.ceil(k / 2), 0]);
  }
  return out.slice(1);
}

/** Chebyshev distance to the nearest cell that is not floor or doorway (capped at `max`); 0 = a wall right beside it. */
export function wallDistance(plan: Pick<FloorPlan, 'kinds' | 'width' | 'height'>, x: number, y: number, max = 4): number {
  const W = plan.width;
  for (let d = 1; d <= max; d++) {
    for (let dy = -d; dy <= d; dy++) {
      for (let dx = -d; dx <= d; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= plan.height) return d - 1;
        const k = plan.kinds[yy * W + xx];
        if (k !== CellKind.Floor && k !== CellKind.Door) return d - 1;
      }
    }
  }
  return max;
}

/** 0..1 how far a point lies from a room centre, in half-extents (1 = at the bounding box edge). */
export function centreness(b: { x0: number; y0: number; x1: number; y1: number }, x: number, y: number): number {
  const hx = Math.max(1, (b.x1 - b.x0 + 1) / 2);
  const hy = Math.max(1, (b.y1 - b.y0 + 1) / 2);
  const dx = (x - (b.x0 + b.x1 + 1) / 2) / hx;
  const dy = (y - (b.y0 + b.y1 + 1) / 2) / hy;
  return Math.min(1, Math.max(Math.abs(dx), Math.abs(dy)));
}

/** Whether a point is in the kept-clear middle of a big room. */
export function inClearCentre(b: { x0: number; y0: number; x1: number; y1: number }, floorCells: number, x: number, y: number): boolean {
  return floorCells >= COMPOSITION.bigRoom && centreness(b, x, y) < COMPOSITION.centreShare;
}

/** Positive when the point is toward the far (north-west) side of the room, negative toward the camera-facing (south-east) side. */
export function farBias(b: { x0: number; y0: number; x1: number; y1: number }, x: number, y: number): number {
  const hx = Math.max(1, (b.x1 - b.x0 + 1) / 2);
  const hy = Math.max(1, (b.y1 - b.y0 + 1) / 2);
  return (-(x - (b.x0 + b.x1 + 1) / 2) / hx - (y - (b.y0 + b.y1 + 1) / 2) / hy) / 2;
}

/**
 * Anchor appeal of a spot: wall runs and corners score, open floor does not. `wd` is `wallDistance`, `corner` the number of
 * wall-or-edge sides among the four neighbours.
 */
export function anchorScore(wd: number, corner: number): number {
  const wall = wd === 0 ? 2 : wd === 1 ? 0.6 : -0.8 * (wd - 1);
  return wall + (corner >= 2 ? 1.2 : 0);
}

/** Visual weight per room quadrant; `bonus` favours the lightest one for the next group. */
export class Balance {
  private readonly q = [0, 0, 0, 0];
  constructor(private readonly b: { x0: number; y0: number; x1: number; y1: number }) {}
  private quad(x: number, y: number): number {
    return (x >= (this.b.x0 + this.b.x1 + 1) / 2 ? 1 : 0) + (y >= (this.b.y0 + this.b.y1 + 1) / 2 ? 2 : 0);
  }
  add(x: number, y: number, w: number): void {
    this.q[this.quad(x, y)] = (this.q[this.quad(x, y)] as number) + w;
  }
  /** Weight in the quadrant of a point. */
  at(x: number, y: number): number {
    return this.q[this.quad(x, y)] as number;
  }
  total(): number {
    return this.q.reduce((a, b) => a + b, 0);
  }
  /** Positive where the room is lighter than average, negative where it is heavy (scaled so ~1 is a whole group off). */
  bonus(x: number, y: number): number {
    return (this.total() / 4 - this.at(x, y)) / 2.5;
  }
  /** Spread of the four quadrants: max minus min (0 = perfectly even). */
  spread(): number {
    return Math.max(...this.q) - Math.min(...this.q);
  }
  weights(): number[] {
    return this.q.slice();
  }
}

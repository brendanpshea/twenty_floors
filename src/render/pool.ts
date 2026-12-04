import { hash2 } from './util';

/**
 * Merged hazard pools: one organic outline for a whole patch of touching cells (green slime, the open water of broken ice) instead of one
 * blob per cell. Pure maths, no three.js: a smooth-union signed-distance field over rounded cell squares, plus a little seeded value noise,
 * sampled on a fine grid and traced with marching squares into a smooth closed contour. All coordinates are in CELL units on the floor plane
 * (a cell (x, y) covers [x, x+1] x [y, y+1]); `y` is the floor's z axis.
 */

export interface Pt {
  x: number;
  y: number;
}

export interface PoolOptions {
  /** Pull the outline in by this much (cells); the glossy highlight and the bubble area use it. */
  inset?: number;
}

const STEP = 1 / 10;
const CORNER = 0.38;
const SMOOTH = 0.25;
const NOISE = 0.04;
const ISO = 0.02;

function vnoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function smin(a: number, b: number): number {
  const h = Math.max(SMOOTH - Math.abs(a - b), 0) / SMOOTH;
  return Math.min(a, b) - (h * h * SMOOTH) / 4;
}

/** The field: negative inside the pool. */
function field(cells: readonly Pt[], x: number, y: number, seed: number): number {
  const half = 0.5 - CORNER;
  let d = Infinity;
  for (const c of cells) {
    const qx = Math.abs(x - (c.x + 0.5)) - half;
    const qy = Math.abs(y - (c.y + 0.5)) - half;
    const sd = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - CORNER;
    d = d === Infinity ? sd : smin(d, sd);
  }
  const n = (vnoise(x * 2.7, y * 2.7, seed) - 0.5) * 1.4 + (vnoise(x * 6.1, y * 6.1, seed + 5) - 0.5) * 0.6;
  return d - n * NOISE;
}

export function polygonArea(p: readonly Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length] as Pt;
    const r = p[i] as Pt;
    a += r.x * q.y - q.x * r.y;
  }
  return a / 2;
}

export function pointInPolygon(p: readonly Pt[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i] as Pt;
    const b = p[j] as Pt;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function chaikin(p: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i] as Pt;
    const b = p[(i + 1) % p.length] as Pt;
    out.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
  }
  return out;
}

/**
 * The closed outline (no repeated end point) of the pool over `cells`: smooth, slightly irregular, and within about 0.1 cell of the union of the
 * cells. The same cells and seed always give the same outline.
 */
export function buildPoolContour(cells: readonly Pt[], seed: number, opts: PoolOptions = {}): Pt[] {
  if (cells.length === 0) return [];
  const iso = ISO - (opts.inset ?? 0);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const c of cells) {
    x0 = Math.min(x0, c.x);
    y0 = Math.min(y0, c.y);
    x1 = Math.max(x1, c.x + 1);
    y1 = Math.max(y1, c.y + 1);
  }
  x0 -= 0.2;
  y0 -= 0.2;
  const nx = Math.ceil((x1 + 0.2 - x0) / STEP) + 1;
  const ny = Math.ceil((y1 + 0.2 - y0) / STEP) + 1;
  const v = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) v[j * nx + i] = field(cells, x0 + i * STEP, y0 + j * STEP, seed) - iso;

  // Marching squares: every grid edge crossed by the contour is a point; each square joins its two (or four) crossings into segments.
  const pts = new Map<number, Pt>();
  const link = new Map<number, number[]>();
  const hKey = (i: number, j: number): number => (j * nx + i) * 2;
  const vKey = (i: number, j: number): number => (j * nx + i) * 2 + 1;
  const crossing = (key: number, i: number, j: number, di: number, dj: number): number => {
    if (!pts.has(key)) {
      const a = v[j * nx + i] as number;
      const b = v[(j + dj) * nx + i + di] as number;
      const t = a / (a - b);
      pts.set(key, { x: x0 + (i + di * t) * STEP, y: y0 + (j + dj * t) * STEP });
    }
    return key;
  };
  const add = (a: number, list: number[] | undefined, b: number): number[] => {
    const l = list ?? [];
    l.push(b);
    link.set(a, l);
    return l;
  };
  const join = (a: number, b: number): void => {
    add(a, link.get(a), b);
    add(b, link.get(b), a);
  };
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = (v[j * nx + i] as number) < 0;
      const b = (v[j * nx + i + 1] as number) < 0;
      const c = (v[(j + 1) * nx + i + 1] as number) < 0;
      const d = (v[(j + 1) * nx + i] as number) < 0;
      const code = (a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0) | (d ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const top = (): number => crossing(hKey(i, j), i, j, 1, 0);
      const bottom = (): number => crossing(hKey(i, j + 1), i, j + 1, 1, 0);
      const left = (): number => crossing(vKey(i, j), i, j, 0, 1);
      const right = (): number => crossing(vKey(i + 1, j), i + 1, j, 0, 1);
      switch (code) {
        case 1: case 14: join(top(), left()); break;
        case 2: case 13: join(top(), right()); break;
        case 3: case 12: join(left(), right()); break;
        case 4: case 11: join(right(), bottom()); break;
        case 6: case 9: join(top(), bottom()); break;
        case 7: case 8: join(left(), bottom()); break;
        case 5: join(top(), right()); join(left(), bottom()); break;
        default: join(top(), left()); join(right(), bottom()); break;
      }
    }
  }
  // Chain the segments into loops and keep the biggest.
  const seen = new Set<number>();
  let best: Pt[] = [];
  let bestArea = 0;
  for (const start of link.keys()) {
    if (seen.has(start)) continue;
    const loop: Pt[] = [];
    let prev = -1;
    let cur = start;
    for (;;) {
      seen.add(cur);
      loop.push(pts.get(cur) as Pt);
      const nb = link.get(cur) as number[];
      const next = nb[0] !== prev ? (nb[0] as number) : (nb[1] as number);
      prev = cur;
      cur = next;
      if (cur === start || seen.has(cur)) break;
    }
    const area = Math.abs(polygonArea(loop));
    if (loop.length >= 3 && area > bestArea) {
      best = loop;
      bestArea = area;
    }
  }
  return chaikin(best);
}

/** A strip of `width` cells running inward along a contour: an (outer, inner) point pair per contour point, and triangle indices. */
export function contourRibbon(contour: readonly Pt[], width: number): { points: Pt[]; index: number[] } {
  const n = contour.length;
  const sign = polygonArea(contour) >= 0 ? 1 : -1;
  const points: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = contour[(i + n - 1) % n] as Pt;
    const b = contour[(i + 1) % n] as Pt;
    const p = contour[i] as Pt;
    let tx = b.x - a.x;
    let ty = b.y - a.y;
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;
    // For a counter-clockwise loop (positive area) the inward normal is the tangent turned left.
    const ix = -ty * sign;
    const iy = tx * sign;
    points.push({ x: p.x, y: p.y }, { x: p.x + ix * width, y: p.y + iy * width });
  }
  const index: number[] = [];
  for (let i = 0; i < n; i++) {
    const k = ((i + 1) % n) * 2;
    index.push(i * 2, i * 2 + 1, k, k, i * 2 + 1, k + 1);
  }
  return { points, index };
}

/** Up to `n` deterministic spots well inside the pool (inside the contour pulled in by `margin`), at least `gap` apart. */
export function poolSpots(cells: readonly Pt[], seed: number, n: number, margin = 0.18, gap = 0.3): Pt[] {
  const inner = buildPoolContour(cells, seed, { inset: margin });
  if (inner.length < 3) return [];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of inner) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  const out: Pt[] = [];
  for (let t = 0; t < n * 30 && out.length < n; t++) {
    const x = x0 + hash2(seed, t, 91) * (x1 - x0);
    const y = y0 + hash2(seed, t, 92) * (y1 - y0);
    if (!pointInPolygon(inner, x, y)) continue;
    if (out.some((o) => Math.hypot(o.x - x, o.y - y) < gap)) continue;
    out.push({ x, y });
  }
  return out;
}

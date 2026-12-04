/**
 * Generated surfaces, the pure half (no three.js, no DOM): the tile generators (flagstone, brick, rock, bare earth) and the per-floor
 * material mask. The parameter table per theme is in surfaceSets.ts; src/render/surfaces.ts turns tiles into textures and a shader patch.
 *
 * A theme gets surfaces by having a row in SURFACE_SETS; everything below is data driven from that row.
 *
 * Tiles are arrays of RGBA bytes, `res` x `res`, seamless on both axes (every noise is periodic, every cell layout wraps):
 *  - albedo: RGB = a MULTIPLIER on the vertex colour (the palette, baked light and wear are already there), stored / ALBEDO_SCALE;
 *    A = roughness (spare for a later specular term; the Lambert surface does not read it).
 *  - normal: R, G = surface slope along the tile's u and v (stored as 0.5 + 0.5 * slope / SLOPE_RANGE), B = cavity (1 open,
 *    0 deep crevice: mortar, cracks, pits; used for moss and dirt), A = height.
 *
 * Seams between tiles: the shader picks a variant per tile in world space with no rotation, so neighbouring tiles of different
 * variants must meet cleanly. The cell layout (stones, joints, per-stone tone) and the large noises are therefore shared by every
 * variant of a set; what differs between variants (cracks, pits) fades out towards the tile border.
 * Deterministic per (set seed, variant). The layout is built once per set and tier; each variant then costs a few operations a pixel.
 */
import type { FloorPlan, QualityLevel, ThemeId } from '../core/types';
import { CellKind } from '../core/types';
import type { ResolvedWear, WearFields } from './floorWear';
import { sampleField } from './floorWear';
import { SURFACE_SETS } from './surfaceSets';
import { CELL, clamp } from './util';

/** Albedo bytes are the multiplier divided by this (so a multiplier up to 1.25 fits). */
export const ALBEDO_SCALE = 1.25;
/** Normal bytes encode slopes in [-SLOPE_RANGE, SLOPE_RANGE]. */
export const SLOPE_RANGE = 3;
/** World size (units) of one floor tile (two cells: the stone pattern is continuous across the cell edge inside it) and one wall tile. */
export const FLOOR_TILE_WORLD = CELL * 2;
export const WALL_TILE_WORLD = 3.2;

export interface Tile {
  res: number;
  albedo: Uint8Array;
  /** Empty when the tier has no normals. */
  normal: Uint8Array;
}

/**
 * How a tile is cut up:
 *  - voronoi: irregular stones (flagstone, natural rock, clods); `cells` = [across, down] feature points per tile
 *  - grid: rectangles, odd rows offset by `stagger` (square tiles, running-bond brick); `cells` = [columns, rows]
 *  - courses: staggered courses of blocks of uneven width (dressed masonry); `course` and `blocks` apply
 *  - none: one surface (grass, mud, packed earth): only the noises show
 */
export type TileLayout = 'voronoi' | 'grid' | 'courses' | 'none';

export interface TileStyle {
  layout: TileLayout;
  cells: [number, number];
  /** Voronoi: how far feature points wander from their lattice cell centre (0 regular .. 1 wild). */
  jitter: number;
  /** Grid: 0.5 = running bond, 0 = stacked. */
  stagger: number;
  /** Courses: height (world units; the tile holds round(WALL_TILE_WORLD / course) courses) and blocks per course across a tile. */
  course: number;
  blocks: [number, number];
  /** Half width of the joint, world units, and how softly it fades (0.012 crisp mortar, 0.04 a worn crevice). */
  mortar: number;
  soft: number;
  /** Edge chipping amplitude (world units). */
  chip: number;
  /** Per-stone tone spread (0.1 = +-10%) and warm/cool hue spread. */
  toneVar: number;
  hueVar: number;
  /** Mottling across the surface, peak to peak (0.2 = +-10%). */
  mottle: number;
  /** Joint brightness relative to a stone. */
  mortarTone: number;
  /** Hairline cracks per tile, [min, max] (not for courses, which use `crackChance`). */
  cracks: [number, number];
  /** Courses: chance that a block is cracked. */
  crackChance: number;
  /** Depth of the bump (world units) for the normal map. */
  depth: number;
  /** Surface pitting amplitude 0..1. */
  pit: number;
  /** Overall albedo multiplier: below 1 for pale themes, so warm lights do not clip to white. */
  albedo: number;
}

export interface SurfaceGrade {
  /** 1 = unchanged. */
  saturation: number;
  /** Subtracted before rescaling: crushes the darkest tones (0.014 is subtle). */
  blackPoint: number;
  /** Multiplier on the darkest tones (cool shadows); fades out towards the highlights. */
  shadowTint: [number, number, number];
  /** 0 = none: blend towards a smoothstep S-curve. */
  contrast: number;
  /** renderer.toneMappingExposure for this theme. */
  exposure: number;
  /** Lit surfaces roll off above this luminance (0 = off) keeping their hue, so a warm or cold light never clips a pale floor to white. */
  knee: number;
}

export interface SurfaceSet {
  seed: number;
  floor: TileStyle;
  /** Null: no wall surface (foliage walls keep their vertex colours). */
  wall: TileStyle | null;
  /** Extra darkening where the floor meets a wall (the bake's corner term; 0 = none). */
  cavity: number;
  /** Strength multipliers for the mask layers (damp / wear / soot / grime / dust). */
  mask: { damp: number; wear: number; soot: number; grime: number; dust: number; grimeWidth: number };
  /** Moss colour (linear multiplier, scaled by the surface's own brightness). */
  moss: [number, number, number];
  grade: SurfaceGrade;
}

export { SURFACE_SETS };
export const surfaceSetFor = (theme: ThemeId): SurfaceSet | undefined => SURFACE_SETS[theme];

export interface SurfaceTier {
  /** Tile resolution (px). */
  res: number;
  floorVariants: number;
  wallVariants: number;
  /** Normal map and lit relief. */
  normals: boolean;
  /** The per-floor material mask (damp, wear, soot, grime, dust). */
  mask: boolean;
  /** Instanced rubble and bone chips along the walls. */
  rubble: boolean;
}

/** The tunables: `enabled` is the master switch (`?surfaces=0` in the preview), the rest is per quality tier. */
export const SURFACE_TUNING: {
  enabled: boolean;
  grade: boolean;
  normalStrength: number;
  /** Theme texture sets kept (generated once and shared by floors; the least recently used is freed beyond this). */
  cacheSets: number;
  tiers: Record<QualityLevel, SurfaceTier>;
} = {
  enabled: true,
  grade: true,
  normalStrength: 1,
  cacheSets: 2,
  tiers: {
    low: { res: 128, floorVariants: 3, wallVariants: 2, normals: false, mask: false, rubble: false },
    medium: { res: 256, floorVariants: 4, wallVariants: 2, normals: true, mask: true, rubble: false },
    high: { res: 512, floorVariants: 4, wallVariants: 2, normals: true, mask: true, rubble: true },
  },
};

/** Whether this theme at this tier gets generated surfaces. */
export function surfacesFor(theme: ThemeId, tier: QualityLevel): { set: SurfaceSet; tier: SurfaceTier } | null {
  const set = SURFACE_SETS[theme];
  if (!SURFACE_TUNING.enabled || !set) return null;
  return { set, tier: SURFACE_TUNING.tiers[tier] };
}

// ---- small tools ---------------------------------------------------------------------------------------------------

/** mulberry32 */
export function rng32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mixSeed = (a: number, b: number): number => (Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35)) >>> 0;

const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Periodic value noise: P x P lattice that wraps, sampled at (x, y) in [0, 1) tile units. */
class TNoise {
  private readonly t: Float32Array;
  constructor(
    seed: number,
    private readonly P: number,
  ) {
    const r = rng32(seed);
    this.t = new Float32Array(P * P);
    for (let i = 0; i < this.t.length; i++) this.t[i] = r();
  }
  at(x: number, y: number): number {
    const P = this.P;
    const fx = x * P;
    const fy = y * P;
    const xi = Math.floor(fx);
    const yi = Math.floor(fy);
    const tx = fx - xi;
    const ty = fy - yi;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const x0 = ((xi % P) + P) % P;
    const y0 = ((yi % P) + P) % P;
    const x1 = (x0 + 1) % P;
    const y1 = (y0 + 1) % P;
    const t = this.t;
    const a = t[y0 * P + x0]!;
    const b = t[y0 * P + x1]!;
    const c = t[y1 * P + x0]!;
    const d = t[y1 * P + x1]!;
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
}

/** Periodic fractal noise in [0, 1]. */
class Fbm {
  private readonly n: TNoise[];
  constructor(seed: number, base: number, octaves: number) {
    this.n = [];
    for (let o = 0; o < octaves; o++) this.n.push(new TNoise(mixSeed(seed, o), base << o));
  }
  at(x: number, y: number): number {
    let a = 0;
    let amp = 0.5;
    let norm = 0;
    for (const n of this.n) {
      a += n.at(x, y) * amp;
      norm += amp;
      amp *= 0.5;
    }
    return a / norm;
  }
}

const enc = (v: number): number => clamp(Math.round(v * 255), 0, 255);

/** Slope bytes from a height field (periodic central differences). `depth` is the full height range in world units. */
function packNormals(h: Float32Array, cav: Float32Array, res: number, depth: number, tileWorld: number, rough: Float32Array, tile: Tile): void {
  const px = tileWorld / res;
  const k = depth / (2 * px);
  const nrm = tile.normal;
  for (let y = 0; y < res; y++) {
    const ym = ((y - 1 + res) % res) * res;
    const yp = ((y + 1) % res) * res;
    for (let x = 0; x < res; x++) {
      const xm = (x - 1 + res) % res;
      const xp = (x + 1) % res;
      const sx = -(h[y * res + xp]! - h[y * res + xm]!) * k;
      const sy = -(h[yp + x]! - h[ym + x]!) * k;
      const o = (y * res + x) * 4;
      nrm[o] = enc(0.5 + (0.5 * sx) / SLOPE_RANGE);
      nrm[o + 1] = enc(0.5 + (0.5 * sy) / SLOPE_RANGE);
      nrm[o + 2] = enc(cav[y * res + x]!);
      nrm[o + 3] = enc(h[y * res + x]!);
      tile.albedo[o + 3] = enc(rough[y * res + x]!);
    }
  }
}

/** Stamps a soft one pixel wide line (wrapping at the tile edge) into `cr`, value 1 on the line. */
function stampLine(cr: Float32Array, res: number, x0: number, y0: number, x1: number, y1: number, rad: number): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(len * 1.5));
  const r = Math.ceil(rad);
  for (let s = 0; s <= steps; s++) {
    const px = x0 + ((x1 - x0) * s) / steps;
    const py = y0 + ((y1 - y0) * s) / steps;
    const ix = Math.round(px);
    const iy = Math.round(py);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const w = 1 - Math.hypot(px - (ix + dx), py - (iy + dy)) / (rad + 0.6);
        if (w <= 0) continue;
        const X = (((ix + dx) % res) + res) % res;
        const Y = (((iy + dy) % res) + res) % res;
        const i = Y * res + X;
        if (w > cr[i]!) cr[i] = w;
      }
    }
  }
}

/** A wandering crack from (x, y) in pixels, `n` segments of about `seg` px, tapering by shrinking the stamp radius. */
function stampCrack(cr: Float32Array, res: number, r: () => number, x: number, y: number, ang: number, n: number, seg: number, rad: number, forks: number): void {
  let px = x;
  let py = y;
  for (let i = 0; i < n; i++) {
    ang += (r() - 0.5) * (r() < 0.2 ? 1.5 : 0.7);
    const l = seg * (0.6 + 0.8 * r());
    const nx = px + Math.cos(ang) * l;
    const ny = py + Math.sin(ang) * l;
    stampLine(cr, res, px, py, nx, ny, Math.max(0.5, rad * (1 - i / (n + 1))));
    if (forks > 0 && i > 0 && r() < 0.3) {
      forks--;
      stampCrack(cr, res, r, nx, ny, ang + (r() < 0.5 ? 1 : -1) * (0.5 + 0.6 * r()), Math.max(2, Math.floor((n - i) * 0.5)), seg, rad * 0.7, 0);
    }
    px = nx;
    py = ny;
  }
}

// ---- cell layouts --------------------------------------------------------------------------------------------------

/** One cut of a tile into stones: which stone each pixel is in, how far (world units) from its edge, per-stone character. */
interface Layout {
  id: Int32Array;
  edge: Float32Array;
  /** Per-pixel tilt of the face (courses only). */
  tilt: Float32Array | null;
  tone: Float32Array;
  hue: Float32Array;
  dome: Float32Array;
  lift: Float32Array;
  /** Courses: centre (tile units) and width of every block that does not wrap the tile edge, where a crack may start. */
  crackSpots: { u: number; v: number; w: number }[];
}

function newLayout(res: number, ids: number, r: () => number, S: TileStyle, tilt: boolean): Layout {
  const L: Layout = {
    id: new Int32Array(res * res),
    edge: new Float32Array(res * res).fill(9),
    tilt: tilt ? new Float32Array(res * res) : null,
    tone: new Float32Array(ids),
    hue: new Float32Array(ids),
    dome: new Float32Array(ids),
    lift: new Float32Array(ids),
    crackSpots: [],
  };
  for (let i = 0; i < ids; i++) {
    L.tone[i] = 1 + (r() - 0.5) * 2 * S.toneVar;
    L.hue[i] = (r() - 0.5) * 2 * S.hueVar;
    L.dome[i] = 0.5 + 0.5 * r();
    L.lift[i] = (r() - 0.5) * 0.25;
  }
  return L;
}

/** Irregular Voronoi stones on a wrapped lattice of jittered feature points. */
function voronoiLayout(S: TileStyle, res: number, tileWorld: number, seed: number): Layout {
  const [Gx, Gy] = S.cells;
  const r = rng32(seed);
  const L = newLayout(res, Gx * Gy, r, S, false);
  const px = new Float32Array(Gx * Gy);
  const py = new Float32Array(Gx * Gy);
  const wob = 0.4 * S.jitter;
  for (let gy = 0; gy < Gy; gy++) {
    for (let gx = 0; gx < Gx; gx++) {
      px[gy * Gx + gx] = (gx + 0.5 + (r() - 0.5) * 2 * wob) / Gx;
      py[gy * Gx + gx] = (gy + 0.5 + (r() - 0.5) * 2 * wob) / Gy;
    }
  }
  const cx = new Float64Array(9);
  const cy = new Float64Array(9);
  const ci = new Int32Array(9);
  for (let y = 0; y < res; y++) {
    const qy = (y + 0.5) / res;
    const gyc = Math.floor(qy * Gy);
    for (let x = 0; x < res; x++) {
      const qx = (x + 0.5) / res;
      const gxc = Math.floor(qx * Gx);
      let best = 1e9;
      let bi = 0;
      let bx = 0;
      let by = 0;
      let n9 = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const gx = gxc + ox;
          const gy = gyc + oy;
          const i = (((gy % Gy) + Gy) % Gy) * Gx + (((gx % Gx) + Gx) % Gx);
          const fx = px[i]! + Math.floor(gx / Gx);
          const fy = py[i]! + Math.floor(gy / Gy);
          cx[n9] = fx;
          cy[n9] = fy;
          ci[n9] = i;
          n9++;
          const d = (fx - qx) * (fx - qx) + (fy - qy) * (fy - qy);
          if (d < best) {
            best = d;
            bi = n9 - 1;
            bx = fx;
            by = fy;
          }
        }
      }
      // Distance to the nearest bisector: how far inside its stone the pixel is.
      let ed = 1e9;
      for (let k = 0; k < 9; k++) {
        if (k === bi) continue;
        const dx = cx[k]! - bx;
        const dy = cy[k]! - by;
        const l = Math.sqrt(dx * dx + dy * dy) || 1;
        const d = ((cx[k]! - qx) * (cx[k]! - qx) + (cy[k]! - qy) * (cy[k]! - qy) - best) / (2 * l);
        if (d < ed) ed = d;
      }
      const o = y * res + x;
      L.id[o] = ci[bi]!;
      L.edge[o] = ed * tileWorld;
    }
  }
  return L;
}

/** Rectangles: `cols` x `rows`, odd rows shifted by `stagger` of a column (rows are made even when staggered, so the tile wraps). */
function gridLayout(S: TileStyle, res: number, tileWorld: number, seed: number): Layout {
  const cols = S.cells[0];
  const rows = S.stagger > 0 && S.cells[1] % 2 ? S.cells[1] + 1 : S.cells[1];
  const L = newLayout(res, cols * rows, rng32(seed), S, false);
  for (let y = 0; y < res; y++) {
    const fv = ((y + 0.5) / res) * rows;
    const row = Math.floor(fv);
    const dV = Math.min(fv - row, row + 1 - fv) * (tileWorld / rows);
    const shift = row % 2 ? S.stagger : 0;
    for (let x = 0; x < res; x++) {
      const fu = ((x + 0.5) / res) * cols - shift;
      const cf = Math.floor(fu);
      const col = ((cf % cols) + cols) % cols;
      const dU = Math.min(fu - cf, cf + 1 - fu) * (tileWorld / cols);
      const o = y * res + x;
      L.id[o] = row * cols + col;
      L.edge[o] = Math.min(dU, dV);
    }
  }
  return L;
}

/** Staggered courses of blocks of uneven width, each block tilted a little (chiselled, not machined). */
function coursesLayout(S: TileStyle, res: number, tileWorld: number, seed: number): Layout {
  const r = rng32(seed);
  const courses = Math.max(2, Math.round(tileWorld / S.course));
  const starts: number[][] = [];
  const base: number[] = [];
  let ids = 0;
  for (let c = 0; c < courses; c++) {
    const n = S.blocks[0] + Math.floor(r() * (S.blocks[1] - S.blocks[0] + 1));
    const widths: number[] = [];
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const w = 0.7 + 0.6 * r();
      widths.push(w);
      sum += w;
    }
    // A random offset staggers the joints course to course (and wraps, so the tile repeats).
    const off = r();
    const st: number[] = [];
    let acc = 0;
    for (let i = 0; i < n; i++) {
      st.push((off + acc / sum) % 1);
      acc += widths[i]!;
    }
    st.sort((a, b) => a - b);
    starts.push(st);
    base.push(ids);
    ids += n;
  }
  const L = newLayout(res, ids, r, S, true);
  const tiltU = Array.from({ length: ids }, () => (r() - 0.5) * 0.5);
  const tiltV = Array.from({ length: ids }, () => (r() - 0.5) * 0.5);
  for (let c = 0; c < courses; c++) {
    const st = starts[c]!;
    for (let b = 0; b < st.length; b++) {
      const u1 = b + 1 < st.length ? st[b + 1]! : st[0]! + 1;
      if (u1 <= 1 && st[b]! >= 0.12 && u1 <= 0.88) L.crackSpots.push({ u: (st[b]! + u1) / 2, v: (c + 0.5) / courses, w: u1 - st[b]! });
    }
  }
  for (let y = 0; y < res; y++) {
    const v = (y + 0.5) / res;
    const cf = v * courses;
    const c = Math.min(courses - 1, Math.floor(cf));
    const fv = cf - c;
    const dV = Math.min(fv, 1 - fv) * (1 / courses) * tileWorld;
    const st = starts[c]!;
    for (let x = 0; x < res; x++) {
      const u = (x + 0.5) / res;
      let b = st.length - 1;
      for (let k = 0; k < st.length; k++) if (st[k]! <= u) b = k;
      else break;
      const s0 = st[b]!;
      const s1 = b + 1 < st.length ? st[b + 1]! : st[0]! + 1;
      const uu = u >= s0 ? u : u + 1;
      const o = y * res + x;
      const id = base[c]! + b;
      L.id[o] = id;
      L.edge[o] = Math.min(Math.min(uu - s0, s1 - uu) * tileWorld, dV);
      const fu = (uu - s0) / (s1 - s0) - 0.5;
      L.tilt![o] = (fu * tiltU[id]! + (fv - 0.5) * tiltV[id]!) * 0.3;
    }
  }
  return L;
}

function layoutFor(S: TileStyle, res: number, tileWorld: number, seed: number): Layout {
  if (S.layout === 'voronoi') return voronoiLayout(S, res, tileWorld, seed);
  if (S.layout === 'grid') return gridLayout(S, res, tileWorld, seed);
  if (S.layout === 'courses') return coursesLayout(S, res, tileWorld, seed);
  return newLayout(res, 1, rng32(seed), { ...S, toneVar: 0, hueVar: 0 }, false);
}

// ---- the shared tile builder ---------------------------------------------------------------------------------------

/** What every variant of a set shares at one resolution: the layout and the noise terms that must not change across a tile edge. */
interface TileBase {
  S: TileStyle;
  res: number;
  tileWorld: number;
  seed: number;
  layout: Layout;
  stone: Float32Array;
  bevel: Float32Array;
  mott: Float32Array;
  pit: Float32Array;
  /** 0 at the tile border, 1 from WINDOW inside: variant-only detail is multiplied by this. */
  win: Float32Array;
}

const WINDOW = 0.07;
const PIT_BASE = 28;

function tileBase(S: TileStyle, seed: number, res: number, tileWorld: number, wall: boolean): TileBase {
  const layout = layoutFor(S, res, tileWorld, seed);
  const nMot = new Fbm(mixSeed(seed, 1), 4, 3);
  const nChip = new Fbm(mixSeed(seed, 2), 16, 2);
  const nPit = new Fbm(mixSeed(seed, 3), PIT_BASE, 2);
  const n = res * res;
  const stone = new Float32Array(n);
  const bevel = new Float32Array(n);
  const mott = new Float32Array(n);
  const pit = new Float32Array(n);
  const win = new Float32Array(n);
  const hasJoint = S.layout !== 'none';
  const bev = wall ? 0.05 : 0.09;
  for (let y = 0; y < res; y++) {
    const v = (y + 0.5) / res;
    for (let x = 0; x < res; x++) {
      const u = (x + 0.5) / res;
      const o = y * res + x;
      const chip = (nChip.at(u, v) - 0.5) * 2 * S.chip + (nMot.at(u, v) - 0.5) * S.chip;
      const d = hasJoint ? layout.edge[o]! + chip : 9;
      stone[o] = smooth(S.mortar, S.mortar + S.soft, d);
      bevel[o] = smooth(S.mortar, S.mortar + bev + S.soft, d);
      mott[o] = 1 + (nMot.at(u, v) - 0.5) * S.mottle;
      pit[o] = nPit.at(u, v);
      win[o] = smooth(0, WINDOW, Math.min(u, 1 - u, v, 1 - v));
    }
  }
  return { S, res, tileWorld, seed, layout, stone, bevel, mott, pit, win };
}

/** One variant: cracks, pits and the colour and height fields, as an albedo/normal tile. */
function shadeTile(B: TileBase, variant: number, withNormal: boolean, wall: boolean): Tile {
  const { S, res, layout: L, stone, bevel, win } = B;
  const vseed = mixSeed(B.seed, 500 + variant);
  const r = rng32(vseed);
  const nPitV = new Fbm(mixSeed(vseed, 3), PIT_BASE, 2);
  const n = res * res;
  const cr = new Float32Array(n);
  const crackRad = Math.max(0.8, res / 420);
  if (S.layout === 'courses') {
    // A few blocks, well inside the tile (the layout is shared by variants, so a crack at the edge would show a seam).
    const courses = Math.max(2, Math.round(B.tileWorld / S.course));
    for (const spot of L.crackSpots) {
      if (r() >= S.crackChance) continue;
      const dir = r() < 0.5 ? 1 : -1;
      stampCrack(cr, res, r, (spot.u - dir * spot.w * 0.35) * res, (spot.v - 0.3 / courses) * res, Math.PI / 2 + dir * 0.35, 5 + Math.floor(r() * 4), (res / courses) * 0.18, crackRad, r() < 0.5 ? 1 : 0);
    }
  } else {
    const nCracks = S.cracks[0] + Math.floor(r() * (S.cracks[1] - S.cracks[0] + 1));
    for (let c = 0; c < nCracks; c++) {
      stampCrack(cr, res, r, res * (0.15 + 0.7 * r()), res * (0.15 + 0.7 * r()), r() * Math.PI * 2, 5 + Math.floor(r() * 9), res * (0.035 + 0.04 * r()), crackRad, r() < 0.4 ? 1 : 0);
    }
  }
  const h = new Float32Array(n);
  const cav = new Float32Array(n);
  const rough = new Float32Array(n);
  const albedo = new Uint8Array(n * 4);
  const domeAmp = wall ? 0.12 : 0.18;
  const pitH = wall ? 0.16 : 0.12;
  const pitTone = wall ? 0.18 : 0.14;
  const gain = S.albedo / ALBEDO_SCALE;
  for (let y = 0; y < res; y++) {
    const v = (y + 0.5) / res;
    for (let x = 0; x < res; x++) {
      const o = y * res + x;
      const w = win[o]!;
      const id = L.id[o]!;
      const st = stone[o]!;
      const bv = bevel[o]!;
      const pit = B.pit[o]! + (nPitV.at((x + 0.5) / res, v) - B.pit[o]!) * w;
      const cc = Math.min(1, cr[o]! * w);
      // Height: joint low, stone with a rounded rim and a gentle dome (or tilt), pits and cracks cut in.
      const low = 0.12 + (pit - 0.5) * 0.08;
      let ht = wall ? 0.62 + (L.tilt ? L.tilt[o]! : 0) + domeAmp * bv + (pit - 0.5) * pitH * S.pit : (0.62 + L.lift[id]! + domeAmp * L.dome[id]! * bv + (pit - 0.5) * pitH * S.pit) * (st > 0.5 ? 0.6 + 0.4 * bv : 0);
      if (!wall && st <= 0.5) ht = low;
      ht = ht * st + low * (1 - st);
      ht -= cc * 0.35 * st;
      h[o] = clamp(ht, 0, 1);
      // Albedo multiplier.
      let t = L.tone[id]! * B.mott[o]! * (1 + (pit - 0.5) * pitTone * S.pit);
      t *= 1 + 0.07 * (1 - bv) * st;
      const hh = L.hue[id]! * 0.045;
      const mt = S.mortarTone * (0.85 + 0.3 * pit);
      const k = (1 - 0.62 * cc) * gain;
      const a = o * 4;
      albedo[a] = enc((t * (1 + hh) * st + mt * 1.04 * (1 - st)) * k);
      albedo[a + 1] = enc((t * st + mt * (1 - st)) * k);
      albedo[a + 2] = enc((t * (1 - hh) * st + mt * 0.98 * (1 - st)) * k);
      albedo[a + 3] = 255;
      // Cavity: 1 open, dark in the joints and cracks, a little in the pits.
      cav[o] = clamp(st * (0.55 + 0.45 * bv) * (1 - 0.7 * cc) * (1 - 0.35 * Math.max(0, 0.5 - pit) * S.pit), 0, 1);
      rough[o] = st > 0.5 ? 0.85 : 0.95;
    }
  }
  const tile: Tile = { res, albedo, normal: withNormal ? new Uint8Array(n * 4) : new Uint8Array(0) };
  if (withNormal) packNormals(h, cav, res, S.depth, B.tileWorld, rough, tile);
  else for (let i = 3; i < albedo.length; i += 4) albedo[i] = 255;
  return tile;
}

const floorBase = (set: SurfaceSet, res: number): TileBase => tileBase(set.floor, mixSeed(set.seed, 1000), res, FLOOR_TILE_WORLD, false);
const wallBase = (set: SurfaceSet, res: number): TileBase => tileBase(set.wall!, mixSeed(set.seed, 2000), res, WALL_TILE_WORLD, true);

/** The floor tile of one variant (builds the shared layout each call; genSurfaceTiles shares it). */
export function genFloorTile(set: SurfaceSet, variant: number, res: number, withNormal: boolean): Tile {
  return shadeTile(floorBase(set, res), variant, withNormal, false);
}

/** The wall tile of one variant. */
export function genWallTile(set: SurfaceSet, variant: number, res: number, withNormal: boolean): Tile {
  return shadeTile(wallBase(set, res), variant, withNormal, true);
}

/** All the tiles a set needs at a tier: floor variants first, then wall variants (none for a set without a wall surface). */
export function genSurfaceTiles(set: SurfaceSet, tier: SurfaceTier): Tile[] {
  const tiles: Tile[] = [];
  const fb = floorBase(set, tier.res);
  for (let i = 0; i < tier.floorVariants; i++) tiles.push(shadeTile(fb, i, tier.normals, false));
  if (set.wall) {
    const wb = wallBase(set, tier.res);
    for (let i = 0; i < tier.wallVariants; i++) tiles.push(shadeTile(wb, i, tier.normals, true));
  }
  return tiles;
}

// ---- the per-floor material mask -----------------------------------------------------------------------------------

/** Texels per cell along each axis. */
export const MASK_TEXELS = 4;

export interface SurfaceMask {
  /** Width and height in texels. */
  w: number;
  h: number;
  /** RGBA bytes: R damp (and moss), G wear (walked lanes), B soot, A dust (> 128) / grime (< 128). */
  data: Uint8Array;
}

/**
 * Dead ends: walkable cells that are leaves of the walkable graph (one open neighbour), pruned a few rounds deep. 1 at the tip,
 * fading to 0 at `depth` cells back. Alcoves and corridor stubs collect dust; rooms never (a room cell has several neighbours).
 */
export function deadEndField(plan: FloorPlan, depth = 5): Float32Array {
  const { width: W, height: H, kinds } = plan;
  const walk = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && (kinds[y * W + x] === CellKind.Floor || kinds[y * W + x] === CellKind.Door);
  const alive = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) alive[i] = walk(i % W, (i / W) | 0) ? 1 : 0;
  const out = new Float32Array(W * H);
  const degree = (i: number): number => {
    const x = i % W;
    const y = (i / W) | 0;
    let d = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < W && ny < H && alive[ny * W + nx]) d++;
    }
    return d;
  };
  for (let round = 0; round < depth; round++) {
    const leaves: number[] = [];
    for (let i = 0; i < W * H; i++) if (alive[i] && degree(i) <= 1) leaves.push(i);
    if (!leaves.length) break;
    for (const i of leaves) {
      alive[i] = 0;
      out[i] = 1 - round / depth;
    }
  }
  // The entrance and exit are never dead ends (the stairs).
  for (const c of [plan.entrance, plan.exit]) out[c.y * W + c.x] = 0;
  return out;
}

/** World distance from (wx, wz) to the nearest solid cell within one cell (a large number if none). */
function wallDistance(plan: FloorPlan, wx: number, wz: number): number {
  const { width: W, height: H, kinds } = plan;
  const cx = Math.floor(wx / CELL);
  const cy = Math.floor(wz / CELL);
  let best = 99;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = cx + dx;
      const y = cy + dy;
      const k = x < 0 || y < 0 || x >= W || y >= H ? CellKind.Void : kinds[y * W + x]!;
      if (k !== CellKind.Wall && k !== CellKind.Void) continue;
      const nx = clamp(wx, x * CELL, (x + 1) * CELL);
      const nz = clamp(wz, y * CELL, (y + 1) * CELL);
      const d = Math.hypot(wx - nx, wz - nz);
      if (d < best) best = d;
    }
  }
  return best;
}

/**
 * The material mask of a floor: ~4 texels per cell, computed from the plan and the wear fields (floorWear.ts):
 *  damp near water, wear along the walked lanes (the shortest paths between doors and stairs), soot round fires, a grime band
 *  where the floor meets a wall, dust in dead ends. Deterministic: a pure function of the plan.
 */
export function computeSurfaceMask(plan: FloorPlan, fields: WearFields, wear: ResolvedWear, set: SurfaceSet): SurfaceMask {
  const W = plan.width;
  const H = plan.height;
  const tw = W * MASK_TEXELS;
  const th = H * MASK_TEXELS;
  const data = new Uint8Array(tw * th * 4);
  const dead = deadEndField(plan);
  const M = set.mask;
  for (let ty = 0; ty < th; ty++) {
    const wz = ((ty + 0.5) / MASK_TEXELS) * CELL;
    for (let tx = 0; tx < tw; tx++) {
      const wx = ((tx + 0.5) / MASK_TEXELS) * CELL;
      const damp = clamp(sampleField(fields.damp, W, H, wx, wz) * wear.damp * M.damp, 0, 1);
      const worn = clamp(sampleField(fields.worn, W, H, wx, wz) * wear.worn * M.wear, 0, 1);
      const soot = clamp(sampleField(fields.soot, W, H, wx, wz) * wear.soot * M.soot, 0, 1);
      const d = wallDistance(plan, wx, wz);
      const grime = (1 - smooth(0, M.grimeWidth * Math.max(0.6, wear.edge), d)) * (1 - 0.55 * worn) * M.grime;
      const dust = clamp(sampleField(dead, W, H, wx, wz) * 1.4, 0, 1) * M.dust;
      const o = (ty * tw + tx) * 4;
      data[o] = enc(damp);
      data[o + 1] = enc(worn);
      data[o + 2] = enc(soot);
      data[o + 3] = enc(0.5 + 0.5 * clamp(dust - clamp(grime, 0, 1), -1, 1));
    }
  }
  return { w: tw, h: th, data };
}

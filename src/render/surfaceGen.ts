/**
 * Generated surfaces, the pure half (no three.js, no DOM): the parameter table per theme, the tile generators (flagstone floor,
 * dressed-stone wall) and the per-floor material mask. src/render/surfaces.ts turns these into textures and a shader patch.
 *
 * Pilot: crypt only (owner-approved, December 2026). A theme gets surfaces by having a row in SURFACE_SETS; everything below is
 * data driven from that row, so more themes are a table entry (plus, for now, one grade: see surfaces.ts).
 *
 * Tiles are arrays of RGBA bytes, `res` x `res`, seamless on both axes (every noise is periodic, every Voronoi wraps):
 *  - albedo: RGB = a MULTIPLIER on the vertex colour (the palette, baked light and wear are already there), stored / ALBEDO_SCALE;
 *    A = roughness (spare for a later specular term; the Lambert surface does not read it).
 *  - normal: R, G = surface slope along the tile's u and v (stored as 0.5 + 0.5 * slope / SLOPE_RANGE), B = cavity (1 open,
 *    0 deep crevice: mortar, cracks, pits; used for moss and dirt), A = height.
 * Deterministic per (set seed, variant). Cost is O(res^2) per tile with a handful of operations per pixel.
 */
import type { FloorPlan, QualityLevel, ThemeId } from '../core/types';
import { CellKind } from '../core/types';
import type { ResolvedWear, WearFields } from './floorWear';
import { sampleField } from './floorWear';
import { CELL, clamp } from './util';

/** Albedo bytes are the multiplier divided by this (so a multiplier up to 1.25 fits). */
export const ALBEDO_SCALE = 1.25;
/** Normal bytes encode slopes in [-SLOPE_RANGE, SLOPE_RANGE]. */
export const SLOPE_RANGE = 3;
/** World size (units) of one floor tile (one cell) and one wall tile. */
export const FLOOR_TILE_WORLD = CELL;
export const WALL_TILE_WORLD = 3.2;

export interface Tile {
  res: number;
  albedo: Uint8Array;
  /** Empty when the tier has no normals. */
  normal: Uint8Array;
}

export interface FloorSurface {
  /** Stones per tile edge, one entry per variant (cycled): few big flags, many small ones. */
  grids: number[];
  /** Half width of the mortar line, world units. */
  mortar: number;
  /** Edge chipping amplitude (world units). */
  chip: number;
  /** Per-stone tone spread (0.1 = +-10%) and warm/cool hue spread. */
  toneVar: number;
  hueVar: number;
  /** Mortar brightness relative to a stone. */
  mortarTone: number;
  /** Hairline cracks per tile, [min, max]. */
  cracks: [number, number];
  /** Depth of the bump (world units) for the normal map. */
  depth: number;
  /** Surface pitting amplitude 0..1. */
  pit: number;
}

export interface WallSurface {
  /** Course height (world units; the tile holds round(WALL_TILE_WORLD / course) courses). */
  course: number;
  /** Blocks per course across one tile, [min, max]. */
  blocks: [number, number];
  mortar: number;
  toneVar: number;
  hueVar: number;
  mortarTone: number;
  /** Chance that a block is cracked (cracks never cross a tile edge). */
  cracked: number;
  depth: number;
  pit: number;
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
}

export interface SurfaceSet {
  seed: number;
  floor: FloorSurface;
  wall: WallSurface;
  /** Extra darkening where the floor meets a wall (the bake's corner term; 0 = none). */
  cavity: number;
  /** Strength multipliers for the mask layers (damp / wear / soot / grime / dust). */
  mask: { damp: number; wear: number; soot: number; grime: number; dust: number; grimeWidth: number };
  /** Moss colour (linear multiplier, scaled by the surface's own brightness). */
  moss: [number, number, number];
  grade: SurfaceGrade;
}

export const SURFACE_SETS: Partial<Record<ThemeId, SurfaceSet>> = {
  crypt: {
    seed: 0x5eed1c,
    floor: { grids: [2, 3, 2, 3, 3, 2, 3, 2], mortar: 0.02, chip: 0.012, toneVar: 0.12, hueVar: 0.7, mortarTone: 0.5, cracks: [1, 3], depth: 0.06, pit: 0.5 },
    wall: { course: 0.4, blocks: [3, 4], mortar: 0.024, toneVar: 0.12, hueVar: 0.8, mortarTone: 0.42, cracked: 0.14, depth: 0.07, pit: 0.6 },
    cavity: 0.22,
    mask: { damp: 1, wear: 1, soot: 1, grime: 1, dust: 1, grimeWidth: 0.6 },
    moss: [0.34, 0.56, 0.3],
    grade: { saturation: 0.86, blackPoint: 0.014, shadowTint: [0.94, 0.995, 1.07], contrast: 0.2, exposure: 1.0 },
  },
};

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
export const SURFACE_TUNING: { enabled: boolean; grade: boolean; normalStrength: number; tiers: Record<QualityLevel, SurfaceTier> } = {
  enabled: true,
  grade: true,
  normalStrength: 1,
  tiers: {
    low: { res: 128, floorVariants: 4, wallVariants: 2, normals: false, mask: false, rubble: false },
    medium: { res: 256, floorVariants: 6, wallVariants: 3, normals: true, mask: true, rubble: false },
    high: { res: 512, floorVariants: 8, wallVariants: 4, normals: true, mask: true, rubble: true },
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

// ---- floor tile ----------------------------------------------------------------------------------------------------

/** One seamless flagstone tile covering FLOOR_TILE_WORLD: irregular Voronoi stones, mortar, chipped edges, tone per stone, hairline cracks. */
export function genFloorTile(set: SurfaceSet, variant: number, res: number, withNormal: boolean): Tile {
  const F = set.floor;
  const seed = mixSeed(set.seed, 1000 + variant);
  const r = rng32(seed);
  const G = F.grids[variant % F.grids.length]!;
  const TS = FLOOR_TILE_WORLD;
  // Feature points: one per grid cell, jittered, with a tone, a hue and a dome height per stone.
  const px = new Float32Array(G * G);
  const py = new Float32Array(G * G);
  const tone = new Float32Array(G * G);
  const hue = new Float32Array(G * G);
  const dome = new Float32Array(G * G);
  const lift = new Float32Array(G * G);
  for (let gy = 0; gy < G; gy++) {
    for (let gx = 0; gx < G; gx++) {
      const i = gy * G + gx;
      px[i] = (gx + 0.5 + (r() - 0.5) * 0.8) / G;
      py[i] = (gy + 0.5 + (r() - 0.5) * 0.8) / G;
      tone[i] = 1 + (r() - 0.5) * 2 * F.toneVar;
      hue[i] = (r() - 0.5) * 2 * F.hueVar;
      dome[i] = 0.5 + 0.5 * r();
      lift[i] = (r() - 0.5) * 0.25;
    }
  }
  const nMot = new Fbm(mixSeed(seed, 1), 4, 3);
  const nChip = new Fbm(mixSeed(seed, 2), 16, 2);
  const nPit = new Fbm(mixSeed(seed, 3), 32, 2);
  const h = new Float32Array(res * res);
  const cav = new Float32Array(res * res);
  const rough = new Float32Array(res * res);
  const albedo = new Uint8Array(res * res * 4);
  const stoneAt = new Int16Array(res * res);
  const edgeD = new Float32Array(res * res);
  const cx = new Float64Array(9);
  const cy = new Float64Array(9);
  const ci = new Int32Array(9);
  for (let y = 0; y < res; y++) {
    const qy = (y + 0.5) / res;
    const gyc = Math.floor(qy * G);
    for (let x = 0; x < res; x++) {
      const qx = (x + 0.5) / res;
      const gxc = Math.floor(qx * G);
      // Nearest and second candidates among the 3 x 3 grid cells (wrapped).
      let best = 1e9;
      let bi = 0;
      let bx = 0;
      let by = 0;
      let n9 = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const gx = gxc + ox;
          const gy = gyc + oy;
          const i = (((gy % G) + G) % G) * G + (((gx % G) + G) % G);
          const fx = px[i]! + Math.floor(gx / G);
          const fy = py[i]! + Math.floor(gy / G);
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
        const l = Math.hypot(dx, dy) || 1;
        const d = ((cx[k]! - qx) * (cx[k]! - qx) + (cy[k]! - qy) * (cy[k]! - qy) - best) / (2 * l);
        if (d < ed) ed = d;
      }
      const o = y * res + x;
      stoneAt[o] = ci[bi]!;
      edgeD[o] = ed * TS * 1; // world units
    }
  }
  // Cracks first (stamped over the tile), so heights and tones can use them.
  const cr = new Float32Array(res * res);
  const nCracks = F.cracks[0] + Math.floor(r() * (F.cracks[1] - F.cracks[0] + 1));
  const crackRad = Math.max(0.8, res / 420);
  for (let c = 0; c < nCracks; c++) {
    const n = 5 + Math.floor(r() * 9);
    stampCrack(cr, res, r, r() * res, r() * res, r() * Math.PI * 2, n, res * (0.035 + 0.04 * r()), crackRad, r() < 0.4 ? 1 : 0);
  }
  for (let y = 0; y < res; y++) {
    for (let x = 0; x < res; x++) {
      const o = y * res + x;
      const u = (x + 0.5) / res;
      const v = (y + 0.5) / res;
      const si = stoneAt[o]!;
      // Chipped, wavering edge.
      const chip = (nChip.at(u, v) - 0.5) * 2 * F.chip + (nMot.at(u, v) - 0.5) * F.chip;
      const d = edgeD[o]! + chip;
      const stone = smooth(F.mortar, F.mortar + 0.012, d);
      const bevel = smooth(F.mortar, F.mortar + 0.09, d);
      const pit = nPit.at(u, v);
      const cc = cr[o]!;
      // Height: mortar low, stone with a rounded rim and a gentle dome, pits and cracks cut in.
      const top = 0.62 + lift[si]! + 0.18 * dome[si]! * bevel + (pit - 0.5) * 0.12 * F.pit;
      let ht = stone > 0.5 ? top * (0.6 + 0.4 * bevel) : 0.12 + (pit - 0.5) * 0.08;
      ht = ht * stone + (0.12 + (pit - 0.5) * 0.08) * (1 - stone);
      ht -= cc * 0.35 * stone;
      h[o] = clamp(ht, 0, 1);
      // Albedo multiplier.
      const mott = 0.9 + 0.2 * nMot.at(u, v);
      let t = tone[si]! * mott * (1 + (pit - 0.5) * 0.14 * F.pit);
      // The rim of a stone is a little lighter where it chipped.
      t *= 1 + 0.07 * (1 - bevel) * stone;
      const hh = hue[si]! * 0.045;
      let rr = t * (1 + hh);
      let gg = t;
      let bb = t * (1 - hh);
      const mt = F.mortarTone * (0.85 + 0.3 * pit);
      rr = rr * stone + mt * (1 - stone) * (1 + 0.04);
      gg = gg * stone + mt * (1 - stone);
      bb = bb * stone + mt * (1 - stone) * (1 - 0.02);
      const k = 1 - 0.62 * cc;
      rr *= k;
      gg *= k;
      bb *= k;
      const a = o * 4;
      albedo[a] = enc(rr / ALBEDO_SCALE);
      albedo[a + 1] = enc(gg / ALBEDO_SCALE);
      albedo[a + 2] = enc(bb / ALBEDO_SCALE);
      albedo[a + 3] = 255;
      // Cavity: 1 open, dark in the joints and cracks, a little in the pits.
      cav[o] = clamp(stone * (0.55 + 0.45 * bevel) * (1 - 0.7 * cc) * (1 - 0.35 * Math.max(0, 0.5 - pit) * F.pit), 0, 1);
      rough[o] = stone > 0.5 ? 0.82 : 0.95;
    }
  }
  const tile: Tile = { res, albedo, normal: withNormal ? new Uint8Array(res * res * 4) : new Uint8Array(0) };
  if (withNormal) packNormals(h, cav, res, F.depth, TS, rough, tile);
  else for (let i = 3; i < albedo.length; i += 4) albedo[i] = 255;
  return tile;
}

// ---- wall tile -----------------------------------------------------------------------------------------------------

interface WallLayout {
  courses: number;
  /** Per course: sorted block start positions in [0, 1) tile units and the per-block tone / hue / tilt. */
  starts: number[][];
  tone: number[][];
  hue: number[][];
  tiltU: number[][];
  tiltV: number[][];
}

/** The block layout of the wall tile: the same for every variant of a set, so variants join without a visible seam. */
function wallLayout(set: SurfaceSet): WallLayout {
  const W = set.wall;
  const r = rng32(mixSeed(set.seed, 7));
  const courses = Math.max(2, Math.round(WALL_TILE_WORLD / W.course));
  const L: WallLayout = { courses, starts: [], tone: [], hue: [], tiltU: [], tiltV: [] };
  for (let c = 0; c < courses; c++) {
    const n = W.blocks[0] + Math.floor(r() * (W.blocks[1] - W.blocks[0] + 1));
    const widths: number[] = [];
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const w = 0.7 + 0.6 * r();
      widths.push(w);
      sum += w;
    }
    // A random offset staggers the joints course to course (and wraps, so the tile repeats).
    const off = r();
    const starts: number[] = [];
    let acc = 0;
    for (let i = 0; i < n; i++) {
      starts.push((off + acc / sum) % 1);
      acc += widths[i]!;
    }
    // Keep them sorted, remembering which block each start belongs to.
    const order = starts.map((s, i) => [s, i] as const).sort((a, b) => a[0] - b[0]);
    L.starts.push(order.map((o) => o[0]));
    L.tone.push(order.map(() => 1 + (r() - 0.5) * 2 * W.toneVar));
    L.hue.push(order.map(() => (r() - 0.5) * 2 * W.hueVar));
    L.tiltU.push(order.map(() => (r() - 0.5) * 0.5));
    L.tiltV.push(order.map(() => (r() - 0.5) * 0.5));
  }
  return L;
}

/** One seamless dressed-stone wall tile: staggered courses of blocks with recessed mortar, pitted faces, a few cracked blocks. */
export function genWallTile(set: SurfaceSet, variant: number, res: number, withNormal: boolean): Tile {
  const W = set.wall;
  const L = wallLayout(set);
  const seed = mixSeed(set.seed, 2000 + variant);
  const r = rng32(seed);
  const TS = WALL_TILE_WORLD;
  const nPit = new Fbm(mixSeed(seed, 3), 24, 2);
  const nMot = new Fbm(mixSeed(set.seed, 4), 4, 3); // shared by variants: the blocks' mottling is part of the layout
  const nChip = new Fbm(mixSeed(seed, 5), 16, 2);
  const h = new Float32Array(res * res);
  const cav = new Float32Array(res * res);
  const rough = new Float32Array(res * res);
  const albedo = new Uint8Array(res * res * 4);
  // Cracks: a few blocks away from the u edge (the layout is shared by variants, so an edge crack would show a seam).
  const cr = new Float32Array(res * res);
  const crackRad = Math.max(0.8, res / 420);
  for (let c = 0; c < L.courses; c++) {
    const starts = L.starts[c]!;
    for (let b = 0; b < starts.length; b++) {
      if (r() >= W.cracked) continue;
      const u0 = starts[b]!;
      const u1 = b + 1 < starts.length ? starts[b + 1]! : starts[0]! + 1;
      if (u1 > 1 || u0 < 0.03 || u1 > 0.97) continue; // wraps or touches the tile edge
      const cu = (u0 + u1) / 2;
      const cvv = (c + 0.5) / L.courses;
      const dir = r() < 0.5 ? 1 : -1;
      stampCrack(cr, res, r, (cu - dir * (u1 - u0) * 0.35) * res, (cvv - 0.3 / L.courses) * res, Math.PI / 2 + dir * 0.35, 5 + Math.floor(r() * 4), (res / L.courses) * 0.18, crackRad, r() < 0.5 ? 1 : 0);
    }
  }
  const mortU = W.mortar / TS; // half widths in tile units
  const mortV = W.mortar / TS;
  for (let y = 0; y < res; y++) {
    const v = (y + 0.5) / res;
    const cf = v * L.courses;
    const c = Math.min(L.courses - 1, Math.floor(cf));
    const fv = cf - c; // 0..1 within the course
    const dV = Math.min(fv, 1 - fv) * (1 / L.courses) * TS; // world distance to the course line
    const starts = L.starts[c]!;
    for (let x = 0; x < res; x++) {
      const u = (x + 0.5) / res;
      // Block: the last start at or before u, wrapping to the final one.
      let b = starts.length - 1;
      for (let k = 0; k < starts.length; k++) if (starts[k]! <= u) b = k;
      else break;
      const s0 = starts[b]!;
      const s1 = b + 1 < starts.length ? starts[b + 1]! : starts[0]! + 1;
      const uu = u >= s0 ? u : u + 1;
      const dU = Math.min(uu - s0, s1 - uu) * TS;
      const chip = (nChip.at(u, v) - 0.5) * 0.012;
      const d = Math.min(dU, dV) + chip;
      const stone = smooth(W.mortar, W.mortar + 0.008, d);
      const bevel = smooth(W.mortar, W.mortar + 0.05, d);
      const o = y * res + x;
      const pit = nPit.at(u, v);
      const cc = cr[o]!;
      // Face: each block tilts a little (chiselled, not machined), pits and cracks cut in.
      const fu = (uu - s0) / (s1 - s0) - 0.5;
      const tilt = fu * L.tiltU[c]![b]! + (fv - 0.5) * L.tiltV[c]![b]!;
      let ht = 0.62 + tilt * 0.3 + 0.12 * bevel + (pit - 0.5) * 0.16 * W.pit;
      ht = ht * stone + (0.1 + (pit - 0.5) * 0.06) * (1 - stone);
      ht -= cc * 0.4 * stone;
      h[o] = clamp(ht, 0, 1);
      const mott = 0.9 + 0.2 * nMot.at(u, v);
      let t = L.tone[c]![b]! * mott * (1 + (pit - 0.5) * 0.18 * W.pit);
      t *= 1 + 0.06 * (1 - bevel) * stone;
      const hh = L.hue[c]![b]! * 0.045;
      const mt = W.mortarTone * (0.85 + 0.3 * pit);
      const k = 1 - 0.62 * cc;
      const a = o * 4;
      albedo[a] = enc(((t * (1 + hh)) * stone + mt * (1 - stone)) * k / ALBEDO_SCALE);
      albedo[a + 1] = enc((t * stone + mt * (1 - stone)) * k / ALBEDO_SCALE);
      albedo[a + 2] = enc(((t * (1 - hh)) * stone + mt * (1 - stone)) * k / ALBEDO_SCALE);
      albedo[a + 3] = 255;
      cav[o] = clamp(stone * (0.5 + 0.5 * bevel) * (1 - 0.7 * cc) * (1 - 0.3 * Math.max(0, 0.5 - pit) * W.pit), 0, 1);
      rough[o] = stone > 0.5 ? 0.88 : 0.96;
    }
  }
  void mortU;
  void mortV;
  const tile: Tile = { res, albedo, normal: withNormal ? new Uint8Array(res * res * 4) : new Uint8Array(0) };
  if (withNormal) packNormals(h, cav, res, W.depth, TS, rough, tile);
  else for (let i = 3; i < albedo.length; i += 4) albedo[i] = 255;
  return tile;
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

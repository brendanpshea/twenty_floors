import { fogStyleFor } from './fogStyle';
import {
  AdditiveBlending,
  MultiplyBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Points,
  PointsMaterial,
} from 'three';
import type { WebGLProgramParametersWithUniforms } from 'three';
import type { FloorPlan, QualityLevel } from '../core/types';
import { CellKind } from '../core/types';
import { Bake } from './bake';
import { buildRugs, type RugMesh } from './rugs';
import { buildHangings, type HangingMesh } from './hangings';
import { buildDecals, type DecalMesh } from './decals';
import type { Fow } from './fow';
import { poolLevels } from '../core/pools';
import { liquidKindOf, makeLavaMaterial, makeLiquidMaterial, poolCellHeights, shoreAt } from './liquid';
import type { LiquidKind } from './liquid';
import type { ThemeLook } from './themeLooks';
import { CELL, STEP, clamp, hash2, propScatter } from './util';
import type { MacroFeature, SlabLayout } from './floorWear';
import { applyLightPools, computeLightMap } from './lightPools';
import { createSurfaces } from './surfaces';
import type { SurfaceStats } from './surfaces';
import { chordOf, computeWearFields, crackMultiplier, pickLayouts, planMacros, resolveWear, sampleField, splitPoly, tileCuts } from './floorWear';

export const WALL_HEIGHT = 1.6;
/** Warrens walls are lower and flatter so tunnels stay readable. */
const WALL_HEIGHT_ROUGH = 1.15;
const WATER_DEPTH = 0.45;
const CHUNK = 16;
const CLIFF_DROP = 14;
const INSET = 0.07;

export interface FloorBuild {
  group: Group;
  /** Meshes that make up the opaque static floor (toggle shadows on these). */
  solids: Mesh[];
  floorMaterial: MeshLambertMaterial;
  /** Where creatures stand per cell (NaN where not standable). */
  groundY: Float32Array;
  /** Height of the pickable surface per cell (NaN where none). */
  topH: Float32Array;
  bake: Bake;
  /** The floor's rugs: one mesh, one draw call (null when it has none). */
  rugs: RugMesh | null;
  /** The floor's wall hangings: one mesh, one draw call (null when it has none or the quality tier draws none). */
  hangings: HangingMesh | null;
  /** The floor's painted decals (static ones from the plan, fight ones added later): one mesh, one draw call (null when it has none). */
  decals: DecalMesh | null;
  /** The floor's liquid: its kind and the Water cells with their surface heights (null when there is none or it is ice). */
  liquid: { kind: LiquidKind; cells: number[]; surfaceY: Float32Array } | null;
  /** Base (floor-level) height of each wall cell, NaN elsewhere. For picking under occlusion. */
  wallBase: Float32Array;
  /** Generated surfaces of this floor (see surfaces.ts): what tier made them and what it cost. Null: none. */
  surfaces: SurfaceStats | null;
  dispose(): void;
}

class Buf {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  cell: number[] = [];
  /** Wall base height for the occlusion shader, -999 for non-wall vertices. */
  wb: number[] = [];
  /** Distance to shore (liquid only; -1 flags a vertex that is not liquid surface, such as a lily pad). */
  shore: number[] = [];
}

type V = Float32Array; // x, y, z, r, g, b, shore
type Pt3 = [number, number, number];
type Band = [number, number, number, number];

const rgbOf = (hex: number): number[] => {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
};
const mix3 = (a: number[], b: number[], t: number): number[] => [
  a[0]! + (b[0]! - a[0]!) * t,
  a[1]! + (b[1]! - a[1]!) * t,
  a[2]! + (b[2]! - a[2]!) * t,
];
const scale3 = (a: number[], k: number): number[] => [a[0]! * k, a[1]! * k, a[2]! * k];

const DIRS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

const BANDS_WALL: Record<string, Band[]> = {
  dressed: [
    [0, 0.14, 1.18, 1.1],
    [0.14, 0.55, 0.82, 0.8],
    [0.55, 1, 0.94, 0.6],
  ],
  rough: [
    [0, 0.5, 1.0, 0.86],
    [0.5, 1, 0.82, 0.55],
  ],
  jagged: [
    [0, 0.4, 0.95, 0.75],
    [0.4, 1, 0.72, 0.42],
  ],
};
/** Walls with generated surfaces: the foot is darker (cavity where wall meets floor); the texture carries the rest. */
const BANDS_WALL_SURF: Band[] = [
  [0, 0.1, 0.6, 0.92],
  [0.1, 0.55, 0.92, 0.82],
  [0.55, 1, 0.94, 0.62],
];
const BANDS_CLIFF: Band[] = [
  [0, 0.18, 0.85, 0.4],
  [0.18, 0.5, 0.4, 0.12],
  [0.5, 1, 0.12, 0],
];
const BANDS_RISER: Band[] = [[0, 1, 0.95, 0.7]];

export interface FloorBuildOptions {
  /** Room-scale extras that cost triangles (macro features, slab layouts). Off on 'low' quality. Default true. */
  rich?: boolean;
  /** Liquid shading tier. Default: 'medium' when rich, else 'low'. */
  quality?: QualityLevel;
}

export function buildFloor(plan: FloorPlan, look: ThemeLook, fow: Fow, opts: FloorBuildOptions = {}): FloorBuild {
  const rich = opts.rich !== false;
  const liquidTier: QualityLevel = opts.quality ?? (rich ? 'medium' : 'low');
  const W = plan.width;
  const H = plan.height;
  const { kinds, elevation } = plan;
  const bake = new Bake(plan, look);
  const S = new Float32Array(3);

  const kindAt = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= W || y >= H ? CellKind.Void : kinds[y * W + x]!;
  const isWalkKind = (k: number): boolean => k === CellKind.Floor || k === CellKind.Door || k === CellKind.Water;
  const elevAt = (x: number, y: number): number => elevation[y * W + x]! * STEP;
  // One surface per connected pool (not for ice, which stays a per-cell sheet): shelves and islands where the floor rises.
  const pools = look.ice ? null : poolLevels(kinds, elevation, W, H);
  const poolAt = (x: number, y: number): ReturnType<typeof poolCellHeights> | null => {
    if (!pools) return null;
    const i = y * W + x;
    const p = pools.id[i]!;
    return p < 0 ? null : poolCellHeights(elevation[i]!, pools.minElev[p]!, STEP);
  };
  /** Kinds with island cells counted as dry land (shore distance and foam follow the real water's edge). */
  const wetKinds = pools ? Uint8Array.from(kinds as ArrayLike<number>, (k, i) => (pools.id[i]! >= 0 && pools.rise[i]! >= 2 ? CellKind.Floor : k)) : kinds;

  /** Standing surface height of a walkable cell (water bed for water). */
  const surface = (x: number, y: number): number => {
    const e = elevAt(x, y);
    if (kindAt(x, y) !== CellKind.Water) return e;
    const ph = poolAt(x, y);
    return ph ? ph.bed : e - WATER_DEPTH;
  };

  const style = look.wallStyle;
  const fol = style === 'foliage' ? look.foliage : undefined;
  const wallH = fol ? (fol.hMin + fol.hMax) / 2 : style === 'rough' ? WALL_HEIGHT_ROUGH : WALL_HEIGHT;
  const cornerDY = (cx: number, cy: number): number => {
    if (style === 'rough') return (hash2(cx, cy, 7) - 0.5) * 0.12;
    if (style === 'jagged') return Math.pow(hash2(cx, cy, 9), 2.2) * 0.85 - 0.12;
    return 0;
  };
  const cornerDXZ = (cx: number, cy: number, axis: number): number => {
    if (style === 'rough') return (hash2(cx, cy, 11 + axis) - 0.5) * 0.3;
    if (style === 'jagged') return (hash2(cx, cy, 13 + axis) - 0.5) * 0.26;
    return 0;
  };

  // Highest walkable elevation near each cell (box of radius REF_R), -Infinity if none.
  const REF_R = 4;
  const refMax = new Float32Array(W * H).fill(-Infinity);
  {
    const tmp = new Float32Array(W * H).fill(-Infinity);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let m = -Infinity;
        for (let xx = Math.max(0, x - REF_R); xx <= Math.min(W - 1, x + REF_R); xx++) {
          if (isWalkKind(kinds[y * W + xx]!)) m = Math.max(m, elevAt(xx, y));
        }
        tmp[y * W + x] = m;
      }
    }
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let m = -Infinity;
        for (let yy = Math.max(0, y - REF_R); yy <= Math.min(H - 1, y + REF_R); yy++) m = Math.max(m, tmp[yy * W + x]!);
        refMax[y * W + x] = m;
      }
    }
  }
  const wallTops = new Float32Array(W * H).fill(NaN);
  const wallBase = new Float32Array(W * H).fill(NaN);
  const wallTop = (x: number, y: number): number => {
    const i = y * W + x;
    let v = wallTops[i]!;
    if (v === v) return v;
    let m = elevAt(x, y);
    let walk = false;
    let chasm = false;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        const nk = kindAt(nx, ny);
        if (isWalkKind(nk)) {
          m = Math.max(m, elevAt(nx, ny));
          walk = true;
        } else if (nk === CellKind.Chasm) chasm = true;
      }
    }
    const varAmt = style === 'rough' ? 0.18 : style === 'jagged' ? 0.55 : 0.06;
    let extra = 0;
    if (!walk && chasm) {
      // Far cavern wall: rise with the nearby platforms so it reads as a vast wall.
      const r = refMax[i]!;
      if (r > m) m = r;
      extra = 0.8 + hash2(x, y, 17) * 1.2;
    }
    wallBase[i] = m;
    v = fol ? m + fol.hMin + hash2(x, y, 5) * (fol.hMax - fol.hMin) : m + wallH + extra + (hash2(x, y, 5) - 0.5) * varAmt;
    wallTops[i] = v;
    return v;
  };

  const groundY = new Float32Array(W * H).fill(NaN);
  const topH = new Float32Array(W * H).fill(NaN);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const k = kindAt(x, y);
      const i = y * W + x;
      if (k === CellKind.Floor || k === CellKind.Door) {
        groundY[i] = elevAt(x, y) + 0.04;
        topH[i] = elevAt(x, y) + 0.04;
      } else if (k === CellKind.Water) {
        const ph = poolAt(x, y);
        if (ph && ph.cls === 'island') {
          groundY[i] = topH[i] = ph.bed + 0.04;
        } else if (ph) {
          groundY[i] = ph.bed + 0.3 * (ph.cls === 'shelf' ? 0.4 : 1); // wading (a shelf is shallower)
          topH[i] = ph.surface;
        } else {
          groundY[i] = look.ice ? elevAt(x, y) - 0.15 : elevAt(x, y) - WATER_DEPTH * 0.7; // on the ice sheet, or wading
          topH[i] = elevAt(x, y) - 0.2;
        }
      } else if (k === CellKind.Wall) {
        topH[i] = wallTop(x, y);
      }
    }
  }

  // ---- emit helpers ------------------------------------------------------
  const va: V = new Float32Array(7);
  const vb: V = new Float32Array(7);
  const vc: V = new Float32Array(7);
  const vd: V = new Float32Array(7);

  /** While set, floor vertices are multiplied by the wear tint at their position (smooth across tile boundaries). */
  let tintFn: ((x: number, z: number, o: Float32Array) => void) | null = null;
  const TM = new Float32Array(3);
  const setV = (v: V, x: number, y: number, z: number, alb: number[], shade: number): void => {
    bake.sample(x, z, S);
    v[0] = x;
    v[1] = y;
    v[2] = z;
    v[3] = alb[0]! * S[0]! * shade;
    v[4] = alb[1]! * S[1]! * shade;
    v[5] = alb[2]! * S[2]! * shade;
    if (tintFn) {
      tintFn(x, z, TM);
      v[3] = v[3]! * TM[0]!;
      v[4] = v[4]! * TM[1]!;
      v[5] = v[5]! * TM[2]!;
    }
  };

  let curBase = -999;
  const tri = (buf: Buf, a: V, b: V, c: V, cell: number, hx: number, hy: number, hz: number): void => {
    const ux = b[0]! - a[0]!;
    const uy = b[1]! - a[1]!;
    const uz = b[2]! - a[2]!;
    const wx = c[0]! - a[0]!;
    const wy = c[1]! - a[1]!;
    const wz = c[2]! - a[2]!;
    let nx = uy * wz - uz * wy;
    let ny = uz * wx - ux * wz;
    let nz = ux * wy - uy * wx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) return;
    nx /= len;
    ny /= len;
    nz /= len;
    let p = b;
    let q = c;
    if (nx * hx + ny * hy + nz * hz < 0) {
      p = c;
      q = b;
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    for (const v of [a, p, q]) {
      buf.pos.push(v[0]!, v[1]!, v[2]!);
      buf.nor.push(nx, ny, nz);
      buf.col.push(v[3]!, v[4]!, v[5]!);
      buf.cell.push(cell);
      buf.wb.push(curBase);
      buf.shore.push(v[6]!);
    }
  };
  const quad = (buf: Buf, a: V, b: V, c: V, d: V, cell: number, hx: number, hy: number, hz: number): void => {
    tri(buf, a, b, c, cell, hx, hy, hz);
    tri(buf, a, c, d, cell, hx, hy, hz);
  };

  /** A vertical face between top points A, B and bottom y values, split into shaded bands. */
  const side = (
    buf: Buf,
    cell: number,
    pa: Pt3,
    pb: Pt3,
    ga: [number, number],
    gb: [number, number],
    botA: number,
    botB: number,
    bands: Band[],
    alb: number[],
    nx: number,
    nz: number,
    jitter: number,
  ): void => {
    for (let bi = 0; bi < bands.length; bi++) {
      const [t0, t1, s0, s1] = bands[bi]!;
      const j = 1 + (hash2(cell, bi, 21) - 0.5) * jitter;
      const put = (t: number, end: 0 | 1, v: V, shade: number): void => {
        const p = end ? pb : pa;
        const g = end ? gb : ga;
        const bot = end ? botB : botA;
        setV(v, p[0] + (g[0] - p[0]) * t, p[1] + (bot - p[1]) * t, p[2] + (g[1] - p[2]) * t, alb, shade * j);
      };
      put(t0, 0, va, s0);
      put(t0, 1, vb, s0);
      put(t1, 1, vc, s1);
      put(t1, 0, vd, s1);
      quad(buf, va, vb, vc, vd, cell, nx, 0, nz);
    }
  };

  /** Brightness by depth below the fade reference; cliffs fade to a black void. */
  const FADE_D = [0, 2.5, 6, 11, 18];
  const FADE_S = [0.9, 0.42, 0.16, 0.05, 0];
  const fadeAt = (d: number): number => {
    if (d <= 0) return FADE_S[0]!;
    for (let i = 1; i < FADE_D.length; i++) {
      if (d <= FADE_D[i]!) {
        const t = (d - FADE_D[i - 1]!) / (FADE_D[i]! - FADE_D[i - 1]!);
        return FADE_S[i - 1]! + (FADE_S[i]! - FADE_S[i - 1]!) * t;
      }
    }
    return 0;
  };
  // Lava themes: the chasm is a river of slag a short way below the lowest floor.
  const lava = look.lava;
  let lavaY = -Infinity;
  if (lava) {
    let low = 0;
    for (let i = 0; i < W * H; i++) {
      if (isWalkKind(kinds[i]!)) low = Math.min(low, surface(i % W, (i / W) | 0));
    }
    lavaY = low - lava.depth;
  }
  const lavaTint = rgbOf(lava ? lava.color : 0);
  const skyC = rgbOf(look.chasmGlow);

  /** A cliff/void-facing face from the top edge down to botY, fading by depth below fadeTop. */
  const fadeFace = (
    buf: Buf,
    cell: number,
    pa: Pt3,
    pb: Pt3,
    ga: [number, number],
    gb: [number, number],
    botY: number,
    fadeTop: number,
    alb: number[],
    nx: number,
    nz: number,
  ): void => {
    if (lava) botY = Math.max(botY, lavaY);
    const yTop = Math.max(pa[1], pb[1]);
    const ys: number[] = [yTop];
    for (const d of FADE_D) {
      const y = fadeTop - d;
      if (y < yTop - 0.01 && y > botY + 0.01) ys.push(y);
    }
    ys.push(botY);
    for (let k = 0; k + 1 < ys.length; k++) {
      const y0 = ys[k]!;
      const y1 = ys[k + 1]!;
      const rowPt = (end: 0 | 1, y: number, first: boolean, v: V): void => {
        const p = end ? pb : pa;
        const g = end ? gb : ga;
        const yy = first ? (end ? pb[1] : pa[1]) : y;
        const t = (p[1] - yy) / Math.max(0.001, p[1] - botY);
        let sh = fadeAt(fadeTop - yy);
        let col = alb;
        if (lava) {
          // Lit from below: the rock near the molten surface picks up its glow.
          const lt = clamp(1 - (yy - lavaY) / 2.6, 0, 1);
          const k = lt * lt * 0.85;
          col = mix3(alb, lavaTint, k);
          sh = Math.max(sh, k * 0.9);
        }
        setV(v, p[0] + (g[0] - p[0]) * t, yy, p[2] + (g[1] - p[2]) * t, col, sh);
        if (look.sky) {
          // Open air: the rock fades into haze, not into darkness.
          const hz = clamp(1 - fadeAt(fadeTop - yy) / FADE_S[0]!, 0, 1);
          const hh = hz * hz * (3 - 2 * hz);
          v[3] = v[3]! + (skyC[0]! * 1.05 - v[3]!) * hh;
          v[4] = v[4]! + (skyC[1]! * 1.05 - v[4]!) * hh;
          v[5] = v[5]! + (skyC[2]! * 1.05 - v[5]!) * hh;
        }
      };
      rowPt(0, y0, k === 0, va);
      rowPt(1, y0, k === 0, vb);
      rowPt(1, y1, false, vc);
      rowPt(0, y1, false, vd);
      quad(buf, va, vb, vc, vd, cell, nx, 0, nz);
    }
  };

  const box = (
    buf: Buf,
    cell: number,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    alb: number[],
  ): void => {
    setV(va, x0, y1, z0, alb, 1.1);
    setV(vb, x1, y1, z0, alb, 1.1);
    setV(vc, x1, y1, z1, alb, 1.1);
    setV(vd, x0, y1, z1, alb, 1.1);
    quad(buf, va, vb, vc, vd, cell, 0, 1, 0);
    const faces: [number, number, number, number, number, number, number][] = [
      [x0, z0, x1, z0, 0, -1, 0.9],
      [x1, z0, x1, z1, 1, 0, 0.8],
      [x1, z1, x0, z1, 0, 1, 0.95],
      [x0, z1, x0, z0, -1, 0, 0.75],
    ];
    for (const [ax, az, bx, bz, nx, nz, sh] of faces) {
      setV(va, ax, y1, az, alb, sh);
      setV(vb, bx, y1, bz, alb, sh);
      setV(vc, bx, y0, bz, alb, sh * 0.7);
      setV(vd, ax, y0, az, alb, sh * 0.7);
      quad(buf, va, vb, vc, vd, cell, nx, 0, nz);
    }
  };

  // ---- palette -----------------------------------------------------------
  const fA = rgbOf(look.floorA);
  const fB = rgbOf(look.floorB);
  const wA = rgbOf(look.wall);
  const wB = rgbOf(look.wall2);
  const capC = rgbOf(look.cap);
  const woodC = rgbOf(look.prop.wood);
  const bedC = rgbOf(look.waterBed);
  const waterC = rgbOf(look.water);
  const glowC = rgbOf(look.chasmGlow);
  const stoneC = rgbOf(look.prop.stone);
  const stoneDark = rgbOf(look.prop.stoneDark);
  const stoneGrey = rgbOf(0x8d8678);
  const carpetC = rgbOf(0x5a2e34);
  const bridgeWood = rgbOf(0x9a7448);
  const vnoise = (x: number, y: number): number => {
    const xi = Math.floor(x);
    const yi2 = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi2;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = hash2(xi, yi2, 91);
    const b = hash2(xi + 1, yi2, 91);
    const c = hash2(xi, yi2 + 1, 91);
    const d = hash2(xi + 1, yi2 + 1, 91);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };

  // Foliage themes: the unseen mass behind the tree line is filled in two cells deep, so the wall reads as a thick wood, not a hedge on blank sky.
  const massTop = new Float32Array(W * H).fill(NaN);
  const massBase = new Float32Array(W * H).fill(NaN);
  const massDist = new Uint8Array(W * H).fill(9);
  if (fol) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (kindAt(x, y) !== CellKind.Wall) continue;
        const wt = wallTop(x, y);
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            // kindAt reports Void off the map too, and an off-map x would index the next row.
            if (nx < 0 || ny < 0 || nx >= W || ny >= H || kindAt(nx, ny) !== CellKind.Void) continue;
            const ni = ny * W + nx;
            const dd = Math.max(Math.abs(dx), Math.abs(dy));
            if (dd < massDist[ni]! || (dd === massDist[ni]! && wt > massTop[ni]! + 0.2 * dd)) {
              massDist[ni] = dd;
              massTop[ni] = wt - 0.2 * dd;
              massBase[ni] = wallBase[y * W + x]!;
            }
          }
        }
      }
    }
  }
  const isMass = (x: number, y: number): boolean => kindAt(x, y) === CellKind.Wall || (fol !== undefined && kindAt(x, y) === CellKind.Void && massTop[y * W + x]! === massTop[y * W + x]!);
  const massTopOf = (x: number, y: number): number => (kindAt(x, y) === CellKind.Wall ? wallTop(x, y) : massTop[y * W + x]!);

  /** A tree-line / reed-bed cell: lumpy canopy top, shadowed trunk skirt on the sides that face open ground. */
  const foliageCell = (
    buf: Buf,
    idx: number,
    cx: number,
    cy: number,
    top: number,
    f: NonNullable<ThemeLook['foliage']>,
  ): void => {
    const greens = f.greens.map(rgbOf);
    const trunk = rgbOf(f.trunk);
    const gAt = (h: number): number[] => greens[Math.min(2, Math.floor(h * 3))]!;
    const lump = f.lumpy ?? 1;
    const cp = (i: number, j: number): Pt3 => [
      i * CELL + (hash2(i, j, 71) - 0.5) * 0.45,
      top + (hash2(i, j, 72) - 0.5) * 0.55 * lump,
      j * CELL + (hash2(i, j, 73) - 0.5) * 0.45,
    ];
    const cs = [cp(cx, cy), cp(cx + 1, cy), cp(cx + 1, cy + 1), cp(cx, cy + 1)];
    const ground: [number, number][] = [
      [cx * CELL, cy * CELL],
      [(cx + 1) * CELL, cy * CELL],
      [(cx + 1) * CELL, (cy + 1) * CELL],
      [cx * CELL, (cy + 1) * CELL],
    ];
    // Per edge: neighbour kind, mid-point of the top edge (bumped, and pushed out over open ground), bottom heights.
    const ring: Pt3[] = [];
    const edgeInfo: { open: boolean; step: boolean; nt: number; nx: number; ny: number }[] = [];
    for (let d = 0; d < 4; d++) {
      const a = cs[d]!;
      const b = cs[(d + 1) % 4]!;
      const nx = cx + DIRS[d]![0];
      const ny = cy + DIRS[d]![1];
      const nk = kindAt(nx, ny);
      const open = isWalkKind(nk);
      const wallN = isMass(nx, ny);
      const nt = wallN ? massTopOf(nx, ny) : 0;
      edgeInfo.push({ open, step: wallN && top - nt > 0.01, nt, nx, ny });
      const si = cx * 2 + (d === 1 ? 2 : d === 3 ? 0 : 1);
      const sj = cy * 2 + (d === 2 ? 2 : d === 0 ? 0 : 1);
      const hh = hash2(si, sj, 74);
      const push = open ? 0.18 + 0.3 * hash2(si, sj, 77) : 0;
      ring.push(a);
      ring.push([
        (a[0] + b[0]) / 2 + DIRS[d]![0] * push,
        (a[1] + b[1]) / 2 + 0.05 + 0.4 * hh * lump,
        (a[2] + b[2]) / 2 + DIRS[d]![1] * push,
      ]);
    }
    // Cells that touch no open ground are the dark interior of the thicket.
    const interiorK = edgeInfo.some((e) => e.open) ? 1 : 0.6;
    const cyTop = (cs[0]![1] + cs[1]![1] + cs[2]![1] + cs[3]![1]) / 4 + 0.25 + 0.55 * lump * hash2(cx, cy, 75);
    const ctr: Pt3 = [(cx + 0.5) * CELL + (hash2(cx, cy, 78) - 0.5) * 0.4, cyTop, (cy + 0.5) * CELL + (hash2(cx, cy, 79) - 0.5) * 0.4];
    for (let k = 0; k < 8; k++) {
      const p = ring[k]!;
      const q = ring[(k + 1) % 8]!;
      const alb = gAt(hash2(cx * 8 + k, cy, 76));
      const lift = clamp((p[1] + q[1] - 2 * top + 0.8) / 1.6, 0, 1);
      const sh = (0.74 + 0.3 * lift + 0.14 * hash2(cx * 8 + k, cy, 80)) * interiorK;
      setV(va, ctr[0], ctr[1], ctr[2], alb, sh * 1.08);
      setV(vb, p[0], p[1], p[2], alb, sh);
      setV(vc, q[0], q[1], q[2], alb, sh);
      tri(buf, va, vb, vc, idx, 0, 1, 0);
    }
    // Skirts: leafy upper part, dark trunks / shadow at the foot.
    for (let d = 0; d < 4; d++) {
      const e = edgeInfo[d]!;
      if (!e.open && !e.step) continue;
      const g0 = ground[d]!;
      const g1 = ground[(d + 1) % 4]!;
      const gm: [number, number] = [(g0[0] + g1[0]) / 2, (g0[1] + g1[1]) / 2];
      const pts: Pt3[] = [ring[d * 2]!, ring[d * 2 + 1]!, ring[(d * 2 + 2) % 8]!];
      // Over open ground the skirt runs out to the cell edge; against a lower neighbour it drops straight down onto that cap.
      const gs: [number, number][] = e.open ? [g0, gm, g1] : pts.map((q): [number, number] => [q[0], q[2]]);
      const bot = (p: Pt3): number => (e.open ? surface(e.nx, e.ny) : e.nt + (p[1] - top));
      for (let s = 0; s < 2; s++) {
        const pa = pts[s]!;
        const pb = pts[s + 1]!;
        const canopy = gAt(hash2(cx * 4 + d, cy * 2 + s, 81));
        const nxn = DIRS[d]![0];
        const nzn = DIRS[d]![1];
        side(buf, idx, pa, pb, gs[s]!, gs[s + 1]!, bot(pa), bot(pb), e.open ? [[0, 0.34, 1.0, 0.9], [0.34, 0.62, 0.8, 0.62]] : [[0, 1, 0.9, 0.7]], canopy, nxn, nzn, 0.2);
        if (e.open) side(buf, idx, pa, pb, gs[s]!, gs[s + 1]!, bot(pa), bot(pb), [[0.62, 1, 0.5 + 0.1 * hash2(cx * 4 + d, s, 82), 0.26]], trunk, nxn, nzn, 0.3);
      }
    }
  };

  // ---- main pass ---------------------------------------------------------
  const chunks = new Map<number, Buf>();
  const cw = Math.ceil(W / CHUNK);
  const chunkOf = (x: number, y: number): Buf => {
    const key = Math.floor(y / CHUNK) * cw + Math.floor(x / CHUNK);
    let b = chunks.get(key);
    if (!b) {
      b = new Buf();
      chunks.set(key, b);
    }
    return b;
  };
  const waterBuf = new Buf();
  const liquidKind = liquidKindOf(look);
  const liquidCells: number[] = [];
  const liquidY = new Float32Array(W * H).fill(NaN);
  const glowBuf = new Buf();
  const lavaBuf = new Buf();
  let minElev = 0;
  const chasmCells: number[] = [];

  // ---- floor detail (FloorDetail on the look; the crypt pilot) ----------
  const detail = look.detail;
  // Colours as the rest of the floor builder uses them (three's Color: linear working space).
  const hexRgb = rgbOf;
  const crackC = detail ? hexRgb(detail.crack) : [0, 0, 0];
  const rimC = detail ? hexRgb(detail.rim) : [0, 0, 0];
  const crackGlowC = detail?.glow !== undefined ? hexRgb(detail.glow) : null;
  const jointC = detail?.joint !== undefined ? hexRgb(detail.joint) : null;
  // Grime and contact shadows are MULTIPLIED onto the finished floor (their own layer, see decalBuf), so they darken
  // whatever is underneath (slab tones, cracks, baked light) without painting over it.
  const grimeMul = detail ? hexRgb(detail.grime) : [1, 1, 1];
  const shadowMul = detail ? hexRgb(detail.shadow) : [1, 1, 1];
  const WHITE = [1, 1, 1];
  const decalBuf = new Buf();
  const setM = (v: V, x: number, y: number, z: number, m: number[]): void => {
    v[0] = x;
    v[1] = y;
    v[2] = z;
    v[3] = m[0]!;
    v[4] = m[1]!;
    v[5] = m[2]!;
  };
  /** Top height and colour of every floor cell, for decals drawn after the loop. NaN: not a floor. */
  const topY = new Float32Array(W * H).fill(NaN);
  /** Heavy things (they crack the floor around them) and clutter, by cell. */
  /** Floor clutter: scenery that must not look like something to pick up or click. */
  const CLUTTER = new Set(['rubble', 'bones', 'skull_pile', 'book_pile']);
  const HEAVY = new Set(['statue', 'sarcophagus', 'pillar', 'broken_pillar', 'altar', 'fallen_column', 'rubble', 'brazier']);
  const heavyAt = new Uint8Array(W * H);
  if (detail) for (const p of plan.props) if (HEAVY.has(p.type) && p.pos.x >= 0 && p.pos.y >= 0 && p.pos.x < W && p.pos.y < H) heavyAt[p.pos.y * W + p.pos.x] = 1;
  const heavyNear = (x: number, y: number): boolean => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < W && ny < H && heavyAt[ny * W + nx]) return true;
    }
    return false;
  };

  // ---- wear fields, layouts, macro features (floorWear.ts) ----
  const wear = detail ? resolveWear(detail.wear, detail.slabs) : null;
  const fields = detail && wear ? computeWearFields(plan, wear) : null;
  // Generated surfaces: textured stone, normal map and material mask. The mask takes over the wear tint and the wall grime.
  const surf = detail && wear && fields ? createSurfaces(plan, look.id, liquidTier, { fields, wear }) : null;
  const surfMask = !!surf?.maskActive;
  const layouts: SlabLayout[] = detail && wear && rich ? pickLayouts(plan, wear) : [];
  const unit = (c: number[]): number[] => {
    const m = Math.max(c[0]!, c[1]!, c[2]!, 1e-4);
    return [c[0]! / m, c[1]! / m, c[2]! / m];
  };
  const dampHue = wear ? unit(rgbOf(wear.dampColor)) : WHITE;
  const sootHue = wear ? unit(rgbOf(wear.sootColor)) : WHITE;
  const wearTint = (x: number, z: number, o: Float32Array): void => {
    const f = fields!;
    const wr = wear!;
    const wn = clamp(sampleField(f.worn, W, H, x, z) * wr.worn, 0, 1);
    const en = clamp(sampleField(f.edge, W, H, x, z) * wr.edge, 0, 1);
    const dn = clamp(sampleField(f.damp, W, H, x, z) * wr.damp, 0, 1);
    const sn = clamp(sampleField(f.soot, W, H, x, z) * wr.soot, 0, 1);
    const lift = 1 + 0.12 * wn;
    const ek = 0.3 * en;
    const dk = 0.6 * dn;
    const sk = 0.62 * sn;
    for (let c = 0; c < 3; c++) {
      let m = lift;
      m *= 1 + (grimeMul[c]! - 1) * ek;
      m *= 1 + (dampHue[c]! * 0.82 - 1) * dk;
      m *= 1 + (sootHue[c]! * 0.6 - 1) * sk;
      o[c] = m;
    }
  };
  const cryptCarpetAt = (cx: number, cy: number): boolean => {
    if (look.id !== 'crypt') return false;
    const r = plan.roomIds[cy * W + cx]!;
    const room = r >= 0 ? plan.rooms[r] : undefined;
    if (!room) return false;
    const bw = room.bounds.x1 - room.bounds.x0 + 1;
    const bh = room.bounds.y1 - room.bounds.y0 + 1;
    if (!(Math.min(bw, bh) >= 7 && Math.max(bw, bh) >= 9)) return false;
    const along = bw >= bh;
    const mid = along ? (room.bounds.y0 + room.bounds.y1) / 2 : (room.bounds.x0 + room.bounds.x1) / 2;
    const c = along ? cy : cx;
    const lo = along ? room.bounds.x0 + 1 : room.bounds.y0 + 1;
    const hi = along ? room.bounds.x1 - 1 : room.bounds.y1 - 1;
    const pos = along ? cx : cy;
    return Math.abs(c - mid) <= 0.51 && pos >= lo && pos <= hi;
  };
  const layoutAt = (idx: number): SlabLayout => {
    const r = plan.roomIds[idx]!;
    const l = r >= 0 ? layouts[r] : undefined;
    if (l === undefined || (l === 'classic' && !detail!.slabs)) return detail!.slabs ? 'classic' : 'plain';
    return l;
  };

  /** A flat strip from (ax, az) to (bx, bz), `w0` wide at the start tapering to `w1`, at height y. */
  const strip = (buf: Buf, idx: number, ax: number, az: number, bx: number, bz: number, w0: number, w1: number, y: number, col: number[], shade = 1, raw = false): void => {
    const dx = bx - ax;
    const dz = bz - az;
    const l = Math.hypot(dx, dz) || 1;
    const px = -dz / l;
    const pz = dx / l;
    // `raw`: the colour as given, without baked light (for the unlit glow layer).
    const put = raw ? (v: V, x: number, yy: number, z: number): void => setM(v, x, yy, z, col) : (v: V, x: number, yy: number, z: number): void => setV(v, x, yy, z, col, shade);
    put(va, ax + px * w0, y, az + pz * w0);
    put(vb, bx + px * w1, y, bz + pz * w1);
    put(vc, bx - px * w1, y, bz - pz * w1);
    put(vd, ax - px * w0, y, az - pz * w0);
    quad(buf, va, vb, vc, vd, idx, 0, 1, 0);
  };

  /** The tile top as 1 to 3 flagstones of slightly different tone, with dark joints between them. */
  const slabs = (buf: Buf, idx: number, cx: number, cy: number, x0: number, z0: number, x1: number, z1: number, y: number, alb: number[]): void => {
    const h = hash2(cx, cy, 61);
    const rect = (ax: number, az: number, bx: number, bz: number, salt: number): void => {
      const c = scale3(alb, 0.95 + 0.1 * hash2(cx, cy, salt));
      setV(va, ax, y, az, c, 1);
      setV(vb, bx, y, az, c, 1);
      setV(vc, bx, y, bz, c, 1);
      setV(vd, ax, y, bz, c, 1);
      quad(buf, va, vb, vc, vd, idx, 0, 1, 0);
    };
    const joint = jointC ? mix3(scale3(alb, 0.7), jointC, 0.6) : scale3(alb, 0.48);
    const jy = y + 0.003;
    if (h < 0.4) {
      rect(x0, z0, x1, z1, 62);
      return;
    }
    const alongX = hash2(cx, cy, 63) < 0.5;
    const t = 0.38 + 0.24 * hash2(cx, cy, 64);
    if (alongX) {
      const zm = z0 + (z1 - z0) * t;
      rect(x0, z0, x1, zm, 62);
      if (h < 0.75) rect(x0, zm, x1, z1, 65);
      else {
        const xm = x0 + (x1 - x0) * (0.35 + 0.3 * hash2(cx, cy, 66));
        rect(x0, zm, xm, z1, 65);
        rect(xm, zm, x1, z1, 67);
        strip(buf, idx, xm, zm, xm, z1, 0.022, 0.022, jy, joint);
      }
      strip(buf, idx, x0, zm, x1, zm, 0.022, 0.022, jy, joint);
    } else {
      const xm = x0 + (x1 - x0) * t;
      rect(x0, z0, xm, z1, 62);
      if (h < 0.75) rect(xm, z0, x1, z1, 65);
      else {
        const zm = z0 + (z1 - z0) * (0.35 + 0.3 * hash2(cx, cy, 66));
        rect(xm, z0, x1, zm, 65);
        rect(xm, zm, x1, z1, 67);
        strip(buf, idx, xm, zm, x1, zm, 0.022, 0.022, jy, joint);
      }
      strip(buf, idx, xm, z0, xm, z1, 0.022, 0.022, jy, joint);
    }
  };

  /** Running bond: courses of bricks aligned to the world, so rows and joints carry on across tiles. */
  const bondTile = (buf: Buf, idx: number, cx: number, cy: number, x0: number, z0: number, x1: number, z1: number, y: number, alb: number[], alongX: boolean): void => {
    const COURSE = CELL / 2;
    const BRICK = CELL * 0.75;
    const u0 = alongX ? x0 : z0;
    const u1 = alongX ? x1 : z1;
    const v0 = alongX ? z0 : x0;
    const v1 = alongX ? z1 : x1;
    const put = (v: V, u: number, vv: number, c: number[]): void => (alongX ? setV(v, u, y, vv, c, 1) : setV(v, vv, y, u, c, 1));
    const joint = jointC ? mix3(scale3(alb, 0.7), jointC, 0.6) : scale3(alb, 0.48);
    const jy = y + 0.003;
    const line = (ua: number, va_: number, ub: number, vb_: number): void => {
      if (alongX) strip(buf, idx, ua, va_, ub, vb_, 0.02, 0.02, jy, joint);
      else strip(buf, idx, va_, ua, vb_, ub, 0.02, 0.02, jy, joint);
    };
    for (let j = Math.floor(v0 / COURSE); j * COURSE < v1 - 0.05; j++) {
      const va0 = Math.max(v0, j * COURSE);
      const va1 = Math.min(v1, (j + 1) * COURSE);
      if (va1 - va0 < 0.05) continue;
      if (va0 > v0 + 0.05) line(u0, va0, u1, va0);
      const off = j & 1 ? BRICK / 2 : 0;
      for (let k = Math.floor((u0 - off) / BRICK); k * BRICK + off < u1 - 0.05; k++) {
        const ua0 = Math.max(u0, k * BRICK + off);
        const ua1 = Math.min(u1, (k + 1) * BRICK + off);
        if (ua1 - ua0 < 0.05) continue;
        const c = scale3(alb, 0.93 + 0.14 * hash2(k + (alongX ? 0 : 977), j, 68));
        put(va, ua0, va0, c);
        put(vb, ua1, va0, c);
        put(vc, ua1, va1, c);
        put(vd, ua0, va1, c);
        quad(buf, va, vb, vc, vd, idx, 0, 1, 0);
        if (ua0 > u0 + 0.05) line(ua0, va0, ua0, va1);
      }
    }
  };

  /** A tile split by straight cuts (flags, radial spokes and rings, border course, cave plates), with a joint along each. */
  const cutTile = (buf: Buf, idx: number, cx: number, cy: number, x0: number, z0: number, x1: number, z1: number, y: number, alb: number[], lay: SlabLayout): void => {
    const rid = plan.roomIds[idx]!;
    const room = rid >= 0 ? plan.rooms[rid] : undefined;
    const sides = [0, 1, 2, 3].map((d) => kindAt(cx + DIRS[d]![0], cy + DIRS[d]![1]) === CellKind.Wall);
    if (lay === 'border' && !sides.some(Boolean)) {
      slabs(buf, idx, cx, cy, x0, z0, x1, z1, y, alb);
      return;
    }
    const cuts = tileCuts(lay, plan.seed, cx, cy, x0, z0, x1, z1, room ? { cx: room.center.x, cy: room.center.y } : undefined, sides);
    let pieces: { poly: [number, number][]; mul: number }[] = [{ poly: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], mul: 1 }];
    for (const c of cuts) {
      const next: typeof pieces = [];
      for (const pc of pieces) {
        const [a, b] = splitPoly(pc.poly, c.px, c.pz, c.dx, c.dz);
        const area = (q: [number, number][]): number => {
          let s2 = 0;
          for (let i = 0; i < q.length; i++) s2 += q[i]![0] * q[(i + 1) % q.length]![1] - q[(i + 1) % q.length]![0] * q[i]![1];
          return Math.abs(s2) / 2;
        };
        if (area(a) < 0.02 || area(b) < 0.02) {
          next.push(pc);
          continue;
        }
        const sideOf = (q: [number, number][], rx: number, rz: number): boolean => {
          let sx = 0;
          let sz = 0;
          for (const p of q) {
            sx += p[0];
            sz += p[1];
          }
          const s0 = c.dx * (rz - c.pz) - c.dz * (rx - c.px);
          return (c.dx * (sz / q.length - c.pz) - c.dz * (sx / q.length - c.px)) * s0 > 0;
        };
        const ma = c.ref && c.mul ? (sideOf(a, c.ref[0], c.ref[1]) ? c.mul : 1) : 1;
        const mb = c.ref && c.mul ? (sideOf(b, c.ref[0], c.ref[1]) ? c.mul : 1) : 1;
        next.push({ poly: a, mul: pc.mul * ma }, { poly: b, mul: pc.mul * mb });
      }
      pieces = next;
    }
    const plates = lay === 'plates';
    pieces.forEach((pc, k) => {
      const c = scale3(alb, pc.mul * (plates ? 0.86 + 0.28 * hash2(cx * 5 + k, cy, 69) : 0.94 + 0.12 * hash2(cx * 5 + k, cy, 69)));
      const q = pc.poly;
      for (let i = 1; i + 1 < q.length; i++) {
        setV(va, q[0]![0], y, q[0]![1], c, 1);
        setV(vb, q[i]![0], y, q[i]![1], c, 1);
        setV(vc, q[i + 1]![0], y, q[i + 1]![1], c, 1);
        tri(buf, va, vb, vc, idx, 0, 1, 0);
      }
    });
    const joint = jointC ? mix3(scale3(alb, 0.7), jointC, 0.6) : scale3(alb, plates ? 0.55 : 0.48);
    for (const c of cuts) {
      const ch = chordOf(c.px, c.pz, c.dx, c.dz, x0, z0, x1, z1);
      if (ch) strip(buf, idx, ch[0][0], ch[0][1], ch[1][0], ch[1][1], plates ? 0.03 : 0.022, plates ? 0.03 : 0.022, y + 0.003, joint);
    }
  };

  /**
   * An organic crack: a random walk of short segments that tapers to a hairline, with forks that fork again, a chipped
   * rim that wanders from side to side, and a size class (mostly hairlines, some medium cracks, the odd long fissure).
   * It starts at the tile edge nearest a wall when there is one (damage creeps in from the walls), and turns back or
   * stops where it would leave the tile rather than running along the edge.
   */
  const organicCrack = (buf: Buf, idx: number, cx: number, cy: number, x0: number, z0: number, x1: number, z1: number, y: number, alb: number[], wallDir: number): void => {
    const core = mix3(alb, crackC, 0.82);
    const rim = mix3(alb, rimC, 0.45);
    let seed = (Math.floor(hash2(cx, cy, 80) * 4294967296) ^ 0x9e3779b9) >>> 0;
    const rnd = (): number => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const lo = 0.06;
    const inside = (x: number, z: number): boolean => x > x0 + lo && x < x1 - lo && z > z0 + lo && z < z1 - lo;
    const r = rnd();
    // Size class: segments, start width, and how many forks it may throw.
    const [segs, w0, forks] = r < 0.55 ? [3 + Math.floor(rnd() * 3), 0.03, 0] : r < 0.88 ? [6 + Math.floor(rnd() * 3), 0.05, 1] : [9 + Math.floor(rnd() * 4), 0.072, 2];
    const cxm = (x0 + x1) / 2;
    const czm = (z0 + z1) / 2;
    const edge = wallDir >= 0 ? wallDir : Math.floor(rnd() * 4);
    const along = (rnd() - 0.5) * 1.3;
    const sx = edge === 1 ? x1 - lo - 0.01 : edge === 3 ? x0 + lo + 0.01 : cxm + along;
    const sz = edge === 2 ? z1 - lo - 0.01 : edge === 0 ? z0 + lo + 0.01 : czm + along;
    const walk = (px: number, pz: number, ang: number, n: number, w: number, forksLeft: number, depth: number): void => {
      let side = rnd() < 0.5 ? 1 : -1;
      for (let i = 0; i < n; i++) {
        const len = 0.11 + 0.15 * rnd();
        // Mostly gentle wander, now and then a sharp kink.
        ang += (rnd() - 0.5) * (rnd() < 0.18 ? 1.6 : 0.7);
        let nx = px + Math.cos(ang) * len;
        let nz = pz + Math.sin(ang) * len;
        if (!inside(nx, nz)) {
          // Turn back toward the middle of the tile once; a crack that still can't continue ends here.
          ang = Math.atan2(czm - pz, cxm - px) + (rnd() - 0.5) * 1.2;
          nx = px + Math.cos(ang) * len;
          nz = pz + Math.sin(ang) * len;
          if (!inside(nx, nz) || rnd() < 0.3) return;
        }
        const t = (i + 1) / n;
        const nw = Math.max(0.006, w * Math.pow(1 - t, 0.85));
        const cw = i === 0 ? w : Math.max(0.006, w * Math.pow(1 - i / n, 0.85));
        // Start each segment a little behind the joint so bends don't open gaps.
        const sl = Math.hypot(nx - px, nz - pz) || 1;
        const bx = px - ((nx - px) / sl) * cw * 0.9;
        const bz = pz - ((nz - pz) / sl) * cw * 0.9;
        if (crackGlowC) strip(glowBuf, idx, bx, bz, nx, nz, cw, nw, y + 0.004 + depth * 0.0002, crackGlowC, 1, true);
        else strip(buf, idx, bx, bz, nx, nz, cw, nw, y + 0.004 + depth * 0.0002, core);
        // Jagged chipped rim: uneven width, and it sometimes swaps sides.
        if (rnd() < 0.3) side = -side;
        if (cw > 0.012 && rnd() < 0.8) {
          const l = Math.hypot(nx - px, nz - pz) || 1;
          const off = cw + 0.012 + 0.01 * rnd();
          const ox = (-(nz - pz) / l) * off * side;
          const oz = ((nx - px) / l) * off * side;
          const rw = 0.006 + 0.012 * rnd();
          strip(buf, idx, px + ox, pz + oz, nx + ox * 0.8, nz + oz * 0.8, rw, rw * 0.4, y + 0.0035, rim);
        }
        if (forksLeft > 0 && i >= 1 && i < n - 1 && rnd() < 0.35) {
          forksLeft--;
          const fa = ang + (rnd() < 0.5 ? 1 : -1) * (0.55 + 0.6 * rnd());
          walk(nx, nz, fa, Math.max(2, Math.floor((n - i) * (0.4 + 0.3 * rnd()))), nw * 0.75, depth === 0 ? 1 : 0, depth + 1);
        }
        px = nx;
        pz = nz;
      }
    };
    walk(sx, sz, Math.atan2(czm - sz, cxm - sx) + (rnd() - 0.5) * 1.0, segs, w0, forks, 0);
  };

  /** Grime along the foot of a wall on side d: the `grime` multiplier at the wall, fading to nothing `depth` in. */
  const grimeEdge = (idx: number, d: number, x0: number, z0: number, x1: number, z1: number, y: number, depth: number, gmul: number[] = grimeMul): void => {
    const yy = y + 0.006;
    let ax: number, az: number, bx: number, bz: number, ix: number, iz: number;
    if (d === 0) { ax = x0; az = z0; bx = x1; bz = z0; ix = 0; iz = depth; }
    else if (d === 1) { ax = x1; az = z0; bx = x1; bz = z1; ix = -depth; iz = 0; }
    else if (d === 2) { ax = x1; az = z1; bx = x0; bz = z1; ix = 0; iz = -depth; }
    else { ax = x0; az = z1; bx = x0; bz = z0; ix = depth; iz = 0; }
    setM(va, ax, yy, az, gmul);
    setM(vb, bx, yy, bz, gmul);
    setM(vc, bx + ix, yy, bz + iz, WHITE);
    setM(vd, ax + ix, yy, az + iz, WHITE);
    quad(decalBuf, va, vb, vc, vd, idx, 0, 1, 0);
  };

  /** A soft round contact shadow, multiplied onto the floor: `shadow` at the centre, nothing at radius r. */
  const disc = (idx: number, x: number, z: number, r: number, y: number, wobble: number, salt: number, strength = 1): void => {
    const n = 16;
    const core = mix3(WHITE, shadowMul, strength);
    const mid = mix3(core, WHITE, 0.3);
    const rad = (i: number): number => r * (1 + (hash2(salt, i % n, 7) - 0.5) * wobble);
    const ang = (i: number): number => (i / n) * Math.PI * 2 + (hash2(salt, i % n, 8) - 0.5) * 0.25;
    for (let i = 0; i < n; i++) {
      const a0 = ang(i);
      const a1 = ang(i + 1);
      const r0 = rad(i);
      const r1 = rad(i + 1);
      // The inner 55% keeps most of the darkness, then it fades out: a soft edge rather than a cone.
      setM(va, x, y, z, core);
      setM(vb, x + Math.cos(a0) * r0 * 0.55, y, z + Math.sin(a0) * r0 * 0.55, mid);
      setM(vc, x + Math.cos(a1) * r1 * 0.55, y, z + Math.sin(a1) * r1 * 0.55, mid);
      tri(decalBuf, va, vb, vc, idx, 0, 1, 0);
      setM(va, x + Math.cos(a0) * r0, y, z + Math.sin(a0) * r0, WHITE);
      setM(vd, x + Math.cos(a1) * r1, y, z + Math.sin(a1) * r1, WHITE);
      quad(decalBuf, vb, va, vd, vc, idx, 0, 1, 0);
    }
  };

  for (let cy = 0; cy < H; cy++) {
    for (let cx = 0; cx < W; cx++) {
      const idx = cy * W + cx;
      const k = kinds[idx]!;
      const x0 = cx * CELL;
      const z0 = cy * CELL;
      const x1 = x0 + CELL;
      const z1 = z0 + CELL;
      if (k === CellKind.Void) {
        if (fol && massTop[idx]! === massTop[idx]!) {
          curBase = massBase[idx]!;
          foliageCell(chunkOf(cx, cy), idx, cx, cy, massTop[idx]!, fol);
          curBase = -999;
        }
        continue;
      }
      if (k === CellKind.Chasm) {
        chasmCells.push(idx);
        continue;
      }

      const buf = chunkOf(cx, cy);

      if (k === CellKind.Wall) {
        const top = wallTop(cx, cy);
        curBase = wallBase[idx]!;
        if (fol) {
          foliageCell(buf, idx, cx, cy, top, fol);
          curBase = -999;
          continue;
        }
        const alb = mix3(wA, wB, hash2(cx, cy, 2));
        const corner = (i: number, j: number): Pt3 => [
          i * CELL + cornerDXZ(i, j, 0),
          top + cornerDY(i, j),
          j * CELL + cornerDXZ(i, j, 1),
        ];
        const c00 = corner(cx, cy);
        const c10 = corner(cx + 1, cy);
        const c11 = corner(cx + 1, cy + 1);
        const c01 = corner(cx, cy + 1);
        const capAlb = scale3(capC, 1 + 0.5 * hash2(cx, cy, 4));
        setV(va, c00[0], c00[1], c00[2], capAlb, 0.9);
        setV(vb, c10[0], c10[1], c10[2], capAlb, 0.9);
        setV(vc, c11[0], c11[1], c11[2], capAlb, 0.9);
        setV(vd, c01[0], c01[1], c01[2], capAlb, 0.9);
        quad(buf, va, vb, vc, vd, idx, 0, 1, 0);
        const edges: [Pt3, Pt3, [number, number], [number, number]][] = [
          [c00, c10, [x0, z0], [x1, z0]],
          [c10, c11, [x1, z0], [x1, z1]],
          [c11, c01, [x1, z1], [x0, z1]],
          [c01, c00, [x0, z1], [x0, z0]],
        ];
        for (let d = 0; d < 4; d++) {
          const nx = cx + DIRS[d]![0];
          const ny = cy + DIRS[d]![1];
          const nk = kindAt(nx, ny);
          const [pa, pb, ga, gb] = edges[d]!;
          let bands: Band[] | null = null;
          let botA = 0;
          let botB = 0;
          let gA = ga;
          let gB = gb;
          if (isWalkKind(nk)) {
            bands = surf?.wallActive ? BANDS_WALL_SURF : BANDS_WALL[style]!;
            botA = botB = surface(nx, ny);
          } else if (nk === CellKind.Chasm) {
            const ref = refMax[idx]!;
            const fadeTop = (ref > -1e9 ? Math.max(ref, 0) : 0) + wallH;
            fadeFace(buf, idx, pa, pb, ga, gb, Math.min(0, elevAt(cx, cy)) - CLIFF_DROP, fadeTop, alb, DIRS[d]![0], DIRS[d]![1]);
            continue;
          } else if (nk === CellKind.Wall) {
            const nt = wallTop(nx, ny);
            if (top - nt > 0.01) {
              bands = BANDS_WALL[style]!;
              // Vertical step continuous with the neighbour's jittered cap.
              botA = nt + (pa[1] - top);
              botB = nt + (pb[1] - top);
              gA = [pa[0], pa[2]];
              gB = [pb[0], pb[2]];
            }
          }
          if (!bands) continue;
          side(buf, idx, pa, pb, gA, gB, botA, botB, bands, alb, DIRS[d]![0], DIRS[d]![1], 0.18);
        }
        curBase = -999;
        continue;
      }

      // Floor, Door, Water
      tintFn = fields && !surfMask ? wearTint : null;
      const g = surface(cx, cy);
      minElev = Math.min(minElev, g);
      let alb: number[];
      let cracked = false;
      let carpet = false;
      let off = 0;
      let isBridge = false;
      if (k === CellKind.Water) alb = bedC;
      else {
        const hA = hash2(cx, cy, 1);
        const hB = hash2(cx, cy, 3);
        let nearWall = false;
        let chasmN = 0;
        for (let d = 0; d < 4; d++) {
          const nk = kindAt(cx + DIRS[d]![0], cy + DIRS[d]![1]);
          if (nk === CellKind.Wall) nearWall = true;
          if (nk === CellKind.Chasm) chasmN++;
        }
        if (look.id === 'warrens') {
          // Packed earth with stone patches, darker toward walls.
          alb = mix3(fA, fB, vnoise(cx * 0.45, cy * 0.45));
          const patch = vnoise(cx * 0.3 + 40, cy * 0.3 + 7);
          if (patch > 0.58) alb = mix3(alb, stoneGrey, Math.min(1, (patch - 0.58) * 5) * 0.8);
          alb = scale3(alb, 0.84 + 0.3 * hB);
          if (nearWall) alb = scale3(alb, 0.8);
        } else if (fol) {
          // Grass and leaf litter: soft drifting patches, no tile cracks.
          alb = mix3(fA, fB, clamp(vnoise(cx * 0.35 + 17, cy * 0.35 + 3) * 0.8 + hA * 0.35 - 0.1, 0, 1));
          alb = scale3(alb, 0.9 + 0.2 * hB);
          if (nearWall) alb = scale3(alb, 0.86);
        } else {
          alb = scale3(mix3(fA, fB, hA), 0.88 + 0.24 * hB);
          // With floor detail, damage gathers where it makes sense: by walls and around heavy things.
          const crackChance = detail ? (0.035 + (nearWall ? 0.14 : 0) + (heavyNear(cx, cy) ? 0.16 : 0)) * (detail.crackRate ?? 1) * (fields ? crackMultiplier(fields, idx, wear!) : 1) : 0.07;
          cracked = hash2(cx, cy, 51) < crackChance;
          if (cracked && !detail) alb = scale3(alb, 0.72);
          if (hash2(cx, cy, 52) < 0.06) off = (hash2(cx, cy, 53) - 0.5) * 0.05;
          if (cryptCarpetAt(cx, cy)) {
            alb = scale3(mix3(carpetC, alb, 0.22), 0.85 + 0.25 * hB);
            cracked = false;
            carpet = true;
          }
        }
        if (k === CellKind.Door) alb = mix3(alb, woodC, 0.65);
        // Bridge: floor with chasm on both sides along one axis reads as wooden planks.
        const chasmNS = kindAt(cx, cy - 1) === CellKind.Chasm && kindAt(cx, cy + 1) === CellKind.Chasm;
        const chasmEW = kindAt(cx - 1, cy) === CellKind.Chasm && kindAt(cx + 1, cy) === CellKind.Chasm;
        if (chasmNS || chasmEW) {
          isBridge = true;
          alb = scale3(mix3(bridgeWood, alb, 0.12), 0.85 + 0.3 * hB);
        }
      }
      if (cx === plan.entrance.x && cy === plan.entrance.y) alb = mix3(alb, stoneC, 0.5);
      // With generated surfaces the stone pattern runs on across cell edges, so the bevel between cells is nearly invisible.
      const groove = scale3(alb, surf ? 1 - (1 - look.groove) * 0.2 : look.groove);
      const yi = g + 0.04 + off;
      const plainStone = !!detail && k === CellKind.Floor && !isBridge && !carpet;
      const lay: SlabLayout = !plainStone || surf ? 'plain' : !rich ? (detail.slabs ? 'classic' : 'plain') : layoutAt(idx);
      if (plainStone && lay === 'bond') bondTile(buf, idx, cx, cy, x0 + INSET, z0 + INSET, x1 - INSET, z1 - INSET, yi, alb, hash2(plan.roomIds[idx]!, plan.seed, 5) < 0.5);
      else if (plainStone && (lay === 'flag' || lay === 'plates' || lay === 'radial' || lay === 'border')) cutTile(buf, idx, cx, cy, x0 + INSET, z0 + INSET, x1 - INSET, z1 - INSET, yi, alb, lay);
      else if (plainStone && detail.slabs && !surf) slabs(buf, idx, cx, cy, x0 + INSET, z0 + INSET, x1 - INSET, z1 - INSET, yi, alb);
      else {
        setV(va, x0 + INSET, yi, z0 + INSET, alb, 1);
        setV(vb, x1 - INSET, yi, z0 + INSET, alb, 1);
        setV(vc, x1 - INSET, yi, z1 - INSET, alb, 1);
        setV(vd, x0 + INSET, yi, z1 - INSET, alb, 1);
        quad(buf, va, vb, vc, vd, idx, 0, 1, 0);
      }
      if (k !== CellKind.Water) topY[idx] = yi;
      if (detail && k !== CellKind.Water && !isBridge) {
        let wallDir = -1;
        // Worn routes keep their wall edges cleaner; edge-heavy themes let grime creep further in.
        const wornHere = fields ? clamp(fields.worn[idx]! * wear!.worn, 0, 1) : 0;
        const gk = (wear ? 0.7 + 0.45 * wear.edge : 1) * (1 - 0.5 * wornHere);
        const gm = mix3(WHITE, grimeMul, 1 - 0.45 * wornHere);
        for (let d = 0; d < 4; d++) {
          if (kindAt(cx + DIRS[d]![0], cy + DIRS[d]![1]) !== CellKind.Wall) continue;
          if (!surfMask) grimeEdge(idx, d, x0 + INSET, z0 + INSET, x1 - INSET, z1 - INSET, yi, detail.grimeDepth * gk, gm);
          if (wallDir < 0 || hash2(cx, cy, 80 + d) < 0.5) wallDir = d;
        }
        if (cracked && plainStone) organicCrack(buf, idx, cx, cy, x0 + INSET, z0 + INSET, x1 - INSET, z1 - INSET, yi, alb, wallDir);
      }
      if (cracked && !detail) {
        const a0 = hash2(cx, cy, 54) * 6.28;
        let px = x0 + 1 + Math.cos(a0) * 0.7;
        let pz = z0 + 1 + Math.sin(a0) * 0.7;
        const cc = scale3(alb, 0.35);
        for (let seg = 0; seg < 3; seg++) {
          const ang = a0 + Math.PI + (hash2(cx, cy, 55 + seg) - 0.5) * 1.6;
          const nx2 = Math.min(x1 - 0.12, Math.max(x0 + 0.12, px + Math.cos(ang) * 0.55));
          const nz2 = Math.min(z1 - 0.12, Math.max(z0 + 0.12, pz + Math.sin(ang) * 0.55));
          const ex = -(nz2 - pz);
          const ez = nx2 - px;
          const el = Math.hypot(ex, ez) || 1;
          const w2 = 0.035;
          const yc = yi + 0.004;
          setV(va, px + (ex / el) * w2, yc, pz + (ez / el) * w2, cc, 1);
          setV(vb, nx2 + (ex / el) * w2, yc, nz2 + (ez / el) * w2, cc, 1);
          setV(vc, nx2 - (ex / el) * w2, yc, nz2 - (ez / el) * w2, cc, 1);
          setV(vd, px - (ex / el) * w2, yc, pz - (ez / el) * w2, cc, 1);
          quad(buf, va, vb, vc, vd, idx, 0, 1, 0);
          px = nx2;
          pz = nz2;
        }
      }
      if (isBridge) {
        const railC = scale3(woodC, 0.75);
        for (let d = 0; d < 4; d++) {
          if (kindAt(cx + DIRS[d]![0], cy + DIRS[d]![1]) !== CellKind.Chasm) continue;
          const o0 = d === 0 ? [x0, z0] : d === 1 ? [x1 - 0.1, z0] : d === 2 ? [x0, z1 - 0.1] : [x0, z0];
          const horiz = d === 0 || d === 2;
          const bx0 = o0[0]!;
          const bz0 = o0[1]!;
          box(buf, idx, bx0, g + 0.3, bz0, bx0 + (horiz ? CELL : 0.1), g + 0.42, bz0 + (horiz ? 0.1 : CELL), railC);
          box(buf, idx, bx0, g, bz0, bx0 + 0.12, g + 0.42, bz0 + 0.12, railC);
        }
      }
      const O: [number, number][] = [
        [x0, z0],
        [x1, z0],
        [x1, z1],
        [x0, z1],
      ];
      const In: [number, number][] = [
        [x0 + INSET, z0 + INSET],
        [x1 - INSET, z0 + INSET],
        [x1 - INSET, z1 - INSET],
        [x0 + INSET, z1 - INSET],
      ];
      for (let d = 0; d < 4; d++) {
        const o0 = O[d]!;
        const o1 = O[(d + 1) % 4]!;
        const i0 = In[d]!;
        const i1 = In[(d + 1) % 4]!;
        // With generated surfaces the bevel between two cells at one height lies almost flat, so it does not catch light as a straight line.
        const nx = cx + DIRS[d]![0];
        const ny = cy + DIRS[d]![1];
        const flat = !!surf && isWalkKind(kindAt(nx, ny)) && Math.abs(surface(nx, ny) - g) < 0.01;
        const gy = flat ? yi - 0.008 : g;
        setV(va, o0[0], gy, o0[1], groove, 1);
        setV(vb, o1[0], gy, o1[1], groove, 1);
        setV(vc, i1[0], yi, i1[1], alb, flat ? 1 : 0.85);
        setV(vd, i0[0], yi, i0[1], alb, flat ? 1 : 0.85);
        quad(buf, va, vb, vc, vd, idx, flat ? 0 : DIRS[d]![0] * 0.4, 1, flat ? 0 : DIRS[d]![1] * 0.4);
      }
      for (let d = 0; d < 4; d++) {
        const nx = cx + DIRS[d]![0];
        const ny = cy + DIRS[d]![1];
        const nk = kindAt(nx, ny);
        if (nk === CellKind.Wall) continue;
        const o0 = O[d]!;
        const o1 = O[(d + 1) % 4]!;
        let bands: Band[] | null = null;
        let bot = 0;
        if (nk === CellKind.Chasm && isBridge) {
          // A bridge is a thin plank deck: a slim wooden edge, then open void.
          const o0c = O[d]!;
          const o1c = O[(d + 1) % 4]!;
          side(buf, idx, [o0c[0], g, o0c[1]], [o1c[0], g, o1c[1]], o0c, o1c, g - 0.3, g - 0.3, [[0, 1, 0.8, 0.5]], scale3(alb, 0.7), DIRS[d]![0], DIRS[d]![1], 0.1);
          continue;
        }
        if (nk === CellKind.Chasm) {
          const o0c = O[d]!;
          const o1c = O[(d + 1) % 4]!;
          fadeFace(buf, idx, [o0c[0], g, o0c[1]], [o1c[0], g, o1c[1]], o0c, o1c, g - 24, g, mix3(alb, stoneC, 0.35), DIRS[d]![0], DIRS[d]![1]);
          continue;
        } else if (nk === CellKind.Void) {
          bands = BANDS_CLIFF;
          bot = g - 3;
        } else if (isWalkKind(nk)) {
          const sh = surface(nx, ny);
          if (g - sh > 0.05) {
            bands = BANDS_RISER;
            bot = sh;
          }
        }
        if (!bands) continue;
        const wet = isWalkKind(nk) && nk === CellKind.Water && k !== CellKind.Water && pools !== null && poolAt(nx, ny)!.cls !== 'island';
        side(buf, idx, [o0[0], g, o0[1]], [o1[0], g, o1[1]], o0, o1, bot, bot, bands, wet ? scale3(mix3(alb, stoneC, 0.35), 0.62) : mix3(alb, stoneC, 0.35), DIRS[d]![0], DIRS[d]![1], 0.1);
      }
      tintFn = null;
      if (k === CellKind.Door) {
        const open = (dx: number, dy: number): boolean => isWalkKind(kindAt(cx + dx, cy + dy));
        const alongX = open(-1, 0) && open(1, 0);
        const alongZ = open(0, -1) && open(0, 1);
        const frame = mix3(stoneC, stoneDark, 0.3);
        const yt = g + 1.5;
        const xm = x0 + 1;
        const zm = z0 + 1;
        if (alongZ && !alongX) {
          box(buf, idx, x0, g, zm - 0.42, x0 + 0.42, yt, zm + 0.42, frame);
          box(buf, idx, x1 - 0.42, g, zm - 0.42, x1, yt, zm + 0.42, frame);
          box(buf, idx, x0, yt, zm - 0.5, x0 + 0.55, yt + 0.12, zm + 0.5, frame);
          box(buf, idx, x1 - 0.55, yt, zm - 0.5, x1, yt + 0.12, zm + 0.5, frame);
        } else if (alongX && !alongZ) {
          box(buf, idx, xm - 0.42, g, z0, xm + 0.42, yt, z0 + 0.42, frame);
          box(buf, idx, xm - 0.42, g, z1 - 0.42, xm + 0.42, yt, z1, frame);
          box(buf, idx, xm - 0.5, yt, z0, xm + 0.5, yt + 0.12, z0 + 0.55, frame);
          box(buf, idx, xm - 0.5, yt, z1 - 0.55, xm + 0.5, yt + 0.12, z1, frame);
        }
      }
      if (k === CellKind.Water && look.ice) {
        // Frozen: a flat opaque sheet in 0.5-unit facets, pale with dark water showing through in patches and cracks.
        const wy = elevAt(cx, cy) - 0.15;
        const iceC = rgbOf(look.ice.color);
        const deepC = rgbOf(look.ice.deep);
        for (let sy = 0; sy < 4; sy++) {
          for (let sx = 0; sx < 4; sx++) {
            const fx = cx * 4 + sx;
            const fy = cy * 4 + sy;
            const n = vnoise(fx * 0.17 + 11, fy * 0.17 + 5);
            const n2 = vnoise(fx * 0.31 + 71, fy * 0.31 + 23);
            let c = scale3(iceC, 0.9 + 0.2 * hash2(fx, fy, 7));
            if (n < 0.36) c = mix3(c, deepC, Math.min(1, (0.36 - n) * 4) * 0.8);
            else if (Math.abs(n2 - 0.5) < 0.035) c = mix3(c, deepC, 0.7);
            else if (n > 0.66) c = scale3(c, 1.08);
            const qx = x0 + sx * 0.5;
            const qz = z0 + sy * 0.5;
            va[6] = vb[6] = vc[6] = vd[6] = 0;
            setV(va, qx, wy, qz, c, 1);
            setV(vb, qx + 0.5, wy, qz, c, 1);
            setV(vc, qx + 0.5, wy, qz + 0.5, c, 1);
            setV(vd, qx, wy, qz + 0.5, c, 1);
            quad(waterBuf, va, vb, vc, vd, idx, 0, 1, 0);
          }
        }
      } else if (k === CellKind.Water && poolAt(cx, cy)!.cls !== 'island') {
        const ph = poolAt(cx, cy)!;
        const wy = ph.surface;
        const a2 = [0.92 + 0.16 * hash2(cx, cy, 6), 0.92 + 0.16 * hash2(cx, cy, 6), 0.92 + 0.16 * hash2(cx, cy, 6)];
        liquidCells.push(cx, cy, x0 + CELL / 2, z0 + CELL / 2, wy);
        liquidY[idx] = wy;
        const corners: [V, number, number][] = [[va, 0, 0], [vb, 1, 0], [vc, 1, 1], [vd, 0, 1]];
        for (let sy = 0; sy < 2; sy++) {
          for (let sx = 0; sx < 2; sx++) {
            for (const [v, ox, oz] of corners) {
              const qx = x0 + sx + ox;
              const qz = z0 + sy + oz;
              setV(v, qx, wy, qz, a2, 1);
              v[6] = shoreAt(wetKinds, W, H, qx, qz);
              if (ph.cls === 'shelf') v[6] = Math.min(v[6]!, 0.45); // shallow: light, clear water over the floor
            }
            quad(waterBuf, va, vb, vc, vd, idx, 0, 1, 0);
          }
        }
        if (liquidKind === 'marsh') {
          // A few lily pads: small flat discs a hair above the surface (shore -1 = drawn as plain vertex colour).
          const pads = hash2(cx, cy, 91) < 0.7 ? 1 + Math.floor(hash2(cx, cy, 92) * 3) : 0;
          for (let pi = 0; pi < pads; pi++) {
            const px = x0 + 0.35 + hash2(cx, cy, 93 + pi) * (CELL - 0.7);
            const pz = z0 + 0.35 + hash2(cx, cy, 97 + pi) * (CELL - 0.7);
            if (shoreAt(wetKinds, W, H, px, pz) < 0.35) continue;
            const r = 0.2 + hash2(cx, cy, 101 + pi) * 0.14;
            const a0 = hash2(cx, cy, 105 + pi) * 6.28;
            const green = scale3([0.12, 0.34, 0.07], 0.85 + 0.3 * hash2(cx, cy, 109 + pi));
            const SEG = 7;
            for (let sgi = 0; sgi < SEG; sgi++) {
              if (sgi === 0 && hash2(cx, cy, 113 + pi) < 0.6) continue; // the notch
              const t0 = a0 + (sgi / SEG) * 6.2832;
              const t1 = a0 + ((sgi + 1) / SEG) * 6.2832;
              setV(va, px, wy + 0.03, pz, green, 1.05);
              setV(vb, px + Math.cos(t0) * r, wy + 0.03, pz + Math.sin(t0) * r, green, 0.9);
              setV(vc, px + Math.cos(t1) * r, wy + 0.03, pz + Math.sin(t1) * r, green, 0.9);
              va[6] = vb[6] = vc[6] = -1;
              tri(waterBuf, va, vb, vc, idx, 0, 1, 0);
            }
          }
        }
      }
    }
  }

  // Macro features: one continuous room-scale shape per room that has one (fissure, roots, dried channel, glow vein,
  // frost crack, drag trail), drawn as chains of strips that cross tile boundaries.
  const macros: MacroFeature[] = detail && wear && rich ? planMacros(plan, wear, (cx, cy) => heavyAt[cy * W + cx] === 1 || cryptCarpetAt(cx, cy)) : [];
  const drawMacro = (f: MacroFeature): void => {
    const fm = mix3(fA, fB, 0.5);
    const topAt = (px: number, pz: number): number => {
      const cx = Math.floor(px / CELL);
      const cy = Math.floor(pz / CELL);
      let m = NaN;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx;
        const yy = cy + dy;
        if (x < 0 || yy < 0 || x >= W || yy >= H) continue;
        const t = topY[yy * W + x]!;
        if (t === t && !(m >= t)) m = t;
      }
      return m;
    };
    const wood = rgbOf(0x4a3624);
    const woodHi = rgbOf(0x6b4f34);
    const core = f.kind === 'roots' ? mix3(fm, wood, 0.8) : f.kind === 'channel' ? scale3(fm, 0.5) : mix3(fm, crackC, 0.85);
    const rimCol = f.kind === 'roots' ? mix3(fm, woodHi, 0.5) : f.kind === 'channel' ? scale3(fm, 1.25) : mix3(fm, rimC, 0.5);
    const chain = (pts: [number, number][], w0: number, taper: number, depth: number): void => {
      const n = pts.length - 1;
      let side = 1;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const t1 = (i + 1) / n;
        const wA = w0 * (f.kind === 'channel' ? 1 - 0.25 * t : Math.max(0.12, 1 - taper * t));
        const wB = w0 * (f.kind === 'channel' ? 1 - 0.25 * t1 : Math.max(0.12, 1 - taper * t1));
        const px = pts[i]![0] * CELL;
        const pz = pts[i]![1] * CELL;
        const nx = pts[i + 1]![0] * CELL;
        const nz = pts[i + 1]![1] * CELL;
        const mx = (px + nx) / 2;
        const mz = (pz + nz) / 2;
        const ci = Math.floor(mz / CELL) * W + Math.floor(mx / CELL);
        const ty = topAt(mx, mz);
        if (ty !== ty || !(kinds[ci] === CellKind.Floor)) continue;
        const y = ty + 0.006 + depth * 0.0004;
        const cbuf = chunkOf(Math.floor(mx / CELL), Math.floor(mz / CELL));
        const l = Math.hypot(nx - px, nz - pz) || 1;
        const bx = px - ((nx - px) / l) * wA * 0.9;
        const bz = pz - ((nz - pz) / l) * wA * 0.9;
        if (f.kind === 'drag') {
          // A soft trail: darkest on the line, fading to nothing at its sides (multiplied, so it takes the floor's tone).
          const ux = -(nz - pz) / l;
          const uz = (nx - px) / l;
          const mid = mix3(WHITE, grimeMul, 0.85);
          const ww = [wA * (0.8 + 0.4 * hash2(i, ci, 12)), wB * (0.8 + 0.4 * hash2(i + 1, ci, 12))];
          for (const sd of [1, -1]) {
            setM(va, bx, y, bz, mid);
            setM(vb, nx, y, nz, mid);
            setM(vc, nx + ux * ww[1]! * sd, y, nz + uz * ww[1]! * sd, WHITE);
            setM(vd, bx + ux * ww[0]! * sd, y, bz + uz * ww[0]! * sd, WHITE);
            quad(decalBuf, va, vb, vc, vd, ci, 0, 1, 0);
          }
          continue;
        }
        if (f.kind === 'vein' && crackGlowC) {
          strip(cbuf, ci, bx, bz, nx, nz, wA * 1.7, wB * 1.7, y, core);
          strip(glowBuf, ci, bx, bz, nx, nz, wA * 0.85, wB * 0.85, y + 0.004, crackGlowC, 1, true);
          continue;
        }
        if (f.kind === 'channel') {
          for (const sd of [1, -1]) {
            const ox = (-(nz - pz) / l) * (wA + 0.03) * sd;
            const oz = ((nx - px) / l) * (wA + 0.03) * sd;
            strip(cbuf, ci, px + ox, pz + oz, nx + ox, nz + oz, 0.03, 0.03, y - 0.002, rimCol);
          }
        } else if (f.kind !== 'roots' && wA > 0.018 && hash2(i, ci, 13) < 0.8) {
          if (hash2(i, ci, 14) < 0.3) side = -side;
          const off = wA + 0.014 + 0.012 * hash2(i, ci, 15);
          const ox = (-(nz - pz) / l) * off * side;
          const oz = ((nx - px) / l) * off * side;
          strip(cbuf, ci, px + ox, pz + oz, nx + ox * 0.8, nz + oz * 0.8, 0.012, 0.005, y - 0.002, rimCol);
        }
        strip(cbuf, ci, bx, bz, nx, nz, wA, wB, y, f.kind === 'frost' ? mix3(fm, crackC, 0.9) : core);
      }
    };
    const taper = f.kind === 'channel' ? 0 : f.kind === 'drag' ? 0.5 : 0.85;
    chain(f.main, f.width, taper, 0);
    f.branches.forEach((b, k) => chain(b, f.width * 0.6, 0.9, 1 + k));
  };
  tintFn = fields && !surfMask ? wearTint : null;
  for (const f of macros) drawMacro(f);
  tintFn = null;

  // Contact shadows under props, and dust spread under rubble (floor detail only).
  if (detail) {
    const SHADOW: Record<string, number> = {
      // Radii in world units (a cell is 2). Big bases need the most, to show round them.
      statue: 1.05, sarcophagus: 1.25, brazier: 0.62, urn: 0.48, pillar: 1.0, broken_pillar: 0.95, altar: 1.2, rubble: 0.65,
      bones: 0.5, crate: 0.85, barrel: 0.62, fallen_column: 1.2, book_pile: 0.5, skull_pile: 0.55, lectern: 0.6, chest: 0.7,
      // Outdoor props (forest, marsh, peaks). No campfire (it is a light) or snow drift (it is flat).
      gnarled_tree: 0.95, bush: 0.7, log: 0.85, standing_stone: 0.75, mushrooms: 0.45, reeds: 0.5, boulder: 0.95, crystal: 0.5,
    };
    for (const p of plan.props) {
      const r = SHADOW[p.type];
      if (r === undefined) continue;
      const i = p.pos.y * W + p.pos.x;
      const y = topY[i];
      if (y === undefined || y !== y) continue;
      const [sx, sz] = propScatter(p.type, p.pos.x, p.pos.y, true);
      const x = p.pos.x * CELL + CELL / 2 + sx;
      const z = p.pos.y * CELL + CELL / 2 + sz;
      // A shadow may spill past the tile onto its neighbours; it is multiplied, so it sits on whatever is there.
      // Floor clutter (rubble, bones) only gets a faint smudge: it should sit in the floor, not stand out from it.
      disc(i, x, z, r, y + 0.007, 0.15, i * 3 + 2, CLUTTER.has(p.type) ? 0.35 : 1);
    }
  }

  // Chasm glow far below (or, in lava themes, the molten surface a little below the floors).
  const depthY = lava ? lavaY : minElev - CLIFF_DROP - 2;
  for (const idx of chasmCells) {
    const cx = idx % W;
    const cy = (idx / W) | 0;
    const x0 = cx * CELL;
    const z0 = cy * CELL;
    const a = look.sky ? scale3(glowC, 0.9 + 0.2 * vnoise(cx * 0.23 + 3, cy * 0.23 + 9)) : scale3(glowC, 0.35 + 0.65 * hash2(cx, cy, 8));
    for (const v of [va, vb, vc, vd]) {
      v[3] = a[0]!;
      v[4] = a[1]!;
      v[5] = a[2]!;
    }
    va[0] = x0; va[1] = depthY; va[2] = z0;
    vb[0] = x0 + CELL; vb[1] = depthY; vb[2] = z0;
    vc[0] = x0 + CELL; vc[1] = depthY; vc[2] = z0 + CELL;
    vd[0] = x0; vd[1] = depthY; vd[2] = z0 + CELL;
    if (lava) {
      for (const v of [va, vb, vc, vd]) {
        v[3] = 1;
        v[4] = 1;
        v[5] = 1;
      }
      quad(lavaBuf, va, vb, vc, vd, idx, 0, 1, 0);
    } else quad(glowBuf, va, vb, vc, vd, idx, 0, 1, 0);
  }

  // ---- build meshes ------------------------------------------------------
  const group = new Group();
  group.name = 'floor';
  const disposables: { dispose(): void }[] = [];
  const toGeo = (b: Buf): BufferGeometry => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(b.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(b.nor), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(b.col), 3));
    g.setAttribute('cellIdx', new BufferAttribute(new Float32Array(b.cell), 1));
    g.setAttribute('wbase', new BufferAttribute(new Float32Array(b.wb), 1));
    g.setAttribute('aShore', new BufferAttribute(new Float32Array(b.shore), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    disposables.push(g);
    return g;
  };

  const floorMat = new MeshLambertMaterial({ vertexColors: true });
  const fogStyle = fogStyleFor(look);
  fow.patch(floorMat, { occlude: true, hero: true, shroud: fogStyle.mode === 'shroud' ? fogStyle : undefined });
  disposables.push(floorMat);
  if (surf) {
    surf.apply(floorMat);
    disposables.push(surf);
  }
  disposables.push(applyLightPools(floorMat, computeLightMap(plan), plan));
  const solids: Mesh[] = [];
  for (const b of chunks.values()) {
    if (b.pos.length === 0) continue;
    const m = new Mesh(toGeo(b), floorMat);
    m.receiveShadow = true;
    group.add(m);
    solids.push(m);
  }

  // Rugs: above the floor tiles, cracks and wear tint, under the grime and contact shadows (renderOrder 1) and the props.
  const rugs = buildRugs(plan, fow, bake, topH, { rich });
  if (rugs) {
    group.add(rugs.mesh);
    disposables.push(rugs);
  }
  // Wall hangings: flat against wall faces (hidden when the occlusion lowers the wall).
  const hangings = buildHangings(plan, fow, bake, topH, wallBase, { rich });
  if (hangings) {
    group.add(hangings.mesh);
    disposables.push(hangings);
  }
  // Decals: above the rugs, same layers otherwise.
  const decals = buildDecals(plan, fow, bake, topH, { rich });
  if (decals) {
    group.add(decals.mesh);
    disposables.push(decals);
  }

  if (decalBuf.pos.length) {
    // Grime and contact shadows: multiplied onto the floor (white = no change). No fog-of-war patch: the floor under
    // them is already dimmed or hidden, and multiplying keeps it so.
    const dm = new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      blending: MultiplyBlending,
      premultipliedAlpha: true,
      depthWrite: false,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    disposables.push(dm);
    const mesh = new Mesh(toGeo(decalBuf), dm);
    mesh.renderOrder = 1;
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  if (waterBuf.pos.length) {
    // Ice themes: an opaque, unanimated sheet with a faint sheen. Everything else: the shared liquid material (one draw call).
    const wm = look.ice || !liquidKind || liquidKind === 'lava'
      ? new MeshLambertMaterial({ vertexColors: true, emissive: 0x1c2c40 })
      : makeLiquidMaterial(liquidKind, liquidTier, fow, look.waterOpacity / 0.7);
    if (look.ice || !liquidKind || liquidKind === 'lava') fow.patch(wm, {});
    disposables.push(wm);
    const mesh = new Mesh(toGeo(waterBuf), wm);
    mesh.renderOrder = look.ice ? 0 : 1;
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  if (glowBuf.pos.length || lavaBuf.pos.length) {
    if (lava && lavaBuf.pos.length) {
      // One extra draw call: a flat animated slag surface over every chasm cell.
      const lm = makeLavaMaterial(liquidTier, fow, lava.color, lava.crust);
      disposables.push(lm);
      const lmesh = new Mesh(toGeo(lavaBuf), lm);
      lmesh.frustumCulled = false;
      group.add(lmesh);
    }
    if (glowBuf.pos.length) {
      const gm = new MeshBasicMaterial({ vertexColors: true, fog: false });
      fow.patch(gm);
      disposables.push(gm);
      const mesh = new Mesh(toGeo(glowBuf), gm);
      mesh.frustumCulled = false;
      group.add(mesh);
    }
  }

  {
    // Motes hang over the chasm; in ice themes (usually no chasm) snow flakes drift over the walkable floor instead.
    const moteCells: number[] = chasmCells.length ? chasmCells : [];
    if (!moteCells.length && look.ice) for (let i = 0; i < W * H; i++) if (isWalkKind(kinds[i]!)) moteCells.push(i);
    if (!moteCells.length && fol) for (let i = 0; i < W * H; i++) if (isWalkKind(kinds[i]!)) moteCells.push(i);
    const iceFlakes = !chasmCells.length && !!look.ice;
    const groundMotes = !chasmCells.length && !!fol; // pollen, insects: hang low over the clearing
    const n = moteCells.length ? look.moteCount : 0;
    if (n > 0) {
      const pos = new Float32Array(n * 3);
      const col = new Float32Array(n * 3);
      const ci = new Float32Array(n);
      const mc = new Color(look.moteColor);
      for (let i = 0; i < n; i++) {
        const idx = moteCells[Math.floor(hash2(i, 1, 31) * moteCells.length)]!;
        const cx = idx % W;
        const cy = (idx / W) | 0;
        pos[i * 3] = (cx + hash2(i, 2, 32)) * CELL;
        pos[i * 3 + 1] = iceFlakes ? surface(cx, cy) + 0.3 + hash2(i, 3, 33) * 3.2 : groundMotes ? surface(cx, cy) + 0.2 + hash2(i, 3, 33) * 2.2 : look.sky ? depthY + 3 + hash2(i, 3, 33) * (CLIFF_DROP + 8) : lava ? lavaY + 0.4 + hash2(i, 3, 33) * 7 : depthY + 2 + hash2(i, 3, 33) * (CLIFF_DROP + 1);
        pos[i * 3 + 2] = (cy + hash2(i, 4, 34)) * CELL;
        const k = 0.4 + 0.6 * hash2(i, 5, 35);
        col[i * 3] = mc.r * k;
        col[i * 3 + 1] = mc.g * k;
        col[i * 3 + 2] = mc.b * k;
        ci[i] = idx;
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(pos, 3));
      geo.setAttribute('color', new BufferAttribute(col, 3));
      geo.setAttribute('cellIdx', new BufferAttribute(ci, 1));
      disposables.push(geo);
      const pm = new PointsMaterial({
        size: 0.16,
        vertexColors: true,
        transparent: true,
        opacity: 0.85,
        blending: AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      });
      fow.patch(pm, { motes: true });
      disposables.push(pm);
      const pts = new Points(geo, pm);
      pts.frustumCulled = false;
      group.add(pts);
    }
  }

  return {
    group,
    solids,
    floorMaterial: floorMat,
    groundY,
    topH,
    bake,
    rugs,
    hangings,
    decals,
    liquid: liquidKind && liquidCells.length ? { kind: liquidKind, cells: liquidCells, surfaceY: liquidY } : null,
    wallBase,
    surfaces: surf?.stats ?? null,
    dispose() {
      for (const d of disposables) d.dispose();
      group.clear();
    },
  };
}

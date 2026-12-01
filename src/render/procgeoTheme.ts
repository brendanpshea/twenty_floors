import { BufferAttribute, BufferGeometry, Color, Euler, IcosahedronGeometry, Matrix4, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Shared helpers for procedurally built props: seeded rng, value noise, a flat-shaded triangle soup with vertex colours,
 * lathes, tapered tubes along bezier curves, noise-displaced spheres, Poisson disc sampling and colour ramps.
 * Everything is a pure function of its inputs (and the seed), so the geometry is deterministic.
 */

export type V3 = [number, number, number];
export type RGB = [number, number, number];

export interface PG {
  lit: BufferGeometry | null;
  glow: BufferGeometry | null;
  glowKind?: 'flame' | 'steady';
}

export function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ihash = (x: number, y: number, z: number, s: number): number => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647) + Math.imul(s, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Smooth value noise in 0..1. */
export function noise3(x: number, y: number, z: number, seed = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const c = (a: number, b: number, d: number): number => ihash(xi + a, yi + b, zi + d, seed);
  const l = (p: number, q: number, t: number): number => p + (q - p) * t;
  return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v), l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w);
}

export const rgb = (hex: number): RGB => {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
};
export const mixc = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const scalec = (a: RGB, s: number): RGB => [a[0] * s, a[1] * s, a[2] * s];
/** Piecewise-linear colour ramp over t in 0..1 (stops evenly spaced). */
export function ramp(stops: RGB[], t: number): RGB {
  const x = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1);
  const i = Math.floor(x);
  return mixc(stops[i]!, stops[i + 1]!, x - i);
}

export const bezier = (a: V3, b: V3, c: V3, d: V3, t: number): V3 => {
  const u = 1 - t;
  const k0 = u * u * u, k1 = 3 * u * u * t, k2 = 3 * u * t * t, k3 = t * t * t;
  return [k0 * a[0] + k1 * b[0] + k2 * c[0] + k3 * d[0], k0 * a[1] + k1 * b[1] + k2 * c[1] + k3 * d[1], k0 * a[2] + k1 * b[2] + k2 * c[2] + k3 * d[2]];
};

/** Poisson-ish disc sampling (dart throwing): up to n points inside radius R, at least `minD` apart. */
export function poissonDisc(r: () => number, n: number, R: number, minD: number): [number, number][] {
  const out: [number, number][] = [];
  for (let tries = 0; tries < n * 12 && out.length < n; tries++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * R;
    const p: [number, number] = [Math.cos(a) * d, Math.sin(a) * d];
    if (out.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) >= minD)) out.push(p);
  }
  return out;
}

const LIGHT = [0.4, 0.8, 0.45];
const LL = Math.hypot(LIGHT[0]!, LIGHT[1]!, LIGHT[2]!);

/** Triangle soup with per-vertex colour. With `bake`, the facet shade is multiplied in (for unlit glow parts). */
export class Soup {
  pos: number[] = [];
  col: number[] = [];
  constructor(private bake = false) {}
  tri(a: V3, b: V3, c: V3, ca: RGB, cb: RGB = ca, cc: RGB = ca): this {
    let sh = 1;
    if (this.bake) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      sh = 0.65 + 0.5 * Math.max(0, (nx * LIGHT[0]! + ny * LIGHT[1]! + nz * LIGHT[2]!) / LL);
    }
    for (const [p, k] of [[a, ca], [b, cb], [c, cc]] as const) {
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(k[0] * sh, k[1] * sh, k[2] * sh);
    }
    return this;
  }
  quad(a: V3, b: V3, c: V3, d: V3, ca: RGB, cb: RGB = ca, cc: RGB = ca, cd: RGB = ca): this {
    return this.tri(a, b, c, ca, cb, cc).tri(a, c, d, ca, cc, cd);
  }
  /** Rotate (Euler xyz), scale then translate every vertex added since `from` (a value of `pos.length` taken earlier). */
  place(from: number, o: { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; s?: number }): this {
    const m = new Matrix4().compose(new Vector3(o.x ?? 0, o.y ?? 0, o.z ?? 0), new Quaternion().setFromEuler(new Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)), new Vector3(o.s ?? 1, o.s ?? 1, o.s ?? 1));
    const v = new Vector3();
    for (let i = from; i < this.pos.length; i += 3) {
      v.set(this.pos[i]!, this.pos[i + 1]!, this.pos[i + 2]!).applyMatrix4(m);
      this.pos[i] = v.x; this.pos[i + 1] = v.y; this.pos[i + 2] = v.z;
    }
    return this;
  }
  get empty(): boolean {
    return this.pos.length === 0;
  }
  geo(): BufferGeometry | null {
    if (this.empty) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.computeVertexNormals();
    return g;
  }
}

/** Merge geometries sharing position, normal and color attributes (GeoBuilder.build() and Soup.geo() qualify). */
export function mergeGeos(...gs: (BufferGeometry | null)[]): BufferGeometry | null {
  const list = gs.filter((g): g is BufferGeometry => !!g);
  if (list.length === 0) return null;
  if (list.length === 1) return list[0]!;
  const m = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  return m;
}

export interface LatheOpts {
  /** Radial noise amplitude as a fraction of the radius. */
  noise?: number;
  seed?: number;
  /** Offset of the lathe's axis. */
  at?: V3;
  /** Colour from profile position t (0..1), angle (radians) and ring index. */
  color: (t: number, ang: number, ring: number) => RGB;
  /** Extra stretch on x / z, for oval caps. */
  sx?: number;
  sz?: number;
  /** Close the first / last ring to its axis with a fan. */
  capBottom?: boolean;
  capTop?: boolean;
  /** Per-angle radius multiplier (e.g. a wavy rim). */
  wobble?: (ang: number, t: number) => number;
}

/** Surface of revolution through (radius, height) rings, with noisy radii. Outward faces are counter-clockwise. */
export function lathe(s: Soup, profile: [number, number][], seg: number, o: LatheOpts): void {
  const at = o.at ?? [0, 0, 0];
  const n = profile.length;
  const ring = (i: number): V3[] => {
    const [r, y] = profile[i]!;
    const out: V3[] = [];
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const nz = o.noise ? 1 + o.noise * (noise3(Math.cos(a) * 1.7 + i * 3.1, y * 2.3, Math.sin(a) * 1.7, o.seed ?? 0) * 2 - 1) : 1;
      const rr = r * nz * (o.wobble ? o.wobble(a, i / (n - 1)) : 1);
      out.push([at[0] + Math.cos(a) * rr * (o.sx ?? 1), at[1] + y, at[2] + Math.sin(a) * rr * (o.sz ?? 1)]);
    }
    return out;
  };
  let prev = ring(0);
  const colOf = (i: number, k: number): RGB => o.color(i / (n - 1), (k / seg) * Math.PI * 2, i);
  if (o.capBottom) {
    const c: V3 = [at[0], at[1] + profile[0]![1], at[2]];
    for (let k = 0; k < seg; k++) s.tri(c, prev[k]!, prev[(k + 1) % seg]!, colOf(0, k), colOf(0, k), colOf(0, (k + 1) % seg));
  }
  for (let i = 1; i < n; i++) {
    const cur = ring(i);
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      s.quad(prev[k2]!, prev[k]!, cur[k]!, cur[k2]!, colOf(i - 1, k2), colOf(i - 1, k), colOf(i, k), colOf(i, k2));
    }
    prev = cur;
  }
  if (o.capTop) {
    const c: V3 = [at[0], at[1] + profile[n - 1]![1], at[2]];
    for (let k = 0; k < seg; k++) s.tri(c, prev[(k + 1) % seg]!, prev[k]!, colOf(n - 1, k), colOf(n - 1, (k + 1) % seg), colOf(n - 1, k));
  }
}

export interface TubeOpts {
  color: (t: number, k: number) => RGB;
  noise?: number;
  seed?: number;
  capEnd?: boolean;
  capStart?: boolean;
}

/** Tapered tube along a polyline: `radii[i]` at `pts[i]`, `seg` sides. */
export function tube(s: Soup, pts: V3[], radii: number[], seg: number, o: TubeOpts): void {
  const n = pts.length;
  const rings: V3[][] = [];
  let up: V3 = [0, 1, 0];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(n - 1, i + 1)]!;
    let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2];
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;
    if (Math.abs(ty) > 0.95) up = [1, 0, 0];
    // basis u = up x t, v = t x u
    let ux = up[1] * tz - up[2] * ty, uy = up[2] * tx - up[0] * tz, uz = up[0] * ty - up[1] * tx;
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
    const ring: V3[] = [];
    for (let k = 0; k < seg; k++) {
      const an = (k / seg) * Math.PI * 2;
      const nz = o.noise ? 1 + o.noise * (noise3(Math.cos(an) * 1.3 + i, Math.sin(an) * 1.3, i * 0.7, o.seed ?? 0) * 2 - 1) : 1;
      const r = radii[i]! * nz;
      const c = Math.cos(an) * r, d = Math.sin(an) * r;
      ring.push([pts[i]![0] + ux * c + vx * d, pts[i]![1] + uy * c + vy * d, pts[i]![2] + uz * c + vz * d]);
    }
    rings.push(ring);
  }
  const col = (i: number, k: number): RGB => o.color(i / Math.max(1, n - 1), k);
  for (let i = 1; i < n; i++) {
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      s.quad(rings[i - 1]![k]!, rings[i - 1]![k2]!, rings[i]![k2]!, rings[i]![k]!, col(i - 1, k), col(i - 1, k2), col(i, k2), col(i, k));
    }
  }
  if (o.capEnd) for (let k = 0; k < seg; k++) s.tri(pts[n - 1]!, rings[n - 1]![k]!, rings[n - 1]![(k + 1) % seg]!, col(n - 1, k));
  if (o.capStart) for (let k = 0; k < seg; k++) s.tri(pts[0]!, rings[0]![(k + 1) % seg]!, rings[0]![k]!, col(0, k));
}

/** Noise-displaced icosphere (detail 1 = 80 triangles) scaled by (sx, sy, sz) about `at`. */
export function blob(s: Soup, r: number, at: V3, o: { sx?: number; sy?: number; sz?: number; noise?: number; seed?: number; detail?: number; color: (y01: number, k: number) => RGB }): void {
  const g = new IcosahedronGeometry(1, o.detail ?? 1).toNonIndexed();
  const p = g.getAttribute('position');
  const v: V3[] = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const d = 1 + (o.noise ?? 0.2) * (noise3(x * 1.8 + 5, y * 1.8, z * 1.8, o.seed ?? 0) * 2 - 1);
    v.push([at[0] + x * d * r * (o.sx ?? 1), at[1] + y * d * r * (o.sy ?? 1), at[2] + z * d * r * (o.sz ?? 1)]);
  }
  for (let i = 0; i < p.count; i += 3) {
    const c = (j: number): RGB => o.color((p.getY(i + j) + 1) / 2, i + j);
    s.tri(v[i]!, v[i + 1]!, v[i + 2]!, c(0), c(1), c(2));
  }
  g.dispose();
}

/** Fake ambient occlusion: darken towards the ground. */
export const ao = (c: RGB, y: number, h = 0.5, amt = 0.45): RGB => scalec(c, 1 - amt * Math.max(0, 1 - y / h));

/** Raise a colour's luminance to at least `min` (0..1) so dark palette entries stay readable in dim light. */
export function lift(hex: number, min = 0.2): number {
  const c = new Color(hex);
  const l = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
  if (l < min) {
    const t = (min - l) / (1 - l);
    c.r += (1 - c.r) * t; c.g += (1 - c.g) * t; c.b += (1 - c.b) * t;
  }
  return c.getHex();
}

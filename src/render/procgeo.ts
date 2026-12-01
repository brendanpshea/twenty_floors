import { BufferAttribute, BufferGeometry, Color, IcosahedronGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Shared helpers for algorithmic (seeded, pure) prop geometry: a seeded rng, value noise, noise-displaced squashed
 * icospheres with a fake-AO vertex-colour ramp, and tubes lathed along a wandering curve with strata stripes.
 * Everything returns flat-shaded, non-indexed geometry with position / normal / color, so results merge with GeoBuilder output.
 */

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

function h3(x: number, y: number, z: number, s: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 2147483647) + Math.imul(s | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise in [-1, 1]. */
export function noise3(x: number, y: number, z: number, seed = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const l = (a: number, b: number, t: number): number => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number): number => h3(xi + dx, yi + dy, zi + dz, seed);
  const r = l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v), l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w);
  return r * 2 - 1;
}

export type RGB = [number, number, number];

export function hexToRgb(c: number): RGB {
  const k = new Color(c);
  return [k.r, k.g, k.b];
}

/** Move a colour toward another by t. */
export function mixHex(a: number, b: number, t: number): number {
  const ch = (sh: number): number => Math.round(((a >> sh) & 255) * (1 - t) + ((b >> sh) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** Raise a colour's brightness to at least `minLum` (0..1) by blending toward white; keeps dim-light props readable. */
export function liftHex(c: number, minLum = 0.3): number {
  const lum = (((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.55 + (c & 255) * 0.15) / 255;
  return lum >= minLum ? c : mixHex(c, 0xffffff, Math.min(0.8, (minLum - lum) / (1 - lum)));
}

export function mergeGeos(list: (BufferGeometry | null | undefined)[]): BufferGeometry | null {
  const parts = list.filter((g): g is BufferGeometry => !!g);
  if (parts.length === 0) return null;
  const m = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return m;
}

export interface BlobOpts {
  x?: number; y?: number; z?: number;
  rx?: number; ry?: number; rz?: number;
  /** Squash per axis (default 1). */
  sx?: number; sy?: number; sz?: number;
  /** Displacement amplitude as a fraction of the radius, and noise frequency. */
  amp?: number; freq?: number;
  detail?: 0 | 1;
  /** Fake AO: colour at the bottom as a fraction of the top colour (default 0.55). */
  under?: number;
  /** Colour at the top blends toward this by `topMix` (a lit upper face). */
  top?: number; topMix?: number;
  /** Flatten the underside at this local height (fraction of the radius, e.g. -0.3) so it sits on the floor. */
  floor?: number;
}

/** A noise-displaced, squashed icosphere (a rock / lump) with dark undersides baked into vertex colour. */
export function blob(r: number, color: number, seed: number, o: BlobOpts = {}): BufferGeometry {
  const src = new IcosahedronGeometry(1, o.detail ?? 0);
  const g = src.index ? src.toNonIndexed() : src;
  const pos = g.getAttribute('position');
  const n = pos.count;
  const amp = o.amp ?? 0.28, freq = o.freq ?? 1.6;
  const col = new Float32Array(n * 3);
  const base = hexToRgb(color);
  const top = hexToRgb(o.top ?? color);
  const topMix = o.top === undefined ? 0 : (o.topMix ?? 0.5);
  const under = o.under ?? 0.55;
  const rot = new Float32Array(9);
  const cx = Math.cos(o.rx ?? 0), sxr = Math.sin(o.rx ?? 0), cy = Math.cos(o.ry ?? 0), sy_ = Math.sin(o.ry ?? 0), cz = Math.cos(o.rz ?? 0), sz_ = Math.sin(o.rz ?? 0);
  // R = Rx * Ry * Rz (three.js XYZ order)
  rot[0] = cy * cz; rot[1] = -cy * sz_; rot[2] = sy_;
  rot[3] = cx * sz_ + sxr * sy_ * cz; rot[4] = cx * cz - sxr * sy_ * sz_; rot[5] = -sxr * cy;
  rot[6] = sxr * sz_ - cx * sy_ * cz; rot[7] = sxr * cz + cx * sy_ * sz_; rot[8] = cx * cy;
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const d = 1 + amp * noise3(x * freq + seed * 3.1, y * freq, z * freq - seed * 1.7, seed);
    x *= d * r * (o.sx ?? 1); y *= d * r * (o.sy ?? 1); z *= d * r * (o.sz ?? 1);
    if (o.floor !== undefined) y = Math.max(y, o.floor * r * (o.sy ?? 1));
    const t = Math.max(0, Math.min(1, (y / (r * (o.sy ?? 1)) + 1) / 2));
    const ao = under + (1 - under) * t;
    for (let k = 0; k < 3; k++) col[i * 3 + k] = (base[k]! + (top[k]! - base[k]!) * topMix * t) * ao;
    out[i * 3] = rot[0]! * x + rot[1]! * y + rot[2]! * z + (o.x ?? 0);
    out[i * 3 + 1] = rot[3]! * x + rot[4]! * y + rot[5]! * z + (o.y ?? 0);
    out[i * 3 + 2] = rot[6]! * x + rot[7]! * y + rot[8]! * z + (o.z ?? 0);
  }
  const res = new BufferGeometry();
  res.setAttribute('position', new BufferAttribute(out, 3));
  res.setAttribute('color', new BufferAttribute(col, 3));
  res.computeVertexNormals();
  src.dispose();
  if (g !== src) g.dispose();
  return res;
}

export interface TubeOpts {
  segments?: number;
  rings?: number;
  /** Axis wander (world units) and radius noise (fraction). */
  wander?: number; rough?: number;
  /** Colour function by height fraction t (0 bottom .. 1 top) and ring index; returns a hex. */
  colorAt: (t: number, ring: number) => number;
  /** Extra brightness multiplier by t (e.g. fake AO or a wet highlight). */
  lumAt?: (t: number) => number;
}

/**
 * A tapered tube along a slightly wandering vertical axis from (x,0,z) up to `height`; radius is `radiusAt(t)` times ring noise.
 * Closed at the top (a point) and open at the bottom. Strata and highlights come from `colorAt` / `lumAt` (per ring, flat per face).
 */
export function tube(x: number, z: number, height: number, radiusAt: (t: number) => number, seed: number, o: TubeOpts): BufferGeometry {
  const seg = o.segments ?? 7, rings = o.rings ?? 6;
  const wander = o.wander ?? 0.08, rough = o.rough ?? 0.18;
  const ring: [number, number, number][][] = [];
  const colR: RGB[] = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    const cxw = x + wander * noise3(t * 2.2, 0.5, seed, seed) * Math.sin(Math.PI * Math.min(1, t * 1.2));
    const czw = z + wander * noise3(t * 2.2, 7.5, seed, seed + 3) * Math.sin(Math.PI * Math.min(1, t * 1.2));
    const pts: [number, number, number][] = [];
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const rr = j === rings ? 0.0 : radiusAt(t) * (1 + rough * noise3(Math.cos(a) * 1.3 + seed, t * 3.1, Math.sin(a) * 1.3, seed + 9));
      pts.push([cxw + Math.cos(a) * rr, t * height, czw + Math.sin(a) * rr]);
    }
    ring.push(pts);
    const k = hexToRgb(o.colorAt(t, j));
    const lum = o.lumAt ? o.lumAt(t) : 1;
    colR.push([k[0] * lum, k[1] * lum, k[2] * lum]);
  }
  const pos: number[] = [];
  const col: number[] = [];
  const tri = (a: number[], b: number[], c: number[], k: RGB): void => {
    for (const p of [a, b, c]) {
      pos.push(p[0]!, p[1]!, p[2]!);
      col.push(k[0], k[1], k[2]);
    }
  };
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < seg; i++) {
      const i2 = (i + 1) % seg;
      const a = ring[j]![i]!, b = ring[j]![i2]!, c = ring[j + 1]![i]!, d = ring[j + 1]![i2]!;
      const k = colR[j]!;
      // outward-facing winding for a +y axis
      tri(a, c, b, k);
      if (j < rings - 1) tri(b, c, d, k);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.computeVertexNormals();
  return g;
}

/** A flat strip from p0 to p1 of width w facing along `n` (default up): a thread / ribbon in 2 triangles. */
export function ribbon(p0: [number, number, number], p1: [number, number, number], w: number, color: number, n: [number, number, number] = [0, 1, 0]): BufferGeometry {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
  let sx = dy * n[2] - dz * n[1], sy = dz * n[0] - dx * n[2], sz = dx * n[1] - dy * n[0];
  const l = Math.hypot(sx, sy, sz) || 1;
  sx = (sx / l) * (w / 2); sy = (sy / l) * (w / 2); sz = (sz / l) * (w / 2);
  const a = [p0[0] - sx, p0[1] - sy, p0[2] - sz], b = [p0[0] + sx, p0[1] + sy, p0[2] + sz];
  const c = [p1[0] - sx, p1[1] - sy, p1[2] - sz], d = [p1[0] + sx, p1[1] + sy, p1[2] + sz];
  const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!;
  const vx = c[0]! - a[0]!, vy = c[1]! - a[1]!, vz = c[2]! - a[2]!;
  const dot = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
  const tris = dot >= 0 ? [a, b, c, b, d, c] : [a, c, b, b, c, d];
  const pos = new Float32Array(18);
  tris.forEach((p, i) => pos.set(p as number[], i * 3));
  const k = hexToRgb(color);
  const col = new Float32Array(18);
  for (let i = 0; i < 6; i++) col.set(k, i * 3);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * A surface of revolution (pot, urn, bowl) from a profile of [radius, y] points, bottom to top; colour by height fraction.
 * `phiLength` < 2pi leaves a wedge open (a broken vessel).
 */
export function lathe(profile: [number, number][], seg: number, colorAt: (t: number) => number, phiStart = 0, phiLength = Math.PI * 2): BufferGeometry {
  const ys = profile.map((p) => p[1]);
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  const pos: number[] = [];
  const col: number[] = [];
  const pt = (i: number, j: number): number[] => {
    const a = phiStart + (phiLength * i) / seg;
    return [Math.sin(a) * profile[j]![0], profile[j]![1], Math.cos(a) * profile[j]![0]];
  };
  for (let j = 0; j < profile.length - 1; j++) {
    const k = hexToRgb(colorAt(((profile[j]![1] + profile[j + 1]![1]) / 2 - y0) / (y1 - y0 || 1)));
    for (let i = 0; i < seg; i++) {
      const a = pt(i, j), b = pt(i + 1, j), c = pt(i, j + 1), d = pt(i + 1, j + 1);
      for (const p of [a, b, c, b, d, c]) {
        pos.push(p[0]!, p[1]!, p[2]!);
        col.push(k[0], k[1], k[2]);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.computeVertexNormals();
  return g;
}

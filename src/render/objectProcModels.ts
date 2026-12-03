import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  Curve,
  CylinderGeometry,
  ExtrudeGeometry,
  Euler,
  Group,
  IcosahedronGeometry,
  LatheGeometry,
  Material,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  Object3D,
  QuadraticBezierCurve3,
  Quaternion,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Procedural models for the attackable-object kinds that no asset pack covers. Everything is generated from lathe
 * profiles, parametric curves, seeded noise displacement and seeded scattering, then merged into at most three meshes
 * per model (solid / glass / glow) with flat-shaded vertex colours, matching the stand-ins' low-poly look. Origin at
 * the floor centre, +Z is the front, one grid cell is about 1 unit, so models stand 0.4 to 0.9 tall.
 *
 * Group.userData: { height, materials: Material[] (flash/fade targets), glow: Material[] (the emissive ones) }.
 */

export const OBJECT_MODEL_KINDS = ['obj_jar', 'obj_coil', 'obj_pod', 'obj_egg', 'obj_idol', 'obj_soul_jar', 'obj_canopic', 'obj_cocoon'] as const;
export type ObjectModelKind = (typeof OBJECT_MODEL_KINDS)[number];

// ---------------------------------------------------------------- seeded randomness

function rngOf(seed: number): () => number {
  let a = (seed | 0) ^ 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(s: number, x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(s | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth 3D value noise in 0..1. */
function noise3(s: number, x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const w = fz * fz * (3 - 2 * fz);
  const l = (a: number, b: number, t: number): number => a + (b - a) * t;
  return l(
    l(l(hash3(s, ix, iy, iz), hash3(s, ix + 1, iy, iz), u), l(hash3(s, ix, iy + 1, iz), hash3(s, ix + 1, iy + 1, iz), u), v),
    l(l(hash3(s, ix, iy, iz + 1), hash3(s, ix + 1, iy, iz + 1), u), l(hash3(s, ix, iy + 1, iz + 1), hash3(s, ix + 1, iy + 1, iz + 1), u), v),
    w,
  );
}

/** Two-octave noise in about -0.5..0.5. */
function fbm(s: number, x: number, y: number, z: number): number {
  return (noise3(s, x, y, z) * 0.65 + noise3(s + 101, x * 2.1, y * 2.1, z * 2.1) * 0.35) - 0.5;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- colour helpers

const _ca = new Color();
const _cb = new Color();

function mixHex(a: number, b: number, t: number): number {
  _ca.setHex(a);
  _cb.setHex(b);
  return _ca.lerp(_cb, Math.min(1, Math.max(0, t))).getHex();
}
const mulHex = (hex: number, f: number): number => {
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((hex >> 8) & 255) * f));
  const b = Math.min(255, Math.round((hex & 255) * f));
  return (r << 16) | (g << 8) | b;
};

// ---------------------------------------------------------------- layered geometry builder

interface Place {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
}
type ColorFn = (x: number, y: number, z: number) => number;

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _p = new Vector3();
const _s = new Vector3();
const _c = new Color();

/** Flat-shaded, vertex-coloured copy of src, transformed by o. Colour is evaluated in the final (model) space. */
function prep(src: BufferGeometry, color: number | ColorFn, o: Place = {}): BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  src.dispose();
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  _e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
  _q.setFromEuler(_e);
  _p.set(o.x ?? 0, o.y ?? 0, o.z ?? 0);
  _s.set(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1);
  _m.compose(_p, _q, _s);
  g.applyMatrix4(_m);
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    _c.setHex(typeof color === 'number' ? color : color(pos.getX(i), pos.getY(i), pos.getZ(i)));
    col[i * 3] = _c.r;
    col[i * 3 + 1] = _c.g;
    col[i * 3 + 2] = _c.b;
  }
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

type Layer = 'solid' | 'glass' | 'glow';

class Model {
  private layers: Record<Layer, BufferGeometry[]> = { solid: [], glass: [], glow: [] };
  add(layer: Layer, src: BufferGeometry, color: number | ColorFn, o?: Place): this {
    this.layers[layer].push(prep(src, color, o));
    return this;
  }
  /** Finish: one mesh per non-empty layer. */
  build(glass: { opacity: number; emissive?: number; emissiveIntensity?: number }, glow: { emissive: number; intensity: number }, scale = 1): Group {
    const root = new Group();
    const materials: Material[] = [];
    const glowMats: Material[] = [];
    const mk = (layer: Layer, mat: MeshLambertMaterial): void => {
      const gs = this.layers[layer];
      if (gs.length === 0) {
        mat.dispose();
        return;
      }
      const geo = mergeGeometries(gs, false);
      for (const g of gs) g.dispose();
      if (scale !== 1) geo.scale(scale, scale, scale);
      const mesh = new Mesh(geo, mat);
      mesh.name = layer;
      if (layer === 'glass') mesh.renderOrder = 2;
      root.add(mesh);
      materials.push(mat);
      if (layer === 'glow') glowMats.push(mat);
    };
    mk('solid', new MeshLambertMaterial({ vertexColors: true }));
    mk(
      'glass',
      new MeshLambertMaterial({
        vertexColors: true,
        transparent: true,
        opacity: glass.opacity,
        depthWrite: false,
        emissive: glass.emissive ?? 0x000000,
        emissiveIntensity: glass.emissiveIntensity ?? 0,
      }),
    );
    mk('glow', new MeshLambertMaterial({ vertexColors: true, emissive: glow.emissive, emissiveIntensity: glow.intensity }));
    // Sink nothing below the floor: lift the whole model if any part dips under y = 0.
    let low = 0;
    root.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.computeBoundingBox();
        low = Math.min(low, o.geometry.boundingBox!.min.y);
      }
    });
    if (low < 0) root.traverse((o) => o instanceof Mesh && o.geometry.translate(0, -low, 0));
    // Height from merged geometry bounds.
    let top = 0;
    root.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.computeBoundingBox();
        top = Math.max(top, o.geometry.boundingBox!.max.y);
      }
    });
    root.userData = { height: top, materials, glow: glowMats };
    return root;
  }
}

// ---------------------------------------------------------------- geometry helpers

/** Linear lookup of a lathe profile ([radius, y] pairs, y ascending) at height y. */
function profileR(pts: readonly (readonly [number, number])[], y: number): number {
  if (y <= pts[0]![1]) return pts[0]![0];
  for (let i = 1; i < pts.length; i++) {
    const [r1, y1] = pts[i]!;
    const [r0, y0] = pts[i - 1]!;
    if (y <= y1) return y1 === y0 ? r1 : r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return pts[pts.length - 1]![0];
}

/** Smooth a coarse profile ([r, y] pairs) into a dense one with a Catmull-Rom pass. */
function smoothProfile(pts: readonly (readonly [number, number])[], perSpan: number): [number, number][] {
  const out: [number, number][] = [];
  const at = (i: number): readonly [number, number] => pts[Math.min(pts.length - 1, Math.max(0, i))]!;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    for (let k = 0; k < perSpan; k++) {
      const t = k / perSpan;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number): number => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([Math.max(0, f(p0[0], p1[0], p2[0], p3[0])), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push([...pts[pts.length - 1]!] as [number, number]);
  return out;
}

const lathe = (pts: readonly (readonly [number, number])[], seg: number): LatheGeometry => new LatheGeometry(pts.map(([r, y]) => new Vector2(r, y)), seg);

/** A tapered cylinder running from a to b (r0 at a, r1 at b). */
function between(a: Vector3, b: Vector3, r0: number, r1: number, seg: number): BufferGeometry {
  const dir = b.clone().sub(a);
  const len = dir.length();
  const g = new CylinderGeometry(r1, r0, len, seg, 1, false);
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize());
  g.applyMatrix4(new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new Vector3(1, 1, 1)));
  return g;
}

/** A bevelled box centred on the origin, via a rounded extrusion. */
function bevelBox(w: number, h: number, d: number, bevel: number): BufferGeometry {
  const b = Math.min(bevel, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
  const sh = new Shape();
  sh.moveTo(-w / 2 + b, -h / 2 + b);
  sh.lineTo(w / 2 - b, -h / 2 + b);
  sh.lineTo(w / 2 - b, h / 2 - b);
  sh.lineTo(-w / 2 + b, h / 2 - b);
  sh.closePath();
  const g = new ExtrudeGeometry(sh, { depth: d - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 1, steps: 1 });
  g.translate(0, 0, -(d - 2 * b) / 2);
  return g;
}

class FnCurve extends Curve<Vector3> {
  constructor(private readonly fn: (t: number, target: Vector3) => Vector3) {
    super();
  }
  override getPoint(t: number, target = new Vector3()): Vector3 {
    return this.fn(t, target);
  }
}

function helixCurve(radiusAt: (y: number) => number, y0: number, y1: number, turns: number, phase: number): Curve<Vector3> {
  return new FnCurve((t, target) => {
    const y = y0 + (y1 - y0) * t;
    const a = phase + turns * Math.PI * 2 * t;
    const r = radiusAt(y);
    return target.set(Math.cos(a) * r, y, Math.sin(a) * r);
  });
}

/** A piecewise-linear curve through points. */
function polyCurve(points: Vector3[]): Curve<Vector3> {
  return new FnCurve((t, target) => {
    const f = t * (points.length - 1);
    const i = Math.min(points.length - 2, Math.floor(f));
    return target.copy(points[i]!).lerp(points[i + 1]!, f - i);
  });
}

const tube = (curve: Curve<Vector3>, segs: number, r: number, radial: number): TubeGeometry => new TubeGeometry(curve, segs, r, radial, false);

/** Displace an icosphere's vertices radially (consistent per position, so seams stay closed), return the reshaped geometry. */
function blob(radius: number, detail: number, f: (nx: number, ny: number, nz: number) => number): BufferGeometry {
  const g = new IcosahedronGeometry(radius, detail);
  const pos = g.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = v.clone().normalize();
    v.multiplyScalar(f(n.x, n.y, n.z));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

// ---------------------------------------------------------------- 1. alchemist jar

/** Round-bellied glass jar with bright green liquid, cork, wax seal and two copper bands. */
export function buildJar(seed: number): Group {
  const rnd = rngOf(seed);
  const belly = 0.17 + rnd() * 0.03;
  const H = 0.5 + rnd() * 0.04;
  const coarse: [number, number][] = [
    [0, 0],
    [belly * 0.55, 0.0],
    [belly * 0.92, 0.05],
    [belly, 0.17],
    [belly * 0.8, 0.3],
    [0.07, 0.42],
    [0.07, H],
    [0.09, H + 0.03],
  ];
  const outer = smoothProfile(coarse, 4);
  const fill = 0.2 + rnd() * 0.1;
  const liquid: [number, number][] = [[0, 0.025]];
  for (let y = 0.025; y < fill; y += 0.02) liquid.push([profileR(outer, y) * 0.86, y]);
  liquid.push([profileR(outer, fill) * 0.86, fill], [0, fill]);
  const hue = rnd();
  const glassCol = mixHex(0x4fc98a, 0x5fd0b8, hue);
  const liqCol = mixHex(0x58f070, 0x9af040, hue);
  const copper = 0xc47a3e;
  const m = new Model();
  m.add('glass', lathe(outer, 12), glassCol);
  m.add('glow', lathe(liquid, 10), liqCol);
  // Surface highlight disc so the liquid reads from above.
  m.add('glow', new CylinderGeometry(profileR(outer, fill) * 0.8, profileR(outer, fill) * 0.8, 0.004, 10), mixHex(liqCol, 0xffffff, 0.35), { y: fill + 0.003 });
  for (const by of [0.09, 0.27]) m.add('solid', new TorusGeometry(profileR(outer, by) + 0.006, 0.014, 5, 14), copper, { y: by, rx: Math.PI / 2 });
  // Cork, then a drip of red wax over it.
  m.add('solid', new CylinderGeometry(0.066, 0.055, 0.1, 8), 0xb98a54, { y: H + 0.04 });
  const wax = lathe(smoothProfile([[0.075, H + 0.03], [0.078, H + 0.07], [0.058, H + 0.095], [0.03, H + 0.108], [0, H + 0.112]], 2), 9);
  m.add('solid', wax, 0x9a2a2a);
  m.add('solid', new SphereGeometry(0.02, 5, 4), 0x9a2a2a, { x: 0.076 * Math.cos(rnd() * 6), y: H + 0.0, z: 0.076 * Math.sin(rnd() * 6), sy: 1.6 });
  return m.build({ opacity: 0.42 }, { emissive: liqCol, intensity: 0.45 });
}

// ---------------------------------------------------------------- 2. lightning coil

/** Squat iron base, copper helix round a rod, a glass sphere with a blue core and a few jagged sparks. */
export function buildCoil(seed: number): Group {
  const rnd = rngOf(seed);
  const iron = 0x4a4a54;
  const copper = 0xc8803c;
  const m = new Model();
  m.add('solid', lathe(smoothProfile([[0, 0], [0.27, 0], [0.27, 0.05], [0.22, 0.11], [0.14, 0.15], [0.1, 0.2]], 2), 10), (x, y) => mixHex(iron, 0x6a6a76, y * 3));
  m.add('solid', new CylinderGeometry(0.035, 0.035, 0.4, 6), 0x86868f, { y: 0.4 });
  const turns = 3.5 + rnd() * 1.5;
  const phase = rnd() * 6.28;
  m.add('solid', tube(helixCurve(() => 0.1, 0.23, 0.54, turns, phase), 48, 0.02, 4), copper);
  // Copper collars where the coil ends, a ring under the sphere.
  m.add('solid', new TorusGeometry(0.1, 0.022, 4, 10), copper, { y: 0.24, rx: Math.PI / 2 });
  m.add('solid', new TorusGeometry(0.1, 0.022, 4, 10), copper, { y: 0.54, rx: Math.PI / 2 });
  m.add('solid', new CylinderGeometry(0.1, 0.06, 0.05, 8), iron, { y: 0.58 });
  const cy = 0.69;
  m.add('glass', new SphereGeometry(0.13, 10, 7), 0x7ab8ff, { y: cy });
  m.add('glow', new IcosahedronGeometry(0.065, 1), 0xbfe4ff, { y: cy });
  // Sparks: random walks that start at the glass and wander outward.
  const sparks = 2 + Math.floor(rnd() * 2);
  for (let k = 0; k < sparks; k++) {
    const a = rnd() * Math.PI * 2;
    const el = (rnd() - 0.5) * 0.7;
    const dir = new Vector3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
    const p = dir.clone().multiplyScalar(0.13).add(new Vector3(0, cy, 0));
    const pts = [p.clone()];
    for (let i = 0; i < 5; i++) {
      p.addScaledVector(dir, 0.04).add(new Vector3((rnd() - 0.5) * 0.06, (rnd() - 0.5) * 0.05, (rnd() - 0.5) * 0.06));
      pts.push(p.clone());
    }
    m.add('glow', tube(polyCurve(pts), 5, 0.007, 3), 0xdff2ff);
  }
  return m.build({ opacity: 0.38, emissive: 0x2a6aff, emissiveIntensity: 0.25 }, { emissive: 0x5ab0ff, intensity: 1.0 });
}

// ---------------------------------------------------------------- 3. spore pod

/** Bulbous, knobbly, veined pod on a tapered stalk with a few spore puffs above it. */
export function buildPod(seed: number): Group {
  const rnd = rngOf(seed);
  const sd = Math.floor(rnd() * 1e6);
  const knobs: Vector3[] = [];
  for (let i = 0; i < 8; i++) {
    const a = rnd() * Math.PI * 2;
    const z = rnd() * 1.7 - 0.7;
    const r = Math.sqrt(1 - z * z);
    knobs.push(new Vector3(r * Math.cos(a), z, r * Math.sin(a)));
  }
  const dispAt = (nx: number, ny: number, nz: number): number => {
    let d = 1 + fbm(sd, nx * 2.2, ny * 2.2, nz * 2.2) * 0.3;
    for (const k of knobs) d += 0.16 * Math.exp((nx * k.x + ny * k.y + nz * k.z - 1) * 9);
    return d;
  };
  const R = 0.27;
  const cy = 0.34;
  const squash = 0.88;
  const skin = mixHex(0x8bbd4a, 0xb0a040, rnd() * 0.5);
  const dark = mulHex(skin, 0.45);
  const body = blob(R, 3, dispAt);
  const colorBody: ColorFn = (x, y, z) => {
    const nx = x / R;
    const ny = (y - cy) / (R * squash);
    const nz = z / R;
    const l = Math.hypot(nx, ny, nz) || 1;
    const ridge = 1 - Math.abs(noise3(sd + 7, (nx / l) * 3.4, (ny / l) * 3.4, (nz / l) * 3.4) * 2 - 1);
    const vein = smooth(0.82, 0.93, ridge);
    let c = mixHex(mulHex(skin, 0.8), mixHex(skin, 0xe6f090, 0.35), (ny / l) * 0.5 + 0.5);
    c = mixHex(c, dark, vein * 0.85);
    return c;
  };
  const m = new Model();
  m.add('solid', body, colorBody, { y: cy, sy: squash });
  // Stalk: tapered lathe with a flared foot.
  m.add('solid', lathe(smoothProfile([[0.0, 0], [0.13, 0], [0.12, 0.03], [0.065, 0.1], [0.075, 0.17]], 3), 7), 0x5a6a30);
  // A slit-like mouth at the top: dark cone, ringed by a lip.
  m.add('solid', new CylinderGeometry(0.07, 0.09, 0.04, 7), dark, { y: cy + R * squash * 0.98 });
  // Spore puffs.
  const puffs = 4 + Math.floor(rnd() * 3);
  for (let i = 0; i < puffs; i++) {
    const a = rnd() * Math.PI * 2;
    const rr = rnd() * 0.12;
    const r = 0.022 + rnd() * 0.024;
    m.add('glow', new IcosahedronGeometry(r, 0), mixHex(0xd8f070, 0xffffff, rnd() * 0.4), { x: Math.cos(a) * rr, y: cy + R * squash + 0.06 + rnd() * 0.17, z: Math.sin(a) * rr });
  }
  return m.build({ opacity: 1 }, { emissive: 0xb8e050, intensity: 0.6 });
}

// ---------------------------------------------------------------- 4. egg sac

/** 6 to 10 silk eggs packed on a dome by seeded relaxation, with web strands anchoring the cluster to the floor. */
export function buildEggSac(seed: number): Group {
  const rnd = rngOf(seed);
  const sd = Math.floor(rnd() * 1e6);
  const N = 6 + Math.floor(rnd() * 5);
  const R = 0.2;
  const cy = 0.06;
  const eggs = Array.from({ length: N }, (_, i) => ({ p: new Vector3(), r: 0.095 + rnd() * 0.05 + (i === 0 ? 0.02 : 0) }));
  // Seed positions on a hemisphere (golden-angle spiral + jitter), then relax: push overlapping eggs apart, re-project to the dome.
  for (let i = 0; i < N; i++) {
    const t = (i + 0.5) / N;
    const a = i * 2.39996 + rnd() * 0.6;
    const el = Math.acos(1 - t * 0.85);
    eggs[i]!.p.set(Math.sin(el) * Math.cos(a), Math.cos(el), Math.sin(el) * Math.sin(a)).multiplyScalar(R);
  }
  for (let it = 0; it < 40; it++) {
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        const a = eggs[i]!;
        const b = eggs[j]!;
        const d = a.p.distanceTo(b.p);
        const want = (a.r + b.r) * 0.82;
        if (d < want && d > 1e-5) {
          const push = ((want - d) / d) * 0.5;
          const delta = a.p.clone().sub(b.p).multiplyScalar(push);
          a.p.add(delta);
          b.p.sub(delta);
        }
      }
    }
    for (const e of eggs) {
      e.p.y = Math.max(e.p.y, e.r * 0.55 - cy);
      e.p.normalize().multiplyScalar(R * (0.9 + 0.1 * (e.p.y > 0 ? 1 : 0)));
      e.p.y = Math.max(e.p.y, e.r * 0.5 - cy);
    }
  }
  const detail = N <= 8 ? 2 : 1;
  const silk = mixHex(0xe8e2c8, 0xdcd8e8, rnd() * 0.5);
  const m = new Model();
  const up = new Vector3(0, 1, 0);
  eggs.forEach((e, i) => {
    const ax = Math.floor(rnd() * 1000);
    const g = blob(e.r, detail, (x, y, z) => 1 + fbm(ax, x * 1.8, y * 1.8, z * 1.8) * 0.28);
    const n = e.p.clone().normalize();
    const q = new Quaternion().setFromUnitVectors(up, n.lerp(up, 0.35).normalize());
    const eu = new Euler().setFromQuaternion(q);
    const tone = 0.9 + rnd() * 0.18;
    m.add('solid', g, (x, y) => mixHex(mulHex(silk, tone * 0.82), mulHex(silk, tone * 1.06), (y - e.p.y - cy) / e.r * 0.5 + 0.5), {
      x: e.p.x,
      y: e.p.y + cy,
      z: e.p.z,
      rx: eu.x,
      ry: eu.y + i,
      rz: eu.z,
      sy: 1.28,
    });
  });
  // Web strands from the lowest outer eggs to the floor.
  const strands = 5 + Math.floor(rnd() * 3);
  for (let i = 0; i < strands; i++) {
    const a = (i / strands) * Math.PI * 2 + rnd() * 0.5;
    const start = new Vector3(Math.cos(a) * (R + 0.06), 0.09 + rnd() * 0.1, Math.sin(a) * (R + 0.06));
    const end = new Vector3(Math.cos(a + (rnd() - 0.5) * 0.4) * (0.42 + rnd() * 0.12), 0.004, Math.sin(a + (rnd() - 0.5) * 0.4) * (0.42 + rnd() * 0.12));
    const mid = start.clone().lerp(end, 0.5);
    mid.y += 0.015;
    mid.x += (rnd() - 0.5) * 0.04;
    m.add('solid', tube(new QuadraticBezierCurve3(start, mid, end), 4, 0.007, 3), 0xf2eee0);
  }
  return m.build({ opacity: 1 }, { emissive: 0x000000, intensity: 0 });
}

// ---------------------------------------------------------------- 5. summoning idol

/** Glyph made of one to three small boxes (made-up marks): returns [w,h,x,y,rot] boxes in a 0.06 cell. */
function runeBoxes(rnd: () => number): [number, number, number, number, number][] {
  const out: [number, number, number, number, number][] = [];
  const kind = Math.floor(rnd() * 5);
  if (kind === 0) out.push([0.008, 0.055, 0, 0, 0], [0.034, 0.008, 0, 0.014, 0]);
  else if (kind === 1) out.push([0.008, 0.055, -0.014, 0, 0], [0.008, 0.055, 0.014, 0, 0], [0.034, 0.008, 0, -0.012, 0]);
  else if (kind === 2) out.push([0.008, 0.06, 0, 0, 0.7], [0.008, 0.06, 0, 0, -0.7]);
  else if (kind === 3) out.push([0.034, 0.008, 0, 0.018, 0], [0.008, 0.045, 0.012, -0.004, 0], [0.024, 0.008, -0.004, -0.024, 0]);
  else out.push([0.008, 0.05, 0, 0, 0], [0.03, 0.008, 0, 0.008, 0.5], [0.03, 0.008, 0, -0.012, -0.5]);
  return out;
}

/** Squat horned stone idol on a plinth, glowing red-orange eyes and carved runes. */
export function buildIdol(seed: number): Group {
  const rnd = rngOf(seed);
  const stone = mixHex(0x8a8478, 0x7a8088, rnd());
  const dark = mulHex(stone, 0.55);
  const cut = mulHex(stone, 0.3);
  const bone = 0xd6c8a0;
  const m = new Model();
  const mottle = (base: number, s: number): ColorFn => (x, y, z) => mulHex(base, 0.88 + noise3(s, x * 9, y * 9, z * 9) * 0.24);
  const s1 = Math.floor(rnd() * 1e5);
  m.add('solid', bevelBox(0.58, 0.1, 0.58, 0.02), mottle(dark, s1), { y: 0.05 });
  m.add('solid', bevelBox(0.46, 0.07, 0.46, 0.015), mottle(mulHex(stone, 0.75), s1 + 1), { y: 0.135 });
  m.add('solid', bevelBox(0.34, 0.26, 0.26, 0.025), mottle(stone, s1 + 2), { y: 0.3 });
  m.add('solid', bevelBox(0.46, 0.12, 0.28, 0.03), mottle(mulHex(stone, 1.06), s1 + 3), { y: 0.485 });
  // Stubby arms resting at the sides.
  for (const sx of [-1, 1]) m.add('solid', bevelBox(0.09, 0.22, 0.12, 0.02), mottle(stone, s1 + 4), { x: sx * 0.235, y: 0.34, z: 0.02 });
  // Head: a block with a heavy brow ridge and jaw.
  m.add('solid', bevelBox(0.28, 0.2, 0.25, 0.035), mottle(mulHex(stone, 1.1), s1 + 5), { y: 0.65 });
  m.add('solid', bevelBox(0.3, 0.05, 0.1, 0.015), mottle(mulHex(stone, 0.85), s1 + 6), { y: 0.69, z: 0.13 });
  m.add('solid', bevelBox(0.16, 0.05, 0.06, 0.01), mottle(dark, s1 + 7), { y: 0.585, z: 0.13 });
  // Eyes (glow) and mouth slit.
  for (const sx of [-1, 1]) m.add('glow', new BoxGeometry(0.06, 0.035, 0.03), 0xff7a2a, { x: sx * 0.07, y: 0.655, z: 0.138, rz: sx * -0.18 });
  // Horns: tapered segments along a curl, outward then up and in.
  const curl = 0.9 + rnd() * 0.35;
  const R = 0.11 + rnd() * 0.03;
  for (const sx of [-1, 1]) {
    const pts: Vector3[] = [];
    const steps = 6;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * (2.0 + curl * 0.5);
      pts.push(new Vector3(sx * (0.12 + R * Math.sin(a)), 0.72 + R * (1 - Math.cos(a)) * 1.1, 0.0 + 0.02 * i));
    }
    for (let i = 0; i < steps; i++) {
      const t0 = 0.052 * (1 - i / steps) + 0.006;
      const t1 = 0.052 * (1 - (i + 1) / steps) + 0.006;
      m.add('solid', between(pts[i]!, pts[i + 1]!, t0, t1, 6), (x, y) => mixHex(bone, 0x9a8a62, (y - 0.72) * 2), {});
    }
  }
  // Carved runes: a row across the chest and one on the plinth step, as small dark inset boxes.
  const rune = (cx: number, cy: number, z: number): void => {
    for (const [w, h, ox, oy, rot] of runeBoxes(rnd)) m.add('solid', new BoxGeometry(w, h, 0.012), cut, { x: cx + ox, y: cy + oy, z, rz: rot });
  };
  for (let i = -1; i <= 1; i++) rune(i * 0.085, 0.3, 0.133);
  for (let i = -2; i <= 2; i++) rune(i * 0.085, 0.135, 0.234);
  rune(-0.1, 0.485, 0.143);
  rune(0.1, 0.485, 0.143);
  return m.build({ opacity: 1 }, { emissive: 0xff5a1a, intensity: 1.0 }, 0.88);
}

// ---------------------------------------------------------------- 6. soul jar

/** Tall narrow dark glass reliquary in a silver cage, with a violet swirl of soul-stuff inside. */
export function buildSoulJar(seed: number): Group {
  const rnd = rngOf(seed);
  const coarse: [number, number][] = [
    [0, 0.045],
    [0.12, 0.045],
    [0.135, 0.12],
    [0.125, 0.32],
    [0.1, 0.62],
    [0.065, 0.74],
    [0.06, 0.79],
    [0.075, 0.83],
  ];
  const outer = smoothProfile(coarse, 4);
  const silver = 0xc4ccd8;
  const m = new Model();
  m.add('glass', lathe(outer, 10), 0x2a1448);
  // Silver base and cap.
  m.add('solid', new CylinderGeometry(0.15, 0.17, 0.05, 10), silver, { y: 0.025 });
  m.add('solid', new CylinderGeometry(0.075, 0.09, 0.05, 10), mulHex(silver, 0.8), { y: 0.84 });
  m.add('solid', new ConeGeometry(0.06, 0.07, 8), silver, { y: 0.9 });
  // Cage: vertical ribs follow the profile, rings tie them.
  const ribs = 6;
  const phase = rnd() * 1.0;
  for (let i = 0; i < ribs; i++) {
    const a = phase + (i / ribs) * Math.PI * 2;
    const pts: Vector3[] = [];
    for (let k = 0; k <= 8; k++) {
      const y = 0.05 + (0.78 - 0.05) * (k / 8);
      const r = profileR(outer, y) + 0.016;
      pts.push(new Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
    }
    m.add('solid', tube(polyCurve(pts), 8, 0.0085, 3), silver);
  }
  for (const y of [0.1, 0.34, 0.62, 0.78]) m.add('solid', new TorusGeometry(profileR(outer, y) + 0.018, 0.011, 4, 12), silver, { y, rx: Math.PI / 2 });
  // The swirl: two intertwined helices, brighter at the middle, plus a small core wisp.
  const turns = 2 + rnd() * 1.2;
  const ph = rnd() * 6;
  const sw = (y: number): number => 0.055 * Math.sin(Math.PI * Math.min(1, Math.max(0, (y - 0.08) / 0.62))) + 0.012;
  m.add('glow', tube(helixCurve(sw, 0.1, 0.7, turns, ph), 44, 0.017, 4), 0xc590ff);
  m.add('glow', tube(helixCurve((y) => sw(y) * 0.75, 0.12, 0.66, -turns, ph + 2), 36, 0.011, 3), 0xe8c8ff);
  m.add('glow', new IcosahedronGeometry(0.04, 0), 0xf4e4ff, { y: 0.1 + rnd() * 0.5 });
  return m.build({ opacity: 0.55, emissive: 0x3a1070, emissiveIntensity: 0.3 }, { emissive: 0xa050ff, intensity: 0.95 }, 0.93);
}

// ---------------------------------------------------------------- 7. canopic jar

/** Banded clay jar with a stylised jackal (or falcon) head lid. */
export function buildCanopic(seed: number): Group {
  const rnd = rngOf(seed);
  const clay = mixHex(0xd29a58, 0xc88a50, rnd());
  const teal = 0x2ab5b0;
  const gold = 0xe6b640;
  const coarse: [number, number][] = [
    [0, 0],
    [0.1, 0],
    [0.14, 0.05],
    [0.175, 0.18],
    [0.16, 0.3],
    [0.12, 0.38],
    [0.115, 0.42],
  ];
  const prof = smoothProfile(coarse, 6);
  const b1 = 0.08 + rnd() * 0.04;
  const b2 = 0.27 + rnd() * 0.03;
  const band = (y: number, c: number, w: number): number => 1 - smooth(w, w + 0.012, Math.abs(y - c));
  const jarColor: ColorFn = (_x, y) => {
    let c = clay;
    c = mixHex(c, mulHex(clay, 0.72), band(y, b1 - 0.035, 0.012));
    c = mixHex(c, teal, band(y, b1, 0.018));
    c = mixHex(c, gold, band(y, b2 + 0.03, 0.01));
    c = mixHex(c, teal, band(y, b2, 0.02));
    c = mixHex(c, mulHex(clay, 0.7), band(y, 0.355, 0.012));
    return c;
  };
  const m = new Model();
  m.add('solid', lathe(prof, 10), jarColor);
  // Lid with collar.
  m.add('solid', lathe(smoothProfile([[0.0, 0.41], [0.14, 0.41], [0.14, 0.45], [0.11, 0.47], [0.0, 0.47]], 1), 10), teal);
  const jackal = rnd() < 0.6;
  const cy = 0.55;
  const headCol = jackal ? 0x2a2630 : 0xc89a48;
  const accent = jackal ? 0x3c3744 : 0x2a6ab0;
  // Skull.
  m.add('solid', new IcosahedronGeometry(0.1, 1), headCol, { y: cy, sy: 0.95, sz: 1.05 });
  // Neck collar (gold broad collar) so the head sits on the lid.
  m.add('solid', new CylinderGeometry(0.1, 0.13, 0.04, 10), gold, { y: 0.485 });
  for (const sx of [-1, 1]) m.add('solid', new BoxGeometry(0.024, 0.016, 0.02), 0xfff0c0, { x: sx * 0.05, y: cy + 0.02, z: 0.088 });
  if (jackal) {
    // Long snout: a tapering box-ish cone, nose tip, and two tall ears.
    m.add('solid', new CylinderGeometry(0.03, 0.055, 0.17, 5), headCol, { y: cy - 0.018, z: 0.14, rx: Math.PI / 2, sy: 1, sx: 1.25 });
    m.add('solid', new IcosahedronGeometry(0.022, 0), 0x0c0a10, { y: cy - 0.005, z: 0.235 });
    for (const sx of [-1, 1]) {
      m.add('solid', new ConeGeometry(0.035, 0.17, 4), headCol, { x: sx * 0.055, y: cy + 0.15, z: -0.015, rz: sx * -0.12, rx: -0.08 });
      m.add('solid', new ConeGeometry(0.018, 0.11, 4), accent, { x: sx * 0.055, y: cy + 0.14, z: -0.001, rz: sx * -0.12, rx: -0.08 });
    }
  } else {
    // Falcon: short hooked beak, a brow ridge, and a stripe under the eye.
    m.add('solid', new ConeGeometry(0.035, 0.1, 4), 0xe6b640, { y: cy - 0.02, z: 0.14, rx: Math.PI / 2 + 0.35 });
    for (const sx of [-1, 1]) m.add('solid', new BoxGeometry(0.01, 0.04, 0.02), accent, { x: sx * 0.052, y: cy - 0.03, z: 0.085 });
    m.add('solid', new BoxGeometry(0.18, 0.025, 0.07), accent, { y: cy + 0.075, z: 0.03 });
  }
  return m.build({ opacity: 1 }, { emissive: 0x000000, intensity: 0 });
}

// ---------------------------------------------------------------- 8. web cocoon

/** An upright, lumpy silk bundle wrapped in helical strands and anchored to the floor. */
export function buildCocoon(seed: number): Group {
  const rnd = rngOf(seed);
  const sd = Math.floor(rnd() * 1e6);
  const rx = 0.2;
  const ry = 0.385;
  const cy = 0.41;
  const silk = mixHex(0xdad8c6, 0xc8d0d4, rnd() * 0.6);
  const disp = (nx: number, ny: number, nz: number): number => 1 + fbm(sd, nx * 1.7, ny * 1.4, nz * 1.7) * 0.4;
  const m = new Model();
  m.add('solid', blob(1, 3, disp), (x, y, z) => mixHex(mulHex(silk, 0.78), mulHex(silk, 1.05), (y - cy) / ry * 0.5 + 0.5), { y: cy, sx: rx, sy: ry, sz: rx });
  // Wrapping strands: follow the displaced ellipsoid surface.
  const wraps = 4;
  const wph = rnd() * 6.28;
  const surface = (y: number, a: number, lift: number): Vector3 => {
    const t = (y - cy) / ry;
    const rr = Math.sqrt(Math.max(0.0001, 1 - t * t));
    const nx = Math.cos(a) * rr;
    const nz = Math.sin(a) * rr;
    const d = disp(nx, t, nz) + lift;
    return new Vector3(nx * rx * d, cy + t * ry * d, nz * rx * d);
  };
  for (let i = 0; i < wraps; i++) {
    const turns = 1.6 + rnd() * 0.8;
    const dir = i % 2 === 0 ? 1 : -1;
    const ph = wph + (i / wraps) * Math.PI * 2;
    const pts: Vector3[] = [];
    for (let k = 0; k <= 36; k++) {
      const t = k / 36;
      pts.push(surface(cy - ry * 0.92 + t * ry * 1.84, ph + dir * turns * Math.PI * 2 * t, 0.045));
    }
    m.add('solid', tube(polyCurve(pts), 36, 0.0075, 3), 0xf0eee2);
  }
  // Anchoring strands to the floor.
  const anchors = 4;
  for (let i = 0; i < anchors; i++) {
    const a = rnd() * Math.PI * 2;
    const start = surface(cy - ry * (0.6 + rnd() * 0.3), a, 0.03);
    const end = new Vector3(Math.cos(a) * (0.36 + rnd() * 0.12), 0.004, Math.sin(a) * (0.36 + rnd() * 0.12));
    const mid = start.clone().lerp(end, 0.5).add(new Vector3(0, 0.02, 0));
    m.add('solid', tube(new QuadraticBezierCurve3(start, mid, end), 4, 0.007, 3), 0xf0eee2);
  }
  // Tip puckered with a little knot of silk.
  m.add('solid', new ConeGeometry(0.03, 0.07, 5), mulHex(silk, 0.85), { y: cy + ry * 0.98 + 0.01 });
  return m.build({ opacity: 1 }, { emissive: 0x000000, intensity: 0 });
}

// ---------------------------------------------------------------- dispatch

const BUILDERS: Record<ObjectModelKind, (seed: number) => Group> = {
  obj_jar: buildJar,
  obj_coil: buildCoil,
  obj_pod: buildPod,
  obj_egg: buildEggSac,
  obj_idol: buildIdol,
  obj_soul_jar: buildSoulJar,
  obj_canopic: buildCanopic,
  obj_cocoon: buildCocoon,
};

export function hasObjectModel(kind: string): kind is ObjectModelKind {
  return kind in BUILDERS;
}

/** Build the procedural model for an object kind; seed varies the shape deterministically. */
export function buildObjectModel(kind: ObjectModelKind, seed: number): Object3D {
  return BUILDERS[kind](seed);
}

/** Total triangles in a model (for budget tests). */
export function countTriangles(root: Object3D): number {
  let n = 0;
  root.traverse((o) => {
    if (o instanceof Mesh) {
      const g = o.geometry as BufferGeometry;
      n += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    }
  });
  return n;
}

export function disposeObjectModel(root: Object3D): void {
  root.traverse((o) => {
    if (o instanceof Mesh) {
      (o.geometry as BufferGeometry).dispose();
      (o.material as Material).dispose();
    }
  });
}

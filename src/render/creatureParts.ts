import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshLambertMaterial, Vector3 } from 'three';
import { LOOK_TIME } from './creatureLook';
import { hashString, seededRandom } from './variation';

/**
 * Parts kit: generated, seeded, low-poly horns, wings and tails for any creature (fiends first; dragons, dragonborn and tieflings can
 * reuse it). `buildHorns(spec, seed)`, `buildWings(spec, seed)` and `buildTail(spec, seed)` are pure geometry: one merged BufferGeometry per
 * part, in units of the figure's height with the origin at the attachment point (y up, +z forward, wings and horns symmetric on x),
 * vertex colours for bone/membrane/horn tone, and an `aW` weight (0 at the root, 1 at the tip) that the part material animates in the
 * vertex shader (wing flap and fold, tail sway), so an animated part costs no CPU. `partMaterial` makes that material; `src/render/fiendLook.ts`
 * places the parts on bones. Every part stays under `PART_TRI_BUDGET` triangles.
 */

export const PART_TRI_BUDGET = 1500;

export interface PartGeometry {
  geometry: BufferGeometry;
  triangles: number;
  /** Bounding box half extents in height units (for sanity tests and placement). */
  size: { x: number; y: number; z: number };
}

// ---- specs ----------------------------------------------------------------------------------------------------------

export interface HornSpec {
  /** 1 a single brow horn, 2 a pair, 3 a pair and a centre horn, 4 two pairs. */
  count: 1 | 2 | 3 | 4;
  /** Length of the main horns and the base radius, in figure heights. */
  length: number;
  thickness: number;
  /** 0 straight .. 1 strongly curled (ram-like: back and inward). */
  curl: number;
  /** Lean back from the vertical, 0..1. */
  sweep: number;
  /** Outward splay of the pair, 0..1. */
  spread: number;
  /** Ring ridges along the horn, 0..1. */
  ridges: number;
  /** 'devil': a clean mirrored pair with sharp tips; 'demon': each horn differs, some chipped or broken. */
  style: 'devil' | 'demon';
  /** Share of horns that are chipped (demon style only). */
  chip: number;
  color: number;
  tipColor: number;
}

export interface WingSpec {
  /** Length of one wing from the shoulder, in figure heights. */
  span: number;
  /** Finger bones in the membrane (bat styles) or feather rows (feathered). */
  fingers: 3 | 4 | 5;
  style: 'bat' | 'ragged' | 'feathered';
  /** Raise of the wing's leading edge, 0 flat .. 1 high. */
  lift: number;
  /** Sag of the trailing edge between the fingers, 0..1 (torn depth for ragged). */
  scallop: number;
  bone: number;
  membrane: number;
  /** Colour of the torn or scalloped edge of the membrane (default: the membrane). */
  edge?: number;
  /** Flap angle (radians), fold amount 0..1 (0 spread, 1 half folded) and speed (rad/s) of the idle motion. */
  flap: number;
  fold: number;
  speed: number;
}

export interface TailSpec {
  length: number;
  thickness: number;
  /** Upward curl of the end, 0..1, and the side wiggle of the S curve. */
  curl: number;
  wiggle: number;
  tip: 'spade' | 'barb' | 'plain' | 'fork';
  color: number;
  tipColor: number;
  /** Sway amplitude in figure heights and speed (rad/s). */
  sway: number;
  speed: number;
}

// ---- merged geometry builder ---------------------------------------------------------------------------------------

type V3 = [number, number, number];

class Buf {
  pos: number[] = [];
  col: number[] = [];
  w: number[] = [];
  idx: number[] = [];
  vert(p: V3, c: Color, w: number): number {
    this.pos.push(p[0], p[1], p[2]);
    this.col.push(c.r, c.g, c.b);
    this.w.push(w);
    return this.pos.length / 3 - 1;
  }
  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }
  /** A flat triangle with a colour per corner. */
  flat3(p: V3, q: V3, r: V3, cp: Color, cq: Color, cr: Color, wp: number, wq: number, wr: number): void {
    this.tri(this.vert(p, cp, wp), this.vert(q, cq, wq), this.vert(r, cr, wr));
  }
  /** A flat triangle with its own vertices (flat shading). */
  flat(p: V3, q: V3, r: V3, c: Color, wp: number, wq: number, wr: number): void {
    const a = this.vert(p, c, wp);
    const b = this.vert(q, c, wq);
    const d = this.vert(r, c, wr);
    this.tri(a, b, d);
  }
  get triangles(): number {
    return this.idx.length / 3;
  }
  build(): PartGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('aW', new BufferAttribute(new Float32Array(this.w), 1));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    g.computeBoundingBox();
    const b = g.boundingBox!;
    const size = { x: Math.max(Math.abs(b.min.x), Math.abs(b.max.x)), y: Math.max(Math.abs(b.min.y), Math.abs(b.max.y)), z: Math.max(Math.abs(b.min.z), Math.abs(b.max.z)) };
    return { geometry: g, triangles: this.triangles, size };
  }
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => mul(a, 1 / (len(a) || 1));
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Rotates v about the unit axis by angle (Rodrigues). */
function rot(v: V3, axis: V3, ang: number): V3 {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const k = cross(axis, v);
  const d = dot(axis, v) * (1 - c);
  return [v[0] * c + k[0] * s + axis[0] * d, v[1] * c + k[1] * s + axis[1] * d, v[2] * c + k[2] * s + axis[2] * d];
}

interface TubeOpts {
  sides: number;
  /** Radius multiplier per ring, from 0 (root) to 1 (tip). */
  radius: (s: number) => number;
  c0: Color;
  c1: Color;
  /** Vertex weight at the root and the tip. */
  w0: number;
  w1: number;
  /** Close the tip with a point (true) or leave a flat blunt end (false: a broken or chipped end gets a cap). */
  point: boolean;
  /** Ring count that the radius function may modulate to zero. */
}

/** A tube along a polyline, parallel-transport frames. Returns the ring start index of the last ring. */
function tube(buf: Buf, pts: V3[], r: number, o: TubeOpts): void {
  const n = pts.length;
  const tan: V3[] = pts.map((p, i) => norm(sub(pts[Math.min(n - 1, i + 1)]!, pts[Math.max(0, i - 1)]!)));
  let nrm: V3 = Math.abs(tan[0]![2]) < 0.9 ? norm(cross(tan[0]!, [0, 0, 1])) : norm(cross(tan[0]!, [1, 0, 0]));
  const c = new Color();
  const rings: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = tan[i]!;
    nrm = norm(sub(nrm, mul(t, dot(nrm, t))));
    const bin = cross(t, nrm);
    const s = n === 1 ? 0 : i / (n - 1);
    const rad = r * o.radius(s);
    c.copy(o.c0).lerp(o.c1, s);
    rings.push(buf.pos.length / 3);
    for (let k = 0; k < o.sides; k++) {
      const a = (k / o.sides) * Math.PI * 2;
      const off = add(mul(nrm, Math.cos(a) * rad), mul(bin, Math.sin(a) * rad));
      buf.vert(add(pts[i]!, off), c, o.w0 + (o.w1 - o.w0) * s);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < o.sides; k++) {
      const a = rings[i]! + k;
      const b = rings[i]! + ((k + 1) % o.sides);
      const d = rings[i + 1]! + k;
      const e = rings[i + 1]! + ((k + 1) % o.sides);
      buf.tri(a, d, b);
      buf.tri(b, d, e);
    }
  }
  // End cap: a point past the last ring (sharp) or a flat fan (blunt).
  const last = rings[n - 1]!;
  const endTan = tan[n - 1]!;
  const tipP = o.point ? add(pts[n - 1]!, mul(endTan, r * 0.5)) : pts[n - 1]!;
  const tip = buf.vert(tipP, o.c1, o.w1);
  for (let k = 0; k < o.sides; k++) buf.tri(last + k, tip, last + ((k + 1) % o.sides));
}

const hex = (h: number): Color => new Color(h);

// ---- horns ----------------------------------------------------------------------------------------------------------

/** Horn layouts per count: root offset on the skull (x, y, z in height units, mirrored), size factor, extra roll. */
const HORN_SLOTS: Record<number, { x: number; y: number; z: number; k: number; mirror: boolean; up: number }[]> = {
  1: [{ x: 0, y: 0.015, z: 0.03, k: 1.1, mirror: false, up: 1 }],
  2: [{ x: 0.034, y: 0.02, z: 0, k: 1, mirror: true, up: 0.4 }],
  3: [
    { x: 0.036, y: 0.02, z: 0, k: 1, mirror: true, up: 0.4 },
    { x: 0, y: 0.03, z: 0.02, k: 0.7, mirror: false, up: 1 },
  ],
  4: [
    { x: 0.03, y: 0.03, z: 0.01, k: 1, mirror: true, up: 0.55 },
    { x: 0.045, y: -0.005, z: -0.01, k: 0.62, mirror: true, up: 0.1 },
  ],
};

export function buildHorns(spec: HornSpec, seed: string): PartGeometry {
  const r = seededRandom(hashString(`horns:${seed}`));
  const buf = new Buf();
  const base = hex(spec.color);
  const tip = hex(spec.tipColor);
  const slots = HORN_SLOTS[spec.count]!;
  const N = 9;
  const sides = 6;
  const jag = spec.style === 'demon';
  let chipped = 0;
  for (const slot of slots) {
    for (const sx of slot.mirror ? [1, -1] : [1]) {
      const j = jag ? () => (r() - 0.5) * 2 : () => 0;
      const length = spec.length * slot.k * (jag ? 0.8 + r() * 0.4 : 1);
      const curl = spec.curl * (1 + 0.35 * j());
      const sweep = Math.max(-1, spec.sweep + 0.2 * j());
      const splay = spec.spread * (1 + 0.3 * j());
      const side = slot.mirror ? sx : 1;
      // Start direction: up, leaning outward by the splay and back by the sweep.
      let d: V3 = norm([side * (0.25 + splay * 0.9) * (slot.mirror ? 1 : 0.1), slot.up * 0.9 + 0.3, -sweep * 0.5 + 0.1]);
      let p: V3 = [sx * slot.x, slot.y, slot.z];
      const pts: V3[] = [p];
      const step = length / N;
      for (let i = 0; i < N; i++) {
        const s = i / N;
        // Curl: bend back about the x axis and in about the y axis, growing along the horn.
        d = rot(d, [1, 0, 0], -curl * 0.22 * (0.4 + s));
        if (slot.mirror) d = rot(d, [0, 1, 0], side * curl * 0.2 * s);
        p = add(p, mul(d, step));
        pts.push(p);
      }
      const chip = jag && r() < spec.chip;
      if (chip) chipped++;
      const cut = chip ? 0.62 + r() * 0.12 : 1;
      const used = pts.slice(0, Math.max(3, Math.round(pts.length * cut)));
      const ridge = spec.ridges;
      tube(buf, used, spec.thickness * 2 * slot.k, {
        sides,
        radius: (s) => {
          const taper = chip ? 1 - 0.55 * s : Math.pow(1 - s, 0.85) * 0.92 + 0.08 * (1 - s);
          return Math.max(0.04, taper * (1 + ridge * 0.22 * Math.sin(s * Math.PI * 7)));
        },
        c0: base,
        c1: tip,
        w0: 0,
        w1: 0,
        point: !chip,
      });
    }
  }
  void chipped;
  return buf.build();
}

// ---- wings ----------------------------------------------------------------------------------------------------------

export function buildWings(spec: WingSpec, seed: string): PartGeometry {
  const r = seededRandom(hashString(`wings:${seed}`));
  const buf = new Buf();
  const bone = hex(spec.bone);
  const mem = hex(spec.membrane);
  const memEdge = mem.clone().multiplyScalar(0.72);
  const edgeC = spec.edge !== undefined ? hex(spec.edge) : mem;
  const S = spec.span;
  const nF = spec.fingers;
  for (const sx of [1, -1]) {
    const X = (v: V3): V3 => [v[0] * sx, v[1], v[2]];
    const shoulder: V3 = [0, 0, 0];
    const lift = 0.15 + spec.lift * 0.5;
    const elbow: V3 = [S * 0.3, S * lift * 0.9, -0.02 * S];
    const wrist: V3 = [S * 0.68, S * (lift * 1.5 + 0.1), -0.04 * S];
    const body: V3 = [0.01, -S * 0.34, -0.015];
    // Finger tips fan out from the wrist, the outermost nearly level with the arm, the innermost trailing down towards the body.
    const tips: V3[] = [];
    for (let i = 0; i < nF; i++) {
      const f = i / (nF - 1);
      const ang = -0.1 - f * 1.35 + (r() - 0.5) * 0.12;
      const l = S * (0.85 - f * 0.28 + (r() - 0.5) * 0.1);
      tips.push([wrist[0] + Math.cos(ang) * l * 0.85, wrist[1] + Math.sin(ang) * l, wrist[2] - 0.02 * S - f * 0.02 * S]);
    }
    const bones = (pts: V3[], rad: number, w0: number, w1: number, sides = 4): void =>
      tube(buf, pts.map(X), rad, { sides, radius: (s) => 1 - 0.65 * s, c0: bone, c1: bone, w0, w1, point: true });
    const wOf = (p: V3): number => Math.min(1, Math.hypot(p[0], p[1] - 0) / (S * 1.35));
    bones([shoulder, lerp3(shoulder, elbow, 0.5), elbow], S * 0.032, 0, 0.3);
    bones([elbow, lerp3(elbow, wrist, 0.5), wrist], S * 0.026, 0.3, 0.6);
    if (spec.style !== 'feathered') {
      tips.forEach((t, i) => bones([wrist, lerp3(wrist, t, 0.5), t], S * (0.018 - i * 0.001), 0.6, 1));
      // Membrane: a fan from the wrist over the tips, scalloped between fingers, then down to the body.
      const edge: V3[] = [...tips, body];
      const ragged = spec.style === 'ragged';
      const tipMem = (p: V3, q: V3, a: V3, b: V3, k: number): void => {
        // The notch between two edge points, pulled in towards the wrist; ragged wings get a second, uneven notch and holes.
        const m = lerp3(a, b, 0.5);
        const pull = spec.scallop * (ragged ? 0.55 + r() * 0.7 : 0.3);
        const mid: V3 = lerp3(m, wrist, pull);
        buf.flat3(X(wrist), X(a), X(mid), mem, edgeC, edgeC, wOf(wrist), wOf(a), wOf(mid));
        buf.flat3(X(wrist), X(mid), X(b), mem, edgeC, edgeC, wOf(wrist), wOf(mid), wOf(b));
        void p;
        void q;
        void k;
      };
      for (let i = 0; i < edge.length - 1; i++) {
        const a = edge[i]!;
        const b = edge[i + 1]!;
        if (ragged && i > 0 && i < edge.length - 2 && r() < 0.28) continue; // a torn gap between two fingers
        tipMem(wrist, wrist, a, b, i);
      }
      // The arm panel behind the elbow down to the body.
      buf.flat(X(shoulder), X(wrist), X(body), memEdge, 0, wOf(wrist), 0.05);
      buf.flat(X(shoulder), X(elbow), X(wrist), memEdge, 0, wOf(elbow), wOf(wrist));
    } else {
      // Feathers: blades hung from the arm line, longer towards the tip and the trailing edge.
      const rows = nF + 3;
      for (let row = 0; row < 2; row++) {
        const count = 4 + nF * 2 - row * 2;
        for (let i = 0; i < count; i++) {
          const f = i / (count - 1);
          const root = f < 0.45 ? lerp3(shoulder, elbow, f / 0.45) : lerp3(elbow, wrist, (f - 0.45) / 0.55);
          const ang = -1.2 - (1 - f) * 0.35 + (r() - 0.5) * 0.1 + row * 0.08;
          const l = S * (0.3 + f * 0.5) * (1 - row * 0.35) * (0.9 + r() * 0.2);
          const dir: V3 = [Math.cos(ang) * 0.55 + f * 0.35, Math.sin(ang), -0.04];
          const tipP = add(root, mul(norm(dir), l));
          const wd = S * 0.055 * (1 + f * 0.4);
          const mid = add(lerp3(root, tipP, 0.45), [wd, 0, 0]);
          const mid2 = add(lerp3(root, tipP, 0.45), [-wd, 0, 0]);
          const col = (row === 0 ? mem : memEdge).clone().lerp(bone, f * 0.15);
          buf.flat(X(root), X(mid2), X(mid), col, wOf(root), wOf(mid2), wOf(mid));
          buf.flat(X(mid2), X(tipP), X(mid), col, wOf(mid2), wOf(tipP), wOf(mid));
        }
      }
      void rows;
    }
  }
  return buf.build();
}


// ---- beard and spines ----------------------------------------------------------------------------------------------------

export interface BeardSpec {
  /** Thin tapered strands hanging from the chin. */
  strands: number;
  length: number;
  thickness: number;
  /** Fan width and forward curl, 0..1. */
  spread: number;
  curl: number;
  color: number;
  tipColor: number;
  sway: number;
  speed: number;
}

/** A cluster of thin tapered tubes hanging from the origin (the chin), curling forward at the tips; `aW` grows to the tips for sway. */
export function buildBeard(spec: BeardSpec, seed: string): PartGeometry {
  const r = seededRandom(hashString(`beard:${seed}`));
  const buf = new Buf();
  const c0 = hex(spec.color);
  const c1 = hex(spec.tipColor);
  for (let i = 0; i < spec.strands; i++) {
    const f = spec.strands === 1 ? 0 : i / (spec.strands - 1) - 0.5;
    const len = spec.length * (0.6 + 0.4 * (1 - Math.abs(f) * 1.2)) * (0.85 + 0.3 * r());
    let d: V3 = norm([f * spec.spread * 1.2, -1, 0.35 + (r() - 0.5) * 0.3]);
    let p: V3 = [f * spec.spread * 0.07, (r() - 0.5) * 0.01, Math.abs(f) * 0.02 * -1];
    const pts: V3[] = [p];
    const N = 5;
    for (let k = 0; k < N; k++) {
      d = rot(d, [1, 0, 0], spec.curl * 0.3 * (k / N));
      d = rot(d, [0, 0, 1], f * 0.15);
      p = add(p, mul(d, len / N));
      pts.push(p);
    }
    tube(buf, pts, spec.thickness * (0.8 + 0.4 * r()), { sides: 3, radius: (s) => 1 - 0.85 * s, c0, c1, w0: 0.1, w1: 1, point: true });
  }
  return buf.build();
}

export interface SpineSpec {
  /** Spines in the row, their length and base radius (figure heights). */
  count: number;
  length: number;
  thickness: number;
  /** Row length (figure heights) and lean: the spines point along `dir` (x, y, z, normalised). */
  rowLength: number;
  dir: [number, number, number];
  color: number;
  tipColor: number;
}

/** A row of short cone spines along a line running down from the origin (a back or an arm); the caller mirrors an arm by flipping `dir.x`. */
export function buildSpines(spec: SpineSpec, seed: string): PartGeometry {
  const r = seededRandom(hashString(`spines:${seed}`));
  const buf = new Buf();
  const c0 = hex(spec.color);
  const c1 = hex(spec.tipColor);
  const dir = norm(spec.dir);
  const ref: V3 = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const a = norm(cross(dir, ref));
  const b = cross(dir, a);
  for (let i = 0; i < spec.count; i++) {
    const t = spec.count === 1 ? 0 : i / (spec.count - 1);
    const base: V3 = [dir[0] * 0.004, -t * spec.rowLength, dir[2] * 0.004];
    const k = 0.65 + 0.35 * Math.sin(t * Math.PI) + (r() - 0.5) * 0.25;
    const L = spec.length * k;
    const jitter: V3 = norm([dir[0] + (r() - 0.5) * 0.25, dir[1] + (r() - 0.5) * 0.25, dir[2] + (r() - 0.5) * 0.25]);
    const tip = add(base, mul(jitter, L));
    const R = spec.thickness * k;
    const ring = [0, 1, 2].map((q) => add(base, add(mul(a, Math.cos((q * Math.PI * 2) / 3) * R), mul(b, Math.sin((q * Math.PI * 2) / 3) * R))));
    for (let q = 0; q < 3; q++) buf.flat3(ring[q]!, tip, ring[(q + 1) % 3]!, c0, c1, c0, 0, 1, 0);
  }
  return buf.build();
}

// ---- tail ------------------------------------------------------------------------------------------------------------

export function buildTail(spec: TailSpec, seed: string): PartGeometry {
  const r = seededRandom(hashString(`tail:${seed}`));
  const buf = new Buf();
  const N = 12;
  const L = spec.length;
  const col = hex(spec.color);
  const tipc = hex(spec.tipColor);
  const phase = r() * 6.28;
  let d: V3 = norm([0, -0.15, -1]);
  let p: V3 = [0, 0, 0];
  const pts: V3[] = [p];
  const ws: number[] = [0];
  for (let i = 0; i < N; i++) {
    const s = i / N;
    // S curve: sags first, then curls upwards at the end, with a side wiggle.
    d = rot(d, [1, 0, 0], spec.curl * 0.5 * (s * 1.4 - 0.15));
    d = rot(d, [0, 1, 0], Math.sin(s * 5 + phase) * spec.wiggle * 0.2);
    p = add(p, mul(d, L / N));
    pts.push(p);
  }
  const R = spec.thickness;
  const tipless = spec.tip !== 'plain';
  const bodyPts = tipless ? pts.slice(0, N - 1) : pts;
  tube(buf, bodyPts, R, { sides: 5, radius: (s) => 1 - 0.78 * s, c0: col, c1: col, w0: 0, w1: 0.9, point: !tipless });
  void ws;
  if (tipless) {
    const a = bodyPts[bodyPts.length - 1]!;
    const dir = norm(sub(pts[N]!, a));
    // Side axis: perpendicular to the tail direction and up.
    const side = norm(cross(dir, [0, 1, 0]));
    const up = norm(cross(side, dir));
    const tl = L * 0.2;
    const tip = add(a, mul(dir, tl * 1.9));
    const rad = R * 0.22;
    const e = tl * 0.28;
    if (spec.tip === 'spade') {
      // A flat diamond leaf, double-sided.
      const mid = add(a, mul(dir, tl * 0.9));
      buf.flat(add(a, mul(dir, 0)), add(mid, mul(side, e * 1.5)), add(mid, mul(side, -e * 1.5)), tipc, 0.9, 1, 1);
      buf.flat(add(mid, mul(side, e * 1.5)), tip, add(mid, mul(side, -e * 1.5)), tipc, 1, 1, 1);
      buf.flat(a, add(mid, mul(up, e * 0.3)), add(mid, mul(up, -e * 0.3)), tipc, 0.9, 1, 1);
    } else if (spec.tip === 'barb') {
      // An arrowhead: a cone with a flared back.
      const b0 = add(a, mul(dir, tl * 0.4));
      const ring = (c: V3, rr: number): V3[] => [0, 1, 2, 3].map((k) => add(c, add(mul(side, Math.cos((k * Math.PI) / 2) * rr), mul(up, Math.sin((k * Math.PI) / 2) * rr))));
      const flare = ring(b0, e * 1.1);
      const neck = ring(a, rad * 1.5);
      for (let k = 0; k < 4; k++) {
        const k2 = (k + 1) % 4;
        buf.flat(neck[k]!, flare[k]!, neck[k2]!, tipc, 0.9, 1, 0.9);
        buf.flat(flare[k]!, flare[k2]!, neck[k2]!, tipc, 1, 1, 0.9);
        buf.flat(flare[k]!, tip, flare[k2]!, tipc, 1, 1, 1);
      }
    } else {
      // Fork: two small cones.
      for (const sg of [-1, 1]) {
        const bp = add(a, mul(side, sg * rad * 1.2));
        const tp = add(add(a, mul(dir, tl * 1.6)), mul(side, sg * e * 1.3));
        const w: V3 = mul(up, rad * 1.1);
        buf.flat(add(bp, w), tp, sub(bp, w), tipc, 0.9, 1, 0.9);
        buf.flat(add(bp, mul(side, rad)), tp, add(bp, mul(side, -rad)), tipc, 0.9, 1, 0.9);
      }
    }
  }
  return buf.build();
}

// ---- material ------------------------------------------------------------------------------------------------------

export interface PartMotion {
  kind: 'wing' | 'tail' | 'none';
  /** wing: flap radians, fold 0..1, speed rad/s, phase. tail: sway amplitude (height units), speed. */
  amp: number;
  fold: number;
  speed: number;
  phase: number;
}

/** A Lambert material with vertex colours and the idle motion in the vertex shader (one program per motion kind). */
export function partMaterial(motion: PartMotion, doubleSided: boolean): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ vertexColors: true });
  if (doubleSided) m.side = DoubleSide;
  m.userData['creaturePart'] = true;
  if (motion.kind === 'none') return m;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPTime = LOOK_TIME;
    shader.uniforms.uPMot = { value: new Vector3(motion.amp, motion.speed, motion.phase) };
    shader.uniforms.uPFold = { value: motion.fold };
    const body =
      motion.kind === 'wing'
        ? `float pSide = position.x >= 0.0 ? 1.0 : -1.0;
float pWave = sin(uPTime * uPMot.y + uPMot.z);
float pAng = pSide * (uPMot.x * pWave - uPFold * 0.55 * (0.5 + 0.5 * sin(uPTime * 0.5 + uPMot.z))) * aW;
float pc = cos(pAng); float ps = sin(pAng);
transformed.xy = vec2(transformed.x * pc - transformed.y * ps, transformed.x * ps + transformed.y * pc);
transformed.x *= 1.0 - uPFold * 0.25 * aW;`
        : `float pS = aW * aW;
transformed.x += sin(uPTime * uPMot.y + uPMot.z - aW * 3.0) * uPMot.x * pS;
transformed.y += cos(uPTime * uPMot.y * 0.7 + uPMot.z - aW * 2.0) * uPMot.x * 0.35 * pS;`;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aW; uniform float uPTime; uniform vec3 uPMot; uniform float uPFold;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${body}`);
  };
  m.customProgramCacheKey = () => `cpart:${motion.kind}`;
  return m;
}

/** A mesh for a built part with its motion material (the caller disposes both). */
export function partMesh(part: PartGeometry, motion: PartMotion, doubleSided: boolean): Mesh {
  const mesh = new Mesh(part.geometry, partMaterial(motion, doubleSided));
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  return mesh;
}

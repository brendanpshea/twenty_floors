import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, Euler, Matrix4, OctahedronGeometry, Quaternion, SphereGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BodyAnimState } from './procBodies';

/** Shared pieces of the code-built creature bodies (sphinxBody.ts, beastBodies.ts, procBodies.ts): colour helpers, the geometry kit, the animation drive. */

export type V3 = [number, number, number];

const _a = new Color();
const _b = new Color();
export const lerpHex = (a: number, b: number, t: number): number => _a.setHex(a).lerp(_b.setHex(b), t).getHex();
export const mul = (a: number, k: number): number => _a.setHex(a).multiplyScalar(k).getHex();

export function rngOf(seed: number): () => number {
  let a = (seed | 0) ^ 0x51f15e;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Shared per-body animation drive: smoothed move, attack lunge, cast swell, damped hit wobble, death progress. */
export class Drive {
  move = 0;
  atk = 0;
  cast = 0;
  hit = 0;
  hitT = 0;
  die = 0;
  t = 0;
  dt = 0;
  hp = 1;
  private prev: string | null = null;
  update(s: BodyAnimState): void {
    this.t = s.time;
    this.dt = s.dt;
    this.hp = s.hp;
    const a = s.anim;
    this.move += ((s.moving && !s.dead ? 1 : 0) - this.move) * Math.min(1, s.dt * 6);
    this.atk = a === 'attack' || a === 'shoot' ? Math.sin(Math.PI * clamp01(s.u * 1.1)) : 0;
    this.cast = a === 'cast' ? Math.sin(Math.PI * s.u) : 0;
    if (a === 'hit' && this.prev !== 'hit') {
      this.hit = 1;
      this.hitT = 0;
    }
    this.prev = a;
    this.hitT += s.dt;
    this.hit *= Math.exp(-s.dt * 3.2);
    this.die = s.dead || a === 'death' ? s.deathU : 0;
  }
  /** Damped oscillation after a hit, -1..1. */
  get wob(): number {
    return this.hit * Math.sin(this.hitT * 22);
  }
}

// ---------------------------------------------------------------- geometry kit

export type ColorFn = (x: number, y: number, z: number, ny: number) => number;

/** Accumulates transformed primitives with per-vertex colours into one geometry. */
export class Kit {
  private list: BufferGeometry[] = [];
  private m = new Matrix4();
  private q = new Quaternion();
  private e = new Euler();
  private s = new Vector3();
  private p = new Vector3();

  add(src: BufferGeometry, color: number | ColorFn, at: [number, number, number], scale: [number, number, number] = [1, 1, 1], rot: [number, number, number] = [0, 0, 0], local = false): this {
    const g = src.index ? src.toNonIndexed() : src;
    if (g !== src) src.dispose();
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    // `local` colours read the primitive's own coordinates (a feather's z runs root to tip) rather than the placed ones.
    const lp = local ? g.getAttribute('position').clone() : null;
    g.applyMatrix4(this.m.compose(this.p.set(...at), this.q.setFromEuler(this.e.set(...rot)), this.s.set(...scale)));
    g.computeVertexNormals();
    const pos = g.getAttribute('position');
    const nrm = g.getAttribute('normal');
    const col = new Float32Array(pos.count * 3);
    const c = new Color();
    for (let i = 0; i < pos.count; i++) {
      const hex = typeof color === 'number' ? color : color(lp ? lp.getX(i) : pos.getX(i), lp ? lp.getY(i) : pos.getY(i), lp ? lp.getZ(i) : pos.getZ(i), nrm.getY(i));
      c.setHex(hex);
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new BufferAttribute(col, 3));
    this.list.push(g);
    return this;
  }

  /** A tapered limb from `a` to `b` with rounded ends (`caps`: only the ends that show, where another piece covers the joint). */
  limb(a: V3, b: V3, ra: number, rb: number, color: number | ColorFn, sides = 7, caps: 'both' | 'start' | 'end' | 'none' = 'both'): this {
    const from = new Vector3(...a);
    const dir = new Vector3(...b).sub(from);
    const len = dir.length();
    const g = new CylinderGeometry(rb, ra, len, sides, 1, true);
    g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize()));
    this.add(g, color, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]);
    if (caps === 'both' || caps === 'start') this.add(lowBall(), color, a, [ra, ra, ra]);
    if (caps === 'both' || caps === 'end') this.add(lowBall(), color, b, [rb, rb, rb]);
    return this;
  }

  build(): BufferGeometry {
    const out = mergeGeometries(this.list)!;
    for (const g of this.list) g.dispose();
    this.list = [];
    return out;
  }
}

export const ball = (): BufferGeometry => new SphereGeometry(1, 10, 7);
export const lowBall = (): BufferGeometry => new SphereGeometry(1, 7, 5);

/** For specks: pupils, noses, pommels. */
export const bead = (): BufferGeometry => new SphereGeometry(1, 5, 4);

/** Darker toward the underside: a cheap form shade baked into the vertex colours. */
export const shaded = (hex: number, light: number): ColorFn => (_x, _y, _z, ny) => (ny < -0.25 ? lerpHex(hex, light, Math.min(1, (-0.25 - ny) * 1.4)) : mul(hex, 0.92 + 0.12 * ny));

/** A leaf-shaped feather along +z, root at the origin, widest about 40% out, flat in x. */
export function featherGeo(): BufferGeometry {
  const g = new OctahedronGeometry(1, 0);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    p.setZ(i, z > 0.5 ? 1 : z < -0.5 ? 0 : 0.38);
  }
  return g;
}


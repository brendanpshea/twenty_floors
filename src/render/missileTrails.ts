import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial, type Group } from 'three';
import type { QualityLevel } from '../core/types';

/**
 * Ribbon trails behind missiles. One shared buffer holds every trail (a fixed number of slots, each a short ring of recent positions
 * drawn as a camera-agnostic strip); one mesh, one draw call, nothing allocated per shot. A trail is ~0.25 s long and keeps fading
 * for that long after its missile has landed. The low tier has no trails at all.
 */

/** Samples per trail (one every SAMPLE_DT seconds). */
export const TRAIL_SAMPLES = 20;
const SAMPLE_DT = 0.02;

export interface TrailTier {
  /** Trails that can be live at once (0: none, tints only). */
  slots: number;
  /** Scale on particle rates. */
  rate: number;
}
export const TRAIL_TIERS: Record<QualityLevel, TrailTier> = {
  high: { slots: 28, rate: 1 },
  medium: { slots: 16, rate: 0.55 },
  low: { slots: 0, rate: 0 },
};

/** What a trail looks like and which particles it sheds. Index 0 is "no trail". */
export interface TrailStyle {
  name: string;
  /** Ribbon colour (drawn with alpha, so it keeps its colour on a pale floor) and half-width in world units. */
  r: number;
  g: number;
  b: number;
  w: number;
  /** Seconds the ribbon takes to fade. */
  life: number;
  /** Particles per second, their colour, speed, gravity (positive falls), life and what moves them. */
  rate: number;
  pr: number;
  pg: number;
  pb: number;
  speed: number;
  grav: number;
  plife: number;
  /** The ribbon zig-zags (lightning): sideways offset in world units, re-rolled every JITTER_DT seconds. */
  jitter: number;
  /** 0..1: how far the ribbon's centre line is mixed towards white (a bright core inside the coloured edge). */
  core: number;
}
/** Seconds between re-rolls of a zig-zag trail's offsets. */
export const JITTER_DT = 0.05;

export const TRAIL_NONE = 0;
export const TRAIL_STYLES: readonly TrailStyle[] = [
  { name: 'none', r: 0, g: 0, b: 0, w: 0, life: 0, rate: 0, pr: 0, pg: 0, pb: 0, speed: 0, grav: 0, plife: 0, jitter: 0, core: 0 },
  { name: 'fire', r: 1.0, g: 0.42, b: 0.05, w: 0.1, life: 0.25, rate: 70, pr: 1.0, pg: 0.55, pb: 0.12, speed: 0.5, grav: -1.4, plife: 0.45, jitter: 0, core: 0.35 },
  { name: 'cold', r: 0.4, g: 0.78, b: 1.0, w: 0.09, life: 0.25, rate: 60, pr: 0.85, pg: 0.97, pb: 1.0, speed: 0.6, grav: 0.8, plife: 0.55, jitter: 0, core: 0.35 },
  { name: 'lightning', r: 0.05, g: 0.22, b: 0.95, w: 0.2, life: 0.2, rate: 70, pr: 0.8, pg: 0.92, pb: 1.0, speed: 3.6, grav: 0, plife: 0.14, jitter: 0.3, core: 0.85 },
  { name: 'violet', r: 0.6, g: 0.25, b: 0.95, w: 0.1, life: 0.3, rate: 36, pr: 0.7, pg: 0.4, pb: 1.0, speed: 0.3, grav: 0, plife: 0.5, jitter: 0, core: 0.3 },
  { name: 'green', r: 0.25, g: 0.85, b: 0.12, w: 0.09, life: 0.25, rate: 45, pr: 0.45, pg: 1.0, pb: 0.2, speed: 0.2, grav: 7, plife: 0.55, jitter: 0, core: 0.3 },
  { name: 'gold', r: 1.0, g: 0.78, b: 0.15, w: 0.1, life: 0.25, rate: 55, pr: 1.0, pg: 0.9, pb: 0.45, speed: 0.7, grav: 0, plife: 0.5, jitter: 0, core: 0.35 },
  { name: 'pale', r: 0.8, g: 0.9, b: 1.0, w: 0.06, life: 0.3, rate: 24, pr: 0.9, pg: 0.95, pb: 1.0, speed: 0.4, grav: 0, plife: 0.4, jitter: 0, core: 0.2 },
  { name: 'streak', r: 0.62, g: 0.6, b: 0.56, w: 0.045, life: 0.12, rate: 0, pr: 0, pg: 0, pb: 0, speed: 0, grav: 0, plife: 0, jitter: 0, core: 0 },
  { name: 'puff', r: 0.55, g: 0.55, b: 0.55, w: 0.04, life: 0.14, rate: 0, pr: 0, pg: 0, pb: 0, speed: 0, grav: 0, plife: 0, jitter: 0, core: 0 },
  { name: 'mark', r: 0.08, g: 0.75, b: 0.08, w: 0.07, life: 0.24, rate: 0, pr: 0, pg: 0, pb: 0, speed: 0, grav: 0, plife: 0, jitter: 0, core: 0.55 },
];
export const TRAIL_MARK = 10;
export const TRAIL_PALE = 7;
export const TRAIL_STREAK = 8;

const ELEMENT_TRAIL: Record<string, number> = {
  fire: 1,
  cold: 2,
  lightning: 3,
  thunder: 3,
  force: 4,
  necrotic: 4,
  psychic: 4,
  arcane: 4,
  hunt: 5,
  poison: 5,
  acid: 5,
  radiant: 6,
  holy: 6,
};
/** Trail style for an element (0 for physical and anything without one). */
export function trailStyleFor(element: string | undefined): number {
  return (element && ELEMENT_TRAIL[element]) || TRAIL_NONE;
}

/** The ribbon's colour strength by the weapon's +N (0 for a plain weapon): a runed trail is brighter, +N alone is faint. */
export const PLUS_LIFE = [1, 1.25, 1.55, 1.9];

/** A repeatable offset in -1..1 for (slot, sample, roll, axis): the zig-zag shape of a lightning ribbon until the roll changes. */
export function jitterOffset(slot: number, sample: number, roll: number, axis: number): number {
  const x = Math.sin(slot * 91.7 + sample * 12.9898 + roll * 78.233 + axis * 37.719) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

export class Trails {
  readonly mesh: Mesh;
  private readonly S: number;
  private readonly pos: Float32Array;
  private readonly age: Float32Array;
  private readonly n: Uint8Array;
  private readonly style: Uint8Array;
  private readonly power: Float32Array;
  private readonly attached: Uint8Array;
  private readonly acc: Float32Array;
  private readonly used: Uint8Array;
  private readonly order: Uint32Array;
  private readonly verts: Float32Array;
  private readonly cols: Float32Array;
  private readonly geo: BufferGeometry;
  private readonly mat: MeshBasicMaterial;
  private seq = 0;
  private jclock = 0;
  private jroll = 0;
  private limit = 0;
  private live = 0;

  constructor(parent: Group, readonly capacity: number = TRAIL_TIERS.high.slots) {
    const S = (this.S = capacity);
    const N = TRAIL_SAMPLES;
    this.pos = new Float32Array(S * N * 3);
    this.age = new Float32Array(S * N);
    this.n = new Uint8Array(S);
    this.style = new Uint8Array(S);
    this.power = new Float32Array(S);
    this.attached = new Uint8Array(S);
    this.acc = new Float32Array(S);
    this.used = new Uint8Array(S);
    this.order = new Uint32Array(S);
    this.verts = new Float32Array(S * N * 3 * 3);
    this.cols = new Float32Array(S * N * 3 * 4);
    const idx = new Uint16Array(S * (N - 1) * 12);
    let o = 0;
    for (let s = 0; s < S; s++) {
      const base = s * N * 3;
      for (let j = 0; j < N - 1; j++) {
        // Rows of three (left edge, centre, right edge) per sample: four triangles join one row to the next.
        const a = base + j * 3;
        const b = a + 3;
        idx[o++] = a; idx[o++] = a + 1; idx[o++] = b;
        idx[o++] = a + 1; idx[o++] = b + 1; idx[o++] = b;
        idx[o++] = a + 1; idx[o++] = a + 2; idx[o++] = b + 1;
        idx[o++] = a + 2; idx[o++] = b + 2; idx[o++] = b + 1;
      }
    }
    this.geo = new BufferGeometry();
    this.geo.setAttribute('position', new BufferAttribute(this.verts, 3));
    this.geo.setAttribute('color', new BufferAttribute(this.cols, 4));
    this.geo.setIndex(new BufferAttribute(idx, 1));
    this.mat = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: false, side: DoubleSide, fog: false });
    this.mesh = new Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 28;
    parent.add(this.mesh);
  }

  /** Trails allowed at once (a lower tier shrinks it and drops the rest). */
  setLimit(n: number): void {
    this.limit = Math.min(this.S, n);
    for (let s = this.limit; s < this.S; s++) if (this.used[s]) this.release(s);
  }

  get slots(): number {
    return this.limit;
  }

  /** Slots in use (live or fading), for tests and budget checks. */
  get active(): number {
    return this.live;
  }

  /** Start a trail at a point. Returns its slot, or -1 when the tier has none or every slot is busy with a trail that is still attached. */
  alloc(style: number, power: number, x: number, y: number, z: number): number {
    if (style <= 0 || this.limit <= 0) return -1;
    let pick = -1;
    for (let s = 0; s < this.limit; s++) {
      if (!this.used[s]) { pick = s; break; }
    }
    if (pick < 0) {
      // Steal the oldest fading (detached) trail.
      for (let s = 0; s < this.limit; s++) if (!this.attached[s] && (pick < 0 || this.order[s]! < this.order[pick]!)) pick = s;
      if (pick < 0) return -1;
    }
    if (!this.used[pick]) this.live++;
    this.used[pick] = 1;
    this.order[pick] = ++this.seq;
    this.style[pick] = style;
    this.power[pick] = power;
    this.attached[pick] = 1;
    this.n[pick] = 1;
    this.acc[pick] = 0;
    const o = pick * TRAIL_SAMPLES;
    this.age[o] = 0;
    this.pos[o * 3] = x;
    this.pos[o * 3 + 1] = y;
    this.pos[o * 3 + 2] = z;
    return pick;
  }

  /** Move the live head of an attached trail. */
  head(s: number, x: number, y: number, z: number): void {
    if (s < 0 || !this.used[s] || !this.attached[s]) return;
    const o = s * TRAIL_SAMPLES * 3;
    this.pos[o] = x;
    this.pos[o + 1] = y;
    this.pos[o + 2] = z;
  }

  /** The missile has landed: the trail stops following and fades out where it is. */
  detach(s: number): void {
    if (s >= 0 && this.used[s]) this.attached[s] = 0;
  }

  private release(s: number): void {
    this.used[s] = 0;
    this.n[s] = 0;
    this.live = Math.max(0, this.live - 1);
    const o = s * TRAIL_SAMPLES * 12;
    this.cols.fill(0, o, o + TRAIL_SAMPLES * 12);
  }

  clear(): void {
    for (let s = 0; s < this.S; s++) if (this.used[s]) this.release(s);
    this.mesh.visible = false;
  }

  update(dt: number): void {
    if (this.live === 0) {
      this.mesh.visible = false;
      return;
    }
    this.jclock += dt;
    if (this.jclock >= JITTER_DT) {
      this.jclock %= JITTER_DT;
      this.jroll++;
    }
    const N = TRAIL_SAMPLES;
    const v = this.verts;
    const c = this.cols;
    for (let s = 0; s < this.S; s++) {
      if (!this.used[s]) continue;
      const st = TRAIL_STYLES[this.style[s]!]!;
      const life = st.life * this.power[s]!;
      const base = s * N;
      let n = this.n[s]!;
      const att = this.attached[s]!;
      // Age the samples; the head of an attached trail stays at age 0.
      for (let j = att ? 1 : 0; j < n; j++) this.age[base + j] = this.age[base + j]! + dt;
      if (att) {
        this.acc[s] = this.acc[s]! + dt;
        if (this.acc[s]! >= SAMPLE_DT) {
          this.acc[s] = this.acc[s]! - SAMPLE_DT;
          // Freeze the head into history: shift everything down one and keep a fresh live head on top.
          if (n < N) n++;
          for (let j = n - 1; j >= 1; j--) {
            this.age[base + j] = this.age[base + j - 1]!;
            const a = (base + j) * 3;
            const b = (base + j - 1) * 3;
            this.pos[a] = this.pos[b]!;
            this.pos[a + 1] = this.pos[b + 1]!;
            this.pos[a + 2] = this.pos[b + 2]!;
          }
          this.age[base + 1] = 0;
        }
      }
      while (n > 0 && this.age[base + n - 1]! > life) n--;
      this.n[s] = n;
      if (n === 0) {
        this.release(s);
        continue;
      }
      // Vertices: a strip across the travel direction (horizontal side vector), three rows: left edge, centre line, right edge.
      for (let j = 0; j < N; j++) {
        const vo = (base + j) * 9;
        const co = (base + j) * 12;
        if (j >= n) {
          // Past the tail: collapsed onto the last live point (a stale position would draw a line to it), fully clear.
          const lo = (base + n - 1) * 9;
          for (let q = 0; q < 9; q++) v[vo + q] = v[lo + q]!;
          c[co + 3] = c[co + 7] = c[co + 11] = 0;
          continue;
        }
        const p = (base + j) * 3;
        const q = (base + (j + 1 < n ? j + 1 : j - 1 >= 0 ? j - 1 : j)) * 3;
        let dx = this.pos[p]! - this.pos[q]!;
        let dz = this.pos[p + 2]! - this.pos[q + 2]!;
        if (j + 1 >= n) { dx = -dx; dz = -dz; }
        const l = Math.hypot(dx, dz);
        // Side vector: horizontal and perpendicular to the travel; a shot flying straight up or down uses x.
        const sx = l > 1e-4 ? -dz / l : 1;
        const sz = l > 1e-4 ? dx / l : 0;
        const f = Math.max(0, 1 - this.age[base + j]! / life);
        const w = st.w * (0.25 + 0.75 * f) * (0.8 + 0.2 * this.power[s]!);
        let px = this.pos[p]!;
        let py = this.pos[p + 1]!;
        let pz = this.pos[p + 2]!;
        if (st.jitter > 0 && j > 0 && j + 1 < n) {
          // Zig-zag: each sample is pushed off the line by a hash of (slot, sample, roll); the roll changes every JITTER_DT.
          const amp = st.jitter * (0.4 + 0.6 * Math.min(1, j / 3));
          const side = jitterOffset(s, j, this.jroll, 0) * amp;
          px += sx * side;
          pz += sz * side;
          py += jitterOffset(s, j, this.jroll, 1) * amp * 0.6;
        }
        v[vo] = px + sx * w;
        v[vo + 1] = py;
        v[vo + 2] = pz + sz * w;
        v[vo + 3] = px;
        v[vo + 4] = py;
        v[vo + 5] = pz;
        v[vo + 6] = px - sx * w;
        v[vo + 7] = py;
        v[vo + 8] = pz - sz * w;
        const al = Math.min(0.97, f * f * (0.55 + 0.2 * this.power[s]!) * (1 + 0.5 * st.core));
        c[co] = c[co + 8] = st.r;
        c[co + 1] = c[co + 9] = st.g;
        c[co + 2] = c[co + 10] = st.b;
        c[co + 3] = c[co + 11] = al;
        c[co + 4] = st.r + (1 - st.r) * st.core;
        c[co + 5] = st.g + (1 - st.g) * st.core;
        c[co + 6] = st.b + (1 - st.b) * st.core;
        c[co + 7] = Math.min(1, al * (1 + 0.5 * st.core));
      }
    }
    this.mesh.visible = this.live > 0;
    this.geo.getAttribute('position').needsUpdate = true;
    this.geo.getAttribute('color').needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}

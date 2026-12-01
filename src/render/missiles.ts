import { InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Vector3, type BufferGeometry, type Group } from 'three';
import type { QualityLevel } from '../core/types';
import { GeoBuilder } from './gb';
import { MISSILE_KINDS, arcApex, ballisticPos, ballisticVel, missPoint, orientAlong, type MissOut, type MissileKind } from './missileMath';
import { CELL } from './util';

/**
 * Weapon projectiles as real little meshes: arrows, bolts, stones, thrown daggers, axes, javelins and darts.
 * One InstancedMesh per kind holds everything of that kind (in flight, stuck in a target, stuck in the floor or a wall,
 * spent on the floor beside a body), so the whole system costs at most seven draw calls and nothing allocates per shot.
 */

export interface MissileHost {
  /** World point on an entity (frac of its height). False if it is gone. */
  point(id: string, frac: number, out: Vector3): boolean;
  hidden(id: string): boolean;
  groundAt(x: number, y: number): number;
  /** True for a wall, solid rock or anything outside the map. */
  solid(x: number, y: number): boolean;
  readonly mapSize: { w: number; h: number };
  /** Particles: 0 hit, 1 crit, 2 dust, 3 glance spark. dx/dz is the travel direction. */
  burst(kind: number, x: number, y: number, z: number, dx: number, dz: number): void;
  hitPause(seconds: number): void;
  nudge(dx: number, dz: number, amount: number): void;
}

export const OUT_HIT = 0;
export const OUT_MISS = 1;
export const OUT_GLANCE = 2;
const OUT_SKID = 3;

const S_FREE = 0;
const S_FLIGHT = 1;
const S_ENT = 2;
const S_WORLD = 3;
const S_SPENT = 4;

const HIT_LIFE = 1.5;
const MISS_LIFE = 3.5;
const FADE = 0.35;
/** Bodies are drawn this much larger than their model units so they read at game zoom. */
const BODY = 1.3;

interface Tier {
  pool: number;
  spent: number;
  dust: boolean;
  /** Stuck misses, glances, camera nudge. */
  extras: boolean;
}
export const MISSILE_TIERS: Record<QualityLevel, Tier> = {
  high: { pool: 72, spent: 24, dust: true, extras: true },
  medium: { pool: 56, spent: 24, dust: true, extras: true },
  low: { pool: 24, spent: 12, dust: false, extras: false },
};

/** Per kind: distance from the middle to the tip, and how far the tip sinks in when it sticks. */
const HALF: Record<MissileKind, number> = { arrow: 0.55, bolt: 0.34, stone: 0.14, dagger: 0.44, axe: 0.5, javelin: 0.85, dart: 0.26 };
const EMBED: Record<MissileKind, number> = { arrow: 0.26, bolt: 0.16, stone: 0.05, dagger: 0.2, axe: 0.22, javelin: 0.4, dart: 0.13 };
/** Radians of end-over-end tumble per flight, a whole number of turns so the point leads on landing. */
const TURNS: Record<MissileKind, number> = { arrow: 0, bolt: 0, stone: 0, dagger: 2, axe: 2, javelin: 0, dart: 0 };

function buildGeo(kind: MissileKind): BufferGeometry {
  const wood = 0x9a7440;
  const dark = 0x4a3826;
  const steel = 0xe4e8f0;
  const brass = 0xd0a040;
  const b = new GeoBuilder();
  switch (kind) {
    case 'arrow':
      b.cyl(0.032, 0.032, 0.9, 5, wood, { rx: Math.PI / 2, z: -0.05 })
        .cone(0.075, 0.22, 4, steel, { rx: Math.PI / 2, z: 0.44 })
        .box(0.17, 0.014, 0.24, 0xd83a2a, { z: -0.42 })
        .box(0.014, 0.17, 0.24, 0xf2ead8, { z: -0.42 })
        .box(0.1, 0.014, 0.1, 0xd83a2a, { z: -0.52 });
      break;
    case 'bolt':
      b.cyl(0.045, 0.045, 0.52, 5, dark, { rx: Math.PI / 2, z: -0.04 })
        .cone(0.1, 0.17, 4, steel, { rx: Math.PI / 2, z: 0.255, ry: 0 })
        .box(0.15, 0.018, 0.14, 0xc8b08a, { z: -0.26 })
        .box(0.018, 0.15, 0.14, 0xc8b08a, { z: -0.26 });
      break;
    case 'stone':
      b.ico(0.15, 0, 0xa8a296, { sy: 0.85 }).ico(0.09, 0, 0x8a847a, { x: 0.06, y: 0.07, z: 0.04 });
      break;
    case 'dagger':
      b.box(0.1, 0.022, 0.42, steel, { z: 0.1 })
        .cone(0.052, 0.16, 4, steel, { rx: Math.PI / 2, z: 0.4, sy: 0.4 })
        .box(0.24, 0.05, 0.05, brass, { z: -0.12 })
        .cyl(0.035, 0.035, 0.22, 5, 0x5a3a28, { rx: Math.PI / 2, z: -0.25 })
        .ico(0.05, 0, brass, { z: -0.38 });
      break;
    case 'axe':
      b.cyl(0.04, 0.04, 0.86, 5, wood, { rx: Math.PI / 2, z: -0.05 })
        .box(0.07, 0.34, 0.2, 0x9ea6b4, { z: 0.34 })
        .box(0.05, 0.4, 0.07, steel, { z: 0.46 })
        .box(0.06, 0.1, 0.12, 0x6a707c, { z: 0.34, y: -0.2 });
      break;
    case 'javelin':
      b.cyl(0.032, 0.032, 1.3, 5, wood, { rx: Math.PI / 2, z: -0.18 })
        .cone(0.075, 0.34, 4, steel, { rx: Math.PI / 2, z: 0.68 })
        .cyl(0.04, 0.04, 0.1, 5, 0xb83a2a, { rx: Math.PI / 2, z: 0.45 });
      break;
    case 'dart':
      b.cone(0.07, 0.34, 4, 0xd8dce8, { rx: Math.PI / 2, z: 0.08 })
        .box(0.15, 0.014, 0.16, 0xe05030, { z: -0.18 })
        .box(0.014, 0.15, 0.16, 0xe05030, { z: -0.18 });
      break;
  }
  return b.build()!;
}

export class Missiles {
  readonly meshes: InstancedMesh[] = [];
  private readonly mats: MeshBasicMaterial[] = [];
  private readonly geos: BufferGeometry[] = [];
  private tier: Tier = MISSILE_TIERS.medium;
  private readonly cap = MISSILE_TIERS.high.pool;
  private seq = 0;
  // Struct of arrays, sized for the largest tier.
  private readonly kind = new Uint8Array(this.cap);
  private readonly state = new Uint8Array(this.cap);
  private readonly outc = new Uint8Array(this.cap);
  private readonly flags = new Uint8Array(this.cap); // bit0 crit, bit1 kills, bit2 wall
  private readonly order = new Uint32Array(this.cap);
  private readonly t = new Float32Array(this.cap);
  private readonly dur = new Float32Array(this.cap);
  private readonly life = new Float32Array(this.cap);
  private readonly apex = new Float32Array(this.cap);
  private readonly spin = new Float32Array(this.cap);
  private readonly pts = new Float32Array(this.cap * 6); // leg start, leg end
  private readonly pos = new Float32Array(this.cap * 3); // stuck world position or entity offset
  private readonly quat = new Float32Array(this.cap * 4);
  private readonly ent: (string | null)[] = new Array<string | null>(this.cap).fill(null);
  private readonly counts = new Uint16Array(MISSILE_KINDS.length);
  private readonly miss: MissOut = { x: 0, z: 0, wall: false };
  private readonly _m = new Matrix4();
  private readonly _p = new Vector3();
  private readonly _v = new Vector3();
  private readonly _s = new Vector3();
  private readonly _q = new Quaternion();
  private readonly _q2 = new Quaternion();
  private readonly _x = new Vector3(1, 0, 0);

  constructor(private readonly host: MissileHost, parent: Group) {
    for (let k = 0; k < MISSILE_KINDS.length; k++) {
      const geo = buildGeo(MISSILE_KINDS[k]!);
      const mat = new MeshBasicMaterial({ vertexColors: true, fog: false });
      const m = new InstancedMesh(geo, mat, this.cap);
      m.frustumCulled = false;
      m.visible = false;
      m.count = 0;
      m.renderOrder = 27;
      this.geos.push(geo);
      this.mats.push(mat);
      this.meshes.push(m);
      parent.add(m);
    }
  }

  setQuality(q: QualityLevel): void {
    this.tier = MISSILE_TIERS[q];
    // Shrinking the pool drops what no longer fits.
    for (let i = this.tier.pool; i < this.cap; i++) this.free(i);
  }

  /** Number of live records, by state (for tests and budget checks). */
  stats(): { flight: number; stuck: number; spent: number } {
    let flight = 0;
    let stuck = 0;
    let spent = 0;
    for (let i = 0; i < this.cap; i++) {
      const s = this.state[i];
      if (s === S_FLIGHT) flight++;
      else if (s === S_ENT || s === S_WORLD) stuck++;
      else if (s === S_SPENT) spent++;
    }
    return { flight, stuck, spent };
  }

  clear(): void {
    for (let i = 0; i < this.cap; i++) this.free(i);
    for (const m of this.meshes) {
      m.count = 0;
      m.visible = false;
    }
  }

  dispose(): void {
    for (const m of this.meshes) m.removeFromParent();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    for (const m of this.meshes) m.dispose();
  }

  private free(i: number): void {
    this.state[i] = S_FREE;
    this.ent[i] = null;
  }

  /** A free record, reclaiming the oldest settled one when the pool is full. -1 when everything is in flight. */
  private take(): number {
    let oldest = -1;
    const n = this.tier.pool;
    for (let i = 0; i < n; i++) {
      const s = this.state[i];
      if (s === S_FREE) return this.claim(i);
      if (s !== S_FLIGHT && (oldest < 0 || this.order[i]! < this.order[oldest]!)) oldest = i;
    }
    return oldest >= 0 ? this.claim(oldest) : -1;
  }
  private claim(i: number): number {
    this.order[i] = ++this.seq;
    this.state[i] = S_FREE;
    this.ent[i] = null;
    return i;
  }

  /**
   * Release one missile. Points are the leg's world start and end; the flight takes `dur` seconds after `delay`.
   * `target` is the entity it embeds in on a hit (or glances off).
   */
  launch(kind: MissileKind, out: number, sx: number, sy: number, sz: number, ex: number, ey: number, ez: number, dur: number, delay: number, target: string, crit: boolean, kills: boolean, wall: boolean): void {
    const i = this.take();
    if (i < 0) return;
    const k = MISSILE_KINDS.indexOf(kind);
    this.kind[i] = k;
    this.outc[i] = out;
    this.flags[i] = (crit ? 1 : 0) | (kills ? 2 : 0) | (wall ? 4 : 0);
    this.t[i] = -delay;
    this.dur[i] = dur;
    const dist = Math.hypot(ex - sx, ez - sz);
    this.apex[i] = arcApex(dist, kind);
    this.spin[i] = TURNS[kind] * Math.PI * 2 * (dist > 16 ? 2 : 1);
    const o = i * 6;
    this.pts[o] = sx; this.pts[o + 1] = sy; this.pts[o + 2] = sz;
    this.pts[o + 3] = ex; this.pts[o + 4] = ey; this.pts[o + 5] = ez;
    this.ent[i] = target;
    this.state[i] = S_FLIGHT;
  }

  /** Where a miss ends (inside the map, stopping at the first wall), written to `out` as world x/z/wall. */
  missEnd(sx: number, sz: number, tx: number, tz: number, side: number, len: number, out: MissOut): MissOut {
    const m = this.host.mapSize;
    return missPoint(sx, sz, tx, tz, side, len, (x, y) => this.host.solid(x, y), m.w, m.h, out);
  }

  /** Where a wall-embedded or floor-stuck miss sits vertically (world y) for the cell at x/z. */
  groundY(x: number, z: number): number {
    return this.host.groundAt(Math.floor(x / CELL), Math.floor(z / CELL));
  }

  update(dt: number, reduced: boolean): void {
    this.counts.fill(0);
    for (let i = 0; i < this.cap; i++) {
      const st = this.state[i]!;
      if (st === S_FREE) continue;
      const k = this.kind[i]!;
      const kind = MISSILE_KINDS[k]!;
      if (st === S_FLIGHT) {
        const t = (this.t[i]! += dt);
        if (t < 0) continue;
        const u = Math.min(1, t / this.dur[i]!);
        const o = i * 6;
        const p = this.pts;
        ballisticPos(this._p, p[o]!, p[o + 1]!, p[o + 2]!, p[o + 3]!, p[o + 4]!, p[o + 5]!, this.apex[i]!, u);
        ballisticVel(this._v, p[o]!, p[o + 1]!, p[o + 2]!, p[o + 3]!, p[o + 4]!, p[o + 5]!, this.apex[i]!, u);
        orientAlong(this._q, this._v.x, this._v.y, this._v.z);
        if (this.spin[i]! !== 0) {
          this._q2.setFromAxisAngle(this._x, this.spin[i]! * u);
          this._q.multiply(this._q2);
        }
        this.write(k, this._p, this._q, 1);
        if (u >= 1) this.land(i, kind, reduced);
        continue;
      }
      // Settled: stuck in an entity, in the world, or spent on the floor.
      let scale = 1;
      if (st !== S_SPENT) {
        const age = (this.t[i]! += dt);
        const life = this.life[i]!;
        if (age > life + FADE) {
          this.free(i);
          continue;
        }
        if (age > life) scale = 1 - (age - life) / FADE;
      }
      const q4 = i * 4;
      this._q.set(this.quat[q4]!, this.quat[q4 + 1]!, this.quat[q4 + 2]!, this.quat[q4 + 3]!);
      const q3 = i * 3;
      if (st === S_ENT) {
        const id = this.ent[i]!;
        if (this.host.hidden(id) || !this.host.point(id, 0, this._p)) continue;
        this._p.x += this.pos[q3]!;
        this._p.y += this.pos[q3 + 1]!;
        this._p.z += this.pos[q3 + 2]!;
      } else this._p.set(this.pos[q3]!, this.pos[q3 + 1]!, this.pos[q3 + 2]!);
      this.write(k, this._p, this._q, scale);
    }
    for (let k = 0; k < this.meshes.length; k++) {
      const m = this.meshes[k]!;
      m.count = this.counts[k]!;
      m.visible = m.count > 0;
      if (m.count > 0) m.instanceMatrix.needsUpdate = true;
    }
  }

  private write(k: number, p: Vector3, q: Quaternion, scale: number): void {
    const n = this.counts[k]!;
    this.counts[k] = n + 1;
    const sc = scale * BODY;
    this._s.set(sc, sc, sc);
    this._m.compose(p, q, this._s);
    this.meshes[k]!.setMatrixAt(n, this._m);
  }

  private land(i: number, kind: MissileKind, reduced: boolean): void {
    const o = i * 6;
    const p = this.pts;
    const ex = p[o + 3]!;
    const ey = p[o + 4]!;
    const ez = p[o + 5]!;
    ballisticVel(this._v, p[o]!, p[o + 1]!, p[o + 2]!, ex, ey, ez, this.apex[i]!, 1);
    const l = this._v.length() || 1;
    const dx = this._v.x / l;
    const dy = this._v.y / l;
    const dz = this._v.z / l;
    const out = this.outc[i]!;
    const f = this.flags[i]!;
    const hl = HALF[kind] * BODY;
    const em = EMBED[kind] * BODY;
    const tier = this.tier;
    const target = this.ent[i]!;
    if (out === OUT_HIT) {
      const crit = (f & 1) !== 0;
      this.host.burst(crit ? 1 : 0, ex, ey, ez, dx, dz);
      if (crit && tier.extras && !reduced) {
        this.host.hitPause(0.08);
        this.host.nudge(dx, dz, 0.16);
      }
      // Embed with a slight random angle, the nose in the body.
      this.jitterQuat(i, dx + (Math.random() - 0.5) * 0.35, dy + (Math.random() - 0.5) * 0.35, dz + (Math.random() - 0.5) * 0.35);
      const sink = hl - em;
      const wx = ex - dx * sink;
      const wy = ey - dy * sink;
      const wz = ez - dz * sink;
      if (this.host.hidden(target) || !this.host.point(target, 0, this._p)) {
        this.free(i);
      } else {
        this.pos[i * 3] = wx - this._p.x;
        this.pos[i * 3 + 1] = wy - this._p.y;
        this.pos[i * 3 + 2] = wz - this._p.z;
        this.state[i] = S_ENT;
        this.t[i] = 0;
        this.life[i] = HIT_LIFE;
      }
      if ((f & 2) !== 0) this.spendBeside(target, kind);
      return;
    }
    if (out === OUT_GLANCE) {
      this.host.burst(3, ex, ey, ez, dx, dz);
      // Bounce off sideways and back, skitter across the floor, tumbling.
      const side = Math.random() < 0.5 ? -1 : 1;
      const ang = Math.atan2(dz, dx) + Math.PI + side * (0.5 + Math.random() * 0.8);
      const rx = Math.cos(ang);
      const rz = Math.sin(ang);
      // A short skid along (rx, rz); it stays put if the cell ahead is solid.
      const reach = 1.2 + Math.random() * 1.2;
      const tx = ex + rx * reach;
      const tz = ez + rz * reach;
      const m = this.host.mapSize;
      const cx = Math.floor(tx / CELL);
      const cy = Math.floor(tz / CELL);
      const open = cx >= 0 && cy >= 0 && cx < m.w && cy < m.h && !this.host.solid(cx, cy);
      const fx = open ? tx : ex;
      const fz = open ? tz : ez;
      p[o] = ex; p[o + 1] = ey; p[o + 2] = ez;
      p[o + 3] = fx; p[o + 4] = this.groundY(fx, fz) + 0.05; p[o + 5] = fz;
      this.outc[i] = OUT_SKID;
      this.t[i] = 0;
      this.dur[i] = 0.32;
      this.apex[i] = 0.5;
      this.spin[i] = Math.PI * 2;
      return;
    }
    if (out === OUT_SKID) {
      // Lies flat where it stopped.
      this.settleFlat(i, dx, dz, kind);
      this.pos[i * 3] = ex;
      this.pos[i * 3 + 1] = ey + 0.04;
      this.pos[i * 3 + 2] = ez;
      this.state[i] = S_WORLD;
      this.t[i] = 0;
      this.life[i] = MISS_LIFE * 0.7;
      return;
    }
    // A plain miss: stuck in the floor or the wall behind, with a puff of dust.
    if (!tier.extras) {
      this.free(i);
      return;
    }
    if (tier.dust) this.host.burst(2, ex, ey, ez, dx, dz);
    const wall = (f & 4) !== 0;
    // In the floor: at least 25 degrees down; in a wall: as it flew.
    let ndy = dy;
    if (!wall && ndy > -0.42) ndy = -0.42;
    this.jitterQuat(i, dx * 0.9 + (Math.random() - 0.5) * 0.2, ndy, dz * 0.9 + (Math.random() - 0.5) * 0.2);
    const sink = hl - em;
    this.pos[i * 3] = ex - dx * sink;
    this.pos[i * 3 + 1] = ey - dy * sink * (wall ? 1 : 0.6);
    this.pos[i * 3 + 2] = ez - dz * sink;
    this.state[i] = S_WORLD;
    this.t[i] = 0;
    this.life[i] = MISS_LIFE;
  }

  private jitterQuat(i: number, dx: number, dy: number, dz: number): void {
    orientAlong(this._q, dx, dy, dz);
    const q4 = i * 4;
    this.quat[q4] = this._q.x;
    this.quat[q4 + 1] = this._q.y;
    this.quat[q4 + 2] = this._q.z;
    this.quat[q4 + 3] = this._q.w;
  }

  private settleFlat(i: number, dx: number, dz: number, kind: MissileKind): void {
    // Roll the body a little about its axis so a dropped dagger or axe lies on its flat.
    orientAlong(this._q, dx, -0.08, dz);
    if (kind === 'dagger' || kind === 'axe') {
      this._q2.setFromAxisAngle(this._v.set(0, 0, 1), Math.PI / 2 + (Math.random() - 0.5) * 0.4);
      this._q.multiply(this._q2);
    }
    const q4 = i * 4;
    this.quat[q4] = this._q.x;
    this.quat[q4 + 1] = this._q.y;
    this.quat[q4 + 2] = this._q.z;
    this.quat[q4 + 3] = this._q.w;
  }

  /** 1-2 spent missiles on the floor beside a body; the oldest go first once the per-floor cap is reached. */
  private spendBeside(target: string, kind: MissileKind): void {
    if (!this.host.point(target, 0, this._p)) return;
    const n = 1 + (Math.random() < 0.5 ? 1 : 0);
    const bx = this._p.x;
    const bz = this._p.z;
    for (let j = 0; j < n; j++) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.55 + Math.random() * 0.5;
      const x = bx + Math.cos(a) * r;
      const z = bz + Math.sin(a) * r;
      const cx = Math.floor(x / CELL);
      const cy = Math.floor(z / CELL);
      const m = this.host.mapSize;
      if (cx < 0 || cy < 0 || cx >= m.w || cy >= m.h || this.host.solid(cx, cy)) continue;
      this.capSpent();
      const i = this.take();
      if (i < 0) return;
      this.kind[i] = MISSILE_KINDS.indexOf(kind);
      this.settleFlat(i, Math.cos(a * 3.1), Math.sin(a * 3.1), kind);
      this.pos[i * 3] = x;
      this.pos[i * 3 + 1] = this.groundY(x, z) + 0.04;
      this.pos[i * 3 + 2] = z;
      this.state[i] = S_SPENT;
    }
  }

  private capSpent(): void {
    let n = 0;
    let oldest = -1;
    for (let i = 0; i < this.cap; i++) {
      if (this.state[i] !== S_SPENT) continue;
      n++;
      if (oldest < 0 || this.order[i]! < this.order[oldest]!) oldest = i;
    }
    if (n >= this.tier.spent && oldest >= 0) this.free(oldest);
  }
}

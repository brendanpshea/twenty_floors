import { InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Vector3, type BufferGeometry, type Group } from 'three';
import type { QualityLevel } from '../core/types';
import { GeoBuilder } from './gb';
import { TRAIL_MARK, TRAIL_STREAK, TRAIL_STYLES, TRAIL_TIERS, Trails } from './missileTrails';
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
  /** Particles: 0 hit, 1 crit, 2 dust, 3 glance spark, 4 Hunter's Mark flash, 7 coloured burst (r, g, b). dx/dz is the travel direction. */
  burst(kind: number, x: number, y: number, z: number, dx: number, dz: number, r?: number, g?: number, b?: number): void;
  /** One additive particle (trail embers, glints, glow). Optional: tests and the preview may leave it out. */
  spark?(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, r: number, g: number, b: number, grav: number, drag: number): void;
  /** A web glob, spit or boulder bursting: particles and a floor decal, at a hit or at the end of a miss. */
  /** A soft round glow (the Hunter's Mark glint). Optional. */
  glow?(x: number, y: number, z: number, life: number, r: number, g: number, b: number): void;
  splat?(kind: MissileKind, x: number, y: number, z: number, dx: number, dz: number, hit: boolean): void;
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
  /** Ribbon trails, particles and glints (the low tier has tints only). */
  trails: boolean;
}
export const MISSILE_TIERS: Record<QualityLevel, Tier> = {
  high: { pool: 72, spent: 24, dust: true, extras: true, trails: true },
  medium: { pool: 56, spent: 24, dust: true, extras: true, trails: true },
  low: { pool: 24, spent: 12, dust: false, extras: false, trails: false },
};

/** Hunter's Mark glint: sparks in the ring round the arrowhead, and the ring's radius in world units. */
export const MARK_RING = 6;
export const MARK_RING_R = 0.25;

/** How a missile ends: sticks in what it hits, bursts into a mark (web, acid, rubble), or just vanishes in a burst. */
type Impact = 'stick' | 'splat' | 'vanish';
const IMPACT: Record<MissileKind, Impact> = {
  arrow: 'stick', bolt: 'stick', stone: 'stick', dagger: 'stick', axe: 'stick', javelin: 'stick', dart: 'stick',
  arrowShort: 'stick', arrowCrude: 'stick', shard: 'stick', feather: 'stick', spike: 'stick',
  glob: 'splat', spit: 'splat', boulder: 'splat', shot: 'vanish', flame: 'vanish',
};
/** The trail a kind has of its own (0: none): a short streak for stones and shot, embers for a fire bolt, drips for spit, silk for a glob. */
const BUILTIN_TRAIL: Record<MissileKind, number> = {
  arrow: 0, bolt: 0, stone: TRAIL_STREAK, dagger: 0, axe: 0, javelin: 0, dart: 0, arrowShort: 0, arrowCrude: 0,
  shot: TRAIL_STREAK, glob: 0, spit: 5, shard: 0, feather: 0, spike: 0, boulder: 0, flame: 1,
};

/** Per kind: distance from the middle to the tip, and how far the tip sinks in when it sticks. */
const HALF: Record<MissileKind, number> = {
  arrow: 0.55, bolt: 0.34, stone: 0.14, dagger: 0.44, axe: 0.5, javelin: 0.85, dart: 0.26,
  arrowShort: 0.42, arrowCrude: 0.5, shot: 0.06, glob: 0.17, spit: 0.1, shard: 0.32, feather: 0.4, spike: 0.4, boulder: 0.42, flame: 0.15,
};
const EMBED: Record<MissileKind, number> = {
  arrow: 0.26, bolt: 0.16, stone: 0.05, dagger: 0.2, axe: 0.22, javelin: 0.4, dart: 0.13,
  arrowShort: 0.2, arrowCrude: 0.24, shot: 0, glob: 0, spit: 0, shard: 0.16, feather: 0.1, spike: 0.2, boulder: 0, flame: 0,
};
/** Radians of end-over-end tumble per flight, a whole number of turns so the point leads on landing. */
const TURNS: Record<MissileKind, number> = {
  arrow: 0, bolt: 0, stone: 0, dagger: 2, axe: 2, javelin: 0, dart: 0,
  arrowShort: 0, arrowCrude: 0, shot: 0, glob: 0, spit: 0, shard: 1, feather: 0, spike: 0, boulder: 2, flame: 0,
};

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
    case 'arrowShort':
      b.cyl(0.03, 0.03, 0.7, 5, 0xb8905a, { rx: Math.PI / 2, z: -0.06 })
        .cone(0.07, 0.2, 4, steel, { rx: Math.PI / 2, z: 0.34 })
        .box(0.15, 0.014, 0.2, 0x38a048, { z: -0.32 })
        .box(0.014, 0.15, 0.2, 0xf2ead8, { z: -0.32 })
        .box(0.09, 0.014, 0.09, 0x38a048, { z: -0.4 });
      break;
    case 'arrowCrude':
      b.cyl(0.04, 0.036, 0.8, 5, 0x4a3a28, { rx: Math.PI / 2, z: -0.05 })
        .cone(0.09, 0.18, 4, 0x8a6a50, { rx: Math.PI / 2, z: 0.4 })
        .cyl(0.05, 0.05, 0.05, 5, 0x7a4a30, { rx: Math.PI / 2, z: 0.28 })
        .box(0.15, 0.014, 0.22, 0x3a3228, { z: -0.4, rz: 0.2 })
        .box(0.014, 0.14, 0.14, 0x544a3c, { z: -0.34, rz: -0.15 })
        .box(0.1, 0.014, 0.12, 0x2a241c, { z: -0.5, ry: 0.35, rz: 0.5 });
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
    case 'shot':
      b.sphere(0.075, 7, 5, 0x3c4048).sphere(0.035, 5, 4, 0x80848c, { y: 0.04, x: 0.03, z: 0.03 });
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
    case 'glob':
      b.ico(0.19, 1, 0xf0f2e4, { sz: 1.2 })
        .ico(0.11, 0, 0xd6dac6, { z: -0.24, y: 0.03 })
        .cyl(0.014, 0.024, 0.6, 4, 0xf8f8f0, { rx: Math.PI / 2, z: -0.5 })
        .ico(0.07, 0, 0xffffff, { x: 0.07, y: 0.1, z: 0.1 });
      break;
    case 'spit':
      b.sphere(0.1, 7, 5, 0x78e02c, { sz: 1.6 })
        .cone(0.06, 0.34, 5, 0x4ab01c, { rx: -Math.PI / 2, z: -0.26 })
        .sphere(0.04, 5, 4, 0xd0ff98, { y: 0.05, z: 0.06 });
      break;
    case 'shard':
      b.cone(0.055, 0.56, 4, 0xece4cc, { rx: Math.PI / 2, z: 0.1 })
        .box(0.1, 0.06, 0.16, 0xd2caae, { z: -0.22 })
        .ico(0.065, 0, 0xdcd4ba, { z: -0.3 })
        .cone(0.03, 0.28, 4, 0xf4ecd8, { rx: Math.PI / 2, x: 0.06, y: 0.03, z: -0.05 });
      break;
    case 'feather':
      b.box(0.014, 0.014, 0.74, 0xe8e0d0, { z: 0 })
        .box(0.17, 0.008, 0.5, 0x7a5a3a, { z: -0.06 })
        .box(0.17, 0.009, 0.16, 0xdac8a0, { z: -0.3 })
        .cone(0.014, 0.14, 4, 0xe8e0d0, { rx: Math.PI / 2, z: 0.4 });
      break;
    case 'spike':
      b.cone(0.058, 0.64, 5, 0x8a6a46, { rx: Math.PI / 2, z: 0.1 })
        .cyl(0.065, 0.05, 0.22, 5, 0x4a3a2a, { rx: Math.PI / 2, z: -0.24 })
        .cone(0.022, 0.12, 4, 0xd0b080, { rx: Math.PI / 2, z: 0.46 });
      break;
    case 'boulder':
      b.ico(0.46, 1, 0x8e887e, { sy: 0.88 })
        .ico(0.3, 0, 0x7a756c, { x: 0.3, y: 0.14, z: 0.1 })
        .ico(0.22, 0, 0xa49e92, { x: -0.22, y: -0.16, z: -0.22 })
        .ico(0.16, 0, 0x6c675e, { x: 0.05, y: 0.34, z: -0.2 });
      break;
    case 'flame':
      b.ico(0.17, 0, 0xff8a20, { sz: 1.4 })
        .ico(0.095, 0, 0xfff2b0, { z: 0.04 })
        .cone(0.13, 0.46, 5, 0xff5010, { rx: -Math.PI / 2, z: -0.32 });
      break;
  }
  return b.build()!;
}

/**
 * Per-shot extras: what trails it, how bright, how it is tinted, whether it glows or glints. One scratch object lives with the
 * caller and is read inside `launch`, so a shot allocates nothing.
 */
export interface MissileFx {
  /** Trail style (see missileTrails.ts; 0: the kind's own, if any). */
  trail: number;
  /** Scale on the trail (1 plain, up to PLUS_LIFE[3]). */
  power: number;
  /** Multiplies the body colour (1,1,1 plain). */
  tr: number;
  tg: number;
  tb: number;
  /** Glow level 0..3: faint sparks round the head. Its colour is (gr, gg, gb). */
  glow: number;
  gr: number;
  gg: number;
  gb: number;
  /** Hunter's Mark quarry: a green glint on the head and a green flash on impact. */
  mark: boolean;
  /** A bolt of magic (Magic Missile): never sticks, bursts in this colour. */
  magic: boolean;
}
export function newMissileFx(): MissileFx {
  return { trail: 0, power: 1, tr: 1, tg: 1, tb: 1, glow: 0, gr: 1, gg: 1, gb: 1, mark: false, magic: false };
}
const NO_FX: MissileFx = newMissileFx();

export class Missiles {
  readonly meshes: InstancedMesh[] = [];
  readonly trails: Trails;
  private readonly mats: MeshBasicMaterial[] = [];
  private readonly geos: BufferGeometry[] = [];
  private tier: Tier = MISSILE_TIERS.medium;
  private tierName: QualityLevel = 'medium';
  private readonly cap = MISSILE_TIERS.high.pool;
  private seq = 0;
  private noFx = false;
  // Struct of arrays, sized for the largest tier.
  private readonly kind = new Uint8Array(this.cap);
  private readonly state = new Uint8Array(this.cap);
  private readonly outc = new Uint8Array(this.cap);
  private readonly flags = new Uint8Array(this.cap); // bit0 crit, bit1 kills, bit2 wall, bit3 magic, bit4 mark
  private readonly order = new Uint32Array(this.cap);
  private readonly t = new Float32Array(this.cap);
  private readonly dur = new Float32Array(this.cap);
  private readonly life = new Float32Array(this.cap);
  private readonly apex = new Float32Array(this.cap);
  private readonly spin = new Float32Array(this.cap);
  private readonly pts = new Float32Array(this.cap * 6); // leg start, leg end
  private readonly pos = new Float32Array(this.cap * 3); // stuck world position or entity offset
  private readonly quat = new Float32Array(this.cap * 4);
  private readonly tint = new Float32Array(this.cap * 3).fill(1);
  private readonly glowc = new Float32Array(this.cap * 3);
  private readonly glow = new Uint8Array(this.cap);
  private readonly tslot = new Int8Array(this.cap).fill(-1);
  private readonly tstyle = new Uint8Array(this.cap);
  private readonly acc = new Float32Array(this.cap);
  private mphase = 0;
  private readonly tpow = new Float32Array(this.cap).fill(1);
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
      m.instanceColor = new InstancedBufferAttribute(new Float32Array(this.cap * 3).fill(1), 3);
      m.frustumCulled = false;
      m.visible = false;
      m.count = 0;
      m.renderOrder = 27;
      this.geos.push(geo);
      this.mats.push(mat);
      this.meshes.push(m);
      parent.add(m);
    }
    this.trails = new Trails(parent);
    this.trails.setLimit(TRAIL_TIERS.medium.slots);
  }

  setQuality(q: QualityLevel): void {
    this.tier = MISSILE_TIERS[q];
    this.tierName = q;
    this.trails.setLimit(TRAIL_TIERS[q].slots);
    // Shrinking the pool drops what no longer fits.
    for (let i = this.tier.pool; i < this.cap; i++) this.free(i);
  }

  /** Number of live records, by state (for tests and budget checks). */
  stats(): { flight: number; stuck: number; spent: number; trails: number } {
    let flight = 0;
    let stuck = 0;
    let spent = 0;
    for (let i = 0; i < this.cap; i++) {
      const s = this.state[i];
      if (s === S_FLIGHT) flight++;
      else if (s === S_ENT || s === S_WORLD) stuck++;
      else if (s === S_SPENT) spent++;
    }
    return { flight, stuck, spent, trails: this.trails.active };
  }

  clear(): void {
    for (let i = 0; i < this.cap; i++) this.free(i);
    this.trails.clear();
    for (const m of this.meshes) {
      m.count = 0;
      m.visible = false;
    }
  }

  dispose(): void {
    for (const m of this.meshes) m.removeFromParent();
    this.trails.dispose();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    for (const m of this.meshes) m.dispose();
  }

  private free(i: number): void {
    this.state[i] = S_FREE;
    this.ent[i] = null;
    if (this.tslot[i]! >= 0) {
      this.trails.detach(this.tslot[i]!);
      this.tslot[i] = -1;
    }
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
    this.free(i);
    this.tint[i * 3] = this.tint[i * 3 + 1] = this.tint[i * 3 + 2] = 1;
    this.glow[i] = 0;
    this.acc[i] = 0;
    this.tstyle[i] = 0;
    this.tpow[i] = 1;
    return i;
  }

  /**
   * Release one missile. Points are the leg's world start and end; the flight takes `dur` seconds after `delay`.
   * `target` is the entity it embeds in on a hit (or glances off). `fx` (read now, not kept) adds a trail, tint, glow or mark.
   */
  launch(kind: MissileKind, out: number, sx: number, sy: number, sz: number, ex: number, ey: number, ez: number, dur: number, delay: number, target: string, crit: boolean, kills: boolean, wall: boolean, fx: MissileFx = NO_FX): void {
    const i = this.take();
    if (i < 0) return;
    const k = MISSILE_KINDS.indexOf(kind);
    this.kind[i] = k;
    this.outc[i] = out;
    this.flags[i] = (crit ? 1 : 0) | (kills ? 2 : 0) | (wall ? 4 : 0) | (fx.magic ? 8 : 0) | (fx.mark ? 16 : 0);
    this.t[i] = -delay;
    this.dur[i] = dur;
    const dist = Math.hypot(ex - sx, ez - sz);
    this.apex[i] = arcApex(dist, kind);
    this.spin[i] = TURNS[kind] * Math.PI * 2 * (dist > 16 ? 2 : 1);
    const o = i * 6;
    this.pts[o] = sx; this.pts[o + 1] = sy; this.pts[o + 2] = sz;
    this.pts[o + 3] = ex; this.pts[o + 4] = ey; this.pts[o + 5] = ez;
    this.ent[i] = target;
    // Tints always; trails, glow and glints only where the tier allows them.
    let tr = fx.tr;
    let tg = fx.tg;
    let tb = fx.tb;
    if (fx.mark) { tr *= 0.75; tb *= 0.75; }
    this.tint[i * 3] = tr;
    this.tint[i * 3 + 1] = tg;
    this.tint[i * 3 + 2] = tb;
    if (this.tier.trails && !this.noFx) {
      this.tstyle[i] = fx.mark ? TRAIL_MARK : fx.trail > 0 ? fx.trail : BUILTIN_TRAIL[kind];
      this.glow[i] = fx.glow;
      this.glowc[i * 3] = fx.gr;
      this.glowc[i * 3 + 1] = fx.gg;
      this.glowc[i * 3 + 2] = fx.gb;
      this.tpow[i] = fx.power > 0 ? fx.power : 1;
    }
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
    this.noFx = reduced;
    this.counts.fill(0);
    const fxOn = this.tier.trails && !reduced;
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
        if (fxOn) this.flightFx(i, kind, dt);
        if (this.spin[i]! !== 0) {
          this._q2.setFromAxisAngle(this._x, this.spin[i]! * u);
          this._q.multiply(this._q2);
        }
        this.write(k, this._p, this._q, 1, i);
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
      this.write(k, this._p, this._q, scale, i);
    }
    this.trails.update(dt);
    for (let k = 0; k < this.meshes.length; k++) {
      const m = this.meshes[k]!;
      m.count = this.counts[k]!;
      m.visible = m.count > 0;
      if (m.count > 0) {
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor!.needsUpdate = true;
      }
    }
  }

  /**
   * What a missile in the air sheds: its ribbon follows the head (started on its first frame in the air), a stream of
   * particles by the trail's style, a faint glow for +N or magic ammunition, a green glint at the point for a marked quarry.
   * `this._p` is the head and `this._v` the velocity; both are left as they were.
   */
  private flightFx(i: number, kind: MissileKind, dt: number): void {
    const style = this.tstyle[i]!;
    const flags = this.flags[i]!;
    const host = this.host;
    const p = this._p;
    if (style > 0) {
      const st = TRAIL_STYLES[style]!;
      let slot = this.tslot[i]!;
      if (slot < 0) {
        slot = this.trails.alloc(style, this.tpow[i]!, p.x, p.y, p.z);
        this.tslot[i] = slot;
      } else this.trails.head(slot, p.x, p.y, p.z);
      if (st.rate > 0 && host.spark) {
        let a = this.acc[i]! + st.rate * TRAIL_TIERS[this.tierName].rate * dt;
        let n = 0;
        while (a >= 1 && n < 3) {
          a -= 1;
          n++;
          const r = Math.random();
          const sp = st.speed;
          host.spark(
            p.x + (Math.random() - 0.5) * 0.12, p.y + (Math.random() - 0.5) * 0.12, p.z + (Math.random() - 0.5) * 0.12,
            (Math.random() - 0.5) * sp, (Math.random() - 0.3) * sp, (Math.random() - 0.5) * sp,
            st.plife * (0.7 + 0.6 * r), st.pr, st.pg, st.pb, st.grav, st.grav > 3 ? 0 : 1.5,
          );
        }
        this.acc[i] = a >= 1 ? 0 : a;
      }
    }
    if (host.spark && (this.glow[i]! > 0 || (flags & 16) !== 0)) {
      const lvl = this.glow[i]!;
      if (lvl > 0) {
        const c = i * 3;
        // A faint glow round the head: +1 one soft spark, +3 three.
        for (let g = 0; g < lvl; g++) host.spark(p.x, p.y, p.z, 0, 0, 0, 0.07, this.glowc[c]! * 0.7, this.glowc[c + 1]! * 0.7, this.glowc[c + 2]! * 0.7, 0, 0);
      }
      if ((flags & 16) !== 0) {
        // The green glint rides the point (the head lies half a body ahead of the middle).
        const l = this._v.length() || 1;
        const h = HALF[kind] * BODY;
        const tx = p.x + (this._v.x / l) * h;
        const ty = p.y + (this._v.y / l) * h;
        const tz = p.z + (this._v.z / l) * h;
        // A small bright ring (sparks spread round the travel axis) with a halo and a hot centre, so it reads on pale floors too.
        const nx = this._v.x / l;
        const ny = this._v.y / l;
        const nz = this._v.z / l;
        let ux = -nz;
        let uz = nx;
        const ul = Math.hypot(ux, uz);
        if (ul < 1e-3) { ux = 1; uz = 0; } else { ux /= ul; uz /= ul; }
        // w = n x u (n is unit, u horizontal and perpendicular to it)
        const wx = ny * uz;
        const wy = nz * ux - nx * uz;
        const wz = -ny * ux;
        const ph = this.mphase = (this.mphase + 0.9) % 6.2832;
        for (let g = 0; g < MARK_RING; g++) {
          const a = ph + (g / MARK_RING) * 6.2832;
          const ca = Math.cos(a) * MARK_RING_R;
          const sa = Math.sin(a) * MARK_RING_R;
          host.spark(tx + ux * ca + wx * sa, ty + wy * sa, tz + uz * ca + wz * sa, 0, 0, 0, 0.1, 0.3, 1.0, 0.2, 0, 0);
        }
        host.spark(tx, ty, tz, 0, 0, 0, 0.08, 0.85, 1.0, 0.65, 0, 0);
        host.glow?.(tx, ty, tz, 0.1, 0.25, 0.95, 0.15);
        if (Math.random() < 0.5) host.spark(tx, ty, tz, (Math.random() - 0.5) * 1.6, Math.random() * 1.4, (Math.random() - 0.5) * 1.6, 0.28, 0.4, 1.0, 0.25, 2, 1);
      }
    }
  }

  private write(k: number, p: Vector3, q: Quaternion, scale: number, rec: number): void {
    const n = this.counts[k]!;
    this.counts[k] = n + 1;
    const sc = scale * BODY;
    this._s.set(sc, sc, sc);
    this._m.compose(p, q, this._s);
    const m = this.meshes[k]!;
    m.setMatrixAt(n, this._m);
    const c = m.instanceColor!.array as Float32Array;
    c[n * 3] = this.tint[rec * 3]!;
    c[n * 3 + 1] = this.tint[rec * 3 + 1]!;
    c[n * 3 + 2] = this.tint[rec * 3 + 2]!;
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
    // The ribbon stays where it is and fades.
    if (this.tslot[i]! >= 0) {
      this.trails.detach(this.tslot[i]!);
      this.tslot[i] = -1;
    }
    const impact: Impact = (f & 8) !== 0 ? 'vanish' : IMPACT[kind];
    if (out === OUT_HIT) {
      const crit = (f & 1) !== 0;
      this.host.burst(crit ? 1 : 0, ex, ey, ez, dx, dz);
      if ((f & 16) !== 0) this.host.burst(4, ex, ey, ez, dx, dz);
      if (crit && tier.extras && !reduced) {
        this.host.hitPause(0.08);
        this.host.nudge(dx, dz, 0.16);
      }
      if (impact !== 'stick') {
        this.ends(i, kind, impact, ex, ey, ez, dx, dz, true);
        return;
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
      if (impact !== 'stick') {
        this.ends(i, kind, impact, ex, ey, ez, dx, dz, false);
        return;
      }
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
    // A plain miss. Splats and bursts end here; the rest stick in the floor or the wall behind, with a puff of dust.
    if (impact !== 'stick') {
      this.ends(i, kind, impact, ex, ey, ez, dx, dz, false);
      return;
    }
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

  /** A splat (web, acid, rubble) or a burst that leaves nothing behind: the record is spent at once. */
  private ends(i: number, kind: MissileKind, impact: Impact, x: number, y: number, z: number, dx: number, dz: number, hit: boolean): void {
    if (impact === 'splat') this.host.splat?.(kind, x, y, z, dx, dz, hit);
    else if ((this.flags[i]! & 8) !== 0) this.host.burst(7, x, y, z, dx, dz, this.glowc[i * 3]!, this.glowc[i * 3 + 1]!, this.glowc[i * 3 + 2]!);
    else if (kind === 'flame') this.host.burst(7, x, y, z, dx, dz, 1, 0.5, 0.1);
    else if (!hit) this.host.burst(2, x, y, z, dx, dz);
    this.free(i);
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

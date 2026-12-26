import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Quaternion,
  RingGeometry,
  SphereGeometry,
  Vector3,
} from 'three';
import type { EffectAnchor, EffectElement, QualityLevel, VisualEffect } from '../core/types';
import { spellFxOf, type SpellFx, type SpellTravel } from './spellFx';
import { GeoBuilder } from './gb';
import { missileKindOf, flightTime, type MissOut } from './missileMath';
import { Missiles, OUT_GLANCE, OUT_HIT, OUT_MISS, newMissileFx, type MissileFx } from './missiles';
import { PLUS_LIFE, TRAIL_PALE, trailStyleFor } from './missileTrails';
import { CELL } from './util';

/**
 * Pooled one-shot visual effects (projectiles, beams, area flashes, auras, impacts).
 *
 * Everything is preallocated: two additive Points systems (small sparks, big glows), one InstancedMesh of ground flashes,
 * one InstancedMesh of line segments (beams, trails, arcs), a few projectile meshes, shells and rings. Nothing is
 * allocated per frame and nothing draws while idle (each pool hides itself when empty). A hard cap on live effects and
 * particles applies per quality level.
 */

export interface EffectsHost {
  /** World point on an anchor: an entity (frac of its height) or a cell centre (frac of 1.8). False if the anchor is missing. */
  point(a: EffectAnchor, frac: number, out: Vector3): boolean;
  /** True when the anchor is an entity that is hidden, or a cell not yet revealed by the fog of war. */
  hidden(a: EffectAnchor): boolean;
  cellRevealed(x: number, y: number): boolean;
  groundAt(x: number, y: number): number;
  /** Knock an entity back and freeze animation; resolves at the knock-back peak. */
  impact(id: string, fromX: number, fromZ: number, strength: number): Promise<void>;
  shake(amount: number): void;
  /** True for a wall, solid rock or anything off the map (where a missed shot stops). */
  solid(x: number, y: number): boolean;
  readonly mapSize: { w: number; h: number };
  /** Freeze the figures for a beat (a critical hit). */
  hitPause(seconds: number): void;
  /** Push the camera a little along a direction. */
  nudge(dx: number, dz: number, amount: number): void;
  /** Leaves a decal where a splat landed (world x/z). A no-op on the low tier or off plain floor. */
  decal?(id: string, x: number, z: number, scale?: number): void;
}

const ELEMENTS: EffectElement[] = ['physical', 'fire', 'cold', 'lightning', 'force', 'acid', 'radiant', 'necrotic', 'poison', 'thunder', 'psychic', 'heal', 'holy', 'arcane', 'hunt'];
// r, g, b per element (additive, so bright and saturated).
const PAL = new Float32Array([
  1.0, 0.92, 0.75, // physical
  1.0, 0.45, 0.08, // fire
  0.6, 0.85, 1.0, // cold
  0.85, 0.8, 1.0, // lightning
  0.7, 0.45, 1.0, // force
  0.5, 1.0, 0.2, // acid
  1.0, 0.9, 0.4, // radiant
  0.6, 0.22, 0.75, // necrotic
  0.4, 0.9, 0.3, // poison
  0.8, 0.85, 1.0, // thunder
  1.0, 0.45, 0.8, // psychic
  0.5, 1.0, 0.6, // heal
  1.0, 0.95, 0.6, // holy
  0.6, 0.4, 1.0, // arcane
  0.62, 1.0, 0.25, // hunt (Hunter's Mark: green-gold)
]);
// Saturated, darker body colours for the normal-blended pass (additive light cannot show colour on a pale floor).
const SOLID = new Float32Array([
  0.55, 0.5, 0.4, // physical
  0.85, 0.22, 0.02, // fire
  0.12, 0.38, 0.85, // cold
  0.35, 0.25, 0.75, // lightning
  0.45, 0.2, 0.8, // force
  0.2, 0.62, 0.08, // acid
  0.9, 0.6, 0.05, // radiant
  0.32, 0.08, 0.45, // necrotic
  0.2, 0.55, 0.15, // poison
  0.4, 0.45, 0.68, // thunder
  0.8, 0.2, 0.55, // psychic
  0.2, 0.7, 0.35, // heal
  0.9, 0.68, 0.18, // holy
  0.4, 0.25, 0.8, // arcane
  0.5, 0.72, 0.1, // hunt
]);
const EL_INDEX: Record<string, number> = {};
ELEMENTS.forEach((e, i) => (EL_INDEX[e] = i));
const elOf = (e: EffectElement | undefined, dflt = 0): number => (e ? EL_INDEX[e] ?? dflt : dflt);

const K_PROJ = 1;
const K_BEAM = 2;
const K_AREA = 3;
const K_AURA = 4;
const K_IMPACT = 5;
const K_SMITE = 6;
const K_TETHER = 7;
const K_SPELL = 8;
const MAX_HOPS = 6;
/** Scratch colour for the spell effects (module level: no per-frame allocation). */
const SPELL_COL: number[] = [1, 1, 1];

const SHAPES = ['arrow', 'bolt', 'javelin', 'rock', 'dart', 'orb', 'dagger', 'axe'];
const AURAS = ['heal', 'shield', 'bless', 'buff', 'debuff', 'teleport'];

const MAX_CELLS = 96;
const MAX_VOLLEY = 6;
const POOL_PROJ = 8;
const POOL_SHELL = 3;
const POOL_RING = 3;

interface Caps {
  slots: number;
  cells: number;
  sparks: number;
  glows: number;
  flashes: number;
  segs: number;
  /** Scale on per-cell and burst particle counts. */
  density: number;
  secondary: boolean;
}
const CAPS: Record<QualityLevel, Caps> = {
  high: { slots: 16, cells: 64, sparks: 192, glows: 24, flashes: 128, segs: 420, density: 1, secondary: true },
  medium: { slots: 12, cells: 48, sparks: 128, glows: 16, flashes: 96, segs: 260, density: 0.7, secondary: true },
  low: { slots: 6, cells: 24, sparks: 48, glows: 8, flashes: 36, segs: 100, density: 0.35, secondary: false },
};

interface Slot {
  active: boolean;
  kind: number;
  t: number;
  dur: number;
  resolve: (() => void) | null;
  el: number;
  sx: number;
  sy: number;
  sz: number;
  ex: number;
  ey: number;
  ez: number;
  // projectile
  shape: number;
  hit: boolean;
  /** Drawn by the Missiles pool (weapon shots) rather than the legacy glow path. */
  mis: boolean;
  count: number;
  flight: number;
  arc: number;
  pm: Int8Array;
  arrived: Uint8Array;
  // beam / aura
  style: number;
  jx: Float32Array;
  jy: Float32Array;
  jz: Float32Array;
  jstep: number;
  // area
  cn: number;
  cx: Float32Array;
  cz: Float32Array;
  cd: Float32Array;
  cdone: Uint8Array;
  maxd: number;
  waveDur: number;
  shell: number;
  ring: number;
  cxm: number;
  czm: number;
  hx: number;
  hz: number;
  emitT: number;
  // spell
  fxs: SpellFx | null;
  fxTravel: SpellTravel;
  hn: number;
  bits: number;
  tr: number;
  tg: number;
  tb: number;
}

function makeSlot(): Slot {
  return {
    active: false, kind: 0, t: 0, dur: 1, resolve: null, el: 0, sx: 0, sy: 0, sz: 0, ex: 0, ey: 0, ez: 0,
    shape: 0, hit: true, mis: false, count: 1, flight: 0.2, arc: 0, pm: new Int8Array(MAX_VOLLEY).fill(-1), arrived: new Uint8Array(MAX_VOLLEY),
    style: 0, jx: new Float32Array(8), jy: new Float32Array(8), jz: new Float32Array(8), jstep: -1,
    cn: 0, cx: new Float32Array(MAX_CELLS), cz: new Float32Array(MAX_CELLS), cd: new Float32Array(MAX_CELLS), cdone: new Uint8Array(MAX_CELLS),
    maxd: 1, waveDur: 0.25, shell: -1, ring: -1, cxm: 0, czm: 0, hx: 1, hz: 1, emitT: 0,
    fxs: null, fxTravel: 'none', hn: 0, bits: 0, tr: 1, tg: 1, tb: 1,
  };
}

function dotTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  const t = new CanvasTexture(c);
  t.generateMipmaps = false;
  return t;
}

/** A pooled additive point cloud with per-particle velocity, gravity, drag and fade. */
class Particles {
  readonly points: Points;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly base: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly age: Float32Array;
  private readonly grav: Float32Array;
  private readonly drag: Float32Array;
  private cursor = 0;
  private live = 0;
  limit: number;
  private readonly geo: BufferGeometry;
  private readonly mat: PointsMaterial;

  constructor(readonly n: number, size: number, tex: CanvasTexture) {
    this.limit = n;
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3);
    this.base = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n).fill(0);
    this.age = new Float32Array(n).fill(1);
    this.grav = new Float32Array(n);
    this.drag = new Float32Array(n);
    this.geo = new BufferGeometry();
    this.geo.setAttribute('position', new BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new BufferAttribute(this.col, 3));
    this.mat = new PointsMaterial({ size, map: tex, vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, depthTest: false, sizeAttenuation: true, fog: false });
    this.points = new Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 30;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, r: number, g: number, b: number, grav = 0, drag = 0): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.limit;
    const o = i * 3;
    this.pos[o] = x;
    this.pos[o + 1] = y;
    this.pos[o + 2] = z;
    this.vel[o] = vx;
    this.vel[o + 1] = vy;
    this.vel[o + 2] = vz;
    this.base[o] = r;
    this.base[o + 1] = g;
    this.base[o + 2] = b;
    this.life[i] = life;
    this.age[i] = 0;
    this.grav[i] = grav;
    this.drag[i] = drag;
    this.points.visible = true;
  }

  update(dt: number, gain: number): void {
    if (!this.points.visible) return;
    let live = 0;
    for (let i = 0; i < this.n; i++) {
      const life = this.life[i]!;
      const o = i * 3;
      if (this.age[i]! >= life) {
        if (life > 0) {
          this.col[o] = this.col[o + 1] = this.col[o + 2] = 0;
          this.life[i] = 0;
        }
        continue;
      }
      live++;
      const a = (this.age[i]! += dt);
      const u = a / life;
      const d = Math.max(0, 1 - this.drag[i]! * dt);
      this.vel[o] = this.vel[o]! * d;
      this.vel[o + 1] = this.vel[o + 1]! * d - this.grav[i]! * dt;
      this.vel[o + 2] = this.vel[o + 2]! * d;
      this.pos[o] = this.pos[o]! + this.vel[o]! * dt;
      this.pos[o + 1] = this.pos[o + 1]! + this.vel[o + 1]! * dt;
      this.pos[o + 2] = this.pos[o + 2]! + this.vel[o + 2]! * dt;
      const f = (u < 0.12 ? u / 0.12 : 1 - (u - 0.12) / 0.88) * gain;
      this.col[o] = this.base[o]! * f;
      this.col[o + 1] = this.base[o + 1]! * f;
      this.col[o + 2] = this.base[o + 2]! * f;
    }
    this.live = live;
    this.geo.getAttribute('position').needsUpdate = true;
    this.geo.getAttribute('color').needsUpdate = true;
    if (live === 0) this.points.visible = false;
  }

  get alive(): number {
    return this.live;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

// Scratch objects (module level: no per-frame allocation).
const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _z = new Vector3(0, 0, 1);
const _d = new Vector3();
const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _q2 = new Vector3();

/** Cheap deterministic noise in [0,1), no allocation. */
function hash(a: number, b: number): number {
  const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export class Effects {
  readonly group = new Group();
  private readonly tex = dotTexture();
  private readonly sparks: Particles;
  private readonly glows: Particles;
  private readonly flashes: InstancedMesh;
  private readonly segs: InstancedMesh;
  private flashN = 0;
  private segN = 0;
  private readonly solid: InstancedMesh;
  private solidN = 0;
  private readonly projGeo: BufferGeometry[] = [];
  private readonly projMats: MeshBasicMaterial[] = [];
  private readonly proj: Mesh[] = [];
  private readonly shells: Mesh[] = [];
  private readonly rings: Mesh[] = [];
  private readonly shellUsed = new Uint8Array(POOL_SHELL);
  private readonly ringUsed = new Uint8Array(POOL_RING);
  private readonly slots: Slot[] = [];
  private readonly missiles: Missiles;
  private readonly missOut: MissOut = { x: 0, z: 0, wall: false };
  private readonly mfx: MissileFx = newMissileFx();
  private caps: Caps = CAPS.medium;
  private speed = 1;
  private reduced = false;
  private time = 0;
  private readonly disposables: { dispose(): void }[] = [];

  constructor(private readonly host: EffectsHost) {
    try {
      this.reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      this.reduced = false;
    }
    this.sparks = new Particles(192, 0.28, this.tex);
    this.glows = new Particles(24, 1.5, this.tex);
    this.group.add(this.sparks.points, this.glows.points);
    this.missiles = new Missiles(
      {
        point: (id, frac, out) => this.host.point(id, frac, out),
        hidden: (id) => this.host.hidden(id),
        groundAt: (x, y) => this.host.groundAt(x, y),
        solid: (x, y) => this.host.solid(x, y),
        mapSize: this.host.mapSize,
        burst: (k, x, y, z, dx, dz, r, g, b) => this.missileBurst(k, x, y, z, dx, dz, r, g, b),
        spark: (x, y, z, vx, vy, vz, life, r, g, b, grav, drag) => this.sparks.emit(x, y, z, vx, vy, vz, life, r, g, b, grav, drag),
        glow: (x, y, z, life, r, g, b) => this.glows.emit(x, y, z, 0, 0, 0, life, r, g, b),
        splat: (kind, x, y, z, dx, dz, hit) => this.missileSplat(kind, x, y, z, dx, dz, hit),
        hitPause: (s) => this.host.hitPause(s),
        nudge: (dx, dz, a) => this.host.nudge(dx, dz, a),
      },
      this.group,
    );

    const flashGeo = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const flashMat = new MeshBasicMaterial({ map: this.tex, transparent: true, blending: AdditiveBlending, depthWrite: false, depthTest: false, fog: false, side: DoubleSide });
    this.flashes = new InstancedMesh(flashGeo, flashMat, 128);
    this.flashes.instanceColor = new InstancedBufferAttribute(new Float32Array(128 * 3), 3);
    this.flashes.frustumCulled = false;
    this.flashes.visible = false;
    this.flashes.renderOrder = 28;
    this.flashes.count = 0;
    const segGeo = new CylinderGeometry(1, 1, 1, 5, 1, true).rotateX(Math.PI / 2);
    const segMat = new MeshBasicMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false, depthTest: false, fog: false });
    this.segs = new InstancedMesh(segGeo, segMat, 420);
    this.segs.instanceColor = new InstancedBufferAttribute(new Float32Array(420 * 3), 3);
    this.segs.frustumCulled = false;
    this.segs.visible = false;
    this.segs.renderOrder = 29;
    this.segs.count = 0;
    // Normal-blended saturated bodies under the additive pass, so colour survives on pale floors (one extra draw while used).
    const solidMat = new MeshBasicMaterial({ transparent: false, depthWrite: false, fog: false });
    this.solid = new InstancedMesh(segGeo, solidMat, 420);
    this.solid.instanceColor = new InstancedBufferAttribute(new Float32Array(420 * 3), 3);
    this.solid.frustumCulled = false;
    this.solid.visible = false;
    this.solid.renderOrder = 27;
    this.solid.count = 0;
    this.group.add(this.flashes, this.solid, this.segs);
    this.disposables.push(solidMat, this.solid);
    this.disposables.push(flashGeo, flashMat, segGeo, segMat, this.flashes, this.segs, this.tex, this.sparks, this.glows);

    // Projectile bodies, built along +Z.
    const wood = 0x8a6a3a;
    const steel = 0xd8dce4;
    const arrow = new GeoBuilder().cyl(0.025, 0.025, 0.9, 5, wood, { rx: Math.PI / 2 }).cone(0.06, 0.18, 5, steel, { rx: Math.PI / 2, z: 0.52 }).box(0.16, 0.01, 0.2, 0xe8e0d0, { z: -0.4 }).box(0.01, 0.16, 0.2, 0xe8e0d0, { z: -0.4 }).build()!;
    const bolt = new GeoBuilder().cyl(0.03, 0.03, 0.5, 5, 0x5a4a3a, { rx: Math.PI / 2 }).cone(0.07, 0.16, 4, steel, { rx: Math.PI / 2, z: 0.32 }).build()!;
    const javelin = new GeoBuilder().cyl(0.035, 0.035, 1.5, 5, wood, { rx: Math.PI / 2 }).cone(0.08, 0.3, 5, steel, { rx: Math.PI / 2, z: 0.88 }).build()!;
    const rock = new GeoBuilder().ico(0.14, 0, 0x9a948a).build()!;
    const dart = new GeoBuilder().cone(0.07, 0.4, 4, 0xffffff, { rx: Math.PI / 2, z: 0.1 }).cone(0.05, 0.14, 4, 0xe0e0f0, { rx: -Math.PI / 2, z: -0.17 }).build()!;
    const orb = new GeoBuilder().ico(0.01, 0, 0xffffff).build()!;
    this.projGeo.push(arrow, bolt, javelin, rock, dart, orb);
    this.disposables.push(...this.projGeo);
    for (let i = 0; i < POOL_PROJ; i++) {
      const pmat = new MeshBasicMaterial({ vertexColors: true, fog: false });
      this.projMats.push(pmat);
      this.disposables.push(pmat);
      const m = new Mesh(arrow, pmat);
      m.visible = false;
      m.frustumCulled = false;
      m.renderOrder = 27;
      this.proj.push(m);
      this.group.add(m);
    }
    // Shells (hemisphere / dome) and rings.
    const shellGeo = new SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    const ringGeo = new RingGeometry(0.88, 1, 40).rotateX(-Math.PI / 2);
    this.disposables.push(shellGeo, ringGeo);
    for (let i = 0; i < POOL_SHELL; i++) {
      const mat = new MeshBasicMaterial({ transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false });
      const m = new Mesh(shellGeo, mat);
      m.visible = false;
      m.frustumCulled = false;
      m.renderOrder = 26;
      this.shells.push(m);
      this.group.add(m);
      this.disposables.push(mat);
    }
    for (let i = 0; i < POOL_RING; i++) {
      const mat = new MeshBasicMaterial({ transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false });
      const m = new Mesh(ringGeo, mat);
      m.visible = false;
      m.frustumCulled = false;
      m.renderOrder = 26;
      this.rings.push(m);
      this.group.add(m);
      this.disposables.push(mat);
    }
    for (let i = 0; i < 16; i++) this.slots.push(makeSlot());
    this.setQuality('medium');
  }

  setQuality(q: QualityLevel): void {
    this.caps = CAPS[q];
    this.missiles.setQuality(q);
    this.sparks.limit = this.caps.sparks;
    this.glows.limit = this.caps.glows;
  }

  /** Global time scale (1 normal, 2 fast, 5 skip). */
  setSpeed(s: number): void {
    this.speed = s;
  }

  get reducedMotion(): boolean {
    return this.reduced;
  }

  /** True while any effect is live (for tests and idle checks). */
  get busy(): boolean {
    for (const s of this.slots) if (s.active) return true;
    return false;
  }

  // ---- public ------------------------------------------------------------

  play(fx: VisualEffect): Promise<void> {
    return new Promise<void>((resolve) => {
      try {
        if (!this.start(fx, resolve)) resolve();
      } catch {
        resolve();
      }
    });
  }

  /** Preview only: stop the normal clock; effects then only move through `debugAdvance`. */
  debugPaused = false;

  /** Preview only: advance the effect clock by `seconds` in 1/30 s steps. */
  debugAdvance(seconds: number): void {
    const was = this.debugPaused;
    this.debugPaused = false;
    const n = Math.max(1, Math.round(seconds * 30));
    for (let i = 0; i < n; i++) this.update(seconds / n / (this.speed || 1));
    this.debugPaused = was;
  }

  update(dt: number): void {
    if (this.debugPaused) return;
    this.time += dt;
    const sdt = dt * this.speed;
    this.flashN = 0;
    this.segN = 0;
    this.solidN = 0;
    for (const s of this.slots) {
      if (!s.active) continue;
      s.t += sdt;
      switch (s.kind) {
        case K_PROJ:
          this.updateProj(s, sdt);
          break;
        case K_BEAM:
          this.updateBeam(s, sdt);
          break;
        case K_AREA:
          this.updateArea(s, sdt);
          break;
        case K_AURA:
          this.updateAura(s, sdt);
          break;
        case K_SMITE:
          this.updateSmite(s, sdt);
          break;
        case K_TETHER:
          this.updateTether(s);
          break;
        case K_SPELL:
          this.updateSpell(s, sdt);
          break;
        default:
          break;
      }
      if (s.t >= s.dur) this.finish(s);
    }
    this.flashes.count = this.flashN;
    this.flashes.visible = this.flashN > 0;
    if (this.flashN > 0) {
      this.flashes.instanceMatrix.needsUpdate = true;
      this.flashes.instanceColor!.needsUpdate = true;
    }
    this.segs.count = this.segN;
    this.segs.visible = this.segN > 0;
    if (this.segN > 0) {
      this.segs.instanceMatrix.needsUpdate = true;
      this.segs.instanceColor!.needsUpdate = true;
    }
    this.solid.count = this.solidN;
    this.solid.visible = this.solidN > 0;
    if (this.solidN > 0) {
      this.solid.instanceMatrix.needsUpdate = true;
      this.solid.instanceColor!.needsUpdate = true;
    }
    const gain = this.reduced ? 0.6 : 1;
    this.sparks.update(sdt, gain);
    this.glows.update(sdt, gain);
    this.missiles.update(sdt, this.reduced);
  }

  /** Drop every stuck and spent missile (a new floor). */
  clearMissiles(): void {
    this.missiles.clear();
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const s of this.slots) {
      if (s.resolve) s.resolve();
      s.resolve = null;
      s.active = false;
    }
    this.missiles.dispose();
    for (const d of this.disposables) d.dispose();
  }

  // ---- start -------------------------------------------------------------

  private alloc(kind: number, dur: number, resolve: () => void): Slot | null {
    let n = 0;
    for (let i = 0; i < this.slots.length; i++) if (this.slots[i]!.active) n++;
    if (n >= this.caps.slots) return null;
    for (const s of this.slots) {
      if (s.active) continue;
      s.active = true;
      s.kind = kind;
      s.t = 0;
      s.dur = dur;
      s.resolve = resolve;
      s.shell = -1;
      s.ring = -1;
      s.fxs = null;
      s.jstep = -1;
      s.emitT = 0;
      s.pm.fill(-1);
      s.arrived.fill(0);
      return s;
    }
    return null;
  }

  private start(fx: VisualEffect, resolve: () => void): boolean {
    switch (fx.kind) {
      case 'projectile': {
        if (this.host.hidden(fx.from) || this.host.hidden(fx.to)) return false;
        if (!this.host.point(fx.from, 0.58, _a) || !this.host.point(fx.to, 0.62, _b)) return false;
        const mk = missileKindOf(fx.shape);
        if (mk) return this.startMissile(fx, mk, resolve);
        const s = this.alloc(K_PROJ, 1, resolve);
        if (!s) return false;
        s.sx = _a.x; s.sy = _a.y; s.sz = _a.z;
        s.ex = _b.x; s.ey = _b.y; s.ez = _b.z;
        s.el = elOf(fx.element);
        s.shape = Math.max(0, SHAPES.indexOf(fx.shape));
        s.hit = fx.hit;
        s.mis = false;
        s.count = Math.min(MAX_VOLLEY, Math.max(1, fx.count ?? 1));
        const dist = Math.hypot(s.ex - s.sx, s.ez - s.sz);
        s.flight = Math.min(0.5, Math.max(0.12, dist / (CELL * 11))); // ~22 cells/s: world units are 2 per cell
        s.arc = s.shape === 5 || s.shape === 4 ? Math.min(0.5, dist * 0.04) : Math.min(1.4, 0.15 + dist * 0.1);
        // A miss overshoots: the path runs on past the target for another 35% of the flight.
        s.dur = ((s.count - 1) * 0.07 + s.flight * (fx.hit ? 1 : 1.35)) + (fx.hit ? 0.05 : 0.45);
        for (let i = 0; i < s.count; i++) {
          if (s.shape === 5) continue; // orbs are drawn with glow particles only
          for (let k = 0; k < POOL_PROJ; k++) {
            if (!this.proj[k]!.visible && !this.projTaken(k)) {
              s.pm[i] = k;
              this.proj[k]!.geometry = this.projGeo[s.shape]!;
              this.proj[k]!.visible = true;
              // Arrows, bolts, javelins and rocks keep their own colours; darts take the element's.
              const tint = this.projMats[k]!.color;
              if (s.shape === 4 && s.el !== 0) tint.setRGB(0.35 + PAL[s.el * 3]! * 0.65, 0.35 + PAL[s.el * 3 + 1]! * 0.65, 0.35 + PAL[s.el * 3 + 2]! * 0.65);
              else tint.setRGB(1, 1, 1);
              break;
            }
          }
        }
        return true;
      }
      case 'beam': {
        if (this.host.hidden(fx.from) || this.host.hidden(fx.to)) return false;
        if (!this.host.point(fx.from, 0.58, _a) || !this.host.point(fx.to, 0.62, _b)) return false;
        const s = this.alloc(K_BEAM, 0.3, resolve);
        if (!s) return false;
        s.sx = _a.x; s.sy = _a.y; s.sz = _a.z;
        s.ex = _b.x; s.ey = _b.y; s.ez = _b.z;
        s.el = elOf(fx.element);
        s.hit = true;
        const c = PAL.subarray(s.el * 3, s.el * 3 + 3);
        this.glows.emit(s.sx, s.sy, s.sz, 0, 0, 0, 0.3, c[0]!, c[1]!, c[2]!);
        this.glows.emit(s.ex, s.ey, s.ez, 0, 0, 0, 0.3, c[0]!, c[1]!, c[2]!);
        return true;
      }
      case 'area': {
        if (this.host.hidden(fx.origin)) return false;
        if (!this.host.point(fx.origin, 0, _a)) return false;
        const s = this.alloc(K_AREA, 0.8, resolve);
        if (!s) return false;
        s.el = elOf(fx.element);
        s.ex = _a.x; s.ez = _a.z; s.ey = _a.y;
        // Keep revealed cells only, thinned to the quality cap.
        const cells = fx.cells.filter((c) => this.host.cellRevealed(c.x, c.y));
        const cap = Math.min(MAX_CELLS, this.caps.cells);
        const step = Math.max(1, Math.ceil(cells.length / cap));
        let n = 0;
        let maxd = 0.0001;
        let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
        for (let i = 0; i < cells.length && n < cap; i += step) {
          const c = cells[i]!;
          const x = c.x * CELL + CELL / 2;
          const z = c.y * CELL + CELL / 2;
          s.cx[n] = x;
          s.cz[n] = z;
          s.cd[n] = Math.hypot(x - s.ex, z - s.ez);
          s.cdone[n] = 0;
          maxd = Math.max(maxd, s.cd[n]!);
          minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
          n++;
        }
        if (n === 0) {
          s.active = false;
          return false;
        }
        s.cn = n;
        s.maxd = maxd;
        s.waveDur = 0.25;
        s.dur = 0.25 + 0.5;
        // Angular extent of the cells as seen from the origin, for the sweeping rim (a full circle if the origin is inside).
        let sx = 0;
        let sz = 0;
        for (let i = 0; i < n; i++) {
          sx += s.cx[i]! - s.ex;
          sz += s.cz[i]! - s.ez;
        }
        const mid = Math.atan2(sz, sx);
        let half = 0;
        for (let i = 0; i < n; i++) {
          let d = Math.atan2(s.cz[i]! - s.ez, s.cx[i]! - s.ex) - mid;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          half = Math.max(half, Math.abs(d));
        }
        const nearOrigin = Math.hypot(sx, sz) / n < CELL * 1.2;
        s.cxm = mid;
        s.czm = nearOrigin || half > 2.2 ? Math.PI : Math.min(Math.PI, half + 0.25);
        s.hx = minX;
        s.hz = minZ;
        if (this.caps.secondary && s.el === EL_INDEX.thunder) for (let i = 0; i < POOL_RING; i++) if (!this.ringUsed[i]) { s.ring = i; this.ringUsed[i] = 1; break; }
        return true;
      }
      case 'aura': {
        if (this.host.hidden(fx.on)) return false;
        if (!this.host.point(fx.on, 0, _a)) return false;
        const style = Math.max(0, AURAS.indexOf(fx.style));
        const s = this.alloc(K_AURA, style === 5 ? 0.55 : 0.75, resolve);
        if (!s) return false;
        this.host.point(fx.on, 1, _b);
        s.sx = _a.x; s.sy = _a.y; s.sz = _a.z;
        s.ey = _b.y - _a.y; // height of the entity
        s.style = style;
        s.hit = false;
        s.el = fx.element ? elOf(fx.element) : style === 0 ? EL_INDEX.heal! : style === 1 ? EL_INDEX.force! : style === 2 ? EL_INDEX.holy! : style === 3 ? EL_INDEX.holy! : style === 4 ? EL_INDEX.necrotic! : EL_INDEX.arcane!;
        if (style === 1) for (let i = 0; i < POOL_SHELL; i++) if (!this.shellUsed[i]) { s.shell = i; this.shellUsed[i] = 1; break; }
        if (style === 2) for (let i = 0; i < POOL_RING; i++) if (!this.ringUsed[i]) { s.ring = i; this.ringUsed[i] = 1; break; }
        return true;
      }
      case 'impact': {
        const e = this.host.point(fx.on, 0.6, _a);
        if (!e) return false;
        const strength = Math.min(1, Math.max(0, fx.strength));
        let fromX = _a.x - 0, fromZ = _a.z - 1;
        if (fx.from !== undefined && this.host.point(fx.from, 0.6, _b)) {
          fromX = _b.x;
          fromZ = _b.z;
        }
        const el = elOf(fx.element, 0);
        // Contact burst, a little toward the attacker.
        _d.set(fromX - _a.x, 0, fromZ - _a.z);
        const dl = _d.length() || 1;
        const cx = _a.x + (_d.x / dl) * 0.35;
        const cz = _a.z + (_d.z / dl) * 0.35;
        const c = PAL.subarray(el * 3, el * 3 + 3);
        const n = Math.round((4 + 10 * strength) * this.caps.density) + 1;
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 1.2 + Math.random() * (1.8 + 2 * strength);
          this.sparks.emit(cx, _a.y, cz, Math.cos(a) * sp - (_d.x / dl) * 1.5 * strength, 1 + Math.random() * 1.5, Math.sin(a) * sp - (_d.z / dl) * 1.5 * strength, 0.25 + Math.random() * 0.2, c[0]!, c[1]!, c[2]!, 6, 2);
        }
        this.glows.emit(cx, _a.y, cz, 0, 0, 0, 0.14, c[0]! * 0.45, c[1]! * 0.45, c[2]! * 0.45);
        if (strength >= 0.4 && !this.reduced && this.caps.secondary) this.host.shake(0.05 + 0.3 * strength * strength);
        void this.host.impact(fx.on, fromX, fromZ, strength).then(resolve);
        return true;
      }
      case 'smite': {
        // Divine Smite: arm point (the weapon hand, a little forward) and the target's body.
        if (this.host.hidden(fx.from) && this.host.hidden(fx.on)) return false;
        if (!this.host.point(fx.on, 0.6, _b)) return false;
        if (!this.host.point(fx.from, 0.62, _a)) _a.copy(_b);
        const s = this.alloc(K_SMITE, fx.big ? 0.95 : 0.75, resolve);
        if (!s) return false;
        s.sx = _a.x; s.sy = _a.y; s.sz = _a.z;
        s.ex = _b.x; s.ey = _b.y; s.ez = _b.z;
        this.host.point(fx.on, 0, _c);
        s.maxd = _c.y; // ground under the target
        s.hit = fx.big === true;
        s.el = EL_INDEX[fx.element ?? 'radiant']!;
        if (this.caps.secondary) for (let i = 0; i < POOL_RING; i++) if (!this.ringUsed[i]) { s.ring = i; this.ringUsed[i] = 1; break; }
        return true;
      }
      case 'tether': {
        if (this.host.hidden(fx.from) || this.host.hidden(fx.to)) return false;
        if (!this.host.point(fx.from, 0.6, _a) || !this.host.point(fx.to, 0.62, _b)) return false;
        const s = this.alloc(K_TETHER, 0.5, resolve);
        if (!s) return false;
        s.sx = _a.x; s.sy = _a.y; s.sz = _a.z;
        s.ex = _b.x; s.ey = _b.y; s.ez = _b.z;
        s.el = EL_INDEX.hunt!;
        s.hit = true;
        return true;
      }
      case 'spell':
        return this.startSpell(fx, resolve);
      default:
        return false;
    }
  }

  /** Weapon shots: real meshes on a ballistic arc. The slot only times the promise to the moment the shot reaches the target. */
  private startMissile(fx: Extract<VisualEffect, { kind: 'projectile' }>, mk: NonNullable<ReturnType<typeof missileKindOf>>, resolve: () => void): boolean {
    const s = this.alloc(K_PROJ, 1, resolve);
    if (!s) return false;
    s.mis = true;
    s.hit = fx.hit;
    s.count = Math.min(MAX_VOLLEY, Math.max(1, fx.count ?? 1));
    const extras = this.caps.secondary;
    const glance = !fx.hit && !!fx.glance && extras;
    const kills = !!fx.kills && fx.hit;
    const tid = typeof fx.to === 'string' ? fx.to : '';
    let dx = _b.x - _a.x;
    let dz = _b.z - _a.z;
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    const nx = -dz;
    const nz = dx;
    const sx0 = _a.x, sy0 = _a.y, sz0 = _a.z;
    const tx = _b.x, ty = _b.y, tz = _b.z;
    const flight0 = flightTime(dl, mk);
    let tPass = flight0;
    const mfx = this.fillMissileFx(fx);
    if (mk === 'shot' && extras) this.muzzle(sx0, sy0, sz0, dx, dz);
    for (let i = 0; i < s.count; i++) {
      const spread = s.count > 1 ? (i - (s.count - 1) / 2) : 0;
      const sx = sx0 + nx * spread * 0.1;
      const sz = sz0 + nz * spread * 0.1;
      const jx = (Math.random() - 0.5) * 0.24 + spread * 0.18;
      const jy = (Math.random() - 0.5) * 0.4;
      if (fx.hit || glance) {
        // Land on the near surface of the body, not its middle.
        const ex = tx - dx * 0.34 + nx * jx;
        const ez = tz - dz * 0.34 + nz * jx;
        const ey = ty + jy;
        const d = Math.hypot(ex - sx, ez - sz);
        const dur = flightTime(d, mk);
        tPass = dur;
        this.missiles.launch(mk, fx.hit ? OUT_HIT : OUT_GLANCE, sx, sy0, sz, ex, ey, ez, dur, i * 0.07, tid, !!fx.crit, kills, false, mfx);
      } else {
        // A miss runs on past the target and into the floor or the wall behind it, a little to one side.
        const side = (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 0.7);
        this.missiles.missEnd(sx, sz, tx, tz, side, Math.random(), this.missOut);
        const m = this.missOut;
        const g = this.missiles.groundY(m.x, m.z);
        const ey = m.wall ? g + 0.4 + Math.random() * 0.8 : g + 0.02;
        const d = Math.hypot(m.x - sx, m.z - sz);
        const dur = flightTime(d, mk);
        // The promise resolves as the shot passes the target, a fraction of the way along its horizontal run.
        tPass = dur * Math.min(1, Math.hypot(tx - sx, tz - sz) / (d || 1));
        this.missiles.launch(mk, OUT_MISS, sx, sy0, sz, m.x, ey, m.z, dur, i * 0.07, tid, false, false, m.wall, mfx);
      }
    }
    s.flight = tPass;
    s.dur = (s.count - 1) * 0.07 + tPass + 0.01;
    return true;
  }

  /** Particles for a missile landing: 0 hit, 1 crit, 2 dust, 3 glance spark. */
  private missileBurst(kind: number, x: number, y: number, z: number, dx: number, dz: number, cr = 1, cg = 1, cb = 1): void {
    const dens = this.caps.density;
    if (kind === 4) {
      // Hunter's Mark: a clear green flash (a big glow, a hot core and a ring of sparks) and green sparks.
      this.glows.emit(x, y, z, 0, 0, 0, 0.38, 0.3, 1, 0.2);
      this.glows.emit(x, y, z, 0, 0, 0, 0.2, 0.85, 1, 0.6);
      const n = Math.max(4, Math.round(12 * dens));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        this.sparks.emit(x, y, z, Math.cos(a) * 2.4, 0.4 + Math.random() * 1.6, Math.sin(a) * 2.4, 0.3 + Math.random() * 0.2, 0.3, 1, 0.2, 4, 1);
      }
      return;
    }
    if (kind === 7) {
      // A bolt of magic or fire ending: a flash and sparks in its own colour.
      this.glows.emit(x, y, z, 0, 0, 0, 0.2, cr, cg, cb);
      const n = Math.max(3, Math.round(10 * dens));
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2;
        this.sparks.emit(x, y, z, Math.cos(a) * 2, 0.4 + Math.random() * 1.6, Math.sin(a) * 2, 0.22 + Math.random() * 0.2, cr, cg, cb, 4, 1);
      }
      return;
    }
    if (kind === 2) {
      const n = Math.max(2, Math.round(5 * dens));
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2;
        this.sparks.emit(x, y + 0.05, z, Math.cos(a) * 0.7, 0.3 + Math.random() * 0.5, Math.sin(a) * 0.7, 0.35 + Math.random() * 0.2, 0.34, 0.3, 0.24, 1.5, 2);
      }
      return;
    }
    if (kind === 3) {
      const n = Math.max(3, Math.round(8 * dens));
      for (let k = 0; k < n; k++) {
        const a = Math.atan2(-dz, -dx) + (Math.random() - 0.5) * 2.2;
        this.sparks.emit(x, y, z, Math.cos(a) * (1.5 + Math.random() * 2), 0.6 + Math.random() * 1.4, Math.sin(a) * (1.5 + Math.random() * 2), 0.18 + Math.random() * 0.12, 1, 0.85, 0.5, 5, 1);
      }
      this.glows.emit(x, y, z, 0, 0, 0, 0.12, 1, 0.85, 0.5);
      return;
    }
    const crit = kind === 1;
    const n = Math.max(2, Math.round((crit ? 14 : 5) * dens));
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const v = crit ? 2.6 : 1.5;
      this.sparks.emit(x, y, z, Math.cos(a) * v, 0.6 + Math.random() * (crit ? 2.4 : 1.2), Math.sin(a) * v, 0.25 + Math.random() * 0.2, 1, crit ? 0.7 : 0.9, crit ? 0.35 : 0.7, 5, 1);
    }
    if (crit) {
      this.glows.emit(x, y, z, 0, 0, 0, 0.25, 1, 0.7, 0.3);
      this.glows.emit(x, y, z, 0, 0, 0, 0.18, 1, 0.95, 0.8);
    }
  }

  /** A web glob, acid spit or boulder bursting: particles and a floor mark (where the tier has decals). */
  private missileSplat(kind: string, x: number, y: number, z: number, dx: number, dz: number, hit: boolean): void {
    const dens = this.caps.density;
    if (kind === 'glob') {
      const n = Math.max(4, Math.round(12 * dens));
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2;
        const v = 0.8 + Math.random() * 1.4;
        this.sparks.emit(x, y, z, Math.cos(a) * v, 0.2 + Math.random() * 1.0, Math.sin(a) * v, 0.35 + Math.random() * 0.2, 0.95, 0.97, 0.88, 3, 2);
      }
      this.glows.emit(x, y, z, 0, 0, 0, 0.18, 0.8, 0.85, 0.75);
      this.host.decal?.('spider_web', x, z, 0.9);
    } else if (kind === 'spit') {
      const n = Math.max(4, Math.round(11 * dens));
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2;
        const v = 0.8 + Math.random() * 1.8;
        this.sparks.emit(x, y, z, Math.cos(a) * v, 0.5 + Math.random() * 1.6, Math.sin(a) * v, 0.3 + Math.random() * 0.2, 0.45, 1, 0.15, 8, 0.5);
      }
      this.glows.emit(x, y, z, 0, 0, 0, 0.16, 0.4, 0.9, 0.15);
      this.host.decal?.('acid_pool', x, z, 0.6);
    } else {
      // Boulder: a ring of dust, a few chunks and a thump.
      const n = Math.max(6, Math.round(16 * dens));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + Math.random() * 0.3;
        this.sparks.emit(x, y + 0.1, z, Math.cos(a) * 2.6, 0.2 + Math.random() * 0.4, Math.sin(a) * 2.6, 0.5 + Math.random() * 0.2, 0.78, 0.7, 0.56, 0.5, 3);
      }
      const m = Math.max(3, Math.round(7 * dens));
      for (let k = 0; k < m; k++) {
        const a = Math.random() * Math.PI * 2;
        this.sparks.emit(x, y, z, Math.cos(a) * 1.6, 2 + Math.random() * 2.4, Math.sin(a) * 1.6, 0.4 + Math.random() * 0.2, 0.6, 0.56, 0.5, 11, 0.4);
      }
      this.glows.emit(x, y + 0.1, z, 0, 0, 0, 0.2, 0.7, 0.62, 0.5);
      this.host.shake(hit ? 0.35 : 0.2);
      this.host.decal?.('dust_rubble', x, z, 0.7);
    }
    void dx;
    void dz;
  }

  /** A pistol or musket: a flash at the muzzle, a few sparks forward and a puff of smoke that hangs. */
  private muzzle(x: number, y: number, z: number, dx: number, dz: number): void {
    const dens = this.caps.density;
    const mx = x + dx * 0.55;
    const mz = z + dz * 0.55;
    this.glows.emit(mx, y, mz, 0, 0, 0, 0.14, 1, 0.8, 0.4);
    this.glows.emit(mx, y, mz, 0, 0, 0, 0.08, 1, 0.95, 0.7);
    const n = Math.max(3, Math.round(7 * dens));
    for (let k = 0; k < n; k++) {
      const sp = 3 + Math.random() * 4;
      this.sparks.emit(mx, y, mz, dx * sp + (Math.random() - 0.5) * 2, (Math.random() - 0.3) * 1.5, dz * sp + (Math.random() - 0.5) * 2, 0.1 + Math.random() * 0.08, 1, 0.85, 0.4, 0, 2);
    }
    const sm = Math.max(2, Math.round(6 * dens));
    for (let k = 0; k < sm; k++) {
      const sp = 0.5 + Math.random() * 1.1;
      this.sparks.emit(mx + (Math.random() - 0.5) * 0.15, y + (Math.random() - 0.5) * 0.1, mz + (Math.random() - 0.5) * 0.15, dx * sp + (Math.random() - 0.5) * 0.5, 0.25 + Math.random() * 0.4, dz * sp + (Math.random() - 0.5) * 0.5, 0.7 + Math.random() * 0.4, 0.62, 0.62, 0.64, -0.3, 2.2);
    }
  }

  /**
   * The shot's extras into the scratch record: an element trail for a runed weapon (or a non-weapon element), a faint glow and a
   * longer pale trail for +N, a tint, the Hunter's Mark glint, and the bolt-of-magic mode for Magic Missile's darts.
   */
  private fillMissileFx(fx: Extract<VisualEffect, { kind: 'projectile' }>): MissileFx {
    const f = this.mfx;
    f.trail = 0;
    f.power = 1;
    f.tr = f.tg = f.tb = 1;
    f.glow = 0;
    f.gr = 0.8;
    f.gg = 0.9;
    f.gb = 1;
    f.mark = !!fx.marked;
    f.magic = fx.shape === 'dart' && fx.element !== 'physical';
    const plus = Math.max(0, Math.min(3, Math.round(fx.plus ?? 0)));
    const el = fx.trail && fx.trail !== 'physical' ? fx.trail : fx.element !== 'physical' ? fx.element : undefined;
    if (f.magic) {
      // A force dart: the element's colour all through, bright, with a trail and a strong glow.
      const c = elOf(fx.element) * 3;
      f.tr = PAL[c]!; f.tg = PAL[c + 1]!; f.tb = PAL[c + 2]!;
      f.gr = PAL[c]!; f.gg = PAL[c + 1]!; f.gb = PAL[c + 2]!;
      f.trail = trailStyleFor(fx.element) || 4;
      f.glow = 2;
      f.power = 1.1;
      return f;
    }
    if (el) {
      const c = elOf(el) * 3;
      f.trail = trailStyleFor(el);
      // A light tint of the element (the body stays readable), the glow in its colour.
      f.tr = 1 - 0.5 * (1 - PAL[c]!); f.tg = 1 - 0.5 * (1 - PAL[c + 1]!); f.tb = 1 - 0.5 * (1 - PAL[c + 2]!);
      f.gr = PAL[c]!; f.gg = PAL[c + 1]!; f.gb = PAL[c + 2]!;
      f.glow = Math.max(1, plus);
    } else if (plus > 0) {
      f.trail = TRAIL_PALE;
      f.glow = plus;
    }
    f.power = PLUS_LIFE[plus]!;
    return f;
  }

  private projTaken(k: number): boolean {
    for (const s of this.slots) {
      if (!s.active || s.kind !== K_PROJ) continue;
      for (let i = 0; i < MAX_VOLLEY; i++) if (s.pm[i] === k) return true;
    }
    return false;
  }

  private finish(s: Slot): void {
    s.active = false;
    for (let i = 0; i < MAX_VOLLEY; i++) {
      if (s.pm[i]! >= 0) this.proj[s.pm[i]!]!.visible = false;
      s.pm[i] = -1;
    }
    if (s.shell >= 0) {
      this.shells[s.shell]!.visible = false;
      this.shellUsed[s.shell] = 0;
      s.shell = -1;
    }
    if (s.ring >= 0) {
      this.rings[s.ring]!.visible = false;
      this.ringUsed[s.ring] = 0;
      s.ring = -1;
    }
    this.fire(s);
  }

  private fire(s: Slot): void {
    const r = s.resolve;
    s.resolve = null;
    if (r) r();
  }

  // ---- instance writers --------------------------------------------------

  private addFlash(x: number, y: number, z: number, size: number, r: number, g: number, b: number): void {
    const i = this.flashN;
    if (i >= this.caps.flashes) return;
    this.flashN++;
    _p.set(x, y, z);
    _s.set(size, 1, size);
    _m.compose(_p, _q.identity(), _s);
    this.flashes.setMatrixAt(i, _m);
    const a = this.flashes.instanceColor!.array as Float32Array;
    a[i * 3] = r;
    a[i * 3 + 1] = g;
    a[i * 3 + 2] = b;
  }

  private addSeg(ax: number, ay: number, az: number, bx: number, by: number, bz: number, radius: number, r: number, g: number, b: number): void {
    const i = this.segN;
    if (i >= this.caps.segs) return;
    _d.set(bx - ax, by - ay, bz - az);
    const len = _d.length();
    if (len < 1e-4) return;
    this.segN++;
    _d.multiplyScalar(1 / len);
    _q.setFromUnitVectors(_z, _d);
    _p.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    _s.set(radius, radius, len);
    _m.compose(_p, _q, _s);
    this.segs.setMatrixAt(i, _m);
    const a = this.segs.instanceColor!.array as Float32Array;
    a[i * 3] = r;
    a[i * 3 + 1] = g;
    a[i * 3 + 2] = b;
  }

  /** A normal-blended, saturated segment (colour in [0,1], no fade: callers shrink it instead). */
  private addSolid(ax: number, ay: number, az: number, bx: number, by: number, bz: number, radius: number, r: number, g: number, b: number): void {
    const i = this.solidN;
    if (i >= this.caps.segs) return;
    _d.set(bx - ax, by - ay, bz - az);
    const len = _d.length();
    if (len < 1e-4 || radius < 1e-3) return;
    this.solidN++;
    _d.multiplyScalar(1 / len);
    _q.setFromUnitVectors(_z, _d);
    _p.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    _s.set(radius, radius, len);
    _m.compose(_p, _q, _s);
    this.solid.setMatrixAt(i, _m);
    const a = this.solid.instanceColor!.array as Float32Array;
    a[i * 3] = r;
    a[i * 3 + 1] = g;
    a[i * 3 + 2] = b;
  }

  // ---- projectile --------------------------------------------------------

  private projPos(s: Slot, i: number, u: number, out: Vector3): void {
    const over = s.hit ? 1 : 1.35;
    const uu = Math.min(over, Math.max(0, u));
    const dx = s.ex - s.sx;
    const dy = s.ey - s.sy;
    const dz = s.ez - s.sz;
    const ex = dx * uu;
    let ey = dy * uu;
    const ez = dz * uu;
    if (!s.hit && uu > 1) ey -= (uu - 1) * 2.2; // a miss dips toward the floor
    const arcK = Math.sin(Math.PI * Math.min(1, uu / (s.hit ? 1 : 1.35))) * s.arc;
    const len = Math.hypot(dx, dz) || 1;
    const lat = (i - (s.count - 1) / 2) * 0.45 * Math.sin(Math.PI * Math.min(1, uu));
    out.set(s.sx + ex + (-dz / len) * lat, s.sy + ey + arcK, s.sz + ez + (dx / len) * lat);
  }

  private updateProj(s: Slot, dt: number): void {
    if (s.mis) return; // timed only: the Missiles pool animates the shot
    const c = PAL.subarray(s.el * 3, s.el * 3 + 3);
    const glowy = s.el !== 0 || s.shape === 5 || s.shape === 4;
    let allArrived = true;
    for (let i = 0; i < s.count; i++) {
      const u = (s.t - i * 0.07) / s.flight;
      const end = s.hit ? 1 : 1.35;
      if (u < 0) {
        allArrived = false;
        continue;
      }
      if (u < 1) allArrived = false;
      const pmI = s.pm[i]!;
      if (u <= end) {
        this.projPos(s, i, u, _a);
        this.projPos(s, i, u + 0.03, _b);
        // trail
        this.projPos(s, i, Math.max(0, u - 0.18), _p);
        if (glowy) {
          this.addSeg(_p.x, _p.y, _p.z, _a.x, _a.y, _a.z, s.shape === 5 ? 0.1 : 0.05, c[0]! * 0.9, c[1]! * 0.9, c[2]! * 0.9);
          if (s.shape === 5 || s.shape === 4) this.glows.emit(_a.x, _a.y, _a.z, 0, 0, 0, 0.12, c[0]!, c[1]!, c[2]!);
        } else {
          this.addSeg(_p.x, _p.y, _p.z, _a.x, _a.y, _a.z, 0.02, 0.5, 0.5, 0.45);
        }
        if (pmI >= 0) {
          const m = this.proj[pmI]!;
          m.position.copy(_a);
          _d.copy(_b).sub(_a);
          if (_d.lengthSq() > 1e-8) {
            _d.normalize();
            m.quaternion.setFromUnitVectors(_z, _d);
          }
          m.visible = true;
        }
      } else if (pmI >= 0) {
        // Past the end of the path.
        if (s.hit || s.shape > 2) this.proj[pmI]!.visible = false;
        else if (u > end + 0.9) this.proj[pmI]!.visible = false;
      }
      if (u >= 1 && !s.arrived[i]) {
        s.arrived[i] = 1;
        this.projPos(s, i, Math.min(1, u), _a);
        if (s.hit) {
          if (pmI >= 0 && s.shape <= 2) this.proj[pmI]!.visible = false;
          const n = Math.round((glowy ? 6 : 3) * this.caps.density) + 1;
          for (let k = 0; k < n; k++) {
            const a = Math.random() * Math.PI * 2;
            this.sparks.emit(_a.x, _a.y, _a.z, Math.cos(a) * 1.6, 0.6 + Math.random() * 1.4, Math.sin(a) * 1.6, 0.25 + Math.random() * 0.15, c[0]!, c[1]!, c[2]!, 5, 1);
          }
          if (glowy) this.glows.emit(_a.x, _a.y, _a.z, 0, 0, 0, 0.2, c[0]!, c[1]!, c[2]!);
        }
      }
    }
    // Resolve on arrival of the last missile.
    if (allArrived && s.resolve) this.fire(s);
    // A hit effect ends as soon as the last missile lands plus a beat.
    if (allArrived && s.hit && s.t > s.dur - 0.05) s.t = s.dur;
    void dt;
  }

  // ---- beam --------------------------------------------------------------

  private updateBeam(s: Slot, dt: number): void {
    void dt;
    const t = s.t;
    const k = t < 0.04 ? t / 0.04 : Math.max(0, 1 - (t - 0.04) / 0.26);
    const gain = this.reduced ? 0.6 : 1;
    const c = PAL.subarray(s.el * 3, s.el * 3 + 3);
    const lightning = s.el === EL_INDEX.lightning;
    const f = k * gain;
    if (lightning) {
      // Jagged polyline, re-rolled about 30 times a second.
      const step = Math.floor(t * 30);
      const N = 7;
      if (step !== s.jstep) {
        s.jstep = step;
        const dx = s.ex - s.sx;
        const dy = s.ey - s.sy;
        const dz = s.ez - s.sz;
        const len = Math.hypot(dx, dz) || 1;
        for (let i = 0; i <= N; i++) {
          const u = i / N;
          const j = i === 0 || i === N ? 0 : (Math.random() - 0.5) * 0.7;
          const j2 = i === 0 || i === N ? 0 : (Math.random() - 0.5) * 0.5;
          s.jx[i] = s.sx + dx * u + (-dz / len) * j;
          s.jy[i] = s.sy + dy * u + j2;
          s.jz[i] = s.sz + dz * u + (dx / len) * j;
        }
      }
      for (let i = 0; i < N; i++) {
        this.addSeg(s.jx[i]!, s.jy[i]!, s.jz[i]!, s.jx[i + 1]!, s.jy[i + 1]!, s.jz[i + 1]!, 0.05, f, f * 0.95, f);
        this.addSeg(s.jx[i]!, s.jy[i]!, s.jz[i]!, s.jx[i + 1]!, s.jy[i + 1]!, s.jz[i + 1]!, 0.17, c[0]! * f * 0.4, c[1]! * f * 0.3, c[2]! * f * 0.6);
      }
    } else {
      this.addSeg(s.sx, s.sy, s.sz, s.ex, s.ey, s.ez, 0.06 * (0.6 + k), 1 * f, 1 * f, 1 * f);
      this.addSeg(s.sx, s.sy, s.sz, s.ex, s.ey, s.ez, 0.2 * (0.5 + k), c[0]! * f * 0.55, c[1]! * f * 0.55, c[2]! * f * 0.55);
    }
    if (s.el === EL_INDEX.cold && s.emitT < 0.2 && this.caps.secondary) {
      s.emitT += 0.04;
      const n = Math.round(4 * this.caps.density) + 1;
      for (let i = 0; i < n; i++) {
        this.sparks.emit(s.ex + (Math.random() - 0.5) * 0.6, s.ey + (Math.random() - 0.3) * 0.5, s.ez + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 1.2, 0.3 + Math.random(), (Math.random() - 0.5) * 1.2, 0.45, 0.8, 0.95, 1, 1.5, 1);
      }
    }
    if (t >= 0.05 && s.resolve) this.fire(s);
  }

  // ---- area --------------------------------------------------------------

  private emitCell(el: number, x: number, y: number, z: number): void {
    const c = PAL.subarray(el * 3, el * 3 + 3);
    const rnd = Math.random;
    const dens = this.caps.density;
    const n = dens > 0.9 ? 3 : dens > 0.5 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const ox = (rnd() - 0.5) * CELL * 0.7;
      const oz = (rnd() - 0.5) * CELL * 0.7;
      switch (el) {
        case 1: // fire: tongues that rise
          this.sparks.emit(x + ox, y + 0.1, z + oz, 0, 1.4 + rnd() * 1.4, 0, 0.45 + rnd() * 0.2, c[0]!, 0.35 + rnd() * 0.4, 0.05, 0, 0.5);
          break;
        case 2: // cold: mist and shards
          this.sparks.emit(x + ox, y + 0.5 + rnd() * 0.4, z + oz, (rnd() - 0.5) * 0.5, 0.2, (rnd() - 0.5) * 0.5, 0.6, 0.75, 0.92, 1, 1.2, 0.5);
          break;
        case 3: // lightning: quick white-violet sparks
          this.sparks.emit(x + ox, y + 0.2 + rnd() * 0.8, z + oz, (rnd() - 0.5) * 4, (rnd() - 0.5) * 3, (rnd() - 0.5) * 4, 0.18, 0.9, 0.85, 1, 0, 2);
          break;
        case 5:
        case 8: // acid, poison: green splash and cloud
          this.sparks.emit(x + ox, y + 0.2, z + oz, (rnd() - 0.5) * 1.5, 1.2 + rnd(), (rnd() - 0.5) * 1.5, 0.6, c[0]!, c[1]!, c[2]!, 4, 0.4);
          break;
        case 6:
        case 12: // radiant, holy: gold motes
          this.sparks.emit(x + ox, y + 0.2, z + oz, 0, 0.7 + rnd() * 0.6, 0, 0.8, c[0]!, c[1]!, c[2]!, 0, 0.3);
          break;
        case 7: // necrotic: dark wisps
          this.sparks.emit(x + ox, y + 0.2, z + oz, (rnd() - 0.5) * 0.8, 0.5 + rnd() * 0.5, (rnd() - 0.5) * 0.8, 0.8, c[0]!, c[1]!, c[2]!, 0, 0.5);
          break;
        case 9: // thunder: dust
          this.sparks.emit(x + ox, y + 0.15, z + oz, ox * 2, 0.4, oz * 2, 0.4, 0.8, 0.8, 0.9, 1, 1);
          break;
        default: // force, arcane, psychic, physical: violet shimmer
          this.sparks.emit(x + ox, y + 0.2 + rnd() * 0.6, z + oz, (rnd() - 0.5) * 0.6, 0.4 + rnd() * 0.5, (rnd() - 0.5) * 0.6, 0.6, c[0]!, c[1]!, c[2]!, 0, 0.5);
          break;
      }
    }
  }

  private updateArea(s: Slot, dt: number): void {
    void dt;
    const el = s.el;
    const c = PAL.subarray(el * 3, el * 3 + 3);
    const gain = this.reduced ? 0.6 : 1;
    const t = s.t;
    const tongues = this.caps.density > 0.9 ? 3 : this.caps.density > 0.5 ? 2 : 1;
    const step = Math.floor(t * 24);
    for (let i = 0; i < s.cn; i++) {
      const delay = (s.cd[i]! / s.maxd) * s.waveDur;
      const u = (t - delay) / 0.42;
      if (u < 0 || u > 1) continue;
      if (!s.cdone[i]) {
        s.cdone[i] = 1;
        this.emitCell(el, s.cx[i]!, s.ey, s.cz[i]!);
      }
      // Quick rise, slow fade; never lets the additive total get near white.
      const env = (u < 0.25 ? u / 0.25 : 1 - (u - 0.25) / 0.75) * gain;
      const cx = s.cx[i]!;
      const cz = s.cz[i]!;
      const y0 = s.ey + 0.06;
      // A faint footprint so the tiles that are hit read as the shape.
      for (let k = 0; k < tongues; k++) {
        const h1 = hash(i * 7 + k, 1 + step * 0.37);
        const h2 = hash(i * 13 + k * 3, 5 + step * 0.21);
        const h3 = hash(i + k * 31, 9);
        const ox = (h3 - 0.5) * CELL * 0.62;
        const oz = (hash(i * 3 + k, 11) - 0.5) * CELL * 0.62;
        const bx = cx + ox;
        const bz = cz + oz;
        switch (el) {
          case 1: { // fire: flickering tongues, deep orange with a hot core
            const L = (0.45 + 0.7 * h1) * env;
            const sway = (h2 - 0.5) * 0.35;
            this.addSolid(bx, y0, bz, bx + sway, y0 + L, bz + sway * 0.6, 0.1 * Math.min(1, env * 1.4), SOLID[3 * 1]!, SOLID[3 * 1 + 1]!, SOLID[3 * 1 + 2]!);
            this.addSolid(bx, y0, bz, bx + sway * 0.7, y0 + L * 0.7, bz + sway * 0.4, 0.06 * Math.min(1, env * 1.4), 0.98, 0.5, 0.05);
            this.addSeg(bx, y0, bz, bx + sway * 0.6, y0 + L * 0.5, bz + sway * 0.4, 0.035, 0.8 * env, 0.55 * env, 0.2 * env);
            break;
          }
          case 2: { // cold: shards leaning outward
            const L = (0.35 + 0.5 * h1) * Math.min(1, u * 5) * (1 - u * 0.5) * gain;
            const lean = (h2 - 0.5) * 0.7;
            this.addSolid(bx, y0, bz, bx + lean, y0 + L, bz - lean * 0.5, 0.075 * Math.min(1, env * 1.4), SOLID[6]!, SOLID[7]!, SOLID[8]!);
            this.addSolid(bx, y0, bz, bx + lean * 0.9, y0 + L * 0.85, bz - lean * 0.45, 0.04 * Math.min(1, env * 1.4), 0.55, 0.8, 1.0);
            this.addSeg(bx, y0, bz, bx + lean * 0.9, y0 + L * 0.9, bz - lean * 0.45, 0.018, 0.8 * env, 0.95 * env, 1.0 * env);
            break;
          }
          case 3: { // lightning: thin bright arcs chaining from cell to cell (the first from the origin)
            if (k > 0) break;
            const px = i === 0 ? s.ex : s.cx[i - 1]!;
            const pz = i === 0 ? s.ez : s.cz[i - 1]!;
            const mx = (cx + px) / 2 + (h2 - 0.5) * 1.1;
            const mz = (cz + pz) / 2 + (h3 - 0.5) * 1.1;
            const f = Math.min(1, 1.3 * env);
            this.addSeg(px, y0 + 0.9, pz, mx, y0 + 1.15, mz, 0.05, f * 0.85, f * 0.8, f);
            this.addSeg(mx, y0 + 1.15, mz, cx, y0 + 0.5, cz, 0.05, f * 0.85, f * 0.8, f);
            this.addSolid(px, y0 + 0.9, pz, mx, y0 + 1.15, mz, 0.075 * Math.min(1, f), SOLID[9]!, SOLID[10]!, SOLID[11]!);
            this.addSolid(mx, y0 + 1.15, mz, cx, y0 + 0.5, cz, 0.075 * Math.min(1, f), SOLID[9]!, SOLID[10]!, SOLID[11]!);
            break;
          }
          case 5:
          case 8: { // acid / poison: short fat green spurts
            const L = (0.25 + 0.35 * h1) * env;
            this.addSolid(bx, y0, bz, bx + (h2 - 0.5) * 0.3, y0 + L, bz, 0.1 * Math.min(1, env * 1.4), SOLID[3 * el]!, SOLID[3 * el + 1]!, SOLID[3 * el + 2]!);
            this.addSeg(bx, y0 + L * 0.2, bz, bx, y0 + L * 0.8, bz, 0.03, c[0]! * 0.5 * env, c[1]! * 0.8 * env, c[2]! * 0.3 * env);
            break;
          }
          case 6:
          case 12: { // radiant / holy: tall thin gold rays
            const L = (0.8 + 0.9 * h1) * env;
            this.addSolid(bx, y0, bz, bx, y0 + L, bz, 0.05 * Math.min(1, env * 1.4), SOLID[3 * el]!, SOLID[3 * el + 1]!, SOLID[3 * el + 2]!);
            this.addSeg(bx, y0, bz, bx, y0 + L, bz, 0.025, c[0]! * 0.9 * env, c[1]! * 0.85 * env, c[2]! * 0.5 * env);
            break;
          }
          case 7: { // necrotic: dark-violet wisps with a pale edge
            const L = (0.4 + 0.6 * h1) * env;
            const sway = (h2 - 0.5) * 0.6;
            this.addSolid(bx, y0, bz, bx + sway, y0 + L, bz + sway, 0.09 * Math.min(1, env * 1.4), SOLID[21]!, SOLID[22]!, SOLID[23]!);
            this.addSeg(bx, y0, bz, bx + sway * 0.8, y0 + L * 0.8, bz + sway * 0.8, 0.02, 0.7 * env, 0.6 * env, 0.8 * env);
            break;
          }
          case 9: // thunder: low grey-blue dust stubs (the ring is the leading edge and a ground ring)
            this.addSolid(bx, y0, bz, bx + ox * 0.5, y0 + 0.5 * env, bz + oz * 0.5, 0.17 * Math.min(1, env * 1.4), 0.3, 0.36, 0.58);
            break;
          default: { // force, arcane, psychic, physical: expanding ripple on the tile
            if (k > 0) break;
            const r = CELL * (0.35 + 0.6 * u);
            this.addFlash(cx, y0 + 0.04, cz, r, c[0]! * 0.22 * env, c[1]! * 0.22 * env, c[2]! * 0.3 * env);
            break;
          }
        }
      }
    }
    // The leading edge: a thin bright arc sweeping outward across the affected region (a full ring for a burst).
    const wave = Math.min(1, t / s.waveDur);
    if (wave > 0 && t < s.waveDur + 0.12 && el !== EL_INDEX.lightning) {
      const rad = (0.15 + 0.85 * wave) * (s.maxd + CELL * 0.5);
      const fade = t < s.waveDur ? 1 : Math.max(0, 1 - (t - s.waveDur) / 0.12);
      const full = s.czm >= Math.PI - 1e-3;
      const span = full ? Math.PI : s.czm;
      const N = full ? 16 : 10;
      const y = s.ey + 0.25;
      let px = s.ex + Math.cos(s.cxm - span) * rad;
      let pz = s.ez + Math.sin(s.cxm - span) * rad;
      const f = 0.55 * fade * gain;
      for (let i = 1; i <= N; i++) {
        const a = s.cxm - span + (2 * span * i) / N;
        const nx = s.ex + Math.cos(a) * rad;
        const nz = s.ez + Math.sin(a) * rad;
        this.addSolid(px, y, pz, nx, y, nz, 0.06 * fade, SOLID[3 * el]!, SOLID[3 * el + 1]!, SOLID[3 * el + 2]!);
        this.addSeg(px, y, pz, nx, y, nz, 0.03, c[0]! * f, c[1]! * f, c[2]! * f);
        px = nx;
        pz = nz;
      }
    }
    if (s.ring >= 0) {
      const rg = this.rings[s.ring]!;
      const u = Math.min(1, t / 0.4);
      rg.visible = u < 1;
      rg.position.set(s.ex, s.ey + 0.2, s.ez);
      rg.scale.setScalar(Math.max(0.01, (0.3 + u) * s.maxd + CELL * 0.5));
      const mat = rg.material as MeshBasicMaterial;
      mat.color.setRGB(c[0]!, c[1]!, c[2]!);
      mat.opacity = 0.35 * (1 - u) * gain;
    }
    if (t >= s.waveDur && s.resolve) this.fire(s);
  }

  // ---- smite -------------------------------------------------------------

  /**
   * Divine Smite: a golden streak along the arm, then at the target a radiant burst, a light pulse, tall rays, a ring of motes
   * and a ground ring. The burst lands at 0.16 s (the effect resolves then); the rest is the afterglow.
   */
  private updateSmite(s: Slot, dt: number): void {
    void dt;
    const t = s.t;
    const big = s.hit;
    const gain = this.reduced ? 0.6 : 1;
    const c = PAL.subarray(s.el * 3, s.el * 3 + 3);
    const dens = this.caps.density;
    const dx = s.ex - s.sx;
    const dz = s.ez - s.sz;
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    // 1) the weapon arm: a bright streak that lifts, then cuts down toward the target.
    if (t < 0.2) {
      const k = (t < 0.07 ? t / 0.07 : Math.max(0, 1 - (t - 0.07) / 0.13)) * gain;
      const reach = Math.min(1.3, len * 0.8);
      const ax = s.sx;
      const ay = s.sy;
      const az = s.sz;
      const mx = ax + ux * reach * 0.5;
      const my = ay + 0.55 * (1 - t / 0.2);
      const mz = az + uz * reach * 0.5;
      const bx = ax + ux * reach;
      const by = ay + 0.1;
      const bz = az + uz * reach;
      this.addSeg(ax, ay, az, mx, my, mz, 0.12 * (0.5 + k), c[0]! * k * 0.8, c[1]! * k * 0.7, c[2]! * k * 0.35);
      this.addSeg(mx, my, mz, bx, by, bz, 0.12 * (0.5 + k), c[0]! * k * 0.8, c[1]! * k * 0.7, c[2]! * k * 0.35);
      this.addSeg(ax, ay, az, mx, my, mz, 0.04, k, k * 0.95, k * 0.7);
      this.addSeg(mx, my, mz, bx, by, bz, 0.04, k, k * 0.95, k * 0.7);
      this.addSolid(ax, ay, az, bx, by, bz, 0.05 * k, SOLID[3 * s.el]!, SOLID[3 * s.el + 1]!, SOLID[3 * s.el + 2]!);
      this.glows.emit(bx, by, bz, 0, 0, 0, 0.1, c[0]! * 0.7, c[1]! * 0.7, c[2]! * 0.4);
    }
    // 2) the burst on the target, once.
    if (s.emitT === 0 && t >= 0.16) {
      s.emitT = 1;
      const n = Math.round((big ? 22 : 14) * dens) + 2;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 1.6 + Math.random() * (big ? 3.6 : 2.6);
        this.sparks.emit(s.ex, s.ey, s.ez, Math.cos(a) * sp, 0.8 + Math.random() * 2.2, Math.sin(a) * sp, 0.35 + Math.random() * 0.25, c[0]!, c[1]!, 0.45 + Math.random() * 0.3, 5, 1.5);
      }
      // A ring of motes lifting off the floor around the target.
      const motes = Math.round((big ? 14 : 10) * dens) + 4;
      for (let i = 0; i < motes; i++) {
        const a = (i / motes) * Math.PI * 2;
        const r = 0.75 + (big ? 0.25 : 0);
        this.sparks.emit(s.ex + Math.cos(a) * r, s.maxd + 0.1, s.ez + Math.sin(a) * r, Math.cos(a) * 0.4, 1.4 + Math.random() * 0.8, Math.sin(a) * 0.4, 0.7, c[0]!, c[1]!, 0.5, 0, 0.4);
      }
      this.glows.emit(s.ex, s.ey, s.ez, 0, 0, 0, 0.3, c[0]! * 0.9, c[1]! * 0.85, c[2]! * 0.5);
      if (big) this.glows.emit(s.ex, s.ey + 0.2, s.ez, 0, 0.4, 0, 0.5, c[0]!, c[1]!, c[2]! * 0.6);
      if (this.caps.secondary && !this.reduced) this.host.shake(big ? 0.22 : 0.1);
    }
    if (t >= 0.16) {
      const u = Math.min(1, (t - 0.16) / (s.dur - 0.16));
      const env = Math.sin(Math.PI * Math.min(1, u * 1.15)) * gain;
      // Light pulse: a wide warm flash on the ground that swells and fades.
      const size = CELL * (1.6 + u * 1.4) * (big ? 1.35 : 1);
      this.addFlash(s.ex, s.maxd + 0.08, s.ez, size, c[0]! * 0.4 * (1 - u) * gain, c[1]! * 0.36 * (1 - u) * gain, c[2]! * 0.16 * (1 - u) * gain);
      // Rays of light standing up around the target.
      const rays = big ? 7 : 5;
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * Math.PI * 2 + t * 2.2;
        const r = 0.35 + 0.35 * ((i * 7) % 3) / 2;
        const px = s.ex + Math.cos(a) * r;
        const pz = s.ez + Math.sin(a) * r;
        const h = (1.1 + 0.9 * (((i * 5) % 4) / 3)) * env;
        this.addSeg(px, s.maxd + 0.05, pz, px, s.maxd + 0.05 + h, pz, 0.03, c[0]! * 0.9 * env, c[1]! * 0.85 * env, c[2]! * 0.5 * env);
        this.addSolid(px, s.maxd + 0.05, pz, px, s.maxd + 0.05 + h, pz, 0.045 * Math.min(1, env * 1.4), SOLID[3 * s.el]!, SOLID[3 * s.el + 1]!, SOLID[3 * s.el + 2]!);
      }
      if (s.ring >= 0) {
        const rg = this.rings[s.ring]!;
        rg.visible = u < 1;
        rg.position.set(s.ex, s.maxd + 0.12, s.ez);
        rg.scale.setScalar(0.4 + u * (big ? 2.1 : 1.6));
        const mat = rg.material as MeshBasicMaterial;
        mat.color.setRGB(c[0]!, c[1]! * 0.9, c[2]! * 0.4);
        mat.opacity = 0.7 * (1 - u) * gain;
      }
    }
    if (t >= 0.16 && s.resolve) this.fire(s);
  }

  // ---- tether ------------------------------------------------------------

  /** Hunter's Mark: a quick green-gold line from hunter to quarry, with sparks along it and where it lands. */
  private updateTether(s: Slot): void {
    const t = s.t;
    const gain = this.reduced ? 0.6 : 1;
    const c = PAL.subarray(s.el * 3, s.el * 3 + 3);
    const k = (t < 0.06 ? t / 0.06 : Math.max(0, 1 - (t - 0.06) / 0.44)) * gain;
    const N = 8;
    const dx = s.ex - s.sx;
    const dy = s.ey - s.sy;
    const dz = s.ez - s.sz;
    const len = Math.hypot(dx, dz) || 1;
    // The line draws out from the hunter to the quarry in the first 0.12 s, with a slight sideways wave.
    const reach = Math.min(1, t / 0.12);
    let px = s.sx;
    let py = s.sy;
    let pz = s.sz;
    for (let i = 1; i <= N; i++) {
      const u = (i / N) * reach;
      const wave = Math.sin(u * Math.PI * 3 + t * 30) * 0.12 * (1 - u) * (1 - t);
      const nx = s.sx + dx * u + (-dz / len) * wave;
      const ny = s.sy + dy * u + Math.sin(u * Math.PI) * 0.25;
      const nz = s.sz + dz * u + (dx / len) * wave;
      this.addSeg(px, py, pz, nx, ny, nz, 0.15 * (0.4 + k), c[0]! * k * 0.5, c[1]! * k * 0.55, c[2]! * k * 0.2);
      this.addSeg(px, py, pz, nx, ny, nz, 0.04, k * 0.95, k, k * 0.65);
      px = nx;
      py = ny;
      pz = nz;
    }
    if (s.emitT === 0 && t >= 0.1) {
      s.emitT = 1;
      const n = Math.round(9 * this.caps.density) + 2;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 0.8 + Math.random() * 1.6;
        this.sparks.emit(s.ex, s.ey, s.ez, Math.cos(a) * sp, 0.6 + Math.random() * 1.6, Math.sin(a) * sp, 0.35 + Math.random() * 0.2, c[0]! * (0.7 + Math.random() * 0.3), c[1]!, 0.2 + Math.random() * 0.4, 4, 1.2);
      }
      this.glows.emit(s.ex, s.ey, s.ez, 0, 0, 0, 0.22, c[0]! * 0.6, c[1]! * 0.7, c[2]! * 0.3);
    }
    if (t >= 0.1 && s.resolve) this.fire(s);
  }

  // ---- spells (runed weapons and armor: src/render/spellFx.ts) ---------------

  /** Seconds the travel phase takes. */
  private spellTravelDur(travel: SpellTravel, hops: number): number {
    switch (travel) {
      case 'none': return 0;
      case 'orb': return 0.24;
      case 'lob': return 0.42;
      case 'bolt': return 0.14;
      case 'ray': return 0.12;
      case 'volley': return 0.16;
      case 'dart': return 0.14;
      case 'spray': return 0.3;
      case 'touch': return 0.12;
      case 'whip': return 0.24;
      case 'sky': return 0.14;
      case 'line': return 0.14;
      case 'chain': return 0.12 * (hops + 1);
    }
  }

  private spellImpactDur(spec: SpellFx): number {
    const big = spec.big ? 0.2 : 0;
    switch (spec.impact) {
      case 'column': return (spec.element === 'radiant' && spec.tint ? 0.85 : 0.55) + big;
      case 'chains': return 0.85 + big;
      case 'roots': case 'motes': return 1.1;
      case 'webbing': return 0.6;
      case 'swirl': return 0.8;
      case 'veil': return 0.75;
      case 'sphere': return 0.6 + big;
      case 'shards': return 0.65 + big;
      case 'burst': case 'slash': case 'claw': case 'zap': return 0.45;
      default: return 0.6 + big * 0.5;
    }
  }

  private startSpell(fx: Extract<VisualEffect, { kind: 'spell' }>, resolve: () => void): boolean {
    const spec = spellFxOf(fx.id);
    if (!spec) return false;
    if (this.host.hidden(fx.on) && this.host.hidden(fx.from)) return false;
    if (!this.host.point(fx.on, 0.62, _b)) return false;
    if (!this.host.point(fx.from, 0.58, _a)) _a.copy(_b);
    this.host.point(fx.on, 0, _c);
    const gy = _c.y;
    this.host.point(fx.on, 1, _d);
    const h = Math.max(1, _d.y - gy);
    let travel = spec.travel;
    const dist = Math.hypot(_b.x - _a.x, _b.z - _a.z);
    // A touch spell from a bow's rune, or from far away: a quick bolt instead of an arm that cannot reach.
    if (travel === 'touch' && dist > 3.4) travel = 'bolt';
    if ((travel === 'ray' || travel === 'line' || travel === 'whip' || travel === 'bolt') && dist < 0.01) travel = 'none';
    const hops = travel === 'chain' ? Math.min(MAX_HOPS, fx.hops?.length ?? 0) : 0;
    if (travel === 'chain' && hops === 0) travel = 'ray';
    const T = this.spellTravelDur(travel, hops);
    const I = this.spellImpactDur(spec);
    const s = this.alloc(K_SPELL, T + I, resolve);
    if (!s) return false;
    s.fxs = spec;
    s.fxTravel = travel;
    s.sx = _a.x; s.sy = _a.y; s.sz = _a.z;
    s.ex = _b.x; s.ey = _b.y; s.ez = _b.z;
    s.maxd = gy;
    s.hx = h;
    s.hn = 0;
    s.bits = 0;
    s.emitT = 0;
    s.waveDur = T;
    // Colour: the event's element replaces the spec's tint (Protection from Energy).
    const el = fx.element ? elOf(fx.element) : elOf(spec.element);
    s.el = el;
    const tint = fx.element ? undefined : spec.tint;
    s.tr = tint ? tint[0] : PAL[el * 3]!;
    s.tg = tint ? tint[1] : PAL[el * 3 + 1]!;
    s.tb = tint ? tint[2] : PAL[el * 3 + 2]!;
    // Chain points: caster, target, then each hop (stored in jx/jy/jz).
    if (travel === 'chain') {
      s.jx[0] = s.sx; s.jy[0] = s.sy; s.jz[0] = s.sz;
      s.jx[1] = s.ex; s.jy[1] = s.ey; s.jz[1] = s.ez;
      let n = 1;
      for (let i = 0; i < hops; i++) {
        if (!this.host.point(fx.hops![i]!, 0.62, _p)) continue;
        n++;
        s.jx[n] = _p.x; s.jy[n] = _p.y; s.jz[n] = _p.z;
      }
      s.hn = n;
      s.waveDur = 0.12 * n;
      s.dur = s.waveDur + I;
    }
    // A line (Lightning Bolt) runs past the target to the far end of its cells.
    if (travel === 'line') {
      let fx2 = s.ex + (s.ex - s.sx) * 0.9;
      let fz2 = s.ez + (s.ez - s.sz) * 0.9;
      if (fx.cells && fx.cells.length > 0) {
        let best = -1;
        for (const c of fx.cells) {
          const d = Math.hypot(c.x * CELL + CELL / 2 - s.sx, c.y * CELL + CELL / 2 - s.sz);
          if (d > best) { best = d; fx2 = c.x * CELL + CELL / 2; fz2 = c.y * CELL + CELL / 2; }
        }
      }
      s.jx[0] = fx2; s.jz[0] = fz2; s.jy[0] = s.ey;
    }
    // The area (Fireball, Ice Storm, Flame Strike), thinned to the quality cap and to what the hero has seen.
    s.cn = 0;
    let maxd = 0;
    if (fx.cells && fx.cells.length > 0) {
      const cells = fx.cells.filter((c) => this.host.cellRevealed(c.x, c.y));
      const cap = Math.min(MAX_CELLS, this.caps.cells);
      const step = Math.max(1, Math.ceil(cells.length / cap));
      for (let i = 0; i < cells.length && s.cn < cap; i += step) {
        const c = cells[i]!;
        const x = c.x * CELL + CELL / 2;
        const z = c.y * CELL + CELL / 2;
        s.cx[s.cn] = x;
        s.cz[s.cn] = z;
        s.cd[s.cn] = Math.hypot(x - s.ex, z - s.ez);
        s.cdone[s.cn] = 0;
        maxd = Math.max(maxd, s.cd[s.cn]!);
        s.cn++;
      }
    }
    s.cxm = maxd; // radius of the area
    if (this.caps.secondary) {
      const wantShell = spec.impact === 'sphere' || spec.impact === 'ward';
      const wantRing = spec.impact === 'ring' || spec.impact === 'implode' || spec.impact === 'column' || spec.impact === 'fade' || spec.impact === 'frost';
      if (wantShell) for (let i = 0; i < POOL_SHELL; i++) if (!this.shellUsed[i]) { s.shell = i; this.shellUsed[i] = 1; break; }
      if (wantRing) for (let i = 0; i < POOL_RING; i++) if (!this.ringUsed[i]) { s.ring = i; this.ringUsed[i] = 1; break; }
    }
    return true;
  }

  private spellColor(s: Slot, i: number, out: number[]): void {
    if (s.fxs && s.fxs.rainbow) {
      const k = Math.floor(hash(i, s.t * 7 + 1.3) * 6) % 6;
      out[0] = k === 0 || k === 5 ? 1 : k === 1 ? 0.9 : 0.3;
      out[1] = k === 1 || k === 2 ? 1 : k === 0 ? 0.35 : k === 3 ? 0.8 : 0.3;
      out[2] = k === 3 || k === 4 ? 1 : k === 5 ? 0.9 : 0.25;
      return;
    }
    out[0] = s.tr;
    out[1] = s.tg;
    out[2] = s.tb;
  }

  /** A jagged polyline between two points, drawn as a bright core with a tinted halo. */
  private spellJag(ax: number, ay: number, az: number, bx: number, by: number, bz: number, seed: number, amp: number, f: number, s: Slot): void {
    const N = 6;
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz) || 1;
    let px = ax, py = ay, pz = az;
    for (let i = 1; i <= N; i++) {
      const u = i / N;
      const j = i === N ? 0 : (hash(i, seed) - 0.5) * amp;
      const j2 = i === N ? 0 : (hash(i + 9, seed) - 0.5) * amp * 0.7;
      const nx = ax + dx * u + (-dz / len) * j;
      const ny = ay + (by - ay) * u + j2;
      const nz = az + dz * u + (dx / len) * j;
      this.addSolid(px, py, pz, nx, ny, nz, 0.07 * Math.min(1, f * 1.4), 0.35, 0.25, 0.75);
      this.addSeg(px, py, pz, nx, ny, nz, 0.06, f, f * 0.95, f);
      this.addSeg(px, py, pz, nx, ny, nz, 0.2, s.tr * f * 0.5, s.tg * f * 0.45, s.tb * f * 0.7);
      px = nx; py = ny; pz = nz;
    }
  }

  private updateSpell(s: Slot, dt: number): void {
    const spec = s.fxs as SpellFx;
    const T = s.waveDur;
    const t = s.t;
    const gain = this.reduced ? 0.6 : 1;
    if (t < T) this.spellTravelDraw(s, spec, t / Math.max(1e-4, T), gain);
    else if (s.fxTravel === 'chain' || s.fxTravel === 'line' || s.fxTravel === 'ray' || s.fxTravel === 'volley') this.spellTravelDraw(s, spec, 1 + (t - T) / 0.3, gain);
    if (t >= T) this.spellImpact(s, spec, Math.min(1, (t - T) / Math.max(1e-4, s.dur - T)), t - T, dt, gain);
    if (t >= T + 0.04 && s.resolve) this.fire(s);
  }

  /** u in 0..1 while it travels; above 1 only the lingering fade of the instant ones. */
  private spellTravelDraw(s: Slot, spec: SpellFx, u: number, gain: number): void {
    const dx = s.ex - s.sx;
    const dy = s.ey - s.sy;
    const dz = s.ez - s.sz;
    const dist = Math.hypot(dx, dz) || 1;
    const big = spec.big === true;
    const dens = this.caps.density;
    const col = SPELL_COL;
    this.spellColor(s, 1, col);
    const cr = col[0]!, cg = col[1]!, cb = col[2]!;
    const fade = u <= 1 ? 1 : Math.max(0, 1 - (u - 1));
    switch (s.fxTravel) {
      case 'orb':
      case 'lob':
      case 'bolt':
      case 'dart': {
        const arc = s.fxTravel === 'lob' ? Math.min(3.2, 0.8 + dist * 0.16) : s.fxTravel === 'orb' ? Math.min(0.5, dist * 0.04) : 0;
        const at = (k: number, out: Vector3): void => {
          const kk = Math.max(0, Math.min(1, k));
          out.set(s.sx + dx * kk, s.sy + dy * kk + Math.sin(Math.PI * kk) * arc, s.sz + dz * kk);
        };
        at(u, _p);
        at(u - (s.fxTravel === 'bolt' ? 0.35 : s.fxTravel === 'dart' ? 0.25 : 0.2), _q2);
        const r = s.fxTravel === 'lob' ? 0.22 : s.fxTravel === 'orb' ? 0.1 : s.fxTravel === 'bolt' ? 0.09 : 0.05;
        this.addSeg(_q2.x, _q2.y, _q2.z, _p.x, _p.y, _p.z, r, cr * 0.9 * gain, cg * 0.9 * gain, cb * 0.9 * gain);
        if (s.fxTravel !== 'dart') this.addSeg(_q2.x, _q2.y, _q2.z, _p.x, _p.y, _p.z, r * 0.4, gain, gain, gain);
        else this.addSeg(_q2.x, _q2.y, _q2.z, _p.x, _p.y, _p.z, 0.02, gain, gain, gain);
        if (s.fxTravel !== 'dart') this.glows.emit(_p.x, _p.y, _p.z, 0, 0, 0, 0.12, cr, cg, cb);
        if (this.caps.secondary) this.sparks.emit(_p.x + (hash(u, 1) - 0.5) * 0.2, _p.y + (hash(u, 2) - 0.5) * 0.2, _p.z + (hash(u, 3) - 0.5) * 0.2, 0, 0.3, 0, 0.25, cr, cg, cb, 0, 1);
        break;
      }
      case 'ray':
      case 'volley': {
        const k = (u < 0.3 ? u / 0.3 : 1) * fade * gain;
        const n = s.fxTravel === 'volley' ? 3 : 1;
        const len = Math.hypot(dx, dz) || 1;
        for (let i = 0; i < n; i++) {
          const lat = n === 1 ? 0 : (i - 1) * 0.42;
          const ex = s.ex + (-dz / len) * lat;
          const ez = s.ez + (dx / len) * lat;
          const ey = s.ey + (n === 1 ? 0 : (i - 1) * 0.1);
          const w = big ? 2.4 : 1;
          this.addSeg(s.sx, s.sy, s.sz, ex, ey, ez, 0.06 * w * (0.6 + k * 0.4), k, k, k);
          this.addSeg(s.sx, s.sy, s.sz, ex, ey, ez, 0.2 * w * (0.5 + k * 0.5), cr * k * 0.55, cg * k * 0.55, cb * k * 0.55);
        }
        if (this.caps.secondary && u < 1) {
          for (let i = 0; i < Math.round(3 * dens) + 1; i++) {
            const q = Math.random();
            this.sparks.emit(s.sx + dx * q, s.sy + dy * q + (Math.random() - 0.5) * 0.3, s.sz + dz * q, (Math.random() - 0.5) * 0.8, 0.3, (Math.random() - 0.5) * 0.8, 0.3, cr, cg, cb, 0, 1);
          }
        }
        break;
      }
      case 'touch': {
        // The arm streak: lifts, then cuts toward the target (as Divine Smite).
        const reach = Math.min(1.3, dist * 0.8);
        const ux = dx / dist;
        const uz = dz / dist;
        const k = (u < 0.4 ? u / 0.4 : 1 - (u - 0.4) / 0.6) * gain;
        const mx = s.sx + ux * reach * 0.5;
        const my = s.sy + 0.5 * (1 - u);
        const mz = s.sz + uz * reach * 0.5;
        const bx = s.sx + ux * reach;
        const bz = s.sz + uz * reach;
        this.addSeg(s.sx, s.sy, s.sz, mx, my, mz, 0.1, cr * k * 0.7, cg * k * 0.7, cb * k * 0.7);
        this.addSeg(mx, my, mz, bx, s.sy + 0.1, bz, 0.1, cr * k * 0.7, cg * k * 0.7, cb * k * 0.7);
        this.addSeg(s.sx, s.sy, s.sz, mx, my, mz, 0.035, k, k, k);
        this.addSeg(mx, my, mz, bx, s.sy + 0.1, bz, 0.035, k, k, k);
        this.glows.emit(bx, s.sy + 0.1, bz, 0, 0, 0, 0.1, cr * 0.7, cg * 0.7, cb * 0.7);
        break;
      }
      case 'spray': {
        // A cone of drifting particles.
        const n = Math.round(5 * dens) + 1;
        const len = Math.hypot(dx, dz) || 1;
        for (let i = 0; i < n; i++) {
          const spread = (Math.random() - 0.5) * 0.9;
          const sp = (dist / 0.3) * (0.7 + Math.random() * 0.5);
          this.sparks.emit(s.sx, s.sy, s.sz, (dx / len) * sp + (-dz / len) * spread * sp * 0.4, (Math.random() - 0.5) * 0.8, (dz / len) * sp + (dx / len) * spread * sp * 0.4, 0.34, cr, cg, cb, 0, 0.6);
        }
        this.addFlash(s.sx + dx * u * 0.5, s.maxd + 0.08, s.sz + dz * u * 0.5, CELL * 1.1, cr * 0.1, cg * 0.1, cb * 0.1);
        break;
      }
      case 'whip': {
        // A vine lashes out in the first 60% and snaps back.
        const reach = u < 0.6 ? u / 0.6 : 1 - (u - 0.6) / 0.4;
        const N = 8;
        let px = s.sx, py = s.sy, pz = s.sz;
        const len = Math.hypot(dx, dz) || 1;
        for (let i = 1; i <= N; i++) {
          const q = (i / N) * Math.max(0.01, reach);
          const wave = Math.sin(q * Math.PI * 3 + u * 14) * 0.28 * (1 - q * 0.5);
          const nx = s.sx + dx * q + (-dz / len) * wave;
          const ny = s.sy + dy * q + Math.sin(q * Math.PI) * 0.3;
          const nz = s.sz + dz * q + (dx / len) * wave;
          this.addSolid(px, py, pz, nx, ny, nz, 0.045, 0.28, 0.5, 0.12);
          this.addSeg(px, py, pz, nx, ny, nz, 0.02, cr * 0.6 * gain, cg * 0.7 * gain, cb * 0.3 * gain);
          px = nx; py = ny; pz = nz;
        }
        this.glows.emit(px, py, pz, 0, 0, 0, 0.1, cr * 0.5, cg * 0.6, cb * 0.3);
        break;
      }
      case 'sky': {
        // A streak falling from high above onto the target; the hail of Ice Storm brings its own.
        if (spec.impact === 'shards') break;
        const top = 7;
        if (spec.impact === 'zap') {
          this.spellJag(s.ex, s.maxd + top, s.ez, s.ex, s.ey, s.ez, Math.floor(s.t * 30), 1.1, (u < 0.5 ? 1 : 0.8) * gain, s);
        } else {
          const head = s.maxd + top * (1 - Math.min(1, u)) + 0.2;
          this.addSeg(s.ex, head + 2.2, s.ez, s.ex, head, s.ez, 0.1, cr * 0.9 * gain, cg * 0.9 * gain, cb * 0.9 * gain);
          this.addSeg(s.ex, head + 2.2, s.ez, s.ex, head, s.ez, 0.035, gain, gain, gain);
        }
        break;
      }
      case 'line': {
        this.spellJag(s.sx, s.sy, s.sz, s.jx[0]!, s.jy[0]!, s.jz[0]!, Math.floor(s.t * 30), 0.9, fade * gain, s);
        break;
      }
      case 'chain': {
        const n = s.hn;
        for (let i = 0; i < n; i++) {
          const local = s.t - i * 0.12;
          if (local < 0) break;
          const f = (local < 0.12 ? 1 : Math.max(0, 1 - (local - 0.12) / 0.3)) * gain;
          if (f <= 0) continue;
          this.spellJag(s.jx[i]!, s.jy[i]!, s.jz[i]!, s.jx[i + 1]!, s.jy[i + 1]!, s.jz[i + 1]!, Math.floor(s.t * 30) + i * 7, 0.7, f, s);
          if (!(s.bits & (1 << i))) {
            s.bits |= 1 << i;
            const m = Math.round(7 * dens) + 2;
            for (let k = 0; k < m; k++) {
              const a = Math.random() * Math.PI * 2;
              this.sparks.emit(s.jx[i + 1]!, s.jy[i + 1]!, s.jz[i + 1]!, Math.cos(a) * 2, 0.5 + Math.random() * 1.6, Math.sin(a) * 2, 0.25, 0.9, 0.85, 1, 4, 1);
            }
            this.glows.emit(s.jx[i + 1]!, s.jy[i + 1]!, s.jz[i + 1]!, 0, 0, 0, 0.2, cr * 0.8, cg * 0.8, cb);
          }
        }
        break;
      }
      default:
        break;
    }
  }

  private spellImpact(s: Slot, spec: SpellFx, v: number, tt: number, dt: number, gain: number): void {
    void dt;
    const dens = this.caps.density;
    const big = spec.big === true;
    const col = SPELL_COL;
    this.spellColor(s, 5, col);
    const cr = col[0]!, cg = col[1]!, cb = col[2]!;
    const x = s.ex;
    const z = s.ez;
    const y = s.ey;
    const g = s.maxd;
    const h = s.hx;
    const first = s.emitT === 0;
    if (first) s.emitT = 1;
    const env = Math.sin(Math.PI * Math.min(1, v * 1.05)) * gain;
    const rnd = Math.random;
    const wave = (n: number, speed: number, up: number, life: number, grav = 0, drag = 1): void => {
      for (let i = 0; i < n; i++) {
        const a = rnd() * Math.PI * 2;
        const sp = speed * (0.5 + rnd());
        this.spellColor(s, i + 11, col);
        this.sparks.emit(x, y, z, Math.cos(a) * sp, up * (0.4 + rnd()), Math.sin(a) * sp, life * (0.7 + rnd() * 0.5), col[0]!, col[1]!, col[2]!, grav, drag);
      }
    };
    switch (spec.impact) {
      case 'burst': {
        if (first) {
          wave(Math.round((big ? 22 : 14) * dens) + 3, 3, 2.2, 0.4, 5, 1.5);
          this.glows.emit(x, y, z, 0, 0, 0, 0.3, cr * 0.9, cg * 0.9, cb * 0.9);
        }
        this.addFlash(x, g + 0.08, z, CELL * (1.2 + v * 1.2), cr * 0.35 * (1 - v) * gain, cg * 0.35 * (1 - v) * gain, cb * 0.35 * (1 - v) * gain);
        break;
      }
      case 'sphere': {
        const R = s.cn > 0 ? s.cxm + CELL * 0.5 : big ? 3 : 1.5;
        if (first) {
          this.glows.emit(x, y, z, 0, 0, 0, 0.35, cr, cg * 0.9, cb * 0.8);
          wave(Math.round((big ? 26 : 12) * dens) + 3, 4, 2.4, 0.5, 4, 1.2);
          if (!this.reduced && this.caps.secondary) this.host.shake(big ? 0.25 : 0.08);
        }
        const e = Math.min(1, tt / 0.25);
        if (s.shell >= 0) {
          const sh = this.shells[s.shell]!;
          sh.visible = v < 1;
          sh.position.set(x, g, z);
          const r = R * (0.15 + 0.85 * (1 - (1 - e) * (1 - e)));
          sh.scale.set(r, r * 0.8, r);
          const mat = sh.material as MeshBasicMaterial;
          mat.color.setRGB(cr, cg * 0.85, cb * 0.8);
          mat.opacity = 0.2 * (1 - v) * gain;
        } else {
          this.addFlash(x, g + 0.1, z, R * 2 * e, cr * 0.3 * (1 - v) * gain, cg * 0.3 * (1 - v) * gain, cb * 0.3 * (1 - v) * gain);
        }
        // The cells it covers flare in a wave out from the centre (fire: tongues, cold: shards, ...).
        for (let i = 0; i < s.cn; i++) {
          const delay = (s.cd[i]! / Math.max(0.01, s.cxm)) * 0.22;
          if (tt >= delay && !s.cdone[i]) {
            s.cdone[i] = 1;
            this.emitCell(s.el, s.cx[i]!, g, s.cz[i]!);
          }
          const u = (tt - delay) / 0.42;
          if (u > 0 && u < 1) {
            const f = Math.sin(Math.PI * u) * gain;
            this.addFlash(s.cx[i]!, g + 0.06, s.cz[i]!, CELL * 0.95, cr * 0.22 * f, cg * 0.2 * f, cb * 0.18 * f);
            if (s.el === EL_INDEX.fire) {
              const L = (0.5 + hash(i, 3) * 0.7) * f;
              this.addSolid(s.cx[i]!, g + 0.06, s.cz[i]!, s.cx[i]! + (hash(i, 5) - 0.5) * 0.3, g + 0.06 + L, s.cz[i]!, 0.1 * Math.min(1, f * 1.4), SOLID[3]!, SOLID[4]!, SOLID[5]!);
            }
          }
        }
        break;
      }
      case 'column': {
        const moon = spec.element === 'radiant' && spec.tint !== undefined;
        const ww = moon ? 0.75 : big ? 0.55 : 0.3;
        const top = 9;
        const e = Math.min(1, tt / 0.08) * (v < 0.6 ? 1 : Math.max(0, 1 - (v - 0.6) / 0.4)) * gain;
        const cols = s.cn > 0 && big ? Math.min(s.cn, Math.round(5 * dens) + 1) : 0;
        const soft = moon ? 0.45 : 1;
        this.addSeg(x, g, z, x, g + top, z, ww * 0.3 * e, e * 0.6 * soft, e * 0.57 * soft, e * 0.54 * soft);
        this.addSeg(x, g, z, x, g + top, z, ww * (0.7 + 0.3 * e), cr * e * 0.28 * soft, cg * e * 0.28 * soft, cb * e * 0.28 * soft);
        // Flame Strike also lights the tiles around it with smaller pillars.
        for (let i = 0; i < cols; i++) {
          const k = Math.floor((i * s.cn) / cols);
          const hh = (1.2 + hash(k, 4) * 1.6) * e;
          this.addSeg(s.cx[k]!, g, s.cz[k]!, s.cx[k]!, g + hh, s.cz[k]!, 0.14, cr * e * 0.6, cg * e * 0.5, cb * e * 0.3);
        }
        if (first) {
          this.glows.emit(x, g + 0.5, z, 0, 0, 0, 0.5, cr, cg, cb);
          if (big && !this.reduced && this.caps.secondary) this.host.shake(0.14);
        }
        if (this.caps.secondary && tt < 0.5) {
          const n = Math.round(2 * dens) + 1;
          for (let i = 0; i < n; i++) {
            const a = rnd() * Math.PI * 2;
            this.sparks.emit(x + Math.cos(a) * ww * 1.3, g + 0.1, z + Math.sin(a) * ww * 1.3, 0, 1.5 + rnd() * 1.5, 0, 0.6, cr, cg, cb, 0, 0.3);
          }
        }
        this.addFlash(x, g + 0.08, z, CELL * (big ? 2 : 1.5), cr * 0.35 * e, cg * 0.3 * e, cb * 0.25 * e);
        if (s.ring >= 0) {
          const rg = this.rings[s.ring]!;
          rg.visible = v < 1;
          rg.position.set(x, g + 0.12, z);
          rg.scale.setScalar(0.4 + v * (big ? 3 : 1.8));
          const mat = rg.material as MeshBasicMaterial;
          mat.color.setRGB(cr, cg, cb);
          mat.opacity = 0.7 * (1 - v) * gain;
        }
        break;
      }
      case 'shards': {
        // Falling ice (or a knife shattering): shards drop from above onto the target or across the area.
        const N = big ? Math.round(30 * Math.max(0.4, dens)) : Math.round(9 * Math.max(0.5, dens));
        const area = s.cn > 0;
        if (first && !area) wave(Math.round(10 * dens) + 3, 2.4, 2, 0.45, 5, 1.5);
        for (let i = 0; i < N; i++) {
          const delay = area ? (i / N) * 0.35 : 0.02 * i;
          const fall = area ? 0.2 : 0.08;
          const q = (tt - delay) / fall;
          let px = x + (hash(i, 1) - 0.5) * 1.2;
          let pz = z + (hash(i, 2) - 0.5) * 1.2;
          if (area) {
            const k = Math.floor(hash(i, 3) * s.cn) % s.cn;
            px = s.cx[k]! + (hash(i, 4) - 0.5) * CELL * 0.7;
            pz = s.cz[k]! + (hash(i, 5) - 0.5) * CELL * 0.7;
          }
          if (q < 0) continue;
          if (q < 1) {
            const top = area ? 7 : 3.5;
            const yy = g + 0.3 + top * (1 - q);
            this.addSeg(px - 0.15, yy + 1.3, pz, px, yy, pz, 0.09, 0.2 * gain, 0.45 * gain, 0.6 * gain);
            this.addSolid(px - 0.1, yy + 0.9, pz, px, yy, pz, 0.09, 0.5, 0.75, 1);
          } else if (!(s.bits & (1 << i))) {
            s.bits |= 1 << i;
            const m = Math.round(3 * dens) + 1;
            for (let k = 0; k < m; k++) this.sparks.emit(px, g + 0.2, pz, (rnd() - 0.5) * 2.4, 1 + rnd() * 1.4, (rnd() - 0.5) * 2.4, 0.35, 0.8, 0.95, 1, 5, 1);
          }
          if (q >= 1 && q < 2.4) {
            // The shard stays a moment, stuck in the floor.
            const k2 = 1 - (q - 1) / 1.4;
            this.addSolid(px, g, pz, px + 0.05, g + 0.45 * k2, pz, 0.07 * Math.min(1, k2 * 1.4), 0.5, 0.78, 1);
          }
        }
        if (area) for (let i = 0; i < s.cn; i += 2) this.addFlash(s.cx[i]!, g + 0.06, s.cz[i]!, CELL * 0.9, 0.12 * env, 0.2 * env, 0.28 * env);
        break;
      }
      case 'ring': {
        const armor = s.fxTravel === 'none';
        if (first) {
          if (!armor) {
            wave(Math.round(8 * dens) + 2, 2.4, 1.4, 0.4, 0, 1);
            this.glows.emit(x, y, z, 0, 0, 0, 0.3, cr * 0.9, cg * 0.9, cb * 0.9);
          } else this.glows.emit(x, g + h * 0.5, z, 0, 0.3, 0, 0.5, cr * 0.6, cg * 0.6, cb * 0.6);
        }
        if (s.ring >= 0) {
          const rg = this.rings[s.ring]!;
          rg.visible = v < 1;
          if (armor) rg.position.set(x, g + 0.1 + v * h, z);
          else rg.position.set(x, g + 0.12, z);
          rg.scale.setScalar(armor ? 0.9 : 0.4 + v * 2.1);
          const mat = rg.material as MeshBasicMaterial;
          mat.color.setRGB(cr, cg, cb);
          mat.opacity = 0.75 * (1 - v * (armor ? 0.5 : 1)) * gain;
        }
        if (this.caps.secondary && armor && tt < 0.4) {
          const a = rnd() * Math.PI * 2;
          this.sparks.emit(x + Math.cos(a) * 0.85, g + v * h, z + Math.sin(a) * 0.85, 0, 0.6, 0, 0.5, cr, cg, cb);
        }
        // Guiding Bolt: four short rays of light on the ground.
        if (!armor) {
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
            const r0 = 0.4 + v * 0.9;
            this.addSeg(x + Math.cos(a) * r0, g + 0.2, z + Math.sin(a) * r0, x + Math.cos(a) * (r0 + 0.8 * (1 - v)), g + 0.2, z + Math.sin(a) * (r0 + 0.8 * (1 - v)), 0.05, cr * env, cg * env, cb * env * 0.7);
          }
        }
        break;
      }
      case 'rise':
      case 'sink': {
        // Glyphs (little crosses of light) spiral up around the target, or fall onto it (a curse).
        const down = spec.impact === 'sink';
        const N = Math.round((big ? 8 : 6) * Math.max(0.5, dens));
        if (first) this.glows.emit(x, g + h * 0.5, z, 0, 0.3, 0, 0.5, cr * 0.5, cg * 0.5, cb * 0.5);
        for (let i = 0; i < N; i++) {
          const q = Math.min(1, Math.max(0, v * 1.25 - (i / N) * 0.25));
          const a = (i / N) * Math.PI * 2 + q * 2.2;
          const r = 0.8 - 0.25 * q;
          const yy = down ? g + h + 0.6 - q * (h + 0.5) : g + 0.1 + q * (h + 0.4);
          const px = x + Math.cos(a) * r;
          const pz = z + Math.sin(a) * r;
          const f = Math.sin(Math.PI * q) * gain;
          const sz = 0.2;
          this.addSeg(px - Math.sin(a) * sz, yy, pz + Math.cos(a) * sz, px + Math.sin(a) * sz, yy, pz - Math.cos(a) * sz, 0.05, cr * f, cg * f, cb * f);
          this.addSeg(px, yy - sz, pz, px, yy + sz, pz, 0.05, cr * f, cg * f, cb * f);
          this.glows.emit(px, yy, pz, 0, 0, 0, 0.06, cr * 0.35 * f, cg * 0.35 * f, cb * 0.35 * f);
        }
        this.addFlash(x, g + 0.08, z, CELL * 1.3, cr * 0.2 * env, cg * 0.2 * env, cb * 0.2 * env);
        if (big && first && !this.reduced && this.caps.secondary) this.host.shake(0.05);
        break;
      }
      case 'flames':
      case 'slash': {
        if (spec.impact === 'slash') {
          // One bright arc cut across the target.
          const k = Math.min(1, tt / 0.14);
          const f = (v < 0.5 ? 1 : 1 - (v - 0.5) / 0.5) * gain;
          const N = 8;
          let px = x - 0.7, py = g + h * 1.05, pz = z - 0.25;
          for (let i = 1; i <= N * k; i++) {
            const q = i / N;
            const nx = x - 0.7 + 1.4 * q;
            const ny = g + h * (1.05 - 0.75 * q) + Math.sin(q * Math.PI) * 0.25;
            const nz = z - 0.25 + 0.5 * q;
            this.addSeg(px, py, pz, nx, ny, nz, 0.13, cr * f * 0.7, cg * f * 0.5, cb * f * 0.2);
            this.addSeg(px, py, pz, nx, ny, nz, 0.04, f, f * 0.9, f * 0.6);
            px = nx; py = ny; pz = nz;
          }
        }
        if (first) {
          this.glows.emit(x, y, z, 0, 0, 0, 0.3, cr * 0.8, cg * 0.7, cb * 0.4);
          wave(Math.round(8 * dens) + 2, 2, 1.5, 0.35, 5, 1.5);
        }
        if (tt < 0.45) {
          const n = Math.round(3 * dens) + 1;
          for (let i = 0; i < n; i++) this.sparks.emit(x + (rnd() - 0.5) * 0.7, g + 0.1, z + (rnd() - 0.5) * 0.7, 0, 1.5 + rnd() * 1.4, 0, 0.5, cr, 0.3 + rnd() * 0.4, 0.05, 0, 0.5);
        }
        this.addFlash(x, g + 0.08, z, CELL * 1.2, cr * 0.3 * env, cg * 0.18 * env, cb * 0.05 * env);
        for (let i = 0; i < 3; i++) {
          const L = (0.4 + hash(i, 2) * 0.5) * env;
          const bx = x + (i - 1) * 0.3;
          this.addSolid(bx, g + 0.05, z, bx + (hash(i, 7) - 0.5) * 0.25, g + 0.05 + L, z, 0.09 * Math.min(1, env * 1.4), SOLID[3]!, SOLID[4]!, SOLID[5]!);
        }
        break;
      }
      case 'cloud': {
        if (first) {
          const n = Math.round(10 * dens) + 4;
          for (let i = 0; i < n; i++) {
            const a = rnd() * Math.PI * 2;
            const r = rnd() * 0.7;
            this.sparks.emit(x + Math.cos(a) * r, g + 0.3 + rnd() * h * 0.7, z + Math.sin(a) * r, (rnd() - 0.5) * 0.5, 0.2 + rnd() * 0.4, (rnd() - 0.5) * 0.5, 0.9, cr, cg, cb, 0, 0.4);
          }
          this.glows.emit(x, y, z, 0, 0.2, 0, 0.7, cr * 0.5, cg * 0.55, cb * 0.4);
          this.glows.emit(x + 0.3, y - 0.2, z - 0.2, 0, 0.2, 0, 0.6, cr * 0.4, cg * 0.45, cb * 0.3);
        }
        this.addFlash(x, g + 0.08, z, CELL * (1.2 + v * 0.6), cr * 0.2 * env, cg * 0.22 * env, cb * 0.12 * env);
        break;
      }
      case 'veil': {
        // Dark tendrils close around the head: rings that tighten and fade.
        const k = Math.min(1, tt / 0.3);
        const f = v < 0.65 ? 1 : 1 - (v - 0.65) / 0.35;
        const hy = g + h * 0.88;
        for (let ring = 0; ring < 2; ring++) {
          const r = (1 - 0.6 * k) * (0.55 + ring * 0.12);
          const yy = hy + (ring - 0.5) * 0.28;
          const N = 10;
          let px = x + r, pz = z;
          for (let i = 1; i <= N; i++) {
            const a = (i / N) * Math.PI * 2 + tt * (ring ? 5 : -5);
            const nx = x + Math.cos(a) * r;
            const nz = z + Math.sin(a) * r;
            this.addSolid(px, yy, pz, nx, yy, nz, 0.07 * f, 0.1, 0.06, 0.16);
            this.addSeg(px, yy, pz, nx, yy, nz, 0.025, cr * 0.5 * f * gain, cg * 0.3 * f * gain, cb * 0.7 * f * gain);
            px = nx; pz = nz;
          }
        }
        if (first) {
          wave(Math.round(8 * dens) + 2, 1.2, 0.6, 0.5, 0, 1);
          this.glows.emit(x, hy, z, 0, 0, 0, 0.4, cr * 0.4, cg * 0.25, cb * 0.5);
        }
        break;
      }
      case 'chains': {
        // Golden shackles snap tight around the body.
        const k = Math.min(1, tt / 0.18);
        const f = v < 0.7 ? 1 : 1 - (v - 0.7) / 0.3;
        const rings = big ? 3 : 2;
        for (let ring = 0; ring < rings; ring++) {
          const r = 1.05 - 0.55 * k;
          const yy = g + h * (0.2 + (ring / rings) * 0.75) + 0.1;
          const N = 8;
          let px = x + r, pz = z;
          for (let i = 1; i <= N; i++) {
            const a = (i / N) * Math.PI * 2 + (ring % 2) * 0.4;
            const nx = x + Math.cos(a) * r;
            const nz = z + Math.sin(a) * r;
            this.addSolid(px, yy, pz, nx, yy, nz, 0.06 * f, 0.72, 0.6, 0.2);
            this.addSeg(px, yy, pz, nx, yy, nz, 0.02, cr * f * gain, cg * f * gain, cb * f * gain * 0.6);
            px = nx; pz = nz;
          }
        }
        if (first) {
          wave(Math.round(10 * dens) + 3, 2.2, 1, 0.35, 3, 1.5);
          this.glows.emit(x, y, z, 0, 0, 0, 0.3, cr * 0.8, cg * 0.7, cb * 0.4);
        }
        break;
      }
      case 'roots':
      case 'webbing':
      case 'motes': {
        // Cell by cell, from the middle outward; on one creature (no area) round its feet.
        const n = Math.max(1, s.cn);
        const speed = spec.impact === 'webbing' ? 0.18 : spec.impact === 'roots' ? 0.36 : 0.3;
        const low = this.caps.density < 0.5;
        if (first) {
          if (spec.impact === 'roots' && !this.reduced && this.caps.secondary) this.host.shake(0.09);
          if (spec.impact === 'webbing') wave(Math.round(14 * dens) + 4, 3, 1.4, 0.45, 4, 1.5);
        }
        for (let i = 0; i < n; i++) {
          const cx = s.cn > 0 ? s.cx[i]! : x;
          const cz = s.cn > 0 ? s.cz[i]! : z;
          const t0 = s.cn > 0 ? (s.cd[i]! / Math.max(0.01, s.cxm)) * speed : 0;
          const q = tt - t0;
          if (q < 0) continue;
          this.spellColor(s, i + 3, col);
          const r1 = col[0]!, g1 = col[1]!, b1 = col[2]!;
          if (!s.cdone[i]) {
            s.cdone[i] = 1;
            if (spec.impact === 'roots') {
              // Earth and torn leaves thrown up.
              const k = low ? 1 : 3;
              for (let j = 0; j < k; j++) {
                const a = rnd() * Math.PI * 2;
                this.sparks.emit(cx + Math.cos(a) * 0.4, g + 0.1, cz + Math.sin(a) * 0.4, Math.cos(a) * 1.4, 2 + rnd() * 1.8, Math.sin(a) * 1.4, 0.6, j ? 0.5 : r1, j ? 0.34 : g1, j ? 0.14 : b1, 7, 0.6);
              }
            } else if (spec.impact === 'motes') {
              const k = low ? 1 : big ? 4 : 3;
              for (let j = 0; j < k; j++) {
                this.spellColor(s, i * 5 + j, col);
                this.sparks.emit(cx + (rnd() - 0.5) * CELL * 0.8, g + 0.1 + rnd() * 0.5, cz + (rnd() - 0.5) * CELL * 0.8, (rnd() - 0.5) * 0.3, 0.6 + rnd() * 0.9, (rnd() - 0.5) * 0.3, 0.9 + rnd() * 0.5, col[0]!, col[1]!, col[2]!, 0, 0.3);
              }
            }
          }
          const u = q / (spec.impact === 'webbing' ? 0.35 : spec.impact === 'roots' ? 0.5 : 0.75);
          if (u >= 1) continue;
          const f = Math.sin(Math.PI * Math.min(1, u * 1.1)) * gain;
          const k = spec.impact === 'motes' ? 0.34 : 0.26;
          this.addFlash(cx, g + 0.06, cz, CELL * 0.96, r1 * k * f, g1 * k * f, b1 * k * f);
          if (spec.impact === 'roots') {
            // Tendrils lash up out of the floor and drop back into the vines that stay.
            const lash = low ? 1 : 2;
            const up = Math.sin(Math.PI * Math.min(1, u)) * (1.1 + hash(i, 21) * 0.9);
            for (let j = 0; j < lash; j++) {
              const a = hash(i * 3 + j, 22) * Math.PI * 2;
              const bx = cx + Math.cos(a) * 0.55;
              const bz = cz + Math.sin(a) * 0.55;
              const wob = Math.sin(q * 16 + i + j * 2) * 0.18;
              const mx = bx + wob;
              const mz = bz - wob * 0.6;
              this.addSolid(bx, g, bz, mx, g + up * 0.55, mz, 0.1, 0.2, 0.36, 0.1);
              this.addSolid(mx, g + up * 0.55, mz, mx - Math.cos(a) * 0.4 * u, g + up, mz - Math.sin(a) * 0.4 * u, 0.055, 0.45, 0.75, 0.22);
            }
          }
        }
        if (spec.impact === 'webbing' && v < 0.6) {
          const R = (s.cn > 0 ? s.cxm + CELL * 0.4 : 1.1) * Math.min(1, tt / 0.16);
          const f = (1 - v / 0.6) * gain;
          const N = low ? 6 : 14;
          for (let i = 0; i < N; i++) {
            const a = (i / N) * Math.PI * 2 + hash(i, 31) * 0.3;
            const L = R * (0.7 + hash(i, 32) * 0.3);
            this.addSeg(x, g + 0.5, z, x + Math.cos(a) * L, g + 0.15, z + Math.sin(a) * L, 0.045, cr * f * 0.8, cg * f * 0.8, cb * f * 0.8);
          }
        }
        break;
      }
      case 'swirl': {
        // Motes orbit the head (Confusion) or the whole body (Mirror Image's shimmer).
        const N = Math.round(8 * Math.max(0.4, dens));
        for (let i = 0; i < N; i++) {
          const a = tt * 7 + (i / N) * Math.PI * 2;
          const r = 0.55 + 0.1 * Math.sin(tt * 9 + i);
          this.spellColor(s, i + Math.floor(tt * 10), col);
          this.sparks.emit(x + Math.cos(a) * r, g + h * (spec.rainbow ? 0.95 : 0.3 + 0.5 * (i / N)) + Math.sin(a * 2) * 0.1, z + Math.sin(a) * r, 0, 0.1, 0, 0.18 * (0.6 + env), col[0]!, col[1]!, col[2]!, 0, 1);
        }
        if (first) this.glows.emit(x, g + h * 0.9, z, 0, 0, 0, 0.4, cr * 0.4, cg * 0.4, cb * 0.4);
        break;
      }
      case 'claw': {
        // Three slashes (a skeletal hand's fingers, or a wound torn open).
        const k = Math.min(1, tt / 0.14);
        const f = (v < 0.4 ? 1 : 1 - (v - 0.4) / 0.6) * gain;
        for (let i = 0; i < 3; i++) {
          const ox = (i - 1) * 0.32;
          const ax = x + ox - 0.35, ay = g + h * 1.0;
          const bx = x + ox + 0.35, by = g + h * 0.35;
          const mx = ax + (bx - ax) * k, my = ay + (by - ay) * k;
          this.addSeg(ax, ay, z, mx, my, z, 0.11, cr * f * 0.6, cg * f * 0.5, cb * f * 0.8);
          this.addSeg(ax, ay, z, mx, my, z, 0.035, f, f * 0.95, f);
        }
        if (first) {
          this.glows.emit(x, y, z, 0, 0, 0, 0.3, cr * 0.7, cg * 0.6, cb * 0.8);
          wave(Math.round(8 * dens) + 2, 2, 1.4, 0.4, 4, 1.5);
        }
        break;
      }
      case 'zap': {
        // Crackling arcs over the body (and a flash on the ground).
        const f = (v < 0.5 ? 1 : 1 - (v - 0.5) / 0.5) * gain;
        const step = Math.floor(s.t * 30);
        const arcs = Math.round(3 * Math.max(0.5, dens)) + 1;
        for (let i = 0; i < arcs; i++) {
          const a = hash(i, step) * Math.PI * 2;
          const r = 0.5 + hash(i + 4, step) * 0.5;
          this.spellJag(x, y, z, x + Math.cos(a) * r, g + 0.1 + hash(i + 8, step) * h, z + Math.sin(a) * r, step + i, 0.5, f, s);
        }
        if (first) {
          this.glows.emit(x, y, z, 0, 0, 0, 0.25, 0.9, 0.85, 1);
          wave(Math.round(8 * dens) + 2, 3.2, 2, 0.2, 0, 2);
          if (big && !this.reduced && this.caps.secondary) this.host.shake(0.08);
        }
        this.addFlash(x, g + 0.08, z, CELL * 1.5, 0.3 * f, 0.28 * f, 0.4 * f);
        break;
      }
      case 'frost': {
        // Ice crystals grow out of the ground around the target (or the wearer) and melt.
        const k = Math.min(1, tt / 0.2);
        const f = v < 0.6 ? 1 : 1 - (v - 0.6) / 0.4;
        const N = big ? 9 : 7;
        for (let i = 0; i < N; i++) {
          const a = (i / N) * Math.PI * 2 + hash(i, 1) * 0.5;
          const r = 0.45 + hash(i, 2) * 0.45;
          const L = (0.5 + hash(i, 3) * 0.8) * k * f;
          const bx = x + Math.cos(a) * r;
          const bz = z + Math.sin(a) * r;
          this.addSolid(bx, g, bz, bx + Math.cos(a) * 0.25, g + L, bz + Math.sin(a) * 0.25, 0.08 * Math.min(1, f * 1.5), 0.35, 0.65, 0.95);
          this.addSeg(bx, g, bz, bx + Math.cos(a) * 0.25, g + L, bz + Math.sin(a) * 0.25, 0.02, 0.8 * f * gain, 0.95 * f * gain, gain * f);
        }
        if (first) {
          wave(Math.round(10 * dens) + 3, 2, 1.2, 0.5, 2, 1.2);
          this.glows.emit(x, y, z, 0, 0, 0, 0.35, cr * 0.6, cg * 0.7, cb * 0.8);
        }
        this.addFlash(x, g + 0.08, z, CELL * 1.5, 0.15 * env, 0.25 * env, 0.35 * env);
        if (s.ring >= 0) {
          const rg = this.rings[s.ring]!;
          rg.visible = v < 1;
          rg.position.set(x, g + 0.12, z);
          rg.scale.setScalar(0.5 + v * 1.4);
          const mat = rg.material as MeshBasicMaterial;
          mat.color.setRGB(0.6, 0.85, 1);
          mat.opacity = 0.55 * (1 - v) * gain;
        }
        break;
      }
      case 'implode': {
        // Everything is drawn in (Blight): dark motes rush toward the body while a ring closes.
        if (tt < 0.4) {
          const n = Math.round(4 * dens) + 1;
          for (let i = 0; i < n; i++) {
            const a = rnd() * Math.PI * 2;
            this.sparks.emit(x + Math.cos(a) * 1.4, y + (rnd() - 0.5) * 0.8, z + Math.sin(a) * 1.4, -Math.cos(a) * 3.2, 0, -Math.sin(a) * 3.2, 0.42, cr, cg, cb, 0, 0);
          }
        }
        if (first) this.glows.emit(x, y, z, 0, 0, 0, 0.5, cr * 0.5, cg * 0.5, cb * 0.5);
        if (s.ring >= 0) {
          const rg = this.rings[s.ring]!;
          rg.visible = v < 1;
          rg.position.set(x, g + 0.12, z);
          rg.scale.setScalar(Math.max(0.05, 1.9 * (1 - Math.min(1, tt / 0.45))));
          const mat = rg.material as MeshBasicMaterial;
          mat.color.setRGB(cr, cg, cb);
          mat.opacity = 0.7 * (1 - v) * gain;
        }
        break;
      }
      case 'dust': {
        // Disintegrate: a flash, then the target scatters into drifting motes.
        if (first) {
          this.glows.emit(x, y, z, 0, 0, 0, 0.35, cr, cg, cb);
          const n = Math.round(30 * dens) + 6;
          for (let i = 0; i < n; i++) {
            const a = rnd() * Math.PI * 2;
            const sp = 0.6 + rnd() * 1.8;
            this.sparks.emit(x + (rnd() - 0.5) * 0.6, g + rnd() * h, z + (rnd() - 0.5) * 0.6, Math.cos(a) * sp, 0.4 + rnd() * 1.4, Math.sin(a) * sp, 0.7 + rnd() * 0.4, cr * (0.6 + rnd() * 0.4), cg, cb * (0.6 + rnd() * 0.4), -0.4, 0.8);
          }
          if (!this.reduced && this.caps.secondary) this.host.shake(0.1);
        }
        this.addFlash(x, g + 0.08, z, CELL * 1.6, cr * 0.3 * env, cg * 0.3 * env, cb * 0.3 * env);
        break;
      }
      case 'ward': {
        // A shimmering dome flickers over the wearer (Blade Ward, Protection from Energy).
        if (first) this.glows.emit(x, g + h * 0.55, z, 0, 0, 0, 0.5, cr * 0.5, cg * 0.5, cb * 0.5);
        if (s.shell >= 0) {
          const sh = this.shells[s.shell]!;
          const e = Math.min(1, tt / 0.12);
          sh.visible = v < 1;
          sh.position.set(x, g + 0.05, z);
          sh.scale.set(h * 0.62 * (0.6 + 0.4 * e), h * 0.95 * (0.6 + 0.4 * e), h * 0.62 * (0.6 + 0.4 * e));
          const mat = sh.material as MeshBasicMaterial;
          mat.color.setRGB(cr, cg, cb);
          mat.opacity = 0.3 * (1 - v) * (0.7 + 0.3 * Math.sin(tt * 40)) * gain;
        }
        if (this.caps.secondary && tt < 0.4) {
          const a = rnd() * Math.PI * 2;
          this.sparks.emit(x + Math.cos(a) * 0.7, g + rnd() * h, z + Math.sin(a) * 0.7, 0, 0.3, 0, 0.4, cr, cg, cb, 0, 1);
        }
        break;
      }
      case 'fade': {
        // The figure shimmers and blurs (Blur), or vanishes in a ring of motes (Greater Invisibility).
        if (first) {
          const n = Math.round((big ? 22 : 14) * dens) + 4;
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2;
            this.sparks.emit(x + Math.cos(a) * 0.3, g + rnd() * h, z + Math.sin(a) * 0.3, Math.cos(a) * 1.1, big ? 0.8 : 0.1, Math.sin(a) * 1.1, 0.6, cr, cg, cb, 0, 0.6);
          }
          this.glows.emit(x, g + h * 0.55, z, 0, 0, 0, 0.45, cr * 0.5, cg * 0.5, cb * 0.5);
        }
        if (big) this.addSeg(x, g, z, x, g + h * 1.5, z, 0.2 * (1 - v * 0.5), cr * env * 0.5, cg * env * 0.5, cb * env * 0.7);
        if (s.ring >= 0) {
          const rg = this.rings[s.ring]!;
          rg.visible = v < 1;
          rg.position.set(x, g + 0.1 + (big ? v * h : 0.4 * Math.sin(v * 12)), z);
          rg.scale.setScalar(0.7 + v * 0.5);
          const mat = rg.material as MeshBasicMaterial;
          mat.color.setRGB(cr, cg, cb);
          mat.opacity = 0.55 * (1 - v) * gain;
        }
        break;
      }
      default:
        break;
    }
  }

  // ---- aura --------------------------------------------------------------

  private updateAura(s: Slot, dt: number): void {
    const t = s.t;
    const c = PAL.subarray(s.el * 3, s.el * 3 + 3);
    const gain = this.reduced ? 0.6 : 1;
    const h = Math.max(1, s.ey);
    const rnd = Math.random;
    const dens = this.caps.density;
    const u = t / s.dur;
    switch (s.style) {
      case 0: {
        // heal: green-gold motes rising and a soft glow at the chest.
        if (s.emitT <= 0.4 && this.caps.secondary) {
          s.emitT += dt;
          const n = Math.round(2 * dens) + 1;
          for (let i = 0; i < n; i++) {
            const a = rnd() * Math.PI * 2;
            const r = 0.3 + rnd() * 0.35;
            this.sparks.emit(s.sx + Math.cos(a) * r, s.sy + 0.1 + rnd() * 0.3, s.sz + Math.sin(a) * r, 0, 0.9 + rnd() * 0.8, 0, 0.7, rnd() < 0.5 ? c[0]! : 1, c[1]!, rnd() < 0.5 ? c[2]! : 0.4);
          }
        }
        if (t < 0.5) this.addFlash(s.sx, s.sy + 0.08, s.sz, CELL * 0.9, c[0]! * 0.16 * Math.sin(Math.PI * Math.min(1, u / 0.67)) * gain, c[1]! * 0.2 * Math.sin(Math.PI * Math.min(1, u / 0.67)) * gain, c[2]! * 0.12 * gain * Math.sin(Math.PI * Math.min(1, u / 0.67)));
        if (!s.hit) {
          s.hit = true;
          this.glows.emit(s.sx, s.sy + h * 0.55, s.sz, 0, 0.3, 0, 0.6, c[0]! * 0.6, c[1]! * 0.7, c[2]! * 0.5);
        }
        break;
      }
      case 1: {
        // shield: a quick translucent dome.
        if (s.shell >= 0) {
          const sh = this.shells[s.shell]!;
          const e = Math.min(1, t / 0.12);
          const fade = t < 0.2 ? 1 : Math.max(0, 1 - (t - 0.2) / 0.55);
          sh.visible = fade > 0;
          sh.position.set(s.sx, s.sy + 0.05, s.sz);
          sh.scale.set(h * 0.62 * (0.6 + 0.4 * e), h * 0.95 * (0.6 + 0.4 * e), h * 0.62 * (0.6 + 0.4 * e));
          const mat = sh.material as MeshBasicMaterial;
          mat.color.setRGB(0.3, 0.5, 1);
          mat.opacity = 0.2 * fade * gain;
        } else if (!s.hit) {
          s.hit = true;
          this.glows.emit(s.sx, s.sy + h * 0.55, s.sz, 0, 0, 0, 0.5, 0.5, 0.7, 1);
        }
        break;
      }
      case 2: {
        // bless: a gold ring rising from the feet.
        if (s.ring >= 0) {
          const rg = this.rings[s.ring]!;
          rg.visible = u < 1;
          rg.position.set(s.sx, s.sy + 0.1 + u * h, s.sz);
          rg.scale.setScalar(0.85);
          const mat = rg.material as MeshBasicMaterial;
          mat.color.setRGB(c[0]!, c[1]!, c[2]!);
          mat.opacity = 0.65 * Math.sin(Math.PI * Math.min(1, u)) * gain;
        }
        if (s.emitT < 0.4 && this.caps.secondary) {
          s.emitT += dt;
          const a = rnd() * Math.PI * 2;
          this.sparks.emit(s.sx + Math.cos(a) * 0.8, s.sy + u * h, s.sz + Math.sin(a) * 0.8, 0, 0.6, 0, 0.5, c[0]!, c[1]!, c[2]!);
        }
        break;
      }
      case 3:
      case 4: {
        // buff / debuff: shimmer that rises or falls around the body.
        if (s.emitT <= 0.45 && this.caps.secondary) {
          s.emitT += dt;
          const up = s.style === 3;
          const n = Math.round(2 * dens) + 1;
          for (let i = 0; i < n; i++) {
            const a = rnd() * Math.PI * 2;
            this.sparks.emit(s.sx + Math.cos(a) * 0.55, s.sy + (up ? 0.1 : h), s.sz + Math.sin(a) * 0.55, 0, up ? 1.8 : -1.6, 0, 0.55, c[0]!, c[1]!, c[2]!);
          }
        }
        if (!s.hit) {
          s.hit = true;
          this.glows.emit(s.sx, s.sy + h * 0.5, s.sz, 0, 0, 0, 0.4, c[0]! * 0.5, c[1]! * 0.5, c[2]! * 0.5);
        }
        break;
      }
      default: {
        // teleport: a bright vertical streak and sparkle.
        const f = Math.sin(Math.PI * Math.min(1, u)) * gain;
        this.addSeg(s.sx, s.sy, s.sz, s.sx, s.sy + h * 1.5, s.sz, 0.18 * (1 - u * 0.5), c[0]! * f * 0.6, c[1]! * f * 0.6, c[2]! * f * 0.8);
        this.addSeg(s.sx, s.sy, s.sz, s.sx, s.sy + h * 1.5, s.sz, 0.06, f, f, f);
        if (s.emitT < 0.3 && this.caps.secondary) {
          s.emitT += dt;
          for (let i = 0; i < 2; i++) this.sparks.emit(s.sx + (rnd() - 0.5) * 0.7, s.sy + rnd() * h, s.sz + (rnd() - 0.5) * 0.7, 0, 0.6, 0, 0.45, c[0]!, c[1]!, c[2]!);
        }
        break;
      }
    }
    if (t >= 0.25 && s.resolve) this.fire(s);
  }
}

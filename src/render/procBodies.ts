import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhongMaterial,
  Object3D,
  Points,
  PointsMaterial,
  TorusGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { buildSphinx } from './sphinxBody';
import { buildSpiritWeapon } from './spiritWeaponBody';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Procedural bodies for creatures the model packs cannot do well: oozes (a noise-displaced, squashing metaball-like blob),
 * the gelatinous cube, the four elementals (air, earth, fire, water) and swarms (dozens of tiny instanced animals). All of it is
 * generated from seeded noise and parametric shapes; nothing is read from disk. Each body animates itself every frame from a
 * BodyAnimState (idle, move, attack lunge, hit wobble, death) without allocating, so the entity system only has to feed it the state.
 *
 * Built for a medium creature standing about 1.2 tall in a footprint of radius about 0.6; Entities scale it by Size and visual.scale.
 */

export interface BodyAnimState {
  time: number;
  dt: number;
  moving: boolean;
  /** The one-shot playing now ('attack', 'hit', 'cast', 'death'...), or null. */
  anim: string | null;
  /** Progress 0..1 of that one-shot. */
  u: number;
  /** Health fraction 0..1. */
  hp: number;
  dead: boolean;
  /** 0 alive .. 1 fully dead. */
  deathU: number;
  /** Hit flash 0..1 (already applied to Lambert/Phong emissive by the entity; bodies with unlit parts use it themselves). */
  flash: number;
}

export interface ProcBody {
  root: Group;
  /** Lit materials the entity may flash / fade / darken. Self-lit parts are left out and handled by the body. */
  materials: Material[];
  height: number;
  /** The body's own height already is what the visual's scale asks for: the creature's Size category does not scale it (a tiny companion shown at its model scale, like a glb model). */
  fixedScale?: boolean;
  animate(s: BodyAnimState): void;
  dispose(): void;
}

export const PROC_BODY_KEYS = [
  'proc_ooze_gray',
  'proc_ooze_ochre',
  'proc_ooze_black',
  'proc_ooze_cube',
  'proc_elemental_air',
  'proc_elemental_earth',
  'proc_elemental_fire',
  'proc_elemental_water',
  'proc_swarm_bats',
  'proc_swarm_rats',
  'proc_swarm_insects',
  'proc_swarm_ravens',
  'proc_swarm_snakes',
  'proc_swarm_claws',
  'proc_sphinx',
  'proc_spirit_weapon',
] as const;
export type ProcBodyKey = (typeof PROC_BODY_KEYS)[number];

export function hasProcBody(key: string): key is ProcBodyKey {
  return (PROC_BODY_KEYS as readonly string[]).includes(key);
}

// ---------------------------------------------------------------- helpers

function rngOf(seed: number): () => number {
  let a = (seed | 0) ^ 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const TAU = Math.PI * 2;
const _c = new Color();
const _c2 = new Color();

/** Shared per-body animation drive: smoothed move, attack lunge, cast swell, damped hit wobble, death progress. */
class Drive {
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

function disposeTree(root: Object3D, extra: { dispose(): void }[] = []): void {
  const done = new Set<unknown>();
  const kill = (o: { dispose(): void }): void => {
    if (done.has(o)) return;
    done.add(o);
    o.dispose();
  };
  root.traverse((o) => {
    const m = o as Mesh;
    if (m.geometry) kill(m.geometry as BufferGeometry);
    const mat = m.material as Material | Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach(kill);
    else if (mat) kill(mat);
    if ((o as InstancedMesh).isInstancedMesh) kill(o as InstancedMesh);
  });
  for (const m of extra) kill(m);
}

function mkPhong(color: number, opacity: number, shininess: number, specular = 0x666666): MeshPhongMaterial {
  const m = new MeshPhongMaterial({ color, shininess, specular, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
  m.userData['baseOpacity'] = opacity;
  return m;
}

function mkLambert(opacity = 1, side: 0 | 2 = 0, vertexColors = false): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ color: 0xffffff, vertexColors, transparent: opacity < 1, opacity, depthWrite: opacity >= 1, side });
  m.userData['baseOpacity'] = opacity;
  return m;
}

/** Merge parts into one non-indexed geometry with positions only (indexed and plain parts mix freely). */
function mergeNI(parts: BufferGeometry[]): BufferGeometry | null {
  const flat = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    n.deleteAttribute('normal');
    return n;
  });
  const out = mergeGeometries(flat);
  out?.computeVertexNormals();
  for (const g of flat) g.dispose();
  for (const g of parts) g.dispose();
  return out;
}

/** Flat-shaded copy of an indexed or plain geometry with per-face vertex colours from fn(x,y,z). */
function flatColored(src: BufferGeometry, fn: (x: number, y: number, z: number) => number): BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  src.dispose();
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    _c.setHex(fn(cx, cy, cz));
    for (let k = 0; k < 3; k++) {
      col[(i + k) * 3] = _c.r;
      col[(i + k) * 3 + 1] = _c.g;
      col[(i + k) * 3 + 2] = _c.b;
    }
  }
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

function mix(a: number, b: number, t: number): number {
  _c.setHex(a);
  _c2.setHex(b);
  return _c.lerp(_c2, clamp01(t)).getHex();
}

// ---------------------------------------------------------------- oozes

interface OozeSpec {
  color: number;
  dark: number;
  opacity: number;
  shininess: number;
  specular: number;
  /** Suspended debris inside (translucent oozes). */
  inner: number;
  innerColor: number;
  /** Half extents of the resting blob. */
  rx: number;
  ry: number;
  rz: number;
  lobes: number;
}

const OOZES: Record<string, OozeSpec> = {
  proc_ooze_gray: { color: 0x7c828c, dark: 0x4e535c, opacity: 1, shininess: 14, specular: 0x333333, inner: 0, innerColor: 0, rx: 0.66, ry: 0.72, rz: 0.66, lobes: 3 },
  proc_ooze_ochre: { color: 0xd2a02a, dark: 0x9a6418, opacity: 0.86, shininess: 70, specular: 0x998866, inner: 4, innerColor: 0xe0762a, rx: 0.64, ry: 0.78, rz: 0.64, lobes: 4 },
  proc_ooze_black: { color: 0x25252e, dark: 0x0e0e14, opacity: 1, shininess: 140, specular: 0xaaaacc, inner: 0, innerColor: 0, rx: 0.72, ry: 0.85, rz: 0.72, lobes: 4 },
};

function buildOoze(key: string, seed: number, tint?: number): ProcBody {
  const spec = OOZES[key]!;
  const rnd = rngOf(seed * 31 + 7);
  const base = tint ?? spec.color;
  const geo = mergeVertices((() => {
    const g = new IcosahedronGeometry(1, 3);
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    return g;
  })());
  const pos = geo.getAttribute('position') as BufferAttribute;
  const n = pos.count;
  const dir = new Float32Array(pos.array as Float32Array); // unit directions
  const ph = Array.from({ length: 8 }, () => rnd() * TAU);
  // Seeded lobes: fixed bumps on the surface that give each blob its identity.
  const lobes: { x: number; y: number; z: number; a: number }[] = [];
  for (let i = 0; i < spec.lobes; i++) {
    const th = rnd() * TAU;
    const y = rnd() * 0.8 - 0.2;
    const r = Math.sqrt(1 - y * y);
    lobes.push({ x: Math.cos(th) * r, y, z: Math.sin(th) * r, a: 0.1 + rnd() * 0.12 });
  }
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = dir[i * 3]!;
    const y = dir[i * 3 + 1]!;
    const z = dir[i * 3 + 2]!;
    const v = 0.5 + 0.5 * Math.sin(x * 4.1 + ph[0]!) * Math.sin(y * 3.3 + ph[1]!) * Math.sin(z * 4.7 + ph[2]!);
    _c.setHex(mix(spec.dark, base, 0.55 + 0.45 * (0.6 * v + 0.4 * clamp01(y + 0.5))));
    colors[i * 3] = _c.r;
    colors[i * 3 + 1] = _c.g;
    colors[i * 3 + 2] = _c.b;
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3));
  const mat = mkPhong(0xffffff, spec.opacity, spec.shininess, spec.specular);
  mat.vertexColors = true;
  const body = new Mesh(geo, mat);
  body.renderOrder = 2;
  const root = new Group();
  root.add(body);

  const bits: Mesh[] = [];
  const bitMat = spec.inner ? mkPhong(spec.innerColor, 1, 30) : null;
  const bitGeo = spec.inner ? new IcosahedronGeometry(0.12, 1) : null;
  const bitPh: number[] = [];
  for (let i = 0; i < spec.inner; i++) {
    const m = new Mesh(bitGeo!, bitMat!);
    m.scale.setScalar(0.6 + rnd() * 0.9);
    bitPh.push(rnd() * TAU, rnd() * TAU, rnd() * TAU);
    bits.push(m);
    root.add(m);
  }
  const mats: Material[] = bitMat ? [mat, bitMat] : [mat];

  const dr = new Drive();
  let sq = 0; // spring state for squash
  let sqv = 0;
  const animate = (s: BodyAnimState): void => {
    dr.update(s);
    const t = dr.t;
    // Slow breathing squash, a hop-free crawl when moving, a lurch when attacking, a wobble when hit.
    const breathe = Math.sin(t * 1.7 + ph[3]!) * 0.05;
    const crawl = Math.sin(t * 5) * 0.06 * dr.move;
    const target = breathe + crawl - 0.18 * dr.atk + 0.25 * dr.cast;
    sqv += (target - sq) * 60 * dr.dt - sqv * 6 * dr.dt;
    sq += sqv * dr.dt;
    const wob = dr.wob * 0.2;
    const hpS = 0.8 + 0.2 * dr.hp;
    const melt = dr.die * dr.die * (3 - 2 * dr.die);
    const sy = Math.max(0.08, (1 + sq - wob) * (1 - 0.88 * melt));
    const sxz = (1 - sq * 0.55 + wob * 0.6) * (1 + 0.55 * melt) * hpS;
    const lunge = dr.atk * 0.55 + dr.move * 0.1;
    const rx = spec.rx * sxz;
    const rz = spec.rz * sxz;
    const ry = spec.ry * sy * hpS;
    const p = pos.array as Float32Array;
    const w1 = t * 0.8;
    for (let i = 0; i < n; i++) {
      const x = dir[i * 3]!;
      const y = dir[i * 3 + 1]!;
      const z = dir[i * 3 + 2]!;
      let r = 1 + 0.07 * Math.sin(x * 2.3 + w1 + ph[4]!) * Math.cos(y * 2.1 - w1 * 0.7 + ph[5]!) + 0.05 * Math.sin(z * 3.1 + y * 1.7 - w1 * 1.3 + ph[6]!);
      for (const l of lobes) {
        const d = (x - l.x) ** 2 + (y - l.y) ** 2 + (z - l.z) ** 2;
        r += l.a * Math.exp(-d * 5);
      }
      // Forward pseudopod during a lurch (and a slight lean when crawling).
      const fd = (x * 0 + y * 0.15 + z * 1 - 1) * 5;
      r += lunge * 0.55 * Math.exp(fd) * (1 + 0.15 * Math.sin(t * 9 + y * 6));
      // The hit wobble ripples through the surface.
      r += dr.wob * 0.12 * Math.sin(y * 5 + x * 3);
      const yy = y < 0 ? y * 0.16 : y;
      const skirt = 1 + (y < 0 ? -y * 0.32 : 0);
      p[i * 3] = x * r * rx * skirt;
      p[i * 3 + 1] = yy * r * ry + spec.ry * 0.16 * sy;
      p[i * 3 + 2] = z * r * rz * skirt + lunge * 0.18;
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    for (let i = 0; i < bits.length; i++) {
      const m = bits[i]!;
      m.position.set(
        Math.sin(t * 0.4 + bitPh[i * 3]!) * 0.28 * rx,
        spec.ry * sy * (0.55 + 0.25 * Math.sin(t * 0.6 + bitPh[i * 3 + 1]!)),
        Math.cos(t * 0.35 + bitPh[i * 3 + 2]!) * 0.28 * rz,
      );
      m.visible = melt < 0.9;
    }
  };
  animate({ time: 0, dt: 0.016, moving: false, anim: null, u: 0, hp: 1, dead: false, deathU: 0, flash: 0 });
  return { root, materials: mats, height: 1.2, animate, dispose: () => disposeTree(root) };
}

function buildCube(seed: number, tint?: number): ProcBody {
  const rnd = rngOf(seed * 17 + 3);
  const col = tint ?? 0x62c8d8;
  const shellGeo = new RoundedBoxGeometry(1.05, 1.0, 1.05, 3, 0.14);
  const shellMat = mkPhong(col, 0.46, 90, 0xcceeff);
  shellMat.depthWrite = false;
  const shell = new Mesh(shellGeo, shellMat);
  shell.position.y = 0.5;
  shell.renderOrder = 3;
  const root = new Group();
  const inner = new Group();
  root.add(inner);
  // Faint denser core, so the volume reads as thick jelly.
  const coreMat = mkPhong(mix(col, 0x103040, 0.5), 0.3, 20);
  coreMat.depthWrite = false;
  const core = new Mesh(new RoundedBoxGeometry(0.86, 0.82, 0.86, 2, 0.1), coreMat);
  core.position.y = 0.5;
  core.renderOrder = 2;
  const boneMat = mkLambert(1);
  boneMat.color.setHex(0xe6e0cc);
  const coinMat = mkPhong(0xd8b030, 1, 60, 0xffeeaa);
  const steelMat = mkPhong(0x9aa0aa, 1, 50);
  const bone = flatColored(mergeNI([new CylinderGeometry(0.04, 0.04, 0.42, 6).rotateZ(Math.PI / 2), new IcosahedronGeometry(0.075, 0).translate(0.21, 0, 0), new IcosahedronGeometry(0.075, 0).translate(-0.21, 0, 0)])!, () => 0xffffff);
  const skull = flatColored(mergeNI([new IcosahedronGeometry(0.15, 1), new CylinderGeometry(0.08, 0.09, 0.1, 6).translate(0, -0.14, 0.04)])!, () => 0xffffff);
  const coin = flatColored(new CylinderGeometry(0.075, 0.075, 0.02, 8), () => 0xffffff);
  const blade = flatColored(mergeNI([new CylinderGeometry(0.02, 0.012, 0.4, 4).rotateZ(Math.PI / 2), new CylinderGeometry(0.02, 0.02, 0.13, 4).translate(-0.2, 0, 0)])!, () => 0xffffff);
  const kinds: { geo: BufferGeometry; mat: Material }[] = [
    { geo: bone, mat: boneMat },
    { geo: bone, mat: boneMat },
    { geo: skull, mat: boneMat },
    { geo: coin, mat: coinMat },
    { geo: coin, mat: coinMat },
    { geo: coin, mat: coinMat },
    { geo: blade, mat: steelMat },
  ];
  const items: { m: Mesh; p: number[]; sp: number }[] = [];
  const count = 6 + Math.floor(rnd() * 3);
  for (let i = 0; i < count; i++) {
    const k = kinds[Math.floor(rnd() * kinds.length)]!;
    const m = new Mesh(k.geo, k.mat);
    m.renderOrder = 1;
    items.push({ m, p: [rnd() * TAU, rnd() * TAU, rnd() * TAU, rnd(), rnd(), rnd()], sp: 0.2 + rnd() * 0.3 });
    inner.add(m);
  }
  inner.add(core, shell);
  const mats: Material[] = [shellMat, coreMat, boneMat, coinMat, steelMat];
  const dr = new Drive();
  let sq = 0;
  let sqv = 0;
  const animate = (s: BodyAnimState): void => {
    dr.update(s);
    const t = dr.t;
    const target = Math.sin(t * 1.4) * 0.025 + Math.sin(t * 4.2) * 0.03 * dr.move - 0.12 * dr.atk;
    sqv += (target - sq) * 70 * dr.dt - sqv * 7 * dr.dt;
    sq += sqv * dr.dt;
    const melt = dr.die * dr.die;
    const sy = Math.max(0.1, (1 + sq - dr.wob * 0.1) * (1 - 0.8 * melt));
    const sxz = (1 - sq * 0.5 + dr.wob * 0.06) * (1 + 0.3 * melt) * (0.85 + 0.15 * dr.hp);
    inner.scale.set(sxz, sy, sxz);
    inner.position.z = dr.atk * 0.25;
    inner.rotation.x = dr.atk * 0.12 - dr.move * 0.03;
    for (const it of items) {
      const q = it.p;
      it.m.position.set(
        Math.sin(t * it.sp + q[0]!) * 0.27 + (q[3]! - 0.5) * 0.12,
        0.5 + Math.sin(t * it.sp * 1.3 + q[1]!) * 0.26 - 0.18 * melt + (q[4]! - 0.5) * 0.1,
        Math.cos(t * it.sp * 0.8 + q[2]!) * 0.27 + (q[5]! - 0.5) * 0.12,
      );
      it.m.rotation.set(t * it.sp * 0.7 + q[0]!, t * it.sp + q[1]!, q[2]!);
    }
  };
  animate({ time: 0, dt: 0.016, moving: false, anim: null, u: 0, hp: 1, dead: false, deathU: 0, flash: 0 });
  return { root, materials: mats, height: 1.05, animate, dispose: () => disposeTree(root, [bone, skull, coin, blade]) };
}

// ---------------------------------------------------------------- elementals

function buildAir(seed: number, tint?: number): ProcBody {
  const rnd = rngOf(seed * 13 + 5);
  const col = tint ?? 0xc8e8ff;
  const lightMat = mkLambert(0.62, DoubleSide);
  lightMat.color.setHex(mix(col, 0xffffff, 0.45));
  lightMat.depthWrite = false;
  const darkMat = mkLambert(0.5, DoubleSide);
  darkMat.color.setHex(mix(col, 0x7090b0, 0.4));
  darkMat.depthWrite = false;
  const root = new Group();
  const bands: { m: Mesh; sp: number; y: number; ph: number }[] = [];
  const N = 9;
  const H = 1.25;
  for (let i = 0; i < N; i++) {
    const y0 = (i / N) * H;
    const r0 = 0.1 + 0.4 * Math.pow(y0 / H, 1.15);
    const r1 = 0.1 + 0.4 * Math.pow((y0 + H / N) / H, 1.15);
    const g = new CylinderGeometry(r1 * 1.05, r0, H / N + 0.04, 12, 1, true, rnd() * TAU, 2.2 + rnd() * 1.8);
    const m = new Mesh(g, i % 2 ? darkMat : lightMat);
    m.position.y = y0 + H / N / 2;
    m.renderOrder = 4;
    root.add(m);
    bands.push({ m, sp: (1.8 + rnd() * 1.8) * (i % 3 === 0 ? -1 : 1) * (1 + i * 0.12), y: m.position.y, ph: rnd() * TAU });
  }
  const spine = new Mesh(new ConeGeometry(0.2, H, 8, 1, true).translate(0, H / 2, 0).rotateX(Math.PI), darkMat);
  spine.position.y = H;
  spine.scale.set(1, 1, 1);
  spine.renderOrder = 3;
  root.add(spine);
  // Dust spiralling up the funnel.
  const D = 32;
  const dp = new Float32Array(D * 3);
  const dph = Array.from({ length: D }, () => [rnd(), rnd() * TAU, 0.3 + rnd() * 0.5]);
  const dgeo = new BufferGeometry();
  dgeo.setAttribute('position', new BufferAttribute(dp, 3));
  const dmat = new PointsMaterial({ color: 0xf4f8ff, size: 0.1, transparent: true, opacity: 1, depthWrite: false });
  const dust = new Points(dgeo, dmat);
  dust.frustumCulled = false;
  root.add(dust);
  const dr = new Drive();
  const animate = (s: BodyAnimState): void => {
    dr.update(s);
    const t = dr.t;
    const die = dr.die;
    const swell = 1 + dr.atk * 0.35 + dr.cast * 0.2 + dr.hit * 0.25 + (1 - dr.hp) * 0.1;
    const squash = 1 - 0.85 * die;
    for (let i = 0; i < N; i++) {
      const b = bands[i]!;
      b.m.rotation.y += dr.dt * b.sp * (1 + dr.atk * 2.2 + dr.move * 0.6 + dr.hit * 2);
      const f = i / N;
      b.m.position.x = Math.sin(t * 1.3 + b.ph + f * 3) * 0.07 * f + dr.wob * 0.05;
      b.m.position.z = Math.cos(t * 1.1 + b.ph) * 0.06 * f + dr.atk * 0.3 * f;
      b.m.position.y = b.y * squash;
      b.m.scale.set(swell * (1 + 0.7 * die), squash, swell * (1 + 0.7 * die));
    }
    spine.scale.set(swell * (1 + die), squash, swell * (1 + die));
    spine.position.y = H * squash;
    const spread = 1 + 1.2 * die;
    for (let i = 0; i < D; i++) {
      const d = dph[i]!;
      const u = (d[0]! + t * d[2]! * 0.4) % 1;
      const ang = d[1]! + t * (2.5 + u * 2) * (i % 2 ? 1 : -1);
      const r = (0.12 + 0.45 * Math.pow(u, 1.15) + 0.06) * swell * spread;
      dp[i * 3] = Math.cos(ang) * r;
      dp[i * 3 + 1] = u * H * squash * 1.02;
      dp[i * 3 + 2] = Math.sin(ang) * r + dr.atk * 0.3 * u;
    }
    dgeo.attributes['position']!.needsUpdate = true;
    dmat.opacity = 1 * (1 - die);
  };
  animate({ time: 0, dt: 0.016, moving: false, anim: null, u: 0, hp: 1, dead: false, deathU: 0, flash: 0 });
  return { root, materials: [lightMat, darkMat], height: H, animate, dispose: () => disposeTree(root, [dmat]) };
}

function buildEarth(seed: number, tint?: number): ProcBody {
  const rnd = rngOf(seed * 19 + 11);
  const col = tint ?? 0x8b7a64;
  const variants: BufferGeometry[] = [];
  for (let v = 0; v < 4; v++) {
    const base = mergeVertices(((): BufferGeometry => {
      const g = new IcosahedronGeometry(1, 1);
      g.deleteAttribute('uv');
      g.deleteAttribute('normal');
      return g;
    })());
    const p = base.getAttribute('position');
    const ph = rnd() * TAU;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const k = 0.8 + 0.3 * (0.5 + 0.5 * Math.sin(x * 4.3 + ph) * Math.cos(y * 3.7 + ph * 1.7) * Math.sin(z * 5.1 - ph)) + (rnd() - 0.5) * 0.14;
      p.setXYZ(i, x * k * 1.05, y * k * 0.92, z * k);
    }
    variants.push(flatColored(base, (x, y, z) => mix(mix(col, 0x4a4036, 0.4), mix(col, 0xb0a48c, 0.35), 0.5 + 0.5 * Math.sin(x * 9 + y * 7 + z * 5 + v) + (y > 0.4 ? 0.1 : 0))));
  }
  const mat = mkLambert(1, 0, true);
  const glowMat = new MeshBasicMaterial({ color: 0xffa83a });
  const root = new Group();
  interface Chunk {
    m: Mesh;
    bx: number;
    by: number;
    bz: number;
    r: number;
    ph: number;
    arm: number; // 0 none, 1 left, 2 right
    leg: number; // 0 none, 1 left, 2 right
    sx: number;
    sz: number;
    spin: number;
    pivot?: number; // arm pivot y
  }
  const chunks: Chunk[] = [];
  const add = (bx: number, by: number, bz: number, r: number, o: Partial<Chunk> = {}, sx = 1, sy = 1, sz = 1): void => {
    const m = new Mesh(variants[Math.floor(rnd() * variants.length)]!, mat);
    m.scale.set(r * sx, r * sy, r * sz);
    m.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
    root.add(m);
    chunks.push({ m, bx, by, bz, r, ph: rnd() * TAU, arm: 0, leg: 0, sx: (rnd() - 0.5) * 2, sz: (rnd() - 0.5) * 2, spin: (rnd() - 0.5) * 0.6, ...o });
  };
  add(-0.2, 0.2, 0, 0.23, { leg: 1 }, 1, 1.1, 1);
  add(0.2, 0.2, 0, 0.23, { leg: 2 }, 1, 1.1, 1);
  add(-0.2, 0.5, 0, 0.2, { leg: 1 });
  add(0.2, 0.5, 0, 0.2, { leg: 2 });
  add(0, 0.62, 0, 0.3);
  add(0, 0.92, 0, 0.4, {}, 1.1, 1, 0.9);
  add(0, 1.12, 0.12, 0.2);
  for (const side of [1, 2]) {
    const sg = side === 1 ? -1 : 1;
    add(sg * 0.5, 1.03, 0, 0.21, { arm: side });
    add(sg * 0.62, 0.76, 0.05, 0.17, { arm: side });
    add(sg * 0.66, 0.5, 0.1, 0.19, { arm: side });
    add(sg * 0.66, 0.25, 0.17, 0.17, { arm: side });
  }
  // Floating pebbles orbiting the torso.
  const pebbles: { m: Mesh; ph: number; sp: number; h: number }[] = [];
  for (let i = 0; i < 4; i++) {
    const m = new Mesh(variants[i % variants.length]!, mat);
    m.scale.setScalar(0.06 + rnd() * 0.03);
    root.add(m);
    pebbles.push({ m, ph: rnd() * TAU, sp: 0.7 + rnd() * 0.6, h: 0.3 + rnd() * 0.8 });
  }
  const eyeGeo = new IcosahedronGeometry(0.045, 0);
  const eyes = [new Mesh(eyeGeo, glowMat), new Mesh(eyeGeo, glowMat)];
  root.add(eyes[0]!, eyes[1]!);
  const dr = new Drive();
  const animate = (s: BodyAnimState): void => {
    dr.update(s);
    const t = dr.t;
    const die = dr.die * dr.die;
    const stride = Math.sin(t * 5.5) * dr.move;
    const sc = 0.85 + 0.15 * dr.hp;
    for (const c of chunks) {
      let x = c.bx;
      let y = c.by;
      let z = c.bz;
      // Floating chunks: each drifts a little around its rest spot.
      x += Math.sin(t * 1.1 + c.ph) * 0.022;
      y += Math.sin(t * 1.5 + c.ph * 1.3) * 0.028 + Math.abs(stride) * 0.05;
      z += Math.cos(t * 0.9 + c.ph) * 0.022;
      if (c.leg) {
        const k = c.leg === 1 ? stride : -stride;
        z += k * 0.18;
        y += Math.max(0, k) * 0.1;
      }
      if (c.arm) {
        // Swing the whole arm about its shoulder: wind-up and slam on an attack, a gentle swing when walking.
        const side = c.arm === 2 ? 1 : -1;
        let ang = (c.arm === 2 ? -1 : 1) * stride * 0.4;
        if (c.arm === 2 || dr.atk < 0.01) ang += dr.atk * (c.arm === 2 ? 1.9 : 0.5) - dr.cast * 1.3;
        else ang += dr.atk * 0.5;
        const px = c.bx;
        const py = 1.03;
        const dy = y - py;
        const dz = z - 0.0;
        const ca = Math.cos(-ang);
        const sa = Math.sin(-ang);
        y = py + dy * ca - dz * sa;
        z = dy * sa + dz * ca + (dr.atk * 0.12);
        x = px + side * dr.cast * 0.1;
      }
      const hitK = dr.hit * Math.sin(dr.hitT * 18) * 0.06;
      x += x * hitK * 2;
      y += hitK;
      x *= sc;
      z *= sc;
      if (die > 0) {
        // Collapse: chunks drop to the floor and spill outward.
        const ground = c.r * 0.55;
        x += (c.sx * 0.45 + Math.sign(x) * 0.1) * die;
        z += c.sz * 0.45 * die;
        y = y + (ground - y) * die;
        c.m.rotation.x += dr.dt * (1 - die) * 3;
      }
      c.m.position.set(x, y + 0.13, z);
      c.m.rotation.y += dr.dt * c.spin * (1 - die);
    }
    for (const p of pebbles) {
      const a = t * p.sp + p.ph;
      p.m.position.set(Math.cos(a) * 0.62, p.h * (1 - die) + 0.19 + Math.sin(t * 2 + p.ph) * 0.05, Math.sin(a) * 0.5);
      p.m.visible = die < 0.95;
    }
    const lit = 1 - dr.die;
    glowMat.color.setHex(0xffa83a).multiplyScalar(lit * (1 + s.flash * 0.6));
    eyes[0]!.position.set(-0.07, 1.27 + Math.sin(t * 1.5 + chunks[6]!.ph) * 0.028 - die * 0.9, 0.3);
    eyes[1]!.position.set(0.07, eyes[0]!.position.y, 0.3);
    eyes[0]!.visible = eyes[1]!.visible = die < 0.6;
  };
  animate({ time: 0, dt: 0.016, moving: false, anim: null, u: 0, hp: 1, dead: false, deathU: 0, flash: 0 });
  return { root, materials: [mat], height: 1.35, animate, dispose: () => disposeTree(root, [glowMat]) };
}

function buildFire(seed: number, tint?: number): ProcBody {
  const rnd = rngOf(seed * 23 + 9);
  const outer = new MeshBasicMaterial({ color: tint ?? 0xff5a10, transparent: true, opacity: 0.72, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  const mid = new MeshBasicMaterial({ color: 0xffa020, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  const inner = new MeshBasicMaterial({ color: 0xffe880, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  const coreMat = new MeshBasicMaterial({ color: 0xfff6c8 });
  const fmats = [outer, mid, inner, coreMat];
  const baseCol = fmats.map((m) => m.color.clone());
  const root = new Group();
  const cone = (r: number, h: number): BufferGeometry => new ConeGeometry(r, h, 7, 1, true).translate(0, h / 2, 0);
  interface Tongue {
    m: Mesh;
    ph: number;
    sp: number;
    h: number;
    arm: number;
    lay: number;
  }
  const tongues: Tongue[] = [];
  const addT = (mat: MeshBasicMaterial, lay: number, x: number, z: number, r: number, h: number, arm = 0): void => {
    const m = new Mesh(cone(r, h), mat);
    m.position.set(x, 0.1, z);
    m.renderOrder = 5 + lay;
    root.add(m);
    tongues.push({ m, ph: rnd() * TAU, sp: 6 + rnd() * 4, h, arm, lay });
  };
  // A column of nested flame cones plus a ring of lower tongues and two arm flames.
  addT(outer, 0, 0, 0, 0.42, 1.25);
  addT(mid, 1, 0, 0, 0.3, 1.0);
  addT(inner, 2, 0, 0, 0.18, 0.72);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + rnd();
    addT(i % 2 ? mid : outer, 0, Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0.17 + rnd() * 0.06, 0.55 + rnd() * 0.3);
  }
  addT(outer, 0, -0.38, 0.08, 0.15, 0.62, 1);
  addT(outer, 0, 0.38, 0.08, 0.15, 0.62, 2);
  addT(mid, 1, -0.38, 0.08, 0.09, 0.45, 1);
  addT(mid, 1, 0.38, 0.08, 0.09, 0.45, 2);
  const core = new Mesh(new IcosahedronGeometry(0.2, 1), coreMat);
  core.position.y = 0.5;
  root.add(core);
  const E = 30;
  const ep = new Float32Array(E * 3);
  const eph = Array.from({ length: E }, () => [rnd(), rnd() * TAU, 0.25 + rnd() * 0.5, 0.15 + rnd() * 0.4]);
  const egeo = new BufferGeometry();
  egeo.setAttribute('position', new Float32BufferAttribute(ep, 3));
  const emat = new PointsMaterial({ color: 0xffc050, size: 0.06, transparent: true, opacity: 0.95, blending: AdditiveBlending, depthWrite: false });
  const embers = new Points(egeo, emat);
  embers.frustumCulled = false;
  root.add(embers);
  const dr = new Drive();
  let lastFlash = -1;
  const animate = (s: BodyAnimState): void => {
    dr.update(s);
    const t = dr.t;
    const alive = 1 - dr.die;
    const size = (0.78 + 0.22 * dr.hp) * (1 + dr.cast * 0.25 + dr.hit * 0.15) * (0.08 + 0.92 * alive * alive);
    for (const f of tongues) {
      const fl = 1 + 0.22 * Math.sin(t * f.sp + f.ph) + 0.1 * Math.sin(t * f.sp * 2.3 + f.ph * 2) + dr.atk * 0.15;
      const raise = f.arm ? dr.atk * (f.arm === 2 ? 1.1 : 0.4) + dr.cast * 0.8 : 0;
      f.m.scale.set(size * (1 + 0.1 * Math.sin(t * f.sp * 1.7 + f.ph)), size * fl * (1 + raise * 0.4), size * (1 + 0.1 * Math.cos(t * f.sp * 1.3)));
      f.m.rotation.z = Math.sin(t * 2.1 + f.ph) * 0.12 + dr.move * 0.18 + (f.arm === 1 ? 0.35 : f.arm === 2 ? -0.35 : 0) * (1 + raise) + dr.wob * 0.2;
      f.m.rotation.x = Math.cos(t * 1.7 + f.ph) * 0.1 + dr.atk * 0.55 * (f.lay === 0 ? 1 : 0.7) + (f.arm === 2 ? raise * 0.5 : 0);
    }
    core.scale.setScalar((0.9 + 0.12 * Math.sin(t * 11)) * size * (1 + dr.atk * 0.3));
    core.position.y = 0.5 * size + 0.05;
    for (let i = 0; i < E; i++) {
      const e = eph[i]!;
      const u = (e[0]! + t * e[2]!) % 1;
      const a = e[1]! + u * 3;
      const r = (0.12 + e[3]! * 0.7 * u + dr.atk * 0.2) * (1 + dr.die);
      ep[i * 3] = Math.cos(a) * r;
      ep[i * 3 + 1] = 0.15 + u * 1.5 * (1 - 0.4 * dr.die);
      ep[i * 3 + 2] = Math.sin(a) * r + dr.atk * 0.3 * u;
    }
    egeo.attributes['position']!.needsUpdate = true;
    emat.opacity = 0.95 * Math.min(1, alive * 3);
    // Unlit parts show the hit flash by whitening.
    if (Math.abs(dr.hit - lastFlash) > 0.02 || s.flash > 0) {
      lastFlash = dr.hit;
      const k = Math.max(dr.hit, s.flash);
      fmats.forEach((m, i) => m.color.copy(baseCol[i]!).lerp(_c.setHex(0xffffff), k * 0.7));
    }
  };
  animate({ time: 0, dt: 0.016, moving: false, anim: null, u: 0, hp: 1, dead: false, deathU: 0, flash: 0 });
  return { root, materials: [], height: 1.3, animate, dispose: () => disposeTree(root, [emat, ...fmats]) };
}

function buildWater(seed: number, tint?: number): ProcBody {
  const rnd = rngOf(seed * 29 + 1);
  const col = tint ?? 0x3f7fe0;
  const SEG = 18;
  const RING = 12;
  const H = 1.05;
  const geo = new CylinderGeometry(0.28, 0.46, H, SEG, RING, true);
  geo.deleteAttribute('uv');
  const pos = geo.getAttribute('position') as BufferAttribute;
  const base = new Float32Array(pos.array as Float32Array);
  const mat = mkPhong(col, 0.66, 100, 0xc8e8ff);
  mat.side = DoubleSide;
  mat.depthWrite = false;
  const column = new Mesh(geo, mat);
  column.renderOrder = 4;
  const deepMat = mkPhong(mix(col, 0x081840, 0.6), 0.55, 20);
  deepMat.depthWrite = false;
  const deepGeo = new CylinderGeometry(0.16, 0.26, H * 0.9, 10, 1, false).translate(0, 0, 0);
  const deep = new Mesh(deepGeo, deepMat);
  deep.renderOrder = 3;
  const crestGeo = new TorusGeometry(0.27, 0.075, 6, 14, Math.PI * 1.15);
  const crestMat = mkPhong(mix(col, 0xffffff, 0.25), 0.75, 110, 0xffffff);
  crestMat.depthWrite = false;
  const crest = new Mesh(crestGeo, crestMat);
  crest.renderOrder = 5;
  crest.rotation.y = Math.PI / 2;
  crest.scale.z = 3.4;
  const crestPivot = new Group();
  crestPivot.add(crest);
  const col2 = new Group(); // column + crest, squashed together
  col2.add(column, deep, crestPivot);
  const root = new Group();
  root.add(col2);
  const D = 10;
  const dropGeo = new IcosahedronGeometry(0.05, 0);
  const dropMat = mkPhong(mix(col, 0xffffff, 0.35), 0.85, 80, 0xffffff);
  const drops = new InstancedMesh(dropGeo, dropMat, D);
  drops.frustumCulled = false;
  root.add(drops);
  const dph = Array.from({ length: D }, () => [rnd(), rnd() * TAU, 0.5 + rnd() * 0.5]);
  const M = new Matrix4();
  const dr = new Drive();
  const rp = pos.array as Float32Array;
  const vcount = pos.count;
  const animate = (s: BodyAnimState): void => {
    dr.update(s);
    const t = dr.t;
    const melt = dr.die * dr.die * (3 - 2 * dr.die);
    const lean = 0.16 * dr.move + 0.34 * dr.atk;
    const amp = 0.035 + dr.hit * 0.12 + dr.cast * 0.05;
    for (let i = 0; i < vcount; i++) {
      const x = base[i * 3]!;
      const y = base[i * 3 + 1]!;
      const z = base[i * 3 + 2]!;
      const ry = (y + H / 2) / H; // 0 bottom .. 1 top
      const ang = Math.atan2(z, x);
      const w = (1 + 0.45 * ry * ry * ry) * (1 + amp * Math.sin(ry * 9 - t * 3 + ang * 2) * (0.5 + ry)) + 0.05 * Math.sin(ry * 5 + t * 1.7) + dr.wob * 0.08 * Math.sin(ry * 6);
      const sp = 1 + 0.9 * melt * (1 - ry * 0.4);
      rp[i * 3] = x * w * sp;
      rp[i * 3 + 1] = (y + H / 2) * (1 - 0.88 * melt) + (y < -H / 2 + 0.01 ? 0 : 0);
      rp[i * 3 + 2] = z * w * sp + lean * ry * ry * 0.5;
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    const topY = H * (1 - 0.88 * melt);
    crestPivot.position.set(0, topY - 0.05, lean * 0.25 - 0.02);
    crestPivot.rotation.set(lean * 0.9 + dr.cast * 0.3 + Math.sin(t * 1.3) * 0.05, Math.sin(t * 0.8) * 0.1, 0);
    crestPivot.scale.setScalar(1 + dr.atk * 0.25 + dr.hit * 0.2 - 0.6 * melt);
    deep.position.set(0, topY * 0.5, 0);
    deep.scale.set(1 + 0.4 * melt, (1 - 0.88 * melt) * (0.9 + 0.1 * Math.sin(t * 1.6)), 1 + 0.4 * melt);
    const hpS = 0.82 + 0.18 * dr.hp;
    col2.scale.set(hpS, 1, hpS);
    col2.position.z = dr.atk * 0.25;
    for (let i = 0; i < D; i++) {
      const d = dph[i]!;
      const u = (d[0]! + t * 0.3 * d[2]!) % 1;
      const a = d[1]! + t * (1 + d[2]!) * (i % 2 ? 1 : -1);
      const r = (0.45 + 0.12 * Math.sin(t * 2 + d[1]!)) * (1 + 0.8 * melt);
      const y = Math.sin(u * Math.PI) * 0.7 * (1 - melt) + 0.2 * (1 - melt) + 0.04;
      M.makeScale(1, 1, 1);
      M.setPosition(Math.cos(a) * r, y, Math.sin(a) * r * 0.8 + lean * 0.3);
      drops.setMatrixAt(i, M);
    }
    drops.instanceMatrix.needsUpdate = true;
  };
  animate({ time: 0, dt: 0.016, moving: false, anim: null, u: 0, hp: 1, dead: false, deathU: 0, flash: 0 });
  return { root, materials: [mat, deepMat, crestMat, dropMat], height: H + 0.2, animate, dispose: () => disposeTree(root) };
}

// ---------------------------------------------------------------- swarms

interface SwarmSpec {
  count: number;
  body: () => BufferGeometry;
  wing?: () => BufferGeometry;
  color: number;
  color2: number;
  flies: boolean;
  /** Footprint radius, base height and bob of the flock. */
  rad: number;
  y0: number;
  yAmp: number;
  speed: number;
  size: number;
  flap: number;
  wiggle?: boolean;
  hop?: number;
}

function wingGeo(span: number, chord: number, sweep: number): BufferGeometry {
  // Right wing (+x): two triangles from shoulder to tip and trailing edge; the left wing is its mirror.
  const v = [0, 0, chord * 0.5, span, 0.02, -sweep, span * 0.5, 0, -chord, 0, 0, chord * 0.5, span * 0.5, 0, -chord, 0, 0, -chord * 0.6];
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

function mirrorX(g: BufferGeometry): BufferGeometry {
  const m = g.clone();
  const p = m.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setX(i, -p.getX(i));
  // Flip winding so lit faces stay consistent.
  for (let i = 0; i < p.count; i += 3) {
    const bx = p.getX(i + 1);
    const by = p.getY(i + 1);
    const bz = p.getZ(i + 1);
    p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
    p.setXYZ(i + 2, bx, by, bz);
  }
  m.computeVertexNormals();
  return m;
}

const SWARMS: Record<string, SwarmSpec> = {
  proc_swarm_bats: {
    count: 36,
    body: () => mergeNI([new IcosahedronGeometry(0.05, 0).scale(1, 0.85, 1.4), new IcosahedronGeometry(0.035, 0).translate(0, 0.01, 0.07), new ConeGeometry(0.014, 0.04, 3).translate(-0.02, 0.05, 0.075), new ConeGeometry(0.014, 0.04, 3).translate(0.02, 0.05, 0.075)])!,
    wing: () => wingGeo(0.2, 0.1, 0.02),
    color: 0x5a4a62,
    color2: 0x8a7a90,
    flies: true,
    rad: 0.55,
    y0: 0.7,
    yAmp: 0.38,
    speed: 1.2,
    size: 1.5,
    flap: 14,
  },
  proc_swarm_ravens: {
    count: 22,
    body: () => mergeNI([new IcosahedronGeometry(0.055, 0).scale(0.9, 0.9, 1.6), new IcosahedronGeometry(0.04, 0).translate(0, 0.02, 0.09), new ConeGeometry(0.014, 0.06, 4).rotateX(Math.PI / 2).translate(0, 0.015, 0.14), new ConeGeometry(0.03, 0.1, 3).rotateX(-Math.PI / 2).translate(0, 0, -0.14)])!,
    wing: () => wingGeo(0.26, 0.12, 0.04),
    color: 0x1c1c24,
    color2: 0x40404c,
    flies: true,
    rad: 0.58,
    y0: 0.75,
    yAmp: 0.4,
    speed: 1.0,
    size: 1.4,
    flap: 9,
  },
  proc_swarm_insects: {
    count: 56,
    body: () => mergeNI([new IcosahedronGeometry(0.022, 0).scale(0.8, 0.8, 1.5), new IcosahedronGeometry(0.018, 0).translate(0, 0, 0.032)])!,
    wing: () => wingGeo(0.06, 0.035, 0.01),
    color: 0x3a3226,
    color2: 0x6a5a30,
    flies: true,
    rad: 0.5,
    y0: 0.6,
    yAmp: 0.45,
    speed: 2.2,
    size: 1.8,
    flap: 48,
  },
  proc_swarm_rats: {
    count: 34,
    body: () => mergeNI([new IcosahedronGeometry(0.07, 0).scale(0.75, 0.7, 1.5).translate(0, 0.06, 0), new IcosahedronGeometry(0.04, 0).scale(0.8, 0.8, 1.3).translate(0, 0.07, 0.11), new ConeGeometry(0.01, 0.07, 4).rotateX(Math.PI / 2).translate(0, 0.06, 0.17), new CylinderGeometry(0.006, 0.012, 0.16, 4).rotateX(Math.PI / 2).rotateX(-0.2).translate(0, 0.07, -0.19), new IcosahedronGeometry(0.018, 0).translate(-0.03, 0.115, 0.1), new IcosahedronGeometry(0.018, 0).translate(0.03, 0.115, 0.1)])!,
    color: 0x6a5a4a,
    color2: 0x8a7a68,
    flies: false,
    rad: 0.58,
    y0: 0,
    yAmp: 0,
    speed: 1.4,
    size: 1.5,
    flap: 0,
    hop: 0.05,
  },
  proc_swarm_snakes: {
    count: 18,
    body: () => {
      const segs: BufferGeometry[] = [];
      for (let i = 0; i < 11; i++) {
        const t = i / 10;
        const g = new IcosahedronGeometry(0.04 * (1 - t * 0.6) + (i === 0 ? 0.012 : 0), 0);
        g.translate(Math.sin(t * 6) * 0.04, 0.04, 0.16 - t * 0.34);
        segs.push(g);
      }
      return mergeNI(segs)!;
    },
    color: 0x4f7a3a,
    color2: 0x80c060,
    flies: false,
    rad: 0.55,
    y0: 0,
    yAmp: 0,
    speed: 1.0,
    size: 1.4,
    flap: 0,
    wiggle: true,
  },
  proc_swarm_claws: {
    count: 22,
    body: () => {
      const parts: BufferGeometry[] = [new IcosahedronGeometry(0.045, 0).scale(1, 0.55, 1).translate(0, 0.03, 0)];
      for (let i = 0; i < 4; i++) parts.push(new ConeGeometry(0.011, 0.075, 4).rotateX(Math.PI / 2 - 0.2).translate(-0.03 + i * 0.02, 0.035, 0.08));
      parts.push(new ConeGeometry(0.012, 0.06, 4).rotateZ(-1.1).translate(0.06, 0.035, 0.03));
      parts.push(new CylinderGeometry(0.014, 0.018, 0.06, 5).rotateX(Math.PI / 2).translate(0, 0.03, -0.06));
      return mergeNI(parts)!;
    },
    color: 0xd8c8a0,
    color2: 0x9a8a68,
    flies: false,
    rad: 0.55,
    y0: 0,
    yAmp: 0,
    speed: 1.6,
    size: 1.7,
    flap: 0,
    hop: 0.09,
  },
};

function buildSwarm(key: string, seed: number, tint?: number): ProcBody {
  const spec = SWARMS[key]!;
  const rnd = rngOf(seed * 37 + 13);
  const N = spec.count;
  const bodyGeo = spec.body();
  const mat = mkLambert(1, 2);
  const bodies = new InstancedMesh(bodyGeo, mat, N);
  const root = new Group();
  const meshes: InstancedMesh[] = [bodies];
  let wingR: InstancedMesh | null = null;
  let wingL: InstancedMesh | null = null;
  if (spec.wing) {
    const wg = spec.wing();
    wingR = new InstancedMesh(wg, mat, N);
    wingL = new InstancedMesh(mirrorX(wg), mat, N);
    meshes.push(wingR, wingL);
  }
  const c1 = new Color(tint ?? spec.color);
  const c2 = new Color(spec.color2);
  const col = new Color();
  // Per-unit parameters: Lissajous orbit phases, radius, speed, height, plus a random shade.
  const P = new Float32Array(N * 8);
  for (let i = 0; i < N; i++) {
    P[i * 8] = rnd() * TAU;
    P[i * 8 + 1] = rnd() * TAU;
    P[i * 8 + 2] = rnd() * TAU;
    P[i * 8 + 3] = 0.25 + rnd() * 0.75; // radius factor
    P[i * 8 + 4] = (0.7 + rnd() * 0.6) * (rnd() < 0.5 ? -1 : 1); // speed factor
    P[i * 8 + 5] = rnd(); // height factor
    P[i * 8 + 6] = 0.8 + rnd() * 0.5; // size
    P[i * 8 + 7] = rnd();
    col.copy(c1).lerp(c2, P[i * 8 + 7]! * 0.8);
    for (const m of meshes) m.setColorAt(i, col);
  }
  for (const m of meshes) {
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(35048); // DynamicDrawUsage
    root.add(m);
  }
  const act = new Float32Array(N).fill(1);
  const W = new Matrix4();
  const dummy = new Object3D();
  const wd = new Object3D();
  const dr = new Drive();
  const place = (i: number, t: number, out: Object3D): void => {
    const o = i * 8;
    const ph = P[o]!;
    const sp = spec.speed * P[o + 4]!;
    const k = dr.atk;
    // Positions along a closed-form wander; the heading is the numerical derivative, so units face where they go.
    const f = (tt: number, w: number): number => Math.cos(tt * sp + ph + w);
    const rad = spec.rad * (0.4 + 0.6 * P[o + 3]! * (0.75 + 0.25 * Math.sin(t * 0.7 + P[o + 1]!))) * (1 - 0.35 * k + dr.hit * 0.3 + dr.die * 0.6);
    const tx = (tt: number): number => rad * (f(tt, 0) + 0.3 * f(tt * 2.3, P[o + 1]!));
    const tz = (tt: number): number => rad * (Math.sin(tt * sp * 1.0 + ph * 1.3) + 0.3 * Math.sin(tt * sp * 1.9 + P[o + 2]!));
    const x = tx(t);
    const z = tz(t) + k * 0.45 + dr.move * 0.1;
    const dx = tx(t + 0.05) - x;
    const dz = tz(t + 0.05) - tz(t);
    const hp = spec.y0 + (P[o + 5]! - 0.5) * spec.yAmp + Math.sin(t * (1.1 + P[o + 5]!) + P[o + 1]!) * spec.yAmp * 0.25;
    let y = spec.flies ? hp * (1 - 0.92 * dr.die) + 0.05 : 0;
    if (!spec.flies && spec.hop) y = Math.max(0, Math.sin(t * 9 * P[o + 4]! * (1 + k) + ph)) * spec.hop * (0.5 + P[o + 5]!) * (1 - dr.die) * (1 + k);
    out.position.set(x, y, z);
    out.rotation.set(spec.flies ? -0.15 * Math.sin(t * 3 + ph) : 0, Math.atan2(dx, dz), spec.flies ? Math.sin(t * 2 + ph) * 0.3 : spec.wiggle ? 0 : Math.sin(t * 14 + ph) * 0.04, 'YXZ');
    if (spec.wiggle) out.rotation.y += Math.sin(t * 7 + ph * 2) * 0.5;
    out.scale.setScalar(spec.size * P[o + 6]! * act[i]!);
  };
  const animate = (s: BodyAnimState): void => {
    dr.update(s);
    const t = dr.t;
    const alive = Math.max(1, Math.ceil(N * Math.max(0, Math.min(1, s.hp)) * 0.9 + N * 0.1));
    let top = 0;
    for (let i = 0; i < N; i++) {
      const want = i < alive && dr.die < 1 - 0.0001 ? 1 - dr.die * dr.die : 0;
      act[i]! += (want - act[i]!) * Math.min(1, dr.dt * 5);
      if (act[i]! > 0.01) top = i + 1;
      place(i, t, dummy);
      dummy.updateMatrix();
      bodies.setMatrixAt(i, dummy.matrix);
      if (wingR && wingL) {
        const fl = spec.flap > 0 ? Math.sin(t * spec.flap * (0.9 + P[i * 8 + 7]! * 0.2) + P[i * 8]!) * 0.9 * (1 - 0.9 * dr.die) - 0.1 * dr.die : 0;
        const rest = (1 - 0.5 * dr.die) * 0.0;
        wd.rotation.set(0, 0, fl + rest);
        wd.updateMatrix();
        W.multiplyMatrices(dummy.matrix, wd.matrix);
        wingR.setMatrixAt(i, W);
        wd.rotation.set(0, 0, -fl - rest);
        wd.updateMatrix();
        W.multiplyMatrices(dummy.matrix, wd.matrix);
        wingL.setMatrixAt(i, W);
      }
    }
    for (const m of meshes) {
      m.count = Math.max(1, top);
      m.instanceMatrix.needsUpdate = true;
    }
  };
  animate({ time: 0, dt: 0.016, moving: false, anim: null, u: 0, hp: 1, dead: false, deathU: 0, flash: 0 });
  for (let i = 0; i < N; i++) act[i] = 1;
  return {
    root,
    materials: [mat],
    height: spec.flies ? 1.3 : 0.5,
    animate,
    dispose: () => {
      for (const m of meshes) {
        m.geometry.dispose();
        m.dispose();
      }
      mat.dispose();
    },
  };
}

// ---------------------------------------------------------------- public

/** Build a procedural body. The seed varies the shape and swarm layout deterministically; tint overrides the base colour. */
export function buildProcBody(key: ProcBodyKey, seed: number, tint?: number): ProcBody {
  switch (key) {
    case 'proc_ooze_gray':
    case 'proc_ooze_ochre':
    case 'proc_ooze_black':
      return buildOoze(key, seed, tint);
    case 'proc_ooze_cube':
      return buildCube(seed, tint);
    case 'proc_elemental_air':
      return buildAir(seed, tint);
    case 'proc_elemental_earth':
      return buildEarth(seed, tint);
    case 'proc_elemental_fire':
      return buildFire(seed, tint);
    case 'proc_elemental_water':
      return buildWater(seed, tint);
    case 'proc_sphinx':
      return buildSphinx(seed, tint);
    case 'proc_spirit_weapon':
      return buildSpiritWeapon(seed, tint);
    default:
      return buildSwarm(key, seed, tint);
  }
}

export function countBodyTriangles(root: Object3D): number {
  let n = 0;
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const g = m.geometry;
    const tris = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    n += tris * ((o as InstancedMesh).isInstancedMesh ? (o as InstancedMesh).count : 1);
  });
  return n;
}

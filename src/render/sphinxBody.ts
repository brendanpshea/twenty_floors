import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OctahedronGeometry,
  Quaternion,
  Vector3,
  SphereGeometry,
  TorusGeometry,
} from 'three';
import type { Material } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BodyAnimState, ProcBody } from './procBodies';

/**
 * The Sphinx of Wonder, built in code: a small winged sphinx with a lion's body (four legs, a tail ending in a tuft), a friendly human-ish face
 * ringed by a mane, a thin gold circlet with a gem, and feathered wings that rest half-raised. Every part is a merged, vertex-coloured mesh on its
 * own pivot (body, head, two wings, four legs, a four-segment tail), so the idle breath, tail sway and wing twitch, the stride, the lunge and paw
 * swipe, the singing pose (head up, wings spread, gem glowing), the hit flinch and the collapse are all plain bone-like rotations; nothing is
 * rebuilt per frame. `sphinxPlan` is the pure part (colours and small per-seed proportions); `buildSphinx` turns it into the figure.
 *
 * Faces +z, stands on y = 0. Nominal height about 0.95 at scale 1 (the entity multiplies by Size and the visual's scale). The same body, tinted
 * gold, is the Sphinx of Lore monster.
 */

export interface SphinxPlan {
  fur: number;
  /** Underside, paws and tail tip lighter. */
  furLight: number;
  mane: number;
  skin: number;
  featherLight: number;
  featherTip: number;
  circlet: number;
  gem: number;
  /** Small seeded variation of proportions (1 = nominal). */
  wingLen: number;
  tailCurl: number;
  manePuff: number;
  earTilt: number;
  /** Feathers per row: primaries, coverts. */
  primaries: number;
  coverts: number;
}

const _a = new Color();
const _b = new Color();
const lerpHex = (a: number, b: number, t: number): number => _a.setHex(a).lerp(_b.setHex(b), t).getHex();
const mul = (a: number, k: number): number => _a.setHex(a).multiplyScalar(k).getHex();

function rngOf(seed: number): () => number {
  let a = (seed | 0) ^ 0x51f15e;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Colours and proportions for a seed; `tint` replaces the fur colour (the gold Sphinx of Lore) and drags the mane and wing tones along. */
export function sphinxPlan(seed: number, tint?: number): SphinxPlan {
  const r = rngOf(seed * 17 + 3);
  const fur = tint ?? 0xe0a640;
  const j = 0.96 + r() * 0.08;
  return {
    fur: mul(fur, j),
    furLight: lerpHex(fur, 0xfff0c8, 0.5),
    mane: tint === undefined ? 0xa8602a : mul(lerpHex(tint, 0xc07030, 0.35), 0.8),
    skin: 0xf0c49c,
    featherLight: tint === undefined ? 0xfff2da : lerpHex(tint, 0xffffff, 0.72),
    featherTip: tint === undefined ? 0x4aa6bc : lerpHex(tint, 0x2a90b0, 0.55),
    circlet: 0xf6c844,
    gem: 0x62e6ff,
    wingLen: 0.94 + r() * 0.12,
    tailCurl: 0.85 + r() * 0.3,
    manePuff: 0.94 + r() * 0.12,
    earTilt: 0.82 + r() * 0.3,
    primaries: 7,
    coverts: 5,
  };
}

// ---------------------------------------------------------------- geometry kit

type ColorFn = (x: number, y: number, z: number, ny: number) => number;

/** Accumulates transformed primitives with per-vertex colours into one geometry. */
class Kit {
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

  build(): BufferGeometry {
    const out = mergeGeometries(this.list)!;
    for (const g of this.list) g.dispose();
    this.list = [];
    return out;
  }
}

const ball = (): BufferGeometry => new SphereGeometry(1, 10, 7);
const lowBall = (): BufferGeometry => new SphereGeometry(1, 7, 5);

/** Darker toward the underside: a cheap form shade baked into the vertex colours. */
const shaded = (hex: number, light: number): ColorFn => (_x, _y, _z, ny) => (ny < -0.25 ? lerpHex(hex, light, Math.min(1, (-0.25 - ny) * 1.4)) : mul(hex, 0.92 + 0.12 * ny));

/** A leaf-shaped feather along +z, root at the origin, widest about 40% out, flat in x. */
function featherGeo(): BufferGeometry {
  const g = new OctahedronGeometry(1, 0);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    p.setZ(i, z > 0.5 ? 1 : z < -0.5 ? 0 : 0.38);
  }
  return g;
}

interface Pivots {
  inner: Group;
  body: Group;
  head: Group;
  wing: [Group, Group];
  leg: [Group, Group, Group, Group];
  tail: Group[];
  tuft: Group;
  gem: Mesh;
  mouth: Mesh;
}

// ---------------------------------------------------------------- build

export function buildSphinx(seed: number, tint?: number): ProcBody {
  const plan = sphinxPlan(seed, tint);
  const mat = new MeshLambertMaterial({ vertexColors: true });
  const gemMat = new MeshBasicMaterial({ color: plan.gem });
  const geos: BufferGeometry[] = [];
  const mk = (kit: Kit, parent: Group): Mesh => {
    const g = kit.build();
    geos.push(g);
    const m = new Mesh(g, mat);
    parent.add(m);
    return m;
  };
  const root = new Group();
  const inner = new Group();
  root.add(inner);
  const SC = 0.92;
  inner.scale.setScalar(SC);

  const fur = plan.fur;
  const light = plan.furLight;
  const furShade = shaded(fur, light);

  // ---- torso: barrel chest, tucked waist and rounder haunches
  const body = new Group();
  inner.add(body);
  {
    const k = new Kit();
    k.add(ball(), furShade, [0, 0.4, 0.0], [0.2, 0.18, 0.36]);
    k.add(ball(), furShade, [0, 0.41, 0.19], [0.2, 0.21, 0.2]);
    k.add(ball(), furShade, [0, 0.39, -0.24], [0.21, 0.2, 0.21]);
    // a pale chest bib and belly
    k.add(ball(), light, [0, 0.34, 0.27], [0.13, 0.14, 0.14]);
    k.add(ball(), light, [0, 0.26, 0.0], [0.14, 0.07, 0.3]);
    mk(k, body);
  }

  // ---- legs: shoulder and hip pivots; paws lighter, with a hint of toes
  const legAt: [number, number, number][] = [
    [0.12, 0.3, 0.25],
    [-0.12, 0.3, 0.25],
    [0.14, 0.31, -0.26],
    [-0.14, 0.31, -0.26],
  ];
  const leg = legAt.map((p, i) => {
    const hind = i >= 2;
    const g = new Group();
    g.position.set(...p);
    const k = new Kit();
    if (hind) k.add(ball(), furShade, [0, -0.04, 0], [0.12, 0.15, 0.15]);
    k.add(new CylinderGeometry(0.075, 0.056, 0.27, 7), furShade, [0, -0.135, 0]);
    k.add(ball(), light, [0, -0.275, 0.035], [0.075, 0.04, 0.095]);
    for (const sx of [-0.026, 0, 0.026]) k.add(lowBall(), mul(light, 0.92), [sx, -0.283, 0.115], [0.022, 0.02, 0.026]);
    mk(k, g);
    inner.add(g);
    return g;
  }) as Pivots['leg'];

  // ---- head on a short neck
  const head = new Group();
  head.position.set(0, 0.53, 0.3);
  inner.add(head);
  const faceC: [number, number, number] = [0, 0.16, 0.1];
  const hk = new Kit();
  // neck and ruff
  hk.add(ball(), furShade, [0, 0.03, 0.0], [0.1, 0.12, 0.1]);
  // mane: a disc behind the face and a ring of tufts around it
  const mp = plan.manePuff;
  const maneShade: ColorFn = (_x, y, z) => lerpHex(mul(plan.mane, 0.78), plan.mane, Math.max(0, Math.min(1, (y + 0.1) * 3 + z * 2)));
  hk.add(ball(), maneShade, [0, 0.15, 0.015], [0.235 * mp, 0.235 * mp, 0.1]);
  hk.add(ball(), maneShade, [0, 0.0, 0.03], [0.17 * mp, 0.11, 0.13]);
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + 0.2;
    const rr = 0.215 * mp;
    const x = Math.cos(a) * rr;
    const y = 0.15 + Math.sin(a) * rr;
    // a cone points along +y; tilt it to point away from the face centre, swept back a little
    const len = 0.11 + (i % 3) * 0.018;
    hk.add(new ConeGeometry(0.052, len, 5), (_x, yy) => lerpHex(mul(plan.mane, 0.7), mul(plan.mane, 1.25), Math.max(0, Math.min(1, (yy - y) / len + 0.5))), [x, y, 0.0], [1, 1, 1], [-0.35, 0, a - Math.PI / 2]);
  }
  // ears peeking above the mane
  for (const sx of [-1, 1]) hk.add(new ConeGeometry(0.036, 0.09, 5), fur, [sx * 0.105, 0.325, 0.07], [1, 1, 0.7], [0.15, 0, -sx * 0.45 * plan.earTilt]);
  // the face itself
  hk.add(ball(), plan.skin, faceC, [0.135, 0.14, 0.125]);
  hk.add(ball(), mul(plan.skin, 0.94), [0, 0.085, 0.175], [0.075, 0.055, 0.06]); // chin and muzzle
  hk.add(ball(), 0xf09a88, [0.088, 0.125, 0.19], [0.026, 0.022, 0.014]);
  hk.add(ball(), 0xf09a88, [-0.088, 0.125, 0.19], [0.026, 0.022, 0.014]);
  // eyes: big, friendly
  for (const sx of [-1, 1]) {
    hk.add(ball(), 0xffffff, [sx * 0.052, 0.178, 0.205], [0.032, 0.036, 0.022]);
    hk.add(ball(), 0x24324a, [sx * 0.052, 0.176, 0.222], [0.019, 0.026, 0.012]);
    hk.add(lowBall(), 0xffffff, [sx * 0.046, 0.186, 0.232], [0.007, 0.007, 0.006]);
    hk.add(ball(), mul(plan.mane, 0.8), [sx * 0.056, 0.222, 0.2], [0.04, 0.008, 0.014], [0.2, 0, sx * -0.28]);
  }
  hk.add(ball(), mul(plan.skin, 0.84), [0, 0.15, 0.228], [0.018, 0.016, 0.017]); // nose
  mk(hk, head);
  // mouth: a small dark smile that opens when the sphinx sings
  const mouthGeo = ball();
  geos.push(mouthGeo);
  const mouthMat = new MeshBasicMaterial({ color: 0x5a2630 });
  const mouth = new Mesh(mouthGeo, mouthMat);
  mouth.position.set(0, 0.098, 0.222);
  mouth.scale.set(0.03, 0.006, 0.01);
  head.add(mouth);
  // circlet and gem
  const ck = new Kit();
  ck.add(new TorusGeometry(0.128, 0.0085, 5, 18), plan.circlet, [0, 0.2, 0.095], [1, 1, 1], [Math.PI / 2 - 0.35, 0, 0]);
  const circletMesh = mk(ck, head);
  circletMesh.name = 'circlet';
  const gemGeo = new IcosahedronGeometry(0.026, 0);
  geos.push(gemGeo);
  const gem = new Mesh(gemGeo, gemMat);
  gem.position.set(0, 0.245, 0.215);
  head.add(gem);

  // ---- wings: leaf feathers fanned from the shoulder, in the yz plane (the wing's own side faces +x for the right one)
  const featherG = featherGeo();
  const wings = [1, -1].map((sx) => {
    const w = new Group();
    w.position.set(sx * 0.16, 0.52, 0.06);
    const k = new Kit();
    // shoulder mass
    k.add(ball(), (_x, _y, z) => lerpHex(plan.featherLight, fur, Math.max(0, Math.min(1, -z * 3 - 0.35))), [sx * 0.012, 0.02, -0.05], [0.04, 0.08, 0.12]);
    const rows: { n: number; len: [number, number]; w: number; phi: [number, number]; off: number; tip: number; tipColor: number }[] = [
      { n: plan.primaries, len: [0.5 * plan.wingLen, 0.3 * plan.wingLen], w: 0.085, phi: [-0.25, 0.8], off: 0, tip: 0.95, tipColor: plan.featherTip },
      { n: plan.coverts, len: [0.3 * plan.wingLen, 0.18 * plan.wingLen], w: 0.08, phi: [-0.15, 1.1], off: sx * 0.018, tip: 0.8, tipColor: lerpHex(plan.featherTip, plan.fur, 0.5) },
      { n: 4, len: [0.17 * plan.wingLen, 0.12 * plan.wingLen], w: 0.07, phi: [0, 1.35], off: sx * 0.036, tip: 0, tipColor: plan.fur },
    ];
    for (const row of rows) {
      for (let i = 0; i < row.n; i++) {
        const u = row.n === 1 ? 0 : i / (row.n - 1);
        const phi = row.phi[0] + (row.phi[1] - row.phi[0]) * u;
        const len = row.len[0] + (row.len[1] - row.len[0]) * u;
        const tipMix = row.tip;
        k.add(
          featherG.clone(),
          (_x, _y, z) => {
            // along the feather: cream at the root, the tip colour in the last third (the first row only, the coverts stay pale)
            const t = Math.max(0, Math.min(1, z));
            return lerpHex(plan.featherLight, row.tipColor, Math.max(0, (t - 0.55) / 0.45) * tipMix);
          },
          [row.off, 0, 0],
          [0.016, row.w, len],
          [phi + Math.PI, 0, 0],
          true,
        );
      }
    }
    mk(k, w);
    inner.add(w);
    return w;
  }) as Pivots['wing'];
  featherG.dispose();

  // ---- tail: four segments curling up, ending in a tuft
  const tailRoot = new Group();
  tailRoot.position.set(0, 0.44, -0.42);
  inner.add(tailRoot);
  const tail: Group[] = [];
  const curl = plan.tailCurl;
  let parent: Group = tailRoot;
  const segLen = 0.115;
  for (let i = 0; i < 4; i++) {
    const g = new Group();
    g.position.z = i === 0 ? 0 : -segLen;
    const k = new Kit();
    k.add(new CylinderGeometry(0.044 - i * 0.005, 0.05 - i * 0.005, segLen + 0.015, 6), i === 3 ? light : fur, [0, 0, -segLen / 2], [1, 1, 1], [Math.PI / 2, 0, 0]);
    mk(k, g);
    parent.add(g);
    tail.push(g);
    parent = g;
  }
  const tuft = new Group();
  tuft.position.z = -segLen;
  parent.add(tuft);
  {
    const k = new Kit();
    const tc = mul(plan.mane, 0.95);
    k.add(new IcosahedronGeometry(1, 0), tc, [0, 0, -0.045], [0.085, 0.085, 0.11]);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      k.add(new ConeGeometry(0.04, 0.14, 5), mul(plan.mane, 1.15), [Math.cos(a) * 0.045, Math.sin(a) * 0.045, -0.12], [1, 1, 1], [-Math.PI / 2 - Math.sin(a) * 0.4, 0, Math.cos(a) * 0.4]);
    }
    mk(k, tuft);
  }

  // ---- animation
  const P: Pivots = { inner, body, head, wing: wings, leg, tail, tuft, gem, mouth };
  const dr = { move: 0, atk: 0, cast: 0, hit: 0, hitT: 0, die: 0, phase: 0, prev: null as string | null };
  const rnd = rngOf(seed * 7 + 1);
  const ph = [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28];
  const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
  const baseTail = [0.3, 0.22, -0.12, -0.38].map((a) => a * curl);

  const animate = (s: BodyAnimState): void => {
    const t = s.time;
    const dt = s.dt;
    dr.move += ((s.moving && !s.dead ? 1 : 0) - dr.move) * Math.min(1, dt * 7);
    const a = s.anim;
    dr.atk = a === 'attack' || a === 'shoot' ? Math.sin(Math.PI * clamp01(s.u * 1.1)) : 0;
    dr.cast = a === 'cast' ? Math.sin(Math.PI * clamp01(s.u)) : 0;
    if (a === 'hit' && dr.prev !== 'hit') {
      dr.hit = 1;
      dr.hitT = 0;
    }
    dr.prev = a;
    dr.hitT += dt;
    dr.hit *= Math.exp(-dt * 3.2);
    dr.die = s.dead || a === 'death' ? clamp01(s.deathU) : 0;
    dr.phase += dt * (7 + 3 * dr.move) * dr.move;
    const alive = 1 - dr.die;
    const ease = 1 - (1 - dr.die) * (1 - dr.die);
    const wob = dr.hit * Math.sin(dr.hitT * 22);
    const stride = Math.sin(dr.phase);
    const stride2 = Math.sin(dr.phase + Math.PI);
    const mv = dr.move * alive;

    // body: breathing, a walking bob, lunge, flinch, collapse
    const breath = Math.sin(t * 1.9 + ph[0]!) * 0.012;
    inner.position.set(0, Math.abs(stride) * 0.035 * mv - 0.2 * ease + 0.03 * dr.cast - 0.02 * dr.atk, dr.atk * 0.3 - dr.hit * 0.08 * alive);
    inner.rotation.set(-0.12 * dr.atk + 0.1 * wob + 0.05 * dr.cast, 0, 0.55 * ease);
    inner.scale.set(SC * (1 + 0.25 * ease * 0.5), SC * (1 + breath * alive - 0.12 * ease), SC);
    body.scale.set(1 + breath * 0.5, 1 + breath * 1.2, 1);
    body.rotation.z = stride * 0.03 * mv;

    // head: a slow look about, nod along the stride, down to bite, up to sing, drops when dead
    head.rotation.set(
      Math.sin(t * 0.7 + ph[1]!) * 0.04 + stride2 * 0.04 * mv + 0.5 * dr.atk - 0.38 * dr.cast + 0.35 * ease - 0.25 * wob * 0.5,
      Math.sin(t * 0.43 + ph[2]!) * 0.22 * alive + Math.sin(t * 0.9) * 0.04 * dr.cast,
      Math.sin(t * 0.55) * 0.05 * alive + 0.12 * wob,
    );
    head.position.y = 0.53 - 0.05 * ease;
    mouth.scale.y = 0.006 + 0.022 * dr.cast + 0.01 * dr.atk;
    mouth.scale.x = 0.03 - 0.005 * dr.cast;
    const pulse = 1 + dr.cast * (0.35 + 0.2 * Math.sin(t * 14)) + 0.12 * Math.sin(t * 2.4);
    gem.scale.setScalar(pulse * (1 - 0.6 * dr.die));

    // wings: half-raised and folded back at rest; a twitch now and then; fanned wide to sing; a quick beat when it runs; limp when dead
    const twitchW = Math.max(0, Math.sin(t * 0.8 + ph[0]!)) ** 24; // a short flick every few seconds
    const settle = Math.sin(t * 1.3 + ph[1]!) * 0.025;
    for (let i = 0; i < 2; i++) {
      const sx = i === 0 ? 1 : -1;
      const w = wings[i]!;
      const sideTwitch = i === 0 ? twitchW : Math.max(0, Math.sin(t * 0.8 + ph[0]! + 1.6)) ** 24 * 0.6;
      const spread = 0.68 + 1.05 * dr.cast + 0.35 * dr.atk + 0.2 * mv + 0.4 * sideTwitch + 0.15 * Math.abs(wob) - 0.55 * ease;
      const beat = Math.sin(dr.phase * 1.0 + 0.8) * 0.18 * mv + Math.sin(t * 9) * 0.05 * dr.cast;
      w.rotation.set(0.5 - 0.45 * dr.cast - 0.45 * ease + settle + beat * 0.5, -sx * (0.12 + 0.25 * dr.cast), -sx * (spread + beat));
    }

    // legs: diagonal pairs swing; the near forepaw swipes on an attack; all splay when dead
    leg[0].rotation.x = stride * 0.7 * mv - 1.5 * dr.atk - 0.05 * wob + 0.9 * ease;
    leg[1].rotation.x = stride2 * 0.7 * mv + 0.25 * dr.atk + 0.9 * ease;
    leg[2].rotation.x = stride2 * 0.7 * mv - 0.2 * dr.atk - 0.6 * ease;
    leg[3].rotation.x = stride * 0.7 * mv - 0.2 * dr.atk - 0.6 * ease;
    leg[0].rotation.z = -0.5 * ease;
    leg[2].rotation.z = -0.4 * ease;
    leg[1].rotation.z = 0.5 * ease;
    leg[3].rotation.z = 0.4 * ease;

    // tail: an S that swishes, faster and higher when moving, flicking on a strike, dropping when dead
    for (let i = 0; i < 4; i++) {
      tail[i]!.rotation.y = Math.sin(t * (1.5 + 1.2 * dr.move) - i * 0.85 + ph[2]!) * (0.14 + 0.1 * i) * (1 + 0.5 * mv + 0.6 * dr.atk) * alive;
      tail[i]!.rotation.x = baseTail[i]! + (i === 0 ? 0.25 * mv + 0.3 * dr.cast - 0.4 * ease : -0.1 * ease) + Math.sin(t * 2.1 - i + ph[0]!) * 0.04;
    }
    tuft.rotation.y = Math.sin(t * 2.6 + ph[1]!) * 0.2 * alive;
  };
  animate({ time: 0, dt: 0.016, moving: false, anim: null, u: 0, hp: 1, dead: false, deathU: 0, flash: 0 });

  const dispose = (): void => {
    for (const g of geos) g.dispose();
    mat.dispose();
    gemMat.dispose();
    mouthMat.dispose();
  };
  return { root, materials: [mat as Material], height: 0.95, fixedScale: true, animate, dispose };
}

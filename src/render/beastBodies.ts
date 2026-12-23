import { BoxGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, MeshLambertMaterial, OctahedronGeometry, TorusGeometry } from 'three';
import type { BufferGeometry } from 'three';
import { Drive, Kit, ball, bead, featherGeo, lerpHex, lowBall, mul, rngOf, shaded } from './bodyKit';
import type { V3 } from './bodyKit';
import type { BodyAnimState, ProcBody } from './procBodies';

/**
 * Creatures no model pack has: the marilith, the centaur, the lamia, the griffon and hippogriff, the harpy, the giant vulture, the hydra and
 * the animated flying sword. They share a few parts (a big-headed human upper body, four-legged bodies, feathered wings, jointed tails), each
 * a merged vertex-coloured mesh on its own pivot, so walking, striking, flinching and falling are plain rotations and nothing is rebuilt per frame.
 *
 * All face +z and stand on y = 0. Heights are for scale 1 (`fixedScale`): the visual's scale alone sizes them.
 */
export const BEAST_KEYS = ['proc_marilith', 'proc_centaur', 'proc_lamia', 'proc_griffon', 'proc_hippogriff', 'proc_harpy', 'proc_vulture', 'proc_hydra', 'proc_flying_sword'] as const;
export type BeastKey = (typeof BEAST_KEYS)[number];
export const isBeastKey = (k: string): k is BeastKey => (BEAST_KEYS as readonly string[]).includes(k);

export const STEEL = 0xc9d2dc;
export const GOLD = 0xe2b13c;
export const DARK = 0x1c1820;

/** One body under construction: pivots, meshes and their clean-up. */
export class Rig {
  readonly root = new Group();
  /** Everything hangs under this; the whole-body motions move it. */
  readonly inner = new Group();
  readonly mat = new MeshLambertMaterial({ vertexColors: true });
  readonly rnd: () => number;
  readonly dr = new Drive();
  private geos: BufferGeometry[] = [];

  constructor(seed: number) {
    this.rnd = rngOf(seed * 31 + 7);
    this.root.add(this.inner);
  }

  /** A seeded factor within +-`spread` of 1. */
  vary(spread: number): number {
    return 1 + (this.rnd() * 2 - 1) * spread;
  }

  pivot(parent: Group, at: V3, name = ''): Group {
    const g = new Group();
    g.position.set(...at);
    g.name = name;
    parent.add(g);
    return g;
  }

  mesh(k: Kit, parent: Group): Mesh {
    const g = k.build();
    this.geos.push(g);
    const m = new Mesh(g, this.mat);
    parent.add(m);
    return m;
  }

  finish(height: number, pose: (dr: Drive, t: number, alive: number, fall: number) => void): ProcBody {
    const animate = (s: BodyAnimState): void => {
      this.dr.update(s);
      const die = this.dr.die;
      pose(this.dr, s.time, 1 - die, 1 - (1 - die) * (1 - die));
    };
    animate({ time: 0, dt: 0.016, moving: false, anim: null, u: 0, hp: 1, dead: false, deathU: 0, flash: 0 });
    return {
      root: this.root,
      materials: [this.mat],
      height,
      fixedScale: true,
      outline: true,
      animate,
      dispose: () => {
        for (const g of this.geos) g.dispose();
        this.mat.dispose();
      },
    };
  }
}

// ---------------------------------------------------------------- human upper body

export interface TorsoSpec {
  skin: number;
  /** Chest clothing or armour. */
  top: number;
  trim: number;
  hair: number;
  /** 'none': the caller adds its own. */
  hairStyle: 'long' | 'wild' | 'helm' | 'none';
  /** Pairs of arms; lower pairs sit under the first. */
  arms: number;
  weapon?: 'sword' | 'pike' | 'claw';
  /** A pike comes with a round shield unless this is false. */
  shield?: boolean;
  /** The sword is in the right hand only. */
  oneHand?: boolean;
  eye?: number;
  horns?: boolean;
  brow?: number;
}

export interface Torso {
  base: Group;
  head: Group;
  /** Right (+x is the creature's left; index 0 is -x, the weapon hand), left, next pair... */
  arms: Group[];
}

/** A stocky chest, a large head and any number of arms, from the waist up, in the proportions of the hero models. */
export function torso(rig: Rig, parent: Group, at: V3, c: TorsoSpec): Torso {
  const base = rig.pivot(parent, at, 'torso');
  const skin = shaded(c.skin, mul(c.skin, 0.8));
  {
    const k = new Kit();
    k.add(new CylinderGeometry(0.17, 0.145, 0.28, 9), shaded(c.top, mul(c.top, 0.7)), [0, 0.15, 0], [1.08, 1, 0.8]);
    k.add(ball(), shaded(c.top, mul(c.top, 0.7)), [0, 0.28, 0], [0.19, 0.08, 0.14]);
    k.add(new CylinderGeometry(0.165, 0.175, 0.06, 9), c.trim, [0, 0.03, 0], [1, 1, 0.85]);
    k.add(new OctahedronGeometry(0.04), GOLD, [0, 0.03, 0.15]);
    k.add(new CylinderGeometry(0.06, 0.07, 0.08, 7), skin, [0, 0.35, 0]);
    k.add(new TorusGeometry(0.1, 0.016, 4, 12), c.trim, [0, 0.33, 0.01], [1.1, 1, 1], [Math.PI / 2 - 0.2, 0, 0]);
    rig.mesh(k, base);
  }

  const head = rig.pivot(base, [0, 0.37, 0], 'head');
  {
    const k = new Kit();
    const hair = shaded(c.hair, mul(c.hair, 0.7));
    k.add(ball(), skin, [0, 0.2, 0], [0.215, 0.21, 0.2]);
    for (const sx of [-1, 1]) {
      k.add(lowBall(), 0xffffff, [sx * 0.08, 0.2, 0.172], [0.042, 0.05, 0.03]);
      k.add(lowBall(), c.eye ?? DARK, [sx * 0.078, 0.197, 0.196], [0.024, 0.036, 0.016]);
      k.add(new BoxGeometry(0.095, 0.02, 0.03), c.brow ?? mul(c.hair, 0.7), [sx * 0.085, 0.27, 0.185], [1, 1, 1], [0, 0, sx * 0.28]);
      if (c.hairStyle !== 'helm') k.add(new ConeGeometry(0.035, 0.13, 5), c.skin, [sx * 0.225, 0.21, 0], [1, 1, 0.6], [0, 0, -sx * 1.05]);
      if (c.horns) k.limb([sx * 0.11, 0.37, 0.06], [sx * 0.2, 0.5, 0.03], 0.04, 0.026, 0x3a2430).add(new ConeGeometry(0.026, 0.14, 5), 0xe8d8b8, [sx * 0.2, 0.57, 0.055], [1, 1, 1], [0.35, 0, sx * 0.05]);
    }
    k.add(bead(), mul(c.skin, 0.88), [0, 0.155, 0.205], [0.022, 0.02, 0.02]);
    k.add(new BoxGeometry(0.075, 0.012, 0.02), mul(c.skin, 0.45), [0, 0.098, 0.18]);
    if (c.hairStyle === 'helm') {
      const steel = shaded(0x9aa6b2, 0x5a6470);
      k.add(ball(), steel, [0, 0.245, -0.02], [0.235, 0.2, 0.225]);
      k.add(new CylinderGeometry(0.238, 0.242, 0.045, 12), c.trim, [0, 0.29, 0.0], [1, 1, 0.98], [0.1, 0, 0]);
      k.add(new BoxGeometry(0.035, 0.13, 0.03), c.trim, [0, 0.235, 0.215]);
      for (const sx of [-1, 1]) k.add(new BoxGeometry(0.03, 0.17, 0.12), steel, [sx * 0.21, 0.13, 0.07], [1, 1, 1], [0, sx * 0.2, 0]);
      for (let i = 0; i < 5; i++) k.add(lowBall(), mul(c.hair, 1 - i * 0.05), [0, 0.47 - i * i * 0.022, 0.08 - i * 0.085], [0.035, 0.075, 0.07]);
    } else if (c.hairStyle !== 'none') {
      k.add(ball(), hair, [0, 0.25, -0.045], [0.235, 0.2, 0.2]);
      // a fringe, then locks down the back and sides
      for (const x of [-0.13, -0.05, 0.05, 0.13]) k.add(lowBall(), hair, [x, 0.345, 0.12 - Math.abs(x) * 0.3], [0.065, 0.05, 0.07]);
      const wild = c.hairStyle === 'wild';
      const n = wild ? 9 : 7;
      for (let i = 0; i < n; i++) {
        const a = Math.PI + ((i / (n - 1)) * 2 - 1) * 1.7;
        const len = (wild ? 0.3 : 0.4) * rig.vary(0.25);
        const x = Math.sin(a) * 0.19;
        const z = Math.cos(a) * 0.17 - 0.02;
        const out = wild ? 1.9 : 1.15;
        k.limb([x, 0.24, z], [x * out, 0.24 - len, z * out - 0.03], 0.075, 0.02, hair, 5, 'none');
      }
      if (wild) for (let i = 0; i < 7; i++) k.add(new ConeGeometry(0.05, 0.2 * rig.vary(0.3), 4), hair, [(i - 3) * 0.06, 0.43 - Math.abs(i - 3) * 0.03, -0.06], [1, 1, 1], [-0.45, 0, -(i - 3) * 0.28]);
    }
    rig.mesh(k, head);
  }

  const arms: Group[] = [];
  for (let p = 0; p < c.arms; p++) {
    for (const sx of [-1, 1]) {
      const arm = rig.pivot(base, [sx * (0.2 - p * 0.012), 0.265 - p * 0.085, -p * 0.03], 'arm');
      // Several pairs fan out: the first raised, the next level, the last low, so each blade stands clear.
      const spread = c.arms > 1 ? [-0.75, 0.05, 0.6][p] ?? 0 : 0;
      const elbow: V3 = [sx * (0.1 + p * 0.035), -0.115 + p * 0.02, 0.02];
      const hand: V3 = [sx * (0.13 + p * 0.06), -0.13 + p * 0.015, 0.17];
      const k = new Kit();
      k.limb([0, 0, 0], elbow, 0.062, 0.05, p === 0 ? shaded(mul(c.top, 0.9), mul(c.top, 0.6)) : skin, 6);
      k.limb(elbow, hand, 0.048, 0.042, skin, 6, 'none');
      k.add(new CylinderGeometry(0.055, 0.055, 0.05, 7), c.trim, [(elbow[0] + hand[0]) / 2, (elbow[1] + hand[1]) / 2, 0.12], [1, 1, 1], [Math.PI / 2, 0, 0]);
      k.add(lowBall(), skin, hand, [0.06, 0.055, 0.06]);
      if (c.weapon === 'sword' && (sx < 0 || !c.oneHand)) blade(k, hand, 0.5, [0.75, 0, -sx * (0.16 + p * 0.3)]);
      else if (c.weapon === 'pike' && sx < 0) {
        const up: V3 = [hand[0], hand[1] + 0.78, hand[2] + 0.32];
        k.limb([hand[0], hand[1] - 0.42, hand[2] - 0.17], up, 0.02, 0.018, 0x7a5432, 5);
        k.add(new ConeGeometry(0.05, 0.22, 4), STEEL, [up[0], up[1] + 0.09, up[2] + 0.037], [1, 1, 0.45], [0.39, 0, 0]);
      } else if (c.weapon === 'pike' && c.shield !== false) {
        k.add(new CylinderGeometry(0.17, 0.17, 0.035, 12), shaded(c.top, mul(c.top, 0.7)), [hand[0] + 0.05, hand[1], hand[2] + 0.03], [1, 1, 1], [Math.PI / 2, 0, -0.5]);
        k.add(lowBall(), c.trim, [hand[0] + 0.06, hand[1], hand[2] + 0.05], [0.05, 0.05, 0.03]);
      } else if (c.weapon === 'claw') for (const d of [-0.03, 0, 0.03]) k.add(new ConeGeometry(0.014, 0.08, 4), 0xf0e6d0, [hand[0] + d, hand[1] - 0.01, hand[2] + 0.075], [1, 1, 1], [Math.PI / 2, 0, 0]);
      const limb = rig.pivot(arm, [0, 0, 0], 'limb');
      limb.rotation.set(spread, c.arms > 1 ? sx * (0.25 + p * 0.3) : 0, 0, 'YXZ');
      rig.mesh(k, limb);
      arms.push(arm);
    }
  }
  return { base, head, arms };
}

/** A straight sword from the hand, along the local +y turned by `rot`. */
export function blade(k: Kit, hand: V3, len: number, rot: V3): void {
  // Built as pieces along +y about the hand: the kit turns each about its own centre, so the centres are placed along the turned axis.
  const dir = axisY(rot);
  const at = (d: number): V3 => [hand[0] + dir[0] * d, hand[1] + dir[1] * d, hand[2] + dir[2] * d];
  k.add(new BoxGeometry(0.055, len, 0.018), STEEL, at(0.06 + len / 2), [1, 1, 1], rot);
  k.add(new ConeGeometry(0.039, 0.1, 4), STEEL, at(0.06 + len + 0.05), [1, 1, 0.32], rot);
  k.add(new BoxGeometry(0.15, 0.03, 0.04), GOLD, at(0.055), [1, 1, 1], rot);
  k.add(bead(), GOLD, at(-0.08), [0.028, 0.028, 0.028]);
}

/** Where +y goes under the XYZ Euler rotation (the kit's order). */
function axisY([x, , z]: V3): V3 {
  return [-Math.sin(z), Math.cos(x) * Math.cos(z), Math.sin(x) * Math.cos(z)];
}

/** Look about, nod on a strike, hang when dead. */
export function poseTorso(o: Torso, dr: Drive, t: number, alive: number, fall: number, ph: number): void {
  const breath = Math.sin(t * 1.9 + ph) * 0.014 * alive;
  o.base.scale.set(1 + breath, 1 + breath, 1 + breath);
  o.base.rotation.set(0.32 * dr.atk - 0.12 * dr.cast + 0.14 * dr.wob + 0.5 * fall, Math.sin(t * 0.6 + ph) * 0.06 * alive - 0.3 * dr.atk, 0);
  o.head.rotation.set(Math.sin(t * 0.7 + ph) * 0.05 * alive - 0.2 * dr.atk - 0.25 * dr.cast + 0.45 * fall, Math.sin(t * 0.43 + ph) * 0.22 * alive, 0.1 * dr.wob);
  o.arms.forEach((a, i) => {
    const sx = i % 2 === 0 ? -1 : 1;
    const pair = i >> 1;
    // Up before the blow, down through it; each lower pair a beat behind.
    const k = Math.sin(Math.max(0, dr.atk - pair * 0.12) * Math.PI) * 0.9;
    const lead = i % 2 === 0 || o.arms.length > 2 ? 1 : 0.35;
    a.rotation.x = Math.sin(t * 1.5 + ph + i * 0.9) * 0.07 * alive + (-1.1 * k - 0.35 * dr.atk) * lead - 1.5 * dr.cast + 0.9 * fall;
    a.rotation.z = sx * (0.05 + Math.sin(t * 1.2 + i) * 0.03 * alive + 0.45 * dr.cast - 0.15 * fall);
  });
}

// ---------------------------------------------------------------- four legs

export interface LegSpec {
  at: V3;
  hind: boolean;
  kind: 'hoof' | 'paw' | 'talon' | 'scale';
  color: number;
  foot: number;
  /** Thickness multiplier. */
  girth?: number;
}

export function legOf(rig: Rig, l: LegSpec): Group {
  const g = rig.pivot(rig.inner, l.at, 'leg');
  const k = new Kit();
  const w = l.girth ?? 1;
  const h = l.at[1];
  const col = shaded(l.color, mul(l.color, 0.75));
  const back = l.hind ? -1 : 1;
  const knee: V3 = [0, -h * 0.5, 0.035 * back];
  const low: V3 = [0, -h + 0.05, l.hind ? -0.03 : 0];
  if (l.kind === 'talon') {
    k.limb([0, 0, 0], knee, 0.075 * w, 0.045 * w, col);
    k.limb(knee, low, 0.032 * w, 0.028 * w, l.foot, 6, 'none');
    for (const a of [-0.55, 0, 0.55, Math.PI]) {
      const len = a === Math.PI ? 0.07 : 0.12;
      const e: V3 = [Math.sin(a) * len, -h + 0.025, low[2] + Math.cos(a) * len];
      k.limb([0, -h + 0.05, low[2]], e, 0.026, 0.018, l.foot, 5, 'end');
      k.add(new ConeGeometry(0.018, 0.07, 4), DARK, [e[0] * 1.25, -h + 0.022, low[2] + (e[2] - low[2]) * 1.25], [1, 1, 1], [Math.PI / 2 + 0.3, 0, -a]);
    }
  } else {
    if (l.hind) k.add(ball(), col, [0, -0.02, 0], [0.1 * w, 0.14 * w, 0.13 * w]);
    k.limb([0, 0, 0], knee, 0.078 * w, 0.052 * w, col);
    k.limb(knee, low, 0.05 * w, (l.kind === 'hoof' ? 0.036 : 0.05) * w, col, 7, 'none');
    if (l.kind === 'hoof') {
      k.add(new CylinderGeometry(0.045 * w, 0.062 * w, 0.07, 7), l.foot, [0, -h + 0.035, low[2] + 0.01]);
      k.add(new CylinderGeometry(0.05 * w, 0.056 * w, 0.045, 7), mul(l.color, 1.3), [0, -h + 0.09, low[2] + 0.005]);
    } else {
      k.add(ball(), l.foot, [0, -h + 0.045, low[2] + 0.035], [0.075 * w, 0.045, 0.095 * w]);
      for (const x of [-0.035, 0, 0.035]) k.add(new ConeGeometry(0.014 * w, 0.05, 4), l.kind === 'scale' ? 0xe8dcb8 : DARK, [x * w, -h + 0.025, low[2] + 0.035 + 0.105 * w], [1, 1, 1], [Math.PI / 2, 0, 0]);
    }
  }
  rig.mesh(k, g);
  return g;
}

/** Four legs (front left, front right, hind left, hind right) striding in diagonal pairs; the front pair rears on a strike. */
export class Gait {
  phase = 0;
  constructor(private readonly legs: Group[]) {}
  pose(dr: Drive, alive: number, fall: number, rear = 0): void {
    this.phase += dr.dt * (6 + 3 * dr.move) * dr.move;
    const mv = dr.move * alive;
    this.legs.forEach((g, i) => {
      const diag = i === 0 || i === 3 ? 0 : Math.PI;
      const front = i < 2;
      g.rotation.x = Math.sin(this.phase + diag) * 0.55 * mv - (front ? rear * (i === 0 ? 1.2 : 0.8) : -rear * 0.25) + (front ? 1.1 : -0.8) * fall;
      g.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.45 * fall;
    });
  }
  /** Height of the walking bob. */
  bob(dr: Drive): number {
    return Math.abs(Math.sin(this.phase)) * 0.03 * dr.move;
  }
}

// ---------------------------------------------------------------- tails, necks, wings

/** A chain of tapering segments running along -z (tails) or +z (necks), each on the previous one's end. */
export function chain(rig: Rig, parent: Group, at: V3, n: number, seg: number, r0: number, r1: number, color: number, belly: number, dir: 1 | -1 = -1): Group[] {
  const out: Group[] = [];
  let p = parent;
  const col = shaded(color, belly);
  for (let i = 0; i < n; i++) {
    const g = rig.pivot(p, i === 0 ? at : [0, 0, dir * seg], 'seg');
    const a = r0 + ((r1 - r0) * i) / n;
    const b = r0 + ((r1 - r0) * (i + 1)) / n;
    rig.mesh(new Kit().limb([0, 0, 0], [0, 0, dir * seg], a, b, i % 2 ? col : shaded(mul(color, 0.86), belly), 8, i === n - 1 ? 'both' : 'start'), g);
    out.push(g);
    p = g;
  }
  return out;
}

interface WingSpec {
  len: number;
  /** Shoulder and covert colour, flight feathers, their tips. */
  cover: number;
  flight: number;
  tip: number;
}

/** A feathered wing spread along `sx` * x: an arm with short coverts over a row of long flight feathers. Two pivots: shoulder, and the hand that folds. */
function wing(rig: Rig, parent: Group, at: V3, sx: 1 | -1, c: WingSpec): { shoulder: Group; hand: Group } {
  const shoulder = rig.pivot(parent, at, 'wing');
  const half = c.len * 0.42;
  const hand = rig.pivot(shoulder, [sx * half, 0, 0], 'hand');
  const f = featherGeo();
  // A feather at `x` along the arm, `ang` from straight back (0) to straight out (PI / 2).
  const feather = (k: Kit, x: number, y: number, ang: number, len: number, w: number, col: number, tip: number): void => {
    k.add(f.clone(), (_x, _y, z) => (z > 0.6 ? tip : z > 0.3 ? lerpHex(col, tip, 0.25) : col), [sx * x, y, -0.01], [w, 0.014, len], [0, Math.PI - sx * ang, 0], true);
  };
  const inner = new Kit();
  inner.limb([0, 0, 0], [sx * half, 0, 0], 0.062, 0.045, c.cover, 6);
  for (let i = 0; i < 5; i++) feather(inner, (half * (i + 0.4)) / 5, -0.01, 0.1 + i * 0.04, c.len * 0.42, 0.075, c.flight, c.tip);
  for (let i = 0; i < 5; i++) feather(inner, (half * (i + 0.4)) / 5, 0.022, 0.12, c.len * 0.24, 0.07, c.cover, lerpHex(c.cover, c.flight, 0.6));
  rig.mesh(inner, shoulder);
  const outer = new Kit();
  outer.limb([0, 0, 0], [sx * c.len * 0.2, 0, 0], 0.045, 0.025, c.cover, 6);
  for (let i = 0; i < 6; i++) {
    const u = i / 5;
    feather(outer, c.len * 0.2 * u, -0.01, 0.25 + u * 1.1, c.len * (0.43 + 0.13 * u), 0.072, c.flight, c.tip);
  }
  for (let i = 0; i < 4; i++) feather(outer, (c.len * 0.2 * i) / 3, 0.02, 0.2 + i * 0.3, c.len * 0.24, 0.06, c.cover, lerpHex(c.cover, c.flight, 0.6));
  rig.mesh(outer, hand);
  f.dispose();
  return { shoulder, hand };
}

/** `lift`: how high the wing is held (radians over level); `fold`: how far the hand is folded back; `sweep`: the whole wing swept back; `hang`: the feathers turned down from flat. */
function poseWing(w: { shoulder: Group; hand: Group }, sx: 1 | -1, lift: number, fold: number, sweep: number, hang = 0): void {
  w.shoulder.rotation.set(-hang, sx * sweep, sx * lift, 'YZX');
  w.hand.rotation.set(0, sx * fold, sx * lift * 0.35);
}

export const SIDES = [1, -1] as const;

/** The eagle's head of the griffon and the hippogriff, neck base at the origin. */
function eagleHead(k: Kit, plume: number, beak: number, eye: number, ears: boolean): void {
  const col = shaded(plume, mul(plume, 0.8));
  k.limb([0, -0.1, -0.05], [0, 0.17, 0.05], 0.17, 0.12, col, 8);
  k.add(ball(), col, [0, 0.24, 0.08], [0.15, 0.145, 0.17]);
  // a ragged ruff of neck feathers
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    k.add(new ConeGeometry(0.055, 0.17, 4), mul(plume, i % 2 ? 0.9 : 0.78), [Math.sin(a) * 0.14, -0.02, Math.cos(a) * 0.13 - 0.01], [1, 1, 0.5], [Math.PI - Math.cos(a) * 0.35, 0, Math.sin(a) * 0.35]);
  }
  k.limb([0, 0.235, 0.2], [0, 0.22, 0.31], 0.07, 0.045, beak, 6);
  k.add(new ConeGeometry(0.043, 0.12, 6), mul(beak, 0.8), [0, 0.17, 0.335], [1, 1, 1], [Math.PI - 0.15, 0, 0]);
  for (const sx of SIDES) {
    k.add(ball(), eye, [sx * 0.105, 0.275, 0.17], [0.035, 0.04, 0.035]);
    k.add(bead(), DARK, [sx * 0.12, 0.275, 0.195], [0.02, 0.024, 0.02]);
    k.add(new BoxGeometry(0.05, 0.022, 0.12), mul(plume, 0.7), [sx * 0.105, 0.32, 0.17], [1, 1, 1], [0.25, sx * 0.35, -sx * 0.25]);
    if (ears) k.add(new ConeGeometry(0.045, 0.17, 4), mul(plume, 0.75), [sx * 0.085, 0.41, 0.0], [1, 1, 0.6], [-0.45, 0, -sx * 0.25]);
  }
}

// ---------------------------------------------------------------- the creatures

function buildMarilith(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const scale = tint ?? 0x8e2433;
  const belly = lerpHex(scale, 0xf0c090, 0.6);
  // The snake half: up from the coil to the waist, then a tail curling round behind.
  const k = new Kit();
  const col = shaded(scale, mul(scale, 0.6));
  const path: V3[] = [[0, 0.13, -0.16], [0, 0.15, 0.02], [0, 0.3, 0.09], [0, 0.46, 0.05], [0, 0.6, 0]];
  const radius = [0.15, 0.165, 0.16, 0.145, 0.135];
  for (let i = 0; i < 4; i++) k.limb(path[i]!, path[i + 1]!, radius[i]!, radius[i + 1]!, col, 9);
  // belly plates up the front
  for (let i = 0; i < 6; i++) {
    const u = i / 5;
    k.add(new CylinderGeometry(0.09, 0.1, 0.05, 8), mul(belly, 0.85 + 0.05 * (i % 2) * 3), [0, 0.2 + u * 0.36, 0.165 - Math.max(0, u - 0.3) * 0.1], [1, 1, 0.8], [-0.1 + u * 0.3, 0, 0]);
  }
  rig.mesh(k, rig.inner);
  const curl = 0.5 * rig.vary(0.12);
  const tail = chain(rig, rig.inner, [0, 0.13, -0.16], 10, 0.14, 0.15, 0.02, scale, belly);
  const body = torso(rig, rig.inner, [0, 0.58, 0], { skin: 0xc4584a, top: 0x3a2030, trim: GOLD, hair: 0x2a1420, hairStyle: 'long', arms: 3, weapon: 'sword', eye: 0xffb020, horns: true });
  const ph = rig.rnd() * 6;
  return rig.finish(1.3, (dr, t, alive, fall) => {
    rig.inner.position.set(Math.sin(t * 5) * 0.03 * dr.move, -0.1 * fall, 0.22 * dr.atk - 0.08 * dr.hit * alive);
    rig.inner.rotation.set(0.08 * dr.atk, Math.sin(t * 5) * 0.1 * dr.move, 1.1 * fall);
    tail.forEach((g, i) => {
      g.rotation.y = (i === 0 ? 0.55 : curl) + Math.sin(t * (1.1 + 3.5 * dr.move) - i * 0.6 + ph) * (0.05 + 0.09 * dr.move) * alive;
      g.rotation.x = i === 1 ? -0.09 : i > 1 ? 0 : -0.04;
      if (i === 9) g.rotation.x = 0.5 + Math.sin(t * 2.3 + ph) * 0.2 * alive;
    });
    poseTorso(body, dr, t, alive, fall * 0.4, ph);
  });
}

/** The four-legged half of the centaur and the lamia with a person where its neck would be. */
function buildTaur(seed: number, kind: 'centaur' | 'lamia', tint?: number): ProcBody {
  const rig = new Rig(seed);
  const horse = kind === 'centaur';
  const coat = tint ?? (horse ? 0x8a5530 : 0xd9a24e);
  const light = horse ? mul(coat, 0.62) : lerpHex(coat, 0xfff0d0, 0.5);
  const h = horse ? 0.5 : 0.38;
  const fur = shaded(coat, light);
  const k = new Kit();
  k.add(ball(), fur, [0, h + 0.06, -0.16], [0.2, 0.19, 0.42 * rig.vary(0.04)]);
  k.add(ball(), fur, [0, h + 0.08, 0.12], [0.2, 0.21, 0.2]);
  k.add(ball(), fur, [0, h + 0.08, -0.42], [0.205, 0.2, 0.2]);
  if (horse) {
    // saddle cloth and strap
    k.add(new CylinderGeometry(0.205, 0.205, 0.26, 12, 1, true, -1.35, 2.7), 0x3f6b3c, [0, h + 0.065, -0.12], [1.02, 1, 1.02], [Math.PI / 2, Math.PI, 0]);
    k.add(new TorusGeometry(0.208, 0.014, 4, 16), GOLD, [0, h + 0.065, 0.01]);
    k.add(new TorusGeometry(0.208, 0.014, 4, 16), GOLD, [0, h + 0.065, -0.25]);
  }
  rig.mesh(k, rig.inner);
  const legs = ([[0.12, 0.2, false], [-0.12, 0.2, false], [0.13, -0.44, true], [-0.13, -0.44, true]] as const).map(([x, z, hind]) =>
    legOf(rig, { at: [x, h, z], hind, kind: horse ? 'hoof' : 'paw', color: coat, foot: horse ? 0x2c241e : light }),
  );
  const tail = chain(rig, rig.inner, [0, h + 0.14, -0.58], 4, 0.11, horse ? 0.045 : 0.035, horse ? 0.05 : 0.022, horse ? 0x2e2018 : coat, horse ? 0x2e2018 : light);
  const tuft = new Kit();
  if (horse) for (let i = 0; i < 4; i++) tuft.limb([0, 0, 0], [(i - 1.5) * 0.035, -0.02, -0.17], 0.045, 0.012, 0x2e2018, 5);
  else tuft.add(ball(), 0x5a3418, [0, 0, -0.14], [0.05, 0.05, 0.08]);
  rig.mesh(tuft, tail[3]!);
  const person: TorsoSpec = horse
    ? { skin: 0xd79a6c, top: 0x4a7a44, trim: 0xb08838, hair: 0xa83428, hairStyle: 'helm', arms: 1, weapon: 'pike' }
    : { skin: 0xc98a5c, top: 0x7a2f6a, trim: GOLD, hair: 0x241820, hairStyle: 'long', arms: 1, weapon: 'claw', eye: 0x3a9a50 };
  const body = torso(rig, rig.inner, [0, h + 0.12, 0.2], person);
  const gait = new Gait(legs);
  const ph = rig.rnd() * 6;
  return rig.finish(horse ? 1.42 : 1.3, (dr, t, alive, fall) => {
    const rear = dr.atk * 0.5;
    rig.inner.position.set(0, gait.bob(dr) * alive - (h - 0.16) * fall + rear * 0.1, 0.24 * dr.atk - 0.08 * dr.hit * alive);
    rig.inner.rotation.set(-0.3 * rear + 0.05 * dr.wob, 0, 0.35 * fall);
    gait.pose(dr, alive, fall, rear);
    tail.forEach((g, i) => {
      g.rotation.x = (horse ? [-0.75, -0.45, -0.1, 0.05] : [0.5, 0.45, 0.35, 0.1])[i]! * (1 - 0.6 * fall) + 0.2 * dr.move * (i === 0 ? 1 : 0);
      g.rotation.y = Math.sin(t * 1.7 - i * 0.8 + ph) * 0.16 * alive;
    });
    poseTorso(body, dr, t, alive, fall, ph);
  });
}

function buildGriffon(seed: number, hippo: boolean, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const coat = tint ?? (hippo ? 0x8c7258 : 0xc98a3c);
  const light = lerpHex(coat, 0xfff0d0, 0.45);
  const plume = hippo ? 0xcfc6b4 : 0xf2e6cc;
  const h = 0.46;
  const k = new Kit();
  const fur = shaded(coat, light);
  k.add(ball(), fur, [0, h + 0.05, -0.1], [0.19, 0.185, 0.4 * rig.vary(0.04)]);
  k.add(ball(), fur, [0, h + 0.05, -0.34], [0.2, 0.2, 0.2]);
  k.add(ball(), shaded(lerpHex(coat, plume, 0.45), plume), [0, h + 0.09, 0.17], [0.21, 0.23, 0.21]);
  rig.mesh(k, rig.inner);
  const legs = ([[0.13, 0.22, false], [-0.13, 0.22, false], [0.135, -0.36, true], [-0.135, -0.36, true]] as const).map(([x, z, hind]) =>
    legOf(rig, { at: [x, h, z], hind, kind: hind ? (hippo ? 'hoof' : 'paw') : 'talon', color: hind ? coat : lerpHex(coat, plume, 0.35), foot: hind ? (hippo ? 0x2c241e : light) : 0xe0a02c }),
  );
  const head = rig.pivot(rig.inner, [0, h + 0.22, 0.28], 'head');
  const hk = new Kit();
  eagleHead(hk, plume, 0xe8a828, 0xffc83a, !hippo);
  rig.mesh(hk, head);
  const tail = chain(rig, rig.inner, [0, h + 0.12, -0.5], 4, 0.12, 0.036, 0.024, hippo ? 0x4a3828 : coat, light);
  const tuft = new Kit().add(ball(), hippo ? 0x4a3828 : 0x6a3c18, [0, 0, -0.15], [0.055, 0.055, 0.1]);
  rig.mesh(tuft, tail[3]!);
  const spec: WingSpec = { len: 0.92 * rig.vary(0.05), cover: hippo ? 0xa89880 : 0xd89c48, flight: hippo ? 0xd8cfbe : 0xf0dcb0, tip: hippo ? 0x5a4c40 : 0x7a4a20 };
  const wings = SIDES.map((sx) => wing(rig, rig.inner, [sx * 0.13, h + 0.22, 0.12], sx, spec));
  const gait = new Gait(legs);
  const ph = rig.rnd() * 6;
  return rig.finish(1.2, (dr, t, alive, fall) => {
    const rear = dr.atk * 0.7;
    rig.inner.position.set(0, gait.bob(dr) * alive - (h - 0.15) * fall + rear * 0.12, 0.28 * dr.atk - 0.08 * dr.hit * alive);
    rig.inner.rotation.set(-0.3 * rear + 0.05 * dr.wob, 0, 0.5 * fall);
    gait.pose(dr, alive, fall, rear);
    head.rotation.set(Math.sin(t * 0.8 + ph) * 0.05 * alive + 0.55 * dr.atk - 0.3 * dr.cast + 0.6 * fall, Math.sin(t * 0.5 + ph) * 0.3 * alive * (1 - dr.atk), 0.15 * dr.wob);
    // Half-open and swept back at rest; beating on the move and when it strikes.
    const beat = Math.sin(t * 9) * (0.3 * dr.move + 0.4 * dr.atk) * alive + Math.sin(t * 1.3 + ph) * 0.04;
    SIDES.forEach((sx, i) => poseWing(wings[i]!, sx, 0.75 + beat + 0.35 * dr.cast - 0.7 * fall, 0.55 - 0.45 * dr.atk, 0.75 - 0.4 * dr.atk - 0.25 * dr.move));
    tail.forEach((g, i) => {
      g.rotation.x = [-0.35, 0.2, 0.4, 0.35][i]! * (1 - fall);
      g.rotation.y = Math.sin(t * 1.7 - i * 0.8 + ph) * 0.18 * alive;
    });
  });
}

/** A woman's upper body on a bird's legs, with wings for arms. */
function buildHarpy(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const plume = tint ?? 0x7a5a94;
  const h = 0.34;
  const k = new Kit();
  const col = shaded(plume, mul(plume, 0.7));
  k.add(ball(), col, [0, h + 0.05, -0.03], [0.17, 0.15, 0.18]);
  // feathered skirt and a tail fan
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    k.add(new ConeGeometry(0.065, 0.2 * rig.vary(0.2), 4), mul(plume, i % 2 ? 0.82 : 1.05), [Math.sin(a) * 0.13, h - 0.03, Math.cos(a) * 0.13 - 0.03], [1, 1, 0.5], [Math.PI - Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4]);
  }
  for (const a of [-0.45, -0.15, 0.15, 0.45]) k.add(featherGeo(), (_x, _y, z) => (z > 0.6 ? 0x2e2238 : plume), [0, h + 0.04, -0.13], [0.07, 0.016, 0.36], [0.35, Math.PI + a, 0], true);
  rig.mesh(k, rig.inner);
  const legs = SIDES.map((sx) => legOf(rig, { at: [sx * 0.09, h, 0], hind: false, kind: 'talon', color: plume, foot: 0xd8a040 }));
  const body = torso(rig, rig.inner, [0, h + 0.1, 0], { skin: 0xd8ac98, top: plume, trim: 0x4a3560, hair: 0x32283e, hairStyle: 'wild', arms: 0, eye: 0xd03050 });
  const spec: WingSpec = { len: 0.85 * rig.vary(0.06), cover: plume, flight: lerpHex(plume, 0xe8dcf0, 0.45), tip: 0x3a2a4a };
  const wings = SIDES.map((sx) => wing(rig, body.base, [sx * 0.17, 0.26, 0], sx, spec));
  const ph = rig.rnd() * 6;
  let phase = 0;
  return rig.finish(1.2, (dr, t, alive, fall) => {
    // It hops and flutters rather than walks: off the ground while it moves or strikes.
    const air = Math.min(1, dr.move + dr.atk * 0.8 + dr.cast * 0.4) * alive;
    phase += dr.dt * (4 + 8 * air);
    rig.inner.position.set(0, 0.16 * air + Math.sin(phase) * 0.03 * air - 0.22 * fall, 0.28 * dr.atk - 0.08 * dr.hit * alive);
    rig.inner.rotation.set(0.25 * dr.move - 0.25 * dr.atk + 0.06 * dr.wob - 1.15 * fall, 0, 0);
    legs.forEach((g, i) => (g.rotation.x = 0.35 * dr.move - (1.2 + 0.2 * i) * dr.atk + Math.sin(t * 1.4 + i * 2) * 0.04 * alive));
    poseTorso(body, dr, t, alive, fall * 0.2, ph);
    const beat = Math.sin(phase) * (0.1 + 0.5 * air);
    SIDES.forEach((sx, i) => poseWing(wings[i]!, sx, 0.1 + 0.25 * air + beat * alive + 0.9 * dr.cast + 0.2 * fall, 0.3 - 0.3 * air, 0.3 - 0.25 * air, 1.15 - 0.75 * air));
  });
}

function buildVulture(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const plume = tint ?? 0x4a382e;
  const skin = 0xd88878;
  const h = 0.36;
  const k = new Kit();
  const col = shaded(plume, mul(plume, 0.7));
  k.add(ball(), col, [0, h + 0.17, -0.03], [0.22, 0.24, 0.33], [-0.55, 0, 0]);
  for (const a of [-0.4, -0.13, 0.13, 0.4]) k.add(featherGeo(), (_x, _y, z) => (z > 0.6 ? DARK : mul(plume, 0.85)), [0, h + 0.05, -0.22], [0.075, 0.018, 0.34], [0.25, Math.PI + a, 0], true);
  // the pale ruff round the bare neck
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2;
    k.add(lowBall(), i % 2 ? 0xe8dcc4 : 0xcdbfa6, [Math.sin(a) * 0.12, h + 0.36 + Math.cos(a) * -0.03, 0.15 + Math.cos(a) * 0.09], [0.06, 0.055, 0.06]);
  }
  rig.mesh(k, rig.inner);
  const neck = rig.pivot(rig.inner, [0, h + 0.36, 0.16], 'neck');
  const nk = new Kit();
  const sk = shaded(skin, mul(skin, 0.8));
  nk.limb([0, 0, 0], [0, 0.09, 0.12], 0.075, 0.062, sk).limb([0, 0.09, 0.12], [0, 0.25, 0.16], 0.062, 0.058, sk);
  nk.add(ball(), sk, [0, 0.3, 0.19], [0.105, 0.1, 0.125]);
  nk.limb([0, 0.29, 0.28], [0, 0.275, 0.39], 0.055, 0.038, 0xe6d3a4, 6);
  nk.add(new ConeGeometry(0.037, 0.13, 6), 0x5a4636, [0, 0.215, 0.41], [1, 1, 1], [Math.PI - 0.1, 0, 0]);
  for (const sx of SIDES) {
    nk.add(ball(), 0xffd060, [sx * 0.075, 0.325, 0.26], [0.028, 0.03, 0.028]);
    nk.add(bead(), DARK, [sx * 0.086, 0.325, 0.281], [0.016, 0.018, 0.016]);
    nk.add(new BoxGeometry(0.045, 0.018, 0.09), mul(skin, 0.6), [sx * 0.075, 0.36, 0.255], [1, 1, 1], [0.3, 0, -sx * 0.3]);
  }
  for (let i = 0; i < 4; i++) nk.add(new ConeGeometry(0.016, 0.09, 3), mul(plume, 0.8), [(i - 1.5) * 0.03, 0.41, 0.13], [1, 1, 1], [-0.6, 0, -(i - 1.5) * 0.3]);
  rig.mesh(nk, neck);
  const legs = SIDES.map((sx) => legOf(rig, { at: [sx * 0.11, h, 0.0], hind: false, kind: 'talon', color: mul(plume, 0.9), foot: 0x9a8a78, girth: 1.1 }));
  const spec: WingSpec = { len: 1.0 * rig.vary(0.05), cover: plume, flight: mul(plume, 0.62), tip: 0x15110f };
  const wings = SIDES.map((sx) => wing(rig, rig.inner, [sx * 0.17, h + 0.3, 0.05], sx, spec));
  const ph = rig.rnd() * 6;
  let phase = 0;
  return rig.finish(1.05, (dr, t, alive, fall) => {
    const air = Math.min(1, dr.move + dr.atk * 0.8) * alive;
    phase += dr.dt * (1.5 + 8.5 * air);
    rig.inner.position.set(0, 0.2 * air + Math.sin(phase) * 0.035 * air - 0.26 * fall, 0.3 * dr.atk - 0.08 * dr.hit * alive);
    rig.inner.rotation.set(0.3 * dr.move + 0.05 * dr.wob, 0, 0.75 * fall);
    neck.rotation.set(Math.sin(t * 0.9 + ph) * 0.08 * alive + 0.8 * dr.atk - 0.25 * dr.move + 1.0 * fall, Math.sin(t * 0.6 + ph) * 0.4 * alive * (1 - air), 0.15 * dr.wob);
    legs.forEach((g, i) => (g.rotation.x = 0.6 * dr.move - (0.9 + 0.2 * i) * dr.atk));
    // Hunched with the wings drawn in when it stands; wide open in the air.
    SIDES.forEach((sx, i) => poseWing(wings[i]!, sx, -0.05 + 0.3 * air + Math.sin(phase) * (0.04 + 0.5 * air) + 0.25 * fall, 0.75 * (1 - air), 0.95 * (1 - air) + 0.05, 0.75 - 0.45 * air));
  });
}

const HYDRA_HEADS = 5;

function buildHydra(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const hide = tint ?? 0x3f8a4c;
  const belly = lerpHex(hide, 0xf0e4a0, 0.6);
  const h = 0.3;
  const k = new Kit();
  const col = shaded(hide, belly);
  k.add(ball(), col, [0, h + 0.1, -0.1], [0.29, 0.25, 0.42]);
  k.add(ball(), col, [0, h + 0.14, 0.16], [0.28, 0.26, 0.24]);
  for (let i = 0; i < 6; i++) k.add(new ConeGeometry(0.05, 0.13, 4), mul(hide, 0.55), [0, h + 0.36 - Math.abs(i - 2) * 0.022, 0.12 - i * 0.11], [0.5, 1, 1], [-0.35, 0, 0]);
  rig.mesh(k, rig.inner);
  const legs = ([[0.22, 0.18, false], [-0.22, 0.18, false], [0.22, -0.32, true], [-0.22, -0.32, true]] as const).map(([x, z, hind]) => legOf(rig, { at: [x, h, z], hind, kind: 'scale', color: mul(hide, 0.9), foot: mul(hide, 0.75), girth: 1.35 }));
  const tail = chain(rig, rig.inner, [0, h + 0.08, -0.44], 5, 0.15, 0.13, 0.02, hide, belly);
  // Five necks fanned from the shoulders: the middle one tallest, the outer ones low and wide.
  const necks = Array.from({ length: HYDRA_HEADS }, (_, i) => {
    const side = i - (HYDRA_HEADS - 1) / 2;
    const segs = chain(rig, rig.inner, [side * 0.1, h + 0.24 - Math.abs(side) * 0.035, 0.24 - Math.abs(side) * 0.03], 3, 0.19 * rig.vary(0.12) * (1 - Math.abs(side) * 0.05), 0.09, 0.062, hide, belly, 1);
    const seg = segs[2]!;
    const head = rig.pivot(seg, [0, 0, segs[1]!.position.z], 'head');
    const hk = new Kit();
    hk.add(ball(), col, [0, 0.015, 0.05], [0.095, 0.08, 0.11]);
    hk.add(lowBall(), col, [0, 0.0, 0.16], [0.068, 0.045, 0.1]);
    hk.add(bead(), 0xb03040, [0, -0.038, 0.13], [0.055, 0.02, 0.09]);
    hk.add(lowBall(), shaded(mul(hide, 0.85), belly), [0, -0.07, 0.12], [0.06, 0.026, 0.1], [0.22, 0, 0]);
    for (const sx of SIDES) {
      hk.add(lowBall(), 0xffd23a, [sx * 0.062, 0.062, 0.09], [0.028, 0.03, 0.028]);
      hk.add(bead(), DARK, [sx * 0.07, 0.064, 0.112], [0.011, 0.022, 0.012]);
      hk.add(new ConeGeometry(0.012, 0.05, 4), 0xfff4d8, [sx * 0.035, -0.04, 0.22], [1, 1, 1], [Math.PI, 0, 0]);
      hk.add(new ConeGeometry(0.026, 0.12, 4), mul(hide, 0.55), [sx * 0.055, 0.08, -0.03], [1, 1, 1], [-1.0, 0, -sx * 0.3]);
    }
    rig.mesh(hk, head);
    return { side, segs, head, ph: rig.rnd() * 6 };
  });
  const gait = new Gait(legs);
  const ph = rig.rnd() * 6;
  return rig.finish(1.15, (dr, t, alive, fall) => {
    rig.inner.position.set(0, gait.bob(dr) * alive - (h - 0.17) * fall, 0.2 * dr.atk - 0.06 * dr.hit * alive);
    rig.inner.rotation.set(0.04 * dr.wob, 0, 0.22 * fall);
    gait.pose(dr, alive, fall);
    for (const n of necks) {
      // An S: up out of the shoulders, then over, the head level. The heads weave out of step and strike one after another.
      const w = Math.sin(t * 1.3 + n.ph) * alive;
      const w2 = Math.sin(t * 1.0 + n.ph * 1.7) * alive;
      const bite = Math.sin(Math.min(1, dr.atk * (1 + Math.abs(n.side) * 0.25)) * Math.PI * 0.5) * (0.75 + 0.25 * Math.cos(n.ph));
      const up = 1.2 - Math.abs(n.side) * 0.2;
      n.segs[0]!.rotation.set(-up * (1 - fall) + 0.07 * w + 0.75 * bite + 0.15 * fall + 0.12 * dr.wob, n.side * 0.42 + 0.08 * w2, 0, 'YXZ');
      n.segs[1]!.rotation.set(0.1 + 0.12 * w2 - 0.3 * bite - 0.2 * dr.cast, n.side * 0.05 + 0.12 * w, 0);
      n.segs[2]!.rotation.set((0.62 - 0.1 * w - 0.25 * bite) * (1 - fall), -n.side * 0.12 - 0.1 * w2, 0);
      n.head.rotation.set((0.5 - Math.abs(n.side) * 0.16 + 0.12 * w - 0.15 * bite) * (1 - fall), -n.side * 0.12 + 0.18 * w2, 0);
    }
    tail.forEach((g, i) => {
      g.rotation.x = [-0.42, 0.12, 0.2, 0.18, 0.12][i]! * (1 - 0.4 * fall);
      g.rotation.y = Math.sin(t * (1.2 + dr.move) - i * 0.7 + ph) * 0.17 * alive;
    });
  });
}

/** A longsword with nobody holding it: point down at rest, turning; it levels to fly and spins into the blow. */
function buildFlyingSword(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const steel = tint ?? STEEL;
  const len = 0.62 * rig.vary(0.08);
  const sword = rig.pivot(rig.inner, [0, 0.62, 0], 'sword');
  const k = new Kit();
  // Two bevelled halves meet at the ridge: an octagonal prism squashed flat.
  k.add(new CylinderGeometry(0.075, 0.09, len, 4), (x) => mul(steel, x > 0 ? 1.05 : 0.8), [0, 0.1 + len / 2, 0], [1, 1, 0.28]);
  k.add(new ConeGeometry(0.075, 0.19, 4), (x) => mul(steel, x > 0 ? 1.05 : 0.8), [0, 0.1 + len + 0.095, 0], [1, 1, 0.28]);
  // glowing runes down the blade show the magic that moves it
  for (let i = 0; i < 4; i++) for (const z of SIDES) k.add(new OctahedronGeometry(1), 0x7ff0ff, [0, 0.2 + (i * len) / 4.6, z * 0.022], [0.018, 0.035, 0.008]);
  k.limb([-0.17, 0.085, 0], [0.17, 0.085, 0], 0.03, 0.03, GOLD, 6);
  for (const sx of SIDES) k.add(lowBall(), GOLD, [sx * 0.185, 0.095, 0], [0.042, 0.042, 0.042]);
  k.add(new OctahedronGeometry(0.045), 0x40c8e8, [0, 0.085, 0.02]);
  k.add(new CylinderGeometry(0.028, 0.032, 0.17, 7), 0x5a3a26, [0, -0.02, 0]);
  for (const y of [-0.07, -0.03, 0.01]) k.add(new TorusGeometry(0.031, 0.007, 4, 8), 0x2e1c12, [0, y, 0], [1, 1, 1], [Math.PI / 2, 0, 0]);
  k.add(ball(), GOLD, [0, -0.13, 0], [0.045, 0.045, 0.045]);
  rig.mesh(k, sword);
  const ph = rig.rnd() * 6;
  return rig.finish(1.2, (dr, t, alive, fall) => {
    rig.inner.position.set(0, (Math.sin(t * 2.1 + ph) * 0.05 * alive - 0.58 * fall) + 0.05 * dr.cast, 0.35 * dr.atk - 0.1 * dr.hit * alive);
    // Upright and tilted at the ready; the blow chops forward and through; dead, it lies flat.
    sword.rotation.set((0.3 + 0.7 * dr.move + 1.5 * dr.atk) * alive + 1.57 * fall, 0, 0, 'YXZ');
    rig.inner.rotation.set(0, Math.sin(t * 0.9 + ph) * 0.5 * alive * (1 - dr.move) * (1 - dr.atk), Math.sin(t * 1.4 + ph) * 0.12 * alive + 0.4 * dr.wob);
  });
}

export function buildBeast(key: BeastKey, seed: number, tint?: number): ProcBody {
  switch (key) {
    case 'proc_marilith':
      return buildMarilith(seed, tint);
    case 'proc_centaur':
      return buildTaur(seed, 'centaur', tint);
    case 'proc_lamia':
      return buildTaur(seed, 'lamia', tint);
    case 'proc_griffon':
      return buildGriffon(seed, false, tint);
    case 'proc_hippogriff':
      return buildGriffon(seed, true, tint);
    case 'proc_harpy':
      return buildHarpy(seed, tint);
    case 'proc_vulture':
      return buildVulture(seed, tint);
    case 'proc_hydra':
      return buildHydra(seed, tint);
    case 'proc_flying_sword':
      return buildFlyingSword(seed, tint);
  }
}

import { BoxGeometry, ConeGeometry, CylinderGeometry, Group, OctahedronGeometry, TorusGeometry } from 'three';
import { DARK, GOLD, Gait, Rig, SIDES, chain, legOf, poseTorso, torso } from './beastBodies';
import type { LegSpec } from './beastBodies';
import { Drive, Kit, ball, bead, featherGeo, lerpHex, lowBall, mul, shaded } from './bodyKit';
import type { V3 } from './bodyKit';
import type { ProcBody } from './procBodies';

/**
 * The second family of code-built creatures: the five were-creatures and the owlbear (one hunched two-legged beast with different heads), the
 * ettercap, the mummy, the drider, the satyr, the djinni and the treant. Same rules as beastBodies.ts, whose parts they share: +z forward,
 * feet on y = 0, sized by the visual's scale alone. Heads and dress follow the monsters' portraits.
 */
export const WILD_KEYS = [
  'proc_werewolf', 'proc_wererat', 'proc_wereboar', 'proc_weretiger', 'proc_werebear', 'proc_owlbear',
  'proc_ettercap', 'proc_mummy', 'proc_drider', 'proc_satyr', 'proc_djinni', 'proc_treant',
] as const;
export type WildKey = (typeof WILD_KEYS)[number];
export const isWildKey = (k: string): k is WildKey => (WILD_KEYS as readonly string[]).includes(k);

const IVORY = 0xf0e6d0;

/** An eye with a dark pupil, looking forward and a little out. */
function eyeAt(k: Kit, at: V3, r: number, color: number, slit = false): void {
  const sx = Math.sign(at[0]);
  k.add(lowBall(), color, at, [r, r * 1.1, r * 0.8]);
  k.add(bead(), DARK, [at[0] + sx * r * 0.2, at[1], at[2] + r * 0.62], [r * (slit ? 0.25 : 0.48), r * 0.7, r * 0.4]);
}

// ---------------------------------------------------------------- the hunched two-legged beast

export interface BruteSpec {
  coat: number;
  light: number;
  /** Hip height, thickness and forward lean. */
  h: number;
  girth: number;
  lean: number;
  foot: LegSpec['kind'];
  footColor: number;
  /** Chest depth against the belly: a wolf is all chest, an ettercap all belly. */
  chest: number;
  belly: number;
  arm: number;
  claw: number;
  /** Torn trousers. */
  trousers?: number;
}

export interface Brute {
  trunk: Group;
  head: Group;
  arms: Group[];
  legs: Group[];
}

export function brute(rig: Rig, s: BruteSpec): Brute {
  const coat = shaded(s.coat, mul(s.coat, 0.7));
  const g = s.girth;
  const legs = SIDES.map((sx) => legOf(rig, { at: [sx * 0.115 * g, s.h, -0.02], hind: true, kind: s.foot, color: s.coat, foot: s.footColor, girth: 1.05 * g }));
  if (s.trousers !== undefined)
    for (const leg of legs) {
      const k = new Kit();
      k.add(new CylinderGeometry(0.115 * g, 0.105 * g, s.h * 0.5, 8), shaded(s.trousers, mul(s.trousers, 0.7)), [0, -s.h * 0.19, -0.02], [1, 1, 1.15]);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        k.add(new ConeGeometry(0.04 * g, 0.08 * rig.vary(0.4), 3), s.trousers, [Math.sin(a) * 0.09 * g, -s.h * 0.46, Math.cos(a) * 0.1 * g - 0.02], [1, 1, 0.5], [Math.PI, a, 0]);
      }
      rig.mesh(k, leg);
    }
  const trunk = rig.pivot(rig.inner, [0, s.h, 0], 'trunk');
  const k = new Kit();
  k.add(ball(), s.trousers === undefined ? coat : s.trousers, [0, 0.0, 0], [0.18 * g, 0.13, 0.15 * g]);
  k.add(ball(), shaded(s.coat, s.light), [0, 0.13, 0.02 + (s.belly - 1) * 0.08], [0.17 * g * s.belly, 0.17 * s.belly, 0.155 * g * s.belly]);
  k.add(ball(), coat, [0, 0.3, 0], [0.225 * g * s.chest, 0.17, 0.18 * g * s.chest]);
  k.add(ball(), s.light, [0, 0.24, 0.075 * g * s.chest], [0.14 * g * s.chest, 0.15, 0.12 * g * s.chest]);
  rig.mesh(k, trunk);
  const arms = [-1, 1].map((sx) => {
    const arm = rig.pivot(trunk, [sx * 0.215 * g * s.chest, 0.34, 0], 'arm');
    const a = new Kit();
    const elbow: V3 = [sx * 0.11, -0.17 * s.arm, -0.02];
    const hand: V3 = [sx * 0.11, -0.31 * s.arm, 0.15];
    a.limb([0, 0, 0], elbow, 0.09 * g, 0.062 * g, coat);
    a.limb(elbow, hand, 0.066 * g, 0.056 * g, coat, 7, 'none');
    a.add(ball(), coat, hand, [0.075 * g, 0.06 * g, 0.075 * g]);
    for (const d of [-0.045, 0, 0.045]) a.add(new ConeGeometry(0.017, 0.1, 4), s.claw, [hand[0] + d * g, hand[1] - 0.02, hand[2] + 0.095 * g], [1, 1, 1], [Math.PI / 2 + 0.35, 0, 0]);
    rig.mesh(a, arm);
    return arm;
  });
  const head = rig.pivot(trunk, [0, 0.45, 0.08], 'head');
  return { trunk, head, arms, legs };
}

/** Sway, stride, rake with both claws, sag and topple. */
export function poseBrute(rig: Rig, b: Brute, s: BruteSpec, gait: { phase: number }, dr: Drive, t: number, alive: number, fall: number, ph: number): void {
  gait.phase += dr.dt * (6 + 3 * dr.move) * dr.move;
  const mv = dr.move * alive;
  const swing = Math.sin(gait.phase);
  rig.inner.position.set(0, Math.abs(swing) * 0.035 * mv - 0.12 * dr.atk * alive * s.h - (s.h - 0.15) * fall, 0.3 * dr.atk - 0.08 * dr.hit * alive);
  rig.inner.rotation.set(1.15 * fall, 0, 0.05 * swing * mv + 0.05 * dr.wob);
  b.legs.forEach((g, i) => g.rotation.set((i ? -1 : 1) * swing * 0.6 * mv - (i ? -0.45 : 0.35) * dr.atk - 0.5 * fall, 0, 0));
  const breath = 1 + Math.sin(t * 1.8 + ph) * 0.014 * alive;
  b.trunk.scale.setScalar(breath);
  b.trunk.rotation.set(s.lean + 0.12 * dr.move + 0.3 * dr.atk - 0.35 * dr.cast + 0.12 * dr.wob, Math.sin(t * 0.7 + ph) * 0.05 * alive + 0.1 * swing * mv, 0);
  // The head keeps level whatever the back does.
  b.head.rotation.set(-s.lean * 0.8 - 0.1 * dr.move - 0.05 * dr.atk - 0.3 * dr.cast + Math.sin(t * 0.9 + ph) * 0.04 * alive + 0.3 * fall, Math.sin(t * 0.5 + ph) * 0.25 * alive * (1 - dr.atk), 0.1 * dr.wob);
  b.arms.forEach((a, i) => {
    const sx = i ? 1 : -1;
    const k = Math.sin(Math.min(1, dr.atk * (i ? 0.85 : 1)) * Math.PI);
    a.rotation.set(-s.lean * 0.6 - sx * swing * 0.45 * mv - 1.5 * k - 0.5 * dr.atk - 1.7 * dr.cast + Math.sin(t * 1.4 + ph + i) * 0.05 * alive - 0.8 * fall, 0, sx * (0.12 + 0.5 * k + 0.35 * dr.cast));
  });
}

// ---------------------------------------------------------------- were-creatures

type Were = 'wolf' | 'rat' | 'boar' | 'tiger' | 'bear';

const WERE: Record<Were, BruteSpec & { shirt: number; eye: number }> = {
  wolf: { coat: 0x7a6250, light: 0xc9b494, h: 0.4, girth: 1, lean: 0.32, foot: 'paw', footColor: 0x5a4638, chest: 1.08, belly: 0.86, arm: 1.12, claw: IVORY, trousers: 0x4a5468, shirt: 0xe4d8bc, eye: 0xffc030 },
  rat: { coat: 0x8a7668, light: 0xc8b4a0, h: 0.34, girth: 0.86, lean: 0.45, foot: 'paw', footColor: 0xd8a090, chest: 0.92, belly: 1.02, arm: 1.0, claw: 0xf0d8c8, trousers: 0x5a4a30, shirt: 0x6a7a48, eye: 0xff4030 },
  boar: { coat: 0x6a4632, light: 0xa07c5c, h: 0.34, girth: 1.12, lean: 0.3, foot: 'hoof', footColor: 0x2a201a, chest: 1.12, belly: 1.12, arm: 1.0, claw: 0x3a2c22, trousers: 0x6a3a2c, shirt: 0x8a5a34, eye: 0xffa030 },
  tiger: { coat: 0xe8862a, light: 0xfff0d8, h: 0.42, girth: 1.02, lean: 0.24, foot: 'paw', footColor: 0xfff0d8, chest: 1.08, belly: 0.88, arm: 1.12, claw: IVORY, trousers: 0x3c4c3a, shirt: 0x9a3030, eye: 0x9ae050 },
  bear: { coat: 0x7a5030, light: 0xb08a5c, h: 0.36, girth: 1.25, lean: 0.2, foot: 'paw', footColor: 0x5a3820, chest: 1.12, belly: 1.15, arm: 1.12, claw: IVORY, trousers: 0x40506a, shirt: 0x4c7048, eye: 0xffd060 },
};

/** Head at the neck's end, skull centred a little above and ahead of the origin. */
function wereHead(k: Kit, kind: Were, rig: Rig, s: (typeof WERE)[Were]): void {
  const col = shaded(s.coat, s.light);
  const dark = mul(s.coat, 0.6);
  const r = { wolf: 0.165, rat: 0.145, boar: 0.18, tiger: 0.185, bear: 0.2 }[kind];
  k.add(ball(), col, [0, 0.11, 0.06], [r * 1.05, r, r]);
  // [snout length, base radius, tip radius, drop]
  const [len, r0, r1, drop] = ({ wolf: [0.21, 0.095, 0.055, 0.02], rat: [0.23, 0.09, 0.028, 0.04], boar: [0.19, 0.12, 0.088, 0.05], tiger: [0.12, 0.115, 0.09, 0.02], bear: [0.15, 0.105, 0.075, 0.02] } as const)[kind];
  const z0 = 0.06 + r * 0.7;
  const tip: V3 = [0, 0.075 - drop, z0 + len];
  const snout = kind === 'rat' || kind === 'boar' ? s.coat : s.light;
  k.limb([0, 0.08, z0], tip, r0, r1, shaded(snout, s.light));
  k.add(ball(), shaded(mul(s.light, 0.9), mul(s.light, 0.7)), [0, 0.0 - drop * 0.5, z0 + len * 0.42], [r0 * 0.8, 0.035, len * 0.62], [0.18, 0, 0]);
  if (kind === 'boar') {
    k.add(new CylinderGeometry(0.095, 0.095, 0.04, 10), 0xc88878, [0, tip[1], tip[2] + 0.07], [1, 1, 0.85], [Math.PI / 2, 0, 0]);
    for (const sx of SIDES) {
      k.add(bead(), DARK, [sx * 0.035, tip[1], tip[2] + 0.092], [0.016, 0.024, 0.01]);
      k.limb([sx * 0.085, 0.0, z0 + 0.11], [sx * 0.15, 0.03, z0 + 0.17], 0.03, 0.024, IVORY, 5);
      k.add(new ConeGeometry(0.025, 0.12, 5), IVORY, [sx * 0.16, 0.09, z0 + 0.175], [1, 1, 1], [0.1, 0, -sx * 0.15]);
    }
    for (let i = 0; i < 7; i++) k.add(new ConeGeometry(0.035, 0.16 * rig.vary(0.2), 4), dark, [0, 0.29 - i * i * 0.006, 0.15 - i * 0.06], [0.6, 1, 1], [-0.4 - i * 0.08, 0, 0]);
  } else {
    k.add(lowBall(), kind === 'rat' ? 0xe09088 : DARK, [0, tip[1] + r1 * 0.5, tip[2] + r1 * 0.7], [0.035, 0.026, 0.028]);
    const gap = kind === 'rat' ? 0.012 : r1 * 0.62;
    for (const sx of SIDES) k.add(new ConeGeometry(0.014, kind === 'tiger' ? 0.09 : 0.06, 4), 0xfffaf0, [sx * gap, tip[1] - r1 * 0.75, tip[2] + r1 * 0.35], [1, 1, 1], [Math.PI, 0, 0]);
  }
  for (const sx of SIDES) {
    eyeAt(k, [sx * r * 0.52, 0.155, 0.06 + r * 0.8], 0.034, s.eye, kind === 'tiger');
    k.add(new BoxGeometry(0.085, 0.024, 0.04), dark, [sx * r * 0.5, 0.2, 0.07 + r * 0.8], [1, 1, 1], [0.1, sx * 0.2, sx * 0.35]);
    if (kind === 'wolf') {
      k.add(new ConeGeometry(0.062, 0.2, 4), s.coat, [sx * 0.105, 0.31, 0.02], [1, 1, 0.6], [-0.12, 0, -sx * 0.22]);
      k.add(new ConeGeometry(0.036, 0.13, 4), 0x4a342a, [sx * 0.104, 0.295, 0.047], [1, 1, 0.4], [-0.12, 0, -sx * 0.22]);
      // cheek ruff
      for (const d of [0, 1]) k.add(new ConeGeometry(0.055, 0.15, 4), d ? s.coat : s.light, [sx * (0.15 + d * 0.01), 0.05 - d * 0.03, 0.06 - d * 0.07], [1, 1, 0.6], [0, 0, Math.PI + sx * 0.5]);
    } else {
      const er = { rat: 0.1, boar: 0.06, tiger: 0.06, bear: 0.07 }[kind];
      const ey = kind === 'rat' ? 0.27 : kind === 'boar' ? 0.25 : 0.275;
      const ex = kind === 'boar' ? 0.16 : 0.13;
      k.add(lowBall(), s.coat, [sx * ex, ey, 0.0], [er, er, er * 0.45]);
      k.add(lowBall(), kind === 'rat' ? 0xe0a098 : mul(s.light, 0.8), [sx * ex, ey, er * 0.28], [er * 0.68, er * 0.68, er * 0.3]);
    }
    if (kind === 'tiger') {
      k.add(ball(), s.light, [sx * 0.15, 0.06, 0.09], [0.06, 0.075, 0.07]);
      for (const i of [0, 1, 2]) k.add(new BoxGeometry(0.02, 0.022, 0.12), DARK, [sx * (0.188 - i * 0.008), 0.07 + i * 0.05, 0.03 - i * 0.012], [1, 1, 1], [0.15, -sx * 0.15, 0]);
    }
    if (kind === 'rat') for (const i of [-1, 0, 1]) k.add(new BoxGeometry(0.13, 0.006, 0.006), 0xe8dcd0, [sx * 0.085, tip[1] + 0.01 + i * 0.014, tip[2] - 0.02], [1, 1, 1], [0, sx * 0.4, sx * i * 0.25]);
  }
  if (kind === 'tiger') for (const [y, z, w] of [[0.262, 0.17, 0.1], [0.292, 0.09, 0.15], [0.294, 0.01, 0.17]] as const) k.add(new BoxGeometry(w, 0.02, 0.026), DARK, [0, y, z], [1, 1, 1], [0.35 - z * 2, 0, 0]);
}

function buildWere(seed: number, kind: Were, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const s = { ...WERE[kind], ...(tint !== undefined ? { coat: tint } : {}) };
  const b = brute(rig, s);
  const k = new Kit();
  // A torn, open shirt over the back and shoulders.
  const g = s.girth * s.chest;
  const shirt = shaded(s.shirt, mul(s.shirt, 0.75));
  k.add(new CylinderGeometry(0.225 * g, 0.2 * g, 0.24, 10, 1, true, 0.75, Math.PI * 2 - 1.5), shirt, [0, 0.235, 0], [1.03, 1, 0.86]);
  for (let i = 0; i < 9; i++) {
    const a = 0.8 + (i / 8) * (Math.PI * 2 - 1.6);
    k.add(new ConeGeometry(0.06, 0.12 * rig.vary(0.5), 3), s.shirt, [Math.sin(a) * 0.205 * g, 0.075, Math.cos(a) * 0.17 * g], [1, 1, 0.35], [Math.PI, a, 0]);
  }
  for (const sx of SIDES) k.add(ball(), shirt, [sx * 0.2 * g, 0.34, 0], [0.1 * g, 0.085, 0.11 * g]);
  // The mane between the shoulders.
  for (let i = 0; i < 9; i++) {
    const a = Math.PI + (i / 8 - 0.5) * 3.6;
    k.add(new ConeGeometry(0.065, 0.2 * rig.vary(0.25), 4), mul(s.coat, i % 2 ? 0.7 : 0.88), [Math.sin(a) * 0.14 * g, 0.43, Math.cos(a) * 0.11 + 0.03], [1, 1, 0.55], [Math.PI * 0.86 * -Math.cos(a) * -1, 0, Math.sin(a) * -1.9]);
  }
  k.limb([0, 0.36, 0.02], [0, 0.49, 0.1], 0.13 * s.girth, 0.11 * s.girth, shaded(s.coat, s.light));
  rig.mesh(k, b.trunk);
  if (kind === 'tiger')
    for (const arm of b.arms) {
      const bars = new Kit();
      const sx = arm.position.x < 0 ? -1 : 1;
      for (const u of [0.35, 0.65, 0.95]) bars.add(new TorusGeometry(0.076 - u * 0.012, 0.012, 4, 9), DARK, [sx * 0.11 * u, -0.19 * u, -0.02 * u], [1, 1, 1], [Math.PI / 2, sx * 0.5, 0]);
      rig.mesh(bars, arm);
    }
  const hk = new Kit();
  wereHead(hk, kind, rig, s);
  rig.mesh(hk, b.head);
  const [n, seg, r0, r1] = ({ wolf: [4, 0.12, 0.05, 0.06], rat: [6, 0.115, 0.032, 0.01], boar: [2, 0.08, 0.025, 0.014], tiger: [5, 0.125, 0.042, 0.032], bear: [1, 0.07, 0.07, 0.05] } as const)[kind];
  const tcol = kind === 'rat' ? 0xd89a90 : s.coat;
  const tail = chain(rig, rig.inner, [0, s.h + 0.02, -0.13 * s.girth], n, seg, r0, r1, tcol, kind === 'rat' ? tcol : s.light);
  if (kind === 'wolf') rig.mesh(new Kit().add(ball(), shaded(s.coat, s.light), [0, 0, -0.1], [0.075, 0.07, 0.15]), tail[3]!);
  if (kind === 'tiger') for (const g2 of tail) rig.mesh(new Kit().add(new TorusGeometry(0.04, 0.012, 4, 8), DARK, [0, 0, -0.06]), g2);
  const gait = { phase: 0 };
  const ph = rig.rnd() * 6;
  return rig.finish(1.15, (dr, t, alive, fall) => {
    poseBrute(rig, b, s, gait, dr, t, alive, fall, ph);
    tail.forEach((g2, i) => {
      g2.rotation.x = i === 0 ? -0.75 - 0.45 * fall : (i < 2 ? 0.2 : 0.35) * (1 - 0.7 * fall);
      g2.rotation.y = Math.sin(t * 1.8 - i * 0.8 + ph) * 0.2 * alive;
    });
  });
}

/** A bear with an owl's head, feathered to the elbows. */
function buildOwlbear(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const coat = tint ?? 0x7a5636;
  const pale = 0xe8d4a8;
  const s: BruteSpec = { coat, light: lerpHex(coat, pale, 0.6), h: 0.34, girth: 1.3, lean: 0.24, foot: 'paw', footColor: mul(coat, 0.75), chest: 1.12, belly: 1.15, arm: 1.12, claw: 0x2a2420 };
  const b = brute(rig, s);
  const k = new Kit();
  // Rows of breast feathers, then a cape of darker ones over the shoulders.
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 5; i++) {
      const a = (i - 2) * 0.34 + (row % 2 ? 0.15 : 0);
      k.add(new ConeGeometry(0.06, 0.15, 4), row % 2 ? lerpHex(coat, pale, 0.6) : pale, [Math.sin(a) * (0.27 + row * 0.02), 0.36 - row * 0.1, Math.cos(a) * (0.235 + row * 0.05)], [1.25, 1.2, 0.5], [Math.PI + 0.1, 0, Math.sin(a) * 0.4]);
    }
  for (let i = 0; i < 11; i++) {
    const a = Math.PI + (i / 10 - 0.5) * 4.0;
    k.add(new ConeGeometry(0.085, 0.27 * rig.vary(0.2), 4), mul(coat, i % 2 ? 0.68 : 0.9), [Math.sin(a) * 0.23, 0.36, Math.cos(a) * 0.19], [1, 1, 0.45], [Math.PI + Math.cos(a) * -0.45, 0, Math.sin(a) * 0.45]);
  }
  rig.mesh(k, b.trunk);
  const hk = new Kit();
  const plume = shaded(mul(coat, 1.05), mul(coat, 0.8));
  hk.add(ball(), plume, [0, 0.12, 0.04], [0.25, 0.225, 0.21]);
  for (const sx of SIDES) {
    // face discs: a pale plate, a dark rim, a great round eye
    hk.add(new CylinderGeometry(0.118, 0.13, 0.05, 12), mul(coat, 0.5), [sx * 0.095, 0.14, 0.2], [1, 1, 1], [Math.PI / 2, 0, -sx * 0.3]);
    hk.add(new CylinderGeometry(0.1, 0.112, 0.05, 12), pale, [sx * 0.097, 0.14, 0.212], [1, 1, 1], [Math.PI / 2, 0, -sx * 0.3]);
    hk.add(ball(), 0xffb020, [sx * 0.097, 0.145, 0.232], [0.062, 0.062, 0.03]);
    hk.add(lowBall(), DARK, [sx * 0.099, 0.145, 0.257], [0.032, 0.034, 0.014]);
    hk.add(new BoxGeometry(0.17, 0.035, 0.05), mul(coat, 0.55), [sx * 0.1, 0.235, 0.215], [1, 1, 1], [0, sx * 0.2, sx * 0.42]);
    hk.add(new ConeGeometry(0.06, 0.22, 4), mul(coat, 0.7), [sx * 0.17, 0.35, 0.07], [1, 1, 0.6], [-0.15, 0, -sx * 0.42]);
  }
  hk.add(new ConeGeometry(0.05, 0.16, 5), 0x3a3028, [0, 0.07, 0.27], [1, 1, 0.85], [Math.PI - 0.25, 0, 0]);
  rig.mesh(hk, b.head);
  const gait = { phase: 0 };
  const ph = rig.rnd() * 6;
  return rig.finish(1.15, (dr, t, alive, fall) => {
    poseBrute(rig, b, s, gait, dr, t, alive, fall, ph);
    // The owl's sudden turns of the head.
    b.head.rotation.y = Math.tanh(Math.sin(t * 0.7 + ph) * 5) * 0.5 * alive * (1 - dr.atk) * (1 - dr.move);
  });
}

/** Three-jointed spider leg: out and up to the knee, down to the point. Pivots at the hip. */
function spiderLeg(rig: Rig, parent: Group, at: V3, sx: number, fwd: number, reach: number, lift: number, drop: number, color: number, r: number): Group {
  const g = rig.pivot(parent, at, 'spiderleg');
  const k = new Kit();
  const knee: V3 = [sx * reach * 0.45, lift, fwd * 0.4];
  const foot: V3 = [sx * reach, -drop, fwd];
  const mid: V3 = [knee[0] + (foot[0] - knee[0]) * 0.55, knee[1] + (foot[1] - knee[1]) * 0.42, knee[2] + (foot[2] - knee[2]) * 0.55];
  const col = shaded(color, mul(color, 0.7));
  k.limb([0, 0, 0], knee, r * 0.9, r, col, 6, 'end');
  k.limb(knee, mid, r * 0.85, r * 0.65, mul(color, 1.25), 6, 'none');
  k.limb(mid, foot, r * 0.6, r * 0.12, col, 5, 'none');
  rig.mesh(k, g);
  return g;
}

/** A pot-bellied green ogre of a spider: fangs, a cluster of eyes, and four spider legs growing from its back. */
function buildEttercap(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const coat = tint ?? 0x7e9450;
  const paunch = 1.32 * rig.vary(0.05);
  const s: BruteSpec = { coat, light: lerpHex(coat, 0xe4e0a0, 0.45), h: 0.32, girth: 1.02, lean: 0.36, foot: 'scale', footColor: mul(coat, 0.8), chest: 0.94, belly: paunch, arm: 1.2, claw: 0x2c2620 };
  const b = brute(rig, s);
  const hk = new Kit();
  const col = shaded(coat, mul(coat, 0.75));
  hk.add(ball(), col, [0, 0.1, 0.07], [0.175, 0.165, 0.165]);
  hk.add(ball(), shaded(coat, s.light), [0, 0.03, 0.17], [0.115, 0.07, 0.085]);
  for (const sx of SIDES) {
    eyeAt(hk, [sx * 0.068, 0.14, 0.205], 0.04, 0xd02838);
    hk.add(lowBall(), 0xd02838, [sx * 0.128, 0.175, 0.16], [0.024, 0.024, 0.02]);
    hk.add(lowBall(), 0xd02838, [sx * 0.045, 0.21, 0.19], [0.02, 0.02, 0.018]);
    hk.add(new ConeGeometry(0.05, 0.22, 4), coat, [sx * 0.24, 0.13, 0.02], [1, 1, 0.5], [0, 0, -sx * 1.2]);
    // mandibles curling in
    hk.limb([sx * 0.075, 0.0, 0.22], [sx * 0.095, -0.06, 0.28], 0.032, 0.024, 0x4a3424, 5);
    hk.add(new ConeGeometry(0.023, 0.1, 5), 0x2c1c14, [sx * 0.068, -0.115, 0.29], [1, 1, 1], [Math.PI, 0, -sx * 0.5]);
  }
  rig.mesh(hk, b.head);
  const back = [0, 1].flatMap((row) => SIDES.map((sx) => ({ sx, row, g: spiderLeg(rig, b.trunk, [sx * 0.1, 0.32 - row * 0.12, -0.13], sx, 0.12 - row * 0.3, 0.62 - row * 0.06, 0.34 - row * 0.12, 0.2 + row * 0.12, 0x4c4430, 0.036) })));
  const gait = { phase: 0 };
  const ph = rig.rnd() * 6;
  return rig.finish(1.1, (dr, t, alive, fall) => {
    poseBrute(rig, b, s, gait, dr, t, alive, fall, ph);
    for (const l of back) l.g.rotation.set(-0.5 * dr.atk - 0.3 * dr.cast, l.sx * (-0.15 * dr.atk + Math.sin(t * 2.2 + l.row * 1.7 + l.sx + ph) * 0.1 * alive), l.sx * (0.1 + 0.3 * dr.cast - 0.5 * fall + Math.sin(t * 1.6 + l.row * 2 + ph) * 0.07 * alive));
  });
}

// ---------------------------------------------------------------- the mummy

/** Bandage turns along a limb: short bands, each off true and in a slightly different linen, over a dark gap. */
function wrapLimb(k: Kit, rig: Rig, a: V3, b: V3, ra: number, rb: number, n: number, linen: number, sides = 8): void {
  k.limb(a, b, ra * 0.93, rb * 0.93, mul(linen, 0.38), sides);
  for (let i = 0; i < n; i++) {
    const u0 = i / n;
    const u1 = (i + 0.86) / n;
    const tilt = (i % 2 ? 1 : -1) * 0.022;
    const p = (u: number, d: number): V3 => [a[0] + (b[0] - a[0]) * u + d, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u + d * 0.5];
    const r = (u: number): number => ra + (rb - ra) * u;
    k.limb(p(u0, tilt), p(u1, -tilt), r(u0) * 1.03, r(u1) * 1.03, mul(linen, [1, 0.86, 0.95][i % 3]! * rig.vary(0.04)), sides, 'none');
  }
}

function buildMummy(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const linen = tint ?? 0xd8c598;
  const h = 0.42;
  const strip = (k: Kit, at: V3, length: number, lean: number): void => {
    const len = length * rig.vary(0.3);
    k.add(new BoxGeometry(0.05, len, 0.012), mul(linen, 0.9), [at[0], at[1] - len / 2, at[2]], [1, 1, 1], [0, 0, lean]);
  };
  const legs = SIDES.map((sx) => {
    const g = rig.pivot(rig.inner, [sx * 0.095, h, 0], 'leg');
    const k = new Kit();
    wrapLimb(k, rig, [0, 0, 0], [sx * 0.015, -h + 0.07, 0], 0.09, 0.07, 6, linen);
    k.add(ball(), mul(linen, 0.85), [sx * 0.015, -h + 0.05, 0.04], [0.075, 0.05, 0.11]);
    if (sx > 0) strip(k, [0.05, -0.2, 0.07], 0.17, 0.15);
    rig.mesh(k, g);
    return g;
  });
  const trunk = rig.pivot(rig.inner, [0, h, 0], 'trunk');
  const k = new Kit();
  wrapLimb(k, rig, [0, 0, 0], [0, 0.32, 0], 0.155, 0.195, 6, linen, 10);
  k.add(ball(), linen, [0, 0.33, 0], [0.21, 0.07, 0.15]);
  for (const sx of SIDES) k.add(new BoxGeometry(0.06, 0.42, 0.02), mul(linen, 1.05), [0, 0.18, 0.187], [1, 1, 1], [0.05, 0, sx * 0.65]);
  // a tarnished collar and scarab from the tomb
  k.add(new TorusGeometry(0.15, 0.022, 4, 14), 0xb08a34, [0, 0.35, 0.02], [1.1, 1, 1], [Math.PI / 2 - 0.25, 0, 0]);
  k.add(lowBall(), 0x2f8a8a, [0, 0.315, 0.175], [0.035, 0.045, 0.02]);
  strip(k, [-0.12, 0.02, 0.13], 0.24, -0.1);
  strip(k, [0.13, 0.0, -0.1], 0.28, 0.12);
  rig.mesh(k, trunk);
  const head = rig.pivot(trunk, [0, 0.38, 0], 'head');
  const hk = new Kit();
  hk.add(ball(), 0x2a2018, [0, 0.19, 0.0], [0.19, 0.2, 0.18]);
  for (let i = 0; i < 7; i++) {
    // Bands round the skull, leaving a slot at the eyes.
    const y = 0.035 + i * 0.052;
    if (i === 3) continue;
    const r = Math.sqrt(Math.max(0.02, 1 - ((y - 0.19) / 0.215) ** 2));
    hk.add(new CylinderGeometry(0.208 * r * (y > 0.19 ? 0.93 : 1), 0.208 * r * (y > 0.19 ? 1 : 0.93), 0.056, 11), mul(linen, [1, 0.87, 0.95][i % 3]!), [0, y, 0], [1, 1, 0.95], [(i % 2 ? 1 : -1) * 0.07, 0, (i % 2 ? 1 : -1) * 0.1]);
  }
  hk.add(ball(), linen, [0, 0.375, -0.005], [0.115, 0.04, 0.11]);
  hk.add(new CylinderGeometry(0.202, 0.206, 0.052, 11, 1, true, 0.6, Math.PI * 2 - 1.75), mul(linen, 0.9), [0, 0.195, 0], [1, 1, 0.97], [0, 0, 0.12]);
  for (const sx of SIDES) {
    hk.add(lowBall(), 0xffb030, [sx * 0.075, 0.195, 0.163], [0.034, 0.028, 0.022]);
    hk.add(bead(), 0xfff2a0, [sx * 0.075, 0.195, 0.182], [0.015, 0.015, 0.01]);
  }
  hk.add(new BoxGeometry(0.055, 0.24, 0.02), mul(linen, 1.04), [0.055, 0.29, 0.155], [1, 1, 1], [-0.55, 0, 0.75]);
  strip(hk, [-0.16, 0.12, -0.08], 0.24, -0.2);
  rig.mesh(hk, head);
  const arms = [-1, 1].map((sx) => {
    const g = rig.pivot(trunk, [sx * 0.21, 0.31, 0], 'arm');
    const ak = new Kit();
    wrapLimb(ak, rig, [0, 0, 0], [sx * 0.03, -0.32, 0], 0.07, 0.052, 6, linen, 7);
    ak.add(ball(), 0x5a4632, [sx * 0.03, -0.365, 0], [0.055, 0.06, 0.05]);
    for (const d of [-0.03, 0, 0.03]) ak.limb([sx * 0.03 + d, -0.39, 0], [sx * 0.03 + d * 1.3, -0.45, 0.01], 0.016, 0.01, 0x5a4632, 4, 'end');
    // a loose end trailing from the wrist: hangs down once the arm is raised forward
    ak.add(new BoxGeometry(0.045, 0.012, 0.22), mul(linen, 0.92), [sx * 0.04, -0.29, -0.14], [1, 1, 1], [0.1, sx * 0.12, 0]);
    rig.mesh(ak, g);
    return g;
  });
  const ph = rig.rnd() * 6;
  let phase = 0;
  return rig.finish(1.2, (dr, t, alive, fall) => {
    phase += dr.dt * 6.5 * dr.move;
    const st = Math.sin(phase) * dr.move * alive;
    rig.inner.position.set(0, -(h - 0.12) * fall, 0.25 * dr.atk - 0.08 * dr.hit * alive);
    // The lurch: the whole figure rocks from foot to foot.
    rig.inner.rotation.set(-1.25 * fall, 0, st * 0.13 + Math.sin(t * 0.9 + ph) * 0.03 * alive);
    legs.forEach((g, i) => (g.rotation.x = (i ? -1 : 1) * st * 0.45 + (i ? 0.2 : -0.1) * dr.atk));
    trunk.rotation.set(0.1 + 0.3 * dr.atk - 0.15 * dr.cast + 0.12 * dr.wob, st * 0.1, 0);
    head.rotation.set(-0.05 + 0.1 * dr.atk - 0.2 * dr.cast, Math.sin(t * 0.5 + ph) * 0.15 * alive, Math.sin(t * 0.8 + ph) * 0.09 * alive);
    arms.forEach((g, i) => {
      const sx = i ? 1 : -1;
      const strike = Math.sin(dr.atk * Math.PI) * (i ? 0.4 : 1);
      g.rotation.set((-1.35 + (i ? 0.18 : 0) + Math.sin(t * 1.1 + ph + i * 1.3) * 0.08 - 0.9 * strike) * alive - 0.2 * fall, 0, sx * (0.08 + 0.25 * dr.cast + 0.5 * fall));
    });
  });
}

// ---------------------------------------------------------------- the drider

function buildDrider(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const shell = tint ?? 0x3a3a48;
  const h = 0.36;
  const k = new Kit();
  const col = shaded(shell, mul(shell, 0.6));
  k.add(ball(), col, [0, h, 0.08], [0.2, 0.15, 0.24]);
  k.add(ball(), col, [0, h + 0.02, -0.14], [0.09, 0.08, 0.1]);
  rig.mesh(k, rig.inner);
  const abdomen = rig.pivot(rig.inner, [0, h + 0.03, -0.18], 'abdomen');
  const ak = new Kit();
  ak.add(ball(), col, [0, 0.09, -0.26], [0.27 * rig.vary(0.05), 0.24, 0.32]);
  for (const [y, z, r] of [[0.32, -0.16, 0.055], [0.335, -0.27, 0.075], [0.29, -0.4, 0.055]] as const) ak.add(lowBall(), 0xb03a8c, [0, y, z], [r, 0.02, r * 0.9], [z * 1.5 + 0.38, 0, 0]);
  for (const sx of SIDES) ak.add(new ConeGeometry(0.03, 0.1, 5), mul(shell, 1.4), [sx * 0.04, 0.06, -0.6], [1, 1, 1], [-Math.PI / 2, 0, 0]);
  rig.mesh(ak, abdomen);
  const legs = SIDES.flatMap((sx) => [0.46, 0.16, -0.14, -0.44].map((fwd, i) => ({ sx, i, g: spiderLeg(rig, rig.inner, [sx * 0.15, h, 0.2 - i * 0.09], sx, fwd, 0.62 - (i === 0 || i === 3 ? 0.1 : 0), 0.24, h - 0.01, mul(shell, 1.15), 0.042) })));
  const body = torso(rig, rig.inner, [0, h + 0.08, 0.16], { skin: 0x7c7c92, top: 0x2c2c3a, trim: 0x8a4a86, hair: 0xe4e4ec, hairStyle: 'long', arms: 1, weapon: 'sword', oneHand: true, eye: 0xd03048, brow: 0xc8c8d4 });
  const ph = rig.rnd() * 6;
  let phase = 0;
  return rig.finish(1.25, (dr, t, alive, fall) => {
    phase += dr.dt * 12 * dr.move;
    rig.inner.position.set(0, Math.sin(phase * 2) * 0.012 * dr.move - 0.2 * fall + 0.06 * dr.atk, 0.26 * dr.atk - 0.08 * dr.hit * alive);
    rig.inner.rotation.set(-0.16 * dr.atk + 0.05 * dr.wob, 0, 0.12 * fall);
    abdomen.rotation.set(0.12 + Math.sin(t * 1.5 + ph) * 0.05 * alive + 0.25 * dr.cast, Math.sin(t * 0.8 + ph) * 0.07 * alive, 0);
    for (const l of legs) {
      // Alternate feet swing together, as spiders walk; the front pair stabs.
      const s = Math.sin(phase + ((l.i + (l.sx > 0 ? 1 : 0)) % 2) * Math.PI) * dr.move * alive;
      const stab = l.i === 0 ? dr.atk : 0;
      l.g.rotation.set(-0.75 * stab, l.sx * s * 0.28, l.sx * (Math.max(0, Math.cos(phase + ((l.i + (l.sx > 0 ? 1 : 0)) % 2) * Math.PI)) * 0.16 * dr.move * alive + 0.02 * Math.sin(t * 1.3 + l.i + ph) * alive + 0.6 * fall + 0.35 * stab));
    }
    poseTorso(body, dr, t, alive, fall, ph);
  });
}

// ---------------------------------------------------------------- the satyr

function buildSatyr(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const fur = tint ?? 0x6e4a2e;
  const skin = 0xd09a6c;
  const h = 0.42;
  const k = new Kit();
  const col = shaded(fur, mul(fur, 0.7));
  k.add(ball(), col, [0, h + 0.03, -0.01], [0.175, 0.13, 0.155]);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    k.add(new ConeGeometry(0.055, 0.13 * rig.vary(0.25), 4), mul(fur, i % 2 ? 0.8 : 1.08), [Math.sin(a) * 0.14, h - 0.03, Math.cos(a) * 0.13], [1, 1, 0.5], [Math.PI - Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3]);
  }
  k.add(new ConeGeometry(0.05, 0.17, 5), col, [0, h + 0.1, -0.18], [1, 1, 0.7], [-0.8, 0, 0]);
  rig.mesh(k, rig.inner);
  const legs = SIDES.map((sx) => legOf(rig, { at: [sx * 0.1, h, 0], hind: true, kind: 'hoof', color: fur, foot: 0x2a201a, girth: 1.15 }));
  const body = torso(rig, rig.inner, [0, h + 0.09, 0], { skin, top: 0xa03c28, trim: 0xd8b060, hair: 0x5a3420, hairStyle: 'none', arms: 1 });
  // An open vest: bare chest showing down the front.
  rig.mesh(new Kit().add(ball(), shaded(skin, mul(skin, 0.85)), [0, 0.2, 0.075], [0.085, 0.15, 0.078]), body.base);
  const hk = new Kit();
  const hair = shaded(0x5a3420, 0x3a2014);
  hk.add(ball(), hair, [0, 0.27, -0.045], [0.225, 0.175, 0.195]);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const front = Math.cos(a) > 0.3;
    hk.add(lowBall(), mul(0x5a3420, rig.vary(0.15)), [Math.sin(a) * 0.19, front ? 0.35 : 0.26, Math.cos(a) * 0.16 - 0.02], [0.062, 0.062, 0.062]);
  }
  for (const sx of SIDES) {
    // Ram's horns: up from the brow, back, and round beside the ears.
    const pts: V3[] = [[0.1, 0.4, 0.06], [0.17, 0.49, 0.01], [0.24, 0.48, -0.07], [0.28, 0.4, -0.09], [0.29, 0.32, -0.04]];
    for (let i = 0; i < 4; i++) {
      const a = pts[i]!;
      const b2 = pts[i + 1]!;
      hk.limb([sx * a[0], a[1], a[2]], [sx * b2[0], b2[1], b2[2]], 0.046 - i * 0.009, 0.037 - i * 0.009, i % 2 ? 0xc8b088 : 0xa88c64, 6);
    }
    hk.add(ball(), hair, [sx * 0.13, 0.1, 0.12], [0.06, 0.08, 0.06]);
    hk.limb([sx * 0.0, 0.125, 0.2], [sx * 0.075, 0.115, 0.185], 0.022, 0.012, 0x4a2a18, 5);
  }
  hk.add(new ConeGeometry(0.075, 0.17, 6), hair, [0, 0.0, 0.15], [1, 1, 0.7], [Math.PI - 0.15, 0, 0]);
  rig.mesh(hk, body.head);
  // Panpipes in the left hand.
  const pipes = new Kit();
  for (let i = 0; i < 5; i++) pipes.add(new CylinderGeometry(0.018, 0.018, 0.2 - i * 0.025, 6), i % 2 ? 0xd8b068 : 0xc09448, [0.08 + i * 0.034, -0.06 + i * 0.012, 0.225]);
  pipes.add(new BoxGeometry(0.185, 0.025, 0.045), 0x7a3a24, [0.148, -0.05, 0.225]);
  rig.mesh(pipes, body.arms[1]!);
  const ph = rig.rnd() * 6;
  let phase = 0;
  return rig.finish(1.2, (dr, t, alive, fall) => {
    phase += dr.dt * 9 * dr.move;
    const st = Math.sin(phase) * dr.move * alive;
    // A light, bobbing step; the blow is a kick.
    rig.inner.position.set(0, (Math.abs(Math.sin(phase)) * 0.07 * dr.move + Math.abs(Math.sin(t * 2.4 + ph)) * 0.015 + 0.08 * dr.atk) * alive - (h - 0.13) * fall, 0.26 * dr.atk - 0.08 * dr.hit * alive);
    rig.inner.rotation.set(-0.35 * dr.atk - 1.2 * fall, 0, 0.05 * dr.wob);
    legs.forEach((g, i) => (g.rotation.x = (i ? -1 : 1) * st * 0.6 - (i ? 0.15 : 1.5) * dr.atk));
    poseTorso(body, dr, t, alive, fall * 0.2, ph);
    // The pipes come up to the lips for the mocking tune.
    body.arms[1]!.rotation.set(-0.25 - 0.95 * dr.cast, 0, -0.1 - 0.45 * dr.cast);
  });
}

// ---------------------------------------------------------------- the djinni

function buildDjinni(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const air = tint ?? 0x8fb8dc;
  const cloud = 0xe6eef6;
  // The whirlwind: stacked turns, wide at the waist and at the dust it raises, spinning at different speeds.
  const turns = [[0.52, 0.17], [0.42, 0.2], [0.32, 0.175], [0.23, 0.14], [0.14, 0.105], [0.06, 0.075]].map(([y, r], i) => {
    const g = rig.pivot(rig.inner, [0, y!, 0], 'turn');
    const k = new Kit();
    k.add(new CylinderGeometry(r!, r! * 0.8, 0.12, 11), shaded(lerpHex(air, cloud, i / 7), mul(air, 0.75)), [0, 0, 0], [1, 1, 1], [0.1, 0, 0.12]);
    // streaks of cloud flung off the turn
    for (let j = 0; j < 3; j++) {
      const a = (j / 3) * Math.PI * 2 + i;
      k.add(ball(), j ? cloud : lerpHex(air, cloud, 0.5), [Math.sin(a) * r! * 0.93, 0.02, Math.cos(a) * r! * 0.93], [r! * 0.55, 0.036, r! * 0.24], [0, a, 0.1]);
    }
    rig.mesh(k, g);
    return g;
  });
  const dust = rig.pivot(rig.inner, [0, 0.05, 0], 'dust');
  const dk = new Kit();
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const r = 0.2 * rig.vary(0.25);
    dk.add(lowBall(), i % 2 ? cloud : lerpHex(air, cloud, 0.6), [Math.sin(a) * r, 0.0, Math.cos(a) * r], [0.09, 0.05, 0.07], [0, a, 0]);
  }
  rig.mesh(dk, dust);
  const body = torso(rig, rig.inner, [0, 0.58, 0], { skin: air, top: lerpHex(air, 0x3868a8, 0.35), trim: GOLD, hair: cloud, hairStyle: 'none', arms: 1, weapon: 'sword', oneHand: true, eye: 0x2a6ae0, brow: cloud });
  const hk = new Kit();
  for (let i = 0; i < 15; i++) {
    // A thunderhead for hair, heaped highest at the crown.
    const a = i * 2.4;
    const u = i / 15;
    const r = 0.21 * Math.sqrt(1 - u * 0.75);
    const z = Math.cos(a) * r - 0.04;
    hk.add(lowBall(), shaded(mul(cloud, 1 - (i % 3) * 0.05), 0x9ab0c8), [Math.sin(a) * r, 0.28 + u * 0.2 + (z > 0.08 ? 0.05 : 0), z], [0.1, 0.085, 0.1]);
  }
  for (const sx of SIDES) hk.add(ball(), cloud, [sx * 0.04, 0.05, 0.17], [0.05, 0.05, 0.05]);
  hk.add(ball(), cloud, [0, 0.0, 0.16], [0.045, 0.075, 0.045]);
  rig.mesh(hk, body.head);
  // Lightning crackling at the shoulders.
  const bolts = SIDES.map((sx) => {
    const g = rig.pivot(rig.inner, [sx * 0.4, 0.75, -0.08], 'bolt');
    const k = new Kit();
    let p: V3 = [0, 0.17, 0];
    for (const q of [[0.05, 0.07, 0], [-0.03, 0.05, 0], [0.03, -0.1, 0]] as V3[]) {
      k.limb(p, [q[0] * sx, q[1], 0], 0.02, 0.014, 0xffe25a, 4, 'none');
      p = [q[0] * sx, q[1], 0];
    }
    rig.mesh(k, g);
    return g;
  });
  const ph = rig.rnd() * 6;
  let spin = 0;
  return rig.finish(1.3, (dr, t, alive, fall) => {
    spin += dr.dt * (2.5 + 5 * dr.move + 7 * dr.cast + 5 * dr.atk) * alive;
    rig.inner.position.set(0, (0.04 + Math.sin(t * 1.6 + ph) * 0.035) * alive, 0.28 * dr.atk - 0.08 * dr.hit * alive);
    rig.inner.rotation.set(0.12 * dr.move + 0.1 * dr.atk, 0, 0.06 * dr.wob);
    // It does not topple: it blows away, sinking into its own dust.
    rig.inner.scale.set(1 + 0.35 * fall, 1 - 0.8 * fall, 1 + 0.35 * fall);
    turns.forEach((g, i) => {
      g.rotation.y = spin * (1 + i * 0.22) + i;
      g.position.x = Math.sin(t * 1.9 - i * 0.7 + ph) * 0.012 * i * alive;
      g.position.z = Math.cos(t * 1.6 - i * 0.7 + ph) * 0.012 * i * alive - 0.02 * i * dr.move;
    });
    dust.rotation.y = -spin * 0.6;
    bolts.forEach((g, i) => {
      const flick = Math.sin(t * 13 + i * 2.6 + ph) > 0.2 - 0.6 * Math.max(dr.cast, dr.atk) ? 1 : 0.001;
      g.scale.setScalar(Math.max(0.001, flick * alive * (1 + 0.5 * dr.cast)));
    });
    poseTorso(body, dr, t, alive, fall, ph);
  });
}

// ---------------------------------------------------------------- the treant

function buildTreant(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const leaf = tint ?? 0x4a8434;
  const bark = 0x7a5636;
  const h = 0.3;
  const col = shaded(bark, mul(bark, 0.65));
  // Two root legs, each splaying into toes.
  const legs = SIDES.map((sx) => {
    const g = rig.pivot(rig.inner, [sx * 0.13, h, 0], 'leg');
    const k = new Kit();
    k.limb([0, 0.02, 0], [sx * 0.03, -h + 0.08, 0.01], 0.12, 0.095, col, 7);
    for (const a of [0.0, 0.9, 2.2, -0.9]) k.limb([sx * 0.03, -h + 0.08, 0.01], [sx * 0.03 + Math.sin(a * sx) * 0.19, -h + 0.022, Math.cos(a) * 0.19], 0.06, 0.018, mul(bark, 0.88), 5, 'end');
    rig.mesh(k, g);
    return g;
  });
  const trunk = rig.pivot(rig.inner, [0, h, 0], 'trunk');
  const k = new Kit();
  k.limb([0, -0.02, 0], [0, 0.3, 0], 0.235, 0.205, col, 9);
  k.limb([0, 0.3, 0], [0, 0.66, -0.01], 0.205, 0.225, col, 9, 'end');
  // ridges of bark
  for (let i = 0; i < 9; i++) {
    const a = 0.75 + (i / 8) * (Math.PI * 2 - 1.5);
    const w = rig.vary(0.2);
    k.limb([Math.sin(a) * 0.215, -0.02, Math.cos(a) * 0.215], [Math.sin(a + 0.12) * 0.2 * w, 0.62, Math.cos(a + 0.12) * 0.2 * w], 0.042, 0.03, mul(bark, i % 2 ? 0.72 : 1.12), 4, 'none');
  }
  // the old man's face in the bark
  for (const sx of SIDES) {
    k.add(ball(), mul(bark, 0.35), [sx * 0.085, 0.42, 0.178], [0.052, 0.045, 0.03]);
    k.add(lowBall(), 0xffc850, [sx * 0.083, 0.418, 0.2], [0.028, 0.027, 0.016]);
    k.limb([sx * 0.02, 0.455, 0.215], [sx * 0.16, 0.5, 0.175], 0.034, 0.024, mul(bark, 1.12), 5);
    k.limb([sx * 0.045, 0.27, 0.225], [sx * 0.085, 0.06, 0.225], 0.038, 0.012, 0x7a8a4a, 5, 'start');
  }
  k.limb([0, 0.43, 0.2], [0, 0.31, 0.255], 0.03, 0.045, mul(bark, 1.15), 6);
  k.add(ball(), mul(bark, 0.3), [0, 0.225, 0.2], [0.075, 0.024, 0.025]);
  k.limb([0, 0.18, 0.21], [0, 0.0, 0.235], 0.05, 0.014, 0x8a9a52, 6, 'start');
  rig.mesh(k, trunk);
  // The crown: boughs with clumps of leaves, swaying as one.
  const crown = rig.pivot(trunk, [0, 0.62, -0.01], 'crown');
  const ck = new Kit();
  const green = shaded(leaf, mul(leaf, 0.6));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.3;
    const out = 0.32 * rig.vary(0.12);
    const y = 0.2 * rig.vary(0.25) + (Math.cos(a) > 0.5 ? 0.06 : 0);
    const p: V3 = [Math.sin(a) * out, y, Math.cos(a) * out * 0.9];
    ck.limb([Math.sin(a) * 0.1, 0, Math.cos(a) * 0.1], p, 0.06, 0.035, col, 5, 'none');
    ck.add(ball(), i % 2 ? green : shaded(mul(leaf, 1.18), mul(leaf, 0.7)), [p[0] * 1.1, p[1] + 0.05, p[2] * 1.1], [0.19 * rig.vary(0.12), 0.145, 0.19 * rig.vary(0.12)]);
  }
  ck.add(ball(), shaded(mul(leaf, 1.22), leaf), [0, 0.33, -0.02], [0.27, 0.2, 0.27]);
  for (let i = 0; i < 14; i++) {
    // single leaves break up the outline
    const a = i * 2.4;
    const e = 0.15 + (i % 5) * 0.09;
    ck.add(featherGeo(), mul(leaf, 1.3 - (i % 3) * 0.2), [Math.sin(a) * 0.4 * Math.cos(e), 0.18 + 0.3 * Math.sin(e), Math.cos(a) * 0.38 * Math.cos(e)], [0.055, 0.015, 0.17], [-0.3, a, 0], true);
  }
  rig.mesh(ck, crown);
  const arms = [-1, 1].map((sx) => {
    const g = rig.pivot(trunk, [sx * 0.21, 0.46, 0.02], 'arm');
    const ak = new Kit();
    const elbow: V3 = [sx * 0.2, -0.16, 0.03];
    const hand: V3 = [sx * 0.25, -0.4, 0.14];
    ak.limb([0, 0, 0], elbow, 0.085, 0.065, col, 7);
    ak.limb(elbow, hand, 0.065, 0.075, col, 7, 'end');
    for (const d of [-0.07, 0, 0.07]) ak.limb(hand, [hand[0] + d * 1.5, hand[1] - 0.13, hand[2] + 0.07], 0.034, 0.01, mul(bark, 0.85), 5, 'none');
    ak.limb(elbow, [sx * 0.33, -0.06, -0.03], 0.034, 0.014, col, 5, 'none');
    ak.add(ball(), green, [sx * 0.35, -0.03, -0.04], [0.085, 0.07, 0.085]);
    ak.add(ball(), green, [sx * 0.03, 0.07, -0.02], [0.12, 0.075, 0.12]);
    rig.mesh(ak, g);
    return g;
  });
  const ph = rig.rnd() * 6;
  let phase = 0;
  return rig.finish(1.45, (dr, t, alive, fall) => {
    phase += dr.dt * 5 * dr.move;
    const st = Math.sin(phase) * dr.move * alive;
    rig.inner.position.set(0, Math.abs(st) * 0.03 - 0.06 * fall, 0.22 * dr.atk - 0.05 * dr.hit * alive);
    // Timber: it falls stiff, backwards.
    rig.inner.rotation.set(-1.4 * fall, 0, st * 0.09);
    legs.forEach((g, i) => (g.rotation.x = (i ? -1 : 1) * st * 0.45));
    trunk.rotation.set(0.05 + 0.32 * dr.atk - 0.12 * dr.cast + 0.08 * dr.wob, Math.sin(t * 0.5 + ph) * 0.07 * alive, Math.sin(t * 0.7 + ph) * 0.02 * alive);
    crown.rotation.set(Math.sin(t * 1.1 + ph) * 0.04 * alive - 0.12 * dr.atk + 0.1 * dr.wob, 0, Math.sin(t * 0.9 + ph + 1) * 0.05 * alive);
    arms.forEach((g, i) => {
      const sx = i ? 1 : -1;
      const k2 = Math.sin(dr.atk * Math.PI);
      g.rotation.set(-(i ? -1 : 1) * st * 0.4 - 1.9 * k2 - 0.6 * dr.atk - 1.8 * dr.cast + Math.sin(t * 0.8 + ph + i) * 0.05 * alive, 0, sx * (0.08 + 0.3 * dr.cast + 0.25 * k2 - 0.1 * fall));
    });
  });
}

export function buildWild(key: WildKey, seed: number, tint?: number): ProcBody {
  switch (key) {
    case 'proc_werewolf':
      return buildWere(seed, 'wolf', tint);
    case 'proc_wererat':
      return buildWere(seed, 'rat', tint);
    case 'proc_wereboar':
      return buildWere(seed, 'boar', tint);
    case 'proc_weretiger':
      return buildWere(seed, 'tiger', tint);
    case 'proc_werebear':
      return buildWere(seed, 'bear', tint);
    case 'proc_owlbear':
      return buildOwlbear(seed, tint);
    case 'proc_ettercap':
      return buildEttercap(seed, tint);
    case 'proc_mummy':
      return buildMummy(seed, tint);
    case 'proc_drider':
      return buildDrider(seed, tint);
    case 'proc_satyr':
      return buildSatyr(seed, tint);
    case 'proc_djinni':
      return buildDjinni(seed, tint);
    case 'proc_treant':
      return buildTreant(seed, tint);
  }
}

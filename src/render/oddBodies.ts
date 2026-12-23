import { BoxGeometry, ConeGeometry, CylinderGeometry, Group } from 'three';
import { DARK, GOLD, Rig, SIDES, STEEL, chain, legOf, poseTorso, torso } from './beastBodies';
import type { LegSpec, Torso } from './beastBodies';
import { Drive, Kit, ball, bead, featherGeo, lerpHex, lowBall, mul, shaded } from './bodyKit';
import { dragonHeadKit } from './heroFolk';
import type { ProcBody } from './procBodies';
import { brute, poseBrute } from './wildBodies';
import type { BruteSpec } from './wildBodies';

/** The last of the code-built monsters that no model pack covers: merrow, vampire spawn, half-dragon, azer sentinel, shambling mound. Rules as in beastBodies.ts. */
export const ODD_KEYS = ['proc_merrow', 'proc_vampire_spawn', 'proc_half_dragon', 'proc_azer', 'proc_shambler'] as const;
export type OddKey = (typeof ODD_KEYS)[number];
export const isOddKey = (k: string): k is OddKey => (ODD_KEYS as readonly string[]).includes(k);

/** Two legs under the shared upper body, striding. */
function walkerLegs(rig: Rig, h: number, spread: number, cloth: number, boot: number, girth: number, foot: LegSpec['kind'] = 'paw'): Group[] {
  return SIDES.map((sx) => legOf(rig, { at: [sx * spread, h, 0], hind: true, kind: foot, color: cloth, foot: boot, girth }));
}

function walk(rig: Rig, legs: Group[], body: Torso, h: number, gait: { phase: number }, dr: Drive, t: number, alive: number, fall: number, ph: number): void {
  gait.phase += dr.dt * 7.5 * dr.move;
  const st = Math.sin(gait.phase) * dr.move * alive;
  rig.inner.position.set(0, Math.abs(st) * 0.03 - (h - 0.13) * fall, 0.28 * dr.atk - 0.08 * dr.hit * alive);
  rig.inner.rotation.set(-1.25 * fall, 0, 0.05 * dr.wob);
  legs.forEach((g, i) => (g.rotation.x = (i ? -1 : 1) * st * 0.6 + (i ? 0.35 : -0.3) * dr.atk));
  poseTorso(body, dr, t, alive, fall * 0.2, ph);
}

/** A big shark-mouthed merman, up on a coiled fish tail, with a harpoon. */
function buildMerrow(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const skin = tint ?? 0x3f8a86;
  const belly = lerpHex(skin, 0xe8f0c0, 0.6);
  const fin = 0xc06a48;
  const k = new Kit();
  const col = shaded(skin, mul(skin, 0.65));
  k.limb([0, 0.16, -0.14], [0, 0.17, 0.05], 0.17, 0.185, col, 9);
  k.limb([0, 0.17, 0.05], [0, 0.36, 0.09], 0.185, 0.18, col, 9);
  k.limb([0, 0.36, 0.09], [0, 0.56, 0.0], 0.18, 0.17, col, 9);
  for (let i = 0; i < 5; i++) k.add(ball(), mul(belly, i % 2 ? 0.9 : 1), [0, 0.2 + i * 0.075, 0.205 - Math.max(0, i - 2) * 0.03], [0.11, 0.042, 0.05]);
  for (const sx of SIDES) k.add(new ConeGeometry(0.1, 0.26, 3), fin, [sx * 0.23, 0.36, 0.02], [1, 1, 0.25], [-0.5, 0, -sx * 1.9]);
  rig.mesh(k, rig.inner);
  const tail = chain(rig, rig.inner, [0, 0.16, -0.14], 6, 0.15, 0.165, 0.05, skin, belly);
  const fk = new Kit();
  for (const sx of SIDES) fk.add(featherGeo(), (_x, _y, z) => (z > 0.55 ? mul(fin, 0.7) : fin), [0, 0, -0.12], [0.15, 0.03, 0.34], [0, Math.PI + sx * 0.6, 0], true);
  rig.mesh(fk, tail[5]!);
  const body = torso(rig, rig.inner, [0, 0.54, 0], { skin, top: skin, trim: 0x8a6a3c, hair: 0x24483c, hairStyle: 'none', arms: 1, weapon: 'pike', shield: false, eye: 0x1c1820, brow: mul(skin, 0.55) });
  const bk = new Kit();
  bk.add(ball(), belly, [0, 0.2, 0.05], [0.13, 0.15, 0.115]);
  for (let i = 0; i < 4; i++) bk.add(new ConeGeometry(0.06, 0.2 - i * 0.02, 4), fin, [0, 0.34 - i * 0.08, -0.15], [0.35, 1, 1], [-1.0, 0, 0]);
  rig.mesh(bk, body.base);
  const hk = new Kit();
  // The jaw: a wide mouth of needles over the human one.
  hk.add(ball(), shaded(skin, belly), [0, 0.09, 0.09], [0.185, 0.085, 0.16]);
  hk.add(ball(), 0x5a1c28, [0, 0.12, 0.17], [0.13, 0.035, 0.09]);
  for (let i = 0; i < 7; i++) {
    const a = (i / 6 - 0.5) * 1.9;
    hk.add(new ConeGeometry(0.014, 0.055, 4), 0xfffaf0, [Math.sin(a) * 0.14, 0.138, 0.11 + Math.cos(a) * 0.12], [1, 1, 1], [i % 2 ? Math.PI : 0, 0, 0]);
  }
  for (const sx of SIDES) {
    hk.add(ball(), 0xf0e060, [sx * 0.085, 0.22, 0.17], [0.055, 0.055, 0.045]);
    hk.add(bead(), DARK, [sx * 0.092, 0.22, 0.212], [0.024, 0.03, 0.014]);
    for (const i of [0, 1, 2]) hk.add(new ConeGeometry(0.06, 0.28 - i * 0.05, 3), i === 1 ? mul(fin, 0.8) : fin, [sx * 0.28, 0.27 - i * 0.075, -0.03 - i * 0.01], [1, 1, 0.25], [-0.3, 0, -sx * (0.85 + i * 0.45)]);
  }
  for (let i = 0; i < 5; i++) hk.add(new ConeGeometry(0.065, 0.24 * rig.vary(0.15), 4), i % 2 ? mul(fin, 0.8) : fin, [0, 0.43 - i * i * 0.02, 0.09 - i * 0.075], [0.3, 1, 1], [-0.25 - i * 0.32, 0, 0]);
  rig.mesh(hk, body.head);
  const ph = rig.rnd() * 6;
  return rig.finish(1.3, (dr, t, alive, fall) => {
    rig.inner.position.set(Math.sin(t * 5) * 0.03 * dr.move, -0.1 * fall, 0.24 * dr.atk - 0.08 * dr.hit * alive);
    rig.inner.rotation.set(0.08 * dr.atk, Math.sin(t * 5) * 0.12 * dr.move, 1.1 * fall);
    tail.forEach((g, i) => {
      g.rotation.y = (i === 0 ? 0.35 : 0.24) + Math.sin(t * (1.3 + 4 * dr.move) - i * 0.7 + ph) * (0.07 + 0.12 * dr.move) * alive;
      g.rotation.x = i > 2 ? 0.17 : -0.02;
    });
    poseTorso(body, dr, t, alive, fall * 0.4, ph);
  });
}

/** Gaunt, bald and bat-eared, in the rags of a burial suit, all claws. */
function buildVampireSpawn(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const skin = tint ?? 0xc4c0cc;
  const coat = 0x3a2230;
  const h = 0.4;
  const legs = walkerLegs(rig, h, 0.09, 0x2c2832, 0x9a96a4, 0.85);
  const k = new Kit();
  const cloth = shaded(coat, mul(coat, 0.6));
  k.add(ball(), 0x2c2832, [0, h + 0.03, 0], [0.155, 0.1, 0.13]);
  // coat tails in tatters, open at the front
  for (let i = 0; i < 9; i++) {
    const a = 0.95 + (i / 8) * (Math.PI * 2 - 1.9);
    const len = 0.3 * rig.vary(0.35);
    k.add(new BoxGeometry(0.115, len, 0.022), i % 2 ? coat : mul(coat, 0.8), [Math.sin(a) * 0.175, h + 0.06 - len / 2, Math.cos(a) * 0.15], [1, 1, 1], [-Math.cos(a) * 0.2, a, 0]);
  }
  rig.mesh(k, rig.inner);
  const body = torso(rig, rig.inner, [0, h + 0.05, 0], { skin, top: coat, trim: 0x7a1c2c, hair: 0x4a4450, hairStyle: 'none', arms: 1, weapon: 'claw', eye: 0xd01828, brow: mul(skin, 0.55) });
  const bk = new Kit();
  bk.add(ball(), 0xd8d0c8, [0, 0.2, 0.08], [0.07, 0.13, 0.075]);
  // a high ragged collar
  for (let i = 0; i < 7; i++) {
    const a = Math.PI + (i / 6 - 0.5) * 3.4;
    bk.add(new ConeGeometry(0.075, 0.24 * rig.vary(0.2), 3), cloth, [Math.sin(a) * 0.155, 0.4, Math.cos(a) * 0.12], [1, 1, 0.3], [-Math.cos(a) * -0.3, a, 0]);
  }
  rig.mesh(bk, body.base);
  const hk = new Kit();
  for (const sx of SIDES) {
    hk.add(new ConeGeometry(0.06, 0.28, 4), shaded(skin, mul(skin, 0.8)), [sx * 0.25, 0.3, -0.02], [1, 1, 0.45], [-0.15, 0, -sx * 0.75]);
    hk.add(new ConeGeometry(0.034, 0.18, 4), 0x8a5a68, [sx * 0.245, 0.29, 0.01], [1, 1, 0.4], [-0.15, 0, -sx * 0.75]);
    hk.add(ball(), 0x6a5a70, [sx * 0.08, 0.195, 0.155], [0.06, 0.062, 0.03]);
    hk.add(new ConeGeometry(0.013, 0.07, 4), 0xffffff, [sx * 0.032, 0.065, 0.195], [1, 1, 1], [Math.PI, 0, 0]);
  }
  hk.add(ball(), 0x4a1018, [0, 0.093, 0.178], [0.055, 0.03, 0.02]);
  hk.add(new BoxGeometry(0.02, 0.05, 0.012), 0xa01828, [0.05, 0.045, 0.185]);
  // thin strands on the bald skull
  for (const a of [-1.2, -0.6, 0, 0.6, 1.2]) hk.limb([Math.sin(a) * 0.19, 0.2, -0.1 - Math.cos(a) * 0.09], [Math.sin(a) * 0.23, 0.0, -0.13 - Math.cos(a) * 0.09], 0.03, 0.008, 0x4a4450, 4, 'none');
  rig.mesh(hk, body.head);
  const gait = { phase: 0 };
  const ph = rig.rnd() * 6;
  return rig.finish(1.2, (dr, t, alive, fall) => {
    walk(rig, legs, body, h, gait, dr, t, alive, fall, ph);
    // Stooped, both sets of claws out before it.
    body.base.rotation.x += 0.22 * alive;
    body.head.rotation.x -= 0.2 * alive;
    body.arms.forEach((a, i) => (a.rotation.x += (-0.55 + (i ? 0.15 : 0)) * alive));
  });
}

/** Dragon's head, tail and claws on a warrior's frame, in the remains of a breastplate. */
function buildHalfDragon(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const scale = tint ?? 0xb83a28;
  const pale = lerpHex(scale, 0xfff0c8, 0.55);
  const s: BruteSpec = { coat: scale, light: pale, h: 0.42, girth: 1.02, lean: 0.14, foot: 'scale', footColor: mul(scale, 0.8), chest: 1.08, belly: 0.86, arm: 1.08, claw: 0xf0e6d0, trousers: 0x4a3a2c };
  const b = brute(rig, s);
  const k = new Kit();
  const steel = shaded(0x8e98a4, 0x5a626c);
  k.add(new CylinderGeometry(0.245, 0.195, 0.23, 10, 1, true), steel, [0, 0.265, 0], [1, 1, 0.86]);
  k.add(new CylinderGeometry(0.202, 0.202, 0.05, 10), 0x5a3a22, [0, 0.13, 0], [1, 1, 0.9]);
  k.add(new BoxGeometry(0.07, 0.06, 0.03), GOLD, [0, 0.13, 0.185]);
  for (const sx of SIDES) {
    k.add(ball(), steel, [sx * 0.245, 0.37, 0], [0.125, 0.09, 0.13], [0, 0, -sx * 0.3]);
    k.add(new ConeGeometry(0.035, 0.14, 4), STEEL, [sx * 0.29, 0.47, 0], [1, 1, 1], [0, 0, -sx * 0.4]);
  }
  k.limb([0, 0.36, 0.0], [0, 0.48, 0.05], 0.13, 0.12, shaded(scale, pale));
  rig.mesh(k, b.trunk);
  const holder = rig.pivot(b.head, [0, -0.02, -0.03], 'dragon');
  holder.scale.setScalar(0.42);
  rig.mesh(dragonHeadKit(scale), holder);
  const tail = chain(rig, rig.inner, [0, s.h, -0.1], 5, 0.14, 0.095, 0.018, scale, pale);
  tail.slice(0, 4).forEach((g, i) => rig.mesh(new Kit().add(new ConeGeometry(0.03, 0.1 * rig.vary(0.2), 4), mul(scale, 0.55), [0, 0.1 - i * 0.017, -0.07], [0.6, 1, 1], [-0.6, 0, 0]), g));
  const gait = { phase: 0 };
  const ph = rig.rnd() * 6;
  return rig.finish(1.3, (dr, t, alive, fall) => {
    poseBrute(rig, b, s, gait, dr, t, alive, fall, ph);
    // The breath: head thrown back, then driven forward.
    b.head.rotation.x += 0.5 * dr.cast;
    tail.forEach((g, i) => {
      g.rotation.x = i === 0 ? -0.75 - 0.4 * fall : 0.17 * (1 - fall);
      g.rotation.y = Math.sin(t * 1.6 - i * 0.7 + ph) * 0.16 * alive;
    });
  });
}

/** A squat bronze dwarf whose hair and beard are living fire, with a red-hot hammer. */
function buildAzer(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const bronze = tint ?? 0xb86a34;
  const h = 0.3;
  const legs = walkerLegs(rig, h, 0.105, 0x4a3430, 0x8a4c26, 1.2, 'hoof');
  const k = new Kit();
  k.add(ball(), 0x4a3430, [0, h + 0.03, 0], [0.19, 0.11, 0.155]);
  k.add(new BoxGeometry(0.2, 0.2, 0.03), 0x6a4a34, [0, h - 0.05, 0.15], [1, 1, 1], [-0.1, 0, 0]);
  rig.mesh(k, rig.inner);
  const body = torso(rig, rig.inner, [0, h + 0.06, 0], { skin: bronze, top: 0x5a4640, trim: GOLD, hair: 0xff8a20, hairStyle: 'none', arms: 1, eye: 0xfff0a0, brow: 0xffb030 });
  body.base.scale.set(1.15, 1, 1.1);
  const ak = new Kit();
  for (const sx of SIDES) ak.add(ball(), shaded(0xc88a40, 0x7a4c20), [sx * 0.21, 0.3, 0], [0.1, 0.075, 0.105]);
  rig.mesh(ak, body.base);
  // The hammer: haft up and forward from the hand, a glowing head.
  const m = new Kit();
  m.limb([-0.13, -0.2, 0.15], [-0.15, 0.24, 0.3], 0.024, 0.024, 0x5a3a26, 6);
  m.add(new BoxGeometry(0.15, 0.14, 0.27), 0x4c4a50, [-0.153, 0.28, 0.315], [1, 1, 1], [0.32, 0, 0]);
  for (const s of SIDES) m.add(new BoxGeometry(0.158, 0.148, 0.05), 0xff7a20, [-0.153, 0.28 - s * 0.045, 0.315 + s * 0.128], [1, 1, 1], [0.32, 0, 0]);
  rig.mesh(m, body.arms[0]!);
  // Flames in three tones on two pivots, so they lick up and down.
  const tones = [0xff5a18, 0xff9a28, 0xffd850];
  const crown = rig.pivot(body.head, [0, 0.26, -0.03], 'flames');
  const ck = new Kit();
  ck.add(ball(), tones[0]!, [0, 0.05, -0.02], [0.21, 0.14, 0.19]);
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4;
    const r = 0.17 * Math.sqrt((i + 0.5) / 16);
    ck.add(new ConeGeometry(0.06, (0.34 - r * 0.7) * rig.vary(0.25), 4), tones[i % 3]!, [Math.sin(a) * r, 0.2 - r * 0.35, Math.cos(a) * r - 0.02], [1, 1, 1], [Math.cos(a) * r * 2 - 0.25, 0, -Math.sin(a) * r * 2.6]);
  }
  rig.mesh(ck, crown);
  const chin = rig.pivot(body.head, [0, 0.1, 0.14], 'flames');
  const bk = new Kit();
  bk.add(ball(), tones[0]!, [0, -0.04, 0.02], [0.16, 0.085, 0.075]);
  for (let i = 0; i < 9; i++) {
    const x = (i / 8 - 0.5) * 0.32;
    bk.add(new ConeGeometry(0.045, (0.26 - Math.abs(x) * 0.6) * rig.vary(0.2), 4), tones[(i * 2) % 3]!, [x, -0.13 + Math.abs(x) * 0.35, 0.05 - Math.abs(x) * 0.25 + (i % 2) * 0.02], [1, 1, 0.8], [Math.PI - 0.15, 0, x * 1.4]);
  }
  for (const sx of SIDES) bk.limb([sx * 0.01, 0.025, 0.065], [sx * 0.11, 0.0, 0.05], 0.028, 0.012, tones[2]!, 5);
  rig.mesh(bk, chin);
  const gait = { phase: 0 };
  const ph = rig.rnd() * 6;
  return rig.finish(1.15, (dr, t, alive, fall) => {
    walk(rig, legs, body, h, gait, dr, t, alive, fall, ph);
    const f = (0.9 + 0.13 * Math.sin(t * 11 + ph) + 0.07 * Math.sin(t * 17.3) + 0.35 * dr.cast + 0.25 * dr.atk) * (1 - 0.92 * fall);
    crown.scale.set(1 - 0.5 * fall, f, 1 - 0.5 * fall);
    crown.rotation.z = Math.sin(t * 7 + ph) * 0.07;
    chin.scale.set(1, 0.92 + 0.14 * Math.sin(t * 9 + ph + 2) * alive - 0.8 * fall, 1);
  });
}

/** A walking compost heap: a hump of leaves and trailing vine, two root clubs for arms, two lights deep inside. */
function buildShambler(seed: number, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const moss = tint ?? 0x5a7a34;
  const mud = 0x4a3a26;
  const h = 0.24;
  const tone = (i: number): number => [moss, mul(moss, 0.78), lerpHex(moss, 0xa89a40, 0.4), mul(moss, 1.18)][i % 4]!;
  const legs = SIDES.map((sx) => {
    const g = rig.pivot(rig.inner, [sx * 0.17, h, 0], 'leg');
    const k = new Kit();
    k.limb([0, 0.02, 0], [sx * 0.02, -h + 0.07, 0.02], 0.15, 0.13, shaded(mul(moss, 0.7), mud), 7);
    for (const a of [-0.6, 0, 0.6]) k.limb([sx * 0.02, -h + 0.05, 0.06], [sx * 0.02 + Math.sin(a) * 0.17, -h + 0.025, 0.06 + Math.cos(a) * 0.15], 0.05, 0.016, mud, 5, 'end');
    rig.mesh(k, g);
    return g;
  });
  const leafAt = (k: Kit, x: number, y: number, z: number, yaw: number, droop: number, len: number, c: number): void =>
    void k.add(featherGeo(), (_x, _y, lz) => (lz > 0.55 ? mul(c, 0.72) : c), [x, y, z], [len * 0.27, 0.03, len * 1.25], [droop, yaw, 0], true);
  const trunk = rig.pivot(rig.inner, [0, h, 0], 'trunk');
  const k = new Kit();
  const under = shaded(mul(moss, 0.72), mud);
  k.add(ball(), under, [0, 0.16, -0.02], [0.32, 0.27, 0.29]);
  k.add(ball(), under, [0, 0.42, -0.05], [0.29, 0.26, 0.27]);
  k.add(ball(), under, [0, 0.62, 0.03], [0.2, 0.18, 0.2]);
  // Shingled leaves, ring over ring, open where the face is.
  for (let ring = 0; ring < 5; ring++) {
    const y = 0.12 + ring * 0.145;
    const r = [0.29, 0.31, 0.275, 0.21, 0.11][ring]!;
    const n = [11, 11, 10, 8, 6][ring]!;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ring * 0.4;
      if (ring === 3 && Math.cos(a) > 0.72) continue;
      leafAt(k, Math.sin(a) * r * 0.92, y + 0.06, Math.cos(a) * r * 0.88 - 0.02, a, 1.05 - ring * 0.12, 0.25 * rig.vary(0.2), tone(i * 3 + ring));
    }
  }
  // the hollow of the face
  k.add(ball(), 0x18160e, [0, 0.58, 0.17], [0.13, 0.085, 0.07]);
  for (const sx of SIDES) {
    k.add(lowBall(), 0xd8ff60, [sx * 0.055, 0.59, 0.235], [0.03, 0.026, 0.016]);
    k.limb([sx * 0.05, 0.5, 0.21], [sx * 0.08, 0.27, 0.3], 0.025, 0.012, mul(moss, 0.6), 5, 'none');
  }
  // sprouting toadstools and a dead branch
  for (const [x, y, z, r] of [[0.2, 0.6, -0.08, 0.075], [0.25, 0.52, 0.0, 0.05], [-0.16, 0.7, -0.14, 0.06]] as const) {
    k.limb([x, y - 0.03, z], [x * 1.12, y + 0.07, z], 0.022, 0.02, 0xe0d4b8, 5, 'none');
    k.add(ball(), 0xc05a34, [x * 1.12, y + 0.075, z], [r, r * 0.6, r]);
  }
  k.limb([-0.1, 0.66, -0.12], [-0.2, 0.96, -0.2], 0.03, 0.012, 0x6a5236, 5);
  k.limb([-0.16, 0.84, -0.17], [-0.05, 0.95, -0.2], 0.018, 0.008, 0x6a5236, 4, 'none');
  rig.mesh(k, trunk);
  const arms = [-1, 1].map((sx) => {
    const g = rig.pivot(trunk, [sx * 0.29, 0.44, 0.03], 'arm');
    const ak = new Kit();
    ak.limb([0, 0, 0], [sx * 0.11, -0.24, 0.05], 0.12, 0.1, under, 7);
    ak.limb([sx * 0.11, -0.24, 0.05], [sx * 0.11, -0.44, 0.16], 0.1, 0.135, under, 7, 'end');
    for (let i = 0; i < 9; i++) {
      const u = i / 8;
      const a = i * 2.2;
      leafAt(ak, sx * 0.11 * u + Math.sin(a) * 0.08, 0.05 - 0.42 * u, 0.12 * u + Math.cos(a) * 0.08, a, 1.1, 0.19 * rig.vary(0.2), tone(i));
    }
    // vines trailing from the fist
    for (const d of [-0.06, 0.03, 0.08]) ak.limb([sx * 0.11 + d, -0.5, 0.17], [sx * 0.12 + d * 1.6, -0.62, 0.24], 0.022, 0.008, mul(moss, 0.55), 4, 'none');
    rig.mesh(ak, g);
    return g;
  });
  const ph = rig.rnd() * 6;
  let phase = 0;
  return rig.finish(1.15, (dr, t, alive, fall) => {
    phase += dr.dt * 5 * dr.move;
    const st = Math.sin(phase) * dr.move * alive;
    // It slumps back into the heap it came from.
    rig.inner.position.set(0, Math.abs(st) * 0.03 - 0.12 * fall, 0.24 * dr.atk - 0.05 * dr.hit * alive);
    rig.inner.rotation.set(0, 0, st * 0.09);
    rig.inner.scale.set(1 + 0.25 * fall, 1 - 0.55 * fall, 1 + 0.25 * fall);
    legs.forEach((g, i) => (g.rotation.x = (i ? -1 : 1) * st * 0.45));
    const br = 1 + Math.sin(t * 1.5 + ph) * 0.025 * alive;
    trunk.scale.set(br, 2 - br, br);
    trunk.rotation.set(0.1 + 0.3 * dr.atk - 0.2 * dr.cast + 0.08 * dr.wob, Math.sin(t * 0.6 + ph) * 0.08 * alive, Math.sin(t * 0.9 + ph) * 0.03 * alive);
    arms.forEach((g, i) => {
      const sx = i ? 1 : -1;
      const s = Math.sin(dr.atk * Math.PI);
      g.rotation.set(-(i ? -1 : 1) * st * 0.4 - 1.9 * s - 0.5 * dr.atk - 1.6 * dr.cast + Math.sin(t + ph + i * 1.4) * 0.06 * alive, 0, sx * (0.12 + 0.25 * s + 0.3 * dr.cast));
    });
  });
}

export function buildOdd(key: OddKey, seed: number, tint?: number): ProcBody {
  switch (key) {
    case 'proc_merrow':
      return buildMerrow(seed, tint);
    case 'proc_vampire_spawn':
      return buildVampireSpawn(seed, tint);
    case 'proc_half_dragon':
      return buildHalfDragon(seed, tint);
    case 'proc_azer':
      return buildAzer(seed, tint);
    case 'proc_shambler':
      return buildShambler(seed, tint);
  }
}

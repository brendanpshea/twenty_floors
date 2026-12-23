import { BoxGeometry, ConeGeometry, CylinderGeometry, Group, OctahedronGeometry, TorusGeometry } from 'three';
import { DARK, GOLD, Rig, SIDES, STEEL, blade } from './beastBodies';
import { Kit, ball, bead, featherGeo, lerpHex, lowBall, mul, shaded } from './bodyKit';
import type { V3 } from './bodyKit';
import type { ProcBody } from './procBodies';

/**
 * Enemy spellcasters: tall robed figures with grown-up proportions (a head about a sixth of the height, long skirts, wide sleeves), in place of
 * the small big-headed mage of the hero pack. One body, dressed eight ways; skin, hair and beard vary with the seed so two mages are two people.
 * Rules as in beastBodies.ts.
 */
export const CASTER_KEYS = ['proc_mage', 'proc_archmage', 'proc_battle_mage', 'proc_fanatic', 'proc_priest', 'proc_acolyte', 'proc_druid', 'proc_dryad'] as const;
export type CasterKey = (typeof CASTER_KEYS)[number];
export const isCasterKey = (k: string): k is CasterKey => (CASTER_KEYS as readonly string[]).includes(k);

interface Dress {
  robe: number;
  /** Mantle, sleeves' lining and front panel. */
  second: number;
  trim: number;
  head: 'hat' | 'crown' | 'circlet' | 'hood' | 'mitre' | 'cowl' | 'antlers' | 'leaves';
  hand: 'crystal' | 'star' | 'sword' | 'dagger' | 'mace' | 'book' | 'crook' | 'none';
  /** Colour of the spell held over the left palm. */
  spell?: number;
  /** Chance of a beard. */
  beard: number;
  hair: readonly number[];
  skin: readonly number[];
}

const SKINS = [0xe8bd98, 0xd8a47c, 0xb67e50, 0x8a5636, 0x6a4230];
const DARKS = [0x2a2226, 0x4a2c1c, 0x6e4424, 0x8a4a24];
const GREYS = [0xb8b8bc, 0x8e8e94, 0xdedcd8];

const DRESS: Record<CasterKey, Dress> = {
  proc_mage: { robe: 0x34509c, second: 0x22306a, trim: 0xd8b04a, head: 'hat', hand: 'crystal', spell: 0x7ad8ff, beard: 0.7, hair: [...GREYS, ...DARKS], skin: SKINS },
  proc_archmage: { robe: 0x5a2c86, second: 0x2c1848, trim: GOLD, head: 'crown', hand: 'star', spell: 0xe08aff, beard: 1, hair: [0xe8e6e4, 0xd0d0d6], skin: SKINS },
  proc_battle_mage: { robe: 0x8c2c2c, second: 0x3a3a44, trim: 0xc8a050, head: 'circlet', hand: 'sword', spell: 0xff9a3a, beard: 0.35, hair: DARKS, skin: SKINS },
  proc_fanatic: { robe: 0x4a1c24, second: 0x241418, trim: 0xb02c34, head: 'hood', hand: 'dagger', spell: 0xff4a5a, beard: 0, hair: DARKS, skin: SKINS },
  proc_priest: { robe: 0xe6dfcc, second: 0x8a2c3a, trim: GOLD, head: 'mitre', hand: 'mace', spell: 0xfff0a0, beard: 0.5, hair: [...GREYS, ...DARKS], skin: SKINS },
  proc_acolyte: { robe: 0xa88c60, second: 0x6e5838, trim: 0xd8c8a0, head: 'cowl', hand: 'book', beard: 0.2, hair: DARKS, skin: SKINS },
  proc_druid: { robe: 0x55713a, second: 0x6a4c2e, trim: 0xa88c50, head: 'antlers', hand: 'crook', spell: 0x9af06a, beard: 0.75, hair: [...GREYS, 0x6e4424, 0x8a5a2a], skin: SKINS },
  proc_dryad: { robe: 0x6a4a30, second: 0x5c8a3c, trim: 0x8ac45a, head: 'leaves', hand: 'none', spell: 0xb8ff8a, beard: 0, hair: [0x4e8a34, 0x7a9a34, 0xb87a2c], skin: [0xa8c88a, 0x9ab87a, 0xb8c490] },
};

const HIP = 0.6;
const HAND: V3 = [0.12, -0.33, 0.17];

function buildCaster(seed: number, key: CasterKey, tint?: number): ProcBody {
  const rig = new Rig(seed);
  const d = { ...DRESS[key], ...(tint !== undefined ? { robe: tint } : {}) };
  const pick = (a: readonly number[]): number => a[Math.floor(rig.rnd() * a.length) % a.length]!;
  const skinC = pick(d.skin);
  const hairC = pick(d.hair);
  const bearded = rig.rnd() < d.beard;
  const dryad = key === 'proc_dryad';
  const robe = shaded(d.robe, mul(d.robe, 0.6));
  const second = shaded(d.second, mul(d.second, 0.65));
  const skin = shaded(skinC, mul(skinC, 0.8));

  // ---- feet and skirts
  const feet = SIDES.map((sx) => {
    const g = rig.pivot(rig.inner, [sx * 0.085, HIP, 0], 'foot');
    const k = new Kit();
    k.limb([0, -0.25, 0], [0, -HIP + 0.05, 0.0], 0.055, 0.045, dryad ? skin : 0x2c2420, 6);
    k.add(ball(), dryad ? skin : 0x3a2c22, [0, -HIP + 0.035, 0.05], [0.05, 0.036, 0.1]);
    rig.mesh(k, g);
    return g;
  });
  const skirt = rig.pivot(rig.inner, [0, HIP, 0], 'skirt');
  const k = new Kit();
  const hem = 0.255 * rig.vary(0.04);
  k.add(new CylinderGeometry(0.135, hem, 0.53, 12), robe, [0, -0.245, 0], [1, 1, 0.88]);
  for (let i = 0; i < 10; i++) {
    // folds
    const a = (i / 10) * Math.PI * 2 + 0.31;
    k.limb([Math.sin(a) * 0.13, 0.0, Math.cos(a) * 0.115], [Math.sin(a) * hem, -0.5, Math.cos(a) * hem * 0.88], 0.014, 0.036, mul(d.robe, i % 2 ? 0.8 : 1.1), 5, 'none');
  }
  if (dryad) {
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * Math.PI * 2;
      k.add(featherGeo(), (_x, _y, z) => (z > 0.55 ? mul(d.second, 0.75) : mul(d.second, i % 2 ? 1 : 1.2)), [Math.sin(a) * 0.14, -0.02, Math.cos(a) * 0.12], [0.075, 0.02, 0.3 * rig.vary(0.2)], [1.15, a, 0], true);
    }
  } else {
    k.add(new CylinderGeometry(hem * 0.985, hem * 1.03, 0.045, 12), d.trim, [0, -0.485, 0], [1, 1, 0.89]);
    k.add(new BoxGeometry(0.1, 0.52, 0.02), second, [0, -0.245, 0.178], [1, 1, 1], [-0.21, 0, 0]);
    for (const sx of SIDES) k.add(new BoxGeometry(0.016, 0.52, 0.026), d.trim, [sx * 0.055, -0.245, 0.178], [1, 1, 1], [-0.21, 0, 0]);
  }
  k.add(new TorusGeometry(0.137, 0.024, 5, 12), dryad ? d.trim : 0x4a3222, [0, 0.0, 0], [1, 0.88, 1.2], [Math.PI / 2, 0, 0]);
  if (!dryad) {
    k.add(new BoxGeometry(0.055, 0.05, 0.03), d.trim, [0, 0.0, 0.135]);
    k.add(new BoxGeometry(0.07, 0.08, 0.05), 0x6a4a2c, [0.13, -0.06, 0.06], [1, 1, 1], [0, 0.9, 0]);
  }
  rig.mesh(k, skirt);

  // ---- body
  const trunk = rig.pivot(rig.inner, [0, HIP, 0], 'trunk');
  const b = new Kit();
  b.limb([0, 0, 0], [0, 0.3, 0], 0.13, 0.165, dryad ? shaded(d.robe, mul(d.robe, 0.7)) : robe, 10);
  b.limb([0, 0.33, 0], [0, 0.43, 0.01], 0.055, 0.05, skin, 7);
  if (key === 'proc_battle_mage') {
    b.add(new CylinderGeometry(0.182, 0.145, 0.24, 10), shaded(0x7c8490, 0x4c525c), [0, 0.2, 0], [1, 1, 0.92]);
    for (const sx of SIDES) {
      b.add(ball(), shaded(0x8c94a0, 0x565c66), [sx * 0.2, 0.34, 0], [0.105, 0.075, 0.105], [0, 0, -sx * 0.35]);
      b.add(new TorusGeometry(0.09, 0.014, 4, 9), d.trim, [sx * 0.21, 0.325, 0], [1, 1, 1], [Math.PI / 2, sx * 0.35, 0]);
    }
    b.add(new OctahedronGeometry(0.045), 0xff9a3a, [0, 0.25, 0.165]);
  } else if (dryad) {
    b.add(ball(), skin, [0, 0.33, 0.01], [0.165, 0.07, 0.125]);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      b.add(featherGeo(), mul(d.second, i % 2 ? 0.9 : 1.15), [Math.sin(a) * 0.14, 0.26, Math.cos(a) * 0.12], [0.06, 0.016, 0.14], [0.9, a, 0], true);
    }
  } else {
    // the mantle over the shoulders, with its clasp
    b.add(new CylinderGeometry(0.075, 0.245, 0.17, 12), second, [0, 0.31, 0], [1, 1, 0.8]);
    b.add(new CylinderGeometry(0.24, 0.25, 0.025, 12), d.trim, [0, 0.225, 0], [1, 1, 0.8]);
    b.add(new OctahedronGeometry(0.036), d.spell ?? d.trim, [0, 0.31, 0.135]);
  }
  if (key === 'proc_priest') for (const sx of SIDES) b.add(new BoxGeometry(0.055, 0.5, 0.016), d.trim, [sx * 0.075, 0.03, 0.172], [1, 1, 1], [-0.04, 0, 0]);
  if (key === 'proc_archmage')
    // a high collar fanning behind the head
    for (let i = 0; i < 9; i++) {
      const a = Math.PI + (i / 8 - 0.5) * 3.2;
      b.add(new BoxGeometry(0.075, 0.24, 0.018), i % 2 ? d.second : mul(d.second, 1.35), [Math.sin(a) * 0.165, 0.46, Math.cos(a) * 0.145], [1, 1, 1], [Math.cos(a) * 0.3, a, 0]);
    }
  if (key === 'proc_druid')
    for (let i = 0; i < 13; i++) {
      // a mantle of leaves over the cloth one
      const a = (i / 13) * Math.PI * 2;
      b.add(featherGeo(), (_x, _y, z) => (z > 0.55 ? 0x3c5a24 : [0x6a8c3a, 0x86943c, 0x587a34][i % 3]!), [Math.sin(a) * 0.12, 0.36, Math.cos(a) * 0.1], [0.075, 0.018, 0.2], [0.75, a, 0], true);
    }
  // the cloak down the back
  if (!dryad && key !== 'proc_acolyte') {
    b.add(new CylinderGeometry(0.17, 0.29, 0.78, 10, 1, true, Math.PI - 1.1, 2.2), second, [0, -0.09, -0.025], [1, 1, 0.95]);
    b.add(new CylinderGeometry(0.165, 0.282, 0.78, 10, 1, true, Math.PI - 1.1, 2.2), mul(d.second, 0.8), [0, -0.09, -0.02], [-1, 1, 0.95]);
  }
  rig.mesh(b, trunk);

  // ---- head
  const head = rig.pivot(trunk, [0, 0.43, 0.015], 'head');
  const h = new Kit();
  const hair = shaded(hairC, mul(hairC, 0.7));
  h.add(ball(), skin, [0, 0.13, 0], [0.128, 0.148, 0.135]);
  h.add(ball(), skin, [0, 0.055, 0.03], [0.088, 0.07, 0.09]);
  h.add(new ConeGeometry(0.024, 0.07, 4), mul(skinC, 0.92), [0, 0.12, 0.145], [1, 1, 1.1], [-0.35, 0, 0]);
  for (const sx of SIDES) {
    h.add(lowBall(), 0xffffff, [sx * 0.05, 0.142, 0.116], [0.026, 0.021, 0.016]);
    h.add(bead(), d.spell && key !== 'proc_priest' ? mul(d.spell, 0.7) : DARK, [sx * 0.05, 0.142, 0.13], [0.013, 0.016, 0.009]);
    h.add(new BoxGeometry(0.062, 0.016, 0.022), mul(hairC, 0.75), [sx * 0.053, 0.177, 0.122], [1, 1, 1], [0, sx * 0.25, sx * 0.24]);
    h.add(new ConeGeometry(0.03, dryad ? 0.16 : 0.06, 4), skin, [sx * (dryad ? 0.175 : 0.135), dryad ? 0.165 : 0.135, 0], [1, 1, 0.5], [0, 0, -sx * 1.1]);
  }
  h.add(new BoxGeometry(0.06, 0.01, 0.02), mul(skinC, 0.45), [0, 0.06, 0.115]);
  const shroud = d.head === 'hood' || d.head === 'cowl';
  if (bearded) {
    const long = key === 'proc_archmage' || key === 'proc_druid' ? 0.34 : 0.21;
    h.add(ball(), hair, [0, 0.03, 0.075], [0.1, 0.06, 0.06]);
    h.limb([0, 0.025, 0.09], [0, 0.03 - long, 0.15], 0.083, 0.018, hair, 7, 'start');
    for (const sx of SIDES) {
      h.limb([sx * 0.005, 0.083, 0.135], [sx * 0.075, 0.035, 0.115], 0.02, 0.01, mul(hairC, 1.1), 5);
      h.limb([sx * 0.12, 0.14, 0.03], [sx * 0.085, 0.03, 0.08], 0.027, 0.04, hair, 5);
    }
  }
  if (!shroud && !dryad) {
    h.add(ball(), hair, [0, 0.165, -0.032], [0.138, 0.13, 0.13]);
    // hair to the collar, longer on the beardless
    const drop = bearded ? 0.13 : 0.24;
    for (let i = 0; i < 7; i++) {
      const a = Math.PI + (i / 6 - 0.5) * 3.0;
      h.limb([Math.sin(a) * 0.115, 0.14, Math.cos(a) * 0.1 - 0.02], [Math.sin(a) * 0.13, 0.12 - drop * rig.vary(0.15), Math.cos(a) * 0.12 - 0.03], 0.048, 0.018, i % 2 ? hair : mul(hairC, 0.88), 5, 'end');
    }
  }
  switch (d.head) {
    case 'hat': {
      // A tall crooked hat, its brim no wider than the shoulders.
      const c = shaded(d.robe, mul(d.robe, 0.55));
      h.add(new CylinderGeometry(0.2, 0.225, 0.022, 14), c, [0, 0.225, -0.01], [1, 1, 1.02], [-0.1, 0, 0]);
      h.add(new CylinderGeometry(0.128, 0.14, 0.05, 12), d.trim, [0, 0.258, -0.012], [1, 1, 1], [-0.1, 0, 0]);
      h.limb([0, 0.25, -0.012], [0.01, 0.42, -0.045], 0.135, 0.085, c, 10, 'none');
      h.limb([0.01, 0.42, -0.045], [0.03, 0.54, -0.1], 0.086, 0.045, c, 9, 'start');
      h.limb([0.03, 0.54, -0.1], [0.06, 0.6, -0.19], 0.046, 0.008, c, 7, 'start');
      break;
    }
    case 'crown':
      h.add(new CylinderGeometry(0.143, 0.137, 0.045, 12), GOLD, [0, 0.218, -0.012], [1, 1, 1], [-0.12, 0, 0]);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        h.add(new ConeGeometry(0.022, i === 0 ? 0.13 : 0.08, 4), GOLD, [Math.sin(a) * 0.14, i === 0 ? 0.295 : 0.262, Math.cos(a) * 0.14 - 0.015]);
      }
      h.add(new OctahedronGeometry(0.026), d.spell!, [0, 0.235, 0.137]);
      break;
    case 'circlet':
      h.add(new TorusGeometry(0.138, 0.012, 4, 14), d.trim, [0, 0.205, -0.01], [1, 1, 1], [Math.PI / 2 - 0.1, 0, 0]);
      h.add(new OctahedronGeometry(0.024), d.spell!, [0, 0.21, 0.13]);
      break;
    case 'mitre':
      for (const z of [0.045, -0.06]) h.add(new ConeGeometry(0.15, 0.3, 4), z > 0 ? d.robe : mul(d.robe, 0.85), [0, 0.36, z - 0.01], [1, 1, 0.32], [0, 0, 0]);
      h.add(new CylinderGeometry(0.143, 0.14, 0.055, 12), d.trim, [0, 0.215, -0.01]);
      h.add(new BoxGeometry(0.024, 0.19, 0.014), d.trim, [0, 0.34, 0.09], [1, 1, 1], [-0.22, 0, 0]);
      h.add(new BoxGeometry(0.085, 0.024, 0.014), d.trim, [0, 0.33, 0.093], [1, 1, 1], [-0.22, 0, 0]);
      break;
    case 'hood':
    case 'cowl': {
      const c = d.head === 'hood' ? shaded(d.robe, mul(d.robe, 0.55)) : shaded(d.second, mul(d.second, 0.6));
      h.add(ball(), c, [0, 0.15, -0.045], [0.165, 0.18, 0.155]);
      // the hood's rim round the face
      h.add(new TorusGeometry(0.133, 0.034, 6, 14), c, [0, 0.135, 0.055], [1, 1.15, 1]);
      if (d.head === 'hood') {
        h.add(new ConeGeometry(0.1, 0.2, 7), c, [0, 0.31, -0.08], [1, 1, 1], [-0.6, 0, 0]);
        // the fanatic's iron mask: blank, one red rune, burning eyes
        h.add(ball(), 0x8a8078, [0, 0.12, 0.045], [0.108, 0.135, 0.105]);
        for (const sx of SIDES) {
          h.add(ball(), DARK, [sx * 0.045, 0.145, 0.134], [0.028, 0.018, 0.012]);
          h.add(bead(), d.spell!, [sx * 0.045, 0.145, 0.143], [0.012, 0.01, 0.007]);
        }
        h.add(new BoxGeometry(0.013, 0.12, 0.012), d.trim, [0, 0.085, 0.147], [1, 1, 1], [0.12, 0, 0]);
        h.add(new BoxGeometry(0.06, 0.012, 0.012), d.trim, [0, 0.075, 0.147], [1, 1, 1], [0.12, 0, 0]);
      } else h.add(ball(), hair, [0, 0.215, 0.05], [0.1, 0.055, 0.075]);
      break;
    }
    case 'antlers':
      h.add(new TorusGeometry(0.137, 0.02, 5, 12), 0x6a4c2e, [0, 0.205, -0.01], [1, 1, 1], [Math.PI / 2 - 0.1, 0, 0]);
      for (const sx of SIDES) {
        const p: V3[] = [[sx * 0.1, 0.23, -0.01], [sx * 0.19, 0.35, -0.04], [sx * 0.2, 0.49, -0.07], [sx * 0.27, 0.6, -0.05]];
        for (let i = 0; i < 3; i++) h.limb(p[i]!, p[i + 1]!, 0.024 - i * 0.005, 0.019 - i * 0.005, 0xcdb892, 5);
        h.limb(p[1]!, [sx * 0.28, 0.42, 0.03], 0.016, 0.006, 0xcdb892, 4);
        h.limb(p[2]!, [sx * 0.13, 0.59, -0.09], 0.014, 0.005, 0xcdb892, 4);
        for (const i of [0, 1]) h.add(featherGeo(), i ? 0x86943c : 0x6a8c3a, [sx * (0.11 - i * 0.04), 0.21, 0.07 + i * 0.035], [0.04, 0.012, 0.1], [-0.5, sx * (1.1 - i * 0.6), 0], true);
      }
      break;
    case 'leaves':
      h.add(ball(), hair, [0, 0.165, -0.03], [0.14, 0.13, 0.135]);
      for (let i = 0; i < 26; i++) {
        // a mane of leaves falling behind
        const a = Math.PI + (((i * 7) % 26) / 25 - 0.5) * 3.7;
        const row = Math.floor(i / 9);
        const c = mul(hairC, [1, 1.2, 0.82][i % 3]!);
        h.add(featherGeo(), (_x, _y, z) => (z > 0.6 ? mul(c, 0.75) : c), [Math.sin(a) * 0.12, 0.26 - row * 0.09, Math.cos(a) * 0.11 - 0.02], [0.062, 0.015, 0.22 * rig.vary(0.2)], [0.65 + row * 0.35, a, 0], true);
      }
      for (const sx of SIDES) {
        h.limb([sx * 0.07, 0.27, 0.0], [sx * 0.14, 0.41, -0.03], 0.018, 0.012, 0x6a4a30, 5);
        h.limb([sx * 0.14, 0.41, -0.03], [sx * 0.12, 0.52, -0.06], 0.012, 0.005, 0x6a4a30, 4);
        h.limb([sx * 0.12, 0.37, -0.02], [sx * 0.21, 0.43, 0.0], 0.011, 0.004, 0x6a4a30, 4);
        h.add(lowBall(), 0xf0a0c0, [sx * 0.1, 0.25, 0.08], [0.032, 0.026, 0.032]);
      }
      break;
  }
  rig.mesh(h, head);

  // ---- arms: wide sleeves, the weapon in the right hand
  const arms = [-1, 1].map((sx) => {
    const g = rig.pivot(trunk, [sx * 0.185, 0.3, 0], 'arm');
    const a = new Kit();
    const elbow: V3 = [sx * 0.07, -0.19, 0.01];
    const hand: V3 = [sx * HAND[0], HAND[1], HAND[2]];
    const wrist: V3 = [elbow[0] + (hand[0] - elbow[0]) * 0.8, elbow[1] + (hand[1] - elbow[1]) * 0.8, elbow[2] + (hand[2] - elbow[2]) * 0.8];
    a.limb([0, 0, 0], elbow, 0.068, 0.056, dryad ? skin : robe, 7);
    if (dryad) a.limb(elbow, hand, 0.044, 0.032, skin, 6);
    else {
      a.limb(elbow, wrist, 0.058, 0.1, robe, 9, 'none');
      a.limb([wrist[0], wrist[1] + 0.005, wrist[2] - 0.006], [wrist[0] + sx * 0.003, wrist[1] - 0.01, wrist[2] + 0.012], 0.103, 0.105, d.trim, 9, 'none');
      a.limb([elbow[0], elbow[1] - 0.02, elbow[2] + 0.02], hand, 0.03, 0.03, skin, 5, 'none');
    }
    a.add(ball(), skin, hand, [0.042, 0.046, 0.048]);
    if (sx < 0) {
      const [x, y, z] = hand;
      const staff = (top: number, wood: number): void => void a.limb([x, y - 0.46, z - 0.03], [x, y + top, z + 0.04], 0.018, 0.022, wood, 6);
      if (d.hand === 'crystal') {
        staff(0.6, 0x6a4a2c);
        for (const s of SIDES) a.limb([x, y + 0.57, z + 0.04], [x + s * 0.055, y + 0.68, z + 0.045], 0.018, 0.011, 0x6a4a2c, 5);
        a.add(new OctahedronGeometry(1), d.spell!, [x, y + 0.71, z + 0.045], [0.05, 0.085, 0.05]);
      } else if (d.hand === 'star') {
        staff(0.64, 0x3a2a4a);
        a.add(new TorusGeometry(0.085, 0.014, 5, 14), GOLD, [x, y + 0.75, z + 0.045]);
        a.add(ball(), d.spell!, [x, y + 0.75, z + 0.045], [0.052, 0.052, 0.052]);
        for (let i = 0; i < 6; i++) a.add(new ConeGeometry(0.016, 0.07, 4), GOLD, [x + Math.sin((i / 6) * Math.PI * 2) * 0.125, y + 0.75 + Math.cos((i / 6) * Math.PI * 2) * 0.125, z + 0.045], [1, 1, 1], [0, 0, -(i / 6) * Math.PI * 2]);
      } else if (d.hand === 'crook') {
        staff(0.52, 0x5c4228);
        const c: V3[] = [[0, 0.52, 0.04], [0.02, 0.64, 0.05], [0.11, 0.7, 0.06], [0.17, 0.62, 0.06], [0.12, 0.54, 0.06]];
        for (let i = 0; i < 4; i++) a.limb([x + c[i]![0], y + c[i]![1], z + c[i]![2]], [x + c[i + 1]![0], y + c[i + 1]![1], z + c[i + 1]![2]], 0.026 - i * 0.004, 0.022 - i * 0.004, 0x5c4228, 5);
        a.add(lowBall(), d.spell!, [x + 0.075, y + 0.6, z + 0.06], [0.036, 0.036, 0.036]);
        for (const i of [0, 1, 2]) a.add(featherGeo(), 0x7a9a3c, [x, y + 0.36 + i * 0.07, z + 0.03], [0.045, 0.012, 0.11], [-0.4, i * 2.1, 0], true);
      } else if (d.hand === 'sword') blade(a, hand, 0.5, [0.75, 0, 0.15]);
      else if (d.hand === 'dagger') {
        // a wavy sacrificial knife
        for (let i = 0; i < 4; i++) a.add(new BoxGeometry(0.036 - i * 0.006, 0.075, 0.012), STEEL, [x + (i % 2 ? 0.009 : -0.009), y + 0.09 + i * 0.06, z + 0.05 + i * 0.038], [1, 1, 1], [0.56, 0, i % 2 ? 0.25 : -0.25]);
        a.add(new BoxGeometry(0.11, 0.022, 0.03), d.trim, [x, y + 0.05, z + 0.025], [1, 1, 1], [0.56, 0, 0]);
      } else if (d.hand === 'mace') {
        a.limb([x, y - 0.12, z - 0.05], [x, y + 0.28, z + 0.12], 0.016, 0.018, 0x7a5a34, 6);
        a.add(ball(), GOLD, [x, y + 0.33, z + 0.14], [0.055, 0.06, 0.055]);
        for (let i = 0; i < 6; i++) a.add(new BoxGeometry(0.014, 0.12, 0.05), mul(GOLD, 0.85), [x + Math.sin((i / 6) * Math.PI * 2) * 0.055, y + 0.33, z + 0.14 + Math.cos((i / 6) * Math.PI * 2) * 0.055], [1, 1, 1], [0, (i / 6) * Math.PI * 2, 0]);
      } else if (d.hand === 'book') {
        a.add(new BoxGeometry(0.15, 0.03, 0.19), 0x7a2c2c, [x + 0.03, y + 0.035, z + 0.05], [1, 1, 1], [0.35, 0, 0]);
        a.add(new BoxGeometry(0.135, 0.03, 0.175), 0xf0e6cc, [x + 0.03, y + 0.052, z + 0.052], [1, 1, 1], [0.35, 0, 0]);
      }
    } else if (key === 'proc_acolyte') {
      a.add(new TorusGeometry(0.03, 0.009, 4, 9), GOLD, [hand[0], hand[1] - 0.09, hand[2] + 0.02]);
      a.limb([hand[0], hand[1] - 0.02, hand[2] + 0.01], [hand[0], hand[1] - 0.06, hand[2] + 0.02], 0.007, 0.007, 0x4a3222, 4, 'none');
    }
    rig.mesh(a, g);
    return g;
  });

  // ---- the spell over the left palm, and the archmage's circling stars
  const spells: Group[] = [];
  if (d.spell !== undefined) {
    const g = rig.pivot(arms[1]!, [HAND[0], HAND[1] + 0.12, HAND[2] + 0.03], 'spell');
    const s = new Kit();
    s.add(new OctahedronGeometry(0.045), lerpHex(d.spell, 0xffffff, 0.45), [0, 0, 0]);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      s.add(new OctahedronGeometry(0.018), d.spell, [Math.sin(a) * 0.078, (i % 2 ? 1 : -1) * 0.02, Math.cos(a) * 0.078]);
    }
    rig.mesh(s, g);
    spells.push(g);
  }
  const orbit = key === 'proc_archmage' ? rig.pivot(rig.inner, [0, 1.0, 0], 'orbit') : undefined;
  if (orbit) {
    const s = new Kit();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      s.add(new OctahedronGeometry(0.045), d.spell!, [Math.sin(a) * 0.42, (i - 1) * 0.07, Math.cos(a) * 0.42], [0.8, 1.4, 0.8]);
    }
    rig.mesh(s, orbit);
  }

  const ph = rig.rnd() * 6;
  let phase = 0;
  const staffed = d.hand === 'crystal' || d.hand === 'star' || d.hand === 'crook';
  return rig.finish(1.3, (dr, t, alive, fall) => {
    phase += dr.dt * 7 * dr.move;
    const st = Math.sin(phase) * dr.move * alive;
    rig.inner.position.set(0, Math.abs(st) * 0.02 - (HIP - 0.22) * fall, 0.2 * dr.atk - 0.08 * dr.hit * alive);
    rig.inner.rotation.set(-1.2 * fall, 0, 0.05 * dr.wob);
    feet.forEach((g, i) => (g.rotation.x = (i ? -1 : 1) * st * 0.42));
    skirt.rotation.set(0.1 * dr.move * alive + 0.05 * dr.atk, st * 0.12, Math.sin(t * 1.1 + ph) * 0.012 * alive + st * 0.05);
    const br = 1 + Math.sin(t * 1.7 + ph) * 0.012 * alive;
    trunk.scale.set(br, 1, br);
    trunk.rotation.set(0.08 * dr.move + 0.26 * dr.atk - 0.14 * dr.cast + 0.12 * dr.wob, Math.sin(t * 0.6 + ph) * 0.05 * alive - 0.35 * dr.atk, 0);
    head.rotation.set(-0.1 * dr.atk - 0.2 * dr.cast + Math.sin(t * 0.8 + ph) * 0.04 * alive + 0.3 * fall, Math.sin(t * 0.45 + ph) * 0.22 * alive * (1 - dr.cast) + 0.25 * dr.atk, 0);
    const swing = Math.sin(dr.atk * Math.PI);
    // A staff is planted and lifted; a blade or mace swings.
    arms[0]!.rotation.set((staffed ? -0.05 : -0.2) - (staffed ? 0.7 : 1.7) * swing - 0.4 * dr.atk - (staffed ? 0.75 : 1.3) * dr.cast + st * 0.15 + Math.sin(t * 1.2 + ph) * 0.03 * alive, 0, -0.06 - 0.25 * dr.cast - 0.2 * fall);
    arms[1]!.rotation.set(-0.42 * (d.spell !== undefined ? 1 : 0.3) - 1.05 * dr.cast - 0.5 * dr.atk - st * 0.2 + Math.sin(t * 1.3 + ph + 1) * 0.05 * alive, 0, 0.08 + 0.35 * dr.cast + 0.2 * fall);
    for (const g of spells) {
      g.rotation.y = t * 2.4;
      g.position.y = HAND[1] + 0.12 + Math.sin(t * 2.6 + ph) * 0.015 + 0.06 * dr.cast;
      g.scale.setScalar(Math.max(0.001, (1 + 1.6 * dr.cast) * (1 - fall)));
    }
    if (orbit) {
      orbit.rotation.y = t * 0.9 + 3 * dr.cast;
      orbit.scale.setScalar(Math.max(0.001, 1 - fall));
    }
  });
}

export function buildCasterBody(key: CasterKey, seed: number, tint?: number): ProcBody {
  return buildCaster(seed, key, tint);
}

import type { BufferGeometry } from 'three';
import { GeoBuilder } from '../gb';
import type { ThemeLook } from '../themeLooks';
import { blob, lathe, mergeGeos, mixHex, ribbon, rng } from '../procgeo';
import { palette } from './shared';
import type { CommonGeo } from './shared';

const build = (g: GeoBuilder): BufferGeometry | null => g.build();

const flame = (g: GeoBuilder, x: number, y: number, z: number, s: number): void => {
  g.cone(0.13 * s, 0.42 * s, 6, 0xffffff, { x, y: y + 0.2 * s, z, shade: 1.0 });
  g.cone(0.08 * s, 0.3 * s, 5, 0xffffff, { x: x + 0.02 * s, y: y + 0.17 * s, z, rz: 0.2, shade: 1.9 });
};

/** Candles: 3-5 wax candles of different heights with melted lips and drips on a small pewter dish in a wax puddle; each has a flame. */
export function candles(look: ThemeLook, variant: number): CommonGeo {
  const p = palette(look);
  const r = rng(6101 + variant * 457);
  const g = new GeoBuilder();
  const glow = new GeoBuilder();
  const wax = 0xfff2d0;
  const pewter = mixHex(p.iron, 0xd8d8e4, 0.6);
  g.cyl(0.5, 0.44, 0.05, 10, pewter, { y: 0.025 });
  g.cyl(0.41, 0.41, 0.03, 10, mixHex(pewter, 0x000000, 0.2), { y: 0.052 });
  g.cyl(0.34, 0.38, 0.03, 8, 0xe2d8b8, { y: 0.07, x: 0.02, sx: 1.1 }); // wax puddle
  const n = 3 + (variant % 3);
  const spots: [number, number, number][] = [[-0.12, 0.05, 0.78], [0.18, -0.1, 0.52], [0.04, 0.26, 0.36], [-0.27, -0.2, 0.28], [0.3, 0.22, 0.22]];
  for (let i = 0; i < n; i++) {
    const [x, z, h0] = spots[(i + variant) % 5]!;
    const h = h0 * (0.9 + r() * 0.2);
    g.cyl(0.075, 0.09, h, 6, i % 2 ? wax : 0xf2e6c4, { x, z, y: 0.07 + h / 2, shade: 1.25 });
    g.cyl(0.075, 0.075, 0.03, 6, 0xd8cca8, { x, z, y: 0.07 + h - 0.01 }); // melted lip
    for (let d = 0; d < 2; d++) {
      const a = r() * 6.28, dl = 0.1 + r() * 0.2;
      g.cone(0.025, dl, 4, wax, { x: x + Math.cos(a) * 0.075, z: z + Math.sin(a) * 0.075, y: 0.07 + h - dl / 2 - 0.02, rx: Math.PI }); // drip
    }
    flame(glow, x, 0.07 + h + 0.02, z, 0.55);
  }
  return { lit: build(g), glow: build(glow), glowKind: 'flame' };
}

/**
 * Sack: a lumpy noise-displaced bag with a gathered, tied neck (rope band, tuft), a soft fold across the belly and a seam.
 * Variants: upright, slumped with a grain spill, two sacks with a spill. ~260-380 triangles.
 */
export function sack(look: ThemeLook, variant: number): CommonGeo {
  const p = palette(look);
  const r = rng(7101 + variant * 389);
  const cloth = mixHex(0xb49c6c, p.wood, 0.1);
  const clothDark = mixHex(cloth, p.woodDark, 0.4);
  const rope = mixHex(p.woodDark, 0x7a5a30, 0.5);
  const grain = 0xe0c068;
  const parts: BufferGeometry[] = [];
  const one = (x: number, z: number, s: number, lean: number, yaw: number, c: number): void => {
    const g = new GeoBuilder();
    const ty = 0.52 * s;
    g.cyl(0.08 * s, 0.17 * s, 0.2 * s, 6, clothDark, { y: ty, shade: 1.0 }); // gathered neck
    g.cyl(0.115 * s, 0.115 * s, 0.045 * s, 6, rope, { y: ty + 0.04 * s }); // tie
    g.cone(0.14 * s, 0.2 * s, 6, c, { y: ty + 0.2 * s, rz: 0.3, rx: -0.2, shade: 0.95 }); // tuft above the tie
    g.box(0.02 * s, 0.4 * s, 0.015, clothDark, { x: 0.0, z: 0.27 * s, y: 0.3 * s, shade: 0.8 }); // seam
    const body = blob(0.32 * s, c, 9 + variant + Math.floor(x * 7), { y: 0.3 * s, sy: 1.05, sx: 0.95, amp: 0.2, floor: -0.62, under: 0.6, detail: 1, top: mixHex(c, 0xffffff, 0.14), topMix: 0.6 });
    const fold = blob(0.17 * s, clothDark, 31, { y: 0.28 * s, z: 0.26 * s, sx: 1.8, sy: 0.28, sz: 0.5, amp: 0.1, under: 0.8 });
    const grp = [g.build() as BufferGeometry, body, fold];
    const m = mergeGeos(grp)!;
    m.rotateZ(lean);
    m.rotateY(yaw);
    m.translate(x, 0, z);
    parts.push(m);
  };
  if (variant === 0) one(0, 0, 1.05, 0.04, r() * 1.5, cloth);
  else if (variant === 1) {
    one(-0.12, -0.08, 1.0, 0.07, 0.5, cloth);
    one(0.12, 0.2, 0.95, 1.2, 1.2, mixHex(cloth, 0x000000, 0.08)); // slumped on its side
  } else {
    one(-0.25, -0.15, 0.95, 0.05, 0.3, cloth);
    one(0.3, 0.05, 0.85, -0.05, 1.7, mixHex(cloth, p.wood, 0.15));
  }
  if (variant > 0) {
    // spilled grain: a low mound with scattered kernels
    parts.push(blob(0.22, grain, 3, { x: 0.35, z: 0.5, y: 0.03, sy: 0.3, sx: 1.2, amp: 0.2, floor: -0.2, under: 0.7 }));
    const g = new GeoBuilder();
    for (let i = 0; i < 6; i++) g.octa(0.03, grain, { x: 0.15 + r() * 0.5, z: 0.3 + r() * 0.5, y: 0.02, shade: 0.9 + r() * 0.2, sy: 0.7 });
    parts.push(g.build() as BufferGeometry);
  }
  return { lit: mergeGeos(parts), glow: null };
}

/**
 * Clay pot: a lathed profile (foot, belly, neck, flared rim with a lip) with a decorative band and a darker mouth. Variant 1 is
 * cracked with dark fissure lines, variant 2 is shattered: a wedge missing from the wall and the shard lying beside it. ~150 triangles.
 */
export function pot(look: ThemeLook, variant: number): CommonGeo {
  const p = palette(look);
  const r = rng(8101 + variant * 523);
  const clay = mixHex(p.clay, 0xd08850, 0.55);
  const band = mixHex(clay, 0x3a2418, 0.45);
  const light = mixHex(clay, 0xffffff, 0.14);
  const prof: [number, number][] = [[0, 0.0], [0.17, 0.0], [0.21, 0.05], [0.31, 0.2], [0.35, 0.36], [0.3, 0.52], [0.2, 0.62], [0.2, 0.69], [0.26, 0.76], [0.24, 0.78], [0.17, 0.7], [0.14, 0.55], [0, 0.52]];
  const gap = variant === 2 ? 1.15 : 0;
  const body = lathe(prof, 9, (t) => (t > 0.86 ? light : t < 0.12 ? mixHex(clay, 0x000000, 0.15) : t > 0.55 && t < 0.62 ? band : clay), gap ? 0.4 : 0, gap ? Math.PI * 2 - gap : Math.PI * 2);
  const g = new GeoBuilder();
  const parts: BufferGeometry[] = [body];
  // painted band around the belly
  g.cyl(0.346, 0.352, 0.05, 9, band, { y: 0.33 });
  g.cyl(0.33, 0.337, 0.03, 9, light, { y: 0.4 });
  if (variant === 1) {
    for (let i = 0; i < 3; i++) g.box(0.02, 0.26, 0.012, 0x4a3020, { x: Math.sin(0.5) * 0.345, z: Math.cos(0.5) * 0.345, y: 0.5 - i * 0.14, rx: 0, ry: 0.5, rz: (i % 2 ? 1 : -1) * 0.5, shade: 1 });
  }
  if (variant === 2) {
    // the missing wall piece, lying on the floor
    g.box(0.3, 0.04, 0.26, clay, { x: 0.52, z: -0.22, y: 0.05, ry: 0.5, rz: 0.15, rx: 0.12 });
    g.box(0.18, 0.04, 0.14, light, { x: 0.68, z: 0.05, y: 0.04, ry: 1.1, rz: -0.1 });
    for (let i = 0; i < 3; i++) g.ico(0.04 + r() * 0.03, 0, i % 2 ? clay : light, { x: 0.3 + r() * 0.5, z: 0.3 + r() * 0.3, y: 0.03, sy: 0.6 });
  }
  parts.push(g.build() as BufferGeometry);
  const m = mergeGeos(parts)!;
  if (variant === 1) m.rotateZ(0.06);
  return { lit: m, glow: null };
}

/**
 * Ashes: a dead fire pit: a ring of noise-displaced stones round a grey ash bed, three charred logs (stretched noisy blobs with
 * lighter ends), and a few live embers (the glow part). ~420 triangles.
 */
export function ashes(look: ThemeLook, variant: number): CommonGeo {
  const p = palette(look);
  const r = rng(9101 + variant * 401);
  const parts: BufferGeometry[] = [];
  const nStones = 8 + (variant % 2);
  for (let i = 0; i < nStones; i++) {
    const a = (i / nStones) * Math.PI * 2 + r() * 0.2;
    const rr = 0.46 + r() * 0.05;
    const c = i % 3 === 0 ? mixHex(p.stone, p.stoneDark, 0.4) : i % 3 === 1 ? p.stone : mixHex(p.stone, 0xffffff, 0.2);
    parts.push(blob(0.12 + r() * 0.05, c, 20 + i + variant * 9, { x: Math.cos(a) * rr, z: Math.sin(a) * rr, y: 0.06, sy: 0.7, sx: 1.2, ry: -a, floor: -0.4, amp: 0.25, under: 0.5 }));
  }
  const g = new GeoBuilder();
  g.cyl(0.4, 0.42, 0.03, 9, 0xa8a29c, { y: 0.015, shade: 1.2 }); // ash bed
  g.cyl(0.26, 0.28, 0.02, 7, 0x6e6a68, { x: 0.05, z: -0.04, y: 0.035 }); // darker core
  parts.push(g.build() as BufferGeometry);
  const logs: [number, number, number, number][] = [[0, 0.04, 0.6, 0.0], [0.1, -0.06, 0.52, 1.9], [-0.1, 0.08, 0.46, -1.1]];
  logs.forEach(([x, z, l, ry], i) => {
    parts.push(blob(0.5, i === 1 ? 0x5e4c40 : 0x4e4038, 41 + i + variant, { x, z, y: 0.1 + i * 0.03, sx: l, sy: 0.17, sz: 0.2, ry: ry + variant * 0.3, rz: (i - 1) * 0.08, amp: 0.18, detail: 1, under: 0.7, top: 0x8a7a6c, topMix: 0.5 }));
  });
  const glow = new GeoBuilder();
  for (const [x, z] of [[0.08, 0.05], [-0.1, -0.06], [0.0, -0.14], [-0.04, 0.12]] as const) glow.ico(0.05, 0, 0xffffff, { x, z, y: 0.13, sy: 0.6 });
  return { lit: mergeGeos(parts), glow: glow.build(), glowKind: 'steady' };
}

/**
 * Husk: the dried silk cocoon of a victim, lying along z: a stretched noisy shell wrapped in cross bands of silk, split along the
 * top to show a hollow (sienna) inside with ribs and a skull peeking out of the head end, and silk strands anchoring it to the floor.
 * ~330 triangles.
 */
export function husk(_look: ThemeLook, variant: number): CommonGeo {
  const r = rng(10101 + variant * 349);
  const silk = 0xe2dfd2, silkDark = 0xc2bda8;
  const parts: BufferGeometry[] = [];
  parts.push(blob(0.5, silk, 61 + variant, { y: 0.3, sx: 0.56, sy: 0.55, sz: 1.5, amp: 0.14, detail: 1, floor: -0.55, under: 0.6, top: 0xf6f4ea, topMix: 0.7, ry: (r() - 0.5) * 0.1 }));
  const g = new GeoBuilder();
  // silk wrapping bands (ellipse radius follows the shell)
  for (let i = 0; i < 5; i++) {
    const z = -0.55 + i * 0.3;
    const e = Math.sqrt(Math.max(0.05, 1 - Math.pow(z / 0.78, 2)));
    g.cyl(0.29 * e + 0.015, 0.29 * e + 0.015, 0.05, 8, i % 2 ? silkDark : 0xf0eee2, { y: 0.3, z, rx: Math.PI / 2, sz: 0.98, sx: 1, shade: 1.0 });
  }
  // split along the top: darker hollow, pale lips and ribs showing
  g.box(0.1, 0.03, 0.86, 0x7a634a, { y: 0.545, z: -0.02, shade: 1.0 });
  for (const s of [-1, 1]) g.box(0.07, 0.04, 0.84, silkDark, { x: s * 0.085, y: 0.535, z: -0.02, rz: s * 0.5, shade: 0.9 });
  for (let i = 0; i < 4; i++) g.box(0.24, 0.03, 0.035, 0xd8ceb0, { y: 0.56, z: -0.22 + i * 0.12, rz: 0.0, shade: 1.0 });
  // skull at the head end
  g.ico(0.15, 0, 0xdcd4bc, { y: 0.34, z: -0.8, sy: 0.9, sz: 1.1, shade: 1.0 });
  g.box(0.1, 0.07, 0.07, 0xc8c0a6, { y: 0.27, z: -0.93 }); // jaw
  for (const s of [-1, 1]) g.ico(0.034, 0, 0x4a4036, { x: s * 0.06, y: 0.37, z: -0.93 });
  parts.push(g.build() as BufferGeometry);
  // silk anchor strands across the floor
  const ends: [number, number][] = [[-0.85, -0.55], [0.8, -0.45], [-0.8, 0.5], [0.85, 0.6], [0.0, 1.0]];
  for (const [ex, ez] of ends) parts.push(ribbon([ex * 0.35, 0.18, ez * 0.5], [ex, 0.02, ez], 0.05, 0xe8e6dc));
  return { lit: mergeGeos(parts), glow: null };
}

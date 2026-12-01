import { GeoBuilder } from '../gb';
import { rng } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

const STRAW = 0xd4b868;
const ROPE = 0xb89a64;
const SHAFT = 0xcdbf9a;

/** Per variant: which arm is gone (0 none, -1 left, 1 right), extra straw tufts, arrows stuck in, a practice sword, head tilt. */
interface DummyCfg { arm: -1 | 0 | 1; tufts: number; arrows: number; sword: boolean; tilt: number; seed: number }
const CONFIGS: DummyCfg[] = [
  { arm: 0, tufts: 0, arrows: 1, sword: true, tilt: 0, seed: 1 },
  { arm: 1, tufts: 5, arrows: 2, sword: false, tilt: 0.12, seed: 2 },
  { arm: 0, tufts: 5, arrows: 3, sword: false, tilt: -0.18, seed: 3 },
  { arm: -1, tufts: 3, arrows: 3, sword: true, tilt: 0.06, seed: 4 },
];

/**
 * Training dummy facing +Z: crossed-foot base, post, crossbar arms with straw hands, a banded straw torso, sack head and a
 * red-and-white target patch. Variants (0..3) add straw tufts bursting from the torso, more arrows stuck in the target and
 * body, a leaning head, and one with a missing arm (a splintered stump with straw hanging out).
 */
export function buildDummy(look: ThemeLook, vi = 0): PG {
  const cfg = CONFIGS[vi % CONFIGS.length]!;
  const r = rng(cfg.seed * 31);
  const p = look.prop;
  const g = new GeoBuilder();
  g.box(0.9, 0.1, 0.16, p.woodDark, { y: 0.05 }); // cross feet
  g.box(0.16, 0.1, 0.9, p.woodDark, { y: 0.05 });
  g.box(0.12, 0.12, 0.3, p.wood, { x: 0.3, y: 0.15, rz: 0.5, shade: 0.9 }); // brace
  g.cyl(0.09, 0.11, 2.0, 6, p.wood, { y: 1.0, shade: 1.0 }); // post
  if (cfg.arm === 0) g.box(1.45, 0.11, 0.11, p.wood, { y: 1.5, shade: 1.1 }); // crossbar arms
  else {
    const keep = -cfg.arm; // side that keeps its arm
    g.box(0.8, 0.11, 0.11, p.wood, { x: keep * 0.36, y: 1.5, shade: 1.1 });
    const gone = cfg.arm; // splintered stump and a few straws, plus the arm lying on the floor
    for (let k = 0; k < 3; k++) g.cone(0.035, 0.2 + 0.08 * k, 4, 0xc8aa78, { x: gone * 0.0 + gone * 0.12, y: 1.5 + (k - 1) * 0.04, z: (k - 1) * 0.04, rz: -gone * Math.PI / 2, shade: 1.1 });
    g.box(0.7, 0.1, 0.1, p.wood, { x: gone * 0.75, y: 0.1, z: 0.45, ry: 0.5 * gone, rz: 0.05, shade: 1.0 });
    g.cyl(0.13, 0.11, 0.26, 7, STRAW, { x: gone * 1.15, y: 0.12, z: 0.65, rz: Math.PI / 2, ry: 0.5 * gone, shade: 1.0 });
  }
  for (const sx of [-1, 1]) {
    if (cfg.arm === sx) continue;
    g.cyl(0.15, 0.13, 0.28, 7, STRAW, { x: sx * 0.76, y: 1.5, rz: Math.PI / 2, shade: 1.0 }); // straw hand
    for (let k = 0; k < 3; k++) g.cone(0.03, 0.16, 4, STRAW, { x: sx * (0.93 + k * 0.01), y: 1.44 + k * 0.06, z: (k - 1) * 0.06, rz: -sx * (Math.PI / 2 + 0.2 * k), shade: 1.1 }); // straw tufts
    g.cyl(0.07, 0.07, 0.07, 6, ROPE, { x: sx * 0.62, y: 1.5, rz: Math.PI / 2, shade: 1.0 }); // wrist binding
  }
  g.cyl(0.36, 0.3, 0.85, 8, STRAW, { y: 1.35, shade: 0.98 }); // straw torso
  for (const y of [1.08, 1.34, 1.6]) g.cyl(0.375, 0.375, 0.05, 8, ROPE, { y, shade: 1.0 }); // rope bands
  // head, tilted a little around the neck tie
  g.sphere(0.27, 8, 6, 0xe2d2a4, { x: cfg.tilt * 0.6, y: 2.03, shade: 1.05 }); // sack head
  g.cone(0.08, 0.14, 5, 0xe2d2a4, { x: cfg.tilt * 0.9, y: 2.33, rz: -cfg.tilt, shade: 1.1 }); // tied-off top
  g.box(0.28, 0.05, 0.28, ROPE, { y: 1.8, shade: 1.0 }); // neck tie
  g.box(0.14, 0.03, 0.03, 0x4a3a28, { x: -0.08 + cfg.tilt * 0.6, y: 2.06, z: 0.255, shade: 1.2 }); // stitched face marks
  g.box(0.14, 0.03, 0.03, 0x4a3a28, { x: 0.08 + cfg.tilt * 0.6, y: 2.06, z: 0.255, shade: 1.2 });
  // target patch on the chest
  g.cyl(0.25, 0.25, 0.04, 12, 0xb02a22, { y: 1.38, z: 0.33, rx: Math.PI / 2 });
  g.cyl(0.17, 0.17, 0.05, 12, 0xeee0b8, { y: 1.38, z: 0.33, rx: Math.PI / 2 });
  g.cyl(0.09, 0.09, 0.06, 10, 0xb02a22, { y: 1.38, z: 0.33, rx: Math.PI / 2 });
  // straw bursting out of split seams
  for (let k = 0; k < cfg.tufts; k++) {
    const a = (k / cfg.tufts) * Math.PI * 2 + r() * 0.5;
    const y = 1.0 + 0.55 * r();
    g.cone(0.03, 0.18 + 0.1 * r(), 4, k % 2 ? STRAW : 0xe4cc84, { x: Math.cos(a) * 0.33, y, z: Math.sin(a) * 0.33, rz: -Math.cos(a) * 1.1, rx: Math.sin(a) * 1.1, shade: 1.1 });
  }
  if (cfg.tufts > 4) for (let k = 0; k < 2; k++) g.cone(0.03, 0.16, 4, STRAW, { x: (r() - 0.5) * 0.5, y: 0.04, z: 0.2 + 0.4 * r(), rz: 1.5 * (r() - 0.5), rx: 1.4, shade: 1.0 }); // fallen straw
  // arrows stuck in the target and body
  const spots: [number, number, number][] = [[0.18, 1.5, 0.45], [-0.1, 1.3, 0.4], [0.06, 1.2, 0.4], [-0.25, 1.55, 0.3]];
  for (let k = 0; k < cfg.arrows; k++) {
    const [x, y, z] = spots[k]!;
    g.box(0.025, 0.025, 0.45, SHAFT, { x, y, z, ry: 0.2 - 0.15 * k, rx: 0.15 - 0.1 * k });
    g.box(0.1, 0.1, 0.02, k % 2 ? 0x2a5aa8 : 0xc0302a, { x: x + 0.02, y: y + 0.02, z: z + 0.22, shade: 1.0 });
  }
  if (cfg.sword) g.box(0.08, 0.9, 0.03, p.wood, { x: -0.38, y: 0.5, z: 0.3, rz: 0.12, rx: 0.1, shade: 1.15 }); // wooden practice sword
  return { lit: g.build(), glow: null };
}

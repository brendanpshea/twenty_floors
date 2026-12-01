import { GeoBuilder } from '../gb';
import { Soup, bezier, lift, mixc, rgb, tube } from '../procgeoTheme';
import type { PG, V3 } from '../procgeoTheme';
import { mergeGeos } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/** Bent bars as [bar index, bulge in z (+ toward the viewer, - inward)]; missing bars are skipped; rust 0..1 tints the iron. */
interface BarsCfg { bent: [number, number][]; missing: number[]; rust: number; skeleton: boolean }
const CONFIGS: BarsCfg[] = [
  { bent: [[3, 0.5]], missing: [], rust: 0, skeleton: false },
  { bent: [[2, 0.55], [4, 0.4], [5, -0.4]], missing: [], rust: 0.3, skeleton: false },
  { bent: [[1, 0.6]], missing: [4], rust: 0.8, skeleton: false },
  { bent: [[3, -0.35]], missing: [], rust: 0.55, skeleton: true },
];

/**
 * Cage front (2.0 wide, ~2.5 tall): stone sill and lintel the bars are socketed into, round bars with knobbed tips and two
 * cross bands. Variants (0..3): one bar bent outward; three bent bars; a rusted cage with a bar torn out; a rusted cage with
 * a skeleton slumped inside against the bars.
 */
export function buildIronBars(look: ThemeLook, vi = 0): PG {
  const cfg = CONFIGS[vi % CONFIGS.length]!;
  const p = look.prop;
  const iron = lift(mixc(rgb(p.iron), rgb(0x8a4a28), cfg.rust).reduce((h, v, i) => h | (Math.round(Math.min(1, v) * 255) << (16 - 8 * i)), 0), 0.3);
  const g = new GeoBuilder();
  g.box(2.1, 0.22, 0.4, p.stone, { y: 0.11, shade: 1.0 }); // sill
  g.box(2.1, 0.06, 0.44, p.stoneDark, { y: 0.24, shade: 1.1 });
  g.box(2.1, 0.24, 0.4, p.stone, { y: 2.38, shade: 1.0 }); // lintel
  g.box(2.1, 0.06, 0.44, p.stoneDark, { y: 2.24, shade: 1.1 });
  g.box(1.9, 0.07, 0.09, iron, { y: 0.9, shade: 1.15 }); // cross bands
  g.box(1.9, 0.07, 0.09, iron, { y: 1.7, shade: 1.15 });
  const bentAt = new Map(cfg.bent);
  for (let i = 0; i < 7; i++) {
    const x = -0.9 + i * 0.3;
    if (cfg.missing.includes(i)) {
      g.cyl(0.04, 0.04, 0.35, 6, iron, { x, y: 0.5, rz: 0.12, shade: 1.05 }); // sawn-off stump at the sill
      g.cyl(0.04, 0.04, 0.3, 6, iron, { x, y: 2.05, rz: -0.1, shade: 1.05 }); // and at the lintel
      continue;
    }
    if (bentAt.has(i)) continue;
    g.cyl(0.04, 0.04, 2.0, 6, iron, { x, y: 1.25, shade: 1.1 });
    g.sphere(0.06, 5, 3, iron, { x, y: 0.31, shade: 1.3 }); // socket collars
    g.sphere(0.06, 5, 3, iron, { x, y: 2.19, shade: 1.3 });
  }
  // bent bars: bulge toward the viewer (+z) or inward (-z) between the bands, ends still socketed
  const s = new Soup();
  const c = rgb(iron);
  for (const [i, bulge] of bentAt) {
    const x0 = -0.9 + i * 0.3;
    const pts: V3[] = [];
    const P: V3[] = [[x0, 0.3, 0], [x0 + 0.02, 1.0, bulge * 0.9], [x0 - 0.02, 1.5, bulge], [x0, 2.2, 0]];
    for (let k = 0; k <= 6; k++) pts.push(bezier(P[0]!, P[1]!, P[2]!, P[3]!, k / 6));
    tube(s, pts, pts.map(() => 0.042), 6, { color: (t) => [c[0] * (1.05 + 0.15 * t), c[1] * (1.05 + 0.15 * t), c[2] * (1.05 + 0.15 * t)] });
    g.sphere(0.06, 5, 3, iron, { x: x0, y: 2.19, shade: 1.3 });
    g.sphere(0.06, 5, 3, iron, { x: x0, y: 0.31, shade: 1.3 });
  }
  if (cfg.skeleton) {
    // a prisoner long dead, slumped on the floor behind the bars
    const bone = p.bone;
    const z = -0.2;
    g.box(0.34, 0.1, 0.2, bone, { x: -0.25, y: 0.3, z, ry: 0.2, shade: 1.0 }); // pelvis
    g.box(0.24, 0.3, 0.14, bone, { x: -0.15, y: 0.5, z, rz: -0.5, shade: 1.05 }); // ribcage, leaning
    for (const k of [0, 2]) g.box(0.3, 0.03, 0.16, 0xcfc8b0, { x: -0.15 + k * 0.03, y: 0.44 + k * 0.08, z: z + 0.01, rz: -0.5, shade: 1.1 }); // ribs
    g.sphere(0.1, 6, 4, bone, { x: 0.0, y: 0.68, z, sy: 0.9, shade: 1.15 }); // skull lolling to the side
    g.box(0.45, 0.06, 0.07, bone, { x: -0.5, y: 0.22, z: z + 0.1, ry: 0.4, shade: 1.0 }); // thigh
    g.box(0.07, 0.06, 0.4, bone, { x: -0.72, y: 0.1, z: z + 0.25, ry: 0.2, shade: 0.95 }); // shin
    g.box(0.06, 0.06, 0.38, bone, { x: -0.1, y: 0.2, z: z + 0.14, rx: 0.2, shade: 1.0 }); // arm reaching for the bars
    g.box(0.1, 0.04, 0.06, 0x6a5a38, { x: 0.35, y: 0.28, z: z + 0.1, shade: 1.0 }); // a rusted shackle link
  }
  return { lit: mergeGeos(g.build(), s.geo()), glow: null };
}

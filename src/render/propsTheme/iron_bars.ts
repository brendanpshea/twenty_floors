import { Color } from 'three';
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
  { bent: [[5, -0.35]], missing: [], rust: 0.55, skeleton: true },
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
    g.cyl(0.04, 0.04, 2.0, 5, iron, { x, y: 1.25, shade: 1.1 });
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
    // a prisoner long dead, slumped against the bars between two of them (x -0.45), skull up at the bars and one arm hanging out
    // through the gap onto the sill; bones lifted toward white so it reads at game zoom
    const bone = new Color(p.bone).lerp(new Color(0xffffff), 0.4).getHex();
    const dim = new Color(bone).multiplyScalar(0.82).getHex();
    const x0 = -0.45, K = 1.6; // about a metre and a half of dead man: x, y and every size scale up, depths (z) keep their place
    const bx = (w: number, h: number, d: number, col: number, o: { x?: number; y: number; z: number; rx?: number; ry?: number; shade?: number }): void => {
      g.box(w * K, h * K, d * K, col, { ...o, x: x0 + ((o.x ?? x0) - x0) * K, y: o.y * K });
    };
    bx(0.34, 0.14, 0.22, dim, { y: 0.12, z: -0.5, ry: 0.1, shade: 1.0 }); // pelvis
    bx(0.3, 0.42, 0.2, bone, { y: 0.45, z: -0.42, rx: 0.3, shade: 1.1 }); // ribcage, leaning to the bars
    bx(0.38, 0.035, 0.24, 0xf8f2e0, { y: 0.4, z: -0.4, rx: 0.3, shade: 1.2 }); // ribs
    g.sphere(0.16 * K, 6, 3, 0xf6f0de, { x: x0 + 0.06, y: 0.86 * K, z: -0.18, sy: 0.92, shade: 1.25 }); // skull, resting on the bars
    bx(0.15, 0.08, 0.12, bone, { x: x0 + 0.04, y: 0.73, z: -0.14, shade: 1.1 }); // jaw
    g.box(0.1, 0.1, 0.03, 0x1a1410, { x: x0 - 0.05, y: 0.9 * K, z: -0.0 }); // sockets
    g.box(0.1, 0.1, 0.03, 0x1a1410, { x: x0 + 0.17, y: 0.9 * K, z: -0.0 });
    bx(0.08, 0.08, 0.5, bone, { x: x0 + 0.04, y: 0.58, z: -0.08, rx: -0.5, shade: 1.1 }); // arm reaching through the bars
    g.box(0.11, 0.11, 0.5, bone, { x: x0 + 0.06, y: 0.5, z: 0.2, rx: -0.4, shade: 1.1 }); // forearm onto the sill
    g.box(0.16, 0.05, 0.18, 0xf8f2e0, { x: x0 + 0.06, y: 0.34, z: 0.46, ry: 0.3, shade: 1.15 }); // hand
    for (const sx of [-0.1, 0.12]) bx(0.09, 0.09, 0.46, bone, { x: x0 + sx, y: 0.3, z: -0.32, rx: -0.55, shade: 1.05 }); // thigh, knee up
  }
  return { lit: mergeGeos(g.build(), s.geo()), glow: null };
}

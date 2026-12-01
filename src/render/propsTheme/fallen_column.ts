import { GeoBuilder } from '../gb';
import { rng } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/** Per variant: x positions of the breaks along the shaft, the sideways slip (z) and turn of each drum after a break, chip count. */
interface ColCfg { breaks: number[]; slip: number[]; turn: number[]; chips: number; seed: number }
const CONFIGS: ColCfg[] = [
  { breaks: [0.2], slip: [0, 0.3], turn: [0, 0.18], chips: 6, seed: 33 },
  { breaks: [-0.1, 0.55], slip: [0, 0.14, -0.22], turn: [0, -0.12, 0.25], chips: 4, seed: 34 },
  { breaks: [-0.55], slip: [0, 0.42], turn: [0, 0.35], chips: 9, seed: 35 },
  { breaks: [-0.25, 0.1, 0.5], slip: [0, 0.1, 0.3, -0.12], turn: [0, 0.08, -0.2, 0.3], chips: 3, seed: 36 },
];

/**
 * Column toppled along X (~2.0 long, 0.66 thick), broken into drums: a base end with its plinth, then one to three broken
 * drums that have slipped sideways and turned, ending in the capital. Fresh pale stone at each break, moss on top, chips about.
 * Variants (0..3) move the break, change the drum count and the chip scatter.
 */
export function buildFallenColumn(look: ThemeLook, vi = 0): PG {
  const cfg = CONFIGS[vi % CONFIGS.length]!;
  const p = look.prop;
  const r = rng(cfg.seed);
  const g = new GeoBuilder();
  const R = 0.31;
  const fresh = 0xcfc6b0;
  const flutes = (x: number, len: number, z = 0, ry = 0): void => {
    const nf = len < 0.5 ? 3 : 5;
    for (let k = 0; k < nf; k++) {
      const a = -0.9 + k * (nf === 3 ? 0.9 : 0.45); // flutes on the visible upper half
      g.box(len, 0.03, 0.03, p.stoneDark, { x, y: R + Math.sin(a + Math.PI / 2) * R * 0.97, z: z + Math.cos(a + Math.PI / 2) * R * 0.97, ry, shade: 0.8 });
    }
  };
  // base end: plinth block, base ring
  g.box(0.5, 0.18, 0.74, p.stoneDark, { x: -0.95, y: 0.09, shade: 1.0 });
  g.cyl(R + 0.07, R + 0.07, 0.14, 10, p.stoneDark, { x: -0.7, y: R + 0.02, rz: Math.PI / 2, shade: 1.1 }); // base torus ring
  const edges = [-0.62, ...cfg.breaks, 1.0];
  for (let i = 0; i + 1 < edges.length; i++) {
    const gap = i === 0 ? 0 : 0.03;
    const x0 = edges[i]! + gap, x1 = edges[i + 1]!;
    const len = x1 - x0, xc = (x0 + x1) / 2;
    const dz = cfg.slip[i]!, ry = cfg.turn[i]!;
    const dy = i === 0 ? 0 : 0.02 * (i % 2);
    g.cyl(R, R, len, 10, p.stone, { x: xc, y: R + dy, z: dz, rz: Math.PI / 2, ry, shade: 0.98 + 0.03 * (i % 2) });
    flutes(xc, len - 0.02, dz, ry);
    if (i + 1 < edges.length - 1) {
      // fresh break face at this drum's far end
      g.cyl(R * 0.95, R * 0.95, 0.03, 10, fresh, { x: x1, y: R + dy, z: dz, rz: Math.PI / 2, ry, shade: 1.0 });
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + 0.2 + i;
        g.cone(0.08 + 0.04 * r(), 0.12 + 0.08 * r(), 4, fresh, { x: x1 + 0.04, y: R + dy + Math.sin(a) * R * 0.75, z: dz + Math.cos(a) * R * 0.75, rz: -Math.PI / 2, shade: 1.05 }); // jagged edge
      }
    }
    if (i > 0) g.cyl(R * 0.95, R * 0.95, 0.03, 10, fresh, { x: x0 - 0.01, y: R + dy, z: dz, rz: Math.PI / 2, ry, shade: 1.0 }); // near break face
    if (r() > 0.4) g.box(Math.min(0.5, len * 0.6), 0.025, 0.14 + 0.06 * r(), 0x5c8a40, { x: xc + 0.05, y: R * 2 + dy + 0.01, z: dz, ry, shade: 1.0 }); // moss
  }
  // capital on the last drum
  const last = cfg.slip.length - 1;
  const cz = cfg.slip[last]!, cy = 0.02 * (last % 2), cry = cfg.turn[last]!;
  g.cyl(R * 1.25, R, 0.2, 10, p.stoneDark, { x: 1.1, y: R + cy, z: cz, rz: Math.PI / 2, ry: cry, shade: 1.1 }); // echinus
  g.box(0.1, R * 2.1, R * 2.1, p.stone, { x: 1.24, y: R + cy, z: cz, ry: cry, shade: 1.12 }); // abacus slab
  for (let i = 0; i < cfg.chips; i++) g.ico(0.05 + 0.06 * r(), 0, i % 2 ? p.stone : p.stoneDark, { x: -0.3 + r() * 1.4, y: 0.05, z: (i % 3 === 2 ? 0.55 : -0.35) - (i % 3 === 2 ? -r() * 0.3 : r() * 0.3), sy: 0.6, ry: r() * 3 });
  return { lit: g.build(), glow: null };
}

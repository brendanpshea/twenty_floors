import { GeoBuilder } from '../gb';
import { lift } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

const flameParts = (g: GeoBuilder, y: number, s: number): void => {
  g.cone(0.13 * s, 0.42 * s, 6, 0xffffff, { y: y + 0.2 * s, shade: 1.0 });
  g.cone(0.08 * s, 0.3 * s, 5, 0xffffff, { x: 0.03 * s, y: y + 0.17 * s, rz: 0.2, shade: 1.9 });
  g.cone(0.07 * s, 0.26 * s, 5, 0xffffff, { x: -0.06 * s, y: y + 0.13 * s, z: 0.03, rz: -0.35, shade: 1.3 });
  g.cone(0.06 * s, 0.22 * s, 5, 0xffffff, { z: -0.06 * s, y: y + 0.12 * s, rx: 0.35, shade: 1.5 });
};

interface BrazierCfg { lit: boolean; bent: boolean; spill: boolean }
const CONFIGS: BrazierCfg[] = [
  { lit: true, bent: false, spill: false },
  { lit: false, bent: false, spill: false },
  { lit: true, bent: true, spill: true },
  { lit: false, bent: true, spill: true },
];

/**
 * Iron fire bowl on three splayed legs joined by a ring, with a flared rim, handles and a bed of coals. Variants (0..3):
 * lit (coals and flame in the glow part), cold with grey ash and a burnt-out log, or with one buckled leg and coals spilled
 * on the floor (glowing while lit, dark when cold).
 */
export function buildBrazier(look: ThemeLook, vi = 0): PG {
  const cfg = CONFIGS[vi % CONFIGS.length]!;
  const iron = lift(look.prop.iron, 0.2);
  const g = new GeoBuilder();
  const glow = new GeoBuilder();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    const c = Math.cos(a), s = Math.sin(a);
    if (cfg.bent && i === 1) {
      // buckled leg: the lower half kinks outward and the foot rests on its side
      g.box(0.09, 0.55, 0.09, iron, { x: c * 0.3, z: s * 0.3, y: 0.72, rx: s * 0.2, rz: -c * 0.2, shade: 1.0 });
      g.box(0.09, 0.5, 0.09, iron, { x: c * 0.58, z: s * 0.58, y: 0.28, rx: s * 1.0, rz: -c * 1.0, shade: 0.95 });
      g.box(0.16, 0.06, 0.16, iron, { x: c * 0.82, z: s * 0.82, y: 0.03, shade: 0.9 });
    } else {
      g.box(0.09, 1.0, 0.09, iron, { x: c * 0.3, z: s * 0.3, y: 0.48, rx: s * 0.25, rz: -c * 0.25, shade: 1.0 }); // leg
      g.box(0.16, 0.06, 0.16, iron, { x: c * 0.42, z: s * 0.42, y: 0.03, shade: 0.9 }); // foot
    }
    g.box(0.3, 0.07, 0.07, iron, { x: c * 0.4, z: s * 0.4, y: 0.62, ry: -a + Math.PI / 2, shade: 0.9 }); // ring segment
  }
  g.cyl(0.52, 0.2, 0.34, 10, iron, { y: 1.0, shade: 0.95 }); // bowl
  g.cyl(0.57, 0.52, 0.07, 10, iron, { y: 1.2, shade: 0.8 }); // flared rim
  g.box(0.18, 0.05, 0.05, iron, { x: 0.66, y: 1.1, shade: 1.2 }); // handles
  g.box(0.18, 0.05, 0.05, iron, { x: -0.66, y: 1.1, shade: 1.2 });
  const coals: readonly (readonly [number, number, number])[] = [[-0.25, 0.12, 0.13], [0.2, -0.18, 0.14], [0.05, 0.28, 0.11], [-0.1, -0.25, 0.11], [0.3, 0.2, 0.09]];
  if (cfg.lit) {
    g.cyl(0.5, 0.5, 0.03, 10, 0x3a2a22, { y: 1.19, shade: 0.9 }); // ash surface
    for (const [x, z, r] of coals) glow.ico(r, 0, 0xffffff, { x, y: 1.22, z, sy: 0.6, shade: 1.5 }); // coals
    flameParts(glow, 1.22, 2.1);
  } else {
    g.cyl(0.5, 0.5, 0.05, 10, 0x8a8680, { y: 1.2, shade: 1.0 }); // grey ash heaped in the bowl
    g.ico(0.3, 0, 0x9a968e, { y: 1.24, sy: 0.35, shade: 1.05 });
    for (const [x, z, r] of coals) g.ico(r, 0, 0x2a2622, { x, y: 1.26, z, sy: 0.6, shade: 0.9 }); // dead coals
    g.box(0.5, 0.09, 0.09, 0x2a2018, { x: 0.05, y: 1.3, z: 0.05, ry: 0.5, rz: 0.15, shade: 1.0 }); // burnt-out stick
    g.box(0.4, 0.08, 0.08, 0x32261c, { x: -0.1, y: 1.32, z: -0.05, ry: -0.7, rz: -0.1, shade: 1.0 });
  }
  if (cfg.spill) {
    // coals knocked out of the bowl, scattered on the floor on the side of the bent leg
    const spill: [number, number, number][] = [[0.55, 0.62, 0.08], [0.75, 0.4, 0.07], [0.35, 0.8, 0.06], [0.8, 0.7, 0.05], [0.62, 0.95, 0.06]];
    for (const [x, z, r] of spill) {
      if (cfg.lit) glow.ico(r, 0, 0xffffff, { x: -x * 0.5, y: 0.05, z, sy: 0.6, shade: 1.4 });
      else g.ico(r, 0, 0x2a2622, { x: -x * 0.5, y: 0.05, z, sy: 0.6, shade: 0.9 });
    }
    g.ico(0.18, 0, 0x6a665e, { x: -0.3, y: 0.03, z: 0.6, sy: 0.25, shade: 0.9 }); // ash smear
  }
  return { lit: g.build(), glow: cfg.lit ? glow.build() : null, glowKind: 'flame' };
}

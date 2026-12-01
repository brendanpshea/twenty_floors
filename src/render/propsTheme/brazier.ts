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

/** Iron fire bowl on three splayed legs joined by a ring, with a flared rim, handles, a bed of coals and a flame. */
export function buildBrazier(look: ThemeLook): PG {
  const iron = lift(look.prop.iron, 0.2);
  const g = new GeoBuilder();
  const glow = new GeoBuilder();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    const c = Math.cos(a), s = Math.sin(a);
    g.box(0.09, 1.0, 0.09, iron, { x: c * 0.3, z: s * 0.3, y: 0.48, rx: s * 0.25, rz: -c * 0.25, shade: 1.0 }); // leg
    g.box(0.16, 0.06, 0.16, iron, { x: c * 0.42, z: s * 0.42, y: 0.03, shade: 0.9 }); // foot
    g.box(0.3, 0.07, 0.07, iron, { x: c * 0.4, z: s * 0.4, y: 0.62, ry: -a + Math.PI / 2, shade: 0.9 }); // ring segment
  }
  g.cyl(0.52, 0.2, 0.34, 10, iron, { y: 1.0, shade: 0.95 }); // bowl
  g.cyl(0.57, 0.52, 0.07, 10, iron, { y: 1.2, shade: 0.8 }); // flared rim
  g.cyl(0.5, 0.5, 0.03, 10, 0x3a2a22, { y: 1.19, shade: 0.9 }); // ash surface
  g.box(0.18, 0.05, 0.05, iron, { x: 0.66, y: 1.1, shade: 1.2 }); // handles
  g.box(0.18, 0.05, 0.05, iron, { x: -0.66, y: 1.1, shade: 1.2 });
  for (const [x, z, r] of [[-0.25, 0.12, 0.13], [0.2, -0.18, 0.14], [0.05, 0.28, 0.11], [-0.1, -0.25, 0.11], [0.3, 0.2, 0.09]] as const) glow.ico(r, 0, 0xffffff, { x, y: 1.22, z, sy: 0.6, shade: 1.5 }); // coals
  flameParts(glow, 1.22, 2.1);
  return { lit: g.build(), glow: glow.build(), glowKind: 'flame' };
}

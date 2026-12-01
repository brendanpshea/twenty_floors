import { GeoBuilder } from '../gb';
import { lift } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

const flame = (g: GeoBuilder, x: number, y: number, z: number, s: number): void => {
  g.cone(0.13 * s, 0.42 * s, 6, 0xffffff, { x, y: y + 0.2 * s, z, shade: 1.0 });
  g.cone(0.08 * s, 0.3 * s, 5, 0xffffff, { x: x + 0.03 * s, y: y + 0.17 * s, z, rz: 0.2, shade: 1.9 });
  g.cone(0.07 * s, 0.26 * s, 5, 0xffffff, { x: x - 0.05 * s, y: y + 0.13 * s, z: z + 0.03, rz: -0.35, shade: 1.3 });
};

/**
 * Smith's forge (opening toward -Z, like the old one): stone hearth with brick courses, a glowing coal bed with flames,
 * an iron-banded hood narrowing into a tall chimney, a poker and tongs, and a leather bellows with a nozzle on the right.
 */
export function buildForge(look: ThemeLook): PG {
  const p = look.prop;
  const iron = lift(p.iron, 0.3);
  const brick = 0x84503c;
  const g = new GeoBuilder();
  const glow = new GeoBuilder();
  g.box(1.5, 0.12, 1.7, p.stoneDark, { x: -0.1, y: 0.06 }); // plinth
  for (let i = 0; i < 4; i++) {
    const y = 0.12 + 0.22 * i + 0.11;
    const sh = i % 2 ? 1.1 : 0.92;
    const c = i % 2 ? brick : p.stone;
    g.box(1.4, 0.21, 0.45, c, { x: -0.1, y, z: 0.62, shade: sh }); // back
    g.box(0.4, 0.21, 1.2, c, { x: -0.55, y, z: -0.2, shade: sh * 0.95 }); // cheeks
    g.box(0.4, 0.21, 1.2, c, { x: 0.35, y, z: -0.2, shade: sh * 0.95 });
  }
  g.box(0.5, 0.3, 1.1, 0x3a2a24, { x: -0.1, y: 0.27, z: -0.2 }); // hearth floor
  g.box(1.4, 0.14, 1.4, p.stone, { x: -0.1, y: 1.07, z: -0.05, shade: 1.15 }); // mantel slab
  g.box(1.0, 0.07, 0.1, iron, { x: -0.1, y: 0.97, z: -0.76, shade: 1.3 }); // iron lintel
  // hood and chimney
  g.cyl(0.35, 0.78, 0.5, 4, p.stoneDark, { x: -0.1, y: 1.4, z: 0.2, ry: Math.PI / 4, shade: 1.1 });
  g.cyl(0.3, 0.35, 0.06, 4, iron, { x: -0.1, y: 1.66, z: 0.2, ry: Math.PI / 4, shade: 1.2 }); // band
  g.cyl(0.24, 0.28, 0.9, 6, p.stone, { x: -0.1, y: 2.15, z: 0.2, shade: 1.05 }); // flue
  g.cyl(0.3, 0.26, 0.12, 6, p.stoneDark, { x: -0.1, y: 2.65, z: 0.2, shade: 1.2 }); // cap
  // tools: poker and tongs hung on the cheek
  g.box(0.04, 0.95, 0.04, iron, { x: 0.62, y: 0.75, z: -0.78, rz: -0.12, shade: 1.4 });
  g.box(0.04, 0.6, 0.04, iron, { x: 0.5, y: 0.75, z: -0.78, rz: 0.08, shade: 1.4 });
  // bellows on the right: two paddles with a leather fold, handle and nozzle toward the hearth
  g.box(0.36, 0.05, 0.8, p.wood, { x: 0.86, y: 0.32, z: -0.1, shade: 1.0 });
  g.box(0.36, 0.05, 0.8, p.wood, { x: 0.86, y: 0.58, z: -0.1, rx: 0.12, shade: 1.1 });
  g.box(0.34, 0.26, 0.72, 0x6a3a22, { x: 0.86, y: 0.45, z: -0.1, shade: 1.0 });
  for (const z of [-0.3, -0.1, 0.1]) g.box(0.37, 0.03, 0.04, 0x3a2418, { x: 0.86, y: 0.45, z });
  g.cone(0.07, 0.3, 5, iron, { x: 0.62, y: 0.4, z: -0.55, rz: Math.PI / 2, ry: 0.5, shade: 1.2 });
  g.box(0.04, 0.04, 0.5, p.wood, { x: 0.86, y: 0.72, z: 0.45, shade: 1.1 }); // handle
  // inside is dark; coals and flames glow
  g.box(0.5, 0.45, 0.04, 0x2a1a14, { x: -0.1, y: 0.7, z: 0.4 });
  glow.box(0.5, 0.07, 1.05, 0xffffff, { x: -0.1, y: 0.43, z: -0.2, shade: 0.9 });
  glow.box(0.44, 0.3, 0.04, 0xffffff, { x: -0.1, y: 0.62, z: 0.36, shade: 0.8 });
  const coals: [number, number, number][] = [[-0.25, -0.5, 0.11], [0.05, -0.3, 0.13], [-0.15, 0.0, 0.12], [0.08, 0.15, 0.1], [-0.28, 0.2, 0.09], [0.05, -0.62, 0.09]];
  for (const [x, z, r] of coals) glow.ico(r, 0, 0xffffff, { x, y: 0.5, z, sy: 0.6, shade: 1.5 });
  flame(glow, -0.1, 0.48, -0.1, 1.0);
  return { lit: g.build(), glow: glow.build(), glowKind: 'flame' };
}

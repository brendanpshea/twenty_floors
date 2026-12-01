import { GeoBuilder } from '../gb';
import { rng } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/**
 * Column toppled along X (~2.0 long, 0.66 thick) and broken in two: a base half with its plinth and a fluted shaft, and a
 * capital half that has slipped sideways, the break edges jagged with pale fresh stone, moss on top and chips scattered about.
 */
export function buildFallenColumn(look: ThemeLook): PG {
  const p = look.prop;
  const r = rng(33);
  const g = new GeoBuilder();
  const R = 0.31;
  const fresh = 0xcfc6b0;
  const flutes = (x: number, len: number, z = 0, ry = 0): void => {
    for (let k = 0; k < 5; k++) {
      const a = -0.9 + k * 0.45; // flutes on the visible upper half
      g.box(len, 0.03, 0.03, p.stoneDark, { x, y: R + Math.sin(a + Math.PI / 2) * R * 0.97 - 0.0 + 0.0, z: z + Math.cos(a + Math.PI / 2) * R * 0.97, ry, shade: 0.8 });
    }
  };
  // base half: plinth block, base ring, shaft
  g.box(0.5, 0.18, 0.74, p.stoneDark, { x: -0.95, y: 0.09, shade: 1.0 });
  g.cyl(R + 0.07, R + 0.07, 0.14, 10, p.stoneDark, { x: -0.7, y: R + 0.02, rz: Math.PI / 2, shade: 1.1 }); // base torus ring
  g.cyl(R, R, 0.8, 10, p.stone, { x: -0.25, y: R, rz: Math.PI / 2, shade: 1.0 });
  flutes(-0.25, 0.78);
  // jagged break on the base half
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.2;
    g.cone(0.09 + 0.04 * r(), 0.14 + 0.1 * r(), 4, fresh, { x: 0.2 + 0.05 * r(), y: R + Math.sin(a) * R * 0.75, z: Math.cos(a) * R * 0.75, rz: -Math.PI / 2, shade: 1.05 });
  }
  g.cyl(R * 0.95, R * 0.95, 0.03, 10, fresh, { x: 0.18, y: R, rz: Math.PI / 2, shade: 1.0 });
  // capital half, slid sideways and turned a little
  const cz = 0.3, cy = 0.04;
  g.cyl(R, R, 0.5, 10, p.stone, { x: 0.78, y: R + cy, z: cz, rz: Math.PI / 2, ry: 0.18, shade: 0.98 });
  flutes(0.78, 0.48, cz, 0.18);
  g.cone(R * 0.95, 0.22, 6, fresh, { x: 0.46, y: R + cy, z: cz, rz: Math.PI / 2, ry: 0.18, shade: 1.0 }); // break face
  g.cyl(R * 1.25, R, 0.2, 10, p.stoneDark, { x: 1.14, y: R + cy, z: cz, rz: Math.PI / 2, ry: 0.18, shade: 1.1 }); // echinus
  g.box(0.1, R * 2.1, R * 2.1, p.stone, { x: 1.28, y: R + cy, z: cz, ry: 0.18, shade: 1.12 }); // abacus slab
  g.box(0.5, 0.025, 0.2, 0x5c8a40, { x: -0.3, y: R * 2 + 0.01, z: -0.02, shade: 1.0 }); // moss
  g.box(0.3, 0.025, 0.14, 0x5c8a40, { x: 0.8, y: R * 2 + cy + 0.01, z: cz, shade: 0.95 });
  for (let i = 0; i < 6; i++) g.ico(0.05 + 0.06 * r(), 0, i % 2 ? p.stone : p.stoneDark, { x: -0.1 + r() * 1.2, y: 0.05, z: -0.35 - r() * 0.3 + (i > 3 ? 1.0 : 0), sy: 0.6, ry: r() * 3 });
  return { lit: g.build(), glow: null };
}

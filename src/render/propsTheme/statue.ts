import { GeoBuilder } from '../gb';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/**
 * Statue of a cloaked, hooded figure (~2.6 tall) on a two-step plinth: a flaring cloak with fold ridges, a cowl with a
 * shadowed face, one hand holding a plain travelling staff with a ball top, a clasp at the throat. No religious symbols.
 */
export function buildStatue(look: ThemeLook): PG {
  const p = look.prop;
  const g = new GeoBuilder();
  g.box(1.1, 0.2, 1.1, p.stoneDark, { y: 0.1, shade: 1.0 });
  g.box(0.9, 0.22, 0.9, p.stone, { y: 0.31, shade: 1.0 });
  g.box(0.98, 0.05, 0.98, p.stoneDark, { y: 0.45, shade: 1.1 }); // plinth lip
  // cloak: flared skirt, torso, shoulders
  g.cyl(0.3, 0.46, 1.1, 8, p.stone, { y: 1.02, shade: 1.0 });
  g.cyl(0.22, 0.3, 0.55, 8, p.stone, { y: 1.8, shade: 1.08 });
  g.sphere(0.3, 8, 4, p.stone, { y: 2.05, sy: 0.55, shade: 1.15 }); // shoulders
  for (const a of [0.5, 1.7, 2.9, 4.2, 5.3]) g.box(0.05, 0.95, 0.05, p.stoneDark, { x: Math.cos(a) * 0.38, z: Math.sin(a) * 0.38, y: 0.95, rz: Math.cos(a) * 0.1, rx: -Math.sin(a) * 0.1, shade: 1.0 }); // folds
  g.cyl(0.47, 0.47, 0.06, 8, p.stoneDark, { y: 0.52, shade: 1.1 }); // hem
  // cowl and head
  g.sphere(0.21, 8, 5, p.stone, { y: 2.3, shade: 1.2 });
  g.cone(0.25, 0.4, 7, p.stone, { y: 2.5, z: -0.05, rx: -0.25, shade: 1.15 }); // hood point
  g.box(0.2, 0.16, 0.06, p.stoneDark, { y: 2.27, z: 0.17, shade: 0.8 }); // shadowed face
  g.sphere(0.05, 5, 3, p.stone, { y: 1.98, z: 0.25, shade: 1.3 }); // clasp
  // arm and staff on the right, left arm tucked into the cloak
  g.box(0.14, 0.55, 0.16, p.stone, { x: 0.36, y: 1.75, z: 0.14, rz: -0.25, rx: -0.3, shade: 1.1 });
  g.cyl(0.04, 0.04, 2.2, 5, p.stoneDark, { x: 0.52, y: 1.55, z: 0.28, rz: -0.04, shade: 1.25 });
  g.sphere(0.09, 6, 4, p.stone, { x: 0.53, y: 2.7, z: 0.28, shade: 1.3 });
  g.box(0.16, 0.5, 0.16, p.stone, { x: -0.34, y: 1.7, z: 0.15, rz: 0.2, shade: 1.0 });
  return { lit: g.build(), glow: null };
}

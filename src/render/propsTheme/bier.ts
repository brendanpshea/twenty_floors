import { GeoBuilder } from '../gb';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';
import { BASALT, CLOTH, GILT, GILT_DIM, OCHRE, TURQ } from './necroColors';

/**
 * Funeral bier (long axis along Z, ~1.1 x 0.95 x 2.1): a low bed of dark wood with gilt corner posts and legs of
 * beast-like paws (a box and a rounded foot), a curved headrest, and a linen-wrapped shape laid on top. Variants (0..2):
 * wrapped and whole, linen half slid off showing bone, or empty with a folded shroud.
 */
export function buildBier(look: ThemeLook, vi = 0): PG {
  const p = look.prop;
  const g = new GeoBuilder();
  for (const [x, z] of [[-0.42, -0.86], [0.42, -0.86], [-0.42, 0.86], [0.42, 0.86]] as const) {
    g.box(0.14, 0.42, 0.14, p.woodDark, { x, y: 0.21, z }); // leg
    g.sphere(0.12, 6, 3, GILT_DIM, { x, y: 0.05, z: z + (z > 0 ? 0.08 : -0.08), sy: 0.6, shade: 1.1 }); // paw
    g.box(0.1, 0.1, 0.1, GILT, { x, y: 0.5, z, shade: 1.15 }); // post cap
  }
  g.box(1.0, 0.1, 2.0, p.wood, { y: 0.45 }); // bed frame
  g.box(0.9, 0.05, 1.9, OCHRE, { y: 0.52, shade: 0.9 }); // painted slats
  g.box(1.06, 0.05, 0.06, GILT, { y: 0.56, z: -0.97 }); // rails
  g.box(1.06, 0.05, 0.06, GILT, { y: 0.56, z: 0.97 });
  g.cyl(0.16, 0.16, 0.9, 7, BASALT, { y: 0.66, z: -0.78, rz: Math.PI / 2, shade: 1.1 }); // curved headrest
  g.box(0.9, 0.04, 0.06, TURQ, { y: 0.8, z: -0.78 });
  if (vi === 2) {
    g.box(0.7, 0.1, 0.9, CLOTH, { y: 0.6, z: 0.1, shade: 1.05 }); // a folded shroud
    g.box(0.7, 0.03, 0.12, TURQ, { y: 0.66, z: 0.1 });
  } else {
    g.cyl(0.3, 0.26, 1.7, 8, CLOTH, { y: 0.78, z: 0.1, rx: Math.PI / 2, shade: 1.0 }); // wrapped body
    g.sphere(0.24, 7, 4, CLOTH, { y: 0.8, z: -0.7, shade: 1.1 }); // head
    for (const z of [-0.3, 0.1, 0.5]) g.cyl(0.31, 0.31, 0.05, 8, 0x8a7a58, { y: 0.78, z, rx: Math.PI / 2 }); // bindings
    if (vi === 1) g.sphere(0.18, 6, 4, 0xe0d6bc, { x: 0.1, y: 0.98, z: -0.66, sy: 0.85, shade: 1.2 }); // a skull showing
  }
  return { lit: g.build(), glow: null };
}

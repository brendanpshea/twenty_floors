import { GeoBuilder } from '../gb';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';
import { BASALT, CLOTH, GILT, GILT_DIM, OCHRE, TURQ, glyphRow } from './necroColors';

/**
 * Upright burial case (~0.9 wide, 2.4 tall): a body-shaped wooden case on a low base, a gilt face mask under a banded
 * headcloth, a painted collar and bands of invented glyphs down the front. Variants (0..3): standing, leaning against
 * the wall, fallen on its back, or split open (the front panel off, a dark hollow and a wrapped shape inside).
 */
export function buildBurialCase(look: ThemeLook, vi = 0): PG {
  const p = look.prop;
  const g = new GeoBuilder();
  if (vi === 2) {
    // fallen: the whole case lies on its back, head toward +z
    g.cyl(0.38, 0.3, 1.6, 8, p.wood, { y: 0.4, rx: Math.PI / 2, z: -0.2, shade: 1.0 });
    g.sphere(0.34, 8, 5, p.wood, { y: 0.4, z: 0.72, shade: 1.1 });
    g.box(0.34, 0.06, 0.3, GILT, { y: 0.74, z: 0.78, rx: -0.3, shade: 1.15 }); // mask face up
    g.box(0.62, 0.04, 0.5, TURQ, { y: 0.7, z: 0.42 });
    for (const z of [-0.2, -0.6]) g.box(0.64, 0.05, 0.08, OCHRE, { y: 0.78, z });
    glyphRow(g, GILT_DIM, 0, 0.8, -0.35, 0.5, 5, 2);
    g.cyl(0.2, 0.2, 0.04, 8, BASALT, { x: 0.5, y: 0.03, z: 1.0, rx: 1.4, shade: 1.0 }); // a fallen bar
    return { lit: g.build(), glow: null };
  }
  const lean = vi === 1 ? 0.16 : 0;
  g.box(0.95, 0.16, 0.7, BASALT, { y: 0.08, shade: 1.05 }); // base
  g.cyl(0.4, 0.34, 1.4, 8, p.wood, { y: 0.88, rz: lean, shade: 1.0 }); // body, widest at the shoulders
  g.cyl(0.3, 0.4, 0.5, 8, p.wood, { y: 1.8, rz: lean, shade: 1.05 }); // shoulders into the neck
  g.sphere(0.3, 8, 5, p.wood, { y: 2.12, rz: lean, shade: 1.1 }); // head
  g.cyl(0.33, 0.33, 0.06, 8, TURQ, { y: 2.2, rz: lean }); // headcloth band
  g.cyl(0.34, 0.34, 0.05, 8, OCHRE, { y: 2.06, rz: lean });
  if (vi === 3) {
    g.box(0.5, 1.3, 0.1, 0x14100c, { y: 1.0, z: 0.33, rz: lean }); // dark hollow where the front panel was
    g.cyl(0.12, 0.12, 1.0, 6, CLOTH, { y: 0.98, z: 0.28, shade: 0.9 }); // wrapped shape inside
    g.box(0.5, 1.2, 0.06, p.wood, { x: 0.75, y: 0.15, z: 0.55, rz: 1.45, ry: 0.4, shade: 0.95 }); // the panel, fallen
  } else {
    g.box(0.34, 0.22, 0.07, GILT, { y: 2.1, z: 0.28, rz: lean, shade: 1.15 }); // mask face
    g.box(0.05, 0.05, 0.03, 0x1a1410, { x: -0.07, y: 2.14, z: 0.325, rz: lean });
    g.box(0.05, 0.05, 0.03, 0x1a1410, { x: 0.07, y: 2.14, z: 0.325, rz: lean });
    g.box(0.6, 0.22, 0.06, TURQ, { y: 1.78, z: 0.34, rz: lean, shade: 1.0 }); // collar
    g.box(0.5, 0.05, 0.06, GILT_DIM, { y: 1.64, z: 0.36, rz: lean });
    for (const y of [1.2, 0.8, 0.5]) g.box(0.64, 0.07, 0.05, y === 1.2 ? OCHRE : TURQ, { y, z: 0.36, rz: lean });
    glyphRow(g, GILT_DIM, 0, 1.0, 0.39, 0.4, 4, 1);
    glyphRow(g, GILT_DIM, 0, 0.66, 0.4, 0.4, 4, 3);
  }
  return { lit: g.build(), glow: null };
}

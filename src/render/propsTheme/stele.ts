import { GeoBuilder } from '../gb';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';
import { BASALT, GILT, OCHRE, TURQ, glyphRow } from './necroColors';

/**
 * Painted stele (~1.2 wide, 2.1 tall): an upright slab with a rounded top on a basalt step, bands of faded turquoise,
 * ochre and gilt paint and rows of invented glyphs. Variants (0..2): whole; chipped at one corner with the paint flaking;
 * a gilt disc over a lintel of ochre and turquoise bars. No real script or symbol.
 */
export function buildStele(look: ThemeLook, vi = 0): PG {
  const p = look.prop;
  const g = new GeoBuilder();
  g.box(1.3, 0.14, 0.8, BASALT, { y: 0.07, shade: 1.05 });
  g.box(1.1, 0.12, 0.62, p.stoneDark, { y: 0.2 });
  g.box(1.0, 1.5, 0.3, p.stone, { y: 1.0, shade: 1.05 });
  g.cyl(0.5, 0.5, 0.3, 10, p.stone, { y: 1.75, rx: Math.PI / 2, sz: 1, shade: 1.1 }); // rounded top (a cylinder on its side)
  const z = 0.16;
  if (vi === 2) {
    g.cyl(0.2, 0.2, 0.04, 10, GILT, { y: 1.8, z, rx: Math.PI / 2, shade: 1.15 });
    g.box(0.8, 0.09, 0.04, OCHRE, { y: 1.42, z });
    g.box(0.8, 0.09, 0.04, TURQ, { y: 1.28, z });
    glyphRow(g, GILT, 0, 1.05, z, 0.7, 6, 2);
    glyphRow(g, GILT, 0, 0.78, z, 0.7, 6, 5);
    glyphRow(g, GILT, 0, 0.52, z, 0.7, 6, 1);
  } else {
    g.box(0.8, 0.08, 0.04, TURQ, { y: 1.5, z });
    g.box(0.8, 0.05, 0.04, OCHRE, { y: 1.38, z });
    glyphRow(g, 0x1a1410, 0, 1.18, z, 0.72, 6, vi);
    glyphRow(g, 0x1a1410, 0, 0.92, z, 0.72, 6, vi + 2);
    g.box(0.3, 0.26, 0.04, GILT, { x: -0.22, y: 0.62, z, shade: 1.05 });
    g.box(0.3, 0.26, 0.04, TURQ, { x: 0.22, y: 0.62, z });
    glyphRow(g, 0x1a1410, 0, 0.36, z, 0.7, 6, vi + 4);
  }
  if (vi === 1) {
    g.box(0.34, 0.3, 0.4, p.stoneDark, { x: 0.42, y: 1.62, shade: 0.7, ry: 0.3 }); // the missing corner reads as a dark notch
    g.box(0.3, 0.2, 0.3, p.stone, { x: 0.8, y: 0.1, z: 0.55, ry: 0.5, rz: 0.2 }); // fallen chip
  }
  return { lit: g.build(), glow: null };
}

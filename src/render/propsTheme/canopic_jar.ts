import { GeoBuilder } from '../gb';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';
import { BASALT, GILT, GILT_DIM, OCHRE, TURQ, glyphRow } from './necroColors';

type Lid = 'dome' | 'spire' | 'flat' | 'ring';
const LIDS: Lid[] = ['dome', 'spire', 'flat', 'ring'];

/**
 * Burial jar (~0.65 across, ~1.1 tall): a wide-shouldered clay jar on a foot ring with painted bands, a gilt collar and a
 * stoppered lid. Variants (0..3) change the stopper: domed, a pointed spire, a flat disc, or a ring handle; variants 1 and 3
 * lean a little. Invented glyph marks only.
 */
export function buildCanopicJar(look: ThemeLook, vi = 0): PG {
  const lid = LIDS[vi % LIDS.length]!;
  const p = look.prop;
  const g = new GeoBuilder();
  const lean = vi === 1 ? 0.06 : vi === 3 ? -0.05 : 0;
  g.cyl(0.26, 0.3, 0.1, 8, BASALT, { y: 0.05 }); // foot ring
  g.cyl(0.5, 0.28, 0.5, 9, p.clay, { y: 0.35, rz: lean }); // belly, widening up
  g.cyl(0.34, 0.5, 0.4, 9, p.clay, { y: 0.8, rz: lean, shade: 1.08 }); // shoulder, narrowing
  g.cyl(0.52, 0.52, 0.05, 9, TURQ, { y: 0.52, rz: lean }); // painted band, belly
  g.cyl(0.4, 0.4, 0.04, 9, OCHRE, { y: 0.32, rz: lean }); // lower band
  g.cyl(0.36, 0.36, 0.06, 9, GILT_DIM, { y: 1.02, rz: lean, shade: 1.1 }); // gilt collar
  glyphRow(g, 0x1a1410, 0, 0.68, 0.49, 0.5, 5, vi); // marks on the belly front
  const y0 = 1.06;
  if (lid === 'dome') {
    g.sphere(0.3, 8, 4, GILT, { y: y0 + 0.04, sy: 0.7, rz: lean, shade: 1.15 });
    g.cyl(0.07, 0.07, 0.08, 6, GILT_DIM, { y: y0 + 0.26, rz: lean });
  } else if (lid === 'spire') {
    g.cyl(0.32, 0.3, 0.08, 9, p.clay, { y: y0 + 0.04, rz: lean, shade: 1.1 });
    g.cone(0.26, 0.55, 8, GILT, { y: y0 + 0.36, rz: lean, shade: 1.15 });
  } else if (lid === 'flat') {
    g.cyl(0.34, 0.34, 0.1, 9, BASALT, { y: y0 + 0.05, rz: lean, shade: 1.2 });
    g.cyl(0.16, 0.16, 0.06, 7, GILT, { y: y0 + 0.13, rz: lean });
    g.box(0.5, 0.03, 0.05, TURQ, { y: y0 + 0.11, rz: lean, ry: 0.7 });
  } else {
    g.cyl(0.3, 0.3, 0.1, 9, p.clay, { y: y0 + 0.05, rz: lean, shade: 1.1 });
    g.cyl(0.18, 0.18, 0.05, 8, GILT, { y: y0 + 0.12, rz: lean });
    g.box(0.05, 0.22, 0.05, GILT, { x: -0.12, y: y0 + 0.26, rz: lean });
    g.box(0.05, 0.22, 0.05, GILT, { x: 0.12, y: y0 + 0.26, rz: lean });
    g.box(0.3, 0.05, 0.05, GILT, { y: y0 + 0.4, rz: lean });
  }
  const lit = g.build();
  lit?.scale(0.72, 0.72, 0.72); // a knee-high jar
  return { lit, glow: null };
}

import { GeoBuilder } from '../gb';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';
import { BASALT, BASALT_LIGHT, GILT, GILT_DIM, OCHRE, TURQ, glyphRow } from './necroColors';

/**
 * Landmark: a sealed tomb gate (~3.6 wide, ~4.4 tall). A three-step basalt base, two tapering sandstone pylons with
 * painted bands and gilt caps, a heavy lintel with a gilt disc, and between them a sealed slab of dark basalt whose face
 * is covered in rows of invented glyphs that glow faded turquoise. Two jars flank the foot. Blocking, one per floor.
 */
export function buildTombGate(look: ThemeLook): PG {
  const p = look.prop;
  const g = new GeoBuilder();
  const glow = new GeoBuilder();
  g.box(3.8, 0.2, 1.7, BASALT, { y: 0.1, shade: 1.05 });
  g.box(3.4, 0.2, 1.4, p.stoneDark, { y: 0.3 });
  g.box(3.0, 0.2, 1.1, BASALT_LIGHT, { y: 0.5 });
  // pylons: tapering shafts (a four-sided cylinder) with bands
  for (const s of [-1, 1]) {
    const x = s * 1.15;
    g.cyl(0.46, 0.62, 3.0, 4, p.stone, { x, y: 2.1, ry: Math.PI / 4, shade: 1.05 });
    g.cyl(0.62, 0.62, 0.14, 4, TURQ, { x, y: 1.0, ry: Math.PI / 4 });
    g.cyl(0.55, 0.55, 0.12, 4, OCHRE, { x, y: 2.4, ry: Math.PI / 4 });
    g.cyl(0.58, 0.5, 0.2, 4, GILT_DIM, { x, y: 3.6, ry: Math.PI / 4, shade: 1.1 });
    g.cone(0.4, 0.4, 4, GILT, { x, y: 3.9, ry: Math.PI / 4, shade: 1.15 });
  }
  // lintel and disc
  g.box(3.2, 0.5, 0.9, p.stone, { y: 3.35, shade: 1.1 });
  g.box(3.3, 0.1, 0.96, GILT_DIM, { y: 3.65 });
  g.box(2.8, 0.12, 0.92, TURQ, { y: 3.15, shade: 0.95 });
  g.cyl(0.38, 0.38, 0.08, 12, GILT, { y: 3.4, z: 0.46, rx: Math.PI / 2, shade: 1.2 });
  // the sealed slab
  g.box(1.7, 2.7, 0.5, 0x1d2230, { y: 1.9 });
  g.box(1.8, 0.1, 0.56, BASALT_LIGHT, { y: 3.28 });
  for (const y of [1.0, 1.5, 2.0, 2.5, 3.0]) g.box(1.5, 0.05, 0.04, GILT_DIM, { y, z: 0.27 });
  // glowing glyph rows on both faces
  for (const [i, y] of [1.15, 1.7, 2.25, 2.8].entries()) {
    glyphRow(glow, 0xffffff, 0, y, 0.29, 1.3, 8, i + 1);
    glyphRow(glow, 0xffffff, 0, y, -0.29, 1.3, 8, i + 3);
  }
  glow.box(0.5, 0.5, 0.04, 0xffffff, { y: 1.9, z: 0.29 }); // a square seal at the centre of the slab
  glow.box(0.5, 0.5, 0.04, 0xffffff, { y: 1.9, z: -0.29 });
  // jars at the foot
  for (const s of [-1, 1]) {
    g.cyl(0.36, 0.2, 0.45, 8, p.clay, { x: s * 1.3, y: 0.23, z: 1.15 });
    g.cyl(0.24, 0.36, 0.3, 8, p.clay, { x: s * 1.3, y: 0.58, z: 1.15 });
    g.cyl(0.26, 0.26, 0.06, 8, GILT, { x: s * 1.3, y: 0.76, z: 1.15 });
  }
  return { lit: g.build(), glow: glow.build(), glowKind: 'steady' };
}

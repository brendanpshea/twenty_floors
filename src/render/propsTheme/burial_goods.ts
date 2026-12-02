import { GeoBuilder } from '../gb';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';
import { BASALT, CLOTH, GILT, GILT_DIM, OCHRE, TURQ } from './necroColors';

/**
 * Burial goods heaped on the floor (~1.4 across, ~0.5 tall): a small casket with a gilt lid, a shallow gilt bowl, a pair
 * of little jars, a folded cloth and a scatter of turquoise beads. Variants (0..2) move the pieces about; variant 2 has the
 * casket tipped over and spilling beads. Non-blocking.
 */
export function buildBurialGoods(look: ThemeLook, vi = 0): PG {
  const p = look.prop;
  const g = new GeoBuilder();
  const flip = vi === 1 ? -1 : 1;
  if (vi === 2) {
    g.box(0.6, 0.3, 0.4, p.wood, { x: -0.25, y: 0.15, z: 0.05, rz: 1.1, ry: 0.5 });
    g.box(0.6, 0.06, 0.42, GILT, { x: -0.04, y: 0.1, z: -0.2, rz: 1.1, ry: 0.5, shade: 1.15 });
  } else {
    g.box(0.62, 0.3, 0.42, p.wood, { x: -0.3 * flip, y: 0.15, z: 0.0, ry: 0.15 * flip });
    g.box(0.66, 0.07, 0.46, GILT, { x: -0.3 * flip, y: 0.33, z: 0.0, ry: 0.15 * flip, shade: 1.15 });
    g.box(0.5, 0.04, 0.06, TURQ, { x: -0.3 * flip, y: 0.375, z: 0.0, ry: 0.15 * flip });
  }
  g.cyl(0.3, 0.14, 0.14, 9, GILT_DIM, { x: 0.35 * flip, y: 0.07, z: 0.35, shade: 1.1 }); // shallow bowl
  g.cyl(0.26, 0.26, 0.02, 9, 0x6a4a18, { x: 0.35 * flip, y: 0.13, z: 0.35 });
  g.cyl(0.14, 0.12, 0.36, 7, p.clay, { x: 0.45 * flip, y: 0.18, z: -0.35 }); // two little jars
  g.cyl(0.1, 0.1, 0.06, 7, GILT, { x: 0.45 * flip, y: 0.39, z: -0.35 });
  g.cyl(0.11, 0.1, 0.28, 7, OCHRE, { x: 0.12 * flip, y: 0.14, z: -0.5, rz: 0.2 * flip });
  g.box(0.5, 0.1, 0.34, CLOTH, { x: -0.1 * flip, y: 0.05, z: 0.5, ry: -0.2 * flip, shade: 1.0 }); // folded cloth
  g.box(0.3, 0.05, 0.1, BASALT, { x: -0.1 * flip, y: 0.12, z: 0.5, ry: -0.2 * flip });
  const beads: [number, number][] = [[0.0, 0.2], [0.14, 0.3], [-0.1, 0.34], [0.7, 0.0], [0.62, -0.12]];
  for (const [x, z] of beads) g.ico(0.05, 0, TURQ, { x: x * flip, y: 0.04, z, shade: 1.1 });
  return { lit: g.build(), glow: null };
}

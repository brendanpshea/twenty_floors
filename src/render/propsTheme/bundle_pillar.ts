import { GeoBuilder } from '../gb';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';
import { BASALT, GILT_DIM, OCHRE, TURQ } from './necroColors';

/**
 * Bundled-reed pillar (~3 tall, 1 across): a basalt plinth, a shaft of five tapering stalks bound by painted bands, a
 * flaring capital of bud-shaped lobes under a flat abacus. Variants (0..3): intact, a chipped capital (three lobes), a
 * band with its paint worn to bare stone, or leaning slightly with a fallen lobe at the foot.
 */
export function buildBundlePillar(look: ThemeLook, vi = 0): PG {
  const p = look.prop;
  const g = new GeoBuilder();
  const lean = vi === 3 ? 0.05 : 0;
  g.box(1.0, 0.2, 1.0, BASALT, { y: 0.1, shade: 1.1 });
  g.cyl(0.46, 0.5, 0.14, 8, p.stoneDark, { y: 0.27 });
  const stalks: [number, number][] = [[0, 0], [0.19, 0.19], [-0.19, 0.19], [0.19, -0.19], [-0.19, -0.19]];
  for (const [x, z] of stalks) g.cyl(0.17, 0.2, 2.3, 7, p.stone, { x, z, y: 1.5, rz: lean, shade: 1.0 + (x + z) * 0.08 });
  g.cyl(0.46, 0.46, 0.09, 8, vi === 2 ? p.stoneDark : TURQ, { y: 0.8, rz: lean });
  g.cyl(0.43, 0.43, 0.07, 8, OCHRE, { y: 2.2, rz: lean });
  g.cyl(0.4, 0.4, 0.05, 8, GILT_DIM, { y: 2.3, rz: lean, shade: 1.1 });
  const lobes = vi === 1 ? 3 : 5;
  for (let i = 0; i < lobes; i++) {
    const [x, z] = stalks[i]!;
    g.cone(0.22, 0.5, 7, p.stone, { x: x * 1.4, z: z * 1.4, y: 2.55, rz: lean, shade: 1.12 });
  }
  g.box(0.95, 0.14, 0.95, p.stoneDark, { y: 2.86, rz: lean, shade: 1.0 });
  if (vi === 3) g.cone(0.2, 0.45, 6, p.stone, { x: 0.65, z: 0.5, y: 0.2, rz: 1.45 });
  return { lit: g.build(), glow: null };
}

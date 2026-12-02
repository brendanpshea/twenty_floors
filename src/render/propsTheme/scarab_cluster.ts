import { GeoBuilder } from '../gb';
import { rng } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/**
 * A knot of dead beetles (~1.4 across, 0.1 tall): a dozen glossy dark-green and bronze wing cases, each a flattened blob
 * with a darker split line, scattered in a rough ring with a few on their backs. Cheap floor litter, non-blocking. Pure
 * function of `seed`.
 */
export function buildScarabCluster(_look: ThemeLook, seed = 4): PG {
  const r = rng(seed * 13 + 1);
  const g = new GeoBuilder();
  const n = 11;
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 0.62;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const s = 0.09 + r() * 0.05;
    const ry = r() * Math.PI;
    const col = r() < 0.55 ? 0x1c3a36 : r() < 0.6 ? 0x4a3a1c : 0x23204a;
    g.ico(s, 0, col, { x, y: s * 0.35, z, sx: 1.25, sy: 0.55, ry, shade: 1.0 + r() * 0.5 });
    g.box(s * 0.04, s * 0.2, s * 1.8, 0x0c0e0e, { x, y: s * 0.62, z, ry }); // the split between the wing cases
  }
  return { lit: g.build(), glow: null };
}

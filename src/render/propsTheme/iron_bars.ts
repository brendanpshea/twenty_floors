import { GeoBuilder } from '../gb';
import { Soup, bezier, lift, rgb, tube } from '../procgeoTheme';
import type { PG, V3 } from '../procgeoTheme';
import { mergeGeos } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/** Cage front (2.0 wide, ~2.5 tall): stone sill and lintel the bars are socketed into, round bars with knobbed tips, two cross bands, and one bar bent outward. */
export function buildIronBars(look: ThemeLook): PG {
  const p = look.prop;
  const iron = lift(p.iron, 0.3);
  const g = new GeoBuilder();
  g.box(2.1, 0.22, 0.4, p.stone, { y: 0.11, shade: 1.0 }); // sill
  g.box(2.1, 0.06, 0.44, p.stoneDark, { y: 0.24, shade: 1.1 });
  g.box(2.1, 0.24, 0.4, p.stone, { y: 2.38, shade: 1.0 }); // lintel
  g.box(2.1, 0.06, 0.44, p.stoneDark, { y: 2.24, shade: 1.1 });
  g.box(1.9, 0.07, 0.09, iron, { y: 0.9, shade: 1.15 }); // cross bands
  g.box(1.9, 0.07, 0.09, iron, { y: 1.7, shade: 1.15 });
  const bent = 3;
  for (let i = 0; i < 7; i++) {
    if (i === bent) continue;
    const x = -0.9 + i * 0.3;
    g.cyl(0.04, 0.04, 2.0, 6, iron, { x, y: 1.25, shade: 1.1 });
    g.sphere(0.06, 5, 3, iron, { x, y: 0.31, shade: 1.3 }); // socket collars
    g.sphere(0.06, 5, 3, iron, { x, y: 2.19, shade: 1.3 });
  }
  // the bent bar: bulges toward the viewer (+z) between the bands, ends still socketed
  const x0 = -0.9 + bent * 0.3;
  const s = new Soup();
  const pts: V3[] = [];
  const P: V3[] = [[x0, 0.3, 0], [x0 + 0.02, 1.0, 0.45], [x0 - 0.02, 1.5, 0.5], [x0, 2.2, 0]];
  for (let i = 0; i <= 6; i++) pts.push(bezier(P[0]!, P[1]!, P[2]!, P[3]!, i / 6));
  const c = rgb(iron);
  tube(s, pts, pts.map(() => 0.042), 6, { color: (t) => [c[0] * (1.05 + 0.15 * t), c[1] * (1.05 + 0.15 * t), c[2] * (1.05 + 0.15 * t)] });
  const bar = s.geo();
  g.sphere(0.06, 5, 3, iron, { x: x0, y: 2.19, shade: 1.3 });
  return { lit: mergeGeos(g.build(), bar), glow: null };
}

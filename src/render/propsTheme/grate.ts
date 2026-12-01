import { GeoBuilder } from '../gb';
import { lift } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/** Iron grate set in a chamfered stone frame, low in the floor, with dark water and pale glints showing beneath the bars. */
export function buildGrate(look: ThemeLook): PG {
  const p = look.prop;
  const iron = lift(p.iron, 0.3);
  const g = new GeoBuilder();
  const S = 1.5;
  const t = 0.2;
  g.box(S - 0.1, 0.01, S - 0.1, 0x1e3a3c, { y: 0.004, shade: 1.0 }); // water below
  for (const [x, z, w, d] of [[-0.35, -0.3, 0.5, 0.06], [0.3, 0.2, 0.55, 0.05], [0.1, -0.5, 0.3, 0.04], [-0.3, 0.45, 0.35, 0.05]] as const) g.box(w, 0.012, d, 0x86c4c8, { x, y: 0.012, z, shade: 1.0 }); // glints
  // stone frame: two courses, the outer one chamfered by a lighter inner lip
  g.box(S, 0.06, t, p.stone, { z: -(S - t) / 2, y: 0.03, shade: 1.1 });
  g.box(S, 0.06, t, p.stone, { z: (S - t) / 2, y: 0.03, shade: 1.1 });
  g.box(t, 0.06, S - 2 * t, p.stone, { x: -(S - t) / 2, y: 0.03, shade: 1.1 });
  g.box(t, 0.06, S - 2 * t, p.stone, { x: (S - t) / 2, y: 0.03, shade: 1.1 });
  g.box(S - 0.1, 0.02, 0.05, p.stoneDark, { z: -(S - 2 * t) / 2 - 0.02, y: 0.07, shade: 1.1 });
  g.box(S - 0.1, 0.02, 0.05, p.stoneDark, { z: (S - 2 * t) / 2 + 0.02, y: 0.07, shade: 1.1 });
  // bars and two cross-straps
  const inner = S - 2 * t;
  for (let i = 0; i < 6; i++) g.box(0.07, 0.07, inner, iron, { x: -0.5 + i * 0.2, y: 0.05, shade: 1.15 });
  for (const z of [-0.25, 0.25]) g.box(inner, 0.05, 0.06, iron, { y: 0.04, z, shade: 0.95 });
  g.cyl(0.09, 0.09, 0.03, 6, iron, { x: 0.6, y: 0.09, z: 0.0, shade: 1.3 }); // lift ring boss
  g.box(0.14, 0.03, 0.05, iron, { x: 0.6, y: 0.1, z: 0.0, shade: 1.4 });
  g.ico(0.05, 0, 0x8a6a2a, { x: -0.6, y: 0.09, z: 0.3, sy: 0.5 }); // rust blots
  g.ico(0.04, 0, 0x8a6a2a, { x: 0.15, y: 0.09, z: -0.3, sy: 0.5 });
  return { lit: g.build(), glow: null };
}

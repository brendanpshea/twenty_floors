import { GeoBuilder } from '../gb';
import { rng } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

const ROPE = 0xc2a672;

/** Row of sharpened log stakes of uneven height, lashed with two turns of rope, a back beam and a mud berm at the foot. */
export function buildPalisade(look: ThemeLook): PG {
  const p = look.prop;
  const r = rng(21);
  const g = new GeoBuilder();
  const n = 6;
  g.box(1.95, 0.1, 0.5, 0x5a4a34, { y: 0.04, z: 0.04, shade: 0.9 }); // earth berm
  g.box(1.9, 0.1, 0.1, p.woodDark, { y: 0.6, z: 0.24, shade: 0.95 }); // back beams
  g.box(1.9, 0.1, 0.1, p.woodDark, { y: 1.2, z: 0.24, shade: 0.95 });
  for (let i = 0; i < n; i++) {
    const x = -0.82 + i * 0.328;
    const h = 1.7 + r() * 0.6;
    const rad = 0.15 + r() * 0.03;
    const lean = (r() - 0.5) * 0.07;
    const col = i % 2 ? p.wood : p.woodDark;
    g.cyl(rad, rad * 1.1, h, 7, col, { x, y: h / 2, rz: lean, shade: 0.95 + 0.1 * r() });
    g.cone(rad, 0.42, 7, p.wood, { x: x - lean * h * 0.5, y: h + 0.18, rz: lean, shade: 1.3, top: 0xe6cc9c }); // pale sharpened tip
    g.box(0.03, h * 0.7, 0.03, p.woodDark, { x: x + 0.07, y: h * 0.45, z: rad * 0.95, shade: 0.8 }); // bark crack
  }
  // rope lashings: wraps around the stakes at two heights, and a hanging loose end
  for (const y of [0.62, 1.22]) {
    g.box(1.9, 0.07, 0.04, ROPE, { y, z: -0.02 });
    for (let i = 0; i < n; i++) g.box(0.34, 0.07, 0.34, ROPE, { x: -0.82 + i * 0.328, y: y + 0.015, ry: 0.4, shade: 1.0 });
  }
  g.box(0.03, 0.3, 0.03, ROPE, { x: 0.45, y: 1.05, z: 0.18, rz: 0.1 });
  return { lit: g.build(), glow: null };
}

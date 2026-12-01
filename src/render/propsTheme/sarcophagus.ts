import { GeoBuilder } from '../gb';
import { rng } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/**
 * Stone sarcophagus (long axis along Z, ~1.3 x 1.0 x 2.1): plinth, panelled chest, a lid carved with a recumbent figure
 * (head, shoulders, folded arms, tapering shroud, feet) inside a raised border, and a cracked corner with a fallen chip.
 */
export function buildSarcophagus(look: ThemeLook): PG {
  const p = look.prop;
  const r = rng(11);
  const g = new GeoBuilder();
  g.box(1.34, 0.14, 2.14, p.stoneDark, { y: 0.07, shade: 1.0 }); // plinth
  g.box(1.14, 0.56, 1.94, p.stone, { y: 0.42, shade: 0.95 }); // chest
  for (const z of [-0.62, 0, 0.62]) g.box(1.18, 0.06, 0.06, p.stoneDark, { y: 0.5, z, shade: 1.0 }); // chest bands
  for (const x of [-0.58, 0.58]) g.box(0.04, 0.4, 1.6, p.stoneDark, { x, y: 0.42, shade: 1.05 }); // side panels
  g.box(1.26, 0.12, 2.06, p.stone, { y: 0.76, shade: 1.12 }); // lid slab, overhanging
  // lid: raised border and the carved figure, lighter than the slab so it reads from above
  const lid = 0.84;
  g.box(1.06, 0.05, 0.06, p.stoneDark, { y: lid + 0.02, z: -0.92 });
  g.box(1.06, 0.05, 0.06, p.stoneDark, { y: lid + 0.02, z: 0.92 });
  g.box(0.06, 0.05, 1.8, p.stoneDark, { x: -0.5, y: lid + 0.02 });
  g.box(0.06, 0.05, 1.8, p.stoneDark, { x: 0.5, y: lid + 0.02 });
  g.ico(0.17, 1, p.stone, { y: lid + 0.12, z: -0.62, sy: 0.75, shade: 1.3 }); // head
  g.box(0.5, 0.09, 0.22, p.stone, { y: lid + 0.07, z: -0.36, shade: 1.25 }); // shoulders
  g.box(0.3, 0.1, 0.5, p.stone, { y: lid + 0.08, z: 0.02, shade: 1.25 }); // chest and folded arms
  g.box(0.2, 0.05, 0.16, p.stoneDark, { y: lid + 0.135, z: 0.02, ry: 0.4, shade: 1.1 }); // crossed hands
  g.box(0.3, 0.08, 0.6, p.stone, { y: lid + 0.065, z: 0.55, shade: 1.2 }); // shroud
  g.box(0.22, 0.07, 0.2, p.stone, { y: lid + 0.055, z: 0.88, shade: 1.2 }); // feet
  // cracked corner (+x, +z): the lid is chipped away and a wedge has slid off
  g.box(0.34, 0.1, 0.34, p.stoneDark, { x: 0.5, y: 0.84, z: 0.86, ry: 0.5, shade: 0.95 }); // exposed break in the lid
  g.box(0.36, 0.1, 0.36, p.stone, { x: 0.78, y: 0.1, z: 1.12, rz: -0.25, ry: 0.5, shade: 1.15 }); // fallen chunk
  for (let i = 0; i < 3; i++) g.ico(0.06 + 0.03 * r(), 0, p.stone, { x: 0.62 + 0.25 * r(), y: 0.03, z: 1.15 + 0.1 * r(), sy: 0.6 });
  g.box(0.025, 0.02, 0.7, p.stoneDark, { x: 0.28, y: lid + 0.04, z: 0.62, ry: 0.25, shade: 0.8 }); // crack lines
  g.box(0.025, 0.02, 0.4, p.stoneDark, { x: -0.3, y: lid + 0.03, z: -0.15, ry: -0.5, shade: 0.8 });
  return { lit: g.build(), glow: null };
}

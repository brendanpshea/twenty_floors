import { GeoBuilder } from '../gb';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

const STRAW = 0xd4b868;
const ROPE = 0xb89a64;

/** Training dummy facing +Z: crossed-foot base, post, crossbar arms with straw hands, a banded straw torso, sack head and a red-and-white target patch. */
export function buildDummy(look: ThemeLook): PG {
  const p = look.prop;
  const g = new GeoBuilder();
  g.box(0.9, 0.1, 0.16, p.woodDark, { y: 0.05 }); // cross feet
  g.box(0.16, 0.1, 0.9, p.woodDark, { y: 0.05 });
  g.box(0.12, 0.12, 0.3, p.wood, { x: 0.3, y: 0.15, rz: 0.5, shade: 0.9 }); // brace
  g.cyl(0.09, 0.11, 2.0, 6, p.wood, { y: 1.0, shade: 1.0 }); // post
  g.box(1.45, 0.11, 0.11, p.wood, { y: 1.5, shade: 1.1 }); // crossbar arms
  for (const sx of [-1, 1]) {
    g.cyl(0.15, 0.13, 0.28, 7, STRAW, { x: sx * 0.76, y: 1.5, rz: Math.PI / 2, shade: 1.0 }); // straw hand
    for (let k = 0; k < 3; k++) g.cone(0.03, 0.16, 4, STRAW, { x: sx * (0.93 + k * 0.01), y: 1.44 + k * 0.06, z: (k - 1) * 0.06, rz: -sx * (Math.PI / 2 + 0.2 * k), shade: 1.1 }); // straw tufts
    g.cyl(0.07, 0.07, 0.07, 6, ROPE, { x: sx * 0.62, y: 1.5, rz: Math.PI / 2, shade: 1.0 }); // wrist binding
  }
  g.cyl(0.36, 0.3, 0.85, 8, STRAW, { y: 1.35, shade: 0.98 }); // straw torso
  for (const y of [1.08, 1.34, 1.6]) g.cyl(0.375, 0.375, 0.05, 8, ROPE, { y, shade: 1.0 }); // rope bands
  g.sphere(0.27, 8, 6, 0xe2d2a4, { y: 2.03, shade: 1.05 }); // sack head
  g.cone(0.08, 0.14, 5, 0xe2d2a4, { y: 2.33, shade: 1.1 }); // tied-off top
  g.box(0.28, 0.05, 0.28, ROPE, { y: 1.8, shade: 1.0 }); // neck tie
  g.box(0.14, 0.03, 0.03, 0x4a3a28, { x: -0.08, y: 2.06, z: 0.255, shade: 1.2 }); // stitched face marks
  g.box(0.14, 0.03, 0.03, 0x4a3a28, { x: 0.08, y: 2.06, z: 0.255, shade: 1.2 });
  // target patch on the chest
  g.cyl(0.25, 0.25, 0.04, 12, 0xb02a22, { y: 1.38, z: 0.33, rx: Math.PI / 2 });
  g.cyl(0.17, 0.17, 0.05, 12, 0xeee0b8, { y: 1.38, z: 0.33, rx: Math.PI / 2 });
  g.cyl(0.09, 0.09, 0.06, 10, 0xb02a22, { y: 1.38, z: 0.33, rx: Math.PI / 2 });
  // a stuck arrow and a wooden practice sword leaning on the post
  g.box(0.025, 0.025, 0.45, 0xcdbf9a, { x: 0.18, y: 1.5, z: 0.45, ry: 0.2, rx: 0.15 });
  g.box(0.1, 0.1, 0.02, 0xc0302a, { x: 0.2, y: 1.52, z: 0.67, shade: 1.0 });
  g.box(0.08, 0.9, 0.03, p.wood, { x: -0.38, y: 0.5, z: 0.3, rz: 0.12, rx: 0.1, shade: 1.15 });
  return { lit: g.build(), glow: null };
}

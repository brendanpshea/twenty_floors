import { GeoBuilder } from '../gb';
import { lift } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/** Writing desk (~1.7 x 1.0, front at +Z): two drawer pedestals with knobs, a leather-inlaid top, open book, inkpot with quill, and a lit candle. */
export function buildDesk(look: ThemeLook): PG {
  const p = { ...look.prop, wood: lift(look.prop.wood, 0.3), woodDark: lift(look.prop.woodDark, 0.2) };
  const g = new GeoBuilder();
  const glow = new GeoBuilder();
  for (const x of [-0.58, 0.58]) {
    g.box(0.46, 0.74, 0.8, p.wood, { x, y: 0.4, shade: 1.0 }); // pedestal
    for (const [i, y] of [0.62, 0.42, 0.22].entries()) {
      g.box(0.38, 0.17, 0.03, p.woodDark, { x, y, z: 0.41, shade: 1.0 }); // drawer face
      g.box(0.1, 0.03, 0.04, 0xc8a85a, { x, y, z: 0.44, shade: 1.1 + 0.05 * i }); // brass pull
    }
    g.box(0.5, 0.04, 0.84, p.woodDark, { x, y: 0.02 }); // plinth
  }
  g.box(0.9, 0.5, 0.05, p.woodDark, { y: 0.5, z: -0.35, shade: 0.9 }); // modesty panel
  g.box(1.8, 0.08, 1.0, p.wood, { y: 0.8, shade: 1.15 }); // top
  g.box(1.78, 0.025, 1.0, p.woodDark, { y: 0.74, shade: 0.9 }); // underside shadow lip
  g.box(0.9, 0.012, 0.55, 0x3a5a4a, { y: 0.846, z: 0.05, shade: 1.0 }); // leather inlay
  // open book
  g.box(0.6, 0.03, 0.42, 0x6a2e2e, { x: -0.3, y: 0.865, z: 0.05, ry: 0.15 }); // cover
  g.box(0.27, 0.03, 0.36, 0xece4c8, { x: -0.44, y: 0.895, z: 0.03, ry: 0.15, rz: 0.07, shade: 1.05 }); // left page
  g.box(0.27, 0.03, 0.36, 0xece4c8, { x: -0.16, y: 0.895, z: 0.08, ry: 0.15, rz: -0.07, shade: 1.05 }); // right page
  g.box(0.02, 0.04, 0.34, 0x2e2018, { x: -0.3, y: 0.89, z: 0.055, ry: 0.15 }); // gutter
  for (const k of [0, 1, 2]) g.box(0.17, 0.005, 0.015, 0x6a5a48, { x: -0.44, y: 0.915, z: -0.06 + k * 0.07, ry: 0.15 }); // text lines
  // inkpot and quill
  g.cyl(0.06, 0.07, 0.1, 7, 0x2a3a5a, { x: 0.35, y: 0.9, z: 0.2, shade: 1.5 });
  g.box(0.02, 0.02, 0.4, 0xf0ecd8, { x: 0.42, y: 1.0, z: 0.14, rx: 0.5, ry: -0.5, shade: 1.0 }); // quill
  g.cone(0.045, 0.28, 4, 0xe8e0c8, { x: 0.48, y: 1.1, z: 0.0, rx: -0.9, ry: -0.5, shade: 1.1 }); // feather
  // candle in a dish at the far corner
  g.cyl(0.14, 0.14, 0.03, 8, 0xc8a85a, { x: 0.68, y: 0.865, z: -0.25, shade: 1.0 });
  g.cyl(0.055, 0.06, 0.28, 7, 0xf0e4c0, { x: 0.68, y: 1.02, z: -0.25, shade: 1.1 });
  g.cyl(0.015, 0.015, 0.05, 4, 0x3a2a20, { x: 0.68, y: 1.185, z: -0.25 });
  glow.cone(0.05, 0.18, 5, 0xffffff, { x: 0.68, y: 1.3, z: -0.25, shade: 1.0 });
  glow.cone(0.03, 0.12, 4, 0xffffff, { x: 0.68, y: 1.28, z: -0.25, shade: 1.8 });
  // stacked scrolls
  g.cyl(0.04, 0.04, 0.3, 6, 0xe0d4b0, { x: 0.0, y: 0.88, z: -0.36, rz: Math.PI / 2, shade: 1.0 });
  g.cyl(0.04, 0.04, 0.26, 6, 0xd8ccA4, { x: 0.05, y: 0.93, z: -0.36, rz: Math.PI / 2, ry: 0.1, shade: 1.0 });
  return { lit: g.build(), glow: glow.build(), glowKind: 'flame' };
}

import { GeoBuilder } from '../gb';
import { lift } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/** Standing lectern (authored facing -Z, like the old one): stepped base, carved turned column, slanted reading top with a ledge and an open book with a ribbon. */
export function buildLectern(look: ThemeLook): PG {
  const p = { ...look.prop, wood: lift(look.prop.wood, 0.3), woodDark: lift(look.prop.woodDark, 0.2) };
  const g = new GeoBuilder();
  g.box(0.9, 0.08, 0.75, p.woodDark, { y: 0.04 });
  g.box(0.74, 0.1, 0.6, p.wood, { y: 0.13, shade: 1.1 });
  g.cyl(0.2, 0.3, 0.22, 8, p.wood, { y: 0.3, shade: 1.05 });
  g.cyl(0.14, 0.14, 0.7, 8, p.wood, { y: 0.74, shade: 1.15 }); // column
  for (const y of [0.52, 0.8, 1.02]) g.cyl(0.2, 0.2, 0.06, 8, p.woodDark, { y, shade: 1.1 }); // carved rings
  g.sphere(0.17, 8, 4, p.wood, { y: 0.66, sy: 0.7, shade: 1.2 }); // turned bulb
  g.cyl(0.3, 0.16, 0.2, 8, p.wood, { y: 1.15, shade: 1.1 }); // flaring support
  g.box(1.0, 0.08, 0.72, p.wood, { y: 1.4, rx: -0.5, shade: 1.2 }); // slanted desk
  g.box(1.0, 0.1, 0.07, p.woodDark, { y: 1.3, z: -0.3, shade: 1.1 }); // front ledge
  g.box(0.06, 0.1, 0.7, p.woodDark, { x: -0.5, y: 1.4, rx: -0.5, shade: 1.0 }); // side rails
  g.box(0.06, 0.1, 0.7, p.woodDark, { x: 0.5, y: 1.4, rx: -0.5, shade: 1.0 });
  // open book on the slope
  g.box(0.72, 0.03, 0.5, 0x2e4a64, { y: 1.47, z: 0.02, rx: -0.5 }); // cover
  g.box(0.32, 0.035, 0.44, 0xece4c8, { x: -0.17, y: 1.51, z: 0.03, rx: -0.5, rz: 0.06, shade: 1.1 });
  g.box(0.32, 0.035, 0.44, 0xece4c8, { x: 0.17, y: 1.51, z: 0.03, rx: -0.5, rz: -0.06, shade: 1.1 });
  g.box(0.025, 0.045, 0.44, 0x2a2018, { y: 1.5, z: 0.03, rx: -0.5 });
  g.box(0.035, 0.012, 0.3, 0xa02a2a, { x: 0.06, y: 1.435, z: -0.22, rx: -0.2 }); // ribbon hanging off the front
  for (const k of [0, 1, 2, 3]) {
    g.box(0.2, 0.006, 0.014, 0x6a5a48, { x: -0.17, y: 1.53 + k * 0.034, z: 0.0 + k * 0.064 - 0.02, rx: -0.5 });
    g.box(0.2, 0.006, 0.014, 0x6a5a48, { x: 0.17, y: 1.53 + k * 0.034, z: 0.0 + k * 0.064 - 0.02, rx: -0.5 });
  }
  return { lit: g.build(), glow: null };
}

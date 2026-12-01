import { GeoBuilder } from '../gb';
import { lift } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/**
 * Outflow pipe from the wall (authored for a wall on the -Z side): bolted square flange, a horizontal run with a
 * collar, an elbow dropping to a nozzle, rust streaks down the wall, a falling drip and a puddle beneath.
 */
export function buildPipe(look: ThemeLook): PG {
  const p = look.prop;
  const iron = lift(p.iron, 0.34);
  const g = new GeoBuilder();
  const y = 1.25;
  g.box(0.62, 0.62, 0.1, p.stoneDark, { y, z: -0.94, shade: 1.15 }); // wall plate
  for (const [x, yy] of [[-0.23, -0.23], [0.23, -0.23], [-0.23, 0.23], [0.23, 0.23]] as const) g.cyl(0.05, 0.05, 0.05, 6, iron, { x, y: y + yy, z: -0.86, rx: Math.PI / 2, shade: 1.4 }); // bolts
  g.cyl(0.25, 0.25, 0.08, 10, iron, { y, z: -0.86, rx: Math.PI / 2, shade: 1.2 }); // flange ring
  g.cyl(0.18, 0.18, 0.6, 10, iron, { y, z: -0.55, rx: Math.PI / 2, shade: 1.1 }); // horizontal run
  g.cyl(0.235, 0.235, 0.08, 10, iron, { y, z: -0.5, rx: Math.PI / 2, shade: 1.3 }); // collar
  g.sphere(0.2, 8, 5, iron, { y, z: -0.22, shade: 1.1 }); // elbow
  g.cyl(0.17, 0.17, 0.3, 10, iron, { y: y - 0.2, z: -0.22, shade: 1.0 }); // down pipe
  g.cyl(0.22, 0.2, 0.1, 10, iron, { y: y - 0.4, z: -0.22, shade: 1.3 }); // nozzle lip
  g.cyl(0.13, 0.13, 0.02, 10, 0x1c2c2c, { y: y - 0.455, z: -0.22 }); // wet mouth
  // rust and algae streaks on the wall below the plate
  g.box(0.12, 0.8, 0.02, 0x8a4a22, { x: -0.18, y: y - 0.7, z: -0.985, shade: 1.0 });
  g.box(0.07, 0.55, 0.02, 0xa8602c, { x: 0.12, y: y - 0.58, z: -0.985, shade: 1.0 });
  g.box(0.18, 0.5, 0.02, 0x4e7a34, { x: 0.0, y: y - 0.85, z: -0.98, shade: 0.9 });
  // drip, droplet and puddle
  g.box(0.025, 0.28, 0.025, 0x9ad0d8, { y: 0.78, z: -0.22 });
  g.sphere(0.04, 5, 3, 0xb8e4ea, { y: 0.62, z: -0.22, sy: 1.3 });
  g.cyl(0.32, 0.32, 0.015, 9, 0x2c5a58, { y: 0.01, z: -0.22 });
  g.cyl(0.16, 0.16, 0.02, 8, 0x8ac4c8, { y: 0.015, z: -0.22 });
  return { lit: g.build(), glow: null };
}

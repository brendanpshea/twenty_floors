import { GeoBuilder } from '../gb';
import type { ThemeLook } from '../themeLooks';
import { mixHex } from '../procgeo';
import { palette } from './shared';
import type { CommonGeo } from './shared';

const flameParts = (g: GeoBuilder, x: number, y: number, z: number, s: number): void => {
  g.cone(0.13 * s, 0.42 * s, 6, 0xffffff, { x, y: y + 0.2 * s, z, shade: 1.0 });
  g.cone(0.08 * s, 0.3 * s, 5, 0xffffff, { x: x + 0.02 * s, y: y + 0.17 * s, z, rz: 0.2, shade: 1.9 });
  g.cone(0.07 * s, 0.26 * s, 5, 0xffffff, { x: x - 0.05 * s, y: y + 0.13 * s, z: z + 0.03, rz: -0.35, shade: 1.3 });
};

/**
 * Wall torch (wall at local z = -1, flame hook as before): an iron backplate and bolts, a curved bracket arm into a cup ring, a
 * leaning wooden haft, a wrapped cloth head with a binding cord and a charred rim; the glow part is the flame. ~210 triangles.
 */
export function torch(look: ThemeLook, variant: number): CommonGeo {
  const p = palette(look);
  const g = new GeoBuilder();
  const cloth = variant === 1 ? 0xb89a6a : 0xc4b088;
  const cord = mixHex(p.woodDark, 0x6a4a2a, 0.5);
  // wall plate and bolts
  g.box(0.3, 0.5, 0.07, p.iron, { y: 1.05, z: -0.95 });
  for (const dy of [-0.17, 0.17]) g.box(0.07, 0.07, 0.04, mixHex(p.iron, 0xffffff, 0.35), { y: 1.05 + dy, z: -0.9 });
  // bracket arm out from the plate, then the cup ring around the haft
  g.box(0.08, 0.08, 0.34, p.iron, { y: 0.96, z: -0.78 });
  g.box(0.08, 0.26, 0.08, p.iron, { y: 1.06, z: -0.62, rx: 0.0 });
  g.cyl(0.14, 0.1, 0.12, 6, p.iron, { y: 1.04, z: -0.6 });
  // haft leans out from the wall
  g.cyl(0.075, 0.085, 0.78, 6, p.wood, { y: 1.28, z: -0.57, rx: -0.12, shade: 1.05 });
  // cloth head: bulging wrap, binding cord, charred rim
  g.cyl(0.2, 0.13, 0.34, 7, cloth, { y: 1.68, z: -0.52, rx: -0.12 });
  g.cyl(0.215, 0.215, 0.05, 7, cord, { y: 1.6, z: -0.53, rx: -0.12 });
  g.cyl(0.19, 0.19, 0.05, 7, cord, { y: 1.73, z: -0.51, rx: -0.12, shade: 0.9 });
  g.cyl(0.21, 0.2, 0.06, 7, mixHex(p.woodDark, 0x6a5a4a, 0.4), { y: 1.84, z: -0.5, rx: -0.12 });
  if (variant === 2) g.box(0.03, 0.2, 0.03, cloth, { x: 0.15, y: 1.55, z: -0.5, rz: 0.4 }); // a trailing rag
  const glow = new GeoBuilder();
  flameParts(glow, 0, 1.86, -0.49, 1.45);
  return { lit: g.build(), glow: glow.build(), glowKind: 'flame' };
}

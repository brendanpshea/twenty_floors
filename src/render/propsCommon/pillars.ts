import { GeoBuilder } from '../gb';
import type { ThemeLook } from '../themeLooks';
import { blob, mergeGeos, mixHex, rng } from '../procgeo';
import { palette } from './shared';
import type { CommonGeo } from './shared';

/** Flutes: thin raised ribs on the facets of an 8-sided shaft section, darker so the shaft reads as carved. */
function flutes(g: GeoBuilder, y: number, h: number, rBot: number, rTop: number, color: number): void {
  const rMid = (rBot + rTop) / 2 * Math.cos(Math.PI / 8) + 0.004;
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    g.box(0.14, h * 0.8, 0.03, color, { x: Math.sin(a) * rMid, z: Math.cos(a) * rMid, y, ry: a, shade: 0.9 });
  }
}

/**
 * Pillar: stepped plinth, three stacked shaft drums (slightly tapered, alternating tone, fluted ribs), a neck ring, a flared
 * capital and a square abacus. Variants change the capital (plain, scrolled corners, chamfered) and the wear. ~330 triangles.
 */
export function pillar(look: ThemeLook, variant: number): CommonGeo {
  const p = palette(look);
  const r = rng(4101 + variant * 733);
  const g = new GeoBuilder();
  const hi = mixHex(p.stone, 0xffffff, 0.12);
  g.box(1.08, 0.14, 1.08, p.stoneDark, { y: 0.07 });
  g.box(0.9, 0.12, 0.9, mixHex(p.stone, p.stoneDark, 0.4), { y: 0.2 });
  g.cyl(0.46, 0.5, 0.1, 8, p.stone, { y: 0.31, ry: Math.PI / 8 }); // torus-ish base moulding
  const drums: [number, number, number, number][] = [[0.36, 0.4, 0.36, 0.55], [0.34, 0.36, 0.91, 0.55], [0.32, 0.34, 1.46, 0.5]];
  drums.forEach(([rt, rb, y, h], i) => {
    g.cyl(rt, rb, h, 8, i % 2 ? hi : p.stone, { y: y + h / 2 - 0.0, ry: Math.PI / 8, shade: 0.97 + r() * 0.06 });
    flutes(g, y + h / 2, h, rb, rt, p.stoneDark);
    if (i < 2) g.cyl(rt + 0.045, rt + 0.045, 0.05, 8, p.stoneDark, { y: y + h, ry: Math.PI / 8 }); // drum joint
  });
  g.cyl(0.36, 0.3, 0.1, 8, p.stoneDark, { y: 2.0, ry: Math.PI / 8 }); // neck ring
  g.cyl(0.52, 0.34, 0.22, 8, hi, { y: 2.16, ry: Math.PI / 8 }); // flared echinus
  if (variant === 1) for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) g.ico(0.09, 0, p.stone, { x: sx * 0.42, z: sz * 0.42, y: 2.33, sy: 0.8 }); // scrolls
  if (variant === 2) g.cyl(0.62, 0.52, 0.14, 4, p.stone, { y: 2.34, ry: Math.PI / 4 });
  else g.box(1.0, 0.16, 1.0, p.stoneDark, { y: 2.36, shade: 1.05 }); // abacus
  g.box(0.92, 0.05, 0.92, hi, { y: 2.465 });
  const lit = g.build();
  // a chipped lump of fallen mortar by the base
  const chip = blob(0.09 + r() * 0.04, p.stoneDark, variant + 3, { x: 0.58, z: 0.5, y: 0.04, sy: 0.6, floor: -0.3 });
  return { lit: mergeGeos([lit, chip]), glow: null };
}

/**
 * Broken pillar: the plinth and two drums, a snapped top with a ring of jagged teeth at different heights around a lighter fracture
 * core, a fallen fluted drum lying beside it, and chips. ~460 triangles.
 */
export function brokenPillar(look: ThemeLook, variant: number): CommonGeo {
  const p = palette(look);
  const r = rng(5101 + variant * 619);
  const g = new GeoBuilder();
  const hi = mixHex(p.stone, 0xffffff, 0.12);
  const fresh = mixHex(p.stone, 0xffffff, 0.3);
  g.box(1.08, 0.14, 1.08, p.stoneDark, { y: 0.07 });
  g.box(0.9, 0.12, 0.9, mixHex(p.stone, p.stoneDark, 0.4), { y: 0.2 });
  g.cyl(0.46, 0.5, 0.1, 8, p.stone, { y: 0.31, ry: Math.PI / 8 });
  g.cyl(0.36, 0.4, 0.55, 8, p.stone, { y: 0.635, ry: Math.PI / 8 });
  flutes(g, 0.635, 0.55, 0.4, 0.36, p.stoneDark);
  g.cyl(0.395, 0.395, 0.05, 8, p.stoneDark, { y: 0.91, ry: Math.PI / 8 });
  const top = 0.9 + (variant % 3) * 0.1;
  g.cyl(0.34, 0.36, top - 0.91 + 0.02, 8, hi, { y: 0.91 + (top - 0.91) / 2, ry: Math.PI / 8 });
  // jagged fracture: teeth of different heights around the rim
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + r() * 0.2;
    const h = 0.1 + r() * 0.42;
    g.cone(0.13 + r() * 0.05, h, 3, i % 2 ? hi : p.stone, { x: Math.sin(a) * 0.24, z: Math.cos(a) * 0.24, y: top + h / 2 - 0.02, ry: a + r(), rx: (r() - 0.5) * 0.3, rz: (r() - 0.5) * 0.3 });
  }
  g.cyl(0.18, 0.2, 0.06, 6, fresh, { y: top + 0.01, ry: 0.3 }); // pale fracture core
  // the fallen drum, lying on its side with a fluted skin and a pale broken end
  const dx = 0.78, dz = 0.42, ry = 0.55 + variant * 0.4;
  g.cyl(0.35, 0.35, 0.62, 8, p.stone, { x: dx, z: dz, y: 0.35, rz: Math.PI / 2, ry, shade: 0.95 });
  for (const k of [-0.2, 0.2]) g.cyl(0.37, 0.37, 0.05, 8, p.stoneDark, { x: dx + Math.cos(ry) * k, z: dz - Math.sin(ry) * k, y: 0.35, rz: Math.PI / 2, ry }); // joint rings
  g.cyl(0.3, 0.3, 0.04, 8, fresh, { x: dx + Math.cos(ry) * 0.31, z: dz - Math.sin(ry) * 0.31, y: 0.35, rz: Math.PI / 2, ry });
  const lit = g.build();
  const chips = [0, 1, 2, 3, 4].map((i) => blob(0.06 + r() * 0.08, i % 2 ? p.stoneDark : p.stone, 7 + i + variant, { x: -0.55 + r() * 0.5, z: 0.3 + r() * 0.6, y: 0.04, sy: 0.6, floor: -0.3 }));
  return { lit: mergeGeos([lit, ...chips]), glow: null };
}

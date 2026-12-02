import { GeoBuilder } from '../gb';
import { Soup, blob, mergeGeos, mixc, noise3, rgb, rng, tube } from '../procgeoTheme';
import type { PG, RGB, V3 } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/**
 * Props of the Drowned Temple (cheap, code-built, no model packs): coral, kelp, shell piles, a rusted anchor, a sunken
 * altar, a barnacled statue, a giant clam, a glowing anemone, a waterlogged chest and the shrine landmark. Colours lean on
 * the look's stone and leaf entries with fixed sea hues (coral pink, rust, pearl, bioluminescent cyan); no real-world
 * religious symbols anywhere.
 */

const CYAN = 0x50f0e0;

/** Scale a built prop about its base (the floor stays at y = 0). */
function grow(pg: PG, k: number): PG {
  pg.lit?.scale(k, k, k);
  pg.glow?.scale(k, k, k);
  return pg;
}
const CORAL: number[] = [0xe27a6e, 0xeaa468, 0xa872c0, 0xf0e0c8];
const SHELL: number[] = [0xf4ead6, 0xf0c8a8, 0xd8e4d8, 0xf0d4c4];

/** A small crust of barnacles: grey-white cones in a patch. */
function barnacles(g: GeoBuilder, r: () => number, cx: number, cy: number, cz: number, spread: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * spread;
    g.cone(0.045 + 0.03 * r(), 0.07 + 0.05 * r(), 5, 0xd6d4c4, { x: cx + Math.cos(a) * d, y: cy + (r() - 0.5) * spread, z: cz + Math.sin(a) * d, shade: 0.9 + 0.2 * r() });
  }
}

/** Branching coral on a small rock: three or four forks, each ending in two tips, plus a brain-coral dome. */
export function buildCoral(look: ThemeLook, seed = 3): PG {
  const r = rng(seed * 7 + 1);
  const s = new Soup();
  const base = CORAL[seed % CORAL.length]!;
  const alt = CORAL[(seed + 1) % CORAL.length]!;
  const c0 = rgb(base), c1 = rgb(alt);
  const stone = rgb(look.prop.stoneDark);
  blob(s, 0.5, [0, 0.12, 0], { sy: 0.45, sx: 1.1, noise: 0.25, seed, detail: 0, color: (y) => mixc(stone, rgb(look.prop.stone), y) });
  const forks = 4 + (seed % 2);
  for (let i = 0; i < forks; i++) {
    const a = (i / forks) * Math.PI * 2 + r() * 0.6;
    const rad = 0.12 + 0.22 * r();
    const h = 1.1 + 0.8 * r();
    const bx = Math.cos(a) * rad, bz = Math.sin(a) * rad;
    const lean = 0.18 + 0.2 * r();
    const mid: V3 = [bx + Math.cos(a) * lean * 0.5, h * 0.55, bz + Math.sin(a) * lean * 0.5];
    tube(s, [[bx, 0.1, bz], mid], [0.16, 0.11], 5, { color: (t) => mixc(mixc(c0, stone, 0.25), c0, t) });
    for (let k = 0; k < 2; k++) {
      const a2 = a + (k ? 0.9 : -0.9) + (r() - 0.5) * 0.4;
      const tip: V3 = [mid[0] + Math.cos(a2) * 0.28, mid[1] + 0.35 + 0.2 * r(), mid[2] + Math.sin(a2) * 0.28];
      tube(s, [mid, tip], [0.11, 0.035], 4, { capEnd: true, color: (t) => mixc(c0, c1, t) });
    }
  }
  // a brain-coral dome at the foot
  blob(s, 0.3, [0.45 * (seed % 2 ? 1 : -1), 0.2, 0.3], { sy: 0.7, noise: 0.18, seed: seed + 5, detail: 0, color: (y) => mixc(rgb(0xb89a78), c1, y) });
  return { lit: s.geo(), glow: null };
}

/** Kelp: a clump of long, wavy olive ribbons, darker at the root. */
export function buildKelp(look: ThemeLook, seed = 4): PG {
  const r = rng(seed * 11 + 2);
  const s = new Soup();
  const leaf = rgb(look.prop.leaf ?? 0x2a8a5a);
  const root = [0.2, 0.4, 0.2] as RGB;
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + r() * 0.5;
    const rad = 0.06 + 0.32 * Math.sqrt((i + 0.5) / n);
    const h = 1.7 + 0.7 * r();
    const bx = Math.cos(a) * rad, bz = Math.sin(a) * rad;
    const sway = 0.2 + 0.25 * r();
    const dx = Math.cos(a + 1.2), dz = Math.sin(a + 1.2);
    const pts: V3[] = [];
    for (let k = 0; k <= 3; k++) {
      const t = k / 3;
      const w = Math.sin(t * 3.2 + i) * sway * t;
      pts.push([bx + dx * w, t * h, bz + dz * w]);
    }
    const tone = 0.85 + 0.3 * noise3(i, 2, 1, seed);
    tube(s, pts, [0.09, 0.14, 0.13, 0.02], 3, { capEnd: true, color: (t) => mixc(root, mixc(leaf, rgb(0x9ad070), 0.35 * t), Math.min(1, 0.3 + t * 0.9)).map((v) => v * tone) as RGB });
  }
  return { lit: s.geo(), glow: null };
}

/** A heap of scallop shells, a conch and a few pale fragments. Low and flat. */
export function buildShellPile(_look: ThemeLook, seed = 5): PG {
  const r = rng(seed * 5 + 3);
  const g = new GeoBuilder();
  g.ico(0.5, 0, 0xa8a48e, { y: 0.04, sy: 0.18, sx: 1.1, shade: 0.9 });
  const n = 7 + (seed % 3);
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 0.5;
    const sc = 0.14 + 0.1 * r();
    const col = SHELL[Math.floor(r() * SHELL.length)]!;
    g.sphere(sc, 6, 3, col, { x: Math.cos(a) * d, y: 0.05 + 0.1 * (1 - d), z: Math.sin(a) * d, sy: 0.4, sz: 0.85, ry: r() * 6, rx: (r() - 0.5) * 0.9, shade: 1.1 + 0.25 * r() });
  }
  // a conch lying on its side
  g.cone(0.16, 0.5, 6, 0xf0c8a8, { x: 0.15, y: 0.16, z: -0.1, rz: Math.PI / 2 - 0.2, ry: r() * 3, shade: 1.1 });
  g.sphere(0.15, 6, 4, 0xe8b898, { x: -0.06, y: 0.16, z: -0.12, sy: 0.9, shade: 1.1 });
  return { lit: g.build(), glow: null };
}

/** A rusted ship's anchor propped against the wall side of its cell, with a few links of chain and barnacles. */
export function buildAnchor(look: ThemeLook): PG {
  const r = rng(77);
  const s = new Soup();
  const iron = rgb(look.prop.iron);
  const rust = rgb(0x8a4a2a);
  const col = (t: number): RGB => mixc(iron, rust, 0.3 + 0.5 * t);
  // shaft, leaning
  const lean = 0.18;
  tube(s, [[0, 0.12, 0], [lean * 0.5, 0.8, 0], [lean, 1.5, 0]], [0.075, 0.07, 0.065], 5, { capEnd: true, color: (t) => col(t) });
  // curved arms: two flukes from the crown
  for (const side of [-1, 1]) {
    const arm: V3[] = [];
    for (let k = 0; k <= 4; k++) {
      const a = (k / 4) * 1.15;
      arm.push([Math.sin(a) * 0.55 * side * 1.0, 0.18 + (1 - Math.cos(a)) * 0.5, 0]);
    }
    tube(s, arm, [0.06, 0.06, 0.055, 0.05, 0.04], 5, { color: (t) => col(0.3 + t * 0.4) });
  }
  const g = new GeoBuilder();
  // flukes (pointed) at the arm ends
  for (const side of [-1, 1]) g.cone(0.14, 0.32, 4, 0x7a4e32, { x: side * 0.5, y: 0.6, z: 0, rz: side * -0.9, shade: 1.0 });
  // stock across the top, ring above it
  g.box(0.8, 0.09, 0.09, 0x5a4636, { x: lean, y: 1.38, z: 0, shade: 0.9 });
  g.cyl(0.13, 0.13, 0.035, 8, 0x6a6a64, { x: lean, y: 1.62, z: 0, rx: Math.PI / 2, shade: 1.0 });
  // chain links trailing across the floor
  for (let i = 0; i < 4; i++) g.box(0.12, 0.05, 0.08, 0x6a5444, { x: lean + 0.1 + i * 0.14, y: 0.04, z: 0.34 + 0.06 * Math.sin(i * 1.7), ry: i * 0.6, shade: 0.9 });
  barnacles(g, r, 0.05, 0.4, 0.09, 0.12, 5);
  g.ico(0.12, 0, 0x4a7a4a, { x: 0.12, y: 1.0, z: 0.07, sy: 0.7, shade: 0.9 }); // algae
  return { lit: mergeGeos(s.geo(), g.build()), glow: null };
}

/** A weathered stone altar slab on two steps, a shallow bowl on top holding a pool of cyan light, barnacled and draped in kelp. */
export function buildSunkenAltar(look: ThemeLook): PG {
  const p = look.prop;
  const r = rng(31);
  const g = new GeoBuilder();
  g.box(1.7, 0.2, 1.1, p.stoneDark, { y: 0.1, shade: 0.95 });
  g.box(1.45, 0.22, 0.9, p.stone, { y: 0.31, shade: 1.0 });
  g.box(1.25, 0.36, 0.7, p.stone, { y: 0.6, shade: 1.08 });
  g.box(1.35, 0.07, 0.8, p.stoneDark, { y: 0.81, shade: 1.1 }); // top slab lip
  // carved front panel: three plain vertical grooves
  for (const x of [-0.3, 0, 0.3]) g.box(0.09, 0.26, 0.03, p.stoneDark, { x, y: 0.6, z: 0.36, shade: 0.7 });
  // bowl and the light in it
  g.cyl(0.3, 0.2, 0.14, 9, p.stoneDark, { y: 0.92, shade: 1.0 });
  g.cyl(0.33, 0.33, 0.05, 9, p.stone, { y: 1.0, shade: 1.15 });
  barnacles(g, r, -0.5, 0.5, 0.36, 0.2, 7);
  barnacles(g, r, 0.55, 0.3, 0.45, 0.18, 5);
  g.ico(0.2, 0, 0x3a7a52, { x: -0.7, y: 0.28, z: 0.4, sy: 0.55, shade: 0.9 }); // algae
  g.ico(0.16, 0, 0x3a7a52, { x: 0.78, y: 0.22, z: -0.2, sy: 0.55, shade: 0.9 });
  const glow = new GeoBuilder();
  glow.cyl(0.26, 0.26, 0.03, 9, CYAN, { y: 1.015 });
  glow.sphere(0.1, 6, 4, 0xd8fff8, { y: 1.12, sy: 0.8 });
  return { lit: g.build(), glow: glow.build(), glowKind: 'steady' };
}

/** A weathered robed figure with the head gone (it lies at the plinth's foot), crusted with barnacles, kelp over one shoulder. */
export function buildDrownedStatue(look: ThemeLook, seed = 9): PG {
  const p = look.prop;
  const r = rng(seed);
  const g = new GeoBuilder();
  g.box(1.1, 0.2, 1.1, p.stoneDark, { y: 0.1, shade: 0.95 });
  g.box(0.9, 0.22, 0.9, p.stone, { y: 0.31, shade: 1.0 });
  // robed body, a little lopsided
  g.cyl(0.3, 0.46, 1.05, 8, p.stone, { y: 1.0, shade: 1.0 });
  g.cyl(0.22, 0.3, 0.5, 8, p.stone, { y: 1.72, rz: 0.06, shade: 1.08 });
  g.sphere(0.3, 7, 4, p.stone, { y: 1.98, sy: 0.55, shade: 1.12 });
  for (const a of [0.6, 2.0, 3.3, 4.6]) g.box(0.05, 0.9, 0.05, p.stoneDark, { x: Math.cos(a) * 0.38, z: Math.sin(a) * 0.38, y: 0.9, shade: 1.0 });
  // broken neck, one arm stump, and the fallen head at the foot
  g.cyl(0.1, 0.13, 0.14, 6, p.stoneDark, { y: 2.12, shade: 0.9 });
  g.box(0.13, 0.35, 0.14, p.stone, { x: 0.34, y: 1.7, z: 0.1, rz: -0.35, shade: 1.0 });
  g.sphere(0.2, 7, 5, p.stone, { x: -0.55, y: 0.44, z: 0.5, shade: 1.1 });
  g.box(0.18, 0.1, 0.05, p.stoneDark, { x: -0.55, y: 0.43, z: 0.7, shade: 0.75 });
  barnacles(g, r, 0.0, 0.9, 0.35, 0.3, 9);
  barnacles(g, r, 0.2, 1.7, 0.3, 0.2, 5);
  // algae stain on the plinth and a trailing kelp strand
  g.ico(0.3, 0, 0x3a7050, { x: -0.3, y: 0.4, z: 0.4, sy: 0.4, shade: 0.9 });
  g.cyl(0.04, 0.03, 1.1, 4, 0x2e6a44, { x: 0.3, y: 1.55, z: 0.4, rz: 0.1, shade: 0.95 });
  return grow({ lit: g.build(), glow: null }, 1.15);
}

/** A giant clam: ridged lower shell, upper shell propped open, a pearl glowing in the flesh. */
export function buildGiantClam(look: ThemeLook, seed = 6): PG {
  const r = rng(seed);
  const g = new GeoBuilder();
  const shellA = 0xd8cdb8;
  const shellB = 0xb8b4a0;
  g.ico(0.72, 1, shellB, { y: 0.2, sy: 0.42, sz: 0.85, shade: 0.95 });
  g.ico(0.72, 1, shellA, { y: 0.78, z: -0.52, sy: 0.42, sz: 0.85, rx: -1.0, shade: 1.0 });
  // ridges on the lower shell
  for (let i = -3; i <= 3; i++) g.box(0.07, 0.07, 0.55, 0xece4d0, { x: i * 0.18, y: 0.34 - Math.abs(i) * 0.03, z: 0.12, ry: i * 0.18, rx: 0.5, shade: 1.0 });
  // flesh
  g.ico(0.5, 0, 0x3a6a78, { y: 0.34, sy: 0.3, sz: 0.7, shade: 0.9 });
  g.ico(0.12, 0, 0x5a8a62, { x: 0.45, y: 0.2, z: 0.3, sy: 0.6, shade: 0.9 }); // algae
  barnacles(g, r, 0.2, 0.28, 0.72, 0.25, 4);
  const glow = new GeoBuilder();
  glow.sphere(0.16, 7, 4, 0xe8fffa, { y: 0.52, z: 0.02 });
  return grow({ lit: g.build(), glow: glow.build(), glowKind: 'steady' }, 1.3);
}

/** A bioluminescent anemone: a pale stalk and a crown of waving tentacles whose tips glow. */
export function buildGlowAnemone(look: ThemeLook, seed = 2): PG {
  const r = rng(seed * 3 + 8);
  const s = new Soup();
  const glow = new GeoBuilder();
  const stone = rgb(look.prop.stoneDark);
  blob(s, 0.34, [0, 0.07, 0], { sy: 0.35, noise: 0.25, seed, detail: 0, color: (y) => mixc(stone, rgb(look.prop.stone), y) });
  const teal = rgb(0x2a8a88);
  const n = 11;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r() * 0.3;
    const rad = 0.05 + 0.08 * r();
    const h = 0.5 + 0.32 * r();
    const lean = 0.2 + 0.18 * r();
    const bx = Math.cos(a) * rad, bz = Math.sin(a) * rad;
    const tip: V3 = [bx + Math.cos(a) * lean, h, bz + Math.sin(a) * lean];
    const mid: V3 = [bx + Math.cos(a) * lean * 0.3, h * 0.55, bz + Math.sin(a) * lean * 0.3];
    tube(s, [[bx, 0.1, bz], mid, tip], [0.06, 0.04, 0.022], 3, { color: (t) => mixc(teal, rgb(0x80f0e0), t * 0.7) });
    glow.sphere(0.07, 5, 3, CYAN, { x: tip[0], y: tip[1] + 0.02, z: tip[2] });
  }
  return grow({ lit: s.geo(), glow: glow.build(), glowKind: 'steady' }, 1.3);
}

/** A waterlogged chest: sagging lid a little ajar, rotted planks, rusted bands, shells and algae on top. */
export function buildSunkenChest(look: ThemeLook): PG {
  const p = look.prop;
  const r = rng(53);
  const g = new GeoBuilder();
  const wood = 0x5a5a40;
  const woodD = 0x3a3c2c;
  const rust = 0x8a4a2a;
  g.box(0.95, 0.4, 0.6, wood, { y: 0.22, shade: 0.95 });
  g.box(0.98, 0.14, 0.63, woodD, { y: 0.07, shade: 0.8 });
  // lid, tilted open at the back
  g.box(0.95, 0.12, 0.62, wood, { y: 0.55, z: -0.05, rx: -0.12, shade: 1.0 });
  g.cyl(0.31, 0.31, 0.95, 6, wood, { y: 0.52, z: -0.02, rz: Math.PI / 2, sy: 0.5, shade: 0.95 });
  for (const x of [-0.32, 0.32]) {
    g.box(0.08, 0.46, 0.64, rust, { x, y: 0.24, shade: 0.9 });
    g.box(0.08, 0.1, 0.64, rust, { x, y: 0.58, z: -0.04, rx: -0.12, shade: 0.9 });
  }
  g.box(0.1, 0.12, 0.05, p.iron, { y: 0.4, z: 0.33, shade: 1.0 }); // lock plate
  g.ico(0.2, 0, 0x3a7a52, { x: -0.25, y: 0.62, z: 0.05, sy: 0.45, shade: 0.9 });
  g.sphere(0.09, 5, 3, 0xeadfca, { x: 0.28, y: 0.5, z: 0.32, sy: 0.4, shade: 1.0 });
  g.sphere(0.07, 5, 3, 0xdcb8a0, { x: 0.52, y: 0.05, z: 0.35, sy: 0.4, shade: 1.0 });
  barnacles(g, r, -0.35, 0.3, 0.32, 0.12, 4);
  return { lit: g.build(), glow: null };
}

/**
 * Landmark: a sunken shrine. A round stone dais with a shallow ring of dark water, four pillars of different heights
 * (two broken), a pedestal in the middle and a pearl-bright orb of cyan light above it. About 2.4 across, 3.2 tall.
 */
export function buildDrownedShrine(look: ThemeLook): PG {
  const p = look.prop;
  const r = rng(101);
  const g = new GeoBuilder();
  g.cyl(1.15, 1.25, 0.22, 12, p.stoneDark, { y: 0.11, shade: 0.95 });
  g.cyl(1.0, 1.1, 0.16, 12, p.stone, { y: 0.3, shade: 1.0 });
  g.cyl(0.62, 0.7, 0.2, 10, p.stone, { y: 0.48, shade: 1.08 });
  // pillars in a ring
  const hs = [2.5, 1.5, 2.1, 0.9];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.6;
    const x = Math.cos(a) * 0.95, z = Math.sin(a) * 0.95;
    g.cyl(0.17, 0.2, hs[i]!, 7, p.stone, { x, z, y: 0.38 + hs[i]! / 2, shade: 1.05 });
    g.cyl(0.24, 0.24, 0.1, 7, p.stoneDark, { x, z, y: 0.43, shade: 1.0 });
    if (hs[i]! > 2) g.cyl(0.24, 0.2, 0.12, 7, p.stoneDark, { x, z, y: 0.38 + hs[i]!, shade: 1.0 });
    else g.ico(0.12, 0, p.stoneDark, { x: x + 0.12, y: 0.4 + hs[i]!, z, shade: 0.9, sy: 0.6 }); // broken top
    barnacles(g, r, x, 0.7 + 0.3 * i, z + 0.18, 0.12, 4);
  }
  // pedestal, a shallow bowl and fallen kelp
  g.cyl(0.18, 0.26, 0.9, 8, p.stone, { y: 1.05, shade: 1.1 });
  g.cyl(0.42, 0.22, 0.14, 9, p.stoneDark, { y: 1.58, shade: 1.0 });
  g.ico(0.3, 0, 0x3a7a52, { x: 0.7, y: 0.4, z: 0.4, sy: 0.45, shade: 0.9 });
  g.ico(0.26, 0, 0x3a7a52, { x: -0.9, y: 0.36, z: -0.3, sy: 0.45, shade: 0.9 });
  const glow = new GeoBuilder();
  glow.sphere(0.24, 8, 5, 0xe0fffa, { y: 1.98 });
  glow.cyl(0.38, 0.38, 0.03, 9, CYAN, { y: 1.66 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    glow.sphere(0.04, 4, 3, CYAN, { x: Math.cos(a) * 0.5, y: 2.1 + 0.18 * Math.sin(i * 2), z: Math.sin(a) * 0.5 });
  }
  // a fine ring of light low round the dais edge
  glow.cyl(1.05, 1.05, 0.02, 12, 0x30c8c0, { y: 0.4 });
  return { lit: g.build(), glow: glow.build(), glowKind: 'steady' };
}

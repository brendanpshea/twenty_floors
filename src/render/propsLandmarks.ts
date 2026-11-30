import { GeoBuilder } from './gb';
import type { BufferGeometry } from 'three';
import type { ThemeLook } from './themeLooks';

/**
 * Procedural stand-ins for the landmark props (one large centrepiece per floor, see src/gen/dress.ts) and for the
 * newer furniture types (cauldron, cage, workbench, pallet, sword mount). They are what `quality=low` draws and what
 * shows until the model packs have loaded; the model variants in propModels.ts replace them at medium and high.
 * Each is about one cell (2 units) wide, a landmark 2.5 to 4 tall.
 */

export interface LandmarkGeo {
  lit: BufferGeometry | null;
  glow: BufferGeometry | null;
  glowKind?: 'flame' | 'steady';
}

type B = (look: ThemeLook) => LandmarkGeo;

const flame = (g: GeoBuilder, x: number, y: number, z: number, s: number): void => {
  g.cone(0.13 * s, 0.42 * s, 6, 0xffffff, { x, y: y + 0.2 * s, z, shade: 1.0 });
  g.cone(0.08 * s, 0.3 * s, 5, 0xffffff, { x: x + 0.02 * s, y: y + 0.17 * s, z, rz: 0.2, shade: 1.9 });
};

export const LANDMARK_BUILDERS: Record<string, B> = {
  cauldron: (look) => {
    const p = look.prop;
    const g = new GeoBuilder();
    g.sphere(0.55, 9, 6, p.iron, { y: 0.55, sy: 0.85, shade: 0.9 });
    g.cyl(0.5, 0.42, 0.12, 9, p.iron, { y: 0.98, shade: 1.1 });
    g.cyl(0.43, 0.43, 0.04, 9, 0x4a6a3a, { y: 1.0, shade: 1.0 });
    for (const a of [0, 2.1, 4.2]) g.box(0.09, 0.3, 0.09, p.iron, { x: Math.cos(a) * 0.38, z: Math.sin(a) * 0.38, y: 0.12 });
    return { lit: g.build(), glow: null };
  },
  cage: (look) => {
    const p = look.prop;
    const g = new GeoBuilder();
    g.box(0.9, 0.08, 0.9, p.iron, { y: 0.04 });
    g.box(0.96, 0.08, 0.96, p.iron, { y: 0.9 });
    for (const [x, z] of [[-0.42, -0.42], [0.42, -0.42], [-0.42, 0.42], [0.42, 0.42], [0, -0.42], [0, 0.42], [-0.42, 0], [0.42, 0]] as const) g.box(0.05, 0.84, 0.05, p.iron, { x, z, y: 0.48 });
    g.cone(0.3, 0.25, 4, p.iron, { y: 1.1, ry: 0.78 });
    return { lit: g.build(), glow: null };
  },
  workbench: (look) => {
    const p = look.prop;
    const g = new GeoBuilder();
    g.box(1.7, 0.12, 0.8, p.wood, { y: 0.84 });
    for (const [x, z] of [[-0.75, -0.3], [0.75, -0.3], [-0.75, 0.3], [0.75, 0.3]] as const) g.box(0.12, 0.8, 0.12, p.woodDark, { x, z, y: 0.4 });
    g.box(1.5, 0.08, 0.7, p.woodDark, { y: 0.3, shade: 0.9 });
    g.box(0.3, 0.1, 0.18, p.iron, { x: -0.4, y: 0.95, z: 0.05, ry: 0.4 });
    return { lit: g.build(), glow: null };
  },
  pallet: (look) => {
    const p = look.prop;
    const g = new GeoBuilder();
    g.box(1.2, 0.1, 1.2, p.woodDark, { y: 0.08 });
    g.box(1.1, 0.5, 1.1, p.wood, { y: 0.4, shade: 0.95 });
    for (const x of [-0.37, 0, 0.37]) g.box(0.05, 0.52, 1.14, p.woodDark, { x, y: 0.4 });
    return { lit: g.build(), glow: null };
  },
  sword_mount: (look) => {
    const p = look.prop;
    const g = new GeoBuilder();
    g.box(1.0, 0.7, 0.06, p.woodDark, { y: 1.5, z: -0.96 });
    g.box(0.12, 0.7, 0.04, 0xb8bcc8, { y: 1.5, z: -0.9, rz: 0.78 });
    g.box(0.12, 0.7, 0.04, 0xb8bcc8, { y: 1.5, z: -0.9, rz: -0.78 });
    g.box(0.5, 0.06, 0.05, p.iron, { y: 1.5, z: -0.88 });
    return { lit: g.build(), glow: null };
  },

  // ---- landmarks -----------------------------------------------------------------------------------------------
  lm_tent: (look) => {
    const p = look.prop;
    const g = new GeoBuilder();
    g.cone(1.35, 1.9, 4, 0xb8a888, { y: 0.95, ry: Math.PI / 4, shade: 1.0 });
    g.box(0.5, 0.9, 0.04, 0x3a2a20, { y: 0.45, z: 0.95, ry: 0 });
    for (const x of [-0.5, 0.5]) g.cyl(0.05, 0.05, 2.1, 5, p.woodDark, { x: x * 1.1, y: 1.0, z: 1.0, rz: x * 0.2 });
    g.cyl(0.5, 0.55, 0.14, 8, p.stoneDark, { x: -0.95, z: 1.1, y: 0.07 });
    g.box(0.5, 0.35, 0.5, p.wood, { x: 1.0, y: 0.18, z: 1.0 });
    return { lit: g.build(), glow: null };
  },
  lm_mausoleum: (look) => {
    const p = look.prop;
    const g = new GeoBuilder();
    g.box(2.1, 0.2, 2.5, p.stoneDark, { y: 0.1 });
    g.box(1.7, 1.5, 2.1, p.stone, { y: 0.95 });
    g.cone(1.6, 0.9, 4, p.stoneDark, { y: 2.15, ry: Math.PI / 4, sx: 1.0, sz: 1.2 });
    g.box(0.6, 1.0, 0.1, 0x20242c, { y: 0.7, z: 1.08 });
    for (const x of [-0.7, 0.7]) g.cyl(0.14, 0.16, 1.4, 6, p.stone, { x, y: 0.9, z: 1.18, shade: 1.1 });
    return { lit: g.build(), glow: null };
  },
  lm_obelisk: (look) => {
    const p = look.prop;
    const g = new GeoBuilder();
    g.box(1.5, 0.25, 1.5, p.stoneDark, { y: 0.12 });
    g.cyl(0.32, 0.5, 3.0, 4, p.stone, { y: 1.75, ry: Math.PI / 4 });
    g.cone(0.34, 0.5, 4, p.stoneDark, { y: 3.5, ry: Math.PI / 4, shade: 1.1 });
    for (const [x, z, h] of [[0.9, 0.4, 0.9], [-0.8, 0.5, 0.7], [-0.2, -0.9, 1.1]] as const) g.box(0.28, h, 0.28, p.stoneDark, { x, z, y: h / 2 + 0.1, ry: x });
    const glow = new GeoBuilder();
    glow.box(0.12, 0.9, 0.04, 0xffffff, { y: 1.7, z: 0.3, ry: 0 });
    glow.box(0.12, 0.5, 0.04, 0xffffff, { y: 2.5, z: 0.18 });
    return { lit: g.build(), glow: glow.build(), glowKind: 'steady' };
  },
  lm_fountain: (look) => {
    const p = look.prop;
    const g = new GeoBuilder();
    g.cyl(1.2, 1.3, 0.45, 12, p.stone, { y: 0.22 });
    g.cyl(1.0, 1.0, 0.08, 12, 0x3c6a6a, { y: 0.42 });
    g.cyl(0.25, 0.35, 0.9, 8, p.stone, { y: 0.8 });
    g.cyl(0.6, 0.3, 0.2, 10, p.stone, { y: 1.35 });
    g.sphere(0.2, 6, 4, p.stoneDark, { y: 1.6 });
    return { lit: g.build(), glow: null };
  },
  lm_mushroom_tree: () => {
    const g = new GeoBuilder();
    const glow = new GeoBuilder();
    g.cyl(0.45, 0.7, 0.8, 8, 0xe8e0d0, { y: 0.4, shade: 1.3 });
    g.cyl(0.38, 0.45, 2.4, 8, 0xf2ece0, { y: 1.8, shade: 1.4 });
    g.cyl(0.9, 0.5, 0.2, 10, 0xb8b0b8, { y: 3.1, shade: 0.7 });
    glow.sphere(1.55, 12, 6, 0xffffff, { y: 3.15, sy: 0.55, shade: 1.0, top: 0xffffff });
    glow.sphere(0.6, 7, 4, 0xffffff, { y: 3.95, sy: 0.5, shade: 1.6 });
    for (const [x, z] of [[0.8, 0.4], [-0.6, 0.7], [-0.2, -0.9], [0.6, -0.6]] as const) glow.sphere(0.16, 5, 3, 0xffffff, { x, z, y: 3.55, sy: 0.4, shade: 1.9 });
    for (const [x, z, h, r] of [[1.1, 0.6, 0.5, 0.22], [-0.9, 0.9, 0.35, 0.16], [-0.8, -0.9, 0.4, 0.2]] as const) {
      g.cyl(0.05, 0.08, h, 5, 0xd8d0b8, { x, z, y: h / 2 });
      glow.sphere(r, 6, 3, 0xffffff, { x, z, y: h + 0.02, sy: 0.55 });
    }
    return { lit: g.build(), glow: glow.build(), glowKind: 'steady' };
  },
  lm_siege: (look) => {
    const p = look.prop;
    const g = new GeoBuilder();
    g.box(1.8, 0.2, 1.1, p.wood, { y: 0.45 });
    for (const z of [-0.6, 0.6]) for (const x of [-0.6, 0.6]) g.cyl(0.32, 0.32, 0.12, 8, p.woodDark, { x, z, y: 0.32, rx: Math.PI / 2 });
    g.box(0.12, 1.5, 0.12, p.woodDark, { x: -0.3, y: 1.3, z: 0.3, rz: 0.2 });
    g.box(0.12, 1.5, 0.12, p.woodDark, { x: -0.3, y: 1.3, z: -0.3, rz: 0.2 });
    g.box(1.9, 0.1, 0.1, p.wood, { x: 0.2, y: 2.0, rz: -0.45 });
    g.cyl(0.3, 0.3, 0.25, 7, p.stoneDark, { x: 1.0, y: 1.45 });
    return { lit: g.build(), glow: null };
  },
  lm_reading: (look) => {
    const p = look.prop;
    const g = new GeoBuilder();
    const spine = [0x7a3a3a, 0x3a5272, 0x3e6050, 0x86703c, 0x5e4268];
    for (const [x, z, ry] of [[-0.85, 0, 0], [0.85, 0, 0], [0, -0.85, Math.PI / 2]] as const) {
      g.box(1.5, 2.3, 0.6, p.woodDark, { x, z, y: 1.15, ry });
      for (let k = 0; k < 4; k++) g.box(1.3, 0.34, 0.45, spine[(k + Math.round(x * 3)) % 5]!, { x, z, y: 0.4 + k * 0.55, ry, shade: 1.0 });
    }
    g.box(0.5, 1.2, 0.5, p.wood, { z: 0.6, y: 0.6 });
    g.box(0.8, 0.08, 0.6, p.woodDark, { z: 0.6, y: 1.25, rx: -0.4 });
    return { lit: g.build(), glow: null };
  },
  lm_works: (look) => {
    const p = look.prop;
    const g = new GeoBuilder();
    g.box(0.9, 0.7, 0.5, p.iron, { x: -0.4, y: 0.6, z: 0.2, ry: 0.5 });
    g.box(1.2, 0.2, 0.55, p.iron, { x: -0.4, y: 1.05, z: 0.2, ry: 0.5, shade: 1.2 });
    g.box(1.8, 0.12, 0.8, p.wood, { x: 0.1, y: 0.84, z: -0.7 });
    for (const x of [-0.7, 0.9]) g.box(0.12, 0.8, 0.12, p.woodDark, { x, z: -0.7, y: 0.4 });
    g.sphere(0.5, 8, 5, p.iron, { x: 0.8, z: 0.55, y: 0.5, sy: 0.85 });
    g.cyl(0.46, 0.4, 0.1, 8, p.iron, { x: 0.8, z: 0.55, y: 0.88 });
    const glow = new GeoBuilder();
    glow.cyl(0.4, 0.4, 0.05, 8, 0xffffff, { x: 0.8, z: 0.55, y: 0.92, shade: 1.0 });
    flame(glow, 0.8, 0.9, 0.55, 1.4);
    return { lit: g.build(), glow: glow.build(), glowKind: 'flame' };
  },
  lm_ice_spire: () => {
    const g = new GeoBuilder();
    const glow = new GeoBuilder();
    g.cyl(1.0, 1.2, 0.3, 8, 0xdfeaf5, { y: 0.15, shade: 1.1 });
    for (const [x, z, h, r, t] of [[0, 0, 3.4, 0.6, 0.05], [0.8, 0.3, 2.2, 0.4, 0.2], [-0.7, 0.4, 2.6, 0.45, -0.15], [0.2, -0.8, 1.8, 0.35, 0.1], [-0.5, -0.6, 1.2, 0.3, -0.2]] as const) {
      glow.cone(r, h, 5, 0xffffff, { x, z, y: h / 2 + 0.2, rz: t, shade: 1.0, top: 0xffffff });
    }
    return { lit: g.build(), glow: glow.build(), glowKind: 'steady' };
  },
  lm_statue: (look) => {
    const p = look.prop;
    const g = new GeoBuilder();
    g.box(1.5, 0.3, 1.5, p.stoneDark, { y: 0.15 });
    g.box(1.1, 1.3, 1.1, p.stone, { y: 0.95 });
    g.box(1.3, 0.15, 1.3, p.stoneDark, { y: 1.65 });
    g.box(0.5, 0.55, 1.2, p.stone, { y: 2.2, shade: 1.1 });
    g.box(0.3, 0.6, 0.3, p.stone, { y: 2.7, z: 0.5, rx: -0.4, shade: 1.1 });
    for (const [x, z] of [[-0.18, -0.4], [0.18, -0.4], [-0.18, 0.4], [0.18, 0.4]] as const) g.box(0.14, 0.7, 0.14, p.stone, { x, z, y: 1.9 });
    return { lit: g.build(), glow: null };
  },
  lm_cauldron: (look) => {
    const p = look.prop;
    const g = new GeoBuilder();
    g.sphere(1.0, 10, 6, p.iron, { y: 0.95, sy: 0.85, shade: 0.9 });
    g.cyl(0.95, 0.8, 0.16, 10, p.iron, { y: 1.65, shade: 1.1 });
    for (const a of [0.4, 2.5, 4.6]) g.box(0.16, 0.5, 0.16, p.iron, { x: Math.cos(a) * 0.75, z: Math.sin(a) * 0.75, y: 0.2 });
    for (const a of [0.3, 1.9, 3.5, 5.0]) g.cyl(0.04, 0.04, 0.9, 4, p.iron, { x: Math.cos(a) * 1.3, z: Math.sin(a) * 1.3, y: 0.4, rz: 0.3, ry: a });
    const glow = new GeoBuilder();
    flame(glow, 0, 1.72, 0, 2.2);
    return { lit: g.build(), glow: glow.build(), glowKind: 'flame' };
  },
  lm_hoard: () => {
    const g = new GeoBuilder();
    const glow = new GeoBuilder();
    glow.cone(1.5, 1.3, 9, 0xffffff, { y: 0.65, sy: 1.0, shade: 0.95, top: 0xffffff });
    glow.sphere(0.5, 6, 4, 0xffffff, { x: 0.8, z: 0.7, y: 0.25, sy: 0.6 });
    glow.sphere(0.4, 6, 4, 0xffffff, { x: -0.9, z: 0.4, y: 0.2, sy: 0.6 });
    g.box(0.9, 0.5, 0.6, 0x6a4a28, { x: 0.1, y: 1.15, z: 0.0, ry: 0.4 });
    g.box(0.94, 0.08, 0.64, 0xc8a038, { x: 0.1, y: 1.43, ry: 0.4 });
    return { lit: g.build(), glow: glow.build(), glowKind: 'steady' };
  },
  lm_great_tree: (look) => {
    const p = look.prop;
    const g = new GeoBuilder();
    const bark = 0x6a5238;
    const leaf = p.leaf ?? 0x3f6e32;
    const leafL = p.leafLight ?? 0x7ab04a;
    g.cyl(0.6, 0.95, 0.8, 8, bark, { y: 0.4, shade: 0.9 });
    g.cyl(0.45, 0.6, 2.6, 8, bark, { y: 2.0, shade: 1.0 });
    g.cyl(0.3, 0.45, 1.6, 7, bark, { y: 3.8, rz: 0.12 });
    for (const [x, y, z, r, c] of [[0, 4.8, 0, 1.5, leaf], [1.1, 4.2, 0.5, 1.1, leafL], [-1.1, 4.0, -0.4, 1.2, leaf], [0.2, 5.6, -0.5, 1.0, leafL], [-0.4, 4.3, 1.1, 1.0, leaf]] as const) g.ico(r, 1, c, { x, y, z, sy: 0.8 });
    return { lit: g.build(), glow: null };
  },
  lm_dead_tree: () => {
    const g = new GeoBuilder();
    const bark = 0x4e4636;
    g.cyl(0.4, 0.8, 0.9, 7, bark, { y: 0.45, shade: 0.9 });
    g.cyl(0.28, 0.4, 2.4, 7, bark, { y: 2.0, rz: 0.1 });
    g.cyl(0.16, 0.28, 1.6, 6, bark, { y: 3.7, rz: -0.12 });
    for (const [x, y, rz, l] of [[0.1, 2.8, -1.0, 1.4], [-0.1, 3.3, 1.1, 1.3], [0.1, 4.1, -0.7, 1.0], [-0.1, 4.4, 0.6, 0.9]] as const) g.cyl(0.04, 0.12, l, 5, bark, { x: x + (rz > 0 ? -0.5 : 0.5), y, rz, shade: 0.95 });
    return { lit: g.build(), glow: null };
  },
  lm_cairn: (look) => {
    const p = look.prop;
    const g = new GeoBuilder();
    g.ico(1.1, 0, p.stone, { y: 0.7, sy: 0.9, ry: 0.3 });
    g.ico(0.8, 0, p.stoneDark, { x: 0.8, z: 0.5, y: 0.5, sy: 0.9 });
    g.ico(0.7, 0, p.stone, { x: -0.7, z: 0.4, y: 0.45 });
    g.ico(0.7, 0, p.stoneDark, { x: -0.1, y: 1.6, z: -0.1, sy: 1.0, ry: 1.0 });
    g.ico(0.45, 0, p.stone, { x: 0.05, y: 2.2, z: -0.05, ry: 0.5 });
    return { lit: g.build(), glow: null };
  },
};

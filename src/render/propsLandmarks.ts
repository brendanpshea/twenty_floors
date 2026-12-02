import { GeoBuilder } from './gb';
import type { BufferGeometry } from 'three';
import type { ThemeLook } from './themeLooks';
import { buildAnchor, buildCoral, buildDrownedShrine, buildDrownedStatue, buildGiantClam, buildGlowAnemone, buildKelp, buildShellPile, buildSunkenAltar, buildSunkenChest } from './propsTheme/drowned';
import { buildTombGate } from './propsTheme/lm_tomb_gate';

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
  /** Lit procedural parts drawn on top of the model variant (see props.ts). */
  accent?: BufferGeometry | null;
}

type B = (look: ThemeLook) => LandmarkGeo;

const flame = (g: GeoBuilder, x: number, y: number, z: number, s: number): void => {
  g.cone(0.13 * s, 0.42 * s, 6, 0xffffff, { x, y: y + 0.2 * s, z, shade: 1.0 });
  g.cone(0.08 * s, 0.3 * s, 5, 0xffffff, { x: x + 0.02 * s, y: y + 0.17 * s, z, rz: 0.2, shade: 1.9 });
};

/** Where the marsh tree's lanterns hang (matches the fen_tree model composite in build-props.mjs). */
const LANTERNS = [[-1.0, 2.7, 0.5], [0.9, 3.8, -0.2], [-0.4, 4.5, 0.6]] as const;

export const LANDMARK_BUILDERS: Record<string, B> = {
  lm_tomb_gate: (look) => buildTombGate(look),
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
    // A war camp: a big dark-red tent with a cream band, a smaller one, a fire pit with a glowing flame, and a bone totem with
    // red cloth. The model adds the pit, stores and sign; the tents and totem are the procedural accent.
    const p = look.prop;
    const mk = (a: GeoBuilder): void => {
      a.cone(2.7, 3.2, 4, 0x8c3a2a, { x: 0, y: 1.6, z: -0.7, ry: Math.PI / 4, sx: 0.9, sz: 1.0, top: 0xcdb98c });
      a.box(1.1, 1.8, 0.1, 0x1c120e, { x: 0, y: 0.9, z: 0.95 });
      a.cone(1.8, 2.1, 4, 0x6a4a2a, { x: -2.2, y: 1.05, z: 1.0, ry: 0.6 + Math.PI / 4, top: 0xb89a62 });
      // totem pole with a skull and red cloth, and a pennant on the big tent's peak
      a.cyl(0.14, 0.18, 3.8, 5, p.woodDark, { x: 1.3, y: 1.9, z: 2.1 });
      a.sphere(0.36, 6, 5, 0xe8e0c8, { x: 1.3, y: 3.95, z: 2.1, sy: 0.9 });
      a.box(0.7, 0.2, 0.06, 0x20202a, { x: 1.3, y: 4.0, z: 2.4 });
      a.box(0.8, 1.2, 0.06, 0xd04030, { x: 1.75, y: 2.8, z: 2.1, rz: 0.08 });
      a.box(0.6, 0.9, 0.06, 0xd04030, { x: 0.9, y: 3.1, z: 2.1, rz: -0.1 });
      a.cyl(0.05, 0.05, 1.6, 5, p.woodDark, { x: 0, y: 3.8, z: -0.7 });
      a.box(0.9, 0.5, 0.05, 0xd04030, { x: 0.45, y: 4.35, z: -0.7 });
    };
    const g = new GeoBuilder();
    mk(g);
    g.cyl(0.8, 0.9, 0.22, 8, p.stoneDark, { x: 1.6, y: 0.11, z: -0.6 });
    g.box(0.9, 0.8, 0.9, p.wood, { x: 2.5, y: 0.4, z: -1.4, ry: 0.3 });
    g.cyl(0.4, 0.4, 0.9, 7, p.woodDark, { x: -0.4, y: 0.45, z: 2.2 });
    const acc = new GeoBuilder();
    mk(acc);
    const glow = new GeoBuilder();
    flame(glow, 1.6, 0.25, -0.6, 2.4);
    return { lit: g.build(), glow: glow.build(), glowKind: 'flame', accent: acc.build() };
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
    // A carved obelisk: two-step plinth, a four-sided tapering shaft with lighter trim bands and a pyramidion, glowing runes on
    // every face, a floating crystal above it and a glowing crystal on each short pillar. Colours stay mid-tone so it reads in dim light.
    const p = look.prop;
    const k = 1.25;
    const g = new GeoBuilder();
    const shaft = 0x6a76a4;
    const trim = 0x98a4cc;
    g.box(3.0 * k, 0.4 * k, 2.4 * k, p.stoneDark, { y: 0.2 * k, shade: 1.1 });
    g.box(2.5 * k, 0.4 * k, 2.0 * k, p.stone, { y: 0.6 * k, shade: 1.0 });
    g.box(1.7 * k, 0.3 * k, 1.7 * k, trim, { y: 0.95 * k, shade: 0.9 }); // shaft foot block
    g.cyl(0.5 * k, 0.8 * k, 3.4 * k, 4, shaft, { y: 2.8 * k, ry: Math.PI / 4, shade: 1.0, top: 0x8a96c0 });
    for (const [y, r] of [[1.6, 0.76], [2.7, 0.66], [3.8, 0.56]] as const) g.cyl((r + 0.04) * k, (r + 0.04) * k, 0.14 * k, 4, trim, { y: y * k, ry: Math.PI / 4 }); // trim bands
    g.cone(0.52 * k, 0.9 * k, 4, trim, { y: 5.0 * k, ry: Math.PI / 4, shade: 1.1 }); // pyramidion
    const pillars = [[-2.1, -1.5, 2.0], [2.1, -1.3, 1.5], [-2.0, 1.7, 1.75], [2.1, 1.6, 1.3]] as const;
    for (const [x, z, h] of pillars) {
      g.box(0.62 * k, 0.18 * k, 0.62 * k, p.stoneDark, { x: x * k, z: z * k, y: 0.09 * k });
      g.box(0.46 * k, h * k, 0.46 * k, p.stone, { x: x * k, z: z * k, y: (h * k) / 2 + 0.1, ry: x, shade: 1.0 });
      g.box(0.6 * k, 0.12 * k, 0.6 * k, trim, { x: x * k, z: z * k, y: (h + 0.1) * k, ry: x });
    }
    const glow = new GeoBuilder();
    glow.octa(0.42 * k, 0xffffff, { y: 6.3 * k, sy: 1.6 });
    glow.octa(0.2 * k, 0xffffff, { x: 0.6 * k, y: 5.9 * k, sy: 1.5, shade: 0.8 });
    glow.octa(0.2 * k, 0xffffff, { x: -0.6 * k, y: 6.0 * k, sy: 1.5, shade: 0.8 });
    for (const [x, z, h] of pillars) glow.octa(0.2 * k, 0xffffff, { x: x * k, z: z * k, y: (h + 0.55) * k, sy: 1.5 });
    // runes: a vertical groove and three glyph bars per face, following the taper
    for (const [y, w] of [[1.9, 0.5], [2.6, 0.42], [3.3, 0.34], [4.0, 0.26]] as const) {
      const off = (0.66 - (y - 1.1) * 0.088) * k;
      glow.box(w * k, 0.09 * k, 0.06, 0xffffff, { y: y * k, z: off });
      glow.box(w * k, 0.09 * k, 0.06, 0xffffff, { y: y * k, z: -off });
      glow.box(0.06, 0.09 * k, w * k, 0xffffff, { y: y * k, x: off });
      glow.box(0.06, 0.09 * k, w * k, 0xffffff, { y: y * k, x: -off });
    }
    return { lit: g.build(), glow: glow.build(), glowKind: 'steady', accent: null };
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
    // A rotunda: a ring of tall bookcases round a reading stand, open toward the front, a glowing orb over the stand.
    const p = look.prop;
    const g = new GeoBuilder();
    const spine = [0x7a3a3a, 0x3a5272, 0x3e6050, 0x86703c, 0x5e4268];
    for (let k = 1; k < 8; k++) {
      const a = 0.55 + (k * Math.PI) / 4;
      const x = Math.sin(a) * 2.3;
      const z = Math.cos(a) * 2.3;
      const ry = Math.atan2(-x, -z);
      g.box(1.7, 2.9, 0.55, p.woodDark, { x, z, y: 1.45, ry });
      for (let r = 0; r < 4; r++) g.box(1.5, 0.5, 0.4, spine[(k + r) % 5]!, { x: x - Math.sin(ry) * 0.08, z: z - Math.cos(ry) * 0.08, y: 0.5 + r * 0.7, ry });
    }
    g.cyl(0.25, 0.4, 1.7, 6, p.wood, { y: 0.85 });
    g.box(1.0, 0.1, 0.8, p.woodDark, { y: 1.8, rx: -0.4 });
    const glow = new GeoBuilder();
    glow.sphere(0.35, 8, 6, 0xffffff, { y: 3.2 });
    glow.sphere(0.12, 5, 4, 0xffffff, { x: 0.7, y: 3.6, z: 0.2 });
    glow.sphere(0.12, 5, 4, 0xffffff, { x: -0.6, y: 3.0, z: -0.5 });
    return { lit: g.build(), glow: glow.build(), glowKind: 'steady', accent: null };
  },
  lm_works: (look) => {
    // The foundry's great furnace: a brick body with a glowing mouth, a tall chimney, a big pot of molten metal on top of a
    // stand; the model adds an anvil log, barrels and chain; the low stand-in has its own anvil and barrel.
    const p = look.prop;
    const brick = 0x9a5a46;
    const mk = (g: GeoBuilder): void => {
      g.box(2.8, 2.1, 2.0, brick, { x: -0.2, y: 1.05, z: -0.6 });
      g.box(3.0, 0.3, 2.2, 0x5a3a30, { x: -0.2, y: 2.25, z: -0.6 });
      g.box(1.2, 4.2, 1.2, brick, { x: -1.2, y: 4.1, z: -1.1 });
      g.box(1.5, 0.35, 1.5, 0x5a3a30, { x: -1.2, y: 6.2, z: -1.1 });
      g.sphere(1.0, 10, 7, p.iron, { x: 0.7, z: 0.0, y: 2.85, sy: 0.85, shade: 0.9 });
      g.cyl(1.0, 0.85, 0.2, 10, p.iron, { x: 0.7, z: 0.0, y: 3.6, shade: 1.1 });
      for (const sx of [-1, 1]) g.box(0.25, 0.4, 0.25, p.iron, { x: 0.7 + sx * 0.9, y: 2.4, z: 0.0 });
      g.box(0.9, 0.5, 0.9, 0x201814, { x: -0.2, y: 0.55, z: 0.45 });
    };
    const g = new GeoBuilder();
    mk(g);
    g.box(1.2, 0.5, 0.6, p.iron, { x: -1.7, y: 0.25, z: 1.6, ry: 0.6 });
    g.cyl(0.5, 0.5, 0.95, 8, p.woodDark, { x: 2.0, y: 0.48, z: -1.2 });
    const acc = new GeoBuilder();
    mk(acc);
    const glow = new GeoBuilder();
    glow.box(1.0, 0.8, 0.12, 0xffffff, { x: -0.2, y: 0.9, z: 0.45 });
    glow.cyl(0.85, 0.85, 0.06, 10, 0xffffff, { x: 0.7, z: 0.0, y: 3.72, shade: 1.0 });
    flame(glow, 0.7, 3.74, 0.0, 2.4);
    flame(glow, -1.2, 6.3, -1.1, 1.8);
    return { lit: g.build(), glow: glow.build(), glowKind: 'flame', accent: acc.build() };
  },
  lm_ice_spire: () => {
    // A dark blue ice monolith with a glowing core: dark enough to stand out from the pale floor.
    const g = new GeoBuilder();
    const glow = new GeoBuilder();
    g.cyl(1.7, 2.0, 0.45, 8, 0x4a6a9c, { y: 0.22, shade: 1.0 });
    for (const [x, z, h, r, t, c] of [[0, 0, 5.2, 0.95, 0.04, 0x2e4a86], [1.3, 0.5, 3.4, 0.65, 0.22, 0x3a5a9a], [-1.2, 0.7, 3.9, 0.7, -0.18, 0x2e4a86], [0.3, -1.3, 2.8, 0.55, 0.12, 0x3a5a9a], [-0.8, -1.0, 2.0, 0.45, -0.25, 0x4a6aa8], [1.0, -1.1, 1.7, 0.4, 0.3, 0x4a6aa8]] as const) {
      g.cone(r, h, 5, c, { x, z, y: h / 2 + 0.4, rz: t, shade: 1.0, top: 0x5a86c8 });
    }
    glow.cone(0.42, 4.0, 5, 0xffffff, { y: 2.5, shade: 1.0, top: 0xffffff });
    glow.cone(0.26, 2.2, 5, 0xffffff, { x: 1.3, z: 0.5, y: 1.5, rz: 0.22 });
    glow.cone(0.26, 2.5, 5, 0xffffff, { x: -1.2, z: 0.7, y: 1.7, rz: -0.18 });
    return { lit: g.build(), glow: glow.build(), glowKind: 'steady', accent: null };
  },
  lm_statue: (look) => {
    // A pale rearing horse on a broad stepped plinth, two broken columns beside it.
    const p = look.prop;
    const g = new GeoBuilder();
    const pale = 0xd8d2c0;
    g.box(3.0, 0.45, 2.8, p.stone, { y: 0.22 });
    g.box(2.4, 0.45, 2.2, p.stone, { y: 0.68, shade: 1.05 });
    g.box(1.6, 1.5, 1.4, pale, { y: 1.65, shade: 1.0 });
    g.box(1.8, 0.2, 1.6, pale, { y: 2.5, shade: 1.1 });
    g.box(0.7, 0.8, 1.7, pale, { y: 3.1, z: 0, shade: 1.1 });
    g.box(0.45, 1.0, 0.5, pale, { y: 3.7, z: 0.6, rx: -0.4, shade: 1.1 });
    for (const [x, z] of [[-0.25, -0.6], [0.25, -0.6], [-0.25, 0.6], [0.25, 0.6]] as const) g.box(0.2, 0.9, 0.2, pale, { x, z, y: 2.95 });
    g.cyl(0.5, 0.55, 2.4, 7, p.stone, { x: -2.1, y: 1.2, z: 0.4 });
    g.cyl(0.5, 0.55, 1.4, 7, p.stone, { x: 2.1, y: 0.7, z: -0.6 });
    g.box(0.9, 0.5, 0.5, p.stone, { x: 2.5, y: 0.25, z: 0.6, rz: 0.2 });
    return { lit: g.build(), glow: null, accent: null };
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
    // A great tree: thick flared trunk with root buttresses and a high canopy (the lower canopy is cut away so the trunk shows),
    // ringed by standing stones.
    const p = look.prop;
    const bark = 0x7a6244;
    const leaf = p.leaf ?? 0x3f6e32;
    const leafL = p.leafLight ?? 0x7ab04a;
    const mkTree = (tree: GeoBuilder): void => {
      tree.cyl(0.85, 1.4, 0.8, 8, bark, { y: 0.4, shade: 0.95 });
      tree.cyl(0.8, 0.9, 3.4, 8, bark, { y: 2.5, shade: 1.0 });
      tree.cyl(0.6, 0.8, 1.2, 7, bark, { y: 4.7, rz: 0.1 });
      for (let k = 0; k < 6; k++) {
        const a = k * 1.047 + 0.3;
        tree.cone(0.4, 1.7, 4, bark, { x: Math.cos(a) * 1.1, z: Math.sin(a) * 1.1, y: 0.5, rz: Math.cos(a) * 0.9, rx: -Math.sin(a) * 0.9, shade: 0.9 });
      }
      for (const [x, y, z, r, c] of [[0, 6.0, 0, 1.9, leaf], [1.5, 5.4, 0.6, 1.4, leafL], [-1.5, 5.3, -0.5, 1.5, leaf], [0.3, 6.9, -0.6, 1.3, leafL], [-0.5, 5.6, 1.5, 1.3, leaf], [0.8, 5.6, -1.5, 1.2, leafL]] as const) tree.ico(r, 1, c, { x, y, z, sy: 0.75 });
    };
    const g = new GeoBuilder();
    mkTree(g);
    const acc = new GeoBuilder();
    mkTree(acc);
    for (let k = 0; k < 5; k++) {
      const a = k * 1.2566 + 0.3;
      g.cyl(0.45, 0.6, 2.4, 5, p.stone, { x: Math.sin(a) * 2.5, z: Math.cos(a) * 2.5, y: 1.2, ry: k });
    }
    return { lit: g.build(), glow: null, accent: acc.build() };
  },
  lm_dead_tree: (look) => {
    // A thick gnarled dead tree, pale and weathered so it stands out of the murk, with lanterns and will-o-wisps hanging in it.
    const p = look.prop;
    const bark = 0x9a8e74;
    const mk = (g: GeoBuilder): void => {
      g.cyl(0.8, 1.4, 1.0, 7, bark, { y: 0.5, shade: 0.95 });
      g.cyl(0.55, 0.8, 2.8, 7, bark, { y: 2.3, rz: 0.08 });
      g.cyl(0.32, 0.55, 2.0, 6, bark, { y: 4.4, rz: -0.12 });
      for (const [x, y, rz, l, t] of [[0.7, 2.8, -1.1, 2.2, 0.2], [-0.7, 3.4, 1.15, 2.0, 0.18], [0.5, 4.6, -0.8, 1.7, 0.14], [-0.5, 5.1, 0.7, 1.4, 0.12]] as const) {
        g.cyl(t * 0.5, t, l, 5, bark, { x, y, rz, shade: 0.95 });
      }
      for (let k = 0; k < 5; k++) {
        const a = k * 1.25;
        g.cone(0.32, 1.5, 4, bark, { x: Math.cos(a) * 1.1, z: Math.sin(a) * 1.1, y: 0.4, rz: Math.cos(a) * 0.9, rx: -Math.sin(a) * 0.9 });
      }
    };
    const g = new GeoBuilder();
    mk(g);
    for (const [x, y, z] of LANTERNS) {
      g.cyl(0.02, 0.02, 0.7, 4, p.woodDark, { x, y: y + 0.55, z });
      g.box(0.3, 0.32, 0.3, p.iron, { x, y, z });
    }
    const acc = new GeoBuilder();
    mk(acc);
    const glow = new GeoBuilder();
    for (const [x, y, z] of LANTERNS) glow.sphere(0.28, 6, 4, 0xffffff, { x, y, z });
    for (const [x, y, z] of [[1.9, 1.6, 1.4], [-2.1, 2.1, -0.9], [0.3, 2.9, -2.0], [-0.4, 1.2, 2.2]] as const) glow.sphere(0.2, 5, 4, 0xffffff, { x, y, z });
    return { lit: g.build(), glow: glow.build(), glowKind: 'steady', accent: acc.build() };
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
  lm_drowned_shrine: (look) => buildDrownedShrine(look),
  // The Drowned Temple's furniture (src/render/propsTheme/drowned.ts); the shape variants of some are in propsTheme/index.ts.
  coral: (look) => buildCoral(look),
  kelp: (look) => buildKelp(look),
  shell_pile: (look) => buildShellPile(look),
  anchor: (look) => buildAnchor(look),
  sunken_altar: (look) => buildSunkenAltar(look),
  drowned_statue: (look) => buildDrownedStatue(look),
  giant_clam: (look) => buildGiantClam(look),
  glow_anemone: (look) => buildGlowAnemone(look),
  sunken_chest: (look) => buildSunkenChest(look),
};

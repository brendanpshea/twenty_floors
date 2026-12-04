/**
 * Floor decals: painted stains and marks lying flat on the floor (blood, scorch, slime, moss, frost, claw marks, a spell circle,
 * spilled coins). Like rugs they are not props: no model, they never block anything. The textures are
 * public/assets/decals/*.webp (transparent, longest side 256 px, the owner's grid of 30 November 2026). Placement is
 * src/gen/decals.ts (plus dressEncounters in gen/dress.ts), drawing is src/render/decals.ts (one atlas, one mesh, one draw call).
 *
 * Static decals are part of the FloorPlan (deterministic by seed). Death and spell-scorch decals are made during a fight
 * by the renderer, kept at most DECAL_TUNING.deathCap per floor (the oldest goes first), and are NOT stored in the resume snapshot.
 */
import type { CreatureType, ThemeId } from './types';

export type DecalId =
  | 'blood_pool' | 'blood_smear' | 'scorch_blast' | 'ember_burn' | 'slime_toxic' | 'slime_trail' | 'ichor_splat' | 'frost_patch' | 'moss_patch' | 'claw_marks' | 'arcane_circle' | 'coin_spill'
  | 'acid_pool' | 'ash_pile' | 'bone_scatter' | 'dust_rubble' | 'gem_scatter' | 'hell_circle' | 'ice_puddle' | 'lava_crack' | 'lightning_burn' | 'poison_mist' | 'potion_spill' | 'sand_drift' | 'spider_web' | 'straw_scatter' | 'tar_puddle' | 'water_puddle'
  | 'silt_algae' | 'barnacle_crust' | 'kelp_tangle' | 'silt_streak' | 'gilded_seal' | 'beetle_trail' | 'tile_mosaic_broken' | 'sand_spill'
  | 'slime_toxic_old' | 'slime_trail_old' | 'acid_pool_old'
  | 'broken_keg' | 'broken_acid_jar' | 'broken_frost_urn' | 'broken_coil' | 'broken_spore_pod' | 'broken_egg_sac' | 'broken_idol' | 'broken_soul_jar' | 'broken_canopic' | 'broken_crate' | 'broken_sarcophagus' | 'broken_cocoon';

export interface DecalDef {
  id: DecalId;
  file: string;
  /** Pixel size of the file. */
  w: number;
  h: number;
  /** Length of the long side in cells: [smallest, largest]. */
  size: readonly [number, number];
  /** Brightness of the texture before the baked light (the paintings are brighter than the stone round them). */
  dim: number;
  /** Counts as blood: hidden by the "Blood: off" setting. */
  blood?: boolean;
}

export const DECALS: readonly DecalDef[] = [
  { id: 'blood_pool', file: 'blood_pool.webp', w: 256, h: 223, size: [0.9, 1.25], dim: 0.8, blood: true },
  { id: 'blood_smear', file: 'blood_smear.webp', w: 256, h: 252, size: [1.2, 1.7], dim: 0.8, blood: true },
  { id: 'scorch_blast', file: 'scorch_blast.webp', w: 256, h: 252, size: [1.5, 2.1], dim: 0.85 },
  { id: 'ember_burn', file: 'ember_burn.webp', w: 256, h: 254, size: [1.1, 1.5], dim: 0.85 },
  { id: 'slime_toxic', file: 'slime_toxic.webp', w: 256, h: 234, size: [1, 1.3], dim: 0.8 },
  { id: 'slime_trail', file: 'slime_trail.webp', w: 253, h: 256, size: [1.3, 1.8], dim: 0.8 },
  { id: 'ichor_splat', file: 'ichor_splat.webp', w: 256, h: 250, size: [1, 1.4], dim: 0.8, blood: true },
  { id: 'frost_patch', file: 'frost_patch.webp', w: 256, h: 255, size: [1.5, 2.2], dim: 0.9 },
  { id: 'moss_patch', file: 'moss_patch.webp', w: 256, h: 244, size: [1.3, 2], dim: 0.8 },
  { id: 'claw_marks', file: 'claw_marks.webp', w: 227, h: 256, size: [0.9, 1.2], dim: 0.8 },
  { id: 'arcane_circle', file: 'arcane_circle.webp', w: 252, h: 256, size: [2.2, 3], dim: 0.9 },
  { id: 'coin_spill', file: 'coin_spill.webp', w: 256, h: 239, size: [0.9, 1.3], dim: 0.9 },
  { id: 'acid_pool', file: 'acid_pool.webp', w: 256, h: 252, size: [1.0, 1.5], dim: 0.8 },
  { id: 'ash_pile', file: 'ash_pile.webp', w: 256, h: 235, size: [1.1, 1.7], dim: 0.8 },
  { id: 'bone_scatter', file: 'bone_scatter.webp', w: 256, h: 229, size: [0.8, 1.3], dim: 0.8 },
  { id: 'dust_rubble', file: 'dust_rubble.webp', w: 256, h: 241, size: [1.1, 1.8], dim: 0.8 },
  { id: 'gem_scatter', file: 'gem_scatter.webp', w: 256, h: 229, size: [0.8, 1.1], dim: 0.9 },
  { id: 'hell_circle', file: 'hell_circle.webp', w: 256, h: 256, size: [2.2, 3], dim: 0.9 },
  { id: 'ice_puddle', file: 'ice_puddle.webp', w: 256, h: 249, size: [1, 1.6], dim: 0.9 },
  { id: 'lava_crack', file: 'lava_crack.webp', w: 250, h: 256, size: [1.2, 1.8], dim: 0.9 },
  { id: 'lightning_burn', file: 'lightning_burn.webp', w: 256, h: 253, size: [1.2, 1.8], dim: 0.85 },
  { id: 'poison_mist', file: 'poison_mist.webp', w: 256, h: 248, size: [1.1, 1.8], dim: 0.8 },
  { id: 'potion_spill', file: 'potion_spill.webp', w: 256, h: 220, size: [0.8, 1.1], dim: 0.85 },
  { id: 'sand_drift', file: 'sand_drift.webp', w: 256, h: 194, size: [1.2, 1.8], dim: 0.85 },
  { id: 'spider_web', file: 'spider_web.webp', w: 255, h: 256, size: [1, 1.4], dim: 0.85 },
  { id: 'straw_scatter', file: 'straw_scatter.webp', w: 256, h: 249, size: [1.0, 1.5], dim: 0.8 },
  { id: 'tar_puddle', file: 'tar_puddle.webp', w: 256, h: 240, size: [1, 1.6], dim: 0.8 },
  { id: 'water_puddle', file: 'water_puddle.webp', w: 256, h: 210, size: [1, 1.6], dim: 0.85 },
  // Third sheet (2 December 2026): Drowned Temple and Sunken Necropolis floor marks.
  { id: 'silt_algae', file: 'silt_algae.webp', w: 256, h: 247, size: [1.3, 2], dim: 0.8 },
  { id: 'barnacle_crust', file: 'barnacle_crust.webp', w: 256, h: 250, size: [0.9, 1.4], dim: 0.8 },
  { id: 'kelp_tangle', file: 'kelp_tangle.webp', w: 256, h: 254, size: [1.1, 1.6], dim: 0.8 },
  { id: 'silt_streak', file: 'silt_streak.webp', w: 256, h: 254, size: [1.5, 2.2], dim: 0.8 },
  { id: 'gilded_seal', file: 'gilded_seal.webp', w: 256, h: 256, size: [1.6, 2.2], dim: 0.85 },
  { id: 'beetle_trail', file: 'beetle_trail.webp', w: 256, h: 255, size: [1.2, 1.7], dim: 0.85 },
  { id: 'tile_mosaic_broken', file: 'tile_mosaic_broken.webp', w: 256, h: 255, size: [1.5, 2.2], dim: 0.85 },
  { id: 'sand_spill', file: 'sand_spill.webp', w: 256, h: 254, size: [1.3, 1.9], dim: 0.85 },
  // Dried residue (processed copies of the slime and acid decals: darker, desaturated, matte): the dressing's version, so a floor's
  // old stains do not read as the live slime hazard. Fight decals (a dying ooze, acid spit) keep the bright originals.
  { id: 'slime_toxic_old', file: 'slime_toxic_old.webp', w: 256, h: 234, size: [1, 1.3], dim: 0.8 },
  { id: 'slime_trail_old', file: 'slime_trail_old.webp', w: 253, h: 256, size: [1.3, 1.8], dim: 0.8 },
  { id: 'acid_pool_old', file: 'acid_pool_old.webp', w: 256, h: 252, size: [1.0, 1.5], dim: 0.8 },
  // Broken attackable objects (4th sheet, 3 December 2026): left where an object breaks.
  { id: 'broken_keg', file: 'broken_keg.webp', w: 256, h: 248, size: [0.9, 1.2], dim: 0.85 },
  { id: 'broken_acid_jar', file: 'broken_acid_jar.webp', w: 256, h: 182, size: [0.9, 1.2], dim: 0.85 },
  { id: 'broken_frost_urn', file: 'broken_frost_urn.webp', w: 256, h: 178, size: [0.9, 1.2], dim: 0.85 },
  { id: 'broken_coil', file: 'broken_coil.webp', w: 256, h: 187, size: [0.9, 1.2], dim: 0.85 },
  { id: 'broken_spore_pod', file: 'broken_spore_pod.webp', w: 256, h: 216, size: [0.9, 1.2], dim: 0.85 },
  { id: 'broken_egg_sac', file: 'broken_egg_sac.webp', w: 256, h: 183, size: [0.9, 1.2], dim: 0.85 },
  { id: 'broken_idol', file: 'broken_idol.webp', w: 256, h: 187, size: [0.9, 1.2], dim: 0.85 },
  { id: 'broken_soul_jar', file: 'broken_soul_jar.webp', w: 234, h: 256, size: [0.9, 1.2], dim: 0.85 },
  { id: 'broken_canopic', file: 'broken_canopic.webp', w: 256, h: 169, size: [0.9, 1.2], dim: 0.85 },
  { id: 'broken_crate', file: 'broken_crate.webp', w: 256, h: 195, size: [0.9, 1.2], dim: 0.85 },
  { id: 'broken_sarcophagus', file: 'broken_sarcophagus.webp', w: 256, h: 145, size: [0.9, 1.2], dim: 0.85 },
  { id: 'broken_cocoon', file: 'broken_cocoon.webp', w: 256, h: 221, size: [0.9, 1.2], dim: 0.85 },
];

export const decalById = (id: string): DecalDef | undefined => DECALS.find((d) => d.id === id);

/** One decal as placed: centre in cell units (cell x covers [x, x + 1)), long side `s` cells, a rotation in radians, a tone 0..1. */
export interface PlacedDecal {
  id: DecalId;
  x: number;
  y: number;
  s: number;
  rot: number;
  tone: number;
}

/** The scatter decals thinned by DECAL_TUNING.scatter. */
export const AMBIENT_DECALS: ReadonlySet<DecalId> = new Set<DecalId>(['dust_rubble', 'ash_pile', 'sand_drift', 'sand_spill', 'silt_streak', 'silt_algae', 'bone_scatter', 'moss_patch', 'frost_patch', 'tar_puddle', 'beetle_trail']);

export const DECAL_TUNING = {
  /** Master switch: off, no floor has static decals. */
  enabled: true,
  /** Most static decals on one floor (the encounter dressing's included). */
  maxStatic: 44,
  /**
   * Per theme, a multiplier on the chance of ambient scatter (AMBIENT_DECALS: dust, rubble, ash, sand, silt, bone chips, moss, frost):
   * the generated surfaces (src/render/surfaces.ts) now carry dust, grime, damp and soot in the material mask, so the random decals
   * that said the same thing are thinner. Fixed by theme (not by the surfaces switch) so a floor plan never depends on rendering.
   * Set-piece decals (blood, scorch, lava cracks, water puddles, circles, coins, the crypt's bone piles in tombs) are untouched.
   */
  scatter: {
    warrens: 0.6,
    crypt: 0.4,
    depths: 0.6,
    sewers: 0.6,
    fungal: 0.7,
    hold: 0.6,
    library: 0.6,
    foundry: 0.5,
    ice: 0.7,
    ruin: 0.6,
    hell: 0.5,
    lair: 0.6,
    forest: 0.8,
    marsh: 0.7,
    drowned: 0.6,
    peaks: 0.7,
    necropolis: 0.5,
  } satisfies Record<ThemeId, number>,
  /** Chance that an eligible room gets moss, frost, an arcane circle or a coin spill. */
  roomChance: 0.45,
  /** Death and spell decals kept per floor; the oldest is removed first. */
  deathCap: 40,
} as const;

/** Decals pre-loaded into the atlas on the middle and high tiers, for the fight (the low tier makes none): what the dead leave, and where a web glob, acid spit or boulder landed. */
export const DEATH_DECAL_IDS: readonly DecalId[] = ['blood_pool', 'ichor_splat', 'slime_toxic', 'scorch_blast', 'spider_web', 'acid_pool', 'dust_rubble'];

/**
 * The decal a dying creature leaves: blood for living flesh, ichor for things from elsewhere, slime for oozes, nothing for
 * the undead, constructs, elementals, plants and celestials.
 */
export function deathDecalFor(type: CreatureType | undefined): DecalId | null {
  switch (type) {
    case 'beast':
    case 'humanoid':
    case 'giant':
    case 'dragon':
    case 'fey':
      return 'blood_pool';
    case 'fiend':
    case 'aberration':
    case 'monstrosity':
      return 'ichor_splat';
    case 'ooze':
      return 'slime_toxic';
    default:
      return null;
  }
}

/** Themes whose rooms may grow moss: wet, overgrown or ruined places. */
export const MOSS_THEMES: readonly ThemeId[] = ['sewers', 'marsh', 'fungal', 'forest', 'ruin', 'drowned'];

/** Extent [x, y] in cells of a decal whose long side is `s` cells. */
export function decalExtent(def: Pick<DecalDef, 'w' | 'h'>, s: number): [number, number] {
  const m = Math.max(def.w, def.h);
  return [(s * def.w) / m, (s * def.h) / m];
}

/** Static (dressing) decals that are old stains: drawn with the dried, matte copy; the bright originals are for what a fight leaves. */
export const DRIED_LOOK: Readonly<Partial<Record<DecalId, DecalId>>> = { slime_toxic: 'slime_toxic_old', slime_trail: 'slime_trail_old', acid_pool: 'acid_pool_old' };

/** The decal id a placed static decal is drawn with. */
export const staticLook = (id: DecalId): DecalId => DRIED_LOOK[id] ?? id;

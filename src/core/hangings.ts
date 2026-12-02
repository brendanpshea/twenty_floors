/**
 * Wall hangings: painted banners, tapestries, cloths and shields hung flat on a wall face (not props: they never block
 * anything and have no model). The textures are public/assets/hangings/*.webp (transparent, longest side 256 px, face-on).
 * Placement is src/gen/hangings.ts, drawing is src/render/hangings.ts (one atlas, one material, one draw call per floor).
 *
 * Adding a hanging is data only: put the WebP in public/assets/hangings/, add one row to HANGINGS.
 */
import type { ThemeId } from './types';

export type HangingKind = 'banner' | 'shield' | 'cloth';

export type HangingSet = 'machine' | 'eldritch' | 'heraldic' | 'eastern' | 'woven' | 'northern' | 'mourning' | 'ancient' | 'scholar' | 'tidal';

export interface HangingDef {
  id: string;
  /** File name in public/assets/hangings/. */
  file: string;
  /** Pixel size of the file. The drawn shape keeps this aspect ratio. */
  w: number;
  h: number;
  /** Themes whose floors may have it. */
  themes: readonly ThemeId[];
  kind: HangingKind;
  /** Style set: a floor picks ONE set (seeded) from those its theme has and uses only that set's hangings. */
  set: HangingSet;
  /** Relative chance among the hangings of a theme (default 1). */
  weight?: number;
}

export const HANGINGS: readonly HangingDef[] = [
  // Hold
  { id: 'banner_lion', file: 'banner_lion.webp', w: 216, h: 256, themes: ['hold'], kind: 'banner', set: 'heraldic' },
  { id: 'banner_tiger', file: 'banner_tiger.webp', w: 155, h: 256, themes: ['hold', 'peaks'], kind: 'banner', set: 'eastern' },
  { id: 'cloth_strip_weave', file: 'cloth_strip_weave.webp', w: 233, h: 256, themes: ['hold'], kind: 'cloth', set: 'woven' },
  { id: 'shield_serpent_knot', file: 'shield_serpent_knot.webp', w: 256, h: 256, themes: ['hold', 'ice'], kind: 'shield', set: 'northern' },
  { id: 'shield_hide_oval', file: 'shield_hide_oval.webp', w: 165, h: 256, themes: ['hold'], kind: 'shield', set: 'woven' },
  { id: 'felt_spiral', file: 'felt_spiral.webp', w: 256, h: 252, themes: ['hold', 'ice'], kind: 'cloth', set: 'northern' },
  // Crypt
  { id: 'pall_moth', file: 'pall_moth.webp', w: 221, h: 256, themes: ['crypt'], kind: 'banner', set: 'mourning' },
  { id: 'banner_mask_tattered', file: 'banner_mask_tattered.webp', w: 216, h: 256, themes: ['crypt'], kind: 'banner', set: 'mourning' },
  { id: 'cloth_willow', file: 'cloth_willow.webp', w: 240, h: 256, themes: ['crypt'], kind: 'cloth', set: 'mourning' },
  { id: 'cloth_bark', file: 'cloth_bark.webp', w: 233, h: 256, themes: ['crypt', 'marsh', 'forest'], kind: 'cloth', set: 'woven' },
  { id: 'plaque_beast', file: 'plaque_beast.webp', w: 256, h: 255, themes: ['crypt', 'ruin', 'necropolis'], kind: 'shield', set: 'ancient' },
  // Library
  { id: 'tapestry_star_map', file: 'tapestry_star_map.webp', w: 222, h: 256, themes: ['library'], kind: 'cloth', set: 'scholar', weight: 1.2 },
  { id: 'tapestry_medallion', file: 'tapestry_medallion.webp', w: 220, h: 256, themes: ['library'], kind: 'cloth', set: 'scholar' },
  { id: 'banner_deco_sun', file: 'banner_deco_sun.webp', w: 242, h: 256, themes: ['library', 'foundry', 'ruin', 'necropolis'], kind: 'banner', set: 'machine' },
  { id: 'scroll_crane', file: 'scroll_crane.webp', w: 206, h: 256, themes: ['library', 'peaks'], kind: 'banner', set: 'eastern' },
  { id: 'tapestry_llama', file: 'tapestry_llama.webp', w: 195, h: 256, themes: ['library', 'peaks'], kind: 'cloth', set: 'ancient' },
  // Second sheet (heraldic and eastern sets, any hold or library floor may use them)
  { id: 'banner_griffin', file: 'banner_griffin.webp', w: 219, h: 256, themes: ['hold'], kind: 'banner', set: 'heraldic' },
  { id: 'tapestry_battle', file: 'tapestry_battle.webp', w: 256, h: 225, themes: ['hold', 'library'], kind: 'cloth', set: 'heraldic' },
  { id: 'shield_boar', file: 'shield_boar.webp', w: 192, h: 256, themes: ['hold'], kind: 'shield', set: 'heraldic' },
  { id: 'pennant_tower', file: 'pennant_tower.webp', w: 185, h: 256, themes: ['hold'], kind: 'banner', set: 'heraldic' },
  { id: 'banner_stag', file: 'banner_stag.webp', w: 184, h: 256, themes: ['hold'], kind: 'banner', set: 'heraldic' },
  { id: 'banner_wolf_torn', file: 'banner_wolf_torn.webp', w: 232, h: 256, themes: ['hold'], kind: 'banner', set: 'heraldic' },
  { id: 'plaque_swords', file: 'plaque_swords.webp', w: 256, h: 256, themes: ['hold'], kind: 'shield', set: 'heraldic' },
  { id: 'tapestry_hunt', file: 'tapestry_hunt.webp', w: 256, h: 232, themes: ['hold', 'library'], kind: 'cloth', set: 'heraldic' },
  { id: 'banner_dragon_ink', file: 'banner_dragon_ink.webp', w: 167, h: 256, themes: ['hold', 'library', 'peaks'], kind: 'banner', set: 'eastern' },
  { id: 'scroll_bamboo', file: 'scroll_bamboo.webp', w: 200, h: 256, themes: ['hold', 'library', 'peaks'], kind: 'banner', set: 'eastern' },
  { id: 'scroll_plum', file: 'scroll_plum.webp', w: 172, h: 256, themes: ['hold', 'library', 'peaks'], kind: 'banner', set: 'eastern' },
  { id: 'silk_clouds', file: 'silk_clouds.webp', w: 256, h: 236, themes: ['hold', 'library', 'peaks'], kind: 'cloth', set: 'eastern' },
  { id: 'shield_crane', file: 'shield_crane.webp', w: 256, h: 255, themes: ['hold', 'library', 'peaks'], kind: 'shield', set: 'eastern' },
  { id: 'banner_koi', file: 'banner_koi.webp', w: 150, h: 256, themes: ['hold', 'library', 'peaks'], kind: 'banner', set: 'eastern' },
  { id: 'banner_tiger_torn', file: 'banner_tiger_torn.webp', w: 256, h: 250, themes: ['hold', 'library', 'peaks'], kind: 'banner', set: 'eastern' },
  { id: 'tapestry_mountains', file: 'tapestry_mountains.webp', w: 256, h: 221, themes: ['hold', 'library', 'peaks'], kind: 'cloth', set: 'eastern' },
  // Third sheet (machine and eldritch sets)
  { id: 'banner_gear', file: 'banner_gear.webp', w: 244, h: 256, themes: ['foundry', 'ruin'], kind: 'banner', set: 'machine' },
  { id: 'tapestry_forge_city', file: 'tapestry_forge_city.webp', w: 256, h: 237, themes: ['foundry', 'ruin'], kind: 'cloth', set: 'machine' },
  { id: 'plaque_gears', file: 'plaque_gears.webp', w: 256, h: 256, themes: ['foundry', 'ruin'], kind: 'shield', set: 'machine' },
  { id: 'banner_chevrons', file: 'banner_chevrons.webp', w: 158, h: 256, themes: ['foundry', 'ruin', 'necropolis'], kind: 'banner', set: 'machine' },
  { id: 'banner_golem', file: 'banner_golem.webp', w: 247, h: 256, themes: ['foundry', 'ruin', 'necropolis'], kind: 'banner', set: 'machine' },
  { id: 'cloth_shapes', file: 'cloth_shapes.webp', w: 256, h: 255, themes: ['foundry', 'ruin', 'necropolis'], kind: 'cloth', set: 'machine' },
  { id: 'banner_anvil', file: 'banner_anvil.webp', w: 247, h: 256, themes: ['foundry', 'ruin'], kind: 'banner', set: 'machine' },
  { id: 'banner_gear_scorched', file: 'banner_gear_scorched.webp', w: 246, h: 256, themes: ['foundry', 'ruin'], kind: 'banner', set: 'machine' },
  { id: 'banner_eyes', file: 'banner_eyes.webp', w: 229, h: 256, themes: ['hell', 'library', 'drowned'], kind: 'banner', set: 'eldritch' },
  { id: 'plaque_tentacle_moon', file: 'plaque_tentacle_moon.webp', w: 256, h: 256, themes: ['hell', 'drowned'], kind: 'shield', set: 'eldritch' },
  { id: 'cloth_loop_stair', file: 'cloth_loop_stair.webp', w: 253, h: 256, themes: ['hell', 'library', 'drowned'], kind: 'cloth', set: 'eldritch' },
  { id: 'banner_strider', file: 'banner_strider.webp', w: 190, h: 256, themes: ['hell'], kind: 'banner', set: 'eldritch' },
  { id: 'cloth_lone_door', file: 'cloth_lone_door.webp', w: 235, h: 256, themes: ['hell', 'drowned'], kind: 'cloth', set: 'eldritch' },
  { id: 'banner_jellyfish_torn', file: 'banner_jellyfish_torn.webp', w: 207, h: 256, themes: ['hell', 'library', 'drowned'], kind: 'banner', set: 'eldritch' },
  { id: 'tapestry_city_inverted', file: 'tapestry_city_inverted.webp', w: 256, h: 209, themes: ['hell', 'drowned'], kind: 'cloth', set: 'eldritch' },
  // Fifth sheet (2 December 2026): the Drowned Temple's tidal set and the Sunken Necropolis's tomb pieces (ancient set).
  { id: 'banner_kraken_pearl', file: 'banner_kraken_pearl.webp', w: 150, h: 256, themes: ['drowned'], kind: 'banner', set: 'tidal' },
  { id: 'tapestry_sunken_colonnade', file: 'tapestry_sunken_colonnade.webp', w: 256, h: 174, themes: ['drowned'], kind: 'cloth', set: 'tidal' },
  { id: 'shield_wave_bronze', file: 'shield_wave_bronze.webp', w: 253, h: 256, themes: ['drowned'], kind: 'shield', set: 'tidal' },
  { id: 'cloth_scales_bell', file: 'cloth_scales_bell.webp', w: 172, h: 256, themes: ['drowned'], kind: 'cloth', set: 'tidal' },
  { id: 'frieze_procession', file: 'frieze_procession.webp', w: 256, h: 86, themes: ['necropolis'], kind: 'shield', set: 'ancient', weight: 1.3 },
  { id: 'banner_scarab', file: 'banner_scarab.webp', w: 143, h: 256, themes: ['necropolis'], kind: 'banner', set: 'ancient', weight: 1.3 },
  { id: 'plaque_lion_stone', file: 'plaque_lion_stone.webp', w: 222, h: 256, themes: ['necropolis'], kind: 'shield', set: 'ancient', weight: 1.3 },
  { id: 'banner_lozenge_gold', file: 'banner_lozenge_gold.webp', w: 158, h: 256, themes: ['necropolis'], kind: 'banner', set: 'ancient', weight: 1.3 },
];

/** Wide pieces (tapestries, silks) are drawn larger and want a run of wall two or more cells long. Shields and plaques stay small. */
export const isWide = (d: Pick<HangingDef, 'w' | 'h' | 'kind'>): boolean => d.kind !== 'shield' && d.w / d.h >= 1.08;

/** Drawn size of a wide piece: a wall is only 1.6 high, so width follows from the height at the image's aspect. */
export const WIDE_SIZE = { height: 1.2, bottom: 0.3 } as const;

export const hangingById = (id: string): HangingDef | undefined => HANGINGS.find((h) => h.id === id);

/** Hangings a theme may use. */
export const hangingsFor = (theme: ThemeId): HangingDef[] => HANGINGS.filter((h) => h.themes.includes(theme));

/**
 * Drawn size by kind, in world units (one cell is 2, a wall is 1.6 high): the image's HEIGHT and the height of its bottom edge
 * above the floor. Banners and cloths hang from near the wall top; shields are smaller and sit higher up.
 */
export const HANGING_SIZE: Record<HangingKind, { height: number; bottom: number }> = {
  banner: { height: 1.3, bottom: 0.2 },
  cloth: { height: 1.24, bottom: 0.24 },
  shield: { height: 0.8, bottom: 0.62 },
};

/**
 * Wall sides a hanging may face. The camera sits at +x, +z of its target (default yaw), so the faces that look at it are
 * the north wall (normal +z) and the west wall (normal +x).
 */
export type HangingSide = 'n' | 'w' | 's' | 'e';

/** Per theme: room purposes that suit hangings best (the rest get them at a lower chance). */
export const HANGING_PURPOSES: Partial<Record<ThemeId, readonly string[]>> = {
  hold: ['barracks', 'mess', 'armory', 'shrine'],
  crypt: ['tomb', 'ossuary', 'reliquary', 'shrine'],
  library: ['study', 'archive', 'shrine'],
  necropolis: ['burial', 'frieze', 'reliquary'],
};

/** Per theme: how likely a set is picked relative to 1 (default 1). The eldritch pieces are a rare extra in libraries. */
export const HANGING_SET_WEIGHT: Partial<Record<ThemeId, Partial<Record<HangingSet, number>>>> = { library: { eldritch: 0.3 }, drowned: { tidal: 2 }, necropolis: { ancient: 2 } };

/** Room purposes that never get one (broken or overgrown rooms). */
export const NO_HANGING_PURPOSES: readonly string[] = ['sanded', 'ruined_stacks', 'collapsed', 'rot', 'overgrown', 'toppled', 'rockfall'];

export const HANGING_TUNING = {
  /** Master switch: off, no floor has a hanging. */
  enabled: true,
  /**
   * Themes whose floors get hangings. The table may name any theme; only these have walls that suit flat hangings (dressed
   * masonry; rough, jagged and foliage walls have wobbling corners and would leave the quad floating or sunk).
   */
  themes: ['hold', 'crypt', 'library', 'ruin', 'hell', 'necropolis', 'drowned'] as readonly ThemeId[],
  /** Chance that an ordinary room gets any (more for preferred purposes, boss halls and entrance halls). */
  roomChance: 0.45,
  preferredBoost: 1.5,
  otherFactor: 0.7,
  bossChance: 1,
  entranceChance: 0.7,
  /** Most hangings in one room (a boss hall may have more), and on one floor. */
  maxPerRoom: 2,
  maxPerBossHall: 3,
  maxPerFloor: 14,
  /** Smallest room (floor cells) that gets one. */
  minRoomCells: 9,
  /** Cells that must lie between two hangings on one wall (so they are never adjacent): the distance along the wall is at least this. */
  minGap: 2,
  /** Sides that carry hangings (the north one is favoured: it is the larger part of the view). */
  sides: ['n', 'w'] as readonly HangingSide[],
  /** Drawn on the low quality tier. */
  lowTier: false,
} as const;

/** One hanging as the generator placed it (stored on the FloorPlan, so a seed always gives the same floor). */
export interface PlacedHanging {
  id: string;
  /** The floor cell in front of the wall (cell x covers [x, x + 1)). */
  x: number;
  y: number;
  /** Which wall of that cell it hangs on. */
  side: HangingSide;
  /** Tone variation 0..1 (the renderer darkens or lightens a little). */
  tone: number;
}

/** The neighbour cell offset for a side (the wall cell). */
export const SIDE_DELTA: Record<HangingSide, readonly [number, number]> = { n: [0, -1], w: [-1, 0], s: [0, 1], e: [1, 0] };

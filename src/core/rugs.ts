/**
 * Floor rugs: flat, textured cut-outs lying on the floor of a room (not props: they never block anything and have no
 * model). The textures are public/assets/rugs/*.webp (transparent, longest side 256 px). Placement is src/gen/rugs.ts,
 * drawing is src/render/rugs.ts (one atlas, one material, one draw call per floor).
 *
 * Adding a rug is data only: put the WebP in public/assets/rugs/, add one row to RUGS (pixel size, themes, slots, size).
 */
import type { RoomRole, ThemeId } from './types';

/** Where a rug may go: the boss hall (a big one, or a runner from the door), under the floor's landmark, or in an ordinary room. */
export type RugSlot = 'boss' | 'landmark' | 'room';

export interface RugDef {
  id: string;
  /** File name in public/assets/rugs/. */
  file: string;
  /** Pixel size of the file. The drawn shape keeps this aspect ratio. */
  w: number;
  h: number;
  /** Themes whose floors may have it. */
  themes: readonly ThemeId[];
  slots: readonly RugSlot[];
  /** Room roles for the 'room' slot (default: entrance, combat, treasure). */
  roles?: readonly RoomRole[];
  /** Room purposes (dressing, see gen/dressData.ts) it suits in the 'room' slot; any purpose when absent. */
  purposes?: readonly string[];
  /** Length of the LONG side in cells: [smallest, largest]; a placement tries the largest that fits. */
  size: readonly [number, number];
  /** Larger size for the boss hall (default `size`). */
  bossSize?: readonly [number, number];
  /** Whether the renderer may vary its tone a little per rug (off for rugs whose colour is the point). */
  tint: boolean;
  /** Relative chance among the rugs of a slot (default 1). */
  weight?: number;
}

const ALL_ROLES: readonly RoomRole[] = ['entrance', 'combat', 'treasure'];

export const RUGS: readonly RugDef[] = [
  { id: 'medallion_crimson', file: 'medallion_crimson.webp', w: 256, h: 168, themes: ['hold', 'library', 'crypt', 'foundry', 'ruin', 'lair'], slots: ['boss', 'landmark', 'room'], size: [3, 4], bossSize: [4, 6], tint: false },
  { id: 'runner_red', file: 'runner_red.webp', w: 91, h: 256, themes: ['hold', 'library', 'crypt', 'ruin'], slots: ['boss', 'room'], size: [4, 5], bossSize: [3, 6], tint: false, weight: 0.5 },
  { id: 'diamond_blue', file: 'diamond_blue.webp', w: 256, h: 168, themes: ['library', 'depths', 'crypt'], slots: ['boss', 'landmark', 'room'], purposes: ['archive', 'study', 'shrine', 'tomb', 'prison'], size: [3, 4], bossSize: [4, 5], tint: true },
  { id: 'star_purple', file: 'star_purple.webp', w: 256, h: 167, themes: ['library', 'crypt'], slots: ['boss', 'landmark', 'room'], purposes: ['archive', 'study', 'shrine', 'reliquary'], size: [3, 4], bossSize: [4, 5], tint: true },
  { id: 'vine_green', file: 'vine_green.webp', w: 256, h: 175, themes: ['forest', 'fungal'], slots: ['boss', 'landmark', 'room'], size: [3, 4], bossSize: [4, 5], tint: true },
  { id: 'hide_brown', file: 'hide_brown.webp', w: 256, h: 197, themes: ['warrens', 'peaks', 'forest'], slots: ['boss', 'landmark', 'room'], purposes: ['camp', 'den', 'larder', 'barracks', 'hoard'], size: [3, 4], bossSize: [4, 5], tint: true },
  { id: 'fur_white', file: 'fur_white.webp', w: 256, h: 228, themes: ['ice', 'peaks'], slots: ['boss', 'landmark', 'room'], size: [3, 4], bossSize: [4, 5], tint: true },
  { id: 'crescent_black', file: 'crescent_black.webp', w: 256, h: 171, themes: ['crypt', 'depths'], slots: ['boss', 'landmark', 'room'], size: [3, 4], bossSize: [4, 5], tint: false },
  { id: 'zigzag_tribal', file: 'zigzag_tribal.webp', w: 256, h: 168, themes: ['warrens', 'peaks', 'forest', 'marsh'], slots: ['boss', 'landmark', 'room'], purposes: ['camp', 'den', 'larder', 'shroomery', 'hoard'], size: [3, 4], bossSize: [4, 5], tint: true },
  { id: 'step_teal', file: 'step_teal.webp', w: 256, h: 158, themes: ['lair', 'depths'], slots: ['boss', 'landmark', 'room'], size: [3, 4], bossSize: [4, 6], tint: true },
  { id: 'shield_grey', file: 'shield_grey.webp', w: 256, h: 176, themes: ['hold', 'foundry'], slots: ['boss', 'landmark', 'room'], purposes: ['barracks', 'armory', 'mess', 'warehouse', 'smithy'], size: [3, 4], bossSize: [4, 5], tint: true },
  { id: 'burned_red', file: 'burned_red.webp', w: 256, h: 172, themes: ['ruin', 'foundry'], slots: ['boss', 'landmark', 'room'], size: [3, 4], bossSize: [4, 5], tint: false },
  { id: 'moss_olive', file: 'moss_olive.webp', w: 256, h: 166, themes: ['sewers', 'marsh', 'fungal', 'ruin'], slots: ['landmark', 'room'], size: [3, 4], tint: true },
];

export const rugById = (id: string): RugDef | undefined => RUGS.find((r) => r.id === id);

/** Rooms with these purposes are wet, broken or overgrown: no rug (a rug needs a dry, level patch). */
export const NO_RUG_PURPOSES: readonly string[] = ['shroomery', 'cistern', 'grotto', 'collapsed', 'rot', 'flooded', 'slagpit', 'drifts', 'thicket', 'rockfall', 'nest', 'toppled', 'overgrown', 'ruined_stacks'];

export const RUG_TUNING = {
  /** Master switch: off, no floor has a rug. */
  enabled: true,
  /** Most rugs on one floor, the boss hall's and the landmark's included. */
  maxPerFloor: 4,
  /** Chance that an eligible ordinary room gets one (treasure rooms and entrance halls a little more). */
  roomChance: 0.38,
  /** Chance that the landmark gets a rug under it (when one fits). */
  landmarkChance: 0.7,
  /** Chance that the boss hall gets one (when one fits). */
  bossChance: 1,
  /** Smallest room (floor cells) that gets an ordinary rug. */
  minRoomCells: 12,
  /** Themes without rugs for now (the hell ritual circle is not made yet). */
  excludedThemes: ['hell'] as readonly ThemeId[],
} as const;

/** One rug as the generator placed it (stored on the FloorPlan, so a seed always gives the same floor). */
export interface PlacedRug {
  id: string;
  /** Centre in cell units (cell x covers [x, x + 1)); a multiple of one half. */
  x: number;
  y: number;
  /** Extent in cell units along x and along y (the file's aspect ratio is kept). */
  ex: number;
  ey: number;
  /** 0: the image's x axis runs along x; 1: the image is turned a quarter turn. */
  rot: 0 | 1;
  /** Tone variation 0..1 (the renderer uses it when the rug allows tint). */
  tone: number;
}

/** Extent [x, y] in cells of a rug whose long side is `long` cells, for a rotation. */
export function rugExtent(def: Pick<RugDef, 'w' | 'h'>, long: number, rot: 0 | 1): [number, number] {
  const m = Math.max(def.w, def.h);
  const a = (long * def.w) / m;
  const b = (long * def.h) / m;
  return rot === 0 ? [a, b] : [b, a];
}

/** Rugs a slot may use on a theme. */
export function rugsFor(theme: ThemeId, slot: RugSlot): RugDef[] {
  return RUGS.filter((r) => r.themes.includes(theme) && r.slots.includes(slot));
}

export const rugRoles = (r: RugDef): readonly RoomRole[] => r.roles ?? ALL_ROLES;

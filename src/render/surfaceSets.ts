/**
 * The surface set of every theme: how its floor and walls are cut up (flagstone, brick, rock, bare earth), the joint and tone
 * ranges, the moss colour and the colour grade. Pure data; surfaceGen.ts generates tiles from a row and surfaces.ts draws them.
 *
 * Albedo is a multiplier on the theme palette (themeLooks.ts), so a row only describes structure and relative tone. Pale themes
 * (crypt, ice, library, peaks, drowned) carry an `albedo` below 1 so the warm lights do not clip to white.
 * Original looks only: nothing here depicts a real-world symbol.
 */
import type { ThemeId } from '../core/types';
import type { SurfaceGrade, SurfaceSet, TileStyle } from './surfaceGen';

const BASE: TileStyle = {
  layout: 'voronoi',
  cells: [5, 5],
  jitter: 1,
  stagger: 0,
  course: 0.4,
  blocks: [3, 4],
  mortar: 0.02,
  soft: 0.012,
  chip: 0.012,
  toneVar: 0.1,
  hueVar: 0.5,
  mottle: 0.2,
  mortarTone: 0.5,
  cracks: [2, 4],
  crackChance: 0.1,
  depth: 0.06,
  pit: 0.5,
  albedo: 1,
};
const style = (p: Partial<TileStyle>): TileStyle => ({ ...BASE, ...p });

const MASK = { damp: 1, wear: 1, soot: 1, grime: 1, dust: 1, grimeWidth: 0.6 };
const mask = (p: Partial<typeof MASK>): typeof MASK => ({ ...MASK, ...p });
const grade = (p: Partial<SurfaceGrade>): SurfaceGrade => ({ saturation: 1, blackPoint: 0.01, shadowTint: [1, 1, 1], contrast: 0.15, exposure: 1, knee: 0.62, ...p });

export const SURFACE_SETS: Record<ThemeId, SurfaceSet> = {
  // Cold cut flagstone and dressed blocks, a little desaturated and blue in the shadows.
  crypt: {
    seed: 0x5eed1c,
    floor: style({ cells: [5, 5], hueVar: 0.7, toneVar: 0.12, cracks: [3, 6], albedo: 0.72 }),
    wall: style({ layout: 'courses', course: 0.4, blocks: [3, 4], mortar: 0.024, soft: 0.008, toneVar: 0.12, hueVar: 0.8, mortarTone: 0.42, crackChance: 0.14, depth: 0.07, pit: 0.6, albedo: 0.84 }),
    cavity: 0.22,
    mask: MASK,
    moss: [0.34, 0.56, 0.3],
    grade: grade({ saturation: 0.86, blackPoint: 0.014, shadowTint: [0.94, 0.995, 1.07], contrast: 0.2, exposure: 0.96, knee: 0.5 }),
  },
  // Burrowed earth: clods and packed clay, soft crevices, no mortar; roots and stones left in the walls.
  warrens: {
    seed: 0x3a77e1,
    floor: style({ cells: [4, 4], mortar: 0.004, soft: 0.09, chip: 0.02, toneVar: 0.1, hueVar: 0.5, mottle: 0.35, mortarTone: 0.8, cracks: [2, 4], depth: 0.07, pit: 0.9, albedo: 0.95 }),
    wall: style({ cells: [3, 5], mortar: 0.004, soft: 0.09, chip: 0.03, toneVar: 0.12, hueVar: 0.6, mottle: 0.4, mortarTone: 0.78, cracks: [1, 3], depth: 0.09, pit: 0.9, albedo: 0.95 }),
    cavity: 0.18,
    mask: mask({ dust: 1.2 }),
    moss: [0.4, 0.5, 0.26],
    grade: grade({ saturation: 1.0, shadowTint: [1.05, 0.99, 0.93], contrast: 0.16 }),
  },
  // Wet brick: small courses, dark slimy mortar, green growth right up the walls.
  sewers: {
    seed: 0x9a3cd5,
    floor: style({ layout: 'grid', cells: [7, 12], stagger: 0.5, mortar: 0.016, soft: 0.012, chip: 0.008, toneVar: 0.16, hueVar: 0.5, mortarTone: 0.38, cracks: [1, 3], depth: 0.05, pit: 0.5, albedo: 0.92 }),
    wall: style({ layout: 'courses', course: 0.22, blocks: [8, 10], mortar: 0.02, soft: 0.008, chip: 0.008, toneVar: 0.16, hueVar: 0.5, mortarTone: 0.34, crackChance: 0.1, depth: 0.05, pit: 0.5, albedo: 0.92 }),
    cavity: 0.2,
    mask: mask({ damp: 1.3 }),
    moss: [0.3, 0.55, 0.22],
    grade: grade({ saturation: 0.9, shadowTint: [0.95, 1.04, 0.96], contrast: 0.16 }),
  },
  // Cave rock honeycombed with soft, glowing damp: smooth lumps, no joints, violet shadows.
  fungal: {
    seed: 0x6fb2a9,
    floor: style({ cells: [4, 4], mortar: 0.004, soft: 0.09, chip: 0.02, toneVar: 0.1, hueVar: 0.8, mottle: 0.3, mortarTone: 0.78, cracks: [1, 3], depth: 0.07, pit: 0.8, albedo: 0.9 }),
    wall: style({ cells: [3, 4], mortar: 0.004, soft: 0.09, chip: 0.03, toneVar: 0.1, hueVar: 0.9, mottle: 0.3, mortarTone: 0.78, cracks: [1, 2], depth: 0.1, pit: 0.8, albedo: 0.82 }),
    cavity: 0.18,
    mask: mask({ damp: 1.2 }),
    moss: [0.28, 0.62, 0.55],
    grade: grade({ saturation: 1.0, shadowTint: [1.04, 0.97, 1.12], contrast: 0.18 }),
  },
  // Castle masonry: big flags and heavy blocks, warm and soot-stained.
  hold: {
    seed: 0x41c0de,
    floor: style({ layout: 'grid', cells: [4, 4], stagger: 0, mortar: 0.026, soft: 0.012, chip: 0.016, toneVar: 0.12, hueVar: 0.4, mortarTone: 0.45, cracks: [2, 4], depth: 0.06, pit: 0.5, albedo: 0.92 }),
    wall: style({ layout: 'courses', course: 0.53, blocks: [2, 3], mortar: 0.03, soft: 0.01, chip: 0.012, toneVar: 0.12, hueVar: 0.5, mortarTone: 0.4, crackChance: 0.12, depth: 0.08, pit: 0.5, albedo: 0.92 }),
    cavity: 0.22,
    mask: mask({ soot: 1.2 }),
    moss: [0.4, 0.5, 0.28],
    grade: grade({ saturation: 0.94, shadowTint: [1.05, 1.0, 0.93], contrast: 0.18 }),
  },
  // Polished square tiles and fine ashlar, cool and clean.
  library: {
    seed: 0x1b2a3c,
    floor: style({ layout: 'grid', cells: [4, 4], stagger: 0, mortar: 0.012, soft: 0.01, chip: 0.006, toneVar: 0.08, hueVar: 0.3, mottle: 0.16, mortarTone: 0.55, cracks: [1, 2], depth: 0.04, pit: 0.3, albedo: 0.86 }),
    wall: style({ layout: 'courses', course: 0.32, blocks: [5, 6], mortar: 0.016, soft: 0.008, chip: 0.006, toneVar: 0.08, hueVar: 0.4, mortarTone: 0.5, crackChance: 0.06, depth: 0.05, pit: 0.35, albedo: 0.88 }),
    cavity: 0.2,
    mask: mask({ damp: 0.6 }),
    moss: [0.34, 0.5, 0.3],
    grade: grade({ saturation: 0.92, shadowTint: [0.96, 0.99, 1.06], contrast: 0.16 }),
  },
  // Dark slate and fractured rock, cold and wet: wide strata in the walls.
  depths: {
    seed: 0x7d0e55,
    floor: style({ cells: [6, 6], mortar: 0.008, soft: 0.03, chip: 0.02, toneVar: 0.1, hueVar: 0.5, mottle: 0.22, mortarTone: 0.58, cracks: [3, 5], depth: 0.07, pit: 0.7, albedo: 0.95 }),
    wall: style({ cells: [3, 7], mortar: 0.006, soft: 0.03, chip: 0.02, toneVar: 0.1, hueVar: 0.5, mottle: 0.26, mortarTone: 0.42, cracks: [2, 4], depth: 0.1, pit: 0.7, albedo: 0.95 }),
    cavity: 0.24,
    mask: mask({ damp: 1.1 }),
    moss: [0.34, 0.5, 0.46],
    grade: grade({ saturation: 0.9, blackPoint: 0.014, shadowTint: [0.95, 0.99, 1.08], contrast: 0.2 }),
  },
  // Riveted iron plates and soot-black brick; the floor reads as worked metal.
  foundry: {
    seed: 0x28f7b0,
    floor: style({ layout: 'grid', cells: [3, 3], stagger: 0, mortar: 0.014, soft: 0.008, chip: 0.006, toneVar: 0.1, hueVar: 0.3, mottle: 0.26, mortarTone: 0.32, cracks: [1, 3], depth: 0.04, pit: 0.6, albedo: 0.95 }),
    wall: style({ layout: 'courses', course: 0.3, blocks: [5, 6], mortar: 0.02, soft: 0.008, chip: 0.008, toneVar: 0.14, hueVar: 0.4, mortarTone: 0.3, crackChance: 0.1, depth: 0.06, pit: 0.6, albedo: 0.95 }),
    cavity: 0.26,
    mask: mask({ soot: 1.2, damp: 0 }),
    moss: [0.3, 0.4, 0.2],
    grade: grade({ saturation: 0.98, shadowTint: [1.05, 0.98, 0.94], contrast: 0.24 }),
  },
  // Sheets of ice, pale frost in the seams, blue-white rock in the walls.
  ice: {
    seed: 0xc4d8ea,
    floor: style({ cells: [3, 3], mortar: 0.012, soft: 0.03, chip: 0.016, toneVar: 0.06, hueVar: 0.5, mottle: 0.2, mortarTone: 1.1, cracks: [3, 5], depth: 0.04, pit: 0.3, albedo: 0.82 }),
    wall: style({ cells: [3, 4], mortar: 0.008, soft: 0.05, chip: 0.03, toneVar: 0.08, hueVar: 0.6, mottle: 0.26, mortarTone: 0.82, cracks: [2, 3], depth: 0.09, pit: 0.5, albedo: 0.84 }),
    cavity: 0.14,
    mask: mask({ damp: 0.6, soot: 0.3 }),
    moss: [0.5, 0.66, 0.72],
    grade: grade({ saturation: 0.96, shadowTint: [0.94, 1.0, 1.1], contrast: 0.12, exposure: 0.96 }),
  },
  // Old flagged courtyards and tumbled masonry, green creeping into every joint.
  ruin: {
    seed: 0x52a8c3,
    floor: style({ cells: [4, 4], mortar: 0.024, soft: 0.014, chip: 0.02, toneVar: 0.14, hueVar: 0.6, mortarTone: 0.48, cracks: [3, 6], depth: 0.06, pit: 0.6, albedo: 0.88 }),
    wall: style({ layout: 'courses', course: 0.38, blocks: [3, 5], mortar: 0.026, soft: 0.01, chip: 0.016, toneVar: 0.14, hueVar: 0.6, mortarTone: 0.4, crackChance: 0.22, depth: 0.08, pit: 0.7, albedo: 0.9 }),
    cavity: 0.2,
    mask: mask({ damp: 1.1 }),
    moss: [0.32, 0.58, 0.24],
    grade: grade({ saturation: 0.96, shadowTint: [0.97, 1.02, 1.02], contrast: 0.16 }),
  },
  // Dark hewn slabs and red-black masonry, ash and soot over everything.
  hell: {
    seed: 0xb01d34,
    floor: style({ cells: [4, 4], mortar: 0.022, soft: 0.01, chip: 0.02, toneVar: 0.14, hueVar: 0.7, mortarTone: 0.28, cracks: [3, 6], depth: 0.07, pit: 0.6, albedo: 0.96 }),
    wall: style({ layout: 'courses', course: 0.46, blocks: [3, 4], mortar: 0.028, soft: 0.01, chip: 0.014, toneVar: 0.14, hueVar: 0.7, mortarTone: 0.26, crackChance: 0.18, depth: 0.08, pit: 0.6, albedo: 0.96 }),
    cavity: 0.26,
    mask: mask({ soot: 1.2, damp: 0 }),
    moss: [0.3, 0.3, 0.2],
    grade: grade({ saturation: 1.04, shadowTint: [1.08, 0.94, 0.92], contrast: 0.24 }),
  },
  // A dragon's cave: big rounded boulders, scorched ground, gouges.
  lair: {
    seed: 0x6e4821,
    floor: style({ cells: [4, 4], mortar: 0.006, soft: 0.08, chip: 0.024, toneVar: 0.12, hueVar: 0.5, mottle: 0.3, mortarTone: 0.72, cracks: [2, 5], depth: 0.08, pit: 0.85, albedo: 1 }),
    wall: style({ cells: [3, 4], mortar: 0.006, soft: 0.08, chip: 0.03, toneVar: 0.12, hueVar: 0.6, mottle: 0.32, mortarTone: 0.68, cracks: [2, 3], depth: 0.1, pit: 0.8, albedo: 1 }),
    cavity: 0.22,
    mask: mask({ dust: 1.1 }),
    moss: [0.36, 0.46, 0.26],
    grade: grade({ saturation: 0.98, shadowTint: [1.05, 0.98, 0.94], contrast: 0.2 }),
  },
  // Grass and leaf mould: no joints, strong mottling. Walls are foliage and keep their vertex colours.
  forest: {
    seed: 0x2f7a2c,
    floor: style({ layout: 'none', mottle: 0.5, pit: 0.9, depth: 0.05, cracks: [0, 0], albedo: 1 }),
    wall: null,
    cavity: 0,
    mask: mask({ grime: 0.6 }),
    moss: [0.3, 0.6, 0.22],
    grade: grade({ saturation: 1.0, blackPoint: 0.008, shadowTint: [1.02, 1.0, 0.97], contrast: 0.1 }),
  },
  // Mud, peat and standing wet; murky and a little yellow-green.
  marsh: {
    seed: 0x5a7a2a,
    floor: style({ layout: 'none', mottle: 0.55, pit: 1, depth: 0.05, cracks: [0, 0], albedo: 0.96 }),
    wall: null,
    cavity: 0,
    mask: mask({ damp: 1.2, grime: 0.6 }),
    moss: [0.32, 0.5, 0.2],
    grade: grade({ saturation: 0.88, blackPoint: 0.01, shadowTint: [1.0, 1.03, 0.94], contrast: 0.12 }),
  },
  // Sunken tiled halls: pale stone, algae in every joint, a green-teal cast.
  drowned: {
    seed: 0x3e8a6a,
    floor: style({ layout: 'grid', cells: [4, 4], stagger: 0, mortar: 0.018, soft: 0.012, chip: 0.012, toneVar: 0.1, hueVar: 0.5, mortarTone: 0.42, cracks: [2, 4], depth: 0.05, pit: 0.5, albedo: 0.84 }),
    wall: style({ layout: 'courses', course: 0.34, blocks: [4, 5], mortar: 0.022, soft: 0.01, chip: 0.012, toneVar: 0.1, hueVar: 0.5, mortarTone: 0.4, crackChance: 0.12, depth: 0.06, pit: 0.55, albedo: 0.86 }),
    cavity: 0.2,
    mask: mask({ damp: 1.3 }),
    moss: [0.22, 0.58, 0.36],
    grade: grade({ saturation: 0.92, shadowTint: [0.94, 1.03, 1.04], contrast: 0.14 }),
  },
  // Wind-scoured rock and old snow: broad ledges, hairline cracks, bright and cold.
  peaks: {
    seed: 0x959ca8,
    floor: style({ cells: [4, 4], mortar: 0.01, soft: 0.06, chip: 0.02, toneVar: 0.1, hueVar: 0.4, mottle: 0.3, mortarTone: 0.66, cracks: [3, 5], depth: 0.06, pit: 0.6, albedo: 0.86 }),
    wall: style({ cells: [3, 5], mortar: 0.008, soft: 0.04, chip: 0.026, toneVar: 0.1, hueVar: 0.4, mottle: 0.3, mortarTone: 0.5, cracks: [2, 4], depth: 0.09, pit: 0.6, albedo: 0.88 }),
    cavity: 0.14,
    mask: mask({ damp: 0.6, soot: 0.3 }),
    moss: [0.4, 0.54, 0.4],
    grade: grade({ saturation: 0.94, shadowTint: [0.95, 1.0, 1.08], contrast: 0.14, exposure: 0.97 }),
  },
  // Sandstone flags in warm courses, drifted with dust, gilt in the light.
  necropolis: {
    seed: 0x9a8862,
    floor: style({ layout: 'grid', cells: [4, 3], stagger: 0, mortar: 0.024, soft: 0.012, chip: 0.014, toneVar: 0.1, hueVar: 0.5, mortarTone: 0.5, cracks: [2, 4], depth: 0.05, pit: 0.6, albedo: 0.88 }),
    wall: style({ layout: 'courses', course: 0.4, blocks: [3, 4], mortar: 0.026, soft: 0.01, chip: 0.012, toneVar: 0.1, hueVar: 0.5, mortarTone: 0.46, crackChance: 0.14, depth: 0.07, pit: 0.6, albedo: 0.88 }),
    cavity: 0.2,
    mask: mask({ dust: 1.4, damp: 0 }),
    moss: [0.4, 0.5, 0.3],
    grade: grade({ saturation: 0.92, shadowTint: [1.05, 1.0, 0.92], contrast: 0.16 }),
  },
};

/** Skin tones of the hero species (the fur folk have a coat instead, src/core/fur.ts). Pure data: read by the creation swatches, src/game/heroLook.ts and src/render/modelCache.ts. */

import { FACE_SKIN } from './faceSkin';

/** The build choice that holds the tone's id (like 'fur' for the coat). */
export const SKIN_KEY = 'skin';

export interface SkinTone {
  id: string;
  /** Plain name, also the swatch's aria label. */
  name: string;
  /** Colour of the skin as painted on the mini (0xRRGGBB). */
  color: number;
}

/** The natural range of the four folk with ordinary skin: very light to very dark, cool and warm undertones. */
const FOLK: SkinTone[] = [
  { id: 'pale', name: 'Pale', color: 0xf4d9cb },
  { id: 'rosy', name: 'Rosy', color: 0xeaaf9f },
  { id: 'fair', name: 'Fair', color: 0xf0c9a0 },
  { id: 'golden', name: 'Golden', color: 0xdcae6c },
  { id: 'olive', name: 'Olive', color: 0xbd9b62 },
  { id: 'tan', name: 'Tan', color: 0xb67e50 },
  { id: 'copper', name: 'Copper', color: 0xa4613c },
  { id: 'brown', name: 'Brown', color: 0x7e4b31 },
  { id: 'umber', name: 'Umber', color: 0x5f3a2e },
  { id: 'deep', name: 'Deep', color: 0x45291f },
];

const ORC: SkinTone[] = [
  { id: 'moss', name: 'Moss green', color: 0x9fbf8a },
  { id: 'grass', name: 'Grass green', color: 0x7fb257 },
  { id: 'olive', name: 'Olive green', color: 0x8d9a4d },
  { id: 'forest', name: 'Dark green', color: 0x4f7a45 },
  { id: 'sage', name: 'Sage grey', color: 0x93a58f },
  { id: 'slate', name: 'Slate grey', color: 0x7b8791 },
  { id: 'ash', name: 'Ash grey', color: 0xa8a8a0 },
  { id: 'stone', name: 'Dark grey', color: 0x5c615f },
];

const DRAGONBORN: SkinTone[] = [
  { id: 'brass', name: 'Brass', color: 0xc9a24a },
  { id: 'bronze', name: 'Bronze', color: 0xb27a3c },
  { id: 'copper', name: 'Copper', color: 0xd7955d },
  { id: 'gold', name: 'Gold', color: 0xe8c040 },
  { id: 'red', name: 'Red', color: 0xc2432f },
  { id: 'blue', name: 'Blue', color: 0x4f7fc4 },
  { id: 'green', name: 'Green', color: 0x4a9a58 },
  { id: 'black', name: 'Black', color: 0x3a3f4a },
  { id: 'white', name: 'White', color: 0xe4ecf0 },
  { id: 'silver', name: 'Silver', color: 0xaab4c0 },
];

const TIEFLING: SkinTone[] = [
  { id: 'lilac', name: 'Lilac', color: 0xc4a0c8 },
  { id: 'red', name: 'Red', color: 0xc4483c },
  { id: 'crimson', name: 'Crimson', color: 0x9c2f48 },
  { id: 'rose', name: 'Rose', color: 0xd88a9a },
  { id: 'plum', name: 'Plum', color: 0x7e4a8a },
  { id: 'violet', name: 'Violet', color: 0x8a6cc4 },
  { id: 'blue', name: 'Blue', color: 0x5f7fc0 },
  { id: 'ashen', name: 'Ashen', color: 0xa39ba6 },
  { id: 'dusk', name: 'Dusk grey', color: 0x6a6478 },
];

const PALETTES: Record<string, SkinTone[]> = { human: FOLK, elf: FOLK, dwarf: FOLK, halfling: FOLK, orc: ORC, dragonborn: DRAGONBORN, tiefling: TIEFLING };

/** The tone a species starts with when nothing was picked (old saves, unknown faces). */
const DEFAULT_TONE: Record<string, string> = { human: 'fair', elf: 'fair', dwarf: 'tan', halfling: 'golden', orc: 'moss', dragonborn: 'copper', tiefling: 'lilac' };

/** The skin tones a species can pick from, or undefined for species without skin (the fur folk). */
export function skinPaletteOf(speciesId: string): readonly SkinTone[] | undefined {
  return PALETTES[speciesId];
}

/** The species' default tone (undefined for the fur folk). */
export function defaultSkin(speciesId: string): SkinTone | undefined {
  const all = PALETTES[speciesId];
  return all ? (all.find((t) => t.id === DEFAULT_TONE[speciesId]) ?? all[0]) : undefined;
}

/** True when `id` is a tone of the species' palette. */
export function isSkinId(speciesId: string, id: unknown): id is string {
  return typeof id === 'string' && !!PALETTES[speciesId]?.some((t) => t.id === id);
}

/** The tone for a species and id; an unknown or missing id (an old save, another species' tone) gets the species' default. Undefined for the fur folk. */
export function skinFor(speciesId: string, id: string | undefined): SkinTone | undefined {
  const all = PALETTES[speciesId];
  return all?.find((t) => t.id === id) ?? defaultSkin(speciesId);
}

/** The tone a painted face suggests ("hero_orc_3" -> "grass"), if the species has skin and the face is mapped. */
export function skinForFace(portraitId: string): string | undefined {
  const m = /^hero_([a-z]+)_\d+$/.exec(portraitId);
  const id = FACE_SKIN[portraitId];
  return m && id && isSkinId(m[1] as string, id) ? id : undefined;
}

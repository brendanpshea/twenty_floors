/** What each painted hero face implies for the mini: hair, beard and horns. Pure data: read by src/game/heroLook.ts, drawn by src/render/heroFolk.ts. */

export type HairStyle = 'short' | 'long' | 'braids' | 'curls' | 'bald';
export type HeroBeard = 'full' | 'braided' | 'goatee';
export type HeroHorns = 'back' | 'ram' | 'tall' | 'antlers' | 'fins' | 'feathers' | 'hood';

export interface FaceLook {
  /** Hair and beard colour (0xRRGGBB). */
  hair?: number;
  style?: HairStyle;
  beard?: HeroBeard;
  horns?: HeroHorns;
}

const BLACK = 0x26222a;
const BROWN = 0x6a3e20;
const DARK_BROWN = 0x3e2618;
const GREY = 0x9a9a9c;
const WHITE = 0xe6e4e2;
const AUBURN = 0xa04a1c;

/** hero_<species>_<n> -> its look, n from 1. */
const FACES: Record<string, FaceLook[]> = {
  human: [
    { hair: BLACK, style: 'short' }, { hair: WHITE, style: 'long', beard: 'full' }, { hair: GREY, style: 'braids' }, { hair: DARK_BROWN, style: 'short' },
    { hair: BROWN, style: 'curls' }, { hair: GREY, style: 'short' }, { hair: GREY, style: 'long' }, { hair: DARK_BROWN, style: 'short' },
    { hair: BLACK, style: 'braids' }, { hair: DARK_BROWN, style: 'braids' }, { hair: BLACK, style: 'braids' }, { hair: BLACK, style: 'long' },
  ],
  dwarf: [
    { hair: BROWN, beard: 'braided' }, { hair: BROWN, beard: 'full' }, { hair: AUBURN, beard: 'braided' }, { hair: 0x96602c, style: 'braids' },
    { hair: BLACK, style: 'braids' }, { hair: 0xd4541c, beard: 'braided' },
  ],
  elf: [
    { hair: 0xc8ccd4, style: 'long' }, { hair: WHITE, style: 'short' }, { hair: WHITE, style: 'short' }, { hair: BLACK, style: 'long' },
    { hair: 0x8e8458, style: 'braids' }, { hair: BLACK, style: 'long' }, { hair: DARK_BROWN, style: 'long' }, { hair: DARK_BROWN, style: 'braids' },
    { hair: WHITE, style: 'braids' }, { hair: BLACK, style: 'long' }, { hair: BLACK, style: 'long' },
  ],
  halfling: [{ hair: BROWN, style: 'curls' }, { hair: 0xc05a20, style: 'curls' }, { hair: BROWN, style: 'curls' }, { hair: 0x8a3018, style: 'curls' }],
  orc: [{ style: 'bald' }, { hair: GREY, style: 'braids' }, { style: 'bald' }, { hair: GREY, style: 'long' }],
  dragonborn: [
    { horns: 'back' }, { horns: 'back' }, { horns: 'antlers' }, { horns: 'feathers' }, { horns: 'back' }, { horns: 'fins' }, { horns: 'back', beard: 'goatee' },
    { horns: 'ram' }, { horns: 'hood' }, { horns: 'ram', beard: 'goatee' },
  ],
  tiefling: [
    { hair: BLACK, horns: 'back' }, { hair: GREY, horns: 'ram' }, { hair: GREY, horns: 'ram' }, { hair: BLACK, horns: 'tall' }, { hair: BLACK, horns: 'ram', style: 'long' },
    { style: 'bald', horns: 'tall' }, { hair: BLACK, horns: 'tall', beard: 'goatee' }, { hair: 0xe0702c, horns: 'back' }, { hair: BLACK, horns: 'back', beard: 'goatee' },
  ],
};

/** With no face chosen (old saves, previews): only what the species never goes without. */
const PLAIN: Record<string, FaceLook> = { dwarf: { hair: BROWN, beard: 'full' }, dragonborn: { horns: 'back' }, tiefling: { hair: BLACK, horns: 'back' }, orc: { hair: 0x26261f } };

/** The look of a hero's face; a face of another species (or none) gives the species' plain look. */
export function faceLook(speciesId: string, portrait?: string): FaceLook {
  const m = portrait ? /^hero_([a-z]+)_(\d+)$/.exec(portrait) : null;
  const own = m && m[1] === speciesId ? FACES[speciesId]?.[Number(m[2]) - 1] : undefined;
  return own ?? PLAIN[speciesId] ?? {};
}

export const FACE_COUNTS: Record<string, number> = Object.fromEntries(Object.entries(FACES).map(([k, v]) => [k, v.length]));

/** What the renderer adds to a hero rig for the species and the face. */
export interface FolkSpec extends FaceLook {
  kind: 'human' | 'dwarf' | 'elf' | 'halfling' | 'orc' | 'dragonborn' | 'tiefling';
  skin: number;
  /** A helmet or hat is on: nothing on top of the head. */
  covered?: boolean;
}

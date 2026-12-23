/** Fur coats of the two folk species (Whiskerfolk cats, Hoplings rabbits). Pure data: read by the creation swatches, src/game/heroLook.ts and src/render/furFolk.ts. */

export type FurKind = 'cat' | 'rabbit';

/** What the renderer needs to dress a hero as one of the folk. */
export interface FurSpec {
  kind: FurKind;
  /** Coat id (a key of CATS or RABBITS). */
  coat: string;
  /** Hopling: one ear flops. */
  flop?: boolean;
}

export type FurPattern = 'plain' | 'tabby' | 'stripe' | 'calico' | 'patched';

export interface Coat {
  id: string;
  name: string;
  /** Main fur colour (0xRRGGBB). */
  base: number;
  /** Lighter fur on the muzzle, cheeks and tail tip. */
  belly: number;
  /** Warm inner-ear tone (never pink). */
  inner: number;
  /** Stripe or patch colour. */
  mark?: number;
  /** Second patch colour (calico). */
  mark2?: number;
  pattern: FurPattern;
}

export const CATS: Record<string, Coat> = {
  ginger: { id: 'ginger', name: 'Ginger', base: 0xd9822b, belly: 0xf3d7a6, inner: 0xe9b685, mark: 0xa8561a, pattern: 'stripe' },
  tabby: { id: 'tabby', name: 'Grey tabby', base: 0x8d939b, belly: 0xd9dcdf, inner: 0xc9b9a6, mark: 0x464a52, pattern: 'tabby' },
  black: { id: 'black', name: 'Black', base: 0x2a2830, belly: 0x3a3740, inner: 0x6b5a4c, pattern: 'plain' },
  cream: { id: 'cream', name: 'Cream', base: 0xe6cf9f, belly: 0xfaf0dc, inner: 0xe0b98f, pattern: 'plain' },
  calico: { id: 'calico', name: 'Calico', base: 0xf0ebe2, belly: 0xffffff, inner: 0xe3bf96, mark: 0xd9822b, mark2: 0x2c2a30, pattern: 'calico' },
};

export const RABBITS: Record<string, Coat> = {
  brown: { id: 'brown', name: 'Brown', base: 0x8a5a36, belly: 0xe6cfae, inner: 0xd7a98a, pattern: 'plain' },
  white: { id: 'white', name: 'White', base: 0xf2efe9, belly: 0xffffff, inner: 0xe8c9b0, pattern: 'plain' },
  grey: { id: 'grey', name: 'Grey', base: 0x8b8e96, belly: 0xd5d7db, inner: 0xcdb7a6, pattern: 'plain' },
  patched: { id: 'patched', name: 'Black and white', base: 0xf3f0ea, belly: 0xffffff, inner: 0xd9b69c, mark: 0x26242a, pattern: 'patched' },
  sandy: { id: 'sandy', name: 'Sandy', base: 0xc9a066, belly: 0xefdcb8, inner: 0xe0b890, pattern: 'plain' },
};

/** Coats only monsters wear (the rakshasa): never offered to a hero. */
export const MONSTER_COATS: Record<string, Coat> = {
  tiger: { id: 'tiger', name: 'Tiger', base: 0xe8862a, belly: 0xfff0d8, inner: 0xe9b685, mark: 0x241814, pattern: 'tabby' },
};

export function coatsOf(kind: FurKind): Record<string, Coat> {
  return kind === 'cat' ? CATS : RABBITS;
}

/** The coat for a kind and id; an unknown id gets the kind's first coat. */
export function coatFor(kind: FurKind, id: string | undefined): Coat {
  const all = coatsOf(kind);
  return (id !== undefined ? all[id] ?? MONSTER_COATS[id] : undefined) ?? (Object.values(all)[0] as Coat);
}

/** Species id -> fur kind (undefined for the other species). */
export function furKindOf(speciesId: string): FurKind | undefined {
  return speciesId === 'whiskerfolk' ? 'cat' : speciesId === 'hopling' ? 'rabbit' : undefined;
}

/** The coat that matches each painted face (hero_<species>_<n>): picking a face sets this as the default swatch. */
export const FACE_COAT: Record<string, string[]> = {
  whiskerfolk: ['ginger', 'tabby', 'black', 'cream', 'calico', 'tabby', 'ginger', 'cream'],
  hopling: ['brown', 'white', 'grey', 'patched', 'sandy', 'brown', 'grey', 'sandy'],
};

/** Faces whose painted hopling has a floppy ear (hero_hopling_<n>). */
export const FLOPPY_FACES = new Set([2, 3, 4, 8]);

/** The coat a portrait id suggests ("hero_hopling_4" -> "patched"), if any. */
export function coatForFace(portraitId: string): string | undefined {
  const m = /^hero_(whiskerfolk|hopling)_(\d+)$/.exec(portraitId);
  return m ? FACE_COAT[m[1] as string]?.[Number(m[2]) - 1] : undefined;
}

/** The colours and badge a hero's class wears: data only, read by src/game/heroLook.ts and drawn by src/render/liveryMesh.ts. */

export type EmblemKind = 'swords' | 'sun' | 'star' | 'arrow' | 'eye';

export interface ClassLivery {
  /** Cape, tabard, shield face and plume. */
  cloth: number;
  /** Edges of the tabard and the rim of the badge. */
  trim: number;
  emblem: EmblemKind;
  emblemColor: number;
}

/** What the renderer adds to a hero rig for the class. */
export interface LiverySpec extends ClassLivery {
  /** The shield's front in the left hand's frame, when one is carried: where the badge goes. */
  shield?: { at: [number, number, number]; radius: number };
  /** The knight's helmet is on: it gets a plume. */
  plume?: boolean;
  /** Badge and tabard on the front (not on robes, which have their own panel). */
  tabard?: boolean;
  /** The knight rig wears a rosette on the right breast: the badge covers it. */
  rosette?: boolean;
}

export const CLASS_LIVERY: Record<string, ClassLivery> = {
  fighter: { cloth: 0xb03030, trim: 0xd8dce2, emblem: 'swords', emblemColor: 0xf0f2f6 },
  paladin: { cloth: 0x2f62c0, trim: 0xe8b83c, emblem: 'sun', emblemColor: 0xffd44a },
  ranger: { cloth: 0x2f7d3e, trim: 0xa87c48, emblem: 'arrow', emblemColor: 0xf2e6b8 },
  cleric: { cloth: 0xf0e8d6, trim: 0xe0a830, emblem: 'star', emblemColor: 0xc23a30 },
  warlock: { cloth: 0x5e2c90, trim: 0x50c898, emblem: 'eye', emblemColor: 0x7cf0b8 },
};

import { Color } from 'three';

/**
 * Per-instance variation: two goblins in one room should not be clones. One pure function (`variationFor`) turns a creature id into
 * a small, stable look offset (size, width, colour, animation phase and rate); `ModelCache` and the entity renderer apply it.
 * The seed is the creature id, so a floor resumed from a save shows the same faces. Never for the hero, companions, objects or summons
 * (callers only ask for enemies that have a monster definition).
 */
export const VARIATION_TUNING = {
  /** Off switch for the whole look offset (size, tint, animation). */
  enabled: true,
  /** Uniform scale: +- this fraction. */
  scale: 0.05,
  /** Extra horizontal scale: +- this fraction. */
  width: 0.04,
  /** Hue shift of cloth and gear colours, in turns (8 degrees). */
  hue: 8 / 360,
  /** Saturation and value (HSL lightness) shift, +- this fraction of the colour's own value. */
  sat: 0.08,
  val: 0.08,
  /** Skin (head meshes, headTint, bare body parts, fur) takes the colour shift scaled by this. */
  skin: 1.5,
  /** Bosses and named creatures: size is never touched, colour shifts are scaled by this. */
  uniqueTint: 0.5,
  /** Idle and walk loops: the clip starts at a random phase and runs at a rate in [1 - rate, 1 + rate]. */
  rate: 0.1,
};

export interface Variation {
  /** Multiplier on the figure's uniform scale (1 = unchanged). */
  scale: number;
  /** Multiplier on the horizontal scale on top of `scale`. */
  width: number;
  /** HSL offsets: hue in turns, saturation and lightness as fractions. */
  dh: number;
  ds: number;
  dl: number;
  /** Multiplier applied to the offsets above on skin. */
  skin: number;
  /** Start phase of looping clips, 0..1 of the clip length. */
  phase: number;
  /** Time scale of looping clips. */
  rate: number;
}

/** FNV-1a. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A small seeded generator (mulberry32): the same seed always gives the same stream. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The variation for a creature id; `unique` (a boss or a named creature) keeps its size and shifts colour less. Null when switched off. */
export function variationFor(id: string, unique: boolean, tuning = VARIATION_TUNING): Variation | null {
  if (!tuning.enabled) return null;
  const r = seededRandom(hashString(`look:${id}`));
  const sym = (): number => r() * 2 - 1;
  const t = unique ? tuning.uniqueTint : 1;
  return {
    scale: unique ? 1 : 1 + sym() * tuning.scale,
    width: unique ? 1 : 1 + sym() * tuning.width,
    dh: sym() * tuning.hue * t,
    ds: sym() * tuning.sat * t,
    dl: sym() * tuning.val * t,
    skin: tuning.skin,
    phase: r(),
    rate: 1 + sym() * tuning.rate,
  };
}

const HSL = { h: 0, s: 0, l: 0 };

/** Shifts a colour in place by the variation (skin takes a stronger shift). Near-grey colours keep their hue. */
export function jitterColor(c: Color, v: Variation, skin: boolean): void {
  const k = skin ? v.skin : 1;
  c.getHSL(HSL);
  const h = (HSL.h + v.dh * k + 1) % 1;
  const s = Math.min(1, Math.max(0, HSL.s * (1 + v.ds * k)));
  const l = Math.min(1, Math.max(0, HSL.l * (1 + v.dl * k)));
  c.setHSL(h, s, l);
}

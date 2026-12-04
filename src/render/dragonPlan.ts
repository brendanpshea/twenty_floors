import { Color, SRGBColorSpace } from 'three';
import type { DamageType, MonsterDef } from '../core/types';
import type { CreatureLookSpec } from './creatureLook';
import type { HornSpec, SpineSpec } from './creatureParts';
import { hashString, seededRandom } from './variation';

/**
 * Dragon variety, pure part: which colour family and age a dragon monster is (read from its id), the skin tones (chromatic dragons keep
 * a lighter belly and shaded scales, metallic ones get a metal tone the material library burnishes), the proportions that grow with age
 * (head to body, neck, wing span, chunkier), the horns, frill and crest the parts kit (src/render/creatureParts.ts) builds for the colour,
 * and the breath warning glow colour taken from the breath weapon's damage type. Everything is a table plus a seeded draw by creature id,
 * so a resumed floor shows the same dragon. `src/render/dragonLook.ts` applies the plan to a figure.
 */
export const DRAGON_TUNING = {
  /** Master off switch (skin, parts, proportions, glow). */
  enabled: true,
  skin: true,
  parts: true,
  proportions: true,
  /** Throat and chest glow in the breath's colour. */
  glow: true,
  /** How far the model's colour is replaced by the family tone. */
  skinAmount: 0.9,
  /** Glow strength at idle (breath spent or not ready) and the extra pulse while the breath is ready. */
  glowIdle: 0.08,
  glowPulse: 0.36,
};

export type DragonColour = 'red' | 'blue' | 'green' | 'black' | 'white' | 'gold' | 'silver' | 'bronze' | 'brass' | 'copper';
export type DragonAge = 'wyrmling' | 'young' | 'adult' | 'ancient';
export const CHROMATIC: readonly DragonColour[] = ['red', 'blue', 'green', 'black', 'white'];
export const METALLIC: readonly DragonColour[] = ['gold', 'silver', 'bronze', 'brass', 'copper'];
export const AGES: readonly DragonAge[] = ['wyrmling', 'young', 'adult', 'ancient'];

const COLOURS = [...CHROMATIC, ...METALLIC].join('|');
const ID_RE = new RegExp(`^(?:(young|adult|ancient)_)?(${COLOURS})_dragon(_wyrmling)?$`);

/** The colour family and age of a dragon monster id (`young_red_dragon`, `white_dragon_wyrmling`); null for kobolds, wyverns, half-dragons and the rest. */
export function dragonKind(defId: string): { colour: DragonColour; age: DragonAge } | null {
  const m = ID_RE.exec(defId);
  if (!m) return null;
  return { colour: m[2] as DragonColour, age: m[3] ? 'wyrmling' : ((m[1] as DragonAge | undefined) ?? 'wyrmling') };
}

// ---- palettes ---------------------------------------------------------------------------------------------------------

interface Range {
  h: readonly [number, number];
  s: readonly [number, number];
  l: readonly [number, number];
}

export interface Palette {
  /** Back and flanks. */
  back: Range;
  /** Belly and wing membranes: lighter, and a touch warmer or paler than the back. */
  belly: Range;
  /** Metals: the material recipe's tarnish and bright fleck colours. */
  tarnish?: number;
  fleck?: number;
}

export const PALETTE: Record<DragonColour, Palette> = {
  red: { back: { h: [0.0, 0.02], s: [0.72, 0.84], l: [0.3, 0.36] }, belly: { h: [0.07, 0.1], s: [0.6, 0.75], l: [0.5, 0.58] } },
  blue: { back: { h: [0.575, 0.6], s: [0.62, 0.78], l: [0.32, 0.4] }, belly: { h: [0.54, 0.57], s: [0.45, 0.6], l: [0.56, 0.66] } },
  green: { back: { h: [0.3, 0.35], s: [0.5, 0.64], l: [0.24, 0.3] }, belly: { h: [0.2, 0.25], s: [0.45, 0.58], l: [0.46, 0.55] } },
  black: { back: { h: [0.7, 0.8], s: [0.1, 0.22], l: [0.1, 0.15] }, belly: { h: [0.55, 0.62], s: [0.1, 0.2], l: [0.28, 0.34] } },
  white: { back: { h: [0.52, 0.56], s: [0.12, 0.24], l: [0.76, 0.82] }, belly: { h: [0.55, 0.6], s: [0.3, 0.45], l: [0.84, 0.9] } },
  gold: { back: { h: [0.115, 0.13], s: [0.78, 0.88], l: [0.5, 0.56] }, belly: { h: [0.12, 0.14], s: [0.6, 0.72], l: [0.68, 0.76] }, tarnish: 0x8a5c14, fleck: 0xfff0a8 },
  silver: { back: { h: [0.58, 0.62], s: [0.05, 0.1], l: [0.7, 0.78] }, belly: { h: [0.58, 0.62], s: [0.06, 0.12], l: [0.86, 0.92] }, tarnish: 0x5a6676, fleck: 0xffffff },
  bronze: { back: { h: [0.085, 0.1], s: [0.5, 0.6], l: [0.3, 0.36] }, belly: { h: [0.09, 0.11], s: [0.4, 0.52], l: [0.5, 0.58] }, tarnish: 0x3a7a62, fleck: 0xffd890 },
  brass: { back: { h: [0.14, 0.155], s: [0.5, 0.6], l: [0.5, 0.56] }, belly: { h: [0.14, 0.16], s: [0.42, 0.55], l: [0.68, 0.76] }, tarnish: 0x6a5a20, fleck: 0xfff4b0 },
  copper: { back: { h: [0.03, 0.045], s: [0.68, 0.78], l: [0.42, 0.48] }, belly: { h: [0.05, 0.07], s: [0.55, 0.68], l: [0.6, 0.68] }, tarnish: 0x3f8f78, fleck: 0xffc8a0 },
};

/** Material library sheen (the gilded recipe) for metallic dragons: the metal colour, polish and how much of the scale colour it repaints. */
export const METAL_SHEEN: Partial<Record<DragonColour, { rough: number; metal: number; sheen: number }>> = {
  gold: { rough: 0.26, metal: 0.4, sheen: 0.55 },
  silver: { rough: 0.22, metal: 0.42, sheen: 0.62 },
  bronze: { rough: 0.38, metal: 0.36, sheen: 0.38 },
  brass: { rough: 0.3, metal: 0.38, sheen: 0.46 },
  copper: { rough: 0.32, metal: 0.38, sheen: 0.42 },
};

// ---- shape by age -----------------------------------------------------------------------------------------------------

export interface AgeShape {
  /** Whole-figure width and height on top of the visual's own scale. */
  width: number;
  height: number;
  /** Head bone scale (a wyrmling's head is big for its body), neck bone scale (the head rides on it), wing bone scale. */
  head: number;
  neck: number;
  wing: number;
  /** Horn, spine and frill size, and how weathered the horns are (chipped share). */
  parts: number;
  chip: number;
}

export const AGE_SHAPE: Record<DragonAge, AgeShape> = {
  wyrmling: { width: 0.92, height: 0.9, head: 1.22, neck: 0.88, wing: 0.72, parts: 0.62, chip: 0 },
  young: { width: 1.0, height: 1.0, head: 1.06, neck: 1.0, wing: 0.95, parts: 0.85, chip: 0 },
  adult: { width: 1.1, height: 1.05, head: 0.98, neck: 1.1, wing: 1.2, parts: 1.0, chip: 0.1 },
  ancient: { width: 1.24, height: 1.1, head: 0.94, neck: 1.2, wing: 1.42, parts: 1.3, chip: 0.35 },
};

// ---- parts by colour --------------------------------------------------------------------------------------------------

export interface DragonParts {
  /** Horn pair or set on the head; `nose` tilts a single horn forward onto the snout. */
  horns: Partial<HornSpec>;
  nose?: boolean;
  /** Spines fanned out behind each cheek. */
  frill?: { count: number; length: number; spread: number };
  /** A crest of spines down the back. */
  crest?: { count: number; length: number; rowLength: number };
  /** Horn colour (otherwise a bone tone from the family). */
  hornColor: number;
  tipColor: number;
}

/** One distinct horn / frill / crest design per colour family, original shapes. */
export const PARTS: Record<DragonColour, DragonParts> = {
  red: { horns: { count: 2, length: 0.17, thickness: 0.017, curl: 0.12, sweep: 0.78, spread: 0.3, ridges: 0.5 }, crest: { count: 7, length: 0.09, rowLength: 0.34 }, hornColor: 0x3a2820, tipColor: 0xc8b08a },
  blue: { horns: { count: 1, length: 0.15, thickness: 0.02, curl: 0.1, sweep: 0.2, spread: 0, ridges: 0.2 }, nose: true, frill: { count: 4, length: 0.1, spread: 0.9 }, hornColor: 0x28303c, tipColor: 0xc8d8e8 },
  green: { horns: { count: 2, length: 0.09, thickness: 0.014, curl: 0.2, sweep: 0.4, spread: 0.55, ridges: 0.3 }, frill: { count: 6, length: 0.14, spread: 1.1 }, crest: { count: 5, length: 0.06, rowLength: 0.26 }, hornColor: 0x2c3420, tipColor: 0xb8c890 },
  black: { horns: { count: 2, length: 0.15, thickness: 0.02, curl: 0.7, sweep: 0.2, spread: 0.45, ridges: 0.5 }, hornColor: 0x1c1a20, tipColor: 0x8a8890 },
  white: { horns: { count: 4, length: 0.12, thickness: 0.014, curl: 0, sweep: 0.08, spread: 0.3, ridges: 0.1 }, crest: { count: 6, length: 0.07, rowLength: 0.3 }, hornColor: 0xb8d0e0, tipColor: 0xffffff },
  gold: { horns: { count: 4, length: 0.19, thickness: 0.013, curl: 0.3, sweep: 0.62, spread: 0.65, ridges: 0.6 }, hornColor: 0x8a6a28, tipColor: 0xfff0b0 },
  silver: { horns: { count: 1, length: 0.17, thickness: 0.018, curl: 0.05, sweep: 0.3, spread: 0, ridges: 0.1 }, nose: true, crest: { count: 8, length: 0.05, rowLength: 0.36 }, hornColor: 0x707888, tipColor: 0xf0f4ff },
  bronze: { horns: { count: 2, length: 0.13, thickness: 0.024, curl: 0.72, sweep: 0.1, spread: 0.7, ridges: 0.6 }, frill: { count: 3, length: 0.12, spread: 1.3 }, hornColor: 0x4a3418, tipColor: 0xd8b878 },
  brass: { horns: { count: 2, length: 0.06, thickness: 0.014, curl: 0.1, sweep: 0.5, spread: 0.4, ridges: 0.2 }, crest: { count: 10, length: 0.1, rowLength: 0.44 }, hornColor: 0x5a4418, tipColor: 0xe8d080 },
  copper: { horns: { count: 2, length: 0.15, thickness: 0.02, curl: 0.5, sweep: 0.15, spread: 0.95, ridges: 0.35 }, frill: { count: 4, length: 0.1, spread: 1.0 }, hornColor: 0x4a2a1a, tipColor: 0xd89870 },
};

// ---- breath colours ---------------------------------------------------------------------------------------------------

/** Glow colour per damage type of the breath weapon. */
export const BREATH_GLOW: Partial<Record<DamageType, number>> = {
  fire: 0xff7424,
  cold: 0x9ee4ff,
  lightning: 0x8cc8ff,
  acid: 0xa6e43c,
  poison: 0xc4e03a,
};

const FALLBACK_GLOW: Record<DragonColour, number> = {
  red: 0xff7424,
  blue: 0x8cc8ff,
  green: 0xc4e03a,
  black: 0xa6e43c,
  white: 0x9ee4ff,
  gold: 0xffa030,
  silver: 0x9ee4ff,
  bronze: 0x8cc8ff,
  brass: 0xffa030,
  copper: 0xa6e43c,
};

/** The colour of a dragon's breath glow: its first damaging recharge action's damage type, else its family's. */
export function breathColour(def: Pick<MonsterDef, 'actions'> | undefined, colour: DragonColour): number {
  for (const a of def?.actions ?? []) {
    if (a.recharge === undefined || !a.damage?.length) continue;
    const c = BREATH_GLOW[a.damage[0]!.type];
    if (c !== undefined) return c;
  }
  return FALLBACK_GLOW[colour];
}

// ---- the plan ---------------------------------------------------------------------------------------------------------

export interface DragonPlan {
  colour: DragonColour;
  age: DragonAge;
  metallic: boolean;
  /** Scale tones: back and belly, and the shader's scale relief. */
  skin?: NonNullable<CreatureLookSpec['skin']>;
  /** Belly and wing membrane tone (the model's secondary material). */
  belly?: NonNullable<CreatureLookSpec['skin']>;
  /** Metal sheen for metallic dragons: the colour (hex) the material recipe repaints with. */
  metal?: { base: number; tarnish: number; fleck: number; rough: number; metal: number; sheen: number };
  /** Breath glow colour. */
  breath: number;
  horns?: HornSpec;
  nose?: boolean;
  frill?: { count: number; length: number; spread: number };
  crest?: SpineSpec;
  /** Proportions: whole-figure width and height multipliers, and the head, neck and wing bone scales. */
  shape: { width: number; height: number; head: number; neck: number; wing: number };
}

const pick = (p: Range, r: () => number, centre: boolean): Color => {
  const f = (a: readonly [number, number]): number => (centre ? (a[0] + a[1]) / 2 : a[0] + (a[1] - a[0]) * r());
  return new Color().setHSL(f(p.h), f(p.s), f(p.l), SRGBColorSpace);
};

/** The plan for a creature, or null when it is not one of the ten colours of dragon (or the whole thing is off). Pure and seeded by id. */
export function dragonPlanFor(def: Pick<MonsterDef, 'id' | 'type' | 'actions'> | undefined, id: string, unique: boolean, tuning = DRAGON_TUNING): DragonPlan | null {
  if (!tuning.enabled || !def || def.type !== 'dragon') return null;
  const kind = dragonKind(def.id);
  if (!kind) return null;
  const { colour, age } = kind;
  const r = seededRandom(hashString(`dragon:${id}`));
  const pal = PALETTE[colour];
  const metallic = pal.tarnish !== undefined;
  const A = AGE_SHAPE[age];
  const plan: DragonPlan = { colour, age, metallic, breath: breathColour(def, colour), shape: { width: 1, height: 1, head: 1, neck: 1, wing: 1 } };

  if (tuning.skin) {
    // Named and boss dragons sit on the middle of the family's range; the rest wander inside it (a few degrees of hue, a little brightness).
    const back = pick(pal.back, r, unique);
    const belly = pick(pal.belly, r, unique);
    const scales = { scale: 36 + r() * 14, amount: metallic ? 0.1 : 0.15 };
    plan.skin = { a: back.getHex(), amount: tuning.skinAmount, scales };
    plan.belly = { a: belly.getHex(), amount: tuning.skinAmount, scales: { ...scales, amount: scales.amount * 0.6 } };
    if (metallic) {
      const m = METAL_SHEEN[colour]!;
      plan.metal = { base: back.clone().multiplyScalar(0.72).getHex(), tarnish: pal.tarnish!, fleck: pal.fleck!, ...m };
    }
  }

  if (tuning.parts) {
    const P = PARTS[colour];
    const k = A.parts * (0.92 + r() * 0.16);
    const horns: HornSpec = {
      count: 2,
      length: 0.11,
      thickness: 0.011,
      curl: 0.3,
      sweep: 0.3,
      spread: 0.4,
      ridges: 0.3,
      style: A.chip > 0.2 ? 'demon' : 'devil',
      chip: A.chip,
      color: P.hornColor,
      tipColor: P.tipColor,
      ...P.horns,
    } as HornSpec;
    horns.length *= k;
    horns.thickness *= 0.7 + 0.3 * k;
    horns.curl = Math.min(1, Math.max(0, horns.curl + (r() - 0.5) * 0.12));
    horns.sweep = Math.min(1, Math.max(0, horns.sweep + (r() - 0.5) * 0.12));
    plan.horns = horns;
    plan.nose = P.nose;
    if (P.frill) plan.frill = { count: Math.max(2, Math.round(P.frill.count * (0.7 + 0.3 * k))), length: P.frill.length * k, spread: P.frill.spread };
    if (P.crest) {
      plan.crest = {
        count: Math.max(3, Math.round(P.crest.count * (0.6 + 0.4 * k))),
        length: P.crest.length * k,
        thickness: 0.011 * (0.7 + 0.3 * k),
        rowLength: P.crest.rowLength * (0.8 + 0.2 * k),
        dir: [0, 0.55, -1],
        color: P.hornColor,
        tipColor: P.tipColor,
      };
    }
  }

  if (tuning.proportions) {
    const j = (v: number, s: number): number => v * (1 + (r() - 0.5) * s);
    plan.shape = { width: j(A.width, 0.06), height: j(A.height, 0.05), head: j(A.head, 0.08), neck: j(A.neck, 0.08), wing: j(A.wing, 0.1) };
  }
  return plan;
}

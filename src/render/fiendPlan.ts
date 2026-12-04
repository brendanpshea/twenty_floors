import { Color, SRGBColorSpace } from 'three';
import type { MonsterDef } from '../core/types';
import type { CreatureLookSpec } from './creatureLook';
import type { BeardSpec, HornSpec, SpineSpec, TailSpec, WingSpec } from './creatureParts';
import { hashString, seededRandom } from './variation';

/**
 * Fiend variety, pure part: which family a fiend belongs to, its skin tones (devils crimson and black with a lighter belly, demons mottled in
 * two tones, the rest keep their own), its glowing brand (abstract strokes composed from lines, arcs, dots and chevrons, one stroke style
 * per family), and the horns, wings and tail the parts kit (src/render/creatureParts.ts) builds for it. Everything is a table plus a seeded
 * draw by creature id, so a resumed floor shows the same fiend. `src/render/fiendLook.ts` applies the plan to a figure.
 */
export const FIEND_TUNING = {
  /** Master off switch (skin, brands, parts, proportions). */
  enabled: true,
  skin: true,
  /** How far the model's colour is replaced by the family tone. */
  skinAmount: 0.82,
  brand: true,
  /** Glow strength of the brand. */
  brandStrength: 1.25,
  parts: true,
  /** Proportions (width/height/head scale) of the monsters that share the imp model. */
  proportions: true,
  /** Tiers that animate wing flap and tail sway (otherwise the parts hold the pose). */
  animTiers: { low: false, medium: true, high: true } as Record<'low' | 'medium' | 'high', boolean>,
};

export type FiendFamily = 'devil' | 'demon' | 'yugoloth' | 'hound' | 'own';
export type BrandStyle = 'ruled' | 'flowing' | 'sparse';

// ---- brand strokes ----------------------------------------------------------------------------------------------------

/** The only primitives a brand is composed from: no letters, symbols or closed star shapes. */
export const BRAND_PRIMITIVES = ['line', 'arc', 'dot', 'chevron'] as const;
export type StrokeKind = (typeof BRAND_PRIMITIVES)[number];
export interface Stroke {
  kind: StrokeKind;
  /** line: a to b. arc: centre (a), radius r from angle a0 to a1. dot: at a. chevron: tip at a, opening towards `dir`. */
  ax: number;
  ay: number;
  bx?: number;
  by?: number;
  r?: number;
  a0?: number;
  a1?: number;
  dir?: number;
  size?: number;
}

/** Segments the shader draws at most (arc 3, chevron 2, line and dot 1). */
export const BRAND_SEGMENTS = 12;

export function strokeSegments(s: Stroke): number[] {
  switch (s.kind) {
    case 'line':
      return [s.ax, s.ay, s.bx!, s.by!];
    case 'dot':
      return [s.ax - 0.03, s.ay, s.ax + 0.03, s.ay];
    case 'arc': {
      const out: number[] = [];
      const n = 3;
      for (let i = 0; i < n; i++) {
        const t0 = s.a0! + ((s.a1! - s.a0!) * i) / n;
        const t1 = s.a0! + ((s.a1! - s.a0!) * (i + 1)) / n;
        out.push(s.ax + Math.cos(t0) * s.r!, s.ay + Math.sin(t0) * s.r!, s.ax + Math.cos(t1) * s.r!, s.ay + Math.sin(t1) * s.r!);
      }
      return out;
    }
    case 'chevron': {
      const k = s.size!;
      const a = s.dir!;
      return [s.ax + Math.cos(a + 0.75) * k, s.ay + Math.sin(a + 0.75) * k, s.ax, s.ay, s.ax, s.ay, s.ax + Math.cos(a - 0.75) * k, s.ay + Math.sin(a - 0.75) * k];
    }
  }
}

const segCount = (s: Stroke): number => (s.kind === 'arc' ? 3 : s.kind === 'chevron' ? 2 : 1);

/**
 * A brand in a -1..1 cell. 'ruled' (devils): an upright spine, ruled bars and stacked chevrons, all straight and orderly. 'flowing' (demons):
 * nested arcs and scattered dots with a loose line. 'sparse': a few of each. The family shares the style; the draw changes the numbers.
 */
export function composeBrand(style: BrandStyle, seed: string): { strokes: Stroke[]; segs: number[] } {
  // Rejection: a draw whose strokes cross each other (which reads as a letter or a loop) is thrown away and redrawn.
  for (let attempt = 0; attempt < 12; attempt++) {
    const out = drawBrand(style, attempt === 0 ? seed : `${seed}#${attempt}`);
    if (!crosses(out.strokes)) return out;
  }
  return drawBrand(style, `${seed}#fallback`);
}

function drawBrand(style: BrandStyle, seed: string): { strokes: Stroke[]; segs: number[] } {
  const r = seededRandom(hashString(`brand:${seed}`));
  const rr = (a: number, b: number): number => a + (b - a) * r();
  const strokes: Stroke[] = [];
  if (style === 'ruled') {
    // Short upright ruled marks in a column, stacked chevrons below, an odd dot.
    const marks = 2 + Math.floor(r() * 2);
    let y = rr(0.6, 0.85);
    for (let i = 0; i < marks; i++) {
      const l = rr(0.2, 0.4);
      const x = rr(-0.25, 0.25);
      strokes.push({ kind: 'line', ax: x, ay: y, bx: x + rr(-0.05, 0.05), by: y - l });
      y -= l + rr(0.12, 0.2);
    }
    const chev = 1 + Math.floor(r() * 2);
    for (let i = 0; i < chev; i++) {
      strokes.push({ kind: 'chevron', ax: rr(-0.1, 0.1), ay: y - 0.1 - i * 0.3, dir: Math.PI / 2, size: rr(0.25, 0.4) });
    }
    if (r() < 0.5) strokes.push({ kind: 'dot', ax: rr(0.45, 0.7) * (r() < 0.5 ? -1 : 1), ay: rr(-0.3, 0.6) });
  } else if (style === 'flowing') {
    // Open arcs (never a full circle) side by side and scattered dots.
    const arcs = 1 + Math.floor(r() * 2);
    for (let i = 0; i < arcs; i++) {
      const a0 = rr(0, Math.PI * 2);
      strokes.push({ kind: 'arc', ax: (i === 0 ? -1 : 1) * rr(0.2, 0.35), ay: rr(-0.4, 0.4), r: rr(0.3, 0.5), a0, a1: a0 + rr(1.5, 3.0) });
    }
    const dots = 3 + Math.floor(r() * 3);
    for (let i = 0; i < dots; i++) strokes.push({ kind: 'dot', ax: rr(-0.8, 0.8), ay: rr(-0.8, 0.8) });
  } else {
    strokes.push({ kind: 'arc', ax: 0, ay: rr(-0.2, 0.2), r: rr(0.4, 0.6), a0: rr(0, 6), a1: rr(7, 8.5) });
    strokes.push({ kind: 'chevron', ax: rr(-0.3, 0.3), ay: rr(-0.8, -0.5), dir: rr(0, 6.28), size: rr(0.25, 0.4) });
    strokes.push({ kind: 'dot', ax: rr(-0.5, 0.5), ay: rr(-0.9, -0.6) });
  }
  const kept: Stroke[] = [];
  let used = 0;
  for (const s of strokes) {
    if (used + segCount(s) > BRAND_SEGMENTS) continue;
    kept.push(s);
    used += segCount(s);
  }
  return { strokes: kept, segs: kept.flatMap(strokeSegments) };
}

type Seg = [number, number, number, number];
const segsOf = (s: Stroke): Seg[] => {
  const f = strokeSegments(s);
  const out: Seg[] = [];
  for (let i = 0; i < f.length; i += 4) out.push([f[i]!, f[i + 1]!, f[i + 2]!, f[i + 3]!]);
  return out;
};
const side = (ax: number, ay: number, bx: number, by: number, px: number, py: number): number => (bx - ax) * (py - ay) - (by - ay) * (px - ax);
/** Whether two segments properly cross, or come within `gap` of each other (a stroke close to another reads as one shape). */
export function segmentsTouch(p: Seg, q: Seg, gap = 0.12): boolean {
  const d1 = side(p[0], p[1], p[2], p[3], q[0], q[1]);
  const d2 = side(p[0], p[1], p[2], p[3], q[2], q[3]);
  const d3 = side(q[0], q[1], q[2], q[3], p[0], p[1]);
  const d4 = side(q[0], q[1], q[2], q[3], p[2], p[3]);
  if (d1 * d2 < 0 && d3 * d4 < 0) return true;
  const dist = (s: Seg, x: number, y: number): number => {
    const dx = s[2] - s[0];
    const dy = s[3] - s[1];
    const t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - (s[0] + dx * t), y - (s[1] + dy * t));
  };
  return Math.min(dist(p, q[0], q[1]), dist(p, q[2], q[3]), dist(q, p[0], p[1]), dist(q, p[2], p[3])) < gap * 0.5;
}
/** Whether any two different strokes cross or touch (a chevron's two legs share a tip by design). */
export function crosses(strokes: Stroke[]): boolean {
  for (let i = 0; i < strokes.length; i++) {
    for (let j = i + 1; j < strokes.length; j++) {
      for (const p of segsOf(strokes[i]!)) for (const q of segsOf(strokes[j]!)) if (segmentsTouch(p, q)) return true;
    }
  }
  return false;
}

// ---- families, palettes ------------------------------------------------------------------------------------------------

interface Hsl {
  h: number;
  s: number;
  l: number;
}
type Range = readonly [number, number];
interface TonePool {
  h: Range;
  s: Range;
  l: Range;
}

/** Devils: reds and blacks; the underside is the same hue, lighter and warmer. */
export const DEVIL_TONES: Record<string, TonePool> = {
  crimson: { h: [0.985, 1.01], s: [0.6, 0.8], l: [0.13, 0.2] },
  blackRed: { h: [0.97, 1.0], s: [0.45, 0.6], l: [0.05, 0.09] },
  brick: { h: [0.04, 0.06], s: [0.6, 0.75], l: [0.22, 0.29] },
  umber: { h: [0.06, 0.09], s: [0.3, 0.4], l: [0.07, 0.1] },
  slate: { h: [0.58, 0.62], s: [0.08, 0.13], l: [0.26, 0.33] },
  blackCrimson: { h: [0.985, 1.0], s: [0.65, 0.8], l: [0.05, 0.08] },
  wine: { h: [0.93, 0.96], s: [0.45, 0.6], l: [0.11, 0.16] },
};

/** Demons: pairs of tones blended by noise. */
export const DEMON_PAIRS: { a: TonePool; b: TonePool }[] = [
  { a: { h: [0.2, 0.26], s: [0.4, 0.55], l: [0.22, 0.3] }, b: { h: [0.76, 0.8], s: [0.3, 0.45], l: [0.18, 0.26] } },
  { a: { h: [0.08, 0.11], s: [0.5, 0.65], l: [0.3, 0.38] }, b: { h: [0.0, 0.02], s: [0.55, 0.7], l: [0.2, 0.26] } },
  { a: { h: [0.46, 0.52], s: [0.35, 0.5], l: [0.2, 0.28] }, b: { h: [0.84, 0.88], s: [0.3, 0.42], l: [0.2, 0.26] } },
  { a: { h: [0.56, 0.6], s: [0.2, 0.3], l: [0.28, 0.36] }, b: { h: [0.97, 1.0], s: [0.4, 0.5], l: [0.2, 0.26] } },
  { a: { h: [0.15, 0.19], s: [0.45, 0.55], l: [0.28, 0.36] }, b: { h: [0.06, 0.09], s: [0.4, 0.5], l: [0.14, 0.2] } },
];

/** Yugoloths and other neutral fiends: greys and dull greens. */
/** Balor: charcoal mottled with a dark brown-black. */
export const CHARCOAL_PAIR: { a: TonePool; b: TonePool } = { a: { h: [0.04, 0.07], s: [0.08, 0.14], l: [0.05, 0.08] }, b: { h: [0.02, 0.05], s: [0.3, 0.4], l: [0.08, 0.12] } };

export const NEUTRAL_TONES: TonePool[] = [
  { h: [0.3, 0.38], s: [0.12, 0.22], l: [0.24, 0.32] },
  { h: [0.55, 0.62], s: [0.05, 0.12], l: [0.26, 0.34] },
];

const BRAND_COLOURS = {
  devil: [0xff7a20, 0xff8a2a, 0xff6a18],
  demon: [0x9dff3c, 0xb056ff, 0x7cff6a, 0xc060ff],
  neutral: [0xe8d06a, 0x8ae0ff],
};

function pick(pool: TonePool, r: () => number): Color {
  const [h0, h1] = pool.h;
  const h = (h0 + (h1 - h0) * r() + 1) % 1;
  return new Color().setHSL(h, pool.s[0] + (pool.s[1] - pool.s[0]) * r(), pool.l[0] + (pool.l[1] - pool.l[0]) * r(), SRGBColorSpace);
}

const lighter = (c: Color, dl: number): Color => {
  const hsl: Hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl, SRGBColorSpace);
  return new Color().setHSL((hsl.h + 0.015) % 1, Math.min(1, hsl.s * 0.9), Math.min(0.75, hsl.l + dl), SRGBColorSpace);
};

// ---- per-monster table -------------------------------------------------------------------------------------------------

export interface PartPlan<T> {
  /** Overrides on the family's defaults. */
  spec?: Partial<T>;
}

export interface FiendEntry {
  family: FiendFamily;
  /** Devil tone pools to draw from (names in DEVIL_TONES); default all. */
  tones?: string[];
  /** Draw the skin from these pools instead of the family's (a: primary, b: second tone for the mottle). */
  pool?: { a: TonePool; b?: TonePool };
  /** Glowing ember veins in the skin. */
  cracks?: { color: number; strength: number; scale: number };
  /** Rim light colour (replaces the generic red fiend rim). */
  rim?: number;
  /** Horn colour override (gold, bone), a beard, and spines on the back and arms. */
  hornColor?: number;
  beard?: Partial<BeardSpec>;
  spines?: { back?: Partial<SpineSpec>; arms?: Partial<SpineSpec> };
  /** Keep the model's own colours (an ice devil's blue, an incubus' skin). */
  keepSkin?: boolean;
  /** Brand style and colour override; `none` draws no brand. */
  brand?: BrandStyle | 'none';
  brandColor?: number;
  /** Brand centre height as a fraction of the body, and size. */
  brandY?: number;
  brandSize?: number;
  /** Echo the brand on both arms at this lateral distance (figure heights). */
  armX?: number;
  /** Generated parts. A baked model piece named in `hide` is hidden first (F_Horns, Dragon_Wings). */
  horns?: Partial<HornSpec>;
  wings?: Partial<WingSpec>;
  tail?: Partial<TailSpec>;
  hide?: ('horns' | 'wings')[];
  /** Attachment offsets (figure heights): horns above the head bone, wings behind the chest bone, tail behind the hips bone. */
  hornAt?: { y?: number; z?: number };
  beardAt?: { y?: number; z?: number };
  wingAt?: { y?: number; z?: number };
  tailAt?: { y?: number; z?: number };
  /** Proportions on top of the visual's own scale: width and height of the whole figure, the head bone's scale. */
  width?: [number, number];
  height?: [number, number];
  head?: [number, number];
  /** Eye glow colour. */
  eye?: number;
}

const D = 'devil' as const;
const M = 'demon' as const;

/**
 * Every fiend monster has an entry (the data test checks). The five on the shared imp model (imp, bearded, barbed, horned, balor) differ in
 * proportions, palette, tail, crown horns and wings so they read as five creatures at game zoom.
 */
export const FIEND_TABLE: Record<string, FiendEntry> = {
  // --- the imp model: baked horns and small wings stay; the plan adds a tail, crown horns, bigger wings and proportions.
  imp: { family: D, tones: ['brick'], tail: { tip: 'spade', length: 0.3, thickness: 0.016 }, width: [0.9, 0.96], height: [0.92, 1.0], head: [1.15, 1.3], brandY: 0.56, brandSize: 0.17 },
  // Bearded: stocky and wide, dark umber, a beard of tendrils, a plain whip tail.
  bearded_devil: { family: D, pool: { a: DEVIL_TONES.umber! }, rim: 0xffb060, beard: { strands: 9, length: 0.3, thickness: 0.035, color: 0x3a2412, tipColor: 0x9a7a48 }, beardAt: { y: 0.02, z: 0.19 }, tail: { tip: 'plain', length: 0.42, thickness: 0.016, curl: 0.2 }, brandColor: 0xffc860, width: [1.3, 1.4], height: [0.8, 0.86], head: [0.85, 0.95], brandY: 0.55, brandSize: 0.17 },
  // Barbed: lean and tall, ash-grey slate, spines down the back and arms, a barbed tail.
  barbed_devil: { family: D, pool: { a: DEVIL_TONES.slate! }, rim: 0xb8d8ff, brandColor: 0xa0e4ff, spines: { back: { count: 6, length: 0.16, thickness: 0.03, rowLength: 0.32 }, arms: { count: 5, length: 0.12, thickness: 0.024, rowLength: 0.2 } }, tail: { tip: 'barb', length: 0.4, thickness: 0.017, curl: 0.5 }, width: [0.8, 0.86], height: [1.22, 1.32], head: [0.85, 0.95], brandY: 0.55, brandSize: 0.16 },
  // Horned: black-crimson, tall and broad, big forward gold horns, wide bat wings.
  horned_devil: { family: D, pool: { a: DEVIL_TONES.blackCrimson! }, rim: 0xff4020, hornColor: 0xb08838, brandColor: 0xffc030, tail: { tip: 'barb', length: 0.38, thickness: 0.02, curl: 0.35 }, horns: { count: 2, length: 0.3, curl: 0.35, ridges: 0.9, sweep: -0.45, spread: 0.55, thickness: 0.02 }, hornAt: { y: 0.15, z: 0.03 }, wings: { span: 0.52, fingers: 5, style: 'bat', scallop: 0.3, lift: 0.7, membrane: 0x6a1018, bone: 0x1a0a0c }, wingAt: { y: 0.08, z: -0.05 }, width: [1.08, 1.16], height: [1.12, 1.2], head: [0.8, 0.9], brandSize: 0.17, brandY: 0.55, armX: 0.2 },
  // Balor: huge charcoal-black with ember cracks, a fiery rim, dark ragged wings edged in ember.
  balor: { family: M, pool: CHARCOAL_PAIR, cracks: { color: 0xff6a18, strength: 1.2, scale: 6 }, rim: 0xff5a10, brandColor: 0xff7a20, tail: { tip: 'fork', length: 0.4, thickness: 0.02, curl: 0.6, wiggle: 1 }, horns: { count: 3, length: 0.3, curl: 0.5, style: 'demon', chip: 0.45, spread: 0.7, thickness: 0.02 }, hornAt: { y: 0.15, z: 0.01 }, hornColor: 0x2a2220, wings: { span: 0.34, fingers: 5, style: 'ragged', scallop: 0.9, lift: 0.8, membrane: 0x1c1210, bone: 0x120c0a, edge: 0xff5a14 }, wingAt: { y: 0.08, z: -0.06 }, width: [1.2, 1.3], height: [1.35, 1.5], head: [0.75, 0.85], brandY: 0.55, brandSize: 0.18, armX: 0.2 },
  // --- devils on their own models.
  chain_devil: { family: D, hide: ['horns'], horns: { count: 4, length: 0.12, curl: 0.5, ridges: 0.7 }, tail: { tip: 'barb', length: 0.35 }, brandY: 0.5 },
  bone_devil: { family: D, hide: ['horns', 'wings'], horns: { count: 2, length: 0.15, curl: 0.15, ridges: 1, sweep: 0.55, style: 'devil' }, wings: { span: 0.32, fingers: 4, style: 'ragged', scallop: 0.7 }, tail: { tip: 'barb', length: 0.5, thickness: 0.018 }, brandY: 0.5 },
  ice_devil: { family: D, keepSkin: true, brandColor: 0x7ad8ff, brand: 'ruled', horns: undefined, brandY: 0.5 },
  pit_fiend: { family: D, hide: ['wings'], wings: { span: 0.62, fingers: 5, style: 'bat', scallop: 0.3, lift: 0.7 }, tail: { tip: 'barb', length: 0.38, thickness: 0.02 }, brandY: 0.55, armX: 0.16 },
  erinyes: { family: D, hide: ['wings'], wings: { span: 0.42, fingers: 4, style: 'feathered', lift: 0.6 }, keepSkin: true, brandY: 0.5 },
  // --- demons.
  vrock: { family: M, tail: { tip: 'plain', length: 0.25, thickness: 0.012 }, brandY: 0.5 },
  hezrou: { family: M, horns: { count: 3, length: 0.07, curl: 0.1, style: 'demon', chip: 0.4, thickness: 0.016 }, hornAt: { y: 0.04, z: 0.04 }, brandY: 0.45, brandSize: 0.15 },
  glabrezu: { family: M, hide: ['horns', 'wings'], horns: { count: 4, length: 0.12, curl: 0.45, style: 'demon', chip: 0.5 }, brandY: 0.5 },
  nalfeshnee: { family: M, hide: ['horns', 'wings'], horns: { count: 3, length: 0.1, curl: 0.5, style: 'demon', chip: 0.4 }, wings: { span: 0.25, fingers: 3, style: 'ragged', scallop: 0.8 }, brandY: 0.5 },
  marilith: { family: M, horns: { count: 2, length: 0.07, curl: 0.8, style: 'demon', chip: 0.3 }, hornAt: { y: 0.03 }, tail: { tip: 'plain', length: 0.5, thickness: 0.02, curl: 0.4, wiggle: 1 }, brandY: 0.55 },
  // --- their own identity: no recolour or brand.
  incubus: { family: 'own', keepSkin: true, brand: 'none' },
  oni: { family: 'own', keepSkin: true, brand: 'none' },
  rakshasa: { family: 'own', keepSkin: true, brand: 'none' },
  night_hag: { family: 'own', keepSkin: true, brand: 'none' },
  lamia: { family: 'own', keepSkin: true, brand: 'none' },
  spirit_naga: { family: 'own', keepSkin: true, brand: 'none' },
  hell_hound: { family: 'hound', keepSkin: true, brand: 'none' },
};

export const familyOf = (defId: string): FiendFamily | undefined => FIEND_TABLE[defId]?.family;

// ---- defaults --------------------------------------------------------------------------------------------------------------

export const HORN_DEFAULT: HornSpec = { count: 2, length: 0.11, thickness: 0.011, curl: 0.3, sweep: 0.3, spread: 0.4, ridges: 0.3, style: 'devil', chip: 0, color: 0x2a1814, tipColor: 0x8a6a50 };
export const WING_DEFAULT: WingSpec = { span: 0.4, fingers: 4, style: 'bat', lift: 0.5, scallop: 0.4, bone: 0x2a1014, membrane: 0x6a1a22, flap: 0.22, fold: 0.35, speed: 1.6 };
export const TAIL_DEFAULT: TailSpec = { length: 0.35, thickness: 0.018, curl: 0.3, wiggle: 0.5, tip: 'plain', color: 0x5a1a1a, tipColor: 0x3a1010, sway: 0.03, speed: 1.8 };

export interface FiendPlan {
  family: FiendFamily;
  entry: FiendEntry;
  skin?: NonNullable<CreatureLookSpec['skin']>;
  brand?: { style: BrandStyle; color: number; strokes: Stroke[]; segs: number[]; phase: number; speed: number; cy: number; size: number; armX?: number };
  eye?: number;
  /** Full parts specs when the plan builds that part. */
  horns?: HornSpec;
  wings?: WingSpec;
  tail?: TailSpec;
  beard?: BeardSpec;
  spines?: { back?: SpineSpec; arms?: SpineSpec };
  /** Baked pieces to hide because a generated part replaces them. */
  hide: ('horns' | 'wings')[];
  /** Proportions: figure width and height multipliers and the head bone scale. */
  proportion: { width: number; height: number; head: number };
  /** Skin tones as colours, for the parts to match (membrane, tail). */
  tone?: { a: number; b?: number; under?: number };
}

const range = (r: [number, number] | undefined, u: () => number): number => (r ? r[0] + (r[1] - r[0]) * u() : 1);

/** The plan for a creature, or null when it is not a fiend with a table entry (or the whole thing is off). Pure and seeded by id. */
export function fiendPlanFor(def: Pick<MonsterDef, 'id' | 'type'> | undefined, id: string, unique: boolean, tuning = FIEND_TUNING): FiendPlan | null {
  if (!tuning.enabled || !def) return null;
  const entry = FIEND_TABLE[def.id];
  if (!entry) return null;
  const r = seededRandom(hashString(`fiend:${id}`));
  const plan: FiendPlan = { family: entry.family, entry, hide: [], proportion: { width: 1, height: 1, head: 1 } };

  // Skin.
  if (tuning.skin && !entry.keepSkin && entry.family !== 'own' && entry.family !== 'hound') {
    if (entry.pool) {
      const a = pick(entry.pool.a, r);
      const b = entry.pool.b ? pick(entry.pool.b, r) : undefined;
      plan.skin = { a: a.getHex(), b: b?.getHex(), under: !b && entry.family === 'devil' ? lighter(a, 0.1).getHex() : undefined, amount: Math.min(1, tuning.skinAmount + 0.1), mottle: b ? { scale: 3 + r() * 3, seed: r() * 40 } : undefined, cracks: entry.cracks };
      plan.tone = { a: plan.skin.a, b: plan.skin.b, under: plan.skin.under };
    } else if (entry.family === 'devil') {
      const names = entry.tones ?? Object.keys(DEVIL_TONES);
      // Bosses and named devils lean to the deep crimson; the rest draw from all four.
      const pool = DEVIL_TONES[unique ? 'crimson' : names[Math.floor(r() * names.length)]!]!;
      const a = pick(pool, r);
      plan.skin = { a: a.getHex(), under: lighter(a, 0.13).getHex(), amount: tuning.skinAmount };
      plan.tone = { a: plan.skin.a, under: plan.skin.under };
    } else if (entry.family === 'demon') {
      const pair = DEMON_PAIRS[Math.floor(r() * DEMON_PAIRS.length)]!;
      const a = pick(pair.a, r);
      const b = pick(pair.b, r);
      plan.skin = { a: a.getHex(), b: b.getHex(), amount: tuning.skinAmount, mottle: { scale: 3.5 + r() * 3, seed: r() * 40 } };
      plan.tone = { a: plan.skin.a, b: plan.skin.b };
    } else {
      const a = pick(NEUTRAL_TONES[Math.floor(r() * NEUTRAL_TONES.length)]!, r);
      plan.skin = { a: a.getHex(), amount: tuning.skinAmount * 0.8 };
      plan.tone = { a: plan.skin.a };
    }
  }
  // Brand.
  const style: BrandStyle | undefined = entry.brand === 'none' ? undefined : entry.brand ?? (entry.family === 'devil' ? 'ruled' : entry.family === 'demon' ? 'flowing' : entry.family === 'yugoloth' ? 'sparse' : undefined);
  if (tuning.brand && style) {
    const colours = entry.family === 'demon' ? BRAND_COLOURS.demon : entry.family === 'devil' ? BRAND_COLOURS.devil : BRAND_COLOURS.neutral;
    const color = entry.brandColor ?? colours[Math.floor(r() * colours.length)]!;
    const { strokes, segs } = composeBrand(style, id);
    plan.brand = { style, color, strokes, segs, phase: r() * 6.28, speed: 0.7 + r() * 0.7, cy: entry.brandY ?? 0.5, size: (entry.brandSize ?? 0.16) * (0.9 + r() * 0.2), armX: entry.armX };
  }
  plan.eye = entry.eye ?? (entry.family === 'demon' ? (plan.brand?.color ?? 0x9dff3c) : entry.family === 'devil' ? 0xffa030 : undefined);
  // Parts.
  if (tuning.parts) {
    const jit = (v: number, k: number): number => v * (1 + (r() - 0.5) * k);
    if (entry.horns) {
      const spec = { ...HORN_DEFAULT, style: entry.family === 'demon' ? ('demon' as const) : ('devil' as const), ...entry.horns };
      spec.length = jit(spec.length, 0.25);
      spec.curl = Math.min(1, Math.max(0, spec.curl + (r() - 0.5) * 0.25));
      plan.horns = spec;
    }
    if (entry.wings) {
      const spec = { ...WING_DEFAULT, ...entry.wings };
      spec.span = jit(spec.span * 1.25, 0.15);
      spec.speed = jit(spec.speed, 0.3);
      plan.wings = spec;
    }
    if (entry.tail) {
      const spec = { ...TAIL_DEFAULT, ...entry.tail };
      spec.length = jit(spec.length * 1.5, 0.2);
      spec.thickness *= 1.3;
      spec.speed = jit(spec.speed, 0.3);
      plan.tail = spec;
    }
    if (entry.beard) plan.beard = { strands: 8, length: 0.1, thickness: 0.006, spread: 0.7, curl: 0.6, color: 0x1a1008, tipColor: 0x4a3018, sway: 0.012, speed: 1.4, ...entry.beard };
    const sp = (o: Partial<SpineSpec> | undefined, dir: [number, number, number]): SpineSpec | undefined => (o ? { count: 5, length: 0.06, thickness: 0.01, rowLength: 0.15, dir, color: 0x2a2a30, tipColor: 0x9a9aa4, ...o } : undefined);
    if (entry.spines) plan.spines = { back: sp(entry.spines.back, [0, 0.5, -1]), arms: sp(entry.spines.arms, [1, 0.25, -0.2]) };
    plan.hide = entry.hide ?? [];
  }
  if (tuning.proportions) plan.proportion = { width: range(entry.width, r), height: range(entry.height, r), head: range(entry.head, r) };
  return plan;
}

/** Colours for the parts when no skin plan exists (model colours are read from the baked pieces by fiendLook). */
export function partColours(plan: FiendPlan, baked: { horn?: number; bone?: number; membrane?: number }): { horn: number; tip: number; bone: number; membrane: number; tail: number } {
  const tone = plan.tone ? new Color(plan.tone.a) : null;
  const horn = baked.horn ?? (plan.family === 'demon' ? 0x5a4a38 : 0x4a2820);
  const tip = new Color(horn).lerp(new Color(0xd8c8a0), 0.55).getHex();
  const under = plan.tone?.under !== undefined ? new Color(plan.tone.under) : tone ? tone.clone().multiplyScalar(1.7) : null;
  const membrane = baked.membrane ?? (under ? under.getHex() : 0x5a1a22);
  const bone = baked.bone ?? (tone ? tone.clone().multiplyScalar(0.7).getHex() : 0x2a1014);
  const tail = tone ? tone.clone().multiplyScalar(1.25).getHex() : 0x4a1a1a;
  return { horn, tip, bone, membrane, tail };
}

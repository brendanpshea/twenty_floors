import type { AnimName, MonsterDef, VisualSpec } from '../core/types';
import { PORTRAIT_COLORS } from '../data/portraitColors';
import { hashString, seededRandom } from './variation';

/**
 * Painted faces for the humanoid models. The models' own eyes and brows are baked into one head texture, so `faceRig.ts` repaints those
 * texels as plain skin and lays a thin decal over the front of the head; this file decides who gets a face and what it looks like (pure,
 * seeded by the creature id so a resumed floor shows the same faces) and draws it onto a 2D canvas, one cell per expression.
 * Drawn big and simple (round eyes, strong brows) so it reads at 15 to 30 px on a phone.
 */
export const FACE_TUNING = {
  /** Off switch for painted faces, painted skin tones and coded hair. */
  enabled: true,
  /** Chances of the optional extras (each seeded per creature). */
  scar: 0.12,
  freckles: 0.1,
  stubble: 0.12,
  warpaint: 0.08,
  /** Skin tone variety for plain humans (see SKIN_TONES); off keeps each model's own skin. */
  skinTones: true,
  /** Portrait-driven colours: iris from the portrait, skin of named creatures. */
  usePortraits: true,
};

export const EXPRESSIONS = ['neutral', 'attack', 'hurt', 'dead', 'smug'] as const;
export type Expression = (typeof EXPRESSIONS)[number];

/** Which expression a figure shows: dead wins, a hit winces, a strike or spell snarls, the rest is calm. `smug` is for parley (set directly). */
export function expressionFor(anim: AnimName | undefined, dead: boolean): Expression {
  if (dead) return 'dead';
  if (anim === 'hit') return 'hurt';
  if (anim === 'attack' || anim === 'shoot' || anim === 'cast') return 'attack';
  return 'neutral';
}

/** What a rig can wear a face on: the four humanoid heads of the adventurer kit (hooded included). */
export const HEAD_MESH = /^(Knight|Barbarian|Rogue|Mage)_Head(_Hooded)?$/;
/** Pieces that hide the face: a closed helm, a crown of metal, a full mask. Open hoods, hats and the knight's open visor are fine. */
const FACE_COVER = /^(E_Helmet|E_GoldHelmet|B_Helmet|E_Crest)$|mask/i;
/** Creature types whose models can have a face painted (undead skulls, beasts, constructs and the like never). */
const FACE_TYPES: ReadonlySet<string> = new Set(['humanoid', 'fey', 'fiend', 'celestial']);

export type SkipReason = 'disabled' | 'type' | 'no-head' | 'rebuilt-head' | 'covered';

/** Whether a monster's model takes a painted face; the reason when not. Never for the hero or companions (callers pass only enemies). */
export function faceEligibility(def: Pick<MonsterDef, 'type'>, visual: Pick<VisualSpec, 'hide' | 'headTint'>, meshNames: readonly string[], tuning = FACE_TUNING): { ok: true } | { ok: false; reason: SkipReason } {
  if (!tuning.enabled) return { ok: false, reason: 'disabled' };
  if (!FACE_TYPES.has(def.type)) return { ok: false, reason: 'type' };
  if (!meshNames.some((n) => HEAD_MESH.test(n))) return { ok: false, reason: 'no-head' };
  if (visual.hide?.some((h) => /_?head/i.test(h))) return { ok: false, reason: 'rebuilt-head' };
  if (meshNames.some((n) => FACE_COVER.test(n))) return { ok: false, reason: 'covered' };
  return { ok: true };
}

// ---- skin -----------------------------------------------------------------

/** A natural range from very pale to deep brown, weighted evenly. */
export const SKIN_TONES: readonly number[] = [0xf4dccb, 0xeccaae, 0xe0b18a, 0xd09a72, 0xbd8157, 0xa66a45, 0x8b5334, 0x714127, 0x58301f, 0x432418];

/** Types and ids that keep their own skin: goblins and kin are green, fiends red, and so on. Plain humans vary. */
const HUMAN_TYPES: ReadonlySet<string> = new Set(['humanoid']);
const NOT_HUMAN = /hag|dryad|satyr|medusa|marilith|erinyes|incubus|kobold|scale|goblin|bugbear|orc|ogre|troll|gnoll|lizard|naga|vampire|wight|ghoul|doppel/i;

export function isPlainHuman(def: Pick<MonsterDef, 'id' | 'type'>, visual: Pick<VisualSpec, 'headTint' | 'bare'>): boolean {
  return HUMAN_TYPES.has(def.type) && !NOT_HUMAN.test(def.id) && visual.headTint === undefined && !visual.bare?.length;
}

/** The skin tone of one plain human: a named or boss creature takes its portrait's skin, everyone else one of the natural tones. */
export function skinToneFor(id: string, defId: string, unique: boolean, tuning = FACE_TUNING): number {
  const portrait = PORTRAIT_COLORS[defId];
  if (unique && portrait && tuning.usePortraits) return portrait.skin;
  const r = seededRandom(hashString(`skin:${id}`));
  const base = SKIN_TONES[Math.floor(r() * SKIN_TONES.length)]!;
  // A small lightness wobble within the tone so two people of one tone are not twins.
  const k = [0.94, 1, 1.06][Math.floor(r() * 3)]!;
  const ch = (s: number): number => Math.max(0, Math.min(255, Math.round(((base >> s) & 255) * k)));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

// ---- the face -------------------------------------------------------------

const IRISES = [0x5a3a22, 0x6b4a2a, 0x7a6a2a, 0x3d7a4a, 0x3f6fa8, 0x6c7f8f, 0x9a6a1e, 0x2c2420];

export interface FaceSpec {
  eye: 'round' | 'wide' | 'narrow' | 'slit';
  /** Eye radius, spacing from the centre line and height, in head units (the head is 1 tall and about 1.1 wide). */
  eyeR: number;
  eyeX: number;
  eyeY: number;
  iris: number;
  browW: number;
  /** Resting brow tilt in radians (positive: outer ends up). */
  browTilt: number;
  browY: number;
  browColor: number;
  mouth: 'line' | 'smile' | 'frown' | 'open' | 'none';
  skin: number;
  scar?: { side: 1 | -1; y: number };
  freckles: boolean;
  stubble: boolean;
  warpaint?: { color: number };
  /** A moustache or beard covers the mouth: it is not drawn. */
  hairy: boolean;
}

const WARPAINT = [0xb8c4c0, 0x9c2f26, 0x2f4f78, 0xd8d0b0];

export function faceSpecFor(id: string, opts: { defId?: string; skin: number; hair: number; hairy?: boolean; unique?: boolean }, tuning = FACE_TUNING): FaceSpec {
  const r = seededRandom(hashString(`face:${id}`));
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(r() * a.length)]!;
  const portrait = opts.defId && tuning.usePortraits ? PORTRAIT_COLORS[opts.defId] : undefined;
  const eye = pick(['round', 'round', 'wide', 'narrow', 'slit'] as const);
  const eyeR = (eye === 'wide' ? 0.098 : eye === 'round' ? 0.088 : 0.078) + r() * 0.012;
  const spec: FaceSpec = {
    eye,
    eyeR,
    eyeX: 0.16 + r() * 0.03,
    eyeY: 0.36 + r() * 0.025,
    iris: portrait?.eyes !== undefined && r() < 0.6 ? portrait.eyes : pick(IRISES),
    browW: 0.04 + r() * 0.025,
    browTilt: (r() - 0.5) * 0.3,
    browY: 0.075 + r() * 0.03,
    browColor: darken(opts.hair, 0.7),
    mouth: pick(['line', 'line', 'smile', 'frown', 'open'] as const),
    skin: opts.skin,
    freckles: r() < tuning.freckles,
    stubble: r() < tuning.stubble,
    hairy: !!opts.hairy,
  };
  if (r() < tuning.scar) spec.scar = { side: r() < 0.5 ? 1 : -1, y: 0.33 + r() * 0.12 };
  if (r() < tuning.warpaint) spec.warpaint = { color: pick(WARPAINT) };
  return spec;
}

function darken(c: number, k: number): number {
  const ch = (s: number): number => Math.round(((c >> s) & 255) * k);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}
const css = (c: number): string => `#${(c & 0xffffff).toString(16).padStart(6, '0')}`;

/** The area of the head the decal covers (head-bone units: x across, y up from the chin). One cell shows exactly this. */
export const FACE_AREA = { x: 0.3, y0: 0.14, y1: 0.6 };
export const FACE_CELL = { w: 120, h: 100 };

/** The slice of a 2D context the painter uses (so tests can record the calls). */
export interface Paint {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineCap: CanvasLineCap;
  globalAlpha: number;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
  ellipse(x: number, y: number, rx: number, ry: number, rot: number, a0: number, a1: number): void;
  fill(): void;
  stroke(): void;
  save(): void;
  restore(): void;
  clearRect(x: number, y: number, w: number, h: number): void;
}

/** Draws one expression into the cell whose left edge is `ox` (the cell is FACE_CELL.w by FACE_CELL.h). */
export function drawFace(g: Paint, spec: FaceSpec, expr: Expression, ox: number): void {
  const { w, h } = FACE_CELL;
  const px = (x: number): number => ox + ((x + FACE_AREA.x) / (2 * FACE_AREA.x)) * w;
  const py = (y: number): number => ((FACE_AREA.y1 - y) / (FACE_AREA.y1 - FACE_AREA.y0)) * h;
  const sx = w / (2 * FACE_AREA.x);
  const sy = h / (FACE_AREA.y1 - FACE_AREA.y0);
  const ink = '#1b1412';
  g.save();
  g.clearRect(ox, 0, w, h);
  g.lineCap = 'round';
  g.globalAlpha = 1;

  // Skin-side extras first, under the features.
  if (spec.stubble) {
    g.fillStyle = css(darken(spec.skin, 0.62));
    g.globalAlpha = 0.3;
    g.beginPath();
    g.ellipse(px(0), py(0.17), 0.26 * sx, 0.1 * sy, 0, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
  }
  if (spec.freckles) {
    g.fillStyle = css(darken(spec.skin, 0.7));
    for (const s of [-1, 1]) for (const [dx, dy] of [[0.1, 0.27], [0.16, 0.255], [0.22, 0.28], [0.13, 0.235]] as const) {
      g.beginPath();
      g.ellipse(px(s * dx), py(dy), 0.012 * sx, 0.012 * sx, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  if (spec.warpaint) {
    g.strokeStyle = css(spec.warpaint.color);
    g.lineWidth = 0.032 * sx;
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.moveTo(px(s * (0.1 + i * 0.065)), py(0.33));
      g.lineTo(px(s * (0.12 + i * 0.065)), py(0.2));
      g.stroke();
    }
  }

  // Eyes.
  const lid = expr === 'smug' ? 0.45 : expr === 'attack' ? 0.78 : 1;
  for (const s of [-1, 1] as const) {
    const cx = px(s * spec.eyeX);
    const cy = py(spec.eyeY);
    const rx = spec.eyeR * sx * (spec.eye === 'slit' ? 1.15 : spec.eye === 'narrow' ? 1.1 : 1);
    const ry = spec.eyeR * sy * (spec.eye === 'slit' ? 0.55 : spec.eye === 'narrow' ? 0.8 : spec.eye === 'wide' ? 1.1 : 1) * lid;
    if (expr === 'dead') {
      g.strokeStyle = ink;
      g.lineWidth = 0.028 * sx;
      const d = rx * 0.8;
      g.beginPath();
      g.moveTo(cx - d, cy - d);
      g.lineTo(cx + d, cy + d);
      g.moveTo(cx + d, cy - d);
      g.lineTo(cx - d, cy + d);
      g.stroke();
    } else if (expr === 'hurt') {
      // A squint: ">" and "<" chevrons.
      g.strokeStyle = ink;
      g.lineWidth = 0.03 * sx;
      g.beginPath();
      g.moveTo(cx - s * rx, cy - ry * 0.9);
      g.lineTo(cx + s * rx * 0.7, cy);
      g.lineTo(cx - s * rx, cy + ry * 0.9);
      g.stroke();
    } else {
      g.fillStyle = '#f4efe6';
      g.beginPath();
      g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = ink;
      g.lineWidth = 0.014 * sx;
      g.stroke();
      // Iris looks a touch toward the middle; pupil and a catch-light.
      const ir = Math.min(rx * 0.72, ry * 0.95);
      g.fillStyle = css(spec.iris);
      g.beginPath();
      g.ellipse(cx - s * rx * 0.1, cy, ir, Math.min(ir, ry * 0.95), 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = ink;
      g.beginPath();
      g.ellipse(cx - s * rx * 0.1, cy, ir * 0.5, Math.min(ir * 0.5, ry * 0.5), 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.ellipse(cx - s * rx * 0.1 + ir * 0.28, cy - ir * 0.3, ir * 0.16, ir * 0.16, 0, 0, Math.PI * 2);
      g.fill();
      if (expr === 'smug') {
        // Heavy upper lid over the eye.
        g.fillStyle = css(spec.skin);
        g.beginPath();
        g.ellipse(cx, cy - ry * 0.7, rx * 1.15, ry * 0.75, 0, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = ink;
        g.lineWidth = 0.016 * sx;
        g.beginPath();
        g.moveTo(cx - rx * 1.1, cy - ry * 0.05);
        g.lineTo(cx + rx * 1.1, cy - ry * 0.05);
        g.stroke();
      }
    }
  }

  // Brows: thick strokes; angry brows dive to the middle, a wince lifts the inner ends, a smug one cocks a single brow.
  g.strokeStyle = css(spec.browColor);
  g.lineWidth = spec.browW * sy * (expr === 'attack' ? 1.25 : 1);
  for (const s of [-1, 1] as const) {
    let tilt = spec.browTilt;
    let lift = 0;
    if (expr === 'attack') tilt = -0.5;
    else if (expr === 'hurt') tilt = 0.4;
    else if (expr === 'dead') tilt = 0.12;
    else if (expr === 'smug') {
      tilt = s === 1 ? 0.3 : -0.12;
      lift = s === 1 ? 0.03 : 0;
    }
    const by = spec.eyeY + spec.browY + lift + (expr === 'attack' ? -0.02 : 0);
    const half = (spec.eyeR + 0.03) * sx;
    const cx = px(s * spec.eyeX);
    const cy = py(by);
    const dy = Math.tan(tilt) * half;
    // Outer end is the one farther from the centre line.
    g.beginPath();
    g.moveTo(cx - s * half, cy + dy);
    g.lineTo(cx + s * half, cy - dy);
    g.stroke();
  }

  // Mouth (a moustache or beard hides it).
  if (!spec.hairy) {
    const mx = px(0);
    const my = py(expr === 'attack' ? 0.2 : 0.205);
    g.strokeStyle = css(darken(spec.skin, 0.4));
    g.lineWidth = 0.022 * sx;
    const kind = expr === 'attack' ? 'open' : expr === 'hurt' ? 'frown' : expr === 'smug' ? 'smile' : expr === 'dead' ? 'line' : spec.mouth;
    const half = 0.09 * sx;
    if (kind === 'open') {
      g.fillStyle = '#3a1514';
      g.beginPath();
      g.ellipse(mx, my, half * (expr === 'attack' ? 0.9 : 0.55), 0.045 * sy * (expr === 'attack' ? 1.2 : 0.8), 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = ink;
      g.lineWidth = 0.012 * sx;
      g.stroke();
      if (expr === 'attack') {
        g.fillStyle = '#f4efe6';
        g.beginPath();
        g.ellipse(mx, my - 0.03 * sy, half * 0.7, 0.014 * sy, 0, 0, Math.PI * 2);
        g.fill();
      }
    } else {
      g.beginPath();
      g.moveTo(mx - half, my);
      const bend = kind === 'smile' ? (expr === 'smug' ? 0.07 : 0.04) : kind === 'frown' ? -0.04 : 0;
      g.quadraticCurveTo(mx, my + bend * sy * 2, mx + half * (expr === 'smug' ? 1.2 : 1), my + (expr === 'smug' ? -0.02 * sy : 0));
      g.stroke();
    }
  }

  if (spec.scar) {
    g.strokeStyle = '#7a3a32';
    g.lineWidth = 0.018 * sx;
    g.beginPath();
    g.moveTo(px(spec.scar.side * 0.12), py(spec.scar.y + 0.12));
    g.lineTo(px(spec.scar.side * 0.2), py(spec.scar.y - 0.08));
    g.stroke();
    g.strokeStyle = '#d8b8a8';
    g.lineWidth = 0.008 * sx;
    for (const t of [0.2, 0.55]) {
      g.beginPath();
      g.moveTo(px(spec.scar.side * (0.14 + 0.06 * t - 0.025)), py(spec.scar.y + 0.12 - 0.2 * t));
      g.lineTo(px(spec.scar.side * (0.14 + 0.06 * t + 0.025)), py(spec.scar.y + 0.12 - 0.2 * t));
      g.stroke();
    }
  }
  g.restore();
}

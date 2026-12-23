import { BackSide, BufferAttribute, BufferGeometry, Color, Mesh, MeshBasicMaterial, SkinnedMesh, Vector2, Vector3, Vector4 } from 'three';
import type { Material, Object3D } from 'three';
import type { CreatureType, QualityLevel } from '../core/types';

/**
 * Shading by creature type: shader and material settings only, no modelling. One table (`CREATURE_LOOK`) says how each type is
 * drawn; `applyCreatureLook` patches a figure's private material clones through `onBeforeCompile` (so flash, fade, shade and the
 * per-instance colour jitter keep working: they only touch `emissive`, `color`, `opacity`, `transparent` and `depthWrite`, and all
 * of this lives in extra shader terms driven by shared uniforms). Programs are cached by `customProgramCacheKey`, one per look
 * kind, so a floor full of skeletons compiles one variant.
 *
 *  - undead: drained colour and a cold blue-white fresnel rim;
 *  - fiend: red rim, a faint ember glow, and glowing eyes where the rig has eye meshes;
 *  - elemental, ooze: part transparent (via the figure's base opacity, which the fade code already honours) with a slow shimmer;
 *  - celestial: warm gold rim;
 *  - every monster (not the see-through ones): a dark inverted-hull outline, a back-face copy of each body mesh sharing its skinned
 *    geometry and skeleton, pushed out in clip space by a fixed number of CSS pixels so it reads at any zoom.
 *
 * Tiers: low has no outline and no shimmer (rim and desaturation are a few ALU ops and stay); medium and high have both.
 */
export interface CreatureLookSpec {
  /** 0..1: how far the colour is pulled towards its own luminance. */
  desat?: number;
  /** Multiplier on the colour after desaturation (1 = unchanged). */
  dim?: number;
  /** Share of the body's own colour shown whatever the light (the hero and companion stay readable in a dark room). */
  lift?: number;
  /** Fresnel rim light. */
  rim?: { color: number; power: number; strength: number };
  /** Constant faint emissive added to the whole body (embers). */
  ember?: { color: number; strength: number };
  /** Glow added to meshes whose name matches /eye/i. */
  eyes?: { color: number; strength: number };
  /** Slow animated shimmer: alpha ripple plus a coloured fresnel flicker. */
  shimmer?: { color: number; speed: number; scale: number; alpha: number; glow: number };
  /** Grave dirt: the body colour is pulled towards `color` below the height `y1` (full at `y0`), in the meshes' own bind-pose units. */
  dirt?: { color: number; strength: number; y0: number; y1: number };
  /** Fiend skin: the body colour keeps its own shading but takes the family tone (src/render/fiendPlan.ts). Needs the `aFig` attributes (src/render/fiendLook.ts). */
  skin?: {
    /** Primary tone, and the second tone of the mottle (demons). */
    a: number;
    b?: number;
    /** Lighter tone on belly and underside (devils). */
    under?: number;
    /** How far the body colour is replaced by the tone, 0..1. */
    amount: number;
    /** Mottle: noise scale in figure heights and a seed offset. */
    mottle?: { scale: number; seed: number };
    /** Glowing veins: thin bands of a noise field, pulsing (ember cracks). */
    cracks?: { color: number; strength: number; scale: number };
    /** Scale relief: rows of rounded scales (cells per figure height) darkening the gaps and the odd scale a shade off. Skipped on the low tier. */
    scales?: { scale: number; amount: number };
  };
  /** Second skin tone for materials whose name matches (a dragon's belly and wing membranes); the rest take `skin`. */
  skinAlt?: { match: RegExp; skin: NonNullable<CreatureLookSpec['skin']> };
  /** A soft glow on the throat and chest in figure space (a dragon's breath warning): a constant idle level plus a pulse that follows `ready` (a shared 0..1 uniform the owner writes). */
  glow?: { color: number; idle: number; pulse: number; speed: number; cx: number; cy: number; cz: number; radius: number; ready: { value: number } };
  /** A glowing brand: line segments in a -1..1 cell on the chest, optionally echoed on both sides at `armX` (figure heights), pulsing slowly. */
  brand?: { color: number; strength: number; speed: number; phase: number; segs: number[]; cx: number; cy: number; size: number; width: number; armX?: number };
  /** Opacity of the undamaged figure (the figure's `baseOpacity`). */
  opacity?: number;
  /** Draw the dark outline (default true). */
  outline?: boolean;
}

export const CREATURE_LOOK: Partial<Record<CreatureType, CreatureLookSpec>> = {
  undead: { desat: 0.45, dim: 0.92, rim: { color: 0xb8d8ff, power: 2.6, strength: 0.55 } },
  fiend: {
    rim: { color: 0xff3a22, power: 2.4, strength: 0.6 },
    ember: { color: 0xff2810, strength: 0.07 },
    eyes: { color: 0xff5a28, strength: 1.4 },
  },
  elemental: { opacity: 0.86, rim: { color: 0xffffff, power: 2.6, strength: 0.12 }, shimmer: { color: 0xcfe8ff, speed: 0.9, scale: 3.2, alpha: 0.2, glow: 0.12 }, outline: false },
  ooze: { opacity: 0.84, rim: { color: 0xdfffd0, power: 2.0, strength: 0.25 }, shimmer: { color: 0xd8ffc8, speed: 0.6, scale: 2.6, alpha: 0.18, glow: 0.22 }, outline: false },
  celestial: { rim: { color: 0xffd36a, power: 2.4, strength: 0.55 } },
};

/** The hero and the companion: their own colours lifted out of the dark, a bright rim and the same dark outline as the monsters. */
export const PARTY_LOOK: { player: CreatureLookSpec; ally: CreatureLookSpec } = {
  player: { lift: 0.42, rim: { color: 0xffe2b0, power: 2.2, strength: 0.7 } },
  ally: { lift: 0.25, rim: { color: 0xa8e0ff, power: 2.4, strength: 0.4 } },
};

export const LOOK_TUNING = {
  /** Master off switch for the type look (rim, desaturation, glow, shimmer, translucency) and the outline together. */
  enabled: true,
  outline: {
    enabled: true,
    colour: 0x0e0a12,
    /** CSS pixels of outline, touch devices and desktop. */
    px: { touch: 1.7, desktop: 1.1 },
    /** Body meshes with fewer vertices than this get no outline (spikes, tiny props): each outline is an extra draw call. */
    minVertices: 60,
    /** Tiers that draw it. */
    tiers: { low: false, medium: true, high: true } as Record<QualityLevel, boolean>,
  },
  /** Tiers that animate the shimmer (otherwise it is a still, slightly see-through version). */
  shimmerTiers: { low: false, medium: true, high: true } as Record<QualityLevel, boolean>,
};

/** The spec for a type under the current tuning, or null (off switch, or a type with no entry that still gets the outline). */
export function creatureLookFor(type: CreatureType | undefined, table = CREATURE_LOOK, tuning = LOOK_TUNING): CreatureLookSpec | null {
  if (!tuning.enabled || !type) return null;
  return table[type] ?? {};
}

/** Whether a spec asks for an outline at this tier. Pure, for tests. */
export function outlineWanted(spec: CreatureLookSpec | null, quality: QualityLevel, tuning = LOOK_TUNING): boolean {
  return !!spec && tuning.enabled && tuning.outline.enabled && tuning.outline.tiers[quality] && spec.outline !== false;
}

// ---- shared uniforms ------------------------------------------------------------------------------------------------

const TIME = { value: 0 };
/** The shared animation clock uniform, for other vertex-shader animations (src/render/undeadWear.ts). */
export const LOOK_TIME = TIME;
const SHIMMER_ON = { value: 1 };
const OUTLINE_PX = { value: new Vector2(0.004, 0.004) };
let quality: QualityLevel = 'medium';
let touch = true;
const outlineMeshes = new Set<Mesh>();

/** Animation clock for the shimmer (seconds). */
export function setCreatureLookTime(t: number): void {
  TIME.value = t;
}

/** Tracks the canvas size so the outline keeps a fixed pixel thickness. */
export function setCreatureLookViewport(cssW: number, cssH: number): void {
  const px = touch ? LOOK_TUNING.outline.px.touch : LOOK_TUNING.outline.px.desktop;
  OUTLINE_PX.value.set((2 * px) / Math.max(1, cssW), (2 * px) / Math.max(1, cssH));
}

/** Pointer-coarse devices get the thicker outline. */
export function setCreatureLookTouch(coarse: boolean): void {
  touch = coarse;
}

/** Switches tier live: outlines show or hide, the shimmer starts or stops. */
export function setCreatureLookQuality(q: QualityLevel): void {
  quality = q;
  SHIMMER_ON.value = LOOK_TUNING.shimmerTiers[q] ? 1 : 0;
  const on = LOOK_TUNING.enabled && LOOK_TUNING.outline.enabled && LOOK_TUNING.outline.tiers[q];
  for (const m of outlineMeshes) m.visible = on;
}

export function currentLookQuality(): QualityLevel {
  return quality;
}

// ---- body material patch --------------------------------------------------------------------------------------------

interface ShaderLike {
  uniforms: Record<string, { value: unknown }>;
  vertexShader: string;
  fragmentShader: string;
}

const lit = (m: Material): boolean => {
  const k = m as Material & { isMeshStandardMaterial?: boolean; isMeshLambertMaterial?: boolean; isMeshPhongMaterial?: boolean; isMeshToonMaterial?: boolean };
  return !!(k.isMeshStandardMaterial || k.isMeshLambertMaterial || k.isMeshPhongMaterial || k.isMeshToonMaterial);
};

const col = (c: number): Color => new Color(c);

/** Keys the patched program. Uniform values differ per type, so the key only needs the structure. */
export function lookProgramKey(spec: CreatureLookSpec, eye: boolean): string {
  return `clook:${spec.lift ? 'l' : ''}${spec.desat ? 'd' : ''}${spec.rim ? 'r' : ''}${spec.ember ? 'e' : ''}${eye && spec.eyes ? 'y' : ''}${spec.shimmer ? 's' : ''}${spec.dirt ? 'g' : ''}${spec.skin ? `k${spec.skin.b ? 'm' : ''}${spec.skin.under ? 'u' : ''}${spec.skin.cracks ? 'c' : ''}${spec.skin.scales && quality !== 'low' ? 'z' : ''}` : ''}${spec.brand ? `b${spec.brand.armX !== undefined ? 'a' : ''}` : ''}${spec.glow ? 'w' : ''}`;
}

/** Patches one material in place. A material the spec leaves untouched (no terms) is skipped. Safe to call once per private clone. */
export function patchMaterial(mat: Material, spec: CreatureLookSpec, eye = false): boolean {
  if (eye && (spec.skin || spec.brand || spec.glow)) spec = { ...spec, skin: undefined, brand: undefined, glow: undefined, skinAlt: undefined };
  if (!lit(mat)) return false;
  const key = lookProgramKey(spec, eye);
  if (key === 'clook:') return false;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    injectLook(shader as ShaderLike, spec, eye, mat);
  };
  mat.customProgramCacheKey = () => key;
  mat.needsUpdate = true;
  return true;
}

/** The GLSL edits, exposed for the unit test. */
export function injectLook(shader: ShaderLike, spec: CreatureLookSpec, eye: boolean, mat?: Material): void {
  const u = shader.uniforms;
  let fragHead = '';
  let afterColor = '';
  let beforeOut = '';
  if (spec.desat) {
    u.uClDesat = { value: spec.desat };
    u.uClDim = { value: spec.dim ?? 1 };
    fragHead += 'uniform float uClDesat; uniform float uClDim;\n';
    afterColor += 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114))), uClDesat) * uClDim;\n';
  }
  const needsFres = !!(spec.rim || spec.shimmer);
  if (needsFres) beforeOut += 'float clF = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);\n';
  if (spec.rim) {
    u.uClRim = { value: col(spec.rim.color).multiplyScalar(spec.rim.strength) };
    u.uClRimPow = { value: spec.rim.power };
    fragHead += 'uniform vec3 uClRim; uniform float uClRimPow;\n';
    beforeOut += 'outgoingLight += uClRim * pow(clF, uClRimPow);\n';
  }
  if (spec.lift) {
    u.uClLift = { value: spec.lift };
    fragHead += 'uniform float uClLift;\n';
    beforeOut += 'outgoingLight += diffuseColor.rgb * uClLift;\n';
  }
  if (spec.ember) {
    u.uClEmber = { value: col(spec.ember.color).multiplyScalar(spec.ember.strength) };
    fragHead += 'uniform vec3 uClEmber;\n';
    beforeOut += 'outgoingLight += uClEmber;\n';
  }
  if (eye && spec.eyes) {
    u.uClEye = { value: col(spec.eyes.color).multiplyScalar(spec.eyes.strength) };
    fragHead += 'uniform vec3 uClEye;\n';
    beforeOut += 'outgoingLight += uClEye;\n';
  }
  let vertHead = '';
  let vertTail = '';
  if (spec.skin || spec.brand || spec.glow) {
    vertHead += 'attribute vec3 aFig; attribute vec3 aFigN; varying vec3 vFg; varying vec3 vFn;\n';
    vertTail += 'vFg = aFig; vFn = aFigN;\n';
    fragHead += `varying vec3 vFg; varying vec3 vFn;
float clHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float clNoise(vec3 x) { vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(clHash(i), clHash(i + vec3(1,0,0)), f.x), mix(clHash(i + vec3(0,1,0)), clHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(clHash(i + vec3(0,0,1)), clHash(i + vec3(1,0,1)), f.x), mix(clHash(i + vec3(0,1,1)), clHash(i + vec3(1,1,1)), f.x), f.y), f.z); }
`;
  }
  if (spec.skin) {
    const k = spec.skin;
    const m = mat as (Material & { color?: Color; map?: unknown }) | undefined;
    // Shading reference: the material's own luminance for a flat colour; a mid value for a palette texture.
    const ref = m && m.color && !m.map ? Math.max(0.03, m.color.r * 0.299 + m.color.g * 0.587 + m.color.b * 0.114) : 0.3;
    u.uClSkA = { value: col(k.a) };
    u.uClSkB = { value: col(k.b ?? k.a) };
    u.uClSkU = { value: col(k.under ?? k.a) };
    u.uClSk = { value: new Vector3(k.amount, ref, k.under ? 1 : 0) };
    u.uClMot = { value: new Vector2(k.mottle?.scale ?? 1, k.mottle?.seed ?? 0) };
    fragHead += 'uniform vec3 uClSkA; uniform vec3 uClSkB; uniform vec3 uClSkU; uniform vec3 uClSk; uniform vec2 uClMot;\n';
    afterColor += `float clLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
float clShade = clamp(clLum / uClSk.y, 0.4, 1.8);
vec3 clTone = uClSkA;
${k.b ? 'float clM = clNoise(vFg * uClMot.x + uClMot.y) * 0.65 + clNoise(vFg * uClMot.x * 2.3 + uClMot.y + 7.0) * 0.35; clTone = mix(uClSkA, uClSkB, smoothstep(0.4, 0.6, clM));' : ''}
${k.under ? 'clTone = mix(clTone, uClSkU, clamp(-vFn.y * 0.9 + vFn.z * 0.35 - smoothstep(0.3, 0.75, vFg.y) * 0.6, 0.0, 1.0) * uClSk.z);' : ''}
diffuseColor.rgb = mix(diffuseColor.rgb, clTone * clShade, uClSk.x);
${k.cracks ? 'float clCk = 1.0 - smoothstep(0.0, 0.022, abs(clNoise(vFg * uClCk.x + 11.0) - 0.5)); clCk *= smoothstep(0.35, 0.65, clNoise(vFg * uClCk.x * 0.5 + 3.0));' : ''}\n`;
    if (k.scales && quality !== 'low') {
      u.uClScl = { value: new Vector2(k.scales.scale, k.scales.amount) };
      fragHead += 'uniform vec2 uClScl;\n';
      afterColor += `{
  vec2 clP = abs(vFn.x) > abs(vFn.z) ? vec2(vFg.z, vFg.y) : vec2(vFg.x, vFg.y);
  clP *= uClScl.x;
  clP.x += 0.5 * floor(clP.y);
  vec2 clC = fract(clP) - 0.5;
  float clE = smoothstep(0.18, 0.52, length(clC * vec2(1.0, 1.15)));
  float clV = clHash(vec3(floor(clP), 3.7));
  diffuseColor.rgb *= 1.0 - uClScl.y * (clE * 0.9 + clV * 0.35 - 0.12);
}\n`;
    }
    if (k.cracks) {
      u.uClCk = { value: new Vector2(k.cracks.scale, 0) };
      u.uClCkCol = { value: col(k.cracks.color).multiplyScalar(k.cracks.strength) };
      u.uClCkT = TIME;
      fragHead += 'uniform vec2 uClCk; uniform vec3 uClCkCol; uniform float uClCkT;\n';
      beforeOut += 'outgoingLight += uClCkCol * clCk * (0.7 + 0.3 * sin(uClCkT * 1.3 + vFg.y * 9.0));\n';
    }
  }
  if (spec.brand) {
    const b = spec.brand;
    const segs = new Array(48).fill(0).map((_, i) => b.segs[i] ?? (i % 4 < 2 ? 9 : 9.1));
    u.uClBr = { value: Array.from({ length: 12 }, (_, i) => new Vector4(segs[i * 4]!, segs[i * 4 + 1]!, segs[i * 4 + 2]!, segs[i * 4 + 3]!)) };
    u.uClBrCol = { value: col(b.color).multiplyScalar(b.strength) };
    u.uClBrC = { value: new Vector4(b.cx, b.cy, b.size, b.width) };
    u.uClBrP = { value: new Vector3(b.speed, b.phase, b.armX ?? 0) };
    u.uClBrT = TIME;
    fragHead += `uniform vec4 uClBr[12]; uniform vec3 uClBrCol; uniform vec4 uClBrC; uniform vec3 uClBrP; uniform float uClBrT;
float clBrandAt(vec2 p) {
  if (abs(p.x) > 1.3 || abs(p.y) > 1.3) return 0.0;
  float d = 9.0;
  for (int i = 0; i < 12; i++) {
    vec4 s = uClBr[i]; vec2 pa = p - s.xy; vec2 ba = s.zw - s.xy;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    d = min(d, length(pa - ba * h));
  }
  float w = uClBrC.w;
  return (1.0 - smoothstep(w * 0.55, w, d)) + 0.3 * (1.0 - smoothstep(w, w * 3.2, d));
}
`;
    afterColor += `float clBr = 0.0;
if (vFn.z > 0.1) {
  clBr = clBrandAt((vFg.xy - uClBrC.xy) / uClBrC.z);
  ${b.armX !== undefined ? 'clBr = max(clBr, clBrandAt(vec2(abs(vFg.x) - uClBrP.z, vFg.y - uClBrC.y) / (uClBrC.z * 0.6)));' : ''}
}
diffuseColor.rgb *= 1.0 - 0.45 * min(clBr, 1.0);\n`;
    beforeOut += 'outgoingLight += uClBrCol * clBr * (0.62 + 0.38 * sin(uClBrT * uClBrP.x + uClBrP.y));\n';
  }
  if (spec.glow) {
    const g = spec.glow;
    u.uClGwCol = { value: col(g.color) };
    u.uClGwC = { value: new Vector4(g.cx, g.cy, g.cz, g.radius) };
    u.uClGwK = { value: new Vector3(g.idle, g.pulse, g.speed) };
    u.uClGwR = g.ready;
    u.uClGwT = TIME;
    fragHead += 'uniform vec3 uClGwCol; uniform vec4 uClGwC; uniform vec3 uClGwK; uniform float uClGwR; uniform float uClGwT;\n';
    beforeOut += `{
  vec3 clGd = (vFg - uClGwC.xyz) * vec3(1.0, 1.0, 0.8);
  float clGw = exp(-dot(clGd, clGd) / (uClGwC.w * uClGwC.w)) * smoothstep(-0.15, 0.35, vFn.z);
  float clGp = 0.5 + 0.5 * sin(uClGwT * uClGwK.z);
  outgoingLight += uClGwCol * clGw * (uClGwK.x + uClGwR * uClGwK.y * (0.45 + 0.55 * clGp));
}\n`;
  }
  if (spec.dirt) {
    const d = spec.dirt;
    u.uClDirt = { value: new Vector2(d.y0, d.y1) };
    u.uClDirtCol = { value: col(d.color) };
    u.uClDirtAmt = { value: d.strength };
    vertHead += 'varying float vClH;\n';
    vertTail += 'vClH = position.y;\n';
    fragHead += 'varying float vClH; uniform vec2 uClDirt; uniform vec3 uClDirtCol; uniform float uClDirtAmt;\n';
    afterColor += 'diffuseColor.rgb = mix(diffuseColor.rgb, uClDirtCol, uClDirtAmt * (1.0 - smoothstep(uClDirt.x, uClDirt.y, vClH)));\n';
  }
  if (spec.shimmer) {
    const s = spec.shimmer;
    u.uClTime = TIME;
    u.uClShimOn = SHIMMER_ON;
    u.uClShim = { value: new Vector2(s.speed, s.scale) };
    u.uClShimAmt = { value: new Vector2(s.alpha, s.glow) };
    u.uClShimCol = { value: col(s.color) };
    vertHead += 'varying vec3 vClPos;\n';
    vertTail += 'vClPos = position;\n';
    fragHead += 'varying vec3 vClPos; uniform float uClTime; uniform float uClShimOn; uniform vec2 uClShim; uniform vec2 uClShimAmt; uniform vec3 uClShimCol;\n';
    afterColor += `float clN = 0.5 + 0.5 * sin(vClPos.y * uClShim.y * 3.0 + uClTime * uClShim.x + sin(vClPos.x * uClShim.y * 2.0 - uClTime * uClShim.x * 0.6) * 1.7);
diffuseColor.a *= 1.0 - uClShimAmt.x * (1.0 - clN) * uClShimOn;\n`;
    beforeOut += 'outgoingLight += uClShimCol * (uClShimAmt.y * uClShimOn * clN * (0.35 + clF));\n';
  }
  shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${vertHead}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertTail}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${fragHead}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${afterColor}`)
    .replace('#include <opaque_fragment>', `${beforeOut}\n#include <opaque_fragment>`);
}

// ---- outline --------------------------------------------------------------------------------------------------------

const SMOOTH = new WeakMap<BufferGeometry, BufferGeometry>();

/** A geometry sharing the source's buffers plus `smoothNormal`: normals averaged over coincident positions, so flat-shaded hard edges do not crack when extruded. */
function hullGeometry(src: BufferGeometry): BufferGeometry {
  let g = SMOOTH.get(src);
  if (g) return g;
  g = new BufferGeometry();
  for (const name of Object.keys(src.attributes)) if (name !== 'normal') g.setAttribute(name, src.attributes[name]!);
  g.setIndex(src.index);
  const pos = src.getAttribute('position');
  const nor = src.getAttribute('normal');
  const out = new Float32Array(pos.count * 3);
  if (nor) {
    const sums = new Map<string, number>();
    const acc: number[] = [];
    const slot: number[] = new Array<number>(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const k = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
      let s = sums.get(k);
      if (s === undefined) {
        s = acc.length / 3;
        sums.set(k, s);
        acc.push(0, 0, 0);
      }
      slot[i] = s;
      acc[s * 3] = acc[s * 3]! + nor.getX(i);
      acc[s * 3 + 1] = acc[s * 3 + 1]! + nor.getY(i);
      acc[s * 3 + 2] = acc[s * 3 + 2]! + nor.getZ(i);
    }
    for (let i = 0; i < pos.count; i++) {
      const s = slot[i]! * 3;
      const x = acc[s]!;
      const y = acc[s + 1]!;
      const z = acc[s + 2]!;
      const l = Math.hypot(x, y, z) || 1;
      out[i * 3] = x / l;
      out[i * 3 + 1] = y / l;
      out[i * 3 + 2] = z / l;
    }
  }
  g.setAttribute('smoothNormal', new BufferAttribute(out, 3));
  SMOOTH.set(src, g);
  return g;
}

const HULL_KEY = 'clook:hull';

function hullMaterial(): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ color: LOOK_TUNING.outline.colour, side: BackSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uClPx = OUTLINE_PX;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 smoothNormal; uniform vec2 uClPx;')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = smoothNormal;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
#ifdef USE_SKINNING
vec3 clN = objectNormal;
#else
vec3 clN = smoothNormal;
#endif
vec2 clD = (projectionMatrix * vec4(normalMatrix * clN, 0.0)).xy;
gl_Position.xy += normalize(clD + vec2(1e-5)) * uClPx * gl_Position.w;`,
      );
  };
  m.customProgramCacheKey = () => HULL_KEY;
  return m;
}

export interface Outline {
  /** One private material for the figure's outline meshes: add it to the figure's fade list. */
  material: MeshBasicMaterial;
  meshes: Mesh[];
  /** Drops the meshes from the live list (call from the figure's dispose; the material is disposed with the figure's). */
  release(): void;
}

/** Adds a back-face hull beside each sizeable visible body mesh under `root`. Call before attaching gear. Null when nothing qualified. */
export function addOutline(root: Object3D, tuning = LOOK_TUNING): Outline | null {
  const bodies: Mesh[] = [];
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || !m.visible || !m.parent) return;
    const pos = m.geometry.getAttribute('position');
    if (pos && pos.count >= tuning.outline.minVertices) bodies.push(m);
  });
  if (!bodies.length) return null;
  const material = hullMaterial();
  const meshes: Mesh[] = [];
  const on = tuning.outline.tiers[quality];
  for (const src of bodies) {
    const geo = hullGeometry(src.geometry);
    let hull: Mesh;
    if ((src as SkinnedMesh).isSkinnedMesh) {
      const s = src as SkinnedMesh;
      const sk = new SkinnedMesh(geo, material);
      sk.bind(s.skeleton, s.bindMatrix);
      hull = sk;
    } else hull = new Mesh(geo, material);
    hull.name = `${src.name}_outline`;
    hull.position.copy(src.position);
    hull.quaternion.copy(src.quaternion);
    hull.scale.copy(src.scale);
    hull.frustumCulled = src.frustumCulled;
    hull.castShadow = false;
    hull.receiveShadow = false;
    hull.raycast = () => undefined;
    hull.renderOrder = src.renderOrder;
    hull.visible = on;
    hull.userData.creatureOutline = true;
    src.parent!.add(hull);
    meshes.push(hull);
    outlineMeshes.add(hull);
  }
  return {
    material,
    meshes,
    release() {
      for (const h of meshes) {
        outlineMeshes.delete(h);
        h.removeFromParent();
      }
    },
  };
}

/** Applies the body shading to every mesh material under `root` (eye meshes get the eye glow). Returns how many materials were patched. */
export function patchBody(root: Object3D, spec: CreatureLookSpec, eyeTest?: (mesh: Mesh, mat: Material) => boolean): number {
  let n = 0;
  const plain: CreatureLookSpec | null = spec.skin || spec.brand || spec.glow ? { ...spec, skin: undefined, brand: undefined, glow: undefined, skinAlt: undefined } : null;
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const eye = /eye/i.test(mesh.name);
    // Skin and brand need the figure-space attributes, and leave horns, eyes, teeth, black trim and held weapons alone.
    const fig = !!mesh.geometry.getAttribute('aFig') && !/horn|eye|teeth|tooth|trident|hammer|blade|shield|club|weapon/i.test(mesh.name);
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const own = fig && !/^(black|eye|glow|horn|wing_bone|dragon_horn)/i.test(m.name);
      const mine = spec.skinAlt && spec.skinAlt.match.test(m.name) ? { ...spec, skin: spec.skinAlt.skin, skinAlt: undefined } : spec;
      if (patchMaterial(m, plain && !own ? plain : mine, eye || !!eyeTest?.(mesh, m))) n++;
    }
  });
  return n;
}

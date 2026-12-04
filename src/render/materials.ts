import { Color, Vector2, Vector3, Vector4 } from 'three';
import type { Material, Mesh, Object3D } from 'three';
import type { QualityLevel } from '../core/types';
import { hashString, seededRandom } from './variation';
import { currentLookQuality } from './creatureLook';

/**
 * Material library: ten surface "recipes" (iron, bronze, stone, marble, clay, flesh, wood, crystal, bone, gilded) applied to a figure or any
 * mesh by a shader patch plus a few parameters. No textures: the patterns are procedural 3D noise in the mesh's own (bind-pose) object
 * space, so they need no UVs and ride along with skinned animation. The model's own colour is kept only as a light/dark modulation, so a
 * texture atlas still reads as shading (eyes stay dark, the loincloth stays a touch lighter).
 *
 * Like `creatureLook`, the patch goes in through `onBeforeCompile` on the figure's private material clones and leaves `color`,
 * `emissive`, `opacity`, `transparent` alone, so flash, fade and the per-instance colour jitter keep working. One program per recipe and
 * tier is compiled (`customProgramCacheKey`, composed with whatever key was already there); per-instance numbers are uniforms.
 *
 * Tiers: low drops the noise (flat recipe colour, roughness and the sheen term: a handful of ALU ops); medium and high get everything.
 */
export type RecipeId = 'iron' | 'bronze' | 'stone' | 'marble' | 'clay' | 'flesh' | 'wood' | 'crystal' | 'bone' | 'gilded';

export interface MaterialRecipe {
  /** Main colour (sRGB hex). */
  base: number;
  /** The recipe's second and third colours: rust, verdigris, veins, seams, grain, glow... */
  accent: number;
  accent2: number;
  rough: number;
  metal: number;
  /** How far the surface is repainted in the recipe colour (1 = fully, 0 = untouched). */
  mix: number;
  /** Which pattern GLSL to use. */
  pattern: RecipeId;
  /** Noise frequency per metre of model space. */
  scale: number;
  /** Strength of the pattern's feature (rust, verdigris, cracks, veins, seams, grain, pits). */
  amount: number;
  /** Fake reflection (view-angle sheen and an up-facing sky glint) added to the lit colour; stands in for the environment map. */
  sheen: number;
  /** Self-lit constant colour share and fresnel edge glow (crystal). */
  glow: number;
  edge: number;
  /** Alpha multiplier (crystal is translucent). */
  alpha: number;
  /** Height in model units that the bronze "lower is greener" gradient is spread over. */
  height: number;
}

export const MATERIAL_RECIPES: Record<RecipeId, MaterialRecipe> = {
  iron: { base: 0x6e7380, accent: 0x7a4a2a, accent2: 0x2c2f36, rough: 0.5, metal: 0.55, mix: 0.92, pattern: 'iron', scale: 3.2, amount: 0.3, sheen: 0.22, glow: 0, edge: 0, alpha: 1, height: 1.4 },
  bronze: { base: 0xa8793a, accent: 0x3f9a86, accent2: 0x5a3c1a, rough: 0.42, metal: 0.6, mix: 0.92, pattern: 'bronze', scale: 3.0, amount: 0.55, sheen: 0.5, glow: 0, edge: 0, alpha: 1, height: 1.4 },
  stone: { base: 0x8d8d92, accent: 0x5d5e66, accent2: 0x25252b, rough: 0.95, metal: 0, mix: 0.9, pattern: 'stone', scale: 2.6, amount: 0.85, sheen: 0.04, glow: 0, edge: 0, alpha: 1, height: 1.4 },
  marble: { base: 0xe6e2da, accent: 0x6b7482, accent2: 0xb9b3a8, rough: 0.28, metal: 0, mix: 0.95, pattern: 'marble', scale: 2.2, amount: 0.8, sheen: 0.25, glow: 0, edge: 0, alpha: 1, height: 1.4 },
  clay: { base: 0xb4623c, accent: 0x4a2414, accent2: 0xd08a5c, rough: 0.97, metal: 0, mix: 0.9, pattern: 'clay', scale: 2.4, amount: 0.8, sheen: 0, glow: 0, edge: 0, alpha: 1, height: 1.4 },
  flesh: { base: 0x9c8a6a, accent: 0xa88574, accent2: 0x7e8a6e, rough: 0.78, metal: 0, mix: 0.88, pattern: 'flesh', scale: 1.5, amount: 0.8, sheen: 0.08, glow: 0, edge: 0, alpha: 1, height: 1.4 },
  wood: { base: 0x7a5232, accent: 0x3e2614, accent2: 0x9a6c40, rough: 0.85, metal: 0, mix: 0.92, pattern: 'wood', scale: 2.4, amount: 0.8, sheen: 0.05, glow: 0, edge: 0, alpha: 1, height: 1.4 },
  crystal: { base: 0x6fb8d8, accent: 0xd8f6ff, accent2: 0x2a5a8a, rough: 0.12, metal: 0.2, mix: 0.95, pattern: 'crystal', scale: 3.0, amount: 0.8, sheen: 0.7, glow: 0.08, edge: 0.9, alpha: 0.82, height: 1.4 },
  gilded: { base: 0xd8b040, accent: 0x8a6a28, accent2: 0xfff2b8, rough: 0.28, metal: 0.4, mix: 0.7, pattern: 'gilded', scale: 5.0, amount: 0.5, sheen: 0.75, glow: 0, edge: 0, alpha: 1, height: 1.4 },
  bone: { base: 0xd9ceb0, accent: 0x8c7a56, accent2: 0xece4cc, rough: 0.7, metal: 0, mix: 0.9, pattern: 'bone', scale: 3.4, amount: 0.8, sheen: 0.1, glow: 0, edge: 0, alpha: 1, height: 1.4 },
};

export const RECIPE_IDS = Object.keys(MATERIAL_RECIPES) as RecipeId[];

export const MATERIAL_TUNING = {
  /** Off switch: with it false `applyMaterialRecipe` patches nothing and figures keep their model colours. */
  enabled: true,
  /** Tiers that run the noise patterns; the others get the flat recipe colour, roughness and sheen. */
  noiseTiers: { low: false, medium: true, high: true } as Record<QualityLevel, boolean>,
  /** Per-instance brightness spread (+-) and noise-space offset range. */
  toneSpread: 0.07,
};

/**
 * Constructs and the recipe each one wears. Monster ids; the rug of smothering is cloth and has no entry.
 * Golems share the troll-bodied golem rig (golem_stone / golem_clay GLBs) and differ by recipe and coded parts.
 */
export const CONSTRUCT_MATERIAL: Readonly<Record<string, RecipeId>> = {
  stone_golem: 'stone',
  clay_golem: 'clay',
  flesh_golem: 'flesh',
  iron_golem: 'iron',
  animated_armor: 'iron',
  shield_guardian: 'iron',
  animated_flying_sword: 'iron',
  gorgon: 'iron',
};

/** Breakable objects drawn from pack models and the recipe that matches their material, for consistency with the constructs. */
export const OBJECT_MATERIAL: Readonly<Record<string, { recipe: RecipeId; mix: number }>> = {
  obj_cage: { recipe: 'iron', mix: 0.75 },
  obj_sarcophagus: { recipe: 'stone', mix: 0.8 },
  obj_urn: { recipe: 'clay', mix: 0.7 },
};

export function recipeForMonster(defId: string | undefined, tuning = MATERIAL_TUNING): RecipeId | null {
  if (!tuning.enabled || !defId) return null;
  return CONSTRUCT_MATERIAL[defId] ?? null;
}

/** Deterministic per-seed parameters: a noise offset (so no two instances share rust patches) and a small brightness factor. */
export function recipeSeedParams(seed: string, tuning = MATERIAL_TUNING): { offset: [number, number, number]; tone: number } {
  const r = seededRandom(hashString(`mat:${seed}`));
  const offset: [number, number, number] = [r() * 40, r() * 40, r() * 40];
  return { offset, tone: 1 + (r() * 2 - 1) * tuning.toneSpread };
}

// ---- GLSL -----------------------------------------------------------------------------------------------------------------

const NOISE_GLSL = `
float mtH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float mtN(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(mtH(i), mtH(i + vec3(1.0, 0.0, 0.0)), f.x), mix(mtH(i + vec3(0.0, 1.0, 0.0)), mtH(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(mtH(i + vec3(0.0, 0.0, 1.0)), mtH(i + vec3(1.0, 0.0, 1.0)), f.x), mix(mtH(i + vec3(0.0, 1.0, 1.0)), mtH(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
float mtF(vec3 p) { return 0.5 * mtN(p) + 0.3 * mtN(p * 2.07 + 3.1) + 0.2 * mtN(p * 4.3 + 7.7); }
`;

/** Pattern bodies. Inputs: q (noise space), n, n2 (fbm and a second noise), c (colour so far, lit by `lum`), plus `mtRough`, `mtMetal`. */
const PATTERN_GLSL: Record<RecipeId, string> = {
  iron: `float rust = smoothstep(0.56, 0.72, n * 0.55 + n2 * 0.55) * uMtP.y;
c = mix(c, uMtAcc * lum * (0.7 + 0.6 * n2), rust); mtRough += rust * 0.4; mtMetal *= 1.0 - rust * 0.8;
float scr = 1.0 - smoothstep(0.0, 0.03, abs(mtN(q * 7.0 + 2.0) - 0.5)); c *= 1.0 - 0.18 * scr;`,
  bronze: `float low = 1.0 - smoothstep(-0.1, 1.0, vMtPos.y / uMtP.w);
float verd = smoothstep(0.62, 0.9, n2 * 0.8 + (n - 0.5) * 0.3 + low * 0.4) * uMtP.y;
c = mix(c, uMtAcc * lum * (0.75 + 0.5 * n), verd); mtRough += verd * 0.35; mtMetal *= 1.0 - verd * 0.9;`,
  stone: `float crack = (1.0 - smoothstep(0.0, 0.028, abs(n - 0.5))) * uMtP.y;
c *= 1.0 - 0.65 * crack; c = mix(c, uMtAcc * lum, smoothstep(0.55, 0.8, n2) * 0.45);
float sp = step(0.84, mtN(q * 9.0 + 5.0)); c = mix(c, uMtAcc2 * lum * 2.0 + 0.1, sp * 0.4);`,
  marble: `float vein = 1.0 - smoothstep(0.0, 0.1, abs(sin((q.x * 1.3 + q.y * 0.9 + q.z * 0.5) * 3.0 + n * 6.0)));
float vein2 = 1.0 - smoothstep(0.0, 0.05, abs(sin((q.y * 1.7 - q.z * 1.1) * 4.0 + n2 * 5.0)));
c = mix(c, uMtAcc * lum, (vein * 0.85 + vein2 * 0.45) * uMtP.y); c = mix(c, uMtAcc2 * lum, smoothstep(0.55, 0.85, n2) * 0.35);`,
  clay: `float sm = mtN(vec3(q.x * 2.6, q.y * 0.35, q.z * 2.6) + 4.0); c = mix(c, uMtAcc2 * lum, smoothstep(0.5, 0.8, sm) * 0.55); c *= 0.9 + 0.2 * sm;
float crk = (1.0 - smoothstep(0.0, 0.022, abs(n2 - 0.5))) * uMtP.y; c = mix(c, uMtAcc * lum * 0.6, crk);`,
  flesh: `vec3 g = q * 0.9 + n * 0.4; vec3 id = floor(g); vec3 ff = fract(g); float h = mtH(id + 1.7);
vec3 tone = mix(mix(uMtBase, uMtAcc, step(0.34, h)), uMtAcc2, step(0.67, h)); c = tone * lum * uMtSeed.w * (0.9 + 0.2 * n);
float e = min(min(min(ff.x, 1.0 - ff.x), min(ff.y, 1.0 - ff.y)), min(ff.z, 1.0 - ff.z));
float seam = 1.0 - smoothstep(0.018, 0.05, e); c = mix(c, vec3(0.05, 0.03, 0.04), seam * uMtP.y);`,
  wood: `float gr = 0.5 + 0.5 * sin(q.x * 5.0 + q.z * 1.2 + n * 7.0); c = mix(c, uMtAcc * lum, smoothstep(0.35, 0.95, gr) * 0.7 * uMtP.y);
c = mix(c, uMtAcc2 * lum, smoothstep(0.6, 0.85, n2) * 0.3);`,
  crystal: `c = mix(c, uMtAcc * lum, smoothstep(0.55, 0.85, n2) * 0.4); c = mix(c, uMtAcc2 * lum, (1.0 - n) * 0.35);`,
  gilded: `float tarn = smoothstep(0.55, 0.85, n2 * 0.7 + n * 0.4) * uMtP.y;
c = mix(c, uMtAcc * lum, tarn * 0.55);
float flk = step(0.86, mtN(q * 3.4 + 1.3)) * (0.5 + 0.5 * mtN(q * 9.0)); c = mix(c, uMtAcc2 * lum * 1.15, flk * 0.35);
mtRough += tarn * 0.2;`,
  bone: `float pit = smoothstep(0.62, 0.8, mtN(q * 3.2 + 9.0)) * uMtP.y; c = mix(c, uMtAcc * lum, pit * 0.8);
c = mix(c, uMtAcc2 * lum, smoothstep(0.45, 0.75, n2) * 0.35);`,
};

/** Variables of the recipe's colour code: `lum` (the model's own light/dark), then `c`. */
function colourGLSL(recipe: MaterialRecipe, noise: boolean): string {
  const fields = noise
    ? `vec3 q = vMtPos * uMtP.x + uMtSeed.xyz; float n = mtF(q); float n2 = mtN(q * 2.7 + 7.3);`
    : 'vec3 q = vec3(0.0); float n = 0.5; float n2 = 0.5;';
  return `{
float mtL = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
float lum = (0.62 + 0.75 * sqrt(mtL)) * uMtSeed.w;
mtRough = uMtRM.x; mtMetal = uMtRM.y;
${fields}
vec3 c = uMtBase * lum * (0.82 + 0.36 * n);
${noise ? PATTERN_GLSL[recipe.pattern] : ''}
diffuseColor.rgb = mix(diffuseColor.rgb, c, uMtMix);
diffuseColor.a *= uMtAlpha;
}`;
}

interface ShaderLike {
  uniforms: Record<string, { value: unknown }>;
  vertexShader: string;
  fragmentShader: string;
}

const col = (c: number): Color => new Color(c);

/** The GLSL edits, exposed for the unit test. */
export function injectRecipe(shader: ShaderLike, recipe: MaterialRecipe, seed: { offset: [number, number, number]; tone: number }, noise: boolean): void {
  const u = shader.uniforms;
  u.uMtBase = { value: col(recipe.base) };
  u.uMtAcc = { value: col(recipe.accent) };
  u.uMtAcc2 = { value: col(recipe.accent2) };
  u.uMtP = { value: new Vector4(recipe.scale, recipe.amount, 0, recipe.height) };
  u.uMtRM = { value: new Vector2(recipe.rough, recipe.metal) };
  u.uMtMix = { value: recipe.mix };
  u.uMtAlpha = { value: recipe.alpha };
  u.uMtSeed = { value: new Vector4(seed.offset[0], seed.offset[1], seed.offset[2], seed.tone) };
  u.uMtLight = { value: new Vector3(recipe.sheen, recipe.glow, recipe.edge) };
  const head = `varying vec3 vMtPos; uniform vec3 uMtBase, uMtAcc, uMtAcc2; uniform vec4 uMtP, uMtSeed; uniform vec2 uMtRM; uniform float uMtMix, uMtAlpha; uniform vec3 uMtLight;
float mtRough; float mtMetal;
${noise ? NOISE_GLSL : ''}`;
  const light = `{
  vec3 mtV = normalize(vViewPosition);
  float mtD = clamp(dot(normalize(normal), mtV), 0.0, 1.0);
  float mtFr = 1.0 - mtD;
  float mtUp = clamp(normalize(normal).y * 0.5 + 0.5, 0.0, 1.0);
  vec3 mtTint = mix(uMtBase, vec3(1.0), 0.5 + 0.5 * mtMetal);
  outgoingLight += mtTint * uMtLight.x * (1.0 - mtRough * 0.7) * (pow(mtFr, 3.0) * 0.55 + pow(mtUp, 3.0) * 0.28);
  outgoingLight += uMtAcc * (uMtLight.z * pow(mtFr, 2.2) + uMtLight.y);
${recipe.pattern === 'crystal' && noise ? '  float mtFc = mtH(floor(normalize(normal) * 3.0 + 0.5) + uMtSeed.xyz); outgoingLight += uMtAcc * step(0.8, mtFc) * (0.25 + 0.5 * pow(mtD, 3.0)) * 0.6;' : ''}
}`;
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vMtPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMtPos = position;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${head}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${colourGLSL(recipe, noise)}`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(mtRough, 0.04, 1.0);')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = clamp(mtMetal, 0.0, 1.0);')
    .replace('#include <opaque_fragment>', `${light}\n#include <opaque_fragment>`);
}

// ---- applying -------------------------------------------------------------------------------------------------------------

const lit = (m: Material): boolean => {
  const k = m as Material & { isMeshStandardMaterial?: boolean; isMeshLambertMaterial?: boolean; isMeshPhongMaterial?: boolean };
  return !!(k.isMeshStandardMaterial || k.isMeshLambertMaterial || k.isMeshPhongMaterial);
};

/** Key part for the program, structure only (values are uniforms). */
export function recipeProgramKey(id: RecipeId, noise: boolean): string {
  return `mat:${id}:${noise ? 'n' : 'f'}`;
}

export interface AppliedRecipe {
  /** How many materials were patched. */
  count: number;
  /** Puts the patched materials back as they were. */
  remove(): void;
}

export interface ApplyOptions {
  /** Seeds the per-instance noise offset and tone (creature id, object id...). Default: the recipe id. */
  seed?: string;
  /** Tier used to pick the noise or flat variant (default: the current creature-look tier). */
  quality?: QualityLevel;
  /** Overrides the recipe's repaint strength (0..1): a light touch keeps more of a detailed model's own colours. */
  mix?: number;
  /** Overrides on the recipe's colours and sheen (a metal other than the recipe's own: silver, copper, brass). */
  tune?: Partial<Pick<MaterialRecipe, 'base' | 'accent' | 'accent2' | 'rough' | 'metal' | 'sheen'>>;
  /** Materials whose name matches are left alone (horns, eyes). */
  skip?: RegExp;
}

/** Patches one lit material in place. Returns an undo, or null when the material cannot take it. */
export function patchRecipe(mat: Material, id: RecipeId, opts: ApplyOptions = {}, tuning = MATERIAL_TUNING): (() => void) | null {
  if (!tuning.enabled || !lit(mat)) return null;
  const recipe = opts.tune ? { ...MATERIAL_RECIPES[id], ...opts.tune } : MATERIAL_RECIPES[id];
  const noise = tuning.noiseTiers[opts.quality ?? currentLookQuality()];
  const seed = recipeSeedParams(opts.seed ?? id, tuning);
  const prevCompile = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  const prevTransparent = mat.transparent;
  mat.onBeforeCompile = (shader, renderer) => {
    prevCompile?.call(mat, shader, renderer);
    injectRecipe(shader as ShaderLike, opts.mix === undefined ? recipe : { ...recipe, mix: opts.mix }, seed, noise);
  };
  const mine = recipeProgramKey(id, noise);
  mat.customProgramCacheKey = () => `${prevKey.call(mat)}|${mine}`;
  if (recipe.alpha < 1) mat.transparent = true;
  mat.needsUpdate = true;
  return () => {
    mat.onBeforeCompile = prevCompile;
    mat.customProgramCacheKey = prevKey;
    mat.transparent = prevTransparent;
    mat.needsUpdate = true;
  };
}

/**
 * Wears a recipe: every mesh material under the figure (or any Object3D) is patched in place, so the figure's own flash/fade/shade
 * material list stays valid. Use it for constructs, stone statues, and petrified creatures: `applyMaterialRecipe(figure, 'stone')`.
 * Call `remove()` on the result to undo (a petrified creature restored).
 */
export function applyMaterialRecipe(target: Object3D | { root: Object3D }, id: RecipeId, opts: ApplyOptions = {}): AppliedRecipe {
  const root: Object3D = 'root' in target ? target.root : target;
  const undo: (() => void)[] = [];
  const seen = new Set<Material>();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || mesh.userData.creatureOutline) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (seen.has(m)) continue;
      seen.add(m);
      if (opts.skip?.test(m.name)) continue;
      const u = patchRecipe(m, id, opts);
      if (u) undo.push(u);
    }
  });
  return {
    count: undo.length,
    remove() {
      for (const u of undo) u();
      undo.length = 0;
    },
  };
}

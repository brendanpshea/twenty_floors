/**
 * Generated surfaces, the GPU half: turns the tiles and the mask of surfaceGen.ts into textures and patches the floor material
 * (vertex-coloured Lambert, one per floor) to use them. Every theme has a set (surfaceSets.ts); see surfaceGen.ts for the tiers.
 *
 * Layers, by tier (low / medium / high):
 *  1. Albedo tiles (128 / 256 / 512 px; 3 / 4 / 4 floor and 2 wall variants), in one texture array generated lazily the first time a
 *     theme is used and cached per theme and tier (the last SURFACE_TUNING.cacheSets are kept, floors share them). A floor tile spans
 *     two cells in world space with no rotation and a variant per tile, so the stone pattern runs on across cell edges; walls tile in
 *     world space along the wall and up it, a variant per wall tile. Variants only differ away from the tile border (surfaceGen.ts),
 *     so tiles meet cleanly. The tile multiplies the vertex colour, so the palette, baked light and AO stay as they were.
 *  2. Normal map (medium, high): a second texture array; the slopes tilt the surface normal in the shader, so the torch and brazier
 *     point lights and the key light rake across the mortar and cracks. No tangents: the frame is the world axes.
 *  3. Material mask (medium, high): a small RGBA texture, 4 texels a cell: damp and moss, wear, soot, grime, dust. Low skips it
 *     (the vertex-colour wear of floorBuilder stays on low).
 *  4. Grade: a per-theme tone curve in the renderer's own tone mapping (all tiers), a soft highlight knee on the lit surfaces, and the
 *     cavity term of the bake (bake.ts).
 *  5. High: instanced rubble and bone chips along the walls (surfaceRubble.ts; not here).
 * Everything is deterministic per floor seed and freed with the floor (`dispose`).
 */
import { ClampToEdgeWrapping, DataArrayTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, Material as MaterialBase, NoColorSpace, RGBAFormat, RepeatWrapping, ShaderChunk, UnsignedByteType, CustomToneMapping, NeutralToneMapping } from 'three';
import type { Material, Object3D, WebGLRenderer } from 'three';
import type { WebGLProgramParametersWithUniforms } from 'three';
import type { FloorPlan, QualityLevel, ThemeId } from '../core/types';
import type { ResolvedWear, WearFields } from './floorWear';
import {
  ALBEDO_SCALE,
  FLOOR_TILE_WORLD,
  SLOPE_RANGE,
  SURFACE_TUNING,
  WALL_TILE_WORLD,
  computeSurfaceMask,
  genSurfaceTiles,
  surfaceSetFor,
  surfacesFor,
} from './surfaceGen';
import type { SurfaceSet, SurfaceTier } from './surfaceGen';

export interface SurfaceStats {
  tier: QualityLevel;
  res: number;
  floorVariants: number;
  wallVariants: number;
  normals: boolean;
  mask: boolean;
  /** Generation time on the CPU (tiles, then mask), milliseconds; the tiles are 0 when this theme's set was already cached. */
  tilesMs: number;
  maskMs: number;
  /** The tile textures came from the cache. */
  cached: boolean;
  /** Texture memory uploaded, bytes (with mips). */
  bytes: number;
}

export interface Surfaces {
  /** Patch the floor material: call after the fog-of-war patch (this wraps its onBeforeCompile). */
  apply(mat: Material): void;
  readonly stats: SurfaceStats;
  /** The mask draws grime, damp, soot and wear: the vertex-colour versions are left out. */
  readonly maskActive: boolean;
  /** Walls have a generated surface too (foliage walls do not): their baked height bands are the lighter ones. */
  readonly wallActive: boolean;
  dispose(): void;
}

const seedOf = (plan: FloorPlan): number => (Math.imul(plan.seed | 0, 0x9e3779b1) >>> 0) / 4294967296;

// ---- the texture cache ---------------------------------------------------------------------------------------------

/** A theme's generated tile textures at one tier, shared by every floor of that theme. */
interface CachedSet {
  key: string;
  albedo: DataArrayTexture;
  normal: DataArrayTexture | null;
  bytes: number;
  tilesMs: number;
  /** Floors using it right now: an entry is freed only when nothing does. */
  refs: number;
}

const cache = new Map<string, CachedSet>(); // insertion order = least recently used first

const tileTexture = (data: Uint8Array, res: number, layers: number, tierName: QualityLevel): DataArrayTexture => {
  const tex = new DataArrayTexture(data, res, res, layers);
  tex.format = RGBAFormat;
  tex.type = UnsignedByteType;
  tex.colorSpace = NoColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = tierName === 'high' ? 8 : 4;
  tex.needsUpdate = true;
  return tex;
};

/** Frees the least recently used unreferenced entries beyond SURFACE_TUNING.cacheSets. */
function trimCache(): void {
  for (const [key, e] of cache) {
    if (cache.size <= SURFACE_TUNING.cacheSets) break;
    if (e.refs > 0) continue;
    e.albedo.dispose();
    e.normal?.dispose();
    cache.delete(key);
  }
}

/** Generated lazily on the first floor of a theme and tier, then reused. */
function acquireSet(theme: ThemeId, set: SurfaceSet, tier: SurfaceTier, tierName: QualityLevel): { entry: CachedSet; cached: boolean } {
  const key = `${theme}:${tierName}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key); // move to the most recent end
    cache.set(key, hit);
    hit.refs++;
    return { entry: hit, cached: true };
  }
  const t0 = performance.now();
  const tiles = genSurfaceTiles(set, tier);
  const tilesMs = performance.now() - t0;
  const res = tier.res;
  const pack = (pick: (t: (typeof tiles)[number]) => Uint8Array): Uint8Array => {
    const data = new Uint8Array(res * res * 4 * tiles.length);
    tiles.forEach((t, i) => data.set(pick(t), i * res * res * 4));
    return data;
  };
  const albedo = tileTexture(pack((t) => t.albedo), res, tiles.length, tierName);
  const normal = tier.normals ? tileTexture(pack((t) => t.normal), res, tiles.length, tierName) : null;
  const bytes = Math.round(res * res * 4 * tiles.length * (4 / 3) * (normal ? 2 : 1));
  const entry: CachedSet = { key, albedo, normal, bytes, tilesMs, refs: 1 };
  cache.set(key, entry);
  trimCache();
  return { entry, cached: false };
}

/** What the cache holds (preview and tests). */
export const surfaceCacheInfo = (): { keys: string[]; bytes: number } => ({ keys: [...cache.keys()], bytes: [...cache.values()].reduce((a, e) => a + e.bytes, 0) });

/** Frees every cached texture that no floor uses (tests; the game lets the cache trim itself). */
export function clearSurfaceCache(): void {
  for (const [key, e] of cache) {
    if (e.refs > 0) continue;
    e.albedo.dispose();
    e.normal?.dispose();
    cache.delete(key);
  }
}

/** Makes the tile textures (cached per theme and tier) and the mask for a floor; null when this theme has no surfaces (or they are switched off). */
export function createSurfaces(plan: FloorPlan, theme: ThemeId, tierName: QualityLevel, wearData: { fields: WearFields; wear: ResolvedWear } | null): Surfaces | null {
  const cfg = surfacesFor(theme, tierName);
  if (!cfg) return null;
  const { set, tier } = cfg;
  const { entry, cached } = acquireSet(theme, set, tier, tierName);
  const { albedo, normal } = entry;
  let bytes = entry.bytes;
  let mask: DataTexture | null = null;
  let maskMs = 0;
  let maskSize: [number, number] = [1, 1];
  if (tier.mask && wearData) {
    const t1 = performance.now();
    const m = computeSurfaceMask(plan, wearData.fields, wearData.wear, set);
    maskMs = performance.now() - t1;
    mask = new DataTexture(m.data, m.w, m.h, RGBAFormat, UnsignedByteType);
    mask.colorSpace = NoColorSpace;
    mask.minFilter = LinearFilter;
    mask.magFilter = LinearFilter;
    mask.wrapS = ClampToEdgeWrapping;
    mask.wrapT = ClampToEdgeWrapping;
    mask.generateMipmaps = false;
    mask.needsUpdate = true;
    maskSize = [m.w, m.h];
    bytes += m.data.length;
  }
  const floorVariants = tier.floorVariants;
  const wallVariants = set.wall ? tier.wallVariants : 0;
  const stats: SurfaceStats = { tier: tierName, res: tier.res, floorVariants, wallVariants, normals: tier.normals, mask: !!mask, tilesMs: cached ? 0 : entry.tilesMs, maskMs, cached, bytes };
  const seed = seedOf(plan) * 97 + (set.seed % 997);
  let released = false;
  return {
    stats,
    maskActive: !!mask,
    wallActive: wallVariants > 0,
    apply(mat: Material): void {
      patchMaterial(mat, { albedo, normal, mask, maskSize, floorVariants, wallVariants, normalStrength: SURFACE_TUNING.normalStrength, set, seed, floorW: FLOOR_TILE_WORLD, wallW: WALL_TILE_WORLD });
    },
    dispose(): void {
      mask?.dispose();
      if (released) return;
      released = true;
      entry.refs--;
      trimCache();
    },
  };
}

interface PatchArgs {
  albedo: DataArrayTexture;
  normal: DataArrayTexture | null;
  mask: DataTexture | null;
  maskSize: [number, number];
  floorVariants: number;
  wallVariants: number;
  normalStrength: number;
  set: SurfaceSet;
  seed: number;
  floorW: number;
  wallW: number;
}

const VERT_DECL = `
varying vec3 vSWPos;
varying vec3 vSWNrm;
varying float vSWBase;
`;

const FRAG_DECL = (a: PatchArgs): string => `
uniform highp sampler2DArray uSurfA;
${a.normal ? 'uniform highp sampler2DArray uSurfN;' : ''}
${a.mask ? 'uniform sampler2D uSurfM;\nuniform vec2 uSurfMS;' : ''}
uniform vec4 uSurfP;   // floor layers, wall layers, seed, normal strength
uniform vec4 uSurfP2;  // knee
uniform vec3 uSurfMoss;
varying vec3 vSWPos;
varying vec3 vSWNrm;
varying float vSWBase;
float swHash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030) + uSurfP.z);
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
float swNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(swHash(i), swHash(i + vec2(1.0, 0.0)), f.x), mix(swHash(i + vec2(0.0, 1.0)), swHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Surface state shared by the colour stage and the normal stage.
vec3 swNw;       // geometric world normal
vec3 swU;        // world direction of the tile's u axis
vec3 swV;        // world direction of the tile's v axis
float swKind;    // 0 none (wall cap), 1 floor, 2 wall
vec4 swNrm;      // sampled normal texel (slopes in rg, cavity b)
float swStrength = 0.0;
// Soft shoulder on luminance above the knee, hue kept: lit surfaces approach white slowly instead of clipping.
vec3 swKnee(vec3 c) {
  float k = uSurfP2.x;
  float l = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
  if (k <= 0.0 || l <= k) return c;
  float top = 1.35 - k;
  return c * ((k + top * (1.0 - exp(-(l - k) / top))) / l);
}
`;

const FRAG_COLOR = (a: PatchArgs): string => `
{
  swNw = normalize(vSWNrm);
  float swWallCell = step(-500.0, vSWBase);
  float swUp = swNw.y;
  swKind = swUp > 0.7 ? (swWallCell > 0.5 ? 0.0 : 1.0) : 2.0;
  if (swKind > 0.5 && (swKind < 1.5 || uSurfP.y > 0.5)) {
    vec2 uvc;
    vec2 dx;
    vec2 dy;
    float layer;
    vec3 nh = vec3(0.0, 0.0, 1.0);
    if (swKind < 1.5) {
      // World space, no rotation: a tile spans two cells, so the stones run on across cell edges inside it, and tiles of
      // different variants meet cleanly (the generator fades what differs towards the tile border).
      vec2 lp = vSWPos.xz / ${a.floorW.toFixed(3)};
      float h = swHash(floor(lp) * 1.7 + 11.0);
      layer = floor(h * uSurfP.x);
      uvc = fract(lp);
      dx = dFdx(lp);
      dy = dFdy(lp);
      swU = vec3(1.0, 0.0, 0.0);
      swV = vec3(0.0, 0.0, 1.0);
    } else {
      nh = normalize(vec3(swNw.x, 0.0, swNw.z));
      vec3 U = vec3(nh.z, 0.0, -nh.x);
      vec2 wp = vec2(dot(vSWPos, U), vSWPos.y) / ${a.wallW.toFixed(3)};
      vec2 tile = floor(wp);
      float h = swHash(tile * 3.1 + floor(dot(vSWPos, nh) * 0.5) * 7.3 + 5.0);
      layer = uSurfP.x + floor(h * uSurfP.y);
      uvc = fract(wp);
      dx = dFdx(wp);
      dy = dFdy(wp);
      swU = U;
      swV = vec3(0.0, 1.0, 0.0);
    }
    vec4 al = textureGrad(uSurfA, vec3(uvc, layer), dx, dy);
    vec3 mul = al.rgb * ${ALBEDO_SCALE.toFixed(3)};
    ${a.normal ? 'swNrm = textureGrad(uSurfN, vec3(uvc, layer), dx, dy);' : 'swNrm = vec4(0.5, 0.5, 1.0, 0.5);'}
    float cav = ${a.normal ? 'swNrm.b' : '1.0'};
    float wornK = 0.0;
    float dustK = 0.0;
    vec3 rgb = diffuseColor.rgb * mul;
    // Low-frequency tone drift in the world, so the same tile never repeats as the same colour.
    float drift = swNoise(vSWPos.xz * 0.37 + vSWPos.y * 0.5);
    rgb *= 0.92 + 0.16 * drift;
${a.mask ? `
    // The material mask. A wall reads the floor in front of it, and its layers climb only a little way up.
    vec2 mp = vSWPos.xz + (swKind > 1.5 ? nh.xz * 0.35 : vec2(0.0));
    vec4 mk = texture(uSurfM, mp * uSurfMS);
    float hr = swKind > 1.5 ? max(vSWPos.y - vSWBase, 0.0) : 0.0;
    float fDamp = mk.r * (1.0 - smoothstep(0.1, 1.1, hr));
    float fSoot = mk.b * (1.0 - smoothstep(0.2, 1.5, hr));
    float fGrime = max(0.5 - mk.a, 0.0) * 2.0 * (1.0 - smoothstep(0.0, 0.7, hr));
    float fDust = max(mk.a - 0.5, 0.0) * 2.0 * (swKind < 1.5 ? 1.0 : 0.0);
    wornK = mk.g * (swKind < 1.5 ? 1.0 : 0.0);
    dustK = fDust;
    float lum = dot(rgb, vec3(0.3333));
    float mn = swNoise(vSWPos.xz * 3.3 + vSWPos.y * 2.0) * 0.6 + swNoise(vSWPos.xz * 9.1 - vSWPos.y * 5.0) * 0.4;
    // Moss grows in the crevices of damp stone.
    float moss = smoothstep(0.42, 0.78, fDamp * (0.55 + 1.1 * (1.0 - cav)) + (mn - 0.5) * 0.55);
    rgb *= 1.0 - 0.28 * fDamp;
    rgb = mix(rgb, uSurfMoss * (lum * 1.25 + 0.02) * (0.7 + 0.6 * mn), moss * 0.8);
    rgb *= mix(vec3(1.0), vec3(0.5, 0.46, 0.44), fSoot * 0.85);
    rgb *= 1.0 - fGrime * (0.5 + 0.2 * mn) * 0.75;
    rgb *= 1.0 + 0.1 * wornK;
    rgb = mix(rgb, vec3(lum * 1.12 + 0.03), fDust * 0.4);
` : ''}
    diffuseColor.rgb = rgb;
    swStrength = uSurfP.w * (1.0 - 0.75 * wornK) * (1.0 - 0.6 * dustK);
  }
}
`;

const FRAG_NORMAL = `
${'' /* the perturbed normal, in view space */}
if (swKind > 0.5 && swStrength > 0.0) {
  vec2 sl = (swNrm.rg * 2.0 - 1.0) * ${SLOPE_RANGE.toFixed(1)} * swStrength;
  vec3 np = normalize(swNw + swU * sl.x + swV * sl.y);
  normal = normalize((viewMatrix * vec4(np, 0.0)).xyz);
}
`;

function patchMaterial(mat: Material, a: PatchArgs): void {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer: WebGLRenderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.uSurfA = { value: a.albedo };
    if (a.normal) shader.uniforms.uSurfN = { value: a.normal };
    if (a.mask) {
      shader.uniforms.uSurfM = { value: a.mask };
      shader.uniforms.uSurfMS = { value: [1 / (a.maskSize[0] / 4 * 2), 1 / (a.maskSize[1] / 4 * 2)] };
    }
    shader.uniforms.uSurfP = { value: [a.floorVariants, a.wallVariants, a.seed, a.normalStrength] };
    shader.uniforms.uSurfP2 = { value: [a.set.grade.knee, 0, 0, 0] };
    shader.uniforms.uSurfMoss = { value: a.set.moss };
    let v = shader.vertexShader;
    v = v.replace('#include <common>', `#include <common>\n${VERT_DECL}`);
    v = v.replace('#include <fog_vertex>', `#include <fog_vertex>\nvSWPos = (modelMatrix * vec4(position, 1.0)).xyz;\nvSWNrm = normalize(mat3(modelMatrix) * objectNormal);\nvSWBase = wbase;`);
    shader.vertexShader = v;
    let f = shader.fragmentShader;
    f = f.replace('#include <common>', `#include <common>\n${FRAG_DECL(a)}`);
    f = f.replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_COLOR(a)}`);
    f = f.replace('#include <opaque_fragment>', `#include <opaque_fragment>\ngl_FragColor.rgb = swKnee(gl_FragColor.rgb);`);
    if (a.normal) f = f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAG_NORMAL}`);
    shader.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `${prevKey()}-surf${a.normal ? 'n' : ''}${a.mask ? 'm' : ''}${a.wallVariants ? 'w' : ''}`;
}

// ---- grade ---------------------------------------------------------------------------------------------------------

/** Which grade the renderer's tone mapping carries now: a theme id, or '' for the plain Neutral curve. */
let gradeInstalled = '';

const gradeGlsl = (set: SurfaceSet): string => {
  const g = set.grade;
  const f = (n: number): string => n.toFixed(4);
  return `vec3 CustomToneMapping( vec3 color ) {
	color = NeutralToneMapping( color );
	float l = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
	color = mix( vec3( l ), color, ${f(g.saturation)} );
	color = max( color - ${f(g.blackPoint)}, 0.0 ) * ( 1.0 / ( 1.0 - ${f(g.blackPoint)} ) );
	color = mix( color * vec3( ${f(g.shadowTint[0])}, ${f(g.shadowTint[1])}, ${f(g.shadowTint[2])} ), color, smoothstep( 0.0, 0.45, l ) );
	color = mix( color, color * color * ( 3.0 - 2.0 * color ), ${f(g.contrast)} );
	return clamp( color, 0.0, 1.0 );
}`;
};

// three keys compiled programs without looking at the shader chunk text, so a grade swapped in the chunk would be ignored by every
// program already compiled. Folding the installed grade into each material's program key makes the next compile pick up the new chunk.
const baseProgramKey = MaterialBase.prototype.customProgramCacheKey;
MaterialBase.prototype.customProgramCacheKey = function (this: Material): string {
  return gradeInstalled ? `${baseProgramKey.call(this)}|grade:${gradeInstalled}` : baseProgramKey.call(this);
};

/**
 * The theme's colour grade, in the renderer's tone mapping (no extra pass, a few ALU per pixel, all tiers): every theme has its own
 * mood in SURFACE_SETS (crypt cool and desaturated with deep blacks, hell hot and contrasty, ...). The grade is spliced into three's
 * CustomToneMapping chunk, which is global, so changing theme recompiles the materials of `scene` (a few programs, once per theme change).
 * With surfaces or the grade switched off the plain Neutral curve is back.
 */
export function applyGrade(gl: WebGLRenderer, theme: ThemeId, scene?: Object3D): void {
  const set = surfaceSetFor(theme);
  if (!set || !SURFACE_TUNING.enabled || !SURFACE_TUNING.grade) {
    gl.toneMapping = NeutralToneMapping;
    gl.toneMappingExposure = 1.0;
    return;
  }
  gl.toneMapping = CustomToneMapping;
  gl.toneMappingExposure = set.grade.exposure;
  if (gradeInstalled === theme) return;
  const src = ShaderChunk.tonemapping_pars_fragment;
  const start = src.indexOf('vec3 CustomToneMapping');
  if (start < 0) return;
  // Replace the identity function (or a previously installed grade) up to the end of the chunk.
  ShaderChunk.tonemapping_pars_fragment = `${src.slice(0, start)}${gradeGlsl(set)}\n`;
  gradeInstalled = theme;
  scene?.traverse((o) => {
    const m = (o as { material?: Material | Material[] }).material;
    if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true;
  });
}

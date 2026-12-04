/**
 * Generated surfaces, the GPU half: turns the tiles and the mask of surfaceGen.ts into textures and patches the floor material
 * (vertex-coloured Lambert, one per floor) to use them. Crypt pilot; see surfaceGen.ts for the table and the tiers.
 *
 * Layers, by tier (low / medium / high):
 *  1. Albedo tiles (128 / 256 / 512 px, 4 / 6 / 8 floor and 2 / 3 / 4 wall variants), in one texture array. A floor cell picks
 *     its variant and quarter turn from a hash of the cell and the set's seed (cell-aligned, so joints hide the change); walls
 *     tile in world space along the wall and up it, a variant per wall tile. The tile multiplies the vertex colour, so the palette,
 *     baked light and AO stay as they were.
 *  2. Normal map (medium, high): a second texture array; the slopes tilt the surface normal in the shader, so the torch and brazier
 *     point lights and the key light rake across the mortar and cracks. No tangents: the frame is the world axes.
 *  3. Material mask (medium, high): a small RGBA texture, 4 texels a cell: damp and moss, wear, soot, grime, dust. Low skips it
 *     (the vertex-colour wear of floorBuilder stays on low).
 *  4. Grade: a per-theme tone curve in the renderer's own tone mapping (all tiers), and the cavity term of the bake (bake.ts).
 *  5. High: instanced rubble and bone chips along the walls (surfaceRubble.ts; not here).
 * Everything is deterministic per floor seed and freed with the floor (`dispose`).
 */
import { ClampToEdgeWrapping, DataArrayTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, RepeatWrapping, ShaderChunk, UnsignedByteType, CustomToneMapping, NeutralToneMapping } from 'three';
import type { Material, WebGLRenderer } from 'three';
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
  genFloorTile,
  genWallTile,
  surfaceSetFor,
  surfacesFor,
} from './surfaceGen';
import type { SurfaceSet, SurfaceTier, Tile } from './surfaceGen';

export interface SurfaceStats {
  tier: QualityLevel;
  res: number;
  floorVariants: number;
  wallVariants: number;
  normals: boolean;
  mask: boolean;
  /** Generation time on the CPU (tiles, then mask), milliseconds. */
  tilesMs: number;
  maskMs: number;
  /** Texture memory uploaded, bytes (with mips). */
  bytes: number;
}

export interface Surfaces {
  /** Patch the floor material: call after the fog-of-war patch (this wraps its onBeforeCompile). */
  apply(mat: Material): void;
  readonly stats: SurfaceStats;
  /** The mask draws grime, damp, soot and wear: the vertex-colour versions are left out. */
  readonly maskActive: boolean;
  dispose(): void;
}

const seedOf = (plan: FloorPlan): number => (Math.imul(plan.seed | 0, 0x9e3779b1) >>> 0) / 4294967296;

/** Makes the tile textures and the mask for a floor; null when this theme has no surfaces (or they are switched off). */
export function createSurfaces(plan: FloorPlan, theme: ThemeId, tierName: QualityLevel, wearData: { fields: WearFields; wear: ResolvedWear } | null): Surfaces | null {
  const cfg = surfacesFor(theme, tierName);
  if (!cfg) return null;
  const { set, tier } = cfg;
  const t0 = performance.now();
  const tiles: Tile[] = [];
  for (let i = 0; i < tier.floorVariants; i++) tiles.push(genFloorTile(set, i, tier.res, tier.normals));
  for (let i = 0; i < tier.wallVariants; i++) tiles.push(genWallTile(set, i, tier.res, tier.normals));
  const tilesMs = performance.now() - t0;
  const res = tier.res;
  const layers = tiles.length;
  const mk = (pick: (t: Tile) => Uint8Array): DataArrayTexture => {
    const data = new Uint8Array(res * res * 4 * layers);
    tiles.forEach((t, i) => data.set(pick(t), i * res * res * 4));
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
  const albedo = mk((t) => t.albedo);
  const normal = tier.normals ? mk((t) => t.normal) : null;
  let bytes = res * res * 4 * layers * (4 / 3) * (normal ? 2 : 1);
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
  const stats: SurfaceStats = { tier: tierName, res, floorVariants: tier.floorVariants, wallVariants: tier.wallVariants, normals: tier.normals, mask: !!mask, tilesMs, maskMs, bytes: Math.round(bytes) };
  const seed = seedOf(plan) * 97 + (set.seed % 997);
  const floorW = FLOOR_TILE_WORLD;
  const wallW = WALL_TILE_WORLD;
  return {
    stats,
    maskActive: !!mask,
    apply(mat: Material): void {
      patchMaterial(mat, { albedo, normal, mask, maskSize, tier, set, seed, floorW, wallW, wallBase: tier.floorVariants });
    },
    dispose(): void {
      albedo.dispose();
      normal?.dispose();
      mask?.dispose();
    },
  };
}

interface PatchArgs {
  albedo: DataArrayTexture;
  normal: DataArrayTexture | null;
  mask: DataTexture | null;
  maskSize: [number, number];
  tier: SurfaceTier;
  set: SurfaceSet;
  seed: number;
  floorW: number;
  wallW: number;
  wallBase: number;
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
`;

const FRAG_COLOR = (a: PatchArgs): string => `
{
  swNw = normalize(vSWNrm);
  float swWallCell = step(-500.0, vSWBase);
  float swUp = swNw.y;
  swKind = swUp > 0.7 ? (swWallCell > 0.5 ? 0.0 : 1.0) : 2.0;
  if (swKind > 0.5) {
    vec2 uvc;
    vec2 dx;
    vec2 dy;
    float layer;
    mat2 M = mat2(1.0, 0.0, 0.0, 1.0);
    vec3 nh = vec3(0.0, 0.0, 1.0);
    if (swKind < 1.5) {
      vec2 lp = vSWPos.xz / ${a.floorW.toFixed(3)};
      vec2 cell = floor(lp);
      float h = swHash(cell * 1.7 + 11.0);
      layer = floor(h * uSurfP.x);
      float rot = floor(fract(h * 17.31) * 4.0);
      if (rot < 0.5) M = mat2(1.0, 0.0, 0.0, 1.0);
      else if (rot < 1.5) M = mat2(0.0, 1.0, -1.0, 0.0);
      else if (rot < 2.5) M = mat2(-1.0, 0.0, 0.0, -1.0);
      else M = mat2(0.0, -1.0, 1.0, 0.0);
      uvc = M * (fract(lp) - 0.5) + 0.5;
      dx = M * dFdx(lp);
      dy = M * dFdy(lp);
      // The tile's u axis, in the world: M is a rotation, so its inverse is the transpose.
      vec2 ux = vec2(M[0][0], M[1][0]);
      vec2 vx = vec2(M[0][1], M[1][1]);
      swU = vec3(ux.x, 0.0, ux.y);
      swV = vec3(vx.x, 0.0, vx.y);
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
    shader.uniforms.uSurfP = { value: [a.tier.floorVariants, a.tier.wallVariants, a.seed, SURFACE_TUNING.normalStrength] };
    shader.uniforms.uSurfMoss = { value: a.set.moss };
    let v = shader.vertexShader;
    v = v.replace('#include <common>', `#include <common>\n${VERT_DECL}`);
    v = v.replace('#include <fog_vertex>', `#include <fog_vertex>\nvSWPos = (modelMatrix * vec4(position, 1.0)).xyz;\nvSWNrm = normalize(mat3(modelMatrix) * objectNormal);\nvSWBase = wbase;`);
    shader.vertexShader = v;
    let f = shader.fragmentShader;
    f = f.replace('#include <common>', `#include <common>\n${FRAG_DECL(a)}`);
    f = f.replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_COLOR(a)}`);
    if (a.normal) f = f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAG_NORMAL}`);
    shader.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `${prevKey()}-surf${a.normal ? 'n' : ''}${a.mask ? 'm' : ''}`;
}

// ---- grade ---------------------------------------------------------------------------------------------------------

let gradeInstalledFor: ThemeId | null = null;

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

/**
 * The theme's colour grade, in the renderer's tone mapping (no extra pass, a few ALU per pixel, all tiers): crypt is cooler,
 * a little desaturated, with deeper blacks. Themes without surfaces get the plain Neutral curve back. The grade is spliced into
 * three's CustomToneMapping chunk, which is global: one graded theme at a time (the pilot has one).
 */
export function applyGrade(gl: WebGLRenderer, theme: ThemeId): void {
  const set = surfaceSetFor(theme);
  if (!set || !SURFACE_TUNING.enabled || !SURFACE_TUNING.grade) {
    gl.toneMapping = NeutralToneMapping;
    gl.toneMappingExposure = 1.0;
    return;
  }
  if (gradeInstalledFor !== theme) {
    const src = ShaderChunk.tonemapping_pars_fragment;
    const start = src.indexOf('vec3 CustomToneMapping');
    if (start >= 0) {
      // Replace the identity function (or a previously installed grade) up to the end of the chunk.
      ShaderChunk.tonemapping_pars_fragment = `${src.slice(0, start)}${gradeGlsl(set)}\n`;
      gradeInstalledFor = theme;
    }
  }
  gl.toneMapping = CustomToneMapping;
  gl.toneMappingExposure = set.grade.exposure;
}



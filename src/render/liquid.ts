import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  ShaderMaterial,
} from 'three';
import type { WebGLProgramParametersWithUniforms } from 'three';
import type { QualityLevel } from '../core/types';
import { CellKind } from '../core/types';
import { poolCellClass } from '../core/pools';
import type { PoolCellClass } from '../core/pools';
import { CELL } from './util';
import { timeUniform } from './fow';
import type { Fow } from './fow';

/**
 * Liquids: one shared shader recipe (a MeshLambertMaterial extended with onBeforeCompile, so baked light, fog and the fog-of-war
 * patch still apply) with a parameter set per kind. Everything is procedural: no textures, no per-frame CPU work except uniforms
 * and the small ripple pool. Ice is not a liquid (it stays the solid sheet).
 */
export type LiquidKind = 'water' | 'sewage' | 'marsh' | 'acid' | 'lava' | 'tide';

/** How far from the shore (world units) the depth colouring runs before it is fully deep. */
export const SHORE_RANGE = 3;

export interface LiquidParams {
  /** Colour at the shore (clear, light) and in the middle (deep), as hex (sRGB). */
  shallow: number;
  deep: number;
  foam: number;
  /** Colour reflected at grazing angles. */
  sky: number;
  /** Alpha at the shore and in the middle. */
  alphaShallow: number;
  alphaDeep: number;
  /** Normal perturbation strength, specular strength, glow (emissive) strength. */
  bump: number;
  spec: number;
  glow: number;
}

export const LIQUID_PARAMS: Record<LiquidKind, LiquidParams> = {
  water: { shallow: 0x6fc0c8, deep: 0x1c4f78, foam: 0xe8f6ff, sky: 0xbfe0ff, alphaShallow: 0.42, alphaDeep: 0.82, bump: 0.65, spec: 0.8, glow: 0 },
  sewage: { shallow: 0x7c8a4a, deep: 0x2e3a1a, foam: 0xb8b078, sky: 0x8a9a6a, alphaShallow: 0.7, alphaDeep: 0.95, bump: 0.45, spec: 0.12, glow: 0 },
  marsh: { shallow: 0x587648, deep: 0x1a2a1a, foam: 0xa8c07a, sky: 0x9ab87a, alphaShallow: 0.7, alphaDeep: 0.95, bump: 0.4, spec: 0.1, glow: 0 },
  tide: { shallow: 0x4aa898, deep: 0x0c2e36, foam: 0xa8ece0, sky: 0x78c8c0, alphaShallow: 0.5, alphaDeep: 0.9, bump: 0.5, spec: 0.35, glow: 0.1 },
  acid: { shallow: 0xa8f040, deep: 0x2a8a22, foam: 0xf0ffa0, sky: 0xc8ff80, alphaShallow: 0.8, alphaDeep: 0.95, bump: 0.8, spec: 0.8, glow: 0.35 },
  lava: { shallow: 0xff8a20, deep: 0xff4a08, foam: 0xffd060, sky: 0xff9a40, alphaShallow: 1, alphaDeep: 1, bump: 0, spec: 0, glow: 1 },
};

export const LIQUID_KINDS: readonly LiquidKind[] = ['water', 'sewage', 'marsh', 'acid', 'lava', 'tide'];

/** Which liquid fills a floor's Water cells (ice is not one). Lava is the chasm river, handled separately. */
export function liquidKindOf(look: { liquid?: LiquidKind; ice?: unknown }): LiquidKind | null {
  if (look.ice) return null;
  return look.liquid ?? 'water';
}

/** Water bed below a cell's floor level, and the surface below the lowest cell's level. */
export const WATER_BED_DEPTH = 0.45;
export const WATER_SURFACE_DROP = 0.2;

export interface PoolCellHeights {
  cls: PoolCellClass;
  /** The pool's shared surface Y (the same for every cell of a pool). */
  surface: number;
  /** The visible floor under (or, for an island, in place of) the water. */
  bed: number;
}

/**
 * Heights of one pool cell: every cell of a pool shares one surface (its lowest cell's level minus a small drop); a cell one step
 * above that is a shelf just under the surface, higher ones are islands standing at their own floor level.
 */
export function poolCellHeights(elev: number, minElev: number, step: number): PoolCellHeights {
  const surface = minElev * step - WATER_SURFACE_DROP;
  const cls = poolCellClass(Math.round(elev - minElev));
  const own = elev * step;
  return { cls, surface, bed: cls === 'water' ? own - WATER_BED_DEPTH : cls === 'shelf' ? surface - 0.12 : own };
}

/**
 * Y the highlight quad is given for a water cell (the highlighter adds its own 0.07): on the pool's shared surface, so it is
 * never buried or hovering; islands (no surface) and ice follow the floor instead.
 */
export function highlightYOnLiquid(ground: number, surfaceY: number | undefined, ice: boolean): number {
  if (ice) return ground + 0.15;
  if (surfaceY !== undefined && surfaceY === surfaceY) return surfaceY + 0.02;
  return ground;
}

const isLiquidKind = (k: number): boolean => k === CellKind.Water;

/**
 * Distance to shore per cell, in cells: 0 for non-liquid cells; a liquid cell touching a non-liquid cell (8-neighbourhood,
 * counting the map edge) is 1; each step inward adds 1. Liquid with no shore at all stays at `cap`.
 */
export function shoreDistances(kinds: ArrayLike<number>, W: number, H: number, cap = 8, liquid: (k: number) => boolean = isLiquidKind): Float32Array {
  const d = new Float32Array(W * H);
  const q: number[] = [];
  const isL = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && liquid(kinds[y * W + x]!);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!liquid(kinds[i]!)) continue;
      let edge = false;
      for (let dy = -1; dy <= 1 && !edge; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && !isL(x + dx, y + dy)) { edge = true; break; }
      if (edge) { d[i] = 1; q.push(i); } else d[i] = cap;
    }
  }
  for (let h = 0; h < q.length; h++) {
    const i = q[h]!;
    const x = i % W;
    const y = (i / W) | 0;
    const nd = d[i]! + 1;
    if (nd >= cap) continue;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (!isL(nx, ny)) continue;
        const j = ny * W + nx;
        if (d[j]! > nd) { d[j] = nd; q.push(j); }
      }
    }
  }
  return d;
}

/**
 * World-unit distance from a point to the nearest non-liquid cell (its rectangle), capped at SHORE_RANGE. This is the per-vertex
 * shore attribute: 0 on the water's edge, rising towards the middle of a pool.
 */
export function shoreAt(kinds: ArrayLike<number>, W: number, H: number, px: number, pz: number, liquid: (k: number) => boolean = isLiquidKind): number {
  const cx = Math.floor(px / CELL);
  const cy = Math.floor(pz / CELL);
  const R = Math.ceil(SHORE_RANGE / CELL) + 1;
  let best = SHORE_RANGE;
  for (let y = cy - R; y <= cy + R; y++) {
    for (let x = cx - R; x <= cx + R; x++) {
      if (x >= 0 && y >= 0 && x < W && y < H && liquid(kinds[y * W + x]!)) continue;
      const dx = Math.max(x * CELL - px, 0, px - (x + 1) * CELL);
      const dz = Math.max(y * CELL - pz, 0, pz - (y + 1) * CELL);
      const dd = Math.hypot(dx, dz);
      if (dd < best) best = dd;
    }
  }
  return best;
}

// ---- shaders ---------------------------------------------------------------

const NOISE = `
float lqH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lqN(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lqH(i), lqH(i + vec2(1.0, 0.0)), f.x), mix(lqH(i + vec2(0.0, 1.0)), lqH(i + vec2(1.0, 1.0)), f.x), f.y);
}
float lqF(vec2 p) { return lqN(p) * 0.6 + lqN(p * 2.07 + 5.3) * 0.4; }
`;

/** Marsh film: smoothstep edges on the fbm value (mean about 0.5), giving roughly 35-50% coverage with soft edges. */
export const MARSH_FILM_EDGE: [number, number] = [0.52, 0.66];
/** Slow bounded sway shared by the film pattern and the lily pads (GLSL source, used in both stages). */
const MARSH_DRIFT = `vec2 lqDrift(float t) { return vec2(sin(t * 0.15) * 0.55 + sin(t * 0.063) * 0.25, sin(t * 0.11 + 1.3) * 0.3); }`;
export function marshDrift(t: number): [number, number] {
  return [Math.sin(t * 0.15) * 0.55 + Math.sin(t * 0.063) * 0.25, Math.sin(t * 0.11 + 1.3) * 0.3];
}

const FRAG_HEAD = `#include <common>
uniform float uTime;
uniform vec3 uLqShallow;
uniform vec3 uLqDeep;
uniform vec3 uLqFoam;
uniform vec3 uLqSky;
uniform vec4 uLqA; // alphaShallow, alphaDeep, bump, spec
varying float vShore;
varying vec3 vLqP;
${NOISE}
${MARSH_DRIFT}
float lqHeight(vec2 p, float t) {
  return lqN(p * 1.7 + vec2(t * 0.35, t * 0.21)) * 0.6 + lqN(p * 3.1 + vec2(-t * 0.42, t * 0.3) + 9.1) * 0.4;
}`;

/** The colour stage: everything that decides the colour and opacity, plus the values the lighting stages read. */
function colorStage(kind: LiquidKind, tier: QualityLevel): string {
  const full = tier !== 'low';
  const hi = tier === 'high';
  const lines: string[] = [];
  lines.push(`
vec3 lqNW = vec3(0.0, 1.0, 0.0);
float lqSpec = 0.0;
vec3 lqAdd = vec3(0.0);
if (vShore >= 0.0) {
  vec2 P = vLqP.xz;
  float t = uTime;
  float d = vShore;
  float depth = smoothstep(0.0, ${(2.4).toFixed(2)}, d);
  vec3 col = mix(uLqShallow, uLqDeep, depth);
  float alpha = mix(uLqA.x, uLqA.y, depth);
  float mott = lqN(P * 0.9 + vec2(t * 0.05, t * 0.03));
  col *= 0.88 + 0.24 * mott;`);
  if (full) {
    lines.push(`
  float e = 0.12;
  float h0 = lqHeight(P, t);
  vec2 g = vec2(lqHeight(P + vec2(e, 0.0), t) - h0, lqHeight(P + vec2(0.0, e), t) - h0) / e;
  lqNW = normalize(vec3(-g.x * uLqA.z, 1.0, -g.y * uLqA.z));
  vec3 V = normalize(cameraPosition - vLqP);
  float nv = max(dot(lqNW, V), 0.0);
  float fr = clamp((1.0 - nv - 0.12) * 2.4, 0.0, 1.0);
  col = mix(col, uLqSky * (0.7 + 0.5 * h0), fr * 0.5 * clamp(uLqA.w + 0.3, 0.0, 1.0));
  alpha = min(1.0, alpha + fr * 0.28);
  col *= 0.8 + 0.4 * nv;
  vec3 Hv = normalize(normalize(vec3(-0.35, 0.55, 0.5)) + V);
  float sp = pow(max(dot(lqNW, Hv), 0.0), 70.0);
  float tw = 0.65 + 0.35 * sin(t * 3.1 + P.x * 5.0 + P.y * 3.7);
  lqSpec = sp * tw * uLqA.w * 1.6;
  float shal = 1.0 - smoothstep(0.2, 2.0, d);
  vec2 cq = P * 1.9;
  float ca = sin(cq.x + sin(cq.y * 1.3 + t * 0.9)) + sin(cq.y + sin(cq.x * 1.1 - t * 0.8));
  float caus = pow(clamp(1.0 - abs(ca) * 0.5, 0.0, 1.0), ${hi ? '5.0' : '4.0'});
  lqAdd += uLqShallow * caus * shal * 0.38 * ${kind === 'water' ? '1.0' : kind === 'tide' ? '0.8' : kind === 'acid' ? '0.7' : '0.0'};`);
  }
  // shoreline band, animated
  lines.push(`
  float fn = lqN(P * 3.2 + vec2(t * 0.2, -t * 0.15));
  float reach = 0.28 + 0.12 * sin(t * 1.1 + P.x * 1.7 + P.y * 1.3) + (fn - 0.5) * 0.24;
  float band = 1.0 - smoothstep(reach * 0.55, reach, d);
  float lace = smoothstep(0.38, 0.6, fn + (1.0 - d / max(reach, 0.05)) * 0.35);
  float foam = clamp(band * (0.55 + 0.45 * lace), 0.0, 1.0);
  col = mix(col, uLqFoam, foam * ${kind === 'sewage' || kind === 'marsh' ? '0.55' : '0.9'});
  alpha = mix(alpha, 1.0, foam * 0.85);`);
  if (kind === 'sewage') {
    lines.push(`
  float sc = lqF(P * 0.55 + vec2(t * 0.025, t * 0.012));
  float scum = smoothstep(0.56, 0.7, sc) * (0.4 + 0.6 * smoothstep(0.1, 1.6, d));
  col = mix(col, vec3(0.2, 0.2, 0.07), scum * 0.75);
  col += vec3(0.05, 0.05, 0.015) * smoothstep(0.6, 0.8, lqN(P * 2.3 + t * 0.04)) * scum;
  alpha = mix(alpha, 1.0, scum);`);
  } else if (kind === 'acid') {
    lines.push(`
  vec2 bc = floor(P * 2.0);
  vec2 bf = fract(P * 2.0) - 0.5;
  float bh = lqH(bc);
  float ph = fract(t * (0.25 + 0.2 * bh) + bh * 7.0);
  vec2 bo = vec2(lqH(bc + 3.1), lqH(bc + 7.7)) * 0.4 - 0.2;
  float br = length(bf - bo);
  float live = step(0.45, bh);
  float rad = 0.04 + ph * 0.2;
  float ring = smoothstep(0.045, 0.0, abs(br - rad)) * live * (1.0 - ph * ph);
  float pop = smoothstep(0.08, 0.0, br) * smoothstep(0.9, 1.0, ph) * live;
  lqAdd += vec3(0.7, 1.0, 0.4) * (ring * 0.7 + pop * 0.9);
  col += vec3(0.1, 0.25, 0.02) * (0.5 + 0.5 * sin(t * 0.8 + P.x * 0.9 + P.y * 0.7));`);
  } else if (kind === 'marsh') {
    lines.push(`
  vec2 mD = ${full ? 'lqDrift(t)' : 'vec2(0.0)'};
  vec2 mP = P - mD;
  float fm = lqF(mP * 0.9 + 3.7);
  float film = smoothstep(${MARSH_FILM_EDGE[0].toFixed(2)}, ${MARSH_FILM_EDGE[1].toFixed(2)}, fm) * (1.0 - smoothstep(0.8, 0.95, lqN(mP * 2.6 + 4.0)));
  film *= 0.75 + 0.25 * lqN(mP * 6.0);
  col = mix(col, vec3(0.3, 0.52, 0.17) * (0.8 + 0.4 * lqN(mP * 5.0)), film * 0.8);
  alpha = mix(alpha, 1.0, film * 0.8);`);
    if (full) {
      lines.push(`
  vec2 bc = floor(P * 2.5);
  vec2 bf = fract(P * 2.5) - 0.5;
  float bh = lqH(bc + 11.0);
  float bph = fract(t * (0.12 + 0.1 * bh) + bh * 9.0);
  vec2 bo = vec2(lqH(bc + 3.3), lqH(bc + 8.1)) * 0.5 - 0.25;
  float bd = length(bf - bo);
  float blive = step(0.82, bh) * (1.0 - film);
  float bub = smoothstep(0.07, 0.03, bd) * smoothstep(0.0, 0.1, bph) * (1.0 - smoothstep(0.82, 1.0, bph)) * blive;
  lqAdd += vec3(0.55, 0.7, 0.45) * bub * 0.6;
  alpha = mix(alpha, 1.0, bub * 0.5);`);
    }
  }
  if (kind === 'acid') lines.push('  col += uLqShallow * 0.1;');
  lines.push(`
  diffuseColor.rgb *= col;
  diffuseColor.a = alpha;
}`);
  return lines.join('\n');
}

function normalStage(tier: QualityLevel): string {
  if (tier === 'low') return '';
  return 'normal = normalize((viewMatrix * vec4(lqNW, 0.0)).xyz);';
}

function glowStage(kind: LiquidKind, tier: QualityLevel): string {
  const glow = LIQUID_PARAMS[kind].glow;
  return `outgoingLight += lqAdd + vec3(${tier === 'low' ? '0.0' : 'lqSpec'}) + diffuseColor.rgb * ${glow.toFixed(2)};
diffuseColor.a = min(1.0, diffuseColor.a + ${tier === 'low' ? '0.0' : 'lqSpec'});`;
}

export interface LiquidMaterialInfo {
  kind: LiquidKind;
  tier: QualityLevel;
}

/** The shared liquid material for one kind at one tier (water, sewage, marsh, acid). One of these per floor. */
export function makeLiquidMaterial(kind: Exclude<LiquidKind, 'lava'>, tier: QualityLevel, fow: Fow, opacityScale = 1): MeshLambertMaterial {
  const P = LIQUID_PARAMS[kind];
  const mat = new MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide });
  fow.patch(mat, { water: (kind === 'water' || kind === 'tide') && tier !== 'low' });
  const fowCompile = mat.onBeforeCompile;
  const fowKey = mat.customProgramCacheKey();
  const colorCode = colorStage(kind, tier);
  const normalCode = normalStage(tier);
  const glowCode = glowStage(kind, tier);
  mat.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, r) => {
    fowCompile(shader, r);
    shader.uniforms.uLqShallow = { value: new Color(P.shallow) };
    shader.uniforms.uLqDeep = { value: new Color(P.deep) };
    shader.uniforms.uLqFoam = { value: new Color(P.foam) };
    shader.uniforms.uLqSky = { value: new Color(P.sky) };
    shader.uniforms.uLqA = { value: [P.alphaShallow * opacityScale, P.alphaDeep * opacityScale, P.bump, P.spec] };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aShore;\nvarying float vShore;\nvarying vec3 vLqP;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvShore = aShore;\nvLqP = position;${kind === 'marsh' && tier !== 'low' ? '\nif (aShore < 0.0) transformed.xz += lqDrift(uTime);' : ''}`);
    if (kind === 'marsh' && tier !== 'low') shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${MARSH_DRIFT}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FRAG_HEAD)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${colorCode}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${normalCode}`)
      .replace('#include <opaque_fragment>', `${glowCode}\n#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `${fowKey}-lq-${kind}-${tier}`;
  return mat;
}

// ---- lava ------------------------------------------------------------------

const LAVA_HEAD_LOW = `#include <common>
uniform float uTime;
uniform vec3 uLavaHot;
uniform vec3 uLavaCrust;
varying vec2 vLavaP;
${NOISE}`;
const LAVA_HEAD_FULL = `${LAVA_HEAD_LOW}
vec3 lqVor(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  float d1 = 8.0; float d2 = 8.0; float id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 o = vec2(lqH(i + g), lqH(i + g + 19.7));
    float dd = length(g + o - f);
    if (dd < d1) { d2 = d1; d1 = dd; id = lqH(i + g + 41.3); } else if (dd < d2) d2 = dd;
  }
  return vec3(d1, d2, id);
}`;

const LAVA_BODY_LOW = `{
  vec2 q = vLavaP * 0.5 + vec2(uTime * 0.05, uTime * 0.018);
  vec2 w = vec2(lqF(q + uTime * 0.03), lqF(q.yx + 7.7 - uTime * 0.025));
  float n = lqF(q * 1.3 + w * 1.6);
  float crust = smoothstep(0.47, 0.58, n);
  float edge = smoothstep(0.0, 0.08, abs(n - 0.5));
  float pulse = 0.9 + 0.1 * sin(uTime * 0.9 + vLavaP.x * 0.6 + vLavaP.y * 0.8);
  vec3 hot = mix(uLavaHot, vec3(1.0, 0.62, 0.16), smoothstep(0.2, 0.0, n));
  vec3 lv = hot * (0.72 * pulse);
  lv += vec3(0.5, 0.25, 0.04) * (1.0 - edge) * (1.0 - crust);
  lv = mix(lv, uLavaCrust, crust * (0.7 + 0.3 * edge));
  diffuseColor.rgb *= lv;
}`;

/** Dark crust plates (voronoi) drifting over a slowly flowing emissive orange, glowing in the cracks; no specular. */
const LAVA_BODY_FULL = `{
  vec2 P = vLavaP;
  float t = uTime;
  vec2 flow = vec2(t * 0.05, t * 0.02);
  vec2 w = vec2(lqF(P * 0.35 + flow), lqF(P.yx * 0.35 + 7.7 - flow)) - 0.5;
  vec2 q = P * 0.42 + w * 1.1 + flow * 0.6;
  vec3 v = lqVor(q);
  float gap = v.y - v.x;
  float molten = step(v.z, 0.2);
  float plate = smoothstep(0.04, 0.1, gap) * (1.0 - molten * 0.9);
  float under = lqF(P * 0.8 + w * 2.0 + vec2(t * 0.1, -t * 0.06));
  float pulse = 0.88 + 0.12 * sin(t * 0.8 + P.x * 0.5 + P.y * 0.7 + v.z * 6.0);
  vec3 hot = mix(uLavaHot, vec3(1.0, 0.72, 0.2), smoothstep(0.7, 0.3, under));
  vec3 lv = hot * (0.8 + 0.5 * under) * pulse;
  float crack = 1.0 - smoothstep(0.0, 0.09, gap);
  lv += vec3(0.9, 0.38, 0.05) * crack * 0.35;
  vec3 pc = uLavaCrust * (0.35 + 0.5 * lqN(P * 3.0 + v.z * 9.0));
  pc += vec3(0.5, 0.12, 0.02) * smoothstep(0.2, 0.0, abs(gap - 0.1)) * 0.5;
  lv = mix(lv, pc, plate);
  diffuseColor.rgb *= lv * 1.1;
}`;

export function makeLavaMaterial(tier: QualityLevel, fow: Fow, hot: number, crust: number): MeshBasicMaterial {
  const lm = new MeshBasicMaterial({ vertexColors: true, fog: false });
  fow.patch(lm);
  const fowCompile = lm.onBeforeCompile;
  const fowKey = lm.customProgramCacheKey();
  const full = tier !== 'low';
  lm.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, r) => {
    fowCompile(shader, r);
    shader.uniforms.uLavaHot = { value: new Color(hot) };
    shader.uniforms.uLavaCrust = { value: new Color(crust) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vLavaP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLavaP = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', full ? LAVA_HEAD_FULL : LAVA_HEAD_LOW)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${full ? LAVA_BODY_FULL : LAVA_BODY_LOW}`);
  };
  lm.customProgramCacheKey = () => `${fowKey}-lava-${tier}`;
  return lm;
}

// ---- ripples ---------------------------------------------------------------

const RIPPLE_R = 1.15;
const RIPPLE_LIFE = 1.5;

/**
 * A fixed pool of additive ring quads in one mesh (one draw call). A spawn rewrites four vertices; the rings expand and fade in the
 * shader off the shared time uniform, so there is no per-frame CPU work except the optional drip timer.
 */
export class Ripples {
  readonly mesh: Mesh;
  private readonly geo = new BufferGeometry();
  private readonly mat: ShaderMaterial;
  private readonly centre: Float32Array;
  private readonly timing: Float32Array;
  private readonly n: number;
  private next = 0;
  private lastSpawn = -99;
  private active = 0;
  private dripT = 2;
  private seed = 1;
  /** Liquid cells eligible for drips (world centre x, z, surface y), flat triples. */
  private dripCells: number[] = [];
  private dripOk: ((x: number, y: number) => boolean) | null = null;

  constructor(n = 14, tint = 0xcfe8ff, strength = 0.55) {
    this.n = n;
    this.centre = new Float32Array(n * 4 * 3);
    this.timing = new Float32Array(n * 4 * 2).fill(-99);
    const corner = new Float32Array(n * 4 * 2);
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      const cs = [-1, -1, 1, -1, 1, 1, -1, 1];
      for (let k = 0; k < 8; k++) corner[o * 2 + k] = cs[k]!;
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    this.geo.setAttribute('position', new BufferAttribute(this.centre, 3));
    this.geo.setAttribute('aCorner', new BufferAttribute(corner, 2));
    this.geo.setAttribute('aT', new BufferAttribute(this.timing, 2));
    this.geo.setIndex(idx);
    this.mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
      uniforms: { uTime: timeUniform, uTint: { value: new Color(tint) }, uStr: { value: strength } },
      vertexShader: `attribute vec2 aCorner; attribute vec2 aT; varying vec2 vC; varying vec2 vT;
void main() { vC = aCorner; vT = aT; vec3 p = position; p.xz += aCorner * ${RIPPLE_R.toFixed(2)}; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform float uTime; uniform vec3 uTint; uniform float uStr; varying vec2 vC; varying vec2 vT;
void main() {
  float age = (uTime - vT.x) / ${RIPPLE_LIFE.toFixed(2)};
  if (age < 0.0 || age > 1.0) discard;
  float r = length(vC);
  float a = smoothstep(0.1, 0.0, abs(r - age * 0.95)) * (1.0 - age);
  a += 0.6 * smoothstep(0.09, 0.0, abs(r - age * 0.6)) * (1.0 - age) * step(0.12, age);
  a += 0.4 * smoothstep(0.35, 0.0, r) * (1.0 - smoothstep(0.0, 0.25, age)) * (1.0 - age);
  if (a < 0.01) discard;
  gl_FragColor = vec4(uTint * a * uStr, a * uStr);
}`,
    });
    this.mesh = new Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }

  /** Bring a ring up at world (x, y, z). Reuses the oldest slot when the pool is full. */
  spawn(x: number, y: number, z: number, now = timeUniform.value): void {
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    for (let k = 0; k < 4; k++) {
      const o = (i * 4 + k) * 3;
      this.centre[o] = x;
      this.centre[o + 1] = y;
      this.centre[o + 2] = z;
      this.timing[(i * 4 + k) * 2] = now;
      this.timing[(i * 4 + k) * 2 + 1] = RIPPLE_LIFE;
    }
    this.geo.getAttribute('position').needsUpdate = true;
    this.geo.getAttribute('aT').needsUpdate = true;
    this.lastSpawn = now;
    this.active = Math.min(this.n, this.active + 1);
    this.mesh.visible = true;
  }

  /** Set the cells that can drip (cave and sewer pools), and a test for whether a cell is on screen / revealed. */
  setDrips(cells: number[], ok: (cx: number, cy: number) => boolean): void {
    this.dripCells = cells;
    this.dripOk = ok;
  }

  /** Idle drips (rare) and hiding the mesh when nothing is alive. Cheap: no per-ring work. */
  update(dt: number, now = timeUniform.value): void {
    if (this.dripCells.length) {
      this.dripT -= dt;
      if (this.dripT <= 0) {
        this.seed = (this.seed * 16807) % 2147483647;
        const r = this.seed / 2147483647;
        this.dripT = 2.5 + r * 4;
        const n = this.dripCells.length / 5;
        const j = Math.floor(r * 997 * n) % n;
        const o = j * 5;
        if (!this.dripOk || this.dripOk(this.dripCells[o]!, this.dripCells[o + 1]!)) {
          const jx = (((this.seed >> 3) & 255) / 255 - 0.5) * 1.2;
          const jz = (((this.seed >> 11) & 255) / 255 - 0.5) * 1.2;
          this.spawn(this.dripCells[o + 2]! + jx, this.dripCells[o + 4]!, this.dripCells[o + 3]! + jz, now);
        }
      }
    }
    if (this.mesh.visible && now - this.lastSpawn > RIPPLE_LIFE + 0.1) {
      this.mesh.visible = false;
      this.active = 0;
    }
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

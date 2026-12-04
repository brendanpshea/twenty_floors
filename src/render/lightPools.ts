/**
 * Painted light pools: a soft coloured falloff around every LightPlacement on the floor and the foot of the walls, in one small
 * RGBA texture per floor (4 texels a cell; rgb = colour x strength, a = the flicker phase of the strongest light there), sampled in
 * the floor/wall shader and added as emissive-ish light. Walls stop it (a ray per texel through the cell grid), it flickers with the
 * same function and phase as the flame and the real point light of that placement (fire.ts), and it fades under the real point lights
 * that are assigned right now (they light those spots properly). Works with or without generated surfaces: it is its own patch.
 * Tiers: low = static, medium and high = flicker (poolUniforms.uPoolFlick, set by Lighting.setQuality).
 */
import { ClampToEdgeWrapping, Color, DataTexture, LinearFilter, NoColorSpace, RGBAFormat, UnsignedByteType, Vector4 } from 'three';
import type { Material, WebGLRenderer, WebGLProgramParametersWithUniforms } from 'three';
import { CellKind } from '../core/types';
import type { FloorPlan } from '../core/types';
import { timeUniform } from './fow';
import { FIRE_GLSL, firePhase } from './fire';
import { CELL } from './util';

/** Texels per cell. */
const TEXELS = 4;
/** Pool radius as a fraction of the placement radius (cells); the vertex bake (bake.ts) reaches the full radius. */
const RADIUS_K = 0.62;
/** The vertex-baked light is turned down by this much where pools are painted, so the two do not double up. */
export const BAKE_LIGHT_SCALE = 0.55;
const WHITE = new Color(1, 1, 1);

export const poolUniforms = {
  /** Flicker depth of the painted pools (0 on low). */
  uPoolFlick: { value: 0 },
  /** The real point lights assigned now: x, z world, radius (world), live fraction 0..1. */
  uPoolReal: { value: [new Vector4(0, 0, 1, 0), new Vector4(0, 0, 1, 0), new Vector4(0, 0, 1, 0), new Vector4(0, 0, 1, 0)] },
};

export interface LightMap {
  data: Uint8Array;
  w: number;
  h: number;
}

export function computeLightMap(plan: FloorPlan): LightMap {
  const W = plan.width;
  const H = plan.height;
  const w = W * TEXELS;
  const h = H * TEXELS;
  const acc = new Float32Array(w * h * 3);
  const bestF = new Float32Array(w * h);
  const phase = new Float32Array(w * h);
  const solid = (cx: number, cy: number): boolean => {
    if (cx < 0 || cy < 0 || cx >= W || cy >= H) return true;
    const k = plan.kinds[cy * W + cx];
    return k === CellKind.Wall || k === CellKind.Void;
  };
  const c = new Color();
  for (const L of plan.lights) {
    c.setHex(L.color).lerp(WHITE, 0.2);
    const lx = L.pos.x + 0.5;
    const ly = L.pos.y + 0.5;
    const R = Math.max(1.5, L.radius * RADIUS_K);
    const ph = firePhase(L.pos.x, L.pos.y);
    const x0 = Math.max(0, Math.floor((lx - R) * TEXELS));
    const x1 = Math.min(w - 1, Math.ceil((lx + R) * TEXELS));
    const y0 = Math.max(0, Math.floor((ly - R) * TEXELS));
    const y1 = Math.min(h - 1, Math.ceil((ly + R) * TEXELS));
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const px = (tx + 0.5) / TEXELS;
        const py = (ty + 0.5) / TEXELS;
        const dx = px - lx;
        const dy = py - ly;
        const d = Math.hypot(dx, dy);
        if (d >= R) continue;
        // walls stop the light: walk the ray in quarter-cell steps; the cell the texel is in may itself be a wall (its lit foot)
        const tcx = Math.floor(px);
        const tcy = Math.floor(py);
        let blocked = false;
        const steps = Math.ceil(d * 4);
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          const sx = Math.floor(lx + dx * t);
          const sy = Math.floor(ly + dy * t);
          if ((sx !== tcx || sy !== tcy) && solid(sx, sy)) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;
        const t = 1 - d / R;
        // hot near the fire, long soft tail
        const f = t * t * (0.5 + 0.5 * t) * L.intensity * 0.62;
        const i = ty * w + tx;
        acc[i * 3] = acc[i * 3]! + c.r * f;
        acc[i * 3 + 1] = acc[i * 3 + 1]! + c.g * f;
        acc[i * 3 + 2] = acc[i * 3 + 2]! + c.b * f;
        if (f > bestF[i]!) {
          bestF[i] = f;
          phase[i] = ph;
        }
      }
    }
  }
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    // soft clip so overlapping lights do not clip hard
    for (let k = 0; k < 3; k++) {
      const v = acc[i * 3 + k]!;
      data[i * 4 + k] = Math.round(Math.min(255, 255 * (v / (1 + 0.5 * v)) * 1.25));
    }
    data[i * 4 + 3] = Math.round((phase[i]! / (Math.PI * 2)) * 255);
  }
  return { data, w, h };
}

const VERT_DECL = `
varying vec3 vLPPos;
varying vec3 vLPNrm;
varying float vLPBase;
`;

const FRAG_DECL = `
uniform sampler2D uLP;
uniform vec2 uLPSize;
uniform float uTime;
uniform float uPoolFlick;
uniform vec4 uPoolReal[4];
varying vec3 vLPPos;
varying vec3 vLPNrm;
varying float vLPBase;
${FIRE_GLSL}
`;

const FRAG_ADD = `
{
  vec3 lpN = normalize(vLPNrm);
  bool lpWall = vLPBase > -500.0;
  bool lpSide = lpN.y < 0.7;
  if (!(lpWall && !lpSide)) {
    vec2 lpP = vLPPos.xz + (lpSide ? lpN.xz * 0.35 : vec2(0.0));
    vec4 lp = texture2D(uLP, lpP * uLPSize);
    float lpH = lpSide ? max(vLPPos.y - vLPBase, 0.0) : 0.0;
    float lpK = lpSide ? 0.85 * (1.0 - smoothstep(0.15, 2.0, lpH)) : 1.0;
    float lpFl = 1.0 + uPoolFlick * fireNoise(uTime, lp.a * FIRE_TAU);
    float lpFade = 1.0;
    for (int i = 0; i < 4; i++) lpFade *= 1.0 - 0.6 * uPoolReal[i].w * (1.0 - smoothstep(0.0, uPoolReal[i].z, distance(vLPPos.xz, uPoolReal[i].xy)));
    vec3 lpC = lp.rgb * (lpK * lpFl * lpFade);
    float lpL = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    gl_FragColor.rgb += (diffuseColor.rgb * 3.2 + 0.06) * 1.5 * lpC * (1.0 - 0.85 * smoothstep(0.2, 0.75, lpL));
  }
}
`;

/** Patches a floor material (after the fog-of-war and surface patches) to add the pools. */
export function applyLightPools(mat: Material, map: LightMap, plan: FloorPlan): { dispose(): void } {
  const tex = new DataTexture(map.data, map.w, map.h, RGBAFormat, UnsignedByteType);
  tex.colorSpace = NoColorSpace;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer: WebGLRenderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.uLP = { value: tex };
    shader.uniforms.uLPSize = { value: [1 / (plan.width * CELL), 1 / (plan.height * CELL)] };
    shader.uniforms.uTime = timeUniform;
    shader.uniforms.uPoolFlick = poolUniforms.uPoolFlick;
    shader.uniforms.uPoolReal = poolUniforms.uPoolReal;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>\nvLPPos = (modelMatrix * vec4(position, 1.0)).xyz;\nvLPNrm = normalize(mat3(modelMatrix) * objectNormal);\nvLPBase = wbase;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_DECL}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${FRAG_ADD}`);
  };
  mat.customProgramCacheKey = () => `${prevKey()}-lp`;
  return { dispose: () => tex.dispose() };
}

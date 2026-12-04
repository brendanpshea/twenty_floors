/**
 * Fire, shared by the flame quads (props), the painted light pools (lightPools.ts) and the real point lights (lighting.ts):
 * one flicker function of (time, phase) with a phase per light placement, so a flame, the pool around it and the shadows its
 * light throws all move together. The GLSL and the TS versions below are the same formula.
 */
import { CustomBlending, DoubleSide, MeshBasicMaterial, OneFactor, OneMinusSrcAlphaFactor } from 'three';
import type { WebGLProgramParametersWithUniforms } from 'three';
import type { ThemeLook } from './themeLooks';
import type { Fow } from './fow';
import { timeUniform } from './fow';

const TAU = Math.PI * 2;
const fract = (x: number): number => x - Math.floor(x);

/** Per-placement phase (0..TAU) from the cell. */
export const firePhase = (cx: number, cy: number): number => fract(cx * 0.7548776662 + cy * 0.569840291) * TAU;

/** Smooth flicker in about [-1, 1]; three incommensurate sines. */
export const fireNoise = (t: number, ph: number): number => 0.55 * Math.sin(t * 8.3 + ph) + 0.3 * Math.sin(t * 13.7 + ph * 2.3 + 1.0) + 0.15 * Math.sin(t * 21.1 + ph * 3.1 + 2.0);

export const FIRE_GLSL = `
const float FIRE_TAU = 6.2831853;
float firePhase(vec2 c) { return fract(c.x * 0.7548776662 + c.y * 0.569840291) * FIRE_TAU; }
float fireNoise(float t, float ph) { return 0.55 * sin(t * 8.3 + ph) + 0.3 * sin(t * 13.7 + ph * 2.3 + 1.0) + 0.15 * sin(t * 21.1 + ph * 3.1 + 2.0); }
`;

/** Material for geometry built with GeoBuilder.flame (attribute `flm`); parts without it (coals) render as plain vertex colour. */
export function makeFlameMaterial(fow: Fow, look: ThemeLook): MeshBasicMaterial {
  const mat = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor });
  fow.patch(mat, { instanced: true, occludeProps: true });
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  const core = [(look.flameCore >> 16 & 255) / 255, (look.flameCore >> 8 & 255) / 255, (look.flameCore & 255) / 255];
  mat.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.uFlameCore = { value: core };
    let v = shader.vertexShader;
    v = v.replace('#include <common>', `#include <common>\nattribute vec4 flm;\nvarying vec4 vFl;\nvarying float vFlFace;\nvarying float vFowV;\nvarying float vFlN;\n${FIRE_GLSL}`);
    v = v.replace('#include <begin_vertex>', `#include <begin_vertex>
vFl = flm;
vFlFace = 1.0;
vFlN = 0.0;
{
  float fph = firePhase(floor(instanceMatrix[3].xz * 0.5));
  float fnz = fireNoise(uTime, fph);
  vFlN = fnz;
  if (flm.x > -5.0) {
    float fv = flm.y;
    transformed.y += fv * 0.72 * flm.w * 0.16 * fnz;
    transformed.x += sin(uTime * 6.0 + fph + flm.z * 3.0 + fv * 3.5) * 0.05 * flm.w * fv * fv;
    transformed.z += cos(uTime * 5.0 + fph * 1.3 + flm.z * 2.0 + fv * 3.0) * 0.04 * flm.w * fv * fv;
    mat4 fM = modelMatrix * instanceMatrix;
    vec3 fwn = normalize(mat3(fM) * normal);
    vec3 fwp = (fM * vec4(transformed, 1.0)).xyz;
    vFlFace = smoothstep(0.1, 0.75, abs(dot(fwn, normalize(cameraPosition - fwp))));
  }
}`);
    v = v.replace('#include <project_vertex>', `#include <project_vertex>\nvFowV = fowVis;`);
    v = v.replace('#include <color_vertex>', `#include <color_vertex>\nvColor.rgb *= 1.0 + 0.1 * fireNoise(uTime, firePhase(floor(instanceMatrix[3].xz * 0.5)));`);
    shader.vertexShader = v;
    let f = shader.fragmentShader;
    f = f.replace('#include <common>', `#include <common>
uniform float uTime;
uniform vec3 uFlameCore;
varying vec4 vFl;
varying float vFlFace;
varying float vFowV;
varying float vFlN;
float flH(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float flN(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(flH(i), flH(i + vec2(1.0, 0.0)), f.x), mix(flH(i + vec2(0.0, 1.0)), flH(i + vec2(1.0, 1.0)), f.x), f.y);
}`);
    f = f.replace('#include <opaque_fragment>', `
if (vFl.x > -5.0) {
  float fv = vFl.y;
  vec2 q = vec2(vFl.x * 0.9 + vFl.z * 5.3, fv * 2.2 - uTime * 2.6 + vFl.z * 3.7);
  float n = flN(q * 1.5) * 0.6 + flN(q * 3.3 + 7.0) * 0.4;
  float w = 0.92 * pow(max(1.0 - fv, 0.0), 0.7) + 0.03;
  float x = abs(vFl.x + (n - 0.5) * 0.8 * fv);
  float body = 1.0 - smoothstep(w * 0.4, w, x);
  body *= 1.0 - smoothstep(0.55 + (n - 0.5) * 0.5, 1.0, fv);
  float heat = (1.0 - fv) * (1.0 - smoothstep(0.0, w, x)) * 1.25 + (n - 0.5) * 0.3;
  vec3 fuel = diffuseColor.rgb / max(vFowV, 0.02);
  vec3 col = mix(fuel * 0.7, uFlameCore * 1.2, smoothstep(0.35, 0.95, heat));
  col *= 1.0 - 0.4 * fv;
  float a = body * vFlFace;
  gl_FragColor = vec4(col * a * vFowV * (1.0 + 0.12 * vFlN), a * 0.3);
} else {
  gl_FragColor = vec4(diffuseColor.rgb, 1.0);
}`);
    f = f.replace('#include <fog_fragment>', `
#ifdef USE_FOG
{
  float fgF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  if (vFl.x > -5.0) gl_FragColor.rgb *= (1.0 - fgF); else gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fgF);
}
#endif`);
    shader.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `${prevKey()}-flame`;
  return mat;
}

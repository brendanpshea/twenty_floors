import { BackSide, BufferAttribute, BufferGeometry, Color, Mesh, MeshBasicMaterial, SkinnedMesh, Vector2 } from 'three';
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
  return `clook:${spec.desat ? 'd' : ''}${spec.rim ? 'r' : ''}${spec.ember ? 'e' : ''}${eye && spec.eyes ? 'y' : ''}${spec.shimmer ? 's' : ''}${spec.dirt ? 'g' : ''}`;
}

/** Patches one material in place. A material the spec leaves untouched (no terms) is skipped. Safe to call once per private clone. */
export function patchMaterial(mat: Material, spec: CreatureLookSpec, eye = false): boolean {
  if (!lit(mat)) return false;
  const key = lookProgramKey(spec, eye);
  if (key === 'clook:') return false;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    injectLook(shader as ShaderLike, spec, eye);
  };
  mat.customProgramCacheKey = () => key;
  mat.needsUpdate = true;
  return true;
}

/** The GLSL edits, exposed for the unit test. */
export function injectLook(shader: ShaderLike, spec: CreatureLookSpec, eye: boolean): void {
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
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const eye = /eye/i.test(mesh.name);
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) if (patchMaterial(m, spec, eye || !!eyeTest?.(mesh, m))) n++;
  });
  return n;
}

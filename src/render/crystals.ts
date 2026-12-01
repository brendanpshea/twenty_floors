import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
} from 'three';
import type { Material } from 'three';
import type { QualityLevel } from '../core/types';
import type { Fow } from './fow';
import type { ThemeLook } from './themeLooks';

/**
 * Procedural crystal druse: a squashed, noise-displaced rock base with a fan of hexagonal-prism shards.
 * One merged geometry per (palette colour, seed bucket, tier). Vertex colours carry a gradient per shard (dark saturated
 * root -> theme colour -> near-white tip); the `aGlow` attribute drives a faint emissive tip glow, and the material adds a
 * glassy rim term (medium/high). Pulse is a shared time uniform, so there is no per-object per-frame work.
 * Everything is a pure function of (palette, bucket, tier).
 */

export const CRYSTAL_BUCKETS = 8;

function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Per-theme crystal colours (index picked per cluster). Falls back to the theme look's own crystal colours. */
const PALETTES: Record<string, number[]> = {
  depths: [0x40e0ff, 0xa070ff],
  ice: [0x9ad8ff, 0xb8e4ff],
  peaks: [0xc4e6ff, 0xe2f2ff],
  foundry: [0xffa840, 0xff8a30],
  fungal: [0x9ad858, 0x70c860],
  hell: [0xff3a18, 0xff5a30],
};

/** Crystal colours for a floor: dragon-coloured in the lair (look.crystal carries the dragon's glow), per-theme otherwise. */
export function crystalPalette(look: ThemeLook): number[] {
  return PALETTES[look.id] ?? look.crystal;
}

interface Verts {
  pos: number[];
  col: number[];
  glow: number[];
}

const _c = new Color();
const _hsl = { h: 0, s: 0, l: 0 };

/** Gradient colour at height fraction t of a shard: dark saturated root, theme colour in the middle, near-white tip. */
function ramp(theme: Color, t: number, shade: number, out: Color): Color {
  theme.getHSL(_hsl);
  const root = _c.setHSL(_hsl.h, Math.min(1, _hsl.s * 1.05 + 0.08), _hsl.l * 0.26);
  const rr = root.r, rg = root.g, rb = root.b;
  if (t < 0.52) {
    const u = smooth(0, 0.52, t);
    out.setRGB(rr + (theme.r - rr) * u, rg + (theme.g - rg) * u, rb + (theme.b - rb) * u);
  } else {
    const u = smooth(0.52, 1, t) * 0.88;
    out.setRGB(theme.r + (1 - theme.r) * u, theme.g + (1 - theme.g) * u, theme.b + (1 - theme.b) * u);
  }
  return out.multiplyScalar(shade);
}

interface Shard {
  x: number; z: number; y: number; lean: number; dir: number; len: number; rad: number; sides: number; twist: number; double: boolean;
}

function addShard(v: Verts, theme: Color, sh: Shard, r: () => number): void {
  const { sides: n, len, rad } = sh;
  const bodyTop = len * 0.68;
  const ringBot: number[][] = [];
  const ringTop: number[][] = [];
  const ox = (r() - 0.5) * rad * 0.8;
  const oz = (r() - 0.5) * rad * 0.8;
  const cl = Math.cos(sh.lean), sl = Math.sin(sh.lean);
  const cd = Math.cos(sh.dir), sd = Math.sin(sh.dir);
  /** Local (x, y, z) -> world: tilt towards `dir`, then translate to the root. */
  const place = (lx: number, ly: number, lz: number): number[] => {
    const along = lx * cd + lz * sd;
    const side = -lx * sd + lz * cd;
    const a2 = along * cl + ly * sl;
    const y2 = -along * sl + ly * cl;
    return [sh.x + a2 * cd - side * sd, sh.y + y2, sh.z + a2 * sd + side * cd];
  };
  for (let i = 0; i < n; i++) {
    const a = sh.twist + (i / n) * Math.PI * 2;
    const wob = 1 + (((i * 7) % 5) - 2) * 0.06;
    ringBot.push(place(Math.cos(a) * rad * wob, 0, Math.sin(a) * rad * wob));
    ringTop.push(place(Math.cos(a) * rad * 0.96 * wob, bodyTop, Math.sin(a) * rad * wob * 0.96));
  }
  const tip = place(ox, len, oz);
  const bot = place(-ox * 0.6, -len * 0.3, -oz * 0.6);
  const tBody = 0.68;
  const col = new Color();
  const push = (p: number[], t: number, shade: number): void => {
    v.pos.push(p[0]!, p[1]!, p[2]!);
    ramp(theme, t, shade, col);
    v.col.push(col.r, col.g, col.b);
    v.glow.push(0.06 + 0.94 * smooth(0.55, 1, t));
  };
  const tri = (a: number[], ta: number, b: number[], tb: number, c: number[], tc: number, shade: number): void => {
    push(a, ta, shade);
    // the rings run clockwise seen from above, so emit c before b to get outward-facing (counter-clockwise) triangles
    push(c, tc, shade);
    push(b, tb, shade);
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    // per-facet tone so the prism reads as cut glass even where the light is flat
    const s1 = 0.86 + r() * 0.3;
    const s2 = 0.86 + r() * 0.3;
    const s3 = 0.9 + r() * 0.3;
    const root = sh.double ? 0.3 : 0;
    tri(ringBot[i]!, root, ringBot[j]!, root, ringTop[j]!, tBody, s1);
    tri(ringBot[i]!, root, ringTop[j]!, tBody, ringTop[i]!, tBody, s1);
    tri(ringTop[i]!, tBody, ringTop[j]!, tBody, tip, 1, s3 * (0.9 + 0.2 * s2));
    if (sh.double) tri(ringBot[j]!, 0.3, ringBot[i]!, 0.3, bot, 0.62, s2);
  }
}

function buildCluster(color: number, bucket: number, tier: QualityLevel, rock: number): BufferGeometry {
  const low = tier === 'low';
  const r = rng((bucket + 1) * 7919 + (color & 0xffffff) * 31 + 13);
  const theme = new Color(color);
  const v: Verts = { pos: [], col: [], glow: [] };
  const count = low ? 4 + Math.floor(r() * 3) : 8 + Math.floor(r() * 4);
  for (let i = 0; i < count; i++) {
    const big = i === 0;
    // one dominant shard, a few medium, the rest small satellites
    const mediums = low ? 2 : 4;
    const len = big ? 1.8 + r() * 0.4 : i < mediums ? 1.0 + r() * 0.5 : 0.36 + r() * 0.4;
    const dir = big ? r() * 6.28 : (i / count) * 6.28 + r() * 0.6;
    const out = big ? 0 : 0.18 + r() * 0.22 + (i >= mediums ? 0.1 : 0);
    const lean = big ? 0.06 + r() * 0.14 : (0.2 + r() * 0.6) * (1.2 - len / 2);
    const rad = Math.max(0.07, len * (0.11 + r() * 0.07));
    const double = !low && !big && i > mediums && r() < 0.35;
    addShard(
      v,
      theme,
      {
        x: Math.cos(dir) * out,
        z: Math.sin(dir) * out,
        y: 0.06,
        lean,
        dir,
        len: double ? len * 0.8 : len,
        rad,
        sides: low ? (big ? 5 : r() < 0.5 ? 4 : 5) : big ? 6 : r() < 0.2 ? 5 : r() < 0.15 ? 4 : 6,
        twist: r() * 3,
        double,
      },
      r,
    );
  }
  const shards = v.pos.length / 3;
  // rock base: squashed noise-displaced icosphere, half sunk; dark and desaturated with a trace of the theme colour
  const ico = new IcosahedronGeometry(0.5, low ? 0 : 1).toNonIndexed();
  const p = ico.getAttribute('position');
  const base = new Color(rock);
  base.getHSL(_hsl);
  base.setHSL(_hsl.h, _hsl.s * 0.5, _hsl.l * 0.72).lerp(theme, 0.1);
  const seed = bucket * 1.7 + 0.3;
  for (let i = 0; i < p.count; i += 3) {
    const jit = 0.8 + r() * 0.35;
    for (let k = 0; k < 3; k++) {
      const x = p.getX(i + k), y = p.getY(i + k), z = p.getZ(i + k);
      const d = 1 + Math.sin(x * 9 + seed) * 0.18 + Math.cos(z * 7 - seed) * 0.15;
      p.setXYZ(i + k, x * d * 1.0, y * 0.42 * d + 0.04, z * d * 1.0);
      const sh = jit * (0.75 + 0.35 * Math.min(1, Math.max(0, (y + 0.5) * 1.4)));
      v.pos.push(p.getX(i + k), p.getY(i + k), p.getZ(i + k));
      v.col.push(base.r * sh, base.g * sh, base.b * sh);
      v.glow.push(0);
    }
  }
  void shards;
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(v.pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(v.col), 3));
  g.setAttribute('aGlow', new BufferAttribute(new Float32Array(v.glow), 1));
  g.computeVertexNormals(); // non-indexed: flat facets
  ico.dispose();
  return g;
}

const geoCache = new Map<string, BufferGeometry>();

/** The cached cluster geometry for a palette colour and seed bucket (0..7). Shared by every instance; never dispose it. */
export function crystalGeometry(color: number, bucket: number, tier: QualityLevel, rock = 0x4a4660): BufferGeometry {
  const t = tier === 'low' ? 'low' : 'hi';
  const key = `${t}:${color}:${bucket % CRYSTAL_BUCKETS}:${rock}`;
  let g = geoCache.get(key);
  if (!g) geoCache.set(key, (g = buildCluster(color, bucket % CRYSTAL_BUCKETS, tier, rock)));
  return g;
}

/** Which seed bucket a placement hash (0..1) falls in. */
export const crystalBucket = (h: number): number => Math.min(CRYSTAL_BUCKETS - 1, Math.floor(h * CRYSTAL_BUCKETS));

/** Lambert material for crystal clusters: vertex-colour gradient, emissive tips, rim, pulse. `fow.patch` is applied first. */
export function crystalMaterial(fow: Fow, tier: QualityLevel): MeshLambertMaterial {
  const mat = new MeshLambertMaterial({ vertexColors: true });
  fow.patch(mat, { instanced: true, occludeProps: true });
  const fowCompile = mat.onBeforeCompile;
  const fancy = tier !== 'low';
  mat.onBeforeCompile = (shader, renderer) => {
    fowCompile.call(mat, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float aGlow;
varying float vCryGlow;
varying vec3 vCryCol;
varying vec3 vCryView;
varying float vCryPh;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vCryGlow = aGlow * fowVis;
vCryCol = color.rgb * fowVis;
vCryView = -mvPosition.xyz;
vCryPh = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3;`,
      );
    const pulse = fancy ? '0.78 + 0.22 * sin(uTime * 1.25 + vCryPh)' : '0.85';
    const rim = fancy
      ? `float rimF = pow(1.0 - clamp(dot(normalize(normal), normalize(vCryView)), 0.0, 1.0), 2.6);
totalEmissiveRadiance += mix(vCryCol, vec3(1.0), 0.35) * rimF * step(0.03, vCryGlow) * 0.55 * (0.35 + vCryGlow);`
      : '';
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
varying float vCryGlow;
varying vec3 vCryCol;
varying vec3 vCryView;
varying float vCryPh;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += vCryCol * vCryGlow * 0.75 * (${pulse});
${rim}`,
      );
  };
  mat.customProgramCacheKey = () => `crystal-${fancy ? 'hi' : 'lo'}`;
  return mat;
}

const BASE_R = 1.6;

/** Soft additive radial discs under every cluster, batched into one instanced mesh. */
export class CrystalBaseGlow {
  private mats: number[] = [];
  private cols: number[] = [];
  private mat: MeshBasicMaterial | null = null;
  private geo: PlaneGeometry | null = null;

  add(m: Matrix4, color: number): void {
    for (let i = 0; i < 16; i++) this.mats.push(m.elements[i]!);
    _c.setHex(color);
    this.cols.push(_c.r, _c.g, _c.b);
  }

  build(fow: Fow): InstancedMesh | null {
    const n = this.cols.length / 3;
    if (n === 0) return null;
    const geo = new PlaneGeometry(BASE_R * 2, BASE_R * 2).rotateX(-Math.PI / 2).translate(0, 0.035, 0);
    geo.deleteAttribute('uv');
    geo.setAttribute('color', new BufferAttribute(new Float32Array(geo.getAttribute('position').count * 3).fill(1), 3));
    const mat = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, fog: false });
    fow.patch(mat, { instanced: true });
    const fowCompile = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
      fowCompile.call(mat, shader, renderer);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vBase;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvBase = position.xz * ${(1 / BASE_R).toFixed(4)};`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vBase;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nfloat rr = clamp(1.0 - length(vBase), 0.0, 1.0);\ndiffuseColor.a *= rr * rr * 0.5;');
    };
    mat.customProgramCacheKey = () => 'crystal-base';
    const mesh = new InstancedMesh(geo, mat, n);
    (mesh.instanceMatrix.array as Float32Array).set(this.mats);
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(this.cols), 3);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.userData.label = 'crystal+base';
    this.mat = mat;
    this.geo = geo;
    return mesh;
  }

  dispose(): void {
    this.mat?.dispose();
    this.geo?.dispose();
  }
}

/** Per-floor crystal resources used by buildProps. */
export interface CrystalKit {
  palette: number[];
  /** Cached geometry for a palette colour and seed bucket. */
  geo(color: number, bucket: number): BufferGeometry;
  material: Material;
  base: CrystalBaseGlow | null;
  dispose(): void;
}

/** Rock base colour: the theme's dark stone nudged toward a cool grey-violet. */
function rockColor(look: ThemeLook): number {
  const a = look.prop.stoneDark, b = 0x5a5672;
  const ch = (sh: number): number => Math.round(((a >> sh) & 255) * 0.6 + ((b >> sh) & 255) * 0.4);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

export function createCrystalKit(look: ThemeLook, tier: QualityLevel, fow: Fow): CrystalKit {
  const material = crystalMaterial(fow, tier);
  const base = tier === 'low' ? null : new CrystalBaseGlow();
  const rock = rockColor(look);
  return {
    palette: crystalPalette(look),
    geo: (color, bucket) => crystalGeometry(color, bucket, tier, rock),
    material,
    base,
    dispose() {
      material.dispose();
      base?.dispose();
    },
  };
}

/** One cluster as a single geometry (palette 0, bucket 0), for the prop budget test and tools. */
export function crystalPreviewGeometry(look: ThemeLook, tier: QualityLevel = 'high'): BufferGeometry {
  return crystalGeometry(crystalPalette(look)[0]!, 0, tier, rockColor(look)).clone();
}

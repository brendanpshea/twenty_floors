import {
  BufferAttribute,
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  DataTexture,
  Float32BufferAttribute,
  Group,
  LinearFilter,
  Mesh,
  MeshLambertMaterial,
  RepeatWrapping,
  RGBAFormat,
  SphereGeometry,
  TubeGeometry,
  UnsignedByteType,
  Vector3,
} from 'three';
import type { Material, Object3D, SkinnedMesh } from 'three';
import { coatFor, type Coat, type FurSpec } from '../core/fur';

/**
 * Fur folk: Whiskerfolk (cats) and Hoplings (rabbits) are the hero model dressed with fur and animal parts.
 *  - Every skin vertex of the body meshes (face, hands, arms) is re-textured with a small fur texture of the chosen coat
 *    (plain, or tabby stripes, calico or black-and-white patches), position-mapped so patterns wrap the limbs.
 *  - The head carries ears, a short muzzle with nose (and whiskers or front teeth), lighter cheeks by vertex colour.
 *  - The hips carry a tapered, gently swaying tail (cat) or a round puff (rabbit).
 * All of it is built from a few hundred triangles, shared geometry and a handful of materials; nothing here needs a texture file.
 */

/** The hero palette atlas keeps skin in its top-left swatches: UVs inside this box are skin. */
const SKIN_V = 0.25;
/** The knight palette has two skin swatches (peach, tan); the rogue and barbarian one. */
const skinU = (meshName: string): number => (/^Knight_/.test(meshName) ? 0.25 : 0.125);

const NOSE = 0x3a2a26;
const WHISKER = 0xf1ece0;
const TOOTH = 0xfff8ea;

// ---------------------------------------------------------------- fur textures

const TEX = 32;
const hash = (x: number, y: number, s: number): number => {
  const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
  return n - Math.floor(n);
};
/** Tileable value noise on a g x g lattice, smooth-stepped. */
function noise(u: number, v: number, g: number, seed: number): number {
  const x = u * g;
  const y = v * g;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const h = (i: number, j: number): number => hash(((i % g) + g) % g, ((j % g) + g) % g, seed);
  const a = h(x0, y0) * (1 - sx) + h(x0 + 1, y0) * sx;
  const b = h(x0, y0 + 1) * (1 - sx) + h(x0 + 1, y0 + 1) * sx;
  return a * (1 - sy) + b * sy;
}

const texCache = new Map<string, DataTexture>();

/** A 32x32 tileable fur texture of the coat (no canvas needed: pixels are computed here). */
export function furTexture(coat: Coat): DataTexture {
  const hit = texCache.get(coat.id);
  if (hit) return hit;
  const data = new Uint8Array(TEX * TEX * 4);
  const base = new Color(coat.base);
  const mark = new Color(coat.mark ?? coat.base);
  const mark2 = new Color(coat.mark2 ?? coat.base);
  const c = new Color();
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      const u = x / TEX;
      const v = y / TEX;
      c.copy(base);
      // A little fur grain on every coat so a flat colour still reads as fur.
      const grain = (noise(u, v, 16, 3) - 0.5) * 0.1;
      if (coat.pattern === 'tabby' || coat.pattern === 'stripe') {
        // Wavy dark bands across the height (rings round limbs, bars over the head).
        const wave = Math.sin((v + noise(u, v, 4, 5) * 0.12) * Math.PI * 2 * 2);
        const edge = coat.pattern === 'tabby' ? 0.72 : 0.8;
        if (wave > edge) c.lerp(mark, coat.pattern === 'tabby' ? 0.95 : 0.55);
      } else if (coat.pattern === 'calico') {
        const n = noise(u, v, 4, 7);
        const m = noise(u, v, 4, 11);
        if (n > 0.6) c.copy(mark);
        else if (m > 0.64) c.copy(mark2);
      } else if (coat.pattern === 'patched') {
        if (noise(u, v, 4, 13) > 0.62) c.copy(mark);
      }
      c.convertLinearToSRGB();
      const k = 1 + grain;
      const i = (y * TEX + x) * 4;
      data[i] = Math.max(0, Math.min(255, Math.round(c.r * 255 * k)));
      data[i + 1] = Math.max(0, Math.min(255, Math.round(c.g * 255 * k)));
      data[i + 2] = Math.max(0, Math.min(255, Math.round(c.b * 255 * k)));
      data[i + 3] = 255;
    }
  }
  const t = new DataTexture(data, TEX, TEX, RGBAFormat, UnsignedByteType);
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearFilter;
  t.colorSpace = 'srgb';
  t.needsUpdate = true;
  texCache.set(coat.id, t);
  return t;
}

// ---------------------------------------------------------------- skin re-mapping

const geoCache = new Map<string, WeakMap<BufferGeometry, BufferGeometry>>();

/**
 * A copy of a skinned body geometry whose skin triangles form material group 0 (fur) and the rest group 1 (the original
 * palette material). Skin vertices get position-mapped UVs for the fur texture; the head's lower front gets lighter vertex colour.
 */
function furGeometry(src: BufferGeometry, isHead: boolean, coat: Coat, unit: number, miny: number, maxU: number): BufferGeometry {
  let perCoat = geoCache.get(coat.id);
  if (!perCoat) geoCache.set(coat.id, (perCoat = new WeakMap()));
  const hit = perCoat.get(src);
  if (hit) return hit;
  const g = src.clone();
  const uv = g.getAttribute('uv') as BufferAttribute | undefined;
  const pos = g.getAttribute('position') as BufferAttribute;
  const index = g.getIndex();
  if (!uv || !index) {
    perCoat.set(src, g);
    return g;
  }
  const n = pos.count;
  const skin = new Uint8Array(n);
  for (let i = 0; i < n; i++) skin[i] = uv.getX(i) < maxU && uv.getY(i) < SKIN_V ? 1 : 0;
  const tris = index.count / 3;
  const furIdx: number[] = [];
  const restIdx: number[] = [];
  for (let t = 0; t < tris; t++) {
    const a = index.getX(t * 3);
    const b = index.getX(t * 3 + 1);
    const c = index.getX(t * 3 + 2);
    (skin[a] && skin[b] && skin[c] ? furIdx : restIdx).push(a, b, c);
  }
  g.setIndex([...furIdx, ...restIdx]);
  g.clearGroups();
  if (furIdx.length) g.addGroup(0, furIdx.length, 0);
  if (restIdx.length) g.addGroup(furIdx.length, restIdx.length, 1);
  // Position-mapped UVs for skin vertices.
  const colors = new Float32Array(n * 3).fill(1);
  const belly = new Color(coat.belly);
  const baseC = new Color(coat.base);
  const light = new Color(belly.r / Math.max(0.05, baseC.r), belly.g / Math.max(0.05, baseC.g), belly.b / Math.max(0.05, baseC.b));
  let minz = Infinity;
  let maxz = -Infinity;
  let maxy = -Infinity;
  for (let i = 0; i < n; i++) {
    if (!skin[i]) continue;
    minz = Math.min(minz, pos.getZ(i));
    maxz = Math.max(maxz, pos.getZ(i));
    maxy = Math.max(maxy, pos.getY(i));
  }
  for (let i = 0; i < n; i++) {
    if (!skin[i]) continue;
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    uv.setXY(i, ((x + z * 0.7) / unit) * (isHead ? 1.6 : 2.4), ((y - miny) / unit) * (isHead ? 1.6 : 2.4));
  }
  if (isHead) {
    // Lighter lower half of the face (below the eye line): a vertex colour, cheap and soft.
    let sumY = 0;
    let cnt = 0;
    for (let i = 0; i < n; i++) if (skin[i]) { sumY += pos.getY(i); cnt++; }
    const mid = cnt ? sumY / cnt : 0;
    for (let i = 0; i < n; i++) {
      const front = skin[i] && pos.getZ(i) > minz + (maxz - minz) * 0.55;
      const low = pos.getY(i) < mid;
      colors[i * 3] = front && low ? light.r : 1;
      colors[i * 3 + 1] = front && low ? light.g : 1;
      colors[i * 3 + 2] = front && low ? light.b : 1;
    }
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  uv.needsUpdate = true;
  perCoat.set(src, g);
  return g;
}

// ---------------------------------------------------------------- parts

const unitSphere = new SphereGeometry(1, 7, 5);
const unitBox = new BoxGeometry(1, 1, 1);
const unitCone3 = new ConeGeometry(1, 1, 3);

function lambert(color: number, mats: Material[], extra: { vertexColors?: boolean } = {}): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ color, ...extra });
  mats.push(m);
  return m;
}

function blob(mat: Material, pos: [number, number, number], size: [number, number, number], rot: [number, number, number] = [0, 0, 0]): Mesh {
  const m = new Mesh(unitSphere, mat);
  m.position.set(...pos);
  m.scale.set(...size);
  m.rotation.set(...rot);
  m.castShadow = true;
  return m;
}

/** A pointed triangular cat ear (outer fur and a warm inner face), leaning out. */
function catEar(side: number, outer: Material, inner: Material): Group {
  const g = new Group();
  const o = new Mesh(unitCone3, outer);
  o.scale.set(0.31, 0.74, 0.12);
  o.position.set(0, 0.37, 0);
  const i = new Mesh(unitCone3, inner);
  i.scale.set(0.2, 0.52, 0.08);
  i.position.set(0, 0.29, 0.06);
  o.castShadow = true;
  g.add(o, i);
  g.position.set(0.34 * side, 0.82, 0.02);
  g.rotation.set(-0.12, 0, -0.32 * side);
  return g;
}

/** A long rabbit ear: an elongated blob with a warm inner. `flop` lets it hang down the side of the head. */
function rabbitEar(side: number, outer: Material, inner: Material, flop: boolean): Group {
  const pivot = new Group();
  const o = blob(outer, [0, 0.72, 0], [0.2, 0.76, 0.07]);
  const i = blob(inner, [0, 0.72, 0.05], [0.12, 0.6, 0.035]);
  pivot.add(o, i);
  pivot.position.set(0.22 * side, 0.88, -0.02);
  pivot.rotation.set(-0.08, 0, flop ? side * 2.05 : -side * 0.14);
  if (flop) {
    // Hanging: shorter reach so it rests at the cheek.
    o.scale.set(0.2, 0.55, 0.07);
    o.position.y = 0.5;
    i.position.y = 0.5;
    i.scale.set(0.12, 0.42, 0.035);
  }
  return pivot;
}

/** The tail: a tapered tube along a bezier-like curve; `aT` (0 at the root, 1 at the tip) drives the sway in the vertex shader. */
function catTail(coat: Coat, mats: Material[]): Mesh {
  const curve = new CatmullRomCurve3([new Vector3(0, 0.12, -0.34), new Vector3(0, 0.02, -0.78), new Vector3(0, 0.3, -1.12), new Vector3(0.05, 0.78, -1.2), new Vector3(0.0, 1.14, -1.02)]);
  const seg = 12;
  const radial = 5;
  const g = new TubeGeometry(curve, seg, 1, radial, false);
  const pos = g.getAttribute('position') as BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const aT = new Float32Array(pos.count);
  const base = new Color(coat.base);
  const dark = new Color(coat.mark ?? coat.base);
  // The tip stays the coat colour (a pale belly tip read as a mismatched tail on bulky bodies).
  const tip = new Color(coat.pattern === 'tabby' || coat.pattern === 'stripe' ? (coat.mark ?? coat.base) : coat.base);
  const centre = new Vector3();
  const v = new Vector3();
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const ring = Math.floor(i / (radial + 1));
    const t = ring / seg;
    curve.getPointAt(t, centre);
    v.fromBufferAttribute(pos, i).sub(centre);
    // Taper from a thick root to a rounded tip.
    const r = 0.115 * (1 - 0.55 * t) * (t > 0.92 ? 1 - (t - 0.92) * 9 : 1);
    v.multiplyScalar(Math.max(0.01, r)).add(centre);
    pos.setXYZ(i, v.x, v.y, v.z);
    aT[i] = t;
    const banded = (coat.pattern === 'tabby' || coat.pattern === 'stripe') && ring % 3 === 1;
    c.copy(t > 0.82 ? tip : banded ? dark : base);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  g.setAttribute('aT', new Float32BufferAttribute(aT, 1));
  g.computeVertexNormals();
  const mat = new MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
  mats.push(mat);
  // Gentle idle sway in the vertex shader; the time uniform is refreshed by the mesh as it is drawn.
  const uTime = { value: 0 };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms['uTime'] = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute float aT;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat sw = aT * aT;\ntransformed.x += sin(uTime * 2.1 + aT * 2.6) * 0.16 * sw;\ntransformed.y += sin(uTime * 1.5 + aT * 2.0) * 0.05 * sw;');
  };
  const m = new Mesh(g, mat);
  m.castShadow = true;
  m.frustumCulled = false;
  m.onBeforeRender = () => {
    uTime.value = performance.now() / 1000;
  };
  return m;
}

function whiskers(mat: Material): Group {
  const g = new Group();
  for (const side of [1, -1]) {
    for (let k = 0; k < 3; k++) {
      const w = new Mesh(unitBox, mat);
      w.scale.set(0.22, 0.008, 0.008);
      w.position.set(0.28 * side, 0.3 + (k - 1) * 0.04, 0.5);
      w.rotation.set(0, side * 0.35, side * (k - 1) * 0.22);
      g.add(w);
    }
  }
  return g;
}

/** Dress a hero model with fur, ears, muzzle and tail. `mats` takes the new materials (flash and fade). */
export function dressFur(inner: Object3D, fur: FurSpec, mats: Material[]): void {
  const coat = coatFor(fur.kind, fur.coat);
  // The skinned body meshes share one coordinate space: measure it once to scale the fur pattern.
  let miny = Infinity;
  let maxy = -Infinity;
  const skinned: SkinnedMesh[] = [];
  inner.traverse((o) => {
    const m = o as SkinnedMesh;
    // Not the outline hulls: furred, they would draw a black shell over the face.
    if (!m.isSkinnedMesh || !m.geometry || m.userData.creatureOutline) return;
    skinned.push(m);
    m.geometry.computeBoundingBox();
    const b = m.geometry.boundingBox;
    if (b) {
      miny = Math.min(miny, b.min.y);
      maxy = Math.max(maxy, b.max.y);
    }
  });
  const unit = Math.max(0.1, maxy - miny);
  const furMat = new MeshLambertMaterial({ map: furTexture(coat), vertexColors: true });
  mats.push(furMat);
  for (const m of skinned) {
    if (Array.isArray(m.material)) continue;
    const orig = m.material;
    m.geometry = furGeometry(m.geometry, /head$/i.test(m.name), coat, unit, miny, skinU(m.name));
    m.material = [furMat, orig];
  }
  const head = inner.getObjectByName('head');
  const hips = inner.getObjectByName('hips');
  const outer = lambert(coat.base, mats);
  const innerM = lambert(coat.inner, mats);
  const bellyM = lambert(coat.belly, mats);
  const noseM = lambert(NOSE, mats);
  if (head) {
    if (fur.kind === 'cat') {
      // The tiger (rakshasa) has short ears, a broad muzzle and fangs.
      const big = coat.id === 'tiger';
      for (const side of [1, -1]) {
        const ear = catEar(side, outer, innerM);
        if (big) ear.scale.set(1.15, 0.6, 1.2);
        head.add(ear);
        if (big) {
          head.add(blob(bellyM, [0.1 * side, 0.27, 0.52], [0.14, 0.11, 0.13]));
          const fang = blob(lambert(TOOTH, mats), [0.09 * side, 0.15, 0.6], [0.025, 0.075, 0.025]);
          head.add(fang);
        }
      }
      if (big) {
        // Bold bars over the crown and on the cheeks.
        const bar = lambert(coat.mark ?? 0x241814, mats);
        for (const [y, z, w] of [[0.86, 0.36, 0.13], [0.97, 0.2, 0.19], [1.02, 0.0, 0.24], [0.97, -0.22, 0.22]] as const) head.add(blob(bar, [0, y, z], [w, 0.035, 0.045]));
        for (const side of [1, -1]) for (const k of [0, 1, 2]) head.add(blob(bar, [0.5 * side, 0.32 + k * 0.13, 0.12 - k * 0.03], [0.05, 0.028, 0.15]));
      }
      if (!big) head.add(blob(bellyM, [0, 0.3, 0.5], [0.15, 0.1, 0.1]));
      head.add(blob(noseM, big ? [0, 0.36, 0.64] : [0, 0.34, 0.6], big ? [0.07, 0.045, 0.035] : [0.04, 0.028, 0.025]));
      head.add(whiskers(lambert(WHISKER, mats)));
    } else {
      rabbitEars(head, outer, innerM, !!fur.flop);
      for (const side of [1, -1]) head.add(blob(bellyM, [0.06 * side, 0.3, 0.5], [0.1, 0.085, 0.095]));
      head.add(blob(noseM, [0, 0.35, 0.6], [0.04, 0.03, 0.025]));
      const tooth = new Mesh(unitSphere, lambert(TOOTH, mats));
      tooth.scale.set(0.045, 0.06, 0.018);
      tooth.position.set(0, 0.22, 0.57);
      head.add(tooth);
    }
  }
  if (hips) {
    if (fur.kind === 'cat') hips.add(catTail(coat, mats));
    else hips.add(blob(bellyM, [0, 0.12, -0.5], [0.2, 0.2, 0.2]));
  }
}

function rabbitEars(head: Object3D, outer: Material, inner: Material, flop: boolean): void {
  head.add(rabbitEar(1, outer, inner, false));
  head.add(rabbitEar(-1, outer, inner, flop));
}

import { BufferAttribute, BufferGeometry, CanvasTexture, Color, Mesh, MeshLambertMaterial, Raycaster, SRGBColorSpace, Texture, Vector3 } from 'three';
import type { Material, Object3D, SkinnedMesh } from 'three';
import type { MonsterDef, VisualSpec } from '../core/types';
import { PORTRAIT_COLORS } from '../data/portraitColors';
import { EXPRESSIONS, FACE_AREA, FACE_CELL, FACE_TUNING, drawFace, faceEligibility, faceSpecFor, isPlainHuman, skinToneFor, HEAD_MESH } from './faces';
import type { Expression } from './faces';
import { HAIR_TUNING, buildFacialHair, facialHairFor } from './facialHair';
import type { BuiltHair } from './facialHair';
import { rigGearOf } from './monsterGear';

/**
 * Three.js side of the painted faces (src/render/faces.ts) and coded hair (facialHair.ts). Per model file, once (`rigFor`): find the head mesh and
 * its texture, repaint the baked eye and brow vertices to the skin texel, sample the model's skin and hair colours, and raycast a thin curved
 * decal patch over the front of the face. Per figure: a small canvas atlas (one cell per expression) as the decal's texture, an optional skin-tone
 * variant of the model's palette texture, and the hair. The decal never takes the colour jitter, so painted features stay crisp.
 */
interface Pixels {
  w: number;
  h: number;
  data: Uint8ClampedArray;
}

const PIXELS = new WeakMap<object, Pixels>();
function pixelsOf(tex: Texture): Pixels | undefined {
  const img = tex.image as CanvasImageSource & { width: number; height: number };
  if (!img || typeof document === 'undefined') return undefined;
  let p = PIXELS.get(img);
  if (!p) {
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) return undefined;
    g.drawImage(img, 0, 0);
    p = { w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
    PIXELS.set(img, p);
  }
  return p;
}

export interface FaceRig {
  family: 'rogue' | 'mage' | 'knight' | 'barbarian';
  hooded: boolean;
  /** The cleaned head geometry (eyes and brows repainted as skin), shared by every figure of this model file. */
  geometry: BufferGeometry;
  /** The decal patch over the face, in head-bone space, UVs 0..1 across one cell. */
  patch: BufferGeometry | null;
  /** The model's own skin and hair colours (0xRRGGBB). */
  skin: number;
  hair: number;
  /** The model's cloth: the commonest colour of its body mesh (0xRRGGBB), or -1. */
  cloth: number;
  /** Palette pixels (y * w + x) that are skin, recoloured by a skin tone. */
  skinPx: Int32Array;
  /** Per skin-tone variants of the palette texture, by 12-bit tone. */
  tones: Map<number, Texture>;
}

const RIGS = new Map<string, FaceRig | null>();
const rgbDist = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!) / 255;

function headParts(inner: Object3D): { mesh?: SkinnedMesh; bone?: Object3D } {
  let mesh: SkinnedMesh | undefined;
  let bone: Object3D | undefined;
  inner.traverse((o) => {
    if ((o as Mesh).isMesh && HEAD_MESH.test(o.name)) mesh = o as SkinnedMesh;
    if (!bone && /^head$/i.test(o.name)) bone = o;
  });
  return { mesh, bone };
}

/** Builds (once per model file) what faces need; null when the file has no usable head. Call with an instantiated clone. */
export function rigFor(url: string, inner: Object3D): FaceRig | null {
  const cached = RIGS.get(url);
  if (cached !== undefined) return cached;
  const rig = buildRig(inner);
  RIGS.set(url, rig);
  return rig;
}

function buildRig(inner: Object3D): FaceRig | null {
  const { mesh, bone } = headParts(inner);
  if (!mesh || !bone) return null;
  const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as Material & { map?: Texture | null };
  const map = mat?.map;
  const pix = map ? pixelsOf(map) : undefined;
  const uv = mesh.geometry.attributes.uv;
  const pos = mesh.geometry.attributes.position;
  if (!pix || !uv || !pos) return null;
  inner.updateMatrixWorld(true);
  mesh.skeleton?.update();
  const inv = bone.matrixWorld.clone().invert();
  const v = new Vector3();
  const n = pos.count;
  const px = new Int32Array(n);
  const col: number[][] = [];
  const hp: Vector3[] = [];
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i);
    mesh.applyBoneTransform(i, v);
    v.applyMatrix4(mesh.matrixWorld).applyMatrix4(inv);
    hp.push(v.clone());
    const x = Math.min(pix.w - 1, Math.max(0, Math.floor(uv.getX(i) * pix.w)));
    const y = Math.min(pix.h - 1, Math.max(0, Math.floor(uv.getY(i) * pix.h)));
    px[i] = y * pix.w + x;
    col.push([pix.data[px[i]! * 4]!, pix.data[px[i]! * 4 + 1]!, pix.data[px[i]! * 4 + 2]!]);
  }
  const family = (/^(Knight|Barbarian|Rogue|Mage)/.exec(mesh.name)?.[1] ?? 'Rogue').toLowerCase() as FaceRig['family'];
  // The model's skin: the commonest texel on the cheeks and chin.
  const key = (c: number[]): number => (c[0]! >> 4) * 256 + (c[1]! >> 4) * 16 + (c[2]! >> 4);
  const votes = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const p = hp[i]!;
    if (p.z > 0.3 && p.y > 0.1 && p.y < 0.3 && Math.abs(p.x) < 0.4) (votes.get(key(col[i]!)) ?? votes.set(key(col[i]!), []).get(key(col[i]!))!).push(i);
  }
  let best: number[] = [];
  for (const a of votes.values()) if (a.length > best.length) best = a;
  if (best.length === 0) return null;
  const skinC = col[best[0]!]!;
  const skinPxIndex = px[best[0]!]!;
  // Hair: the commonest texel high on the back of the head.
  const hv = new Map<number, number[]>();
  for (let i = 0; i < n; i++) if (hp[i]!.y > 0.72 && rgbDist(col[i]!, skinC) > 0.2) (hv.get(key(col[i]!)) ?? hv.set(key(col[i]!), []).get(key(col[i]!))!).push(i);
  let hbest: number[] = [];
  for (const a of hv.values()) if (a.length > hbest.length) hbest = a;
  const hairC = hbest.length ? col[hbest[0]!]! : [60, 40, 30];

  // Repaint the baked eyes, brows and lips as skin: a triangle lying wholly on the front of the face gets the skin texel
  // on all three corners (per triangle, so the hair fringe above keeps its own gradient). The geometry is un-indexed for that.
  const lower = family === 'barbarian' ? 0.28 : 0.12;
  const idx = mesh.geometry.index;
  const flat = idx ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  const tri = idx ? Array.from(idx.array as ArrayLike<number>) : Array.from({ length: n }, (_, i) => i);
  const uvs = flat.attributes.uv!.array as Float32Array;
  // Texel centre, so bilinear filtering does not bleed the neighbouring palette cell in.
  const su = (Math.floor((uv.array as ArrayLike<number>)[best[0]! * 2]! * pix.w) + 0.5) / pix.w;
  const sv = (Math.floor((uv.array as ArrayLike<number>)[best[0]! * 2 + 1]! * pix.h) + 0.5) / pix.h;
  const inZone = (p: Vector3): boolean => p.z > 0.2 && Math.abs(p.x) < 0.47 && p.y > lower && p.y < 0.56;
  for (let t = 0; t + 2 < tri.length; t += 3) {
    const ids = [tri[t]!, tri[t + 1]!, tri[t + 2]!];
    if (ids.every((i) => inZone(hp[i]!))) {
      for (let k = 0; k < 3; k++) {
        uvs[(t + k) * 2] = su;
        uvs[(t + k) * 2 + 1] = sv;
      }
    }
  }
  const geometry = flat;

  // Skin texels: palette pixels used by any mesh of the model whose colour is close to the skin (the hands share them).
  const skinSet = new Set<number>();
  const mark = (idx: number): void => {
    const x = idx % pix.w;
    const y = (idx - x) / pix.w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= pix.w || yy >= pix.h) continue;
      const k = yy * pix.w + xx;
      const c = [pix.data[k * 4]!, pix.data[k * 4 + 1]!, pix.data[k * 4 + 2]!];
      if (rgbDist(c, skinC) < 0.16) skinSet.add(k);
    }
  };
  mark(skinPxIndex);
  inner.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const mm = (Array.isArray(m.material) ? m.material[0] : m.material) as Material & { map?: Texture | null };
    if (!mm?.map || mm.map.image !== map!.image) return;
    const u = m.geometry.attributes.uv;
    if (!u) return;
    for (let i = 0; i < u.count; i++) {
      const x = Math.min(pix.w - 1, Math.max(0, Math.floor(u.getX(i) * pix.w)));
      const y = Math.min(pix.h - 1, Math.max(0, Math.floor(u.getY(i) * pix.h)));
      const k = y * pix.w + x;
      const c = [pix.data[k * 4]!, pix.data[k * 4 + 1]!, pix.data[k * 4 + 2]!];
      if (rgbDist(c, skinC) < 0.16) mark(k);
    }
  });

  // Cloth: the median texel colour over the body mesh.
  let cloth = -1;
  inner.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || !/_Body$/.test(m.name)) return;
    const u = m.geometry.attributes.uv;
    if (!u) return;
    const rs: number[] = [];
    const gs: number[] = [];
    const bs: number[] = [];
    for (let i = 0; i < u.count; i++) {
      const k = Math.min(pix.h - 1, Math.floor(u.getY(i) * pix.h)) * pix.w + Math.min(pix.w - 1, Math.floor(u.getX(i) * pix.w));
      rs.push(pix.data[k * 4]!);
      gs.push(pix.data[k * 4 + 1]!);
      bs.push(pix.data[k * 4 + 2]!);
    }
    const med = (a: number[]): number => a.sort((x, y) => x - y)[a.length >> 1]!;
    cloth = (med(rs) << 16) | (med(gs) << 8) | med(bs);
  });
  return {
    family,
    cloth,
    hooded: /Hooded/.test(mesh.name),
    geometry,
    patch: buildPatch(mesh, bone, inv),
    skin: (skinC[0]! << 16) | (skinC[1]! << 8) | skinC[2]!,
    hair: (hairC[0]! << 16) | (hairC[1]! << 8) | hairC[2]!,
    skinPx: Int32Array.from(skinSet),
    tones: new Map(),
  };
}

/** A curved patch hugging the front of the face (rays cast from in front onto the head mesh), a hair's breadth proud of the skin. */
function buildPatch(mesh: SkinnedMesh, bone: Object3D, inv: import('three').Matrix4): BufferGeometry | null {
  const nx = 16;
  const ny = 12;
  const rc = new Raycaster();
  const dirW = new Vector3(0, 0, -1).transformDirection(bone.matrixWorld);
  const o = new Vector3();
  const pos = new Float32Array((nx + 1) * (ny + 1) * 3);
  const uv = new Float32Array((nx + 1) * (ny + 1) * 2);
  let hits = 0;
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = -FACE_AREA.x + (2 * FACE_AREA.x * i) / nx;
      const y = FACE_AREA.y1 - ((FACE_AREA.y1 - FACE_AREA.y0) * j) / ny;
      o.set(x, y, 1.5).applyMatrix4(bone.matrixWorld);
      rc.set(o, dirW);
      const hit = rc.intersectObject(mesh, false)[0];
      let z = 0.46;
      if (hit) {
        z = hit.point.clone().applyMatrix4(inv).z;
        hits++;
      }
      const k = j * (nx + 1) + i;
      pos.set([x, y, z + 0.012], k * 3);
      uv.set([i / nx, 1 - j / ny], k * 2);
    }
  }
  if (hits < (nx + 1) * (ny + 1) * 0.6) return null;
  const idx: number[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      idx.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** The palette texture of a model with its skin texels recoloured to `tone` (shading ratios kept), cached per tone. */
function toneTexture(rig: FaceRig, src: Texture, tone: number): Texture | undefined {
  const q = ((tone >> 20) & 15) * 256 + ((tone >> 12) & 15) * 16 + ((tone >> 4) & 15);
  const hit = rig.tones.get(q);
  if (hit) return hit;
  const pix = pixelsOf(src);
  if (!pix) return undefined;
  const c = document.createElement('canvas');
  c.width = pix.w;
  c.height = pix.h;
  const g = c.getContext('2d')!;
  const out = g.createImageData(pix.w, pix.h);
  out.data.set(pix.data);
  const t = [((q >> 8) * 17), (((q >> 4) & 15) * 17), ((q & 15) * 17)];
  const s0 = [(rig.skin >> 16) & 255, (rig.skin >> 8) & 255, rig.skin & 255];
  for (const k of rig.skinPx) for (let ch = 0; ch < 3; ch++) out.data[k * 4 + ch] = Math.min(255, Math.round(pix.data[k * 4 + ch]! * (t[ch]! / Math.max(1, s0[ch]!))));
  g.putImageData(out, 0, 0);
  const tex = new CanvasTexture(c);
  tex.flipY = src.flipY;
  tex.colorSpace = src.colorSpace;
  tex.wrapS = src.wrapS;
  tex.wrapT = src.wrapT;
  tex.magFilter = src.magFilter;
  tex.minFilter = src.minFilter;
  tex.generateMipmaps = src.generateMipmaps;
  rig.tones.set(q, tex);
  return tex;
}

/** How far two colours are apart in hue and strength (0 = alike); only chromatic colours clash by hue. */
export function colorClash(a: number, b: number): number {
  const A = new Color(a).getHSL({ h: 0, s: 0, l: 0 });
  const B = new Color(b).getHSL({ h: 0, s: 0, l: 0 });
  const dh = Math.min(Math.abs(A.h - B.h), 1 - Math.abs(A.h - B.h));
  const chroma = Math.min(A.s, B.s);
  return dh * 2 * Math.min(1, chroma * 3) + Math.abs(A.l - B.l) * 0.5;
}
export const CLOTH_TINT = { clash: 0.28, strength: 0.3 };
/** The multiplier colour that nudges the model's cloth toward the portrait's when they clash strongly; undefined otherwise. */
export function clothTint(model: number, defId: string): number | undefined {
  const p = FACE_TUNING.usePortraits ? PORTRAIT_COLORS[defId]?.cloth : undefined;
  if (model < 0 || p === undefined || colorClash(model, p) < CLOTH_TINT.clash) return undefined;
  const ratio = (s: number): number => {
    const m = Math.max(20, (model >> s) & 255);
    return Math.max(0.5, Math.min(1.5, ((p >> s) & 255) / m));
  };
  const mix = (s: number): number => Math.round(Math.max(0, Math.min(1, 1 + (ratio(s) - 1) * CLOTH_TINT.strength)) * 255);
  return (mix(16) << 16) | (mix(8) << 8) | mix(0);
}

export interface FaceHandle {
  set(expr: Expression): void;
  readonly expression: Expression;
}

export interface Dressed {
  /** Face handle when a painted face is on. */
  face?: FaceHandle;
  materials: Material[];
  /** What was chosen, for tests and previews. */
  info: { face: boolean; skin?: number; cloth?: number; hair?: string[]; skipped?: string };
  dispose(): void;
}

export interface DressOpts {
  url: string;
  inner: Object3D;
  id: string;
  def: Pick<MonsterDef, 'id' | 'type'>;
  visual: Pick<VisualSpec, 'hide' | 'headTint' | 'bare'>;
  unique: boolean;
  /** The head slot is already taken by worn gear (a hat, hood, helm or crown). */
  headGear: boolean;
}

/** Applies the painted face, skin tone and coded hair to one instantiated figure. Everything is optional and degrades to the model as it was. */
export function dressHead(o: DressOpts): Dressed {
  const none = (skipped: string): Dressed => ({ materials: [], info: { face: false, skipped }, dispose() {} });
  const names: string[] = [];
  o.inner.traverse((c) => {
    if ((c as Mesh).isMesh) names.push(c.name);
  });
  const ok = faceEligibility(o.def, o.visual, names);
  const plain = FACE_TUNING.enabled && FACE_TUNING.skinTones && isPlainHuman(o.def, o.visual);
  if (!ok.ok && !plain) return none(ok.reason);
  const rig = rigFor(o.url, o.inner);
  const { mesh, bone } = headParts(o.inner);
  if (!rig || !mesh || !bone) return none('no-rig');
  const materials: Material[] = [];
  const disposers: (() => void)[] = [];
  const info: Dressed['info'] = { face: false };

  // Skin tone: a natural range for plain humans, the portrait's skin for named creatures; palette variant shared by head and hands.
  let skin = rig.skin;
  if (plain && rig.skinPx.length) {
    skin = skinToneFor(o.id, o.def.id, o.unique);
    const base = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as Material & { map?: Texture | null };
    const variant = base.map ? toneTexture(rig, base.map, skin) : undefined;
    if (variant) {
      o.inner.traverse((c) => {
        const m = c as Mesh;
        if (!m.isMesh) return;
        for (const mm of Array.isArray(m.material) ? m.material : [m.material]) {
          const s = mm as Material & { map?: Texture | null };
          if (s.map && s.map.image === base.map!.image) {
            s.map = variant;
            s.needsUpdate = true;
          }
        }
      });
      info.skin = skin;
    }
  }

  // Subtle cloth tint when the model's cloth clashes strongly with its portrait (a red-shirted bandit whose portrait wears green).
  const tint = clothTint(rig.cloth, o.def.id);
  if (tint !== undefined) {
    o.inner.traverse((c) => {
      const m = c as Mesh;
      if (!m.isMesh || !/_(Body|Arm(Left|Right)|Leg(Left|Right))$/.test(m.name)) return;
      for (const mm of Array.isArray(m.material) ? m.material : [m.material]) (mm as Material & { color?: Color }).color?.multiply(new Color(tint));
    });
    info.cloth = tint;
  }

  // Hair first: a moustache or beard decides whether the mouth is painted.
  let hair: BuiltHair | undefined;
  const portraitHair = FACE_TUNING.usePortraits ? PORTRAIT_COLORS[o.def.id]?.hair : undefined;
  const hairSpec = HAIR_TUNING.enabled ? facialHairFor(o.id, o.def, { family: rig.family, hooded: rig.hooded, headGear: o.headGear || rigGearOf(names).head }, o.unique && portraitHair !== undefined ? portraitHair : rig.hair) : undefined;
  if (hairSpec && ok.ok) {
    hair = buildFacialHair(hairSpec);
    bone.add(hair.object);
    materials.push(...hair.materials);
    info.hair = ([hairSpec.beard, hairSpec.moustache, hairSpec.tie] as (string | undefined)[]).filter((x): x is string => !!x);
  }

  let face: FaceHandle | undefined;
  let canvasTex: CanvasTexture | undefined;
  let decalMat: MeshLambertMaterial | undefined;
  let decal: Mesh | undefined;
  if (ok.ok && rig.patch) {
    mesh.geometry = rig.geometry;
    const spec = faceSpecFor(o.id, { defId: o.def.id, skin, hair: hairSpec?.color ?? rig.hair, hairy: !!(hairSpec?.beard || hairSpec?.moustache), unique: o.unique });
    const cv = document.createElement('canvas');
    cv.width = FACE_CELL.w * EXPRESSIONS.length;
    cv.height = FACE_CELL.h;
    const g = cv.getContext('2d')!;
    EXPRESSIONS.forEach((e, i) => drawFace(g as never, spec, e, i * FACE_CELL.w));
    canvasTex = new CanvasTexture(cv);
    canvasTex.colorSpace = SRGBColorSpace;
    canvasTex.repeat.set(1 / EXPRESSIONS.length, 1);
    decalMat = new MeshLambertMaterial({ map: canvasTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    // Painted features keep their own colour: no emissive base, no tint.
    decalMat.color = new Color(0xffffff);
    decal = new Mesh(rig.patch, decalMat);
    decal.renderOrder = 1;
    bone.add(decal);
    materials.push(decalMat);
    let cur: Expression = 'neutral';
    face = {
      set(expr) {
        if (expr === cur) return;
        cur = expr;
        canvasTex!.offset.x = EXPRESSIONS.indexOf(expr) / EXPRESSIONS.length;
      },
      get expression() {
        return cur;
      },
    };
    info.face = true;
  } else if (!ok.ok) info.skipped = ok.reason;

  return {
    face,
    materials,
    info,
    dispose() {
      hair?.dispose();
      canvasTex?.dispose();
      decalMat?.dispose();
      for (const d of disposers) d();
    },
  };
}

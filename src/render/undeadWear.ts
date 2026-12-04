import { BufferAttribute, BufferGeometry, Box3, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Matrix4, SphereGeometry, Vector3, AdditiveBlending } from 'three';
import type { Material, Object3D } from 'three';
import { LOOK_TIME, currentLookQuality } from './creatureLook';
import type { CreatureLookSpec } from './creatureLook';
import { hashString, seededRandom } from './variation';
import { UNDEAD_TUNING } from './undeadPlan';
import type { TrailSpec, UndeadPlan, WearId } from './undeadPlan';

/**
 * Builds and attaches the undead extras of a plan (src/render/undeadPlan.ts): rig eye glow or fallback eye spheres, wear pieces, trailing
 * wisps, a cowl, the grave-dirt shader spec and the hidden parts. Pieces are authored in units of the figure's height and fixed upright
 * in the figure's frame at attach time (`place`), then ride on a bone, so they follow the animation whatever the rig's bone orientation or scale.
 */

/** Rig eye materials: the skeleton rigs' 'Glow', the ghost rigs' 'Eye_White', the minotaur's 'Bull_Eye'; also any mesh called *eye*. */
export const isRigEye = (mesh: Mesh, mat: Material): boolean => /^(glow|eye_?white|bull_?eye)/i.test(mat.name) || /eye/i.test(mesh.name);

/** Colours the rig's own eye materials (private clones) with the eye colour; true when the rig has any. */
export function tintRigEyes(inner: Object3D, color: number): boolean {
  let found = false;
  inner.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!isRigEye(mesh, m)) continue;
      found = true;
      const c = (m as Material & { color?: Color }).color;
      if (c) c.set(color);
      const em = (m as Material & { emissive?: Color }).emissive;
      if (em) em.set(0x000000);
    }
  });
  return found;
}

/** Spec for the body shader: the eye glow on rig eyes plus the grave dirt, from the plan and the model's bind-pose height range. */
export function lookSpecFor(base: CreatureLookSpec | null, plan: UndeadPlan, inner: Object3D, strength = UNDEAD_TUNING.dirtStrength): CreatureLookSpec | null {
  const spec: CreatureLookSpec = { ...(base ?? {}) };
  if (plan.eye) spec.eyes = plan.eye;
  if (plan.dirt) {
    let y0 = Infinity;
    let y1 = -Infinity;
    inner.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      if (/eye|jaw|axe|sword|staff|blade|weapon/i.test(mesh.name)) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const b = mesh.geometry.boundingBox!;
      y0 = Math.min(y0, b.min.y);
      y1 = Math.max(y1, b.max.y);
    });
    if (y1 > y0) spec.dirt = { color: 0x2a1e12, strength, y0, y1: y0 + (y1 - y0) * 0.4 };
  }
  return spec;
}

// ---- bones and placement ------------------------------------------------------------------------------------------------

export const BONE_NAMES = {
  head: /^head$/i,
  chest: /^(chest|spine2|torso)$/i,
  hips: /^(hips|body1|root)$/i,
  shin: /^(lowerleg|leftleg|rightleg)/i,
};

/** The figure's height in root units from the bone positions (a skinned mesh's box ignores the armature's scale on some rigs); the highest bone is the head's base unless the rig has a head-top bone, so a head's worth is added. */
export function figureHeight(inner: Object3D): number {
  let lo = Infinity;
  let hi = -Infinity;
  let topBone = false;
  const v = new Vector3();
  inner.traverse((o) => {
    if (!(o as { isBone?: boolean }).isBone || /ik|control|pole|target|slot/i.test(o.name)) return;
    if (/top_?end/i.test(o.name)) topBone = true;
    o.getWorldPosition(v);
    lo = Math.min(lo, v.y);
    hi = Math.max(hi, v.y);
  });
  if (!(hi > lo)) return Math.max(0.5, new Box3().setFromObject(inner).max.y);
  return (hi - Math.min(0, lo)) * (topBone ? 1.05 : 1.3);
}

export function findBone(inner: Object3D, re: RegExp): Object3D | undefined {
  let found: Object3D | undefined;
  inner.traverse((o) => {
    if (!found && (o as { isBone?: boolean }).isBone && re.test(o.name)) found = o;
  });
  return found;
}

/** Puts `obj` (authored in figure-height units, y up, z forward) on `bone` so it stands upright at root-space point `at` now and follows the bone afterwards. */
export function place(bone: Object3D, obj: Object3D, at: Vector3, h: number): void {
  bone.updateWorldMatrix(true, false);
  const want = new Matrix4().makeTranslation(at.x, at.y, at.z).scale(new Vector3(h, h, h));
  const local = new Matrix4().copy(bone.matrixWorld).invert().multiply(want);
  local.decompose(obj.position, obj.quaternion, obj.scale);
  bone.add(obj);
}

const boneAt = (bone: Object3D): Vector3 => bone.getWorldPosition(new Vector3());

// ---- ribbons --------------------------------------------------------------------------------------------------------

interface Strand {
  x: number;
  y: number;
  z: number;
  len: number;
  w: number;
  yaw: number;
  tilt: number;
  phase: number;
}

const SEGS = 6;

/** A merged set of hanging ribbon strips: attributes `aT` (0 at the top, 1 at the tip) and `aPh` (sway phase). */
function ribbonGeometry(strands: Strand[]): BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const aT: number[] = [];
  const aPh: number[] = [];
  const idx: number[] = [];
  for (const s of strands) {
    const base = pos.length / 3;
    const cy = Math.cos(s.yaw);
    const sy = Math.sin(s.yaw);
    for (let i = 0; i <= SEGS; i++) {
      const t = i / SEGS;
      const hw = (s.w / 2) * (1 - 0.55 * t);
      const y = -s.len * t;
      const zb = -s.tilt * s.len * t * t;
      for (const sx of [-1, 1]) {
        const lx = sx * hw;
        pos.push(s.x + lx * cy + zb * sy, s.y + y, s.z - lx * sy + zb * cy);
        nor.push(sy, 0, cy);
        aT.push(t);
        aPh.push(s.phase);
      }
    }
    for (let i = 0; i < SEGS; i++) {
      const a = base + i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('aT', new BufferAttribute(new Float32Array(aT), 1));
  g.setAttribute('aPh', new BufferAttribute(new Float32Array(aPh), 1));
  g.setIndex(idx);
  return g;
}

interface RibbonStyle {
  color: number;
  sway: number;
  speed: number;
  /** Fade to nothing at the tip (a see-through strand); otherwise opaque cloth. */
  fade?: number;
}

function ribbonMaterial(st: RibbonStyle): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ color: st.color, side: DoubleSide });
  const fade = st.fade ?? 0;
  if (fade > 0) {
    m.transparent = true;
    m.depthWrite = false;
    // The renderer's fade pass turns transparency off at full opacity; any base below 1 keeps it on (our alpha is in the shader).
    m.userData['baseOpacity'] = 0.998;
  }
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWTime = LOOK_TIME;
    shader.uniforms.uWSway = { value: st.sway };
    shader.uniforms.uWSpeed = { value: st.speed };
    shader.uniforms.uWFade = { value: fade > 0 ? fade : 1 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aT; attribute float aPh; uniform float uWTime; uniform float uWSway; uniform float uWSpeed; varying float vWT;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWT = aT;\ntransformed.x += sin(uWTime * uWSpeed + aPh + aT * 3.0) * uWSway * aT;\ntransformed.z += cos(uWTime * uWSpeed * 0.8 + aPh * 1.7 + aT * 2.0) * uWSway * 0.6 * aT;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vWT; uniform float uWFade;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= uWFade * (1.0 - smoothstep(0.15, 1.0, vWT));');
  };
  m.customProgramCacheKey = () => (fade > 0 ? 'uwear:ribbon:fade' : 'uwear:ribbon');
  return m;
}

function ribbonMesh(strands: Strand[], st: RibbonStyle, alpha = 1): Mesh {
  const m = new Mesh(ribbonGeometry(strands), ribbonMaterial(st));
  m.userData['alpha'] = alpha;
  m.frustumCulled = false;
  return m;
}

/** A fan of strands: count strips spread over `spread` (x), the lengths varied, leaning back by `tilt`. */
function fan(spec: Pick<TrailSpec, 'count' | 'len' | 'width' | 'spread' | 'tilt'>, r: () => number, front = false): Strand[] {
  const out: Strand[] = [];
  for (let i = 0; i < spec.count; i++) {
    const k = spec.count === 1 ? 0 : (i / (spec.count - 1)) * 2 - 1;
    out.push({
      x: k * spec.spread,
      y: 0,
      z: (front ? 1 : -1) * Math.abs(k) * spec.spread * 0.5,
      len: spec.len * (0.6 + 0.4 * r()),
      w: spec.width * (0.8 + 0.4 * r()),
      yaw: k * 0.6 * (front ? -1 : 1),
      tilt: front ? 0 : spec.tilt * (0.7 + 0.6 * r()),
      phase: r() * 6.28,
    });
  }
  return out;
}

/** Strands hung round a body: `count` over the arc centred on the front (+z), radius `rad`, each facing outwards and flaring a little. */
function ring(count: number, arc: number, rad: number, len: number, width: number, r: () => number): Strand[] {
  const out: Strand[] = [];
  for (let i = 0; i < count; i++) {
    const a = count === 1 ? 0 : (i / (count - 1) - 0.5) * arc;
    out.push({ x: Math.sin(a) * rad, y: 0, z: Math.cos(a) * rad, len: len * (0.55 + 0.45 * r()), w: width * (0.8 + 0.4 * r()), yaw: a, tilt: -0.12, phase: r() * 6.28 });
  }
  return out;
}

const RING_RADIUS: Record<string, number> = { skeleton: 0.19, zombie: 0.15, armoured: 0.15, mummy: 0.15, other: 0.12 };

// ---- pieces ---------------------------------------------------------------------------------------------------------

const CLOTH = [0x6a5a44, 0x58503e, 0x7a6850, 0x4f4a58, 0x6e6252];
/** Rag length by family: the skeleton rigs are short and top-heavy. */
/** Per-monster overrides (the chubby zombie's hips sit low in its tall measured height). */
const RAG_DEF: Record<string, number> = { zombie: 0.55, ogre_zombie: 0.55 };
const RAG_LEN: Record<string, number> = { skeleton: 0.9, zombie: 1, armoured: 0.9, mummy: 1.1, other: 1 };
const RUST = [0x7a4a2a, 0x6a3f24, 0x5c4a3c, 0x805030];

const mkGeo = <T extends BufferGeometry>(g: T, own: BufferGeometry[]): T => {
  own.push(g);
  return g;
};

export interface UndeadBuilt {
  materials: Material[];
  dispose(): void;
}

interface Ctx {
  inner: Object3D;
  /** Figure height (root space) and the seed. */
  h: number;
  seed: string;
  family: string;
  defId: string;
}

/** Everything the plan adds to a figure that is not a body-shader term. Call after the figure's size, pose and gear are settled. */
export function attachUndead(inner: Object3D, plan: UndeadPlan, seed: string, defId: string): UndeadBuilt {
  inner.updateWorldMatrix(true, true);
  const h = figureHeight(inner);
  const ctx: Ctx = { inner, h, seed, family: plan.family, defId };
  const materials: Material[] = [];
  const geos: BufferGeometry[] = [];
  const objs: Object3D[] = [];
  const r = seededRandom(hashString(`wear:${seed}`));
  const add = (bone: Object3D, obj: Object3D, at: Vector3): void => {
    place(bone, obj, at, h);
    objs.push(obj);
    obj.traverse((o) => {
      const m = (o as Mesh).material as Material | Material[] | undefined;
      if (m) for (const x of Array.isArray(m) ? m : [m]) if (!materials.includes(x)) materials.push(x);
      const g = (o as Mesh).geometry;
      if (g && !geos.includes(g)) geos.push(g);
    });
  };
  const head = findBone(inner, BONE_NAMES.head);
  const chest = findBone(inner, BONE_NAMES.chest);
  const hips = findBone(inner, BONE_NAMES.hips);
  const boneOf = (b: TrailSpec['bone']): Object3D | undefined => (b === 'head' ? head : b === 'chest' ? chest : hips);
  const rel = (bone: Object3D, x: number, y: number, z: number): Vector3 => boneAt(bone).add(new Vector3(x * h, y * h, z * h));

  // Fallback eyes: rigs without eye materials get two small emissive spheres on the head bone.
  if (plan.eye && head && !hasEyeMaterial(inner)) {
    const g = new Group();
    const eyeMat = new MeshBasicMaterial({ color: plan.eye.color });
    const halo = new MeshBasicMaterial({ color: plan.eye.color, transparent: true, opacity: 0.35, blending: AdditiveBlending, depthWrite: false });
    halo.userData['baseOpacity'] = 0.35;
    const core = mkGeo(new SphereGeometry(0.02, 6, 4), geos);
    const glow = mkGeo(new SphereGeometry(0.038, 6, 4), geos);
    for (const sx of [-1, 1]) {
      const c = new Mesh(core, eyeMat);
      c.position.set(sx * 0.03, 0, 0);
      const o = new Mesh(glow, halo);
      o.position.copy(c.position);
      g.add(c, o);
    }
    // Skull centre: a little above the head bone, the eyes about 0.45 of the way up and set forward.
    add(head, g, rel(head, 0, headRise(defId), 0.04 + headForward(defId)));
    materials.push(eyeMat, halo);
  }

  // Wear pieces.
  for (const id of plan.wear) buildWear(id, ctx, { head, chest, hips }, r, add, rel, geos);

  const sil = plan.silhouette;
  if (sil?.cowl && head) {
    const c = sil.cowl;
    const g = new Group();
    const mat = new MeshLambertMaterial({ color: c.color, side: DoubleSide });
    const cone = new Mesh(mkGeo(new ConeGeometry(c.radius, c.height, 8, 1, true), geos), mat);
    cone.position.y = c.height / 2;
    cone.rotation.x = -0.18;
    const collar = new Mesh(mkGeo(new CylinderGeometry(c.radius * 0.95, c.radius * 1.15, c.height * 0.25, 8, 1, true), geos), mat);
    collar.position.y = c.height * 0.02;
    g.add(cone, collar);
    add(head, g, rel(head, 0, -0.09, -0.03));
  }
  if (sil?.trails && UNDEAD_TUNING.trails && UNDEAD_TUNING.trailTiers[currentLookQuality()]) {
    for (const t of sil.trails) {
      const bone = boneOf(t.bone);
      if (!bone) continue;
      const m = ribbonMesh(fan(t, r), { color: t.color, sway: t.sway, speed: t.speed, fade: t.alpha }, t.alpha);
      add(bone, m, rel(bone, 0, t.y, t.z));
    }
  }
  return {
    materials,
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of materials) m.dispose();
      for (const o of objs) o.removeFromParent();
    },
  };
}

function hasEyeMaterial(inner: Object3D): boolean {
  let found = false;
  inner.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) if (isRigEye(mesh, m)) found = true;
  });
  return found;
}

/** Fallback eye placement, as fractions of the figure height from the head bone: models differ (a hunched ghoul vs a hero-rig vampire). */
const HEAD_RISE: Record<string, number> = { zombie: 0.09, ogre_zombie: 0.09 };
const HEAD_FORWARD: Record<string, number> = { zombie: 0.1, ogre_zombie: 0.1 };
const headRise = (defId: string): number => HEAD_RISE[defId] ?? 0.055;
const headForward = (defId: string): number => HEAD_FORWARD[defId] ?? 0;

type Bones = { head?: Object3D; chest?: Object3D; hips?: Object3D };
type Adder = (bone: Object3D, obj: Object3D, at: Vector3) => void;

function buildWear(id: WearId, ctx: Ctx, b: Bones, r: () => number, add: Adder, rel: (bone: Object3D, x: number, y: number, z: number) => Vector3, geos: BufferGeometry[]): void {
  const cloth = CLOTH[Math.floor(r() * CLOTH.length)]!;
  const rust = RUST[Math.floor(r() * RUST.length)]!;
  switch (id) {
    case 'rags_chest': {
      if (!b.chest) return;
      const rad = (RING_RADIUS[ctx.family] ?? 0.12) * 0.9;
      add(b.chest, ribbonMesh(ring(4, 1.7, rad, 0.3 * (RAG_LEN[ctx.family] ?? 1) * (RAG_DEF[ctx.defId] ?? 1), 0.07, r), { color: cloth, sway: 0.012, speed: 1.6 }), rel(b.chest, 0, 0.0, 0));
      break;
    }
    case 'rags_hips': {
      if (!b.hips) return;
      const rad = RING_RADIUS[ctx.family] ?? 0.12;
      add(b.hips, ribbonMesh(ring(6, 3.6, rad, 0.26 * (RAG_LEN[ctx.family] ?? 1) * (RAG_DEF[ctx.defId] ?? 1), 0.12, r), { color: cloth, sway: 0.014, speed: 1.9 }), rel(b.hips, 0, 0.0, 0));
      break;
    }
    case 'rust_pauldron': {
      if (!b.chest) return;
      const side = r() < 0.5 ? -1 : 1;
      const mat = new MeshLambertMaterial({ color: rust, flatShading: true });
      const g = new Group();
      const shell = new Mesh(mkGeo(new SphereGeometry(0.075, 7, 5, 0, Math.PI * 2, 0, Math.PI / 2), geos), mat);
      shell.scale.set(1.1, 0.8, 1);
      g.add(shell);
      // A dented rim.
      const rim = new Mesh(mkGeo(new CylinderGeometry(0.078, 0.082, 0.014, 7), geos), new MeshLambertMaterial({ color: new Color(rust).multiplyScalar(0.7).getHex(), flatShading: true }));
      g.add(rim);
      add(b.chest, g, rel(b.chest, side * (RING_RADIUS[ctx.family] ?? 0.12) * 0.95, 0.07, 0));
      break;
    }
    case 'rust_greave': {
      const shin = findBone(ctx.inner, BONE_NAMES.shin);
      if (!shin) return;
      const mat = new MeshLambertMaterial({ color: rust, flatShading: true });
      const m = new Mesh(mkGeo(new CylinderGeometry(0.036, 0.03, 0.1, 7, 1, true), geos), mat);
      mat.side = DoubleSide;
      const g = new Group();
      g.add(m);
      add(shin, g, rel(shin, 0, -0.05, 0));
      break;
    }
    case 'cobweb': {
      const bone = b.head ?? b.chest;
      if (!bone) return;
      const strands = fan({ count: 5, len: 0.3, width: 0.012, spread: 0.07, tilt: 0.3 }, r);
      const m = ribbonMesh(strands, { color: 0xe8e8e0, sway: 0.03, speed: 1.1, fade: 0.8 }, 0.5);
      add(bone, m, rel(bone, 0.04, 0.08, -0.03));
      break;
    }
  }
}

/** Hides what the plan removes: a jaw or arm mesh (skeleton rigs, by name). Returns the bone name whose scale tracks must be stripped from clips (zombie rigs), if any. */
export function applyMissing(inner: Object3D, plan: UndeadPlan): { bone?: Object3D } {
  if (!plan.missing) return {};
  let hidMesh = false;
  inner.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const n = mesh.name.toLowerCase();
    if (plan.missing === 'jaw' ? n.includes('jaw') : plan.missing === 'armL' ? /arm.?left/.test(n) : /arm.?right/.test(n)) {
      mesh.visible = false;
      hidMesh = true;
    }
  });
  if (hidMesh || plan.missing === 'jaw') return {};
  const re = plan.missing === 'armL' ? /^(lowerarm.?l|leftforearm)$/i : /^(lowerarm.?r|rightforearm)$/i;
  const bone = findBone(inner, re);
  if (bone) bone.scale.setScalar(0.0001);
  return { bone };
}

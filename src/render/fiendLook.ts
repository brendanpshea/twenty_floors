import { BufferAttribute, Color, Matrix3, Vector3 } from 'three';
import type { BufferGeometry, Material, Mesh, Object3D, SkinnedMesh } from 'three';
import { currentLookQuality } from './creatureLook';
import type { CreatureLookSpec } from './creatureLook';
import { buildBeard, buildHorns, buildSpines, buildTail, buildWings, partMesh } from './creatureParts';
import type { PartGeometry, PartMotion } from './creatureParts';
import { FIEND_TUNING, partColours } from './fiendPlan';
import type { FiendPlan } from './fiendPlan';
import { BONE_NAMES, figureHeight, findBone, place } from './undeadWear';

/**
 * Applies a fiend plan (src/render/fiendPlan.ts) to a figure: the figure-space attributes the skin and brand shaders read, the shader spec
 * (family tone, mottle, brand strokes), hiding the baked horns or wings a generated part replaces, and the horns, wings and tail themselves
 * (src/render/creatureParts.ts) riding on the head, chest and hips bones.
 */

/** Pieces that are not body: left out of the figure frame and of the skin. */
const NOT_BODY = /horn|wing|trident|hammer|blade|shield|club|sword|weapon|knife|axe|outline/i;

const FRAMED = new WeakSet<BufferGeometry>();

/**
 * Adds `aFig` (position) and `aFigN` (normal) to the body geometries of a figure: the bind pose in a frame that does not depend on the
 * model's own axes or scale: x across, y up from the feet in body heights, z forward. Cached on the geometry, so one instance per model pays.
 */
export function ensureFigAttrs(inner: Object3D): boolean {
  const meshes: Mesh[] = [];
  inner.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh && m.geometry && m.geometry.getAttribute('position')) meshes.push(m);
  });
  if (!meshes.length) return false;
  if (meshes.every((m) => FRAMED.has(m.geometry) || NOT_BODY.test(m.name))) return meshes.some((m) => m.geometry.getAttribute('aFig'));
  // Native scale, so the frame is the same for every instance of the model.
  const keep = inner.scale.clone();
  const sc = Math.max(keep.x, keep.y, keep.z) || 1;
  inner.scale.set(1, 1, 1);
  inner.updateWorldMatrix(true, true);
  const tmp = new Vector3();
  const nm = new Matrix3();
  interface Entry {
    m: Mesh;
    pos: Float32Array;
    nor: Float32Array;
  }
  const entries: Entry[] = [];
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const m of meshes) {
    if (FRAMED.has(m.geometry)) continue;
    const g = m.geometry;
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const pos = new Float32Array(p.count * 3);
    const nor = new Float32Array(p.count * 3);
    m.updateWorldMatrix(true, false);
    nm.getNormalMatrix(m.matrixWorld);
    const skinned = (m as SkinnedMesh).isSkinnedMesh;
    for (let i = 0; i < p.count; i++) {
      if (skinned) (m as SkinnedMesh).getVertexPosition(i, tmp);
      else tmp.fromBufferAttribute(p, i);
      tmp.applyMatrix4(m.matrixWorld);
      pos.set([tmp.x, tmp.y, tmp.z], i * 3);
      if (n) {
        tmp.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
        nor.set([tmp.x, tmp.y, tmp.z], i * 3);
      }
      if (!NOT_BODY.test(m.name)) {
        y0 = Math.min(y0, pos[i * 3 + 1]!);
        y1 = Math.max(y1, pos[i * 3 + 1]!);
      }
    }
    entries.push({ m, pos, nor });
  }
  inner.scale.copy(keep);
  inner.updateWorldMatrix(true, true);
  void sc;
  const H = y1 - y0;
  if (!(H > 1e-6)) return false;
  for (const e of entries) {
    const out = new Float32Array(e.pos.length);
    for (let i = 0; i < e.pos.length; i += 3) {
      out[i] = e.pos[i]! / H;
      out[i + 1] = (e.pos[i + 1]! - y0) / H;
      out[i + 2] = e.pos[i + 2]! / H;
    }
    e.m.geometry.setAttribute('aFig', new BufferAttribute(out, 3));
    e.m.geometry.setAttribute('aFigN', new BufferAttribute(e.nor, 3));
    FRAMED.add(e.m.geometry);
  }
  return true;
}

/** The shader spec for a fiend: the family tone and mottle, the brand, the family's eye glow. */
export function fiendLookSpec(base: CreatureLookSpec, plan: FiendPlan): CreatureLookSpec {
  const spec: CreatureLookSpec = { ...base };
  if (plan.skin) spec.skin = plan.skin;
  if (plan.brand) {
    const b = plan.brand;
    spec.brand = { color: b.color, strength: FIEND_TUNING.brandStrength, speed: b.speed, phase: b.phase, segs: b.segs, cx: 0, cy: b.cy, size: b.size, width: 0.075, armX: b.armX };
  }
  if (plan.eye !== undefined && spec.eyes) spec.eyes = { ...spec.eyes, color: plan.eye };
  // The family tone replaces the red rim of the generic fiend look only where the plan has its own brand colour.
  if (plan.entry.rim !== undefined && spec.rim) {
    spec.rim = { ...spec.rim, color: plan.entry.rim };
    spec.ember = undefined;
  } else if (plan.brand && plan.family === 'demon' && spec.rim) spec.rim = { ...spec.rim, color: new Color(plan.brand.color).lerp(new Color(0x8040a0), 0.4).getHex() };
  return spec;
}

/** The baked horn and wing meshes of the rig (F_Horns, Dragon_Wings*), their colours, and hides those the plan replaces. Call before outlines are built. */
export function hideBaked(inner: Object3D, plan: FiendPlan): { horn?: number; bone?: number; membrane?: number } {
  const colours: { horn?: number; bone?: number; membrane?: number } = {};
  inner.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as Material & { color?: Color };
    const hex = mat?.color?.getHex();
    if (/horn/i.test(m.name)) {
      colours.horn = hex;
      if (plan.hide.includes('horns')) m.visible = false;
    } else if (/wing/i.test(m.name)) {
      if (/_1$/.test(m.name)) colours.bone = hex;
      else colours.membrane = hex;
      if (plan.hide.includes('wings')) m.visible = false;
    }
  });
  return colours;
}

/** Scales the head bone; returns its name so the caller can strip scale tracks from the clips (they would put it back). */
export function applyHeadScale(inner: Object3D, plan: FiendPlan): string | undefined {
  if (plan.proportion.head === 1) return undefined;
  const bone = findBone(inner, BONE_NAMES.head);
  if (!bone) return undefined;
  bone.scale.multiplyScalar(plan.proportion.head);
  return bone.name;
}

export interface FiendBuilt {
  materials: Material[];
  parts: { kind: 'horns' | 'wings' | 'tail' | 'beard' | 'spines'; triangles: number }[];
  dispose(): void;
}

/** Builds the plan's horns, wings and tail and rides them on the bones. Call after the idle pose is set (rest poses can lie on the floor). */
export function attachFiend(inner: Object3D, plan: FiendPlan, seed: string, baked: { horn?: number; bone?: number; membrane?: number }): FiendBuilt {
  inner.updateWorldMatrix(true, true);
  const h = figureHeight(inner);
  const head = findBone(inner, BONE_NAMES.head);
  const chest = findBone(inner, BONE_NAMES.chest);
  const hips = findBone(inner, BONE_NAMES.hips);
  const cols = partColours(plan, baked);
  const anim = FIEND_TUNING.animTiers[currentLookQuality()];
  const out: FiendBuilt = { materials: [], parts: [], dispose() {} };
  const objs: Object3D[] = [];
  const geos: BufferGeometry[] = [];
  const e = plan.entry;
  const at = (bone: Object3D, x: number, y: number, z: number): Vector3 => bone.getWorldPosition(new Vector3()).add(new Vector3(x * h, y * h, z * h));
  const put = (kind: 'horns' | 'wings' | 'tail' | 'beard' | 'spines', bone: Object3D | undefined, where: Vector3 | null, part: PartGeometry, motion: PartMotion, double: boolean): void => {
    if (!bone || !where) {
      part.geometry.dispose();
      return;
    }
    const mesh = partMesh(part, anim ? motion : { ...motion, kind: 'none' }, double);
    place(bone, mesh, where, h);
    objs.push(mesh);
    geos.push(part.geometry);
    out.materials.push(mesh.material as Material);
    out.parts.push({ kind, triangles: part.triangles });
  };
  const phase = (Math.abs(seed.length * 7.3) % 6.28) + 1;
  if (plan.horns && head) {
    const hc = e.hornColor ?? cols.horn;
    const spec = { ...plan.horns, color: hc, tipColor: e.hornColor !== undefined ? new Color(hc).lerp(new Color(0xfff0c8), 0.5).getHex() : cols.tip };
    put('horns', head, at(head, 0, e.hornAt?.y ?? 0.06, e.hornAt?.z ?? 0), buildHorns(spec, seed), { kind: 'none', amp: 0, fold: 0, speed: 0, phase: 0 }, false);
  }
  if (plan.wings && chest) {
    const spec = { ...plan.wings, bone: e.wings?.bone ?? cols.bone, membrane: e.wings?.membrane ?? cols.membrane };
    put('wings', chest, at(chest, 0, e.wingAt?.y ?? 0.04, e.wingAt?.z ?? -0.04), buildWings(spec, seed), { kind: 'wing', amp: spec.flap, fold: spec.fold, speed: spec.speed, phase }, true);
  }
  if (plan.tail && hips) {
    const spec = { ...plan.tail, color: cols.tail, tipColor: cols.horn };
    put('tail', hips, at(hips, 0, e.tailAt?.y ?? 0, e.tailAt?.z ?? -0.03), buildTail(spec, seed), { kind: 'tail', amp: spec.sway, fold: 0, speed: spec.speed, phase }, true);
  }
  const tmpRel = (bone: Object3D, x: number, y: number, z: number): Vector3 => at(bone, x, y, z);
  if (plan.beard && head) {
    put('beard', head, tmpRel(head, 0, e.beardAt?.y ?? 0.035, e.beardAt?.z ?? 0.075), buildBeard(plan.beard, seed), { kind: 'tail', amp: plan.beard.sway, fold: 0, speed: plan.beard.speed, phase }, true);
  }
  if (plan.spines?.back && chest) put('spines', chest, tmpRel(chest, 0, 0.09, -0.04), buildSpines(plan.spines.back, seed), { kind: 'none', amp: 0, fold: 0, speed: 0, phase: 0 }, true);
  if (plan.spines?.arms) {
    for (const [re, sx] of [[/^upperarm.?l$/i, -1], [/^upperarm.?r$/i, 1]] as const) {
      const arm = findBone(inner, re);
      if (!arm) continue;
      const spec = { ...plan.spines.arms, dir: [sx * plan.spines.arms.dir[0], plan.spines.arms.dir[1], plan.spines.arms.dir[2]] as [number, number, number] };
      put('spines', arm, tmpRel(arm, sx * 0.07, 0, 0), buildSpines(spec, `${seed}${sx}`), { kind: 'none', amp: 0, fold: 0, speed: 0, phase: 0 }, true);
    }
  }
  out.dispose = () => {
    for (const g of geos) g.dispose();
    for (const m of out.materials) m.dispose();
    for (const o of objs) o.removeFromParent();
  };
  return out;
}

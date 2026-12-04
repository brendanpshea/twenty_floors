import { BufferGeometry, Color, Mesh, MeshLambertMaterial, SphereGeometry, Vector3 } from 'three';
import type { Material, Object3D, SkinnedMesh } from 'three';
import { currentLookQuality } from './creatureLook';
import type { CreatureLookSpec } from './creatureLook';
import { buildHorns, buildSpines, partMesh } from './creatureParts';
import type { PartGeometry, SpineSpec } from './creatureParts';
import { DRAGON_TUNING } from './dragonPlan';
import type { DragonPlan } from './dragonPlan';
import { applyMaterialRecipe } from './materials';
import type { AppliedRecipe } from './materials';
import { figureHeight, findBone, place } from './undeadWear';

/**
 * Applies a dragon plan (src/render/dragonPlan.ts) to a figure: the shader spec (scale-shaded skin with a lighter belly, the breath warning
 * glow), the metal sheen of the material library for the metallic colours, the bone scales that give the age its proportions, and the
 * horns, cheek frill and back crest the parts kit builds, riding on the head and chest bones. The glow's `ready` value is a shared uniform:
 * the figure's `setBreath` writes it, the shader pulses on it.
 */

/** Where the breath glow sits in the figure frame (x across, y up in body heights, z forward): the throat and the upper chest. */
export const GLOW_AT = { cx: 0, cy: 0.62, cz: -0.6, radius: 0.16 };

/** Fit of the plan's horn length and girth to the dragon head (see attachDragon). */
export const HORN_FIT = { length: 0.3, thickness: 0.38 };

export interface DragonBreath {
  /** 0..1 level the shader pulses with: 1 when the breath is recharged, 0 while it is spent. */
  ready: { value: number };
}

/** The shader spec for a dragon: back tone, belly and membrane tone, throat glow. */
export function dragonLookSpec(base: CreatureLookSpec, plan: DragonPlan, breath: DragonBreath, tuning = DRAGON_TUNING): CreatureLookSpec {
  const spec: CreatureLookSpec = { ...base };
  if (plan.skin) spec.skin = plan.skin;
  if (plan.belly) spec.skinAlt = { match: /secondary/i, skin: plan.belly };
  if (tuning.glow) spec.glow = { color: plan.breath, idle: tuning.glowIdle, pulse: tuning.glowPulse, speed: 3.2, ...GLOW_AT, ready: breath.ready };
  // A faint rim in the family tone helps the silhouette at game zoom.
  if (plan.skin && !spec.rim) spec.rim = { color: new Color(plan.skin.a).lerp(new Color(0xffffff), 0.5).getHex(), power: 2.6, strength: 0.22 };
  return spec;
}

/** Metal sheen for the metallic colours: the library's gilded recipe in the dragon's metal, over the scale colours, leaving horns and eyes alone. */
export function applyMetal(inner: Object3D, plan: DragonPlan, seed: string): AppliedRecipe | null {
  if (!plan.metal) return null;
  const m = plan.metal;
  return applyMaterialRecipe(inner, 'gilded', {
    seed,
    mix: 0.55,
    tune: { base: m.base, accent: m.tarnish, accent2: m.fleck, rough: m.rough, metal: m.metal, sheen: m.sheen },
    skip: /^(eye|dragon_horn|black)/i,
  });
}

/** The baked brow horns: part of the Dragon_Horn mesh that also holds the fangs and the wing claws. */
export interface BakedHorns {
  mesh: SkinnedMesh;
  /** Vertex indices of the removed triangles. */
  removed: number[];
}

/**
 * Takes the brow horns out of the baked horn mesh (the widest of the meshes with a Dragon_Horn material: the eyeballs share the material, and
 * the fangs and wing claws share the mesh). Triangles above the head bone in the bind pose are the horns; they move out of the mesh's index,
 * which is a private one over the shared buffers. Returns what was removed (the sockets are measured from it), or null.
 */
export function hideBakedHorns(inner: Object3D): BakedHorns | null {
  const head = findBone(inner, /^head$/i);
  if (!head) return null;
  inner.updateWorldMatrix(true, true);
  let mesh: SkinnedMesh | undefined;
  let wide = 0;
  inner.traverse((o) => {
    const m = o as SkinnedMesh;
    if (!m.isSkinnedMesh || m.userData['creatureOutline'] || !m.geometry.index) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    if (!mats.some((x) => /horn/i.test(x.name))) return;
    m.geometry.computeBoundingBox();
    const bb = m.geometry.boundingBox;
    const w = bb ? bb.max.x - bb.min.x : 0;
    if (w > wide) {
      wide = w;
      mesh = m;
    }
  });
  if (!mesh) return null;
  const m: SkinnedMesh = mesh;
  m.skeleton.update();
  const g = m.geometry;
  const idx = g.index!;
  const n = g.getAttribute('position').count;
  const si = g.getAttribute('skinIndex');
  const sw = g.getAttribute('skinWeight');
  const bones = m.skeleton.bones;
  const onHead = (vi: number): boolean => {
    let best = 0;
    let bw = -1;
    for (let k = 0; k < 4; k++) {
      const w = k === 0 ? sw.getX(vi) : k === 1 ? sw.getY(vi) : k === 2 ? sw.getZ(vi) : sw.getW(vi);
      if (w > bw) {
        bw = w;
        best = k === 0 ? si.getX(vi) : k === 1 ? si.getY(vi) : k === 2 ? si.getZ(vi) : si.getW(vi);
      }
    }
    return /^head$/i.test(bones[best]?.name ?? '');
  };
  // Head-weighted triangles form separate pieces (two horns, the fangs); the horns are the two largest (the fangs are smaller; the bind pose is no guide to which is higher).
  const parent = new Int32Array(n).map((_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]!]!;
    return x;
  };
  const headTris: number[] = [];
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i);
    if (!onHead(a)) continue;
    headTris.push(i);
    parent[find(idx.getX(i + 1))] = find(a);
    parent[find(idx.getX(i + 2))] = find(a);
  }
  const piece = new Map<number, { sum: number; n: number }>();
  for (const i of headTris) {
    const r = find(idx.getX(i));
    const p = piece.get(r) ?? { sum: 0, n: 0 };
    p.sum += 1;
    p.n++;
    piece.set(r, p);
  }
  const horns = new Set([...piece.entries()].sort((x, y) => y[1].n - x[1].n).slice(0, 2).map(([r]) => r));
  const keep: number[] = [];
  const removed: number[] = [];
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i);
    const tri = [a, idx.getX(i + 1), idx.getX(i + 2)];
    if (onHead(a) && horns.has(find(a))) removed.push(...tri);
    else keep.push(...tri);
  }
  if (!removed.length) return null;
  const ng = new BufferGeometry();
  for (const name of Object.keys(g.attributes)) ng.setAttribute(name, g.attributes[name]!);
  ng.setIndex(keep);
  m.geometry = ng;
  return { mesh: m, removed };
}

/** Where the removed brow horns grew from, in root space: the two root points (lowest of each side's triangles) and their mean half-width. Call in the idle pose. */
export function measureSockets(baked: BakedHorns): { y: number; z: number; hw: number } | null {
  const v = new Vector3();
  const m = baked.mesh;
  m.updateWorldMatrix(true, false);
  m.skeleton.update();
  const side: { y: number; z: number; x: number; n: number }[] = [
    { y: Infinity, z: 0, x: 0, n: 0 },
    { y: Infinity, z: 0, x: 0, n: 0 },
  ];
  const pts: Vector3[] = [];
  for (const i of new Set(baked.removed)) {
    m.getVertexPosition(i, v);
    pts.push(v.clone().applyMatrix4(m.matrixWorld));
  }
  const cx = pts.reduce((a, p) => a + p.x, 0) / (pts.length || 1);
  for (const p of pts) {
    const s = side[p.x < cx ? 0 : 1]!;
    s.y = Math.min(s.y, p.y);
  }
  for (const p of pts) {
    const s = side[p.x < cx ? 0 : 1]!;
    if (p.y < s.y + 0.12) {
      s.x += p.x;
      s.z += p.z;
      s.n++;
    }
  }
  if (!side[0]!.n || !side[1]!.n) return null;
  const x0 = side[0]!.x / side[0]!.n;
  const x1 = side[1]!.x / side[1]!.n;
  return { y: (side[0]!.y + side[1]!.y) / 2, z: (side[0]!.z / side[0]!.n + side[1]!.z / side[1]!.n) / 2, hw: Math.abs(x1 - x0) / 2 };
}

/** Bone scales for age: the neck, the head (compensating the neck it rides on) and both wing roots. Returns the bones' names so the caller can strip their scale tracks from the clips. */
export function applyShape(inner: Object3D, plan: DragonPlan): string[] {
  const names: string[] = [];
  const s = (re: RegExp, k: number): void => {
    if (Math.abs(k - 1) < 0.005) return;
    inner.traverse((o) => {
      if ((o as { isBone?: boolean }).isBone && re.test(o.name)) {
        o.scale.multiplyScalar(k);
        names.push(o.name);
      }
    });
  };
  s(/^neck$/i, plan.shape.neck);
  s(/^head$/i, plan.shape.head / plan.shape.neck);
  s(/^wing1[lr]$/i, plan.shape.wing);
  return names;
}

export interface DragonBuilt {
  materials: Material[];
  parts: { kind: 'horns' | 'frill' | 'crest'; triangles: number }[];
  dispose(): void;
}

/** Builds the plan's horns, frill and crest and rides them on the bones. Call after the idle pose is set. Low tier builds the horns only. */
export function attachDragon(inner: Object3D, plan: DragonPlan, seed: string, baked: BakedHorns | null): DragonBuilt {
  inner.updateWorldMatrix(true, true);
  const h = figureHeight(inner);
  const head = findBone(inner, /^head$/i);
  const chest = findBone(inner, /^torso$/i);
  const out: DragonBuilt = { materials: [], parts: [], dispose() {} };
  const objs: Object3D[] = [];
  const geos: BufferGeometry[] = [];
  const extras = currentLookQuality() !== 'low';
  const at = (bone: Object3D, x: number, y: number, z: number): Vector3 => bone.getWorldPosition(new Vector3()).add(new Vector3(x * h, y * h, z * h));
  const put = (kind: 'horns' | 'frill' | 'crest', bone: Object3D | undefined, where: Vector3, part: PartGeometry, tilt = 0, yaw = 0, scale = 1): void => {
    if (!bone) {
      part.geometry.dispose();
      return;
    }
    const mesh = partMesh(part, { kind: 'none', amp: 0, fold: 0, speed: 0, phase: 0 }, true);
    place(bone, mesh, where, h);
    if (scale !== 1) mesh.scale.multiplyScalar(scale);
    if (tilt) mesh.rotateX(tilt);
    if (yaw) mesh.rotateY(yaw);
    objs.push(mesh);
    geos.push(part.geometry);
    out.materials.push(mesh.material as Material);
    out.parts.push({ kind, triangles: part.triangles });
  };
  const sock = baked ? measureSockets(baked) : null;
  if (plan.horns && head) {
    // The horn set is built at a nominal size and scaled so its roots land on the sockets of the baked horns it replaces. A nose horn is a
    // single horn tipped forward onto the snout; the baked brow horns stay for it.
    const k = sock ? sock.hw / (0.034 * h) : 1;
    // The plan's horn numbers are in fiend-sized figure heights; on this big head the set is scaled by `k`, so length and girth come down to match.
    const hs = { ...plan.horns, length: plan.horns.length * HORN_FIT.length, thickness: plan.horns.thickness * HORN_FIT.thickness };
    if (plan.nose) put('horns', head, at(head, 0, 0.012, 0.09), buildHorns({ ...plan.horns, thickness: plan.horns.thickness * 0.45 }, seed), 1.05, 0, 1);
    else if (sock) {
      const where = new Vector3(0, sock.y - 0.03 * h, sock.z);
      put('horns', head, where, buildHorns(hs, seed), 0, 0, k);
      // The baked horns plugged two holes in the head: a low dome of the scale colour on each socket keeps them closed.
      const boss = new MeshLambertMaterial({ color: new Color(plan.skin?.a ?? 0x884422).multiplyScalar(0.7) });
      const dome = new SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      for (const sx of [-1, 1]) {
        const m = new Mesh(dome, boss);
        place(head, m, new Vector3(sx * sock.hw, sock.y - 0.03 * h, sock.z), 1);
        m.scale.multiplyScalar(sock.hw * 0.3);
        m.scale.y *= 0.8;
        objs.push(m);
      }
      geos.push(dome);
      out.materials.push(boss);
    }
  }
  if (extras && plan.frill && head) {
    for (const sx of [-1, 1]) {
      const spec: SpineSpec = {
        count: plan.frill.count,
        length: plan.frill.length * 1.8,
        thickness: 0.016,
        rowLength: 0.1,
        dir: [sx * plan.frill.spread, 0.35, -0.6],
        color: new Color(plan.skin?.a ?? 0x444444).multiplyScalar(0.7).getHex(),
        tipColor: new Color(plan.belly?.a ?? 0xcccccc).getHex(),
      };
      put('frill', head, at(head, sx * 0.12, 0.02, -0.05), buildSpines(spec, `${seed}${sx}`));
    }
  }
  if (extras && plan.crest && chest) put('crest', chest, at(chest, 0, 0.13, -0.05), buildSpines(plan.crest, seed));
  out.dispose = () => {
    for (const g of geos) g.dispose();
    for (const m of out.materials) m.dispose();
    for (const o of objs) o.removeFromParent();
  };
  return out;
}

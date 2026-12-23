import { BoxGeometry, ConeGeometry, CylinderGeometry, Euler, Matrix4, Mesh, MeshLambertMaterial, OctahedronGeometry, Quaternion, TorusGeometry, Vector3 } from 'three';
import type { BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { EmblemKind, LiverySpec } from '../core/livery';
import { Kit, ball, mul, shaded } from './bodyKit';
import type { V3 } from './bodyKit';

/** A class's colours on the hero rigs: a badge on shield, chest and cape, a tabard at the belt and a plume on the helmet. One material, one mesh per bone. */

export interface Livery {
  head?: Mesh;
  chest: Mesh;
  hips?: Mesh;
  handL?: Mesh;
  material: MeshLambertMaterial;
  dispose(): void;
}

function put(geo: BufferGeometry, at: V3, rot: V3, scale: number): BufferGeometry {
  return geo.applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...rot)), new Vector3(scale, scale, scale)));
}

/** The class sign in a unit disc facing +z. */
function sign(k: Kit, kind: EmblemKind, c: number): void {
  const z = 0.13;
  switch (kind) {
    case 'swords':
      for (const s of [1, -1]) {
        const a = s * 0.75;
        const along = (d: number, side = 0): V3 => [Math.sin(-a) * d + Math.cos(a) * side, Math.cos(a) * d + Math.sin(a) * side, z + (s > 0 ? 0.03 : 0)];
        k.add(new BoxGeometry(0.15, 1.1, 0.08), c, along(0.12), [1, 1, 1], [0, 0, a]);
        k.add(new ConeGeometry(0.105, 0.2, 4), c, along(0.75), [1, 1, 0.5], [0, 0, a]);
        k.add(new BoxGeometry(0.46, 0.12, 0.1), 0xe0b040, along(-0.42), [1, 1, 1], [0, 0, a]);
        k.add(new BoxGeometry(0.12, 0.3, 0.1), 0x5a3a22, along(-0.6), [1, 1, 1], [0, 0, a]);
      }
      break;
    case 'sun':
      k.add(ball(), c, [0, 0, z], [0.36, 0.36, 0.12]);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        k.add(new ConeGeometry(0.15, i % 2 ? 0.3 : 0.42, 4), c, [Math.sin(a) * 0.58, Math.cos(a) * 0.58, z], [1, 1, 0.4], [0, 0, -a]);
      }
      break;
    case 'star':
      k.add(new OctahedronGeometry(1), c, [0, 0, z], [0.24, 0.82, 0.12]);
      k.add(new OctahedronGeometry(1), c, [0, 0, z], [0.82, 0.24, 0.12]);
      k.add(ball(), 0xf0b838, [0, 0, z + 0.06], [0.2, 0.2, 0.1]);
      break;
    case 'arrow':
      k.add(new BoxGeometry(0.13, 1.1, 0.08), c, [0, -0.1, z]);
      k.add(new ConeGeometry(0.34, 0.5, 4), c, [0, 0.52, z], [1, 1, 0.3]);
      for (const s of [1, -1]) for (const y of [-0.38, -0.62]) k.add(new BoxGeometry(0.1, 0.38, 0.07), c, [s * 0.14, y, z], [1, 1, 1], [0, 0, s * -0.7]);
      break;
    case 'eye':
      k.add(new OctahedronGeometry(1), c, [0, 0, z], [0.8, 0.44, 0.1]);
      k.add(ball(), c, [0, 0, z], [0.52, 0.4, 0.13]);
      k.add(ball(), 0x1c0c2c, [0, 0, z + 0.08], [0.12, 0.34, 0.09]);
      break;
  }
}

function badge(l: LiverySpec, disc = true): BufferGeometry {
  const k = new Kit();
  if (disc) {
    k.add(new CylinderGeometry(1, 1, 0.12, 18), l.cloth, [0, 0, 0], [1, 1, 1], [Math.PI / 2, 0, 0]);
    k.add(new TorusGeometry(0.98, 0.1, 4, 18), l.trim, [0, 0, 0.03]);
  }
  sign(k, l.emblem, l.emblemColor);
  return k.build();
}

export function buildLivery(l: LiverySpec): Livery {
  const material = new MeshLambertMaterial({ vertexColors: true });
  const meshes: Mesh[] = [];
  const make = (geos: BufferGeometry[], name: string): Mesh => {
    const geo = geos.length === 1 ? geos[0]! : mergeGeometries(geos);
    if (geo !== geos[0]) for (const g of geos) g.dispose();
    const m = new Mesh(geo, material);
    m.name = name;
    m.castShadow = true;
    meshes.push(m);
    return m;
  };
  // Large on the back of the cape, small on the breast (over the knight's rosette).
  const chest = [put(badge(l, false), [0, -0.2, -0.36], [0.17, Math.PI, 0], 0.24)];
  if (l.tabard) chest.push(l.rosette ? put(badge(l), [-0.17, -0.02, 0.375], [-0.05, -0.3, 0], 0.17) : put(badge(l), [0, 0.02, 0.36], [-0.12, 0, 0], 0.135));
  const out: Livery = {
    chest: make(chest, 'livery_chest'),
    material,
    dispose() {
      for (const m of meshes) m.geometry.dispose();
      material.dispose();
    },
  };
  if (l.tabard) {
    const k = new Kit();
    k.add(new BoxGeometry(0.34, 0.34, 0.03), shaded(l.cloth, mul(l.cloth, 0.75)), [0, -0.05, 0.37], [1, 1, 1], [-0.14, 0, 0]);
    k.add(new BoxGeometry(0.35, 0.045, 0.04), l.trim, [0, -0.21, 0.392], [1, 1, 1], [-0.14, 0, 0]);
    out.hips = make([k.build()], 'livery_tabard');
  }
  if (l.shield) out.handL = make([put(badge(l), l.shield.at, [0, 0, 0], l.shield.radius)], 'livery_shield');
  if (l.plume) {
    // A crest of feathers from brow to nape: what the camera sees most of from above.
    const k = new Kit();
    for (let i = 0; i < 7; i++) {
      const a = -0.75 + i * 0.36;
      k.add(ball(), mul(l.cloth, i % 2 ? 0.86 : 1.08), [0, 0.5 + Math.cos(a) * 0.68, -Math.sin(a) * 0.62], [0.075, 0.2 - Math.abs(i - 3) * 0.012, 0.15], [-a, 0, 0]);
    }
    out.head = make([k.build()], 'livery_plume');
  }
  return out;
}

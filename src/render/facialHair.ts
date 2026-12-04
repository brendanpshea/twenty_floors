import { BufferGeometry, Color, Float32BufferAttribute, Group, Mesh, MeshLambertMaterial, SphereGeometry, TubeGeometry, Vector3, CatmullRomCurve3, DoubleSide } from 'three';
import type { Material } from 'three';
import type { MonsterDef } from '../core/types';
import { hashString, seededRandom } from './variation';

/**
 * Hair built in code for the humanoid heads: beards (full, braided, goatee), moustaches, topknots, ponytails and braids. Each piece is a
 * few hundred flat-shaded triangles in the frame of the head bone (y up from the chin to the crown, +z forward, about +-0.55 wide), so it
 * follows the animation like any accessory. Beards only go where the model has none and no chin guard (rogue and mage heads); the
 * topknot, ponytail and braids only on a bare head. `facialHairFor` is pure and seeded by the creature id.
 */
export const HAIR_TUNING = {
  enabled: true,
  /** Chance of a beard by kind of creature (see BEARDY). */
  beard: 0.16,
  strongBeard: 0.8,
  elderBeard: 0.55,
  moustache: 0.2,
  /** Chance of one hair piece (topknot, ponytail or braids) on a bare head. */
  tie: 0.2,
};
/** The hard budget for one head's worth of hair. */
export const HAIR_MAX_TRIANGLES = 1500;

export type BeardKind = 'full' | 'braided' | 'goatee';
export type MoustacheKind = 'walrus' | 'curled' | 'thin';
export type TieKind = 'topknot' | 'ponytail' | 'braids';

export interface FacialHairSpec {
  beard?: BeardKind;
  moustache?: MoustacheKind;
  tie?: TieKind;
  /** 0xRRGGBB of the hair. */
  color: number;
}

const FEMALE = /hag|dryad|medusa|marilith|erinyes|succubus|banshee|harpy|lamia|witch|queen/i;
const STRONG = /dwarf|berserker|gladiator|warlord|barbar|brute|champion|tough|bandit_captain|pirate_captain|reaver/i;
const ELDER = /priest|druid|archmage|mage|wizard|sage|cultist_fanatic|necro|lich|seer/i;
const TIED = /assassin|nightblade|ninja|monk|scout/i;

export interface HairContext {
  /** The head mesh family: only 'rogue' and 'mage' heads take a beard (knights have a chin guard, barbarians a beard of their own). */
  family: 'rogue' | 'mage' | 'knight' | 'barbarian';
  hooded: boolean;
  /** A hat, hood, helm or crown is worn: no topknot, ponytail or braids. */
  headGear: boolean;
  /** The face is painted with the mouth hidden by hair only when a moustache or beard is chosen; this tells the painter. */
}

export function facialHairFor(id: string, def: Pick<MonsterDef, 'id' | 'type'>, ctx: HairContext, hair: number, tuning = HAIR_TUNING): FacialHairSpec | undefined {
  if (!tuning.enabled || FEMALE.test(def.id)) return undefined;
  const r = seededRandom(hashString(`hair:${id}`));
  const spec: FacialHairSpec = { color: hair };
  const chin = ctx.family === 'rogue' || ctx.family === 'mage';
  const p = STRONG.test(def.id) ? tuning.strongBeard : ELDER.test(def.id) ? tuning.elderBeard : tuning.beard;
  if (chin && r() < p) {
    const x = r();
    spec.beard = STRONG.test(def.id) ? (x < 0.45 ? 'full' : x < 0.8 ? 'braided' : 'goatee') : x < 0.55 ? 'full' : 'goatee';
  }
  if (chin && r() < (spec.beard ? tuning.moustache * 2 : tuning.moustache)) spec.moustache = (['walrus', 'curled', 'thin'] as const)[Math.floor(r() * 3)];
  if (!ctx.headGear && !ctx.hooded && ctx.family !== 'barbarian' && ctx.family !== 'knight' && r() < (TIED.test(def.id) ? 0.5 : tuning.tie)) {
    spec.tie = (['topknot', 'ponytail', 'braids'] as const)[Math.floor(r() * 3)];
  }
  if (!spec.beard && !spec.moustache && !spec.tie) return undefined;
  // Elders go grey; anyone may be a little.
  const grey = ELDER.test(def.id) ? 0.5 + r() * 0.4 : r() < 0.15 ? r() * 0.5 : 0;
  if (grey > 0) spec.color = new Color(hair).lerp(new Color(0xc8c6c0), grey).getHex();
  return spec;
}

// ---- geometry ---------------------------------------------------------------

/** The head's rough half-width and half-depth at height y (the jaw narrows toward the chin). */
function rx(y: number): number {
  return 0.54 - 0.1 * Math.max(0, Math.min(1, (0.25 - y) / 0.33));
}
function rz(y: number): number {
  return 0.5 - 0.06 * Math.max(0, Math.min(1, (0.25 - y) / 0.33));
}

/** A beard sheet: columns of angle across the face (ear to ear), rows from the top edge to the bottom edge, flat-shaded. */
function beardSheet(span: number, top: (t: number) => number, bottom: (t: number) => number, cols: number, rows: number, pad: number, droop: number): BufferGeometry {
  const pos: number[] = [];
  const vert = (i: number, j: number): Vector3 => {
    const t = i / cols; // -1..1 across the face
    const th = (t * 2 - 1) * span;
    const y0 = top(t * 2 - 1);
    const y1 = bottom(t * 2 - 1);
    const y = y0 + (y1 - y0) * (j / rows);
    const k = 1 + pad + 0.05 * (j / rows);
    return new Vector3(Math.sin(th) * rx(y) * k, y, Math.cos(th) * rz(y) * k + droop * (j / rows) * Math.cos(th));
  };
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const a = vert(i, j);
      const b = vert(i + 1, j);
      const c = vert(i + 1, j + 1);
      const d = vert(i, j + 1);
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

const lambert = (c: number): MeshLambertMaterial => new MeshLambertMaterial({ color: c, side: DoubleSide });

export interface BuiltHair {
  object: Group;
  materials: Material[];
  triangles: number;
  dispose(): void;
}

export function triangleCountOf(o: Group): number {
  let n = 0;
  o.traverse((c) => {
    const m = c as Mesh;
    if (!m.isMesh) return;
    const g = m.geometry;
    n += g.index ? g.index.count / 3 : g.attributes.position!.count / 3;
  });
  return n;
}

export function buildFacialHair(spec: FacialHairSpec): BuiltHair {
  const g = new Group();
  const geos: BufferGeometry[] = [];
  const mat = lambert(spec.color);
  const dark = lambert(new Color(spec.color).multiplyScalar(0.7).getHex());
  const add = (geo: BufferGeometry, m: Material = mat): Mesh => {
    geos.push(geo);
    const mesh = new Mesh(geo, m);
    g.add(mesh);
    return mesh;
  };
  const blob = (x: number, y: number, z: number, sx: number, sy: number, sz: number, m: Material = mat): Mesh => {
    const mesh = add(new SphereGeometry(1, 5, 3), m);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    return mesh;
  };
  switch (spec.beard) {
    case 'full':
      // Sideburns up to the ear, a beard hanging under the mouth to a soft point.
      add(beardSheet(1.75, (t) => 0.4 - 0.3 * (1 - t * t) ** 1.5, (t) => -0.02 - 0.34 * (1 - t * t) ** 1.2, 14, 5, 0.06, 0.05));
      break;
    case 'braided': {
      add(beardSheet(1.75, (t) => 0.4 - 0.3 * (1 - t * t) ** 1.5, (t) => -0.02 - 0.12 * (1 - t * t), 12, 3, 0.06, 0.04));
      // Three braids hanging from the chin: chains of small knots, with a dark bead at the end.
      for (const [x, len] of [[-0.12, 4], [0, 5], [0.12, 4]] as const) {
        for (let i = 0; i < len; i++) blob(x, -0.12 - i * 0.12, 0.42 - i * 0.015 + 0.04, 0.055, 0.07, 0.055, i % 2 ? dark : mat);
        blob(x, -0.12 - len * 0.12, 0.42 - len * 0.015 + 0.04, 0.04, 0.04, 0.04, dark);
      }
      break;
    }
    case 'goatee':
      add(beardSheet(0.62, (t) => 0.12 + 0.04 * t * t, (t) => -0.04 - 0.26 * (1 - t * t), 6, 4, 0.05, 0.05));
      break;
    default:
  }
  if (spec.moustache) {
    const m = spec.moustache;
    const n = m === 'thin' ? 3 : 5;
    for (const s of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const x = s * (0.03 + t * (m === 'walrus' ? 0.2 : 0.17));
        // Walrus: heavy and drooping; curled: the tips turn up; thin: a pencil line.
        const droop = m === 'walrus' ? -0.07 * t : m === 'curled' ? (t > 0.65 ? 0.07 * (t - 0.65) / 0.35 : -0.02 * t) : -0.01 * t;
        const y = 0.255 + droop;
        const z = Math.sqrt(Math.max(0.05, 1 - (x / 0.56) ** 2)) * 0.5 + 0.02;
        const sz = m === 'thin' ? 0.026 : m === 'walrus' ? 0.065 - t * 0.03 : 0.05 - t * 0.018;
        blob(x, y, z, sz * 1.25, sz * (m === 'thin' ? 0.6 : 0.85), sz, mat);
      }
    }
  }
  if (spec.tie === 'topknot') {
    blob(0, 1.1, -0.12, 0.17, 0.17, 0.17);
    blob(0, 0.99, -0.12, 0.12, 0.06, 0.12, dark);
  } else if (spec.tie === 'ponytail') {
    const curve = new CatmullRomCurve3([new Vector3(0, 0.82, -0.46), new Vector3(0, 0.7, -0.68), new Vector3(0, 0.38, -0.78), new Vector3(0, 0.02, -0.72)]);
    add(new TubeGeometry(curve, 8, 0.075, 5, false));
    blob(0, 0.78, -0.5, 0.1, 0.07, 0.07, dark);
    blob(0, -0.04, -0.72, 0.07, 0.1, 0.06);
  } else if (spec.tie === 'braids') {
    for (const s of [-1, 1]) {
      for (let i = 0; i < 6; i++) blob(s * (0.33 + i * 0.012), 0.5 - i * 0.12, -0.38 - i * 0.02, 0.07, 0.08, 0.07, i % 2 ? dark : mat);
      blob(s * 0.4, 0.5 - 6 * 0.12, -0.5, 0.045, 0.045, 0.045, dark);
    }
  }
  return {
    object: g,
    materials: [mat, dark],
    triangles: triangleCountOf(g),
    dispose() {
      for (const geo of geos) geo.dispose();
      mat.dispose();
      dark.dispose();
    },
  };
}

import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Group, Matrix4, Mesh, MeshLambertMaterial, SphereGeometry, TorusGeometry } from 'three';
import type { Material, Object3D } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Code-built parts for the constructs (src/render/materials.ts says which surface each wears): glowing runes on the stone golem,
 * stitches and neck bolts on the flesh golem, rivets and ember vents on the iron golem, cracked seams on the clay golem, and the
 * hollow helm of the animated armour. Positions are in the model's own rest-pose space (the `inner` group: before the entry scale),
 * front is +z, up is +y; each group rides on a bone through a matrix that cancels the bone's rest pose, so the parts follow the
 * animation but are placed by eye in model coordinates.
 */
export interface ConstructParts {
  materials: Material[];
  dispose(): void;
}

const BONES: Record<string, string[]> = {
  head: ['Head', 'head'],
  neck: ['Neck'],
  torso: ['Torso', 'chest'],
  armL: ['UpperArm.L', 'upperarm.l'],
  armR: ['UpperArm.R', 'upperarm.r'],
  hips: ['Hips', 'hips'],
};

const lambert = (color: number, glow = 0): MeshLambertMaterial => {
  const m = new MeshLambertMaterial({ color, flatShading: true });
  if (glow) m.emissive = new Color(color).multiplyScalar(glow);
  return m;
};

/** Builder for one construct: collects geometries per (bone, material) and merges them into one mesh each. */
class Kit {
  readonly materials: Material[] = [];
  private readonly groups = new Map<string, { bone: string; mat: MeshLambertMaterial; geos: BufferGeometry[] }>();
  readonly geometries: BufferGeometry[] = [];
  private readonly tmp = new Matrix4();
  constructor(private readonly inner: Object3D) {}

  mat(color: number, glow = 0): MeshLambertMaterial {
    const m = lambert(color, glow);
    this.materials.push(m);
    return m;
  }

  /** Adds a geometry already positioned in model space. */
  add(bone: string, mat: MeshLambertMaterial, geo: BufferGeometry): void {
    const key = `${bone}:${mat.uuid}`;
    let g = this.groups.get(key);
    if (!g) this.groups.set(key, (g = { bone, mat, geos: [] }));
    g.geos.push(geo);
  }

  box(bone: string, mat: MeshLambertMaterial, p: [number, number, number], s: [number, number, number], rot: [number, number, number] = [0, 0, 0]): void {
    const g = new BoxGeometry(s[0], s[1], s[2]);
    g.rotateX(rot[0]);
    g.rotateY(rot[1]);
    g.rotateZ(rot[2]);
    g.translate(p[0], p[1], p[2]);
    this.add(bone, mat, g);
  }

  ball(bone: string, mat: MeshLambertMaterial, p: [number, number, number], r: number, squash = 1): void {
    const g = new SphereGeometry(r, 7, 5);
    g.scale(1, 1, squash);
    g.translate(p[0], p[1], p[2]);
    this.add(bone, mat, g);
  }

  ring(bone: string, mat: MeshLambertMaterial, p: [number, number, number], r: number, tube: number): void {
    const g = new TorusGeometry(r, tube, 4, 14);
    g.translate(p[0], p[1], p[2]);
    this.add(bone, mat, g);
  }

  /** A cylinder along x (bolts sticking out of the neck). */
  pin(bone: string, mat: MeshLambertMaterial, p: [number, number, number], r: number, len: number): void {
    const g = new CylinderGeometry(r, r, len, 8);
    g.rotateZ(Math.PI / 2);
    g.translate(p[0], p[1], p[2]);
    this.add(bone, mat, g);
  }

  /** A thin line segment in the xy plane facing +z (runes, cracks, stitches). */
  line(bone: string, mat: MeshLambertMaterial, a: [number, number], b: [number, number], z: number, w: number, depth = 0.012): void {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    this.box(bone, mat, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z], [len, w, depth], [0, 0, Math.atan2(b[1] - a[1], b[0] - a[0])]);
  }

  /** Attaches the merged meshes to their bones. Bones not found are skipped (the parts simply do not show). */
  finish(): void {
    this.inner.updateMatrixWorld(true);
    const innerWorld = this.inner.matrixWorld;
    for (const g of this.groups.values()) {
      const bone = (BONES[g.bone] ?? [g.bone]).map((n) => this.inner.getObjectByName(n)).find(Boolean);
      const merged = mergeGeometries(g.geos.map((x) => (x.index ? x.toNonIndexed() : x)));
      for (const x of g.geos) x.dispose();
      if (!bone || !merged) {
        merged?.dispose();
        continue;
      }
      const mesh = new Mesh(merged, g.mat);
      mesh.castShadow = false;
      mesh.raycast = () => undefined;
      // local = inverse(bone world) * inner world: parts are authored in inner space but live under the bone.
      this.tmp.copy(bone.matrixWorld).invert().multiply(innerWorld);
      const holder = new Group();
      holder.matrixAutoUpdate = false;
      holder.matrix.copy(this.tmp);
      holder.add(mesh);
      bone.add(holder);
      this.geometries.push(merged);
    }
    this.groups.clear();
  }
}

type Builder = (k: Kit) => void;

const RUNE = 0x7fe8d2;

/** A carved glyph made of strokes: not a letter of any real script. `u` scales it, (x, y) is its centre. */
function rune(k: Kit, bone: string, m: MeshLambertMaterial, x: number, y: number, z: number, u: number, kind: number): void {
  const L = (a: [number, number], b: [number, number]): void => k.line(bone, m, [x + a[0] * u, y + a[1] * u], [x + b[0] * u, y + b[1] * u], z, 0.018 * (u / 0.1));
  if (kind === 0) {
    L([0, -1], [0, 1]);
    L([0, 0.2], [0.7, 0.9]);
    L([0, -0.3], [-0.7, 0.4]);
    L([-0.5, -1], [0.5, -1]);
  } else if (kind === 1) {
    L([-0.8, -0.9], [0, 0.9]);
    L([0.8, -0.9], [0, 0.9]);
    L([-0.45, -0.1], [0.45, -0.1]);
    k.ball(bone, m, [x, y + 1.15 * u, z], 0.07 * (u / 0.1) * 0.5, 0.2);
  } else {
    L([-0.9, 0.9], [0.9, 0.9]);
    L([-0.9, 0.9], [-0.9, -0.9]);
    L([-0.9, -0.9], [0.5, -0.9]);
    L([0.5, -0.9], [0.5, 0.1]);
    L([0.5, 0.1], [-0.2, 0.1]);
  }
}

const BUILDERS: Record<string, Builder> = {
  stone_golem(k) {
    const glow = k.mat(RUNE, 1.6);
    // Chest: a ringed glyph with a vertical stroke; both arms and the brow carry smaller marks.
    k.ring('torso', glow, [0, 1.03, 0.2], 0.1, 0.012);
    rune(k, 'torso', glow, 0, 1.03, 0.2, 0.06, 1);
    rune(k, 'torso', glow, -0.2, 0.84, 0.2, 0.045, 0);
    rune(k, 'torso', glow, 0.2, 0.84, 0.2, 0.045, 2);
    rune(k, 'head', glow, 0, 1.5, 0.22, 0.035, 2);
    rune(k, 'armL', glow, 0.4, 1.05, 0.0, 0.04, 0);
    rune(k, 'armR', glow, -0.38, 1.03, 0.0, 0.04, 1);
  },
  flesh_golem(k) {
    const thread = k.mat(0x1c1418);
    const metal = k.mat(0x6b7078);
    // Neck bolts, a flange and a ring each side.
    for (const s of [1, -1]) {
      k.pin('torso', metal, [0.26 * s, 1.1, 0.02], 0.03, 0.12);
      k.ball('torso', metal, [0.33 * s, 1.1, 0.02], 0.042);
      k.ring('torso', metal, [0.2 * s, 1.1, 0.02], 0.05, 0.015);
    }
    // Stitches: a long seam down the chest, a collar seam round the neck, forehead and one arm, each a line with cross ticks.
    const seam = (bone: string, a: [number, number], b: [number, number], z: number, ticks: number, tickLen: number): void => {
      k.line(bone, thread, a, b, z, 0.012);
      for (let i = 0; i <= ticks; i++) {
        const t = i / ticks;
        const x = a[0] + (b[0] - a[0]) * t;
        const y = a[1] + (b[1] - a[1]) * t;
        k.line(bone, thread, [x - tickLen, y - 0.03], [x + tickLen, y + 0.03], z, 0.014, 0.016);
      }
    };
    seam('torso', [-0.08, 1.15], [-0.05, 0.72], 0.2, 8, 0.03);
    seam('torso', [-0.24, 1.08], [0.2, 1.1], 0.2, 7, 0.0);
    seam('head', [-0.14, 1.32], [0.16, 1.35], 0.2, 7, 0.0);
    seam('armL', [0.36, 0.98], [0.46, 0.88], 0.0, 5, 0.0);
  },
  iron_golem(k) {
    const rivet = k.mat(0x2e3138);
    const ember = k.mat(0xff7a2a, 0.9);
    const plate = k.mat(0x1c1e24);
    // Rivet rows across the chest and along both shoulders.
    for (let i = -3; i <= 3; i++) k.ball('torso', rivet, [i * 0.07, 1.2 - Math.abs(i) * 0.01, 0.2], 0.016, 0.7);
    for (let i = -3; i <= 3; i++) k.ball('torso', rivet, [i * 0.07, 0.8, 0.2], 0.016, 0.7);
    for (const s of [1, -1]) {
      for (let i = 0; i < 4; i++) k.ball(s > 0 ? 'armL' : 'armR', rivet, [0.34 * s + i * 0.015 * s, 1.1 - i * 0.045, 0.1], 0.02, 0.7);
      // Vents: dark slots with a faint ember glow behind.
      for (let j = 0; j < 3; j++) {
        k.box('torso', plate, [0.2 * s, 0.95 - j * 0.045, 0.2], [0.12, 0.028, 0.014]);
        k.box('torso', ember, [0.2 * s, 0.95 - j * 0.045, 0.205], [0.1, 0.012, 0.006]);
      }
    }
  },
  clay_golem(k) {
    const crack = k.mat(0x2e140a);
    const hot = k.mat(0xc8602a, 0.5);
    const zig = (bone: string, x0: number, y0: number, steps: number, dx: number, dy: number, z: number): void => {
      let x = x0;
      let y = y0;
      for (let i = 0; i < steps; i++) {
        const nx = x + (i % 2 ? dx : -dx * 0.4);
        const ny = y - dy;
        k.line(bone, crack, [x, y], [nx, ny], z, 0.016);
        if (i % 2 === 0) k.line(bone, hot, [x + 0.004, y - 0.002], [nx + 0.004, ny - 0.002], z + 0.002, 0.006, 0.004);
        x = nx;
        y = ny;
      }
    };
    zig('torso', 0.12, 1.0, 8, 0.07, 0.06, 0.2);
    zig('torso', -0.18, 0.85, 5, 0.06, 0.07, 0.2);
    zig('head', -0.1, 1.45, 4, 0.05, 0.05, 0.2);
    zig('armL', 0.34, 1.12, 4, 0.04, 0.06, 0.0);
  },
  animated_armor(k) {
    // The helm is empty: a dark pit filling the opening where the head was, two faint embers deep inside.
    const dark = k.mat(0x050408);
    const glow = k.mat(0xff6a2a, 1.2);
    k.ball('head', dark, [0, 1.36, 0.02], 0.17, 1.05);
    k.ball('head', glow, [0.055, 1.38, 0.17], 0.011);
    k.ball('head', glow, [-0.055, 1.38, 0.17], 0.011);
  },
};

/** Monster ids that get coded construct parts. */
export const CONSTRUCT_PART_IDS: readonly string[] = Object.keys(BUILDERS);

/** Builds and attaches the parts for a construct under `inner` (the model root, before gear), or null for a monster with none. */
export function buildConstructParts(defId: string | undefined, inner: Object3D): ConstructParts | null {
  const build = defId ? BUILDERS[defId] : undefined;
  if (!build) return null;
  const kit = new Kit(inner);
  build(kit);
  kit.finish();
  return {
    materials: kit.materials,
    dispose() {
      for (const g of kit.geometries) g.dispose();
      for (const m of kit.materials) m.dispose();
    },
  };
}

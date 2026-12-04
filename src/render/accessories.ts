import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshLambertMaterial,
  QuadraticBezierCurve3,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';
import type { Material, Object3D } from 'three';
import type { VisualPart } from '../core/types';

/**
 * Gear for humanoid models: hats, eye patches, held weapons, sashes. Each accessory is built algorithmically (lathes,
 * extrusions, tubes) in the model's own unscaled units, in the frame of the bone it rides on, so it follows the animation.
 * Monsters name them in `visual.accessories`; `ModelCache` attaches them and disposes them with the figure.
 *
 * Frames (rogue/hero rigs, rest pose): `head` has +y up and +z forward (the head spans y 0..1 and about +-0.55 in x and z);
 * `hips` has the same axes (the belt is near y 0.3); `handR` has +y along the blade, local -x towards the sky, +z outward.
 */
export type AccessoryBone = VisualPart['bone'];

export interface AccessoryDef {
  bone: AccessoryBone;
  /** Builds a fresh object (own geometries and materials) every call. */
  build(): Object3D;
}

export interface BuiltAccessory {
  bone: AccessoryBone;
  object: Object3D;
  /** Every material in the object, for the renderer's flash, shade and fade passes. */
  materials: Material[];
  dispose(): void;
}

const lambert = (color: number, o: { glow?: number; side?: boolean; vertexColors?: boolean } = {}): MeshLambertMaterial => {
  const m = new MeshLambertMaterial({ color: o.vertexColors ? 0xffffff : color, flatShading: true, side: o.side ? DoubleSide : undefined, vertexColors: o.vertexColors ?? false });
  if (o.glow) m.emissive = new Color(color).multiplyScalar(o.glow);
  return m;
};

function mesh(geo: BufferGeometry, mat: Material): Mesh {
  const m = new Mesh(geo, mat);
  m.castShadow = true;
  return m;
}

/** A tube along a smooth path through the points. */
function tube(points: Vector3[], radius: number, color: number, closed = false, segs = 5, glow = 0): Mesh {
  const curve = new CatmullRomCurve3(points, closed, 'catmullrom', 0.5);
  return mesh(new TubeGeometry(curve, Math.max(8, points.length * 2), radius, segs, closed), lambert(color, { glow }));
}

/** A flat ribbon along a curve whose width follows `width(t)`; the width runs along `side`. Double sided. */
function ribbon(curve: { getPoint(t: number): Vector3 }, side: Vector3, width: (t: number) => number, steps: number): BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = curve.getPoint(t);
    const w = width(t) / 2;
    pos.push(p.x - side.x * w, p.y - side.y * w, p.z - side.z * w, p.x + side.x * w, p.y + side.y * w, p.z + side.z * w);
    if (i < steps) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---- hats -------------------------------------------------------------------

const TAU = Math.PI * 2;

/** Outer brim radius of the cocked hat at plan angle `a` (0 = straight ahead, +z): a rounded triangle with a point to the front and one to each back corner. */
function tricorneRadius(a: number, corner: number): number {
  const sector = TAU / 3;
  const phi = ((a % sector) + sector) % sector;
  const tri = corner / 2 / Math.cos(phi - sector / 2);
  return 0.5 * tri + 0.5 * corner * 0.85;
}

/** How folded-up the brim is at plan angle `a`: 0 at the three points, 1 mid-side. */
const tricorneFold = (a: number): number => (1 - Math.cos(3 * a)) / 2;

/** The brim as a lifted strip from the crown outward; its three sides curl up against the crown. Returns the geometry and the outer edge. */
function tricorneBrim(corner: number, rIn: number): { geo: BufferGeometry; edge: Vector3[] } {
  const around = 72;
  const rings = 5;
  const pos: number[] = [];
  const idx: number[] = [];
  const edge: Vector3[] = [];
  for (let i = 0; i < around; i++) {
    const a = (i / around) * TAU;
    const ro = tricorneRadius(a, corner);
    const lift = 0.34 * tricorneFold(a) - 0.03;
    for (let j = 0; j <= rings; j++) {
      const t = j / rings;
      const r = rIn + (ro - rIn) * t;
      pos.push(Math.sin(a) * r, lift * t * t, Math.cos(a) * r);
    }
    edge.push(new Vector3(Math.sin(a) * ro, lift, Math.cos(a) * ro));
  }
  for (let i = 0; i < around; i++) {
    const n = (i + 1) % around;
    for (let j = 0; j < rings; j++) {
      const a = i * (rings + 1) + j;
      const b = n * (rings + 1) + j;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return { geo, edge };
}

function buildTricorne(captain: boolean): Object3D {
  const g = new Group();
  const felt = lambert(captain ? 0x23202a : 0x1b1a20, { side: true });
  const corner = captain ? 1.0 : 0.95;
  const rIn = 0.58;
  const brim = tricorneBrim(corner, rIn);
  g.add(mesh(brim.geo, felt));
  // Crown: a low drum with a flat top.
  const crown = new LatheGeometry(
    [new Vector2(0.001, 0.46), new Vector2(0.47, 0.46), new Vector2(0.55, 0.36), new Vector2(0.6, 0), new Vector2(0.56, -0.06)],
    18,
  );
  g.add(mesh(crown, felt));
  const band = captain ? 0x8e1f2a : 0x4a3a2c;
  const hb = mesh(new TorusGeometry(0.585, 0.035, 4, 18), lambert(band));
  hb.rotation.x = Math.PI / 2;
  hb.position.y = 0.06;
  g.add(hb);
  if (captain) {
    // Gold braid along the whole brim edge, a gold button on the front point, and a white plume sweeping back from the left corner.
    g.add(tube(edgeSample(brim.edge), 0.032, 0xe2b13c, true, 4, 0.2));
    const btn = mesh(new SphereGeometry(0.06, 6, 4), lambert(0xe2b13c, { glow: 0.2 }));
    btn.position.set(0, 0.2, corner * 0.5 + 0.1);
    g.add(btn);
    const curve = new QuadraticBezierCurve3(new Vector3(-0.56, 0.3, 0.12), new Vector3(-0.92, 0.82, -0.05), new Vector3(-0.78, 0.66, -0.7));
    g.add(mesh(ribbon(curve, new Vector3(0.7, 0, 0.7).normalize(), (t) => 0.3 * Math.pow(Math.sin(Math.PI * (0.08 + 0.92 * t)), 0.7) + 0.02, 10), lambert(0xf0ebdc, { side: true })));
    const quill = tube(curve.getPoints(6), 0.016, 0xd8cfb8, false, 3);
    g.add(quill);
  }
  // Sit on the top of the head, tilted a touch back so the brow shows.
  g.position.set(0, 0.7, -0.02);
  g.rotation.x = -0.07;
  const holder = new Group();
  holder.add(g);
  return holder;
}

/** Every third outer-edge point (the braid tube does not need 72 samples). */
const edgeSample = (pts: Vector3[]): Vector3[] => pts.filter((_, i) => i % 3 === 0);

function buildBandana(): Object3D {
  const g = new Group();
  const red = 0xc4202a;
  const cream = 0xf0e6d0;
  const thetaLen = 1.5;
  const sph = new SphereGeometry(1, 24, 8, 0, TAU, 0, thetaLen);
  // Crisp stripes: flatten to triangles and colour each by the angle of its centre.
  const flat = sph.toNonIndexed();
  const p = flat.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  const cr = new Color(red);
  const cc = new Color(cream);
  const gores = 16;
  for (let t = 0; t < p.count; t += 3) {
    const cx = (p.getX(t) + p.getX(t + 1) + p.getX(t + 2)) / 3;
    const cz = (p.getZ(t) + p.getZ(t + 1) + p.getZ(t + 2)) / 3;
    const gore = Math.floor((((Math.atan2(cx, cz) + TAU) % TAU) / TAU) * gores);
    const c = gore % 4 === 0 ? cc : cr;
    for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (t + k) * 3);
  }
  flat.setAttribute('color', new BufferAttribute(col, 3));
  sph.dispose();
  const cap = mesh(flat, lambert(red, { vertexColors: true, side: true }));
  cap.scale.set(0.56, 0.54, 0.56);
  g.add(cap);
  const rimY = 0.54 * Math.cos(thetaLen);
  const rimR = 0.56 * Math.sin(thetaLen);
  const rim = mesh(new TorusGeometry(rimR, 0.04, 4, 20), lambert(0x9a161f));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = rimY;
  g.add(rim);
  // Knot and two tails at the back.
  const knot = mesh(new SphereGeometry(0.1, 6, 4), lambert(red));
  knot.position.set(0, rimY - 0.02, -rimR - 0.04);
  g.add(knot);
  for (const s of [1, -1]) {
    const tail = mesh(new CylinderGeometry(0.03, 0.1, 0.4, 3, 1, true), lambert(red, { side: true }));
    tail.position.set(0.07 * s, rimY - 0.2, -rimR - 0.1);
    tail.rotation.set(0.35, 0, -0.28 * s);
    g.add(tail);
  }
  const holder = new Group();
  holder.add(g);
  g.position.set(0, 0.47, 0);
  g.rotation.x = -0.12;
  return holder;
}

// ---- face -------------------------------------------------------------------

function buildEyepatch(): Object3D {
  const g = new Group();
  const black = lambert(0x121014);
  const patch = mesh(new SphereGeometry(1, 8, 5), black);
  patch.scale.set(0.13, 0.115, 0.04);
  patch.position.set(0.2, 0.43, 0.5);
  patch.rotation.y = 0.35;
  patch.rotation.z = 0.15;
  g.add(patch);
  // The strap climbs from the patch across the brow (and short of the ear on the other side); the rest hides under the hair.
  const pts = [
    new Vector3(0.2, 0.46, 0.51),
    new Vector3(-0.04, 0.58, 0.5),
    new Vector3(-0.3, 0.64, 0.4),
  ];
  g.add(tube(pts, 0.018, 0x121014, false, 4));
  g.add(tube([pts[0]!, new Vector3(0.38, 0.45, 0.4), new Vector3(0.54, 0.52, 0.12)], 0.018, 0x121014, false, 4));
  return g;
}

function buildEarring(): Object3D {
  const g = new Group();
  const gold = lambert(0xe6b43c, { glow: 0.25 });
  for (const s of [1, -1]) {
    const ring = mesh(new TorusGeometry(0.06, 0.015, 4, 10), gold);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(0.555 * s, 0.3, 0.02);
    g.add(ring);
  }
  return g;
}

// ---- held -------------------------------------------------------------------

/** A curved cutlass with a cup guard: blade along +y curling towards -x (up, when held forward), guard across z. */
function buildCutlass(): Object3D {
  const g = new Group();
  const length = 0.85;
  const curl = 0.3;
  const hilt = 0.24;
  // Blade outline in the xy plane: a spine along a parabola, the edge a little behind it, narrowing to a point.
  const shape = new Shape();
  const n = 9;
  const spine = (t: number): Vector2 => new Vector2(-curl * t * t, hilt + length * t);
  const wid = (t: number): number => 0.105 * (1 - 0.42 * t);
  const edgeSide: Vector2[] = [];
  const back: Vector2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const s = spine(t);
    edgeSide.push(new Vector2(s.x + wid(t), s.y));
    back.push(new Vector2(s.x, s.y));
  }
  shape.moveTo(edgeSide[0]!.x, edgeSide[0]!.y);
  for (let i = 1; i <= n; i++) shape.lineTo(edgeSide[i]!.x, edgeSide[i]!.y);
  const tip = spine(1);
  shape.lineTo(tip.x + 0.01, tip.y + 0.09);
  for (let i = n; i >= 0; i--) shape.lineTo(back[i]!.x, back[i]!.y);
  shape.closePath();
  const blade = new ExtrudeGeometry(shape, { depth: 0.035, bevelEnabled: false });
  blade.translate(0, 0, -0.0175);
  g.add(mesh(blade, lambert(0xd5dce3, { glow: 0.12 })));
  const brass = lambert(0xcf9a2e, { glow: 0.2 });
  const guard = mesh(new SphereGeometry(0.13, 8, 4, 0, TAU, 0, Math.PI / 2), lambert(0xcf9a2e, { glow: 0.2, side: true }));
  guard.position.y = hilt - 0.03;
  guard.scale.set(1, 0.6, 1);
  g.add(guard);
  const grip = mesh(new CylinderGeometry(0.035, 0.04, 0.34, 5), lambert(0x4a2f1d));
  grip.position.y = 0.04;
  g.add(grip);
  const pommel = mesh(new SphereGeometry(0.06, 6, 4), brass);
  pommel.position.y = -0.14;
  g.add(pommel);
  return g;
}

// ---- body -------------------------------------------------------------------

function buildSash(): Object3D {
  const g = new Group();
  const red = 0xb5222b;
  const band = new LatheGeometry([new Vector2(0.545, -0.075), new Vector2(0.575, -0.05), new Vector2(0.575, 0.06), new Vector2(0.545, 0.085)], 18);
  const b = mesh(band, lambert(red, { side: true }));
  b.scale.set(0.9, 1, 0.8);
  g.add(b);
  const knot = mesh(new SphereGeometry(0.11, 6, 4), lambert(0x8e1a22));
  knot.position.set(0.5, 0, 0.3);
  g.add(knot);
  for (const s of [0, 1]) {
    const tail = mesh(new CylinderGeometry(0.06, 0.1, 0.42, 3, 1, true), lambert(red, { side: true }));
    tail.position.set(0.54 + s * 0.05, -0.28, 0.32 - s * 0.1);
    tail.rotation.set(0.1 + s * 0.15, 0, -0.1 - s * 0.2);
    g.add(tail);
  }
  g.position.y = 0.3;
  return g;
}

/** A captain's longcoat: crimson tails round the back and sides from the belt to the knee, gold hem, open at the front. */
function buildCoat(): Object3D {
  const g = new Group();
  const open = (60 * Math.PI) / 180;
  const arc = TAU - 2 * open;
  const tails = mesh(new CylinderGeometry(0.58, 0.68, 0.5, 16, 1, true, open, arc), lambert(0x8e1f2a, { side: true }));
  tails.position.y = 0.0;
  g.add(tails);
  const hem = mesh(new CylinderGeometry(0.68, 0.685, 0.06, 16, 1, true, open, arc), lambert(0xe2b13c, { glow: 0.15, side: true }));
  hem.position.y = -0.25;
  g.add(hem);
  // A central back vent in a darker lining.
  const vent = mesh(new CylinderGeometry(0.685, 0.7, 0.5, 3, 1, true, Math.PI - 0.1, 0.2), lambert(0x4a0f16, { side: true }));
  vent.position.y = 0.0;
  g.add(vent);
  g.position.y = 0.26;
  g.scale.set(0.88, 1, 0.8);
  return g;
}

export const ACCESSORIES = {
  tricorne: { bone: 'head', build: () => buildTricorne(false) },
  tricorne_captain: { bone: 'head', build: () => buildTricorne(true) },
  bandana: { bone: 'head', build: buildBandana },
  eyepatch: { bone: 'head', build: buildEyepatch },
  earring: { bone: 'head', build: buildEarring },
  cutlass: { bone: 'handR', build: buildCutlass },
  sash: { bone: 'hips', build: buildSash },
  longcoat: { bone: 'hips', build: buildCoat },
} as const satisfies Record<string, AccessoryDef>;

export type AccessoryId = keyof typeof ACCESSORIES;

export const isAccessoryId = (id: string): id is AccessoryId => Object.prototype.hasOwnProperty.call(ACCESSORIES, id);

/** Builds one accessory with its own geometry and materials; unknown ids give undefined. */
export function buildAccessory(id: string): BuiltAccessory | undefined {
  if (!isAccessoryId(id)) return undefined;
  const def: AccessoryDef = ACCESSORIES[id];
  const object = def.build();
  const materials = new Set<Material>();
  object.traverse((o) => {
    const m = (o as Mesh).material as Material | Material[] | undefined;
    if (!m) return;
    for (const x of Array.isArray(m) ? m : [m]) materials.add(x);
  });
  return {
    bone: def.bone,
    object,
    materials: [...materials],
    dispose() {
      object.traverse((o) => (o as Mesh).geometry?.dispose());
      for (const m of materials) m.dispose();
    },
  };
}

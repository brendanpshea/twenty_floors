import {
  BufferAttribute,
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  ConeGeometry,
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

// ---- role gear (auto-assigned from the stat block, see monsterGear.ts) ------------------------------------------------


/** Arrows standing in a bundle: shafts, steel heads, white fletching. */
function arrowBundle(g: Group, n: number, spread: number): void {
  const shaft = lambert(0xb89a62);
  const feather = lambert(0xe9e3d2);
  const head = lambert(0x9aa3ab);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const k = 0.4 + 0.6 * (((i * 7) % 3) / 2);
    const rx = Math.cos(a) * spread * k;
    const rz = Math.sin(a) * spread * k;
    const top = 0.14 + ((i * 3) % 4) * 0.04;
    const s = mesh(new CylinderGeometry(0.012, 0.012, 0.3, 3), shaft);
    s.position.set(rx, top - 0.1, rz);
    g.add(s);
    const f = mesh(new ConeGeometry(0.035, 0.1, 3), feather);
    f.position.set(rx, top, rz);
    g.add(f);
  }
}

/** A leather quiver slung across the back: a tapered tube tilted over the shoulder blade, arrows and fletching at the mouth. */
function buildQuiver(): Object3D {
  const g = new Group();
  const leather = lambert(0x6b4a2c, { side: true });
  g.add(mesh(new CylinderGeometry(0.115, 0.09, 0.72, 7, 1, true), leather));
  const bottom = mesh(new ConeGeometry(0.09, 0.07, 7), leather);
  bottom.position.y = -0.395;
  bottom.rotation.x = Math.PI;
  g.add(bottom);
  const rim = mesh(new TorusGeometry(0.115, 0.016, 4, 8), lambert(0x3d2a18));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.36;
  g.add(rim);
  const arrows = new Group();
  arrows.position.y = 0.36;
  arrowBundle(arrows, 6, 0.065);
  g.add(arrows);
  const holder = new Group();
  holder.add(g);
  g.position.set(0.08, 0.3, -0.6);
  g.rotation.set(-0.12, 0, -0.45);
  return holder;
}

/** A hood: a lathe dome over the crown that drapes down the back of the neck, open at the face. */
function buildHood(): Object3D {
  const g = new Group();
  const cloth = lambert(0x4d4a3c, { side: true });
  const prof = [new Vector2(0.001, 0.98), new Vector2(0.36, 0.94), new Vector2(0.56, 0.78), new Vector2(0.6, 0.5), new Vector2(0.56, 0.14), new Vector2(0.46, 0.0)];
  // phi 0 is +z (the face): sweep from just past the right temple round the back to the left temple.
  const dome = mesh(new LatheGeometry(prof, 14, 0.5 * Math.PI, TAU - Math.PI), cloth);
  g.add(dome);
  const point = mesh(new ConeGeometry(0.24, 0.5, 5), cloth);
  point.position.set(0, 0.95, -0.4);
  point.rotation.x = -1.1;
  g.add(point);
  return g;
}

/** A plain iron helm: a rounded cap with a brow band, a short nose guard and a low ridge. */
function buildHelm(): Object3D {
  const g = new Group();
  const iron = lambert(0x8a919a, { side: true });
  const dark = lambert(0x5d636b);
  const cap = mesh(new SphereGeometry(0.62, 12, 6, 0, TAU, 0, Math.PI * 0.55), iron);
  cap.scale.set(1, 0.95, 1.02);
  cap.position.y = 0.42;
  g.add(cap);
  const band = mesh(new TorusGeometry(0.6, 0.045, 4, 16), dark);
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.55;
  g.add(band);
  const nasal = mesh(new BoxGeometry(0.07, 0.3, 0.05), dark);
  nasal.position.set(0, 0.42, 0.6);
  g.add(nasal);
  const ridge = mesh(new BoxGeometry(0.05, 0.05, 0.9), dark);
  ridge.position.set(0, 1.03, 0);
  g.add(ridge);
  return g;
}

/** A thin gold circlet with small points and a gem at the brow. */
function buildCirclet(): Object3D {
  const g = new Group();
  const gold = lambert(0xe2b13c, { glow: 0.22 });
  const ring = mesh(new TorusGeometry(0.52, 0.035, 4, 20), gold);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.56;
  g.add(ring);
  for (let i = 0; i < 5; i++) {
    const a = ((i - 2) / 5) * 2.4;
    const spike = mesh(new ConeGeometry(0.035, 0.14, 4), gold);
    spike.position.set(Math.sin(a) * 0.52, 0.64, Math.cos(a) * 0.52);
    g.add(spike);
  }
  const gem = mesh(new SphereGeometry(0.07, 6, 4), lambert(0xd13a4a, { glow: 0.7 }));
  gem.scale.set(1, 1.2, 0.8);
  gem.position.set(0, 0.58, 0.53);
  g.add(gem);
  return g;
}

/** The iron cap with a long plume of horsehair arching over the crown to the back. */
function buildPlumeHelm(): Object3D {
  const g = new Group();
  g.add(buildHelm());
  const curve = new QuadraticBezierCurve3(new Vector3(0, 1.0, 0.35), new Vector3(0, 1.65, -0.05), new Vector3(0, 1.05, -0.8));
  g.add(mesh(ribbon(curve, new Vector3(1, 0, 0), (t) => 0.3 * Math.pow(Math.sin(Math.PI * (0.05 + 0.9 * t)), 0.6) + 0.04, 10), lambert(0xb02a30, { side: true })));
  const mount = mesh(new BoxGeometry(0.12, 0.1, 0.34), lambert(0x6d4a1c));
  mount.position.set(0, 1.04, 0.3);
  g.add(mount);
  return g;
}

/** A staff with a glowing gem cradled in a claw at the top; held at the hand, shaft along +y. */
function buildStaff(): Object3D {
  const g = new Group();
  const wood = lambert(0x5b4128);
  const shaft = mesh(new CylinderGeometry(0.035, 0.045, 1.9, 5), wood);
  shaft.position.y = 0.55;
  g.add(shaft);
  const crown = mesh(new CylinderGeometry(0.1, 0.045, 0.2, 5), lambert(0x3d2b19));
  crown.position.y = 1.55;
  g.add(crown);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    g.add(tube([new Vector3(Math.sin(a) * 0.1, 1.6, Math.cos(a) * 0.1), new Vector3(Math.sin(a) * 0.17, 1.78, Math.cos(a) * 0.17), new Vector3(Math.sin(a) * 0.06, 1.95, Math.cos(a) * 0.06)], 0.025, 0x3d2b19, false, 3));
  }
  const gem = mesh(new SphereGeometry(0.115, 8, 5), lambert(0x58c8ff, { glow: 0.9 }));
  gem.scale.set(1, 1.25, 1);
  gem.position.y = 1.78;
  g.add(gem);
  const halo = lambert(0x58c8ff, { glow: 1 });
  halo.transparent = true;
  halo.opacity = 0.22;
  halo.depthWrite = false;
  const light = mesh(new SphereGeometry(0.19, 8, 5), halo);
  light.position.y = 1.78;
  light.castShadow = false;
  g.add(light);
  return g;
}

/** A knobbed club studded with iron spikes: a tapered lathe with spike cones round its head. */
function buildSpikedClub(): Object3D {
  const g = new Group();
  const prof = [new Vector2(0.001, -0.2), new Vector2(0.045, -0.18), new Vector2(0.05, 0.1), new Vector2(0.1, 0.5), new Vector2(0.17, 0.85), new Vector2(0.18, 1.0), new Vector2(0.001, 1.08)];
  g.add(mesh(new LatheGeometry(prof, 8), lambert(0x6a4a2a)));
  const iron = lambert(0x8c939b);
  for (let r = 0; r < 2; r++) {
    const y = 0.68 + r * 0.22;
    const rad = 0.13 + r * 0.04;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + r * 0.5;
      const sp = mesh(new ConeGeometry(0.035, 0.15, 4), iron);
      sp.position.set(Math.sin(a) * rad, y, Math.cos(a) * rad);
      sp.rotation.set(Math.cos(a) * Math.PI * 0.5, 0, -Math.sin(a) * Math.PI * 0.5);
      g.add(sp);
    }
  }
  const tip = mesh(new ConeGeometry(0.035, 0.14, 4), iron);
  tip.position.y = 1.14;
  g.add(tip);
  const wrap = mesh(new CylinderGeometry(0.052, 0.052, 0.2, 6), lambert(0x2f2218));
  g.add(wrap);
  return g;
}

/** A heavy two-bladed axe on a long haft. */
function buildAxe(): Object3D {
  const g = new Group();
  const haft = mesh(new CylinderGeometry(0.04, 0.045, 1.5, 5), lambert(0x5b4128));
  haft.position.y = 0.4;
  g.add(haft);
  const steel = lambert(0xaeb6bf, { glow: 0.08, side: true });
  for (const s of [1, -1]) {
    const shape = new Shape();
    shape.moveTo(0, -0.18);
    shape.lineTo(0.18 * s, -0.34);
    shape.quadraticCurveTo(0.42 * s, -0.04, 0.18 * s, 0.3);
    shape.lineTo(0, 0.2);
    shape.closePath();
    const blade = new ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false });
    blade.translate(0, 0, -0.025);
    const m = mesh(blade, steel);
    m.position.y = 1.0;
    g.add(m);
  }
  const spike = mesh(new ConeGeometry(0.04, 0.2, 4), lambert(0x8c939b));
  spike.position.y = 1.25;
  g.add(spike);
  return g;
}

/** A broad two-handed blade with a crossguard and a wrapped grip, held point up like the rig's own sword. */
function buildGreatsword(): Object3D {
  const g = new Group();
  const steel = lambert(0xd3d9e0, { glow: 0.1 });
  const blade = mesh(new BoxGeometry(0.27, 1.3, 0.05), steel);
  blade.position.y = 1.0;
  g.add(blade);
  const tip = mesh(new ConeGeometry(0.135, 0.24, 4), steel);
  tip.rotation.y = Math.PI / 4;
  tip.scale.set(1, 1, 0.25);
  tip.position.y = 1.77;
  g.add(tip);
  const fuller = mesh(new BoxGeometry(0.06, 1.0, 0.06), lambert(0x9aa3ad));
  fuller.position.y = 0.98;
  g.add(fuller);
  const brass = lambert(0xb8892e, { glow: 0.12 });
  const guard = mesh(new BoxGeometry(0.62, 0.09, 0.1), brass);
  guard.position.y = 0.33;
  g.add(guard);
  const grip = mesh(new CylinderGeometry(0.04, 0.04, 0.42, 5), lambert(0x4a3524));
  grip.position.y = 0.08;
  g.add(grip);
  const pommel = mesh(new SphereGeometry(0.07, 6, 4), brass);
  pommel.position.y = -0.14;
  g.add(pommel);
  return g;
}

/** Two heavy shoulder plates, each a dome with a rim and a short spike. On the chest bone. */
function buildPauldrons(fit = 1): Object3D {
  const g = new Group();
  const plate = lambert(0x6f747c, { side: true });
  const rim = lambert(0x3f4349);
  for (const s of [1, -1]) {
    const dome = mesh(new SphereGeometry(0.27, 8, 5, 0, TAU, 0, Math.PI * 0.55), plate);
    dome.scale.set(1, 0.8, 1.1);
    dome.position.set(0.5 * s, 0.25, 0);
    dome.rotation.z = -0.35 * s;
    g.add(dome);
    const ring = mesh(new TorusGeometry(0.255, 0.03, 4, 10), rim);
    ring.position.copy(dome.position);
    ring.position.y -= 0.03;
    ring.rotation.set(Math.PI / 2, 0, 0.35 * s);
    g.add(ring);
    const spike = mesh(new ConeGeometry(0.05, 0.22, 4), rim);
    spike.position.set(0.58 * s, 0.5, 0);
    spike.rotation.z = -0.5 * s;
    g.add(spike);
  }
  if (fit !== 1) {
    g.scale.setScalar(fit);
    g.position.set(0, 0.25 * (1 - fit) - 0.2, -0.02);
  }
  return g;
}

/** A round wooden shield with an iron boss and rim, strapped to the left forearm, face outward. */
function buildRoundShield(faceAxis: 'x' | 'z' = 'x'): Object3D {
  const g = new Group();
  const disc = mesh(new CylinderGeometry(0.46, 0.46, 0.06, 14), lambert(0x7a5430));
  disc.rotation.x = Math.PI / 2;
  g.add(disc);
  g.add(mesh(new TorusGeometry(0.46, 0.035, 4, 16), lambert(0x6d737b)));
  const boss = mesh(new SphereGeometry(0.12, 8, 4, 0, TAU, 0, Math.PI / 2), lambert(0xa0a7af));
  boss.rotation.x = Math.PI / 2;
  boss.position.z = 0.03;
  g.add(boss);
  const holder = new Group();
  holder.add(g);
  g.position.set(0.0, 0.2, faceAxis === 'x' ? 0.28 : 0.16);
  if (faceAxis === 'z') g.scale.setScalar(0.82);
  g.rotation.y = faceAxis === 'x' ? Math.PI / 2 : 0;
  return holder;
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

/** The medusa's hair: a dozen snakes rising and curling from the crown, each with a head, eyes and a flick of tongue. */
function buildSnakeHair(): Object3D {
  const g = new Group();
  const greens = [0x4f8a3a, 0x6aa548, 0x3c7048];
  const cap = mesh(new SphereGeometry(0.57, 10, 6, 0, TAU, 0, 1.75), lambert(0x3c6a38));
  cap.position.set(0, 0.5, -0.09);
  cap.rotation.x = -0.35;
  g.add(cap);
  const eye = lambert(0xffd23a, { glow: 0.5 });
  const tongue = lambert(0xc0303a);
  const n = 12;
  for (let i = 0; i < n; i++) {
    // Two rings: five upright on the crown, seven round the sides and back (none over the face).
    const top = i < 5;
    const a = top ? (i / 5) * TAU + 0.3 : 0.75 + ((i - 5) / 6) * (TAU - 1.5);
    const tilt = top ? 0.5 : 1.25;
    const out = new Vector3(Math.sin(a) * Math.sin(tilt), Math.cos(tilt), Math.cos(a) * Math.sin(tilt));
    const root = new Vector3(0, 0.5, -0.09).addScaledVector(out, 0.52);
    const side = new Vector3(out.z, 0, -out.x).multiplyScalar(i % 2 ? 0.16 : -0.16);
    const len = top ? 0.36 : 0.34 + (i % 3) * 0.05;
    const p1 = root.clone().addScaledVector(out, len * 0.45).add(side);
    const p2 = root.clone().addScaledVector(out, len * 0.8).addScaledVector(side, -0.6).add(new Vector3(0, 0.08, 0));
    const p3 = root.clone().addScaledVector(out, len * 1.05).add(new Vector3(0, top ? 0.1 : 0.2, 0.1));
    const col = greens[i % 3]!;
    g.add(tube([root, p1, p2, p3], 0.062, col, false, 4));
    const head = new Group();
    head.position.copy(p3);
    head.lookAt(p3.clone().add(new Vector3(out.x, 0.05, out.z + 0.8)));
    const skull = mesh(new SphereGeometry(0.09, 6, 4), lambert(col));
    skull.scale.set(0.95, 0.75, 1.35);
    head.add(skull);
    for (const s of [1, -1]) {
      const e = mesh(new SphereGeometry(0.026, 4, 3), eye);
      e.position.set(0.055 * s, 0.045, 0.06);
      head.add(e);
    }
    const t = mesh(new BoxGeometry(0.018, 0.008, 0.11), tongue);
    t.position.set(0, -0.02, 0.16);
    head.add(t);
    g.add(head);
  }
  return g;
}

export const ACCESSORIES = {
  snake_hair: { bone: 'head', build: buildSnakeHair },
  tricorne: { bone: 'head', build: () => buildTricorne(false) },
  tricorne_captain: { bone: 'head', build: () => buildTricorne(true) },
  bandana: { bone: 'head', build: buildBandana },
  eyepatch: { bone: 'head', build: buildEyepatch },
  earring: { bone: 'head', build: buildEarring },
  cutlass: { bone: 'handR', build: buildCutlass },
  sash: { bone: 'hips', build: buildSash },
  longcoat: { bone: 'hips', build: buildCoat },
  quiver: { bone: 'chest', build: buildQuiver },
  hood: { bone: 'head', build: buildHood },
  helm: { bone: 'head', build: buildHelm },
  circlet: { bone: 'head', build: buildCirclet },
  plume_helm: { bone: 'head', build: buildPlumeHelm },
  staff: { bone: 'handR', build: buildStaff },
  spiked_club: { bone: 'handR', build: buildSpikedClub },
  axe: { bone: 'handR', build: buildAxe },
  greatsword: { bone: 'handR', build: buildGreatsword },
  pauldrons: { bone: 'chest', build: () => buildPauldrons() },
  /** Smaller plates, sitting on the shoulders of the hero rigs. */
  hero_pauldrons: { bone: 'chest', build: () => buildPauldrons(0.72) },
  round_shield: { bone: 'handL', build: () => buildRoundShield() },
  /** The hero rigs' left hand: the same shield turned to face outward. */
  hero_shield: { bone: 'handL', build: () => buildRoundShield('z') },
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

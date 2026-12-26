import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, Quaternion, Vector3 } from 'three';
import type { Material } from 'three';
import type { GridPos, SpellGroundView } from '../core/types';
import { mergeGeos, rng } from './procgeo';
import { CELL, hash2 } from './util';

/**
 * What a binding spell leaves on the floor while it holds someone (src/game/bindCovers.ts decides when): the vines of Entangle, the sheet of a
 * Web, the burning circle of a Binding Glyph. A cover springs up from the middle of the area outward and withers when it is taken away.
 * Vines are three shared clumps drawn as instances, one a cell; a web and a glyph are one mesh each, built for the shape of their area.
 */

type P3 = readonly [number, number, number];

const GROW = 0.55;
const WITHER = 0.9;

/** A tapered strand along a polyline (flat-shaded, non-indexed, coloured from `a` at its root to `b` at its tip). */
export function strand(pts: readonly P3[], r0: number, r1: number, sides: number, a: number, b: number): BufferGeometry {
  const ca = new Color(a);
  const cb = new Color(b);
  const pos: number[] = [];
  const col: number[] = [];
  const dir = new Vector3();
  const u = new Vector3();
  const w = new Vector3();
  const rings: Vector3[][] = pts.map((p, i) => {
    const q = pts[Math.min(pts.length - 1, i + 1)]!;
    const o = pts[Math.max(0, i - 1)]!;
    dir.set(q[0] - o[0], q[1] - o[1], q[2] - o[2]).normalize();
    // Any axis not along the strand gives a stable frame for such short pieces.
    if (Math.abs(dir.y) > 0.9) u.set(1, 0, 0);
    else u.set(0, 1, 0);
    u.cross(dir).normalize();
    w.crossVectors(dir, u);
    const r = r0 + (r1 - r0) * (i / (pts.length - 1));
    return Array.from({ length: sides }, (_, k) => {
      const t = (k / sides) * Math.PI * 2;
      return new Vector3(p[0], p[1], p[2]).addScaledVector(u, Math.cos(t) * r).addScaledVector(w, Math.sin(t) * r);
    });
  });
  const put = (v: Vector3, k: number): void => {
    pos.push(v.x, v.y, v.z);
    col.push(ca.r + (cb.r - ca.r) * k, ca.g + (cb.g - ca.g) * k, ca.b + (cb.b - ca.b) * k);
  };
  for (let i = 0; i < rings.length - 1; i++) {
    const k0 = i / (rings.length - 1);
    const k1 = (i + 1) / (rings.length - 1);
    for (let s = 0; s < sides; s++) {
      const s2 = (s + 1) % sides;
      const [p, q, r, t] = [rings[i]![s]!, rings[i]![s2]!, rings[i + 1]![s]!, rings[i + 1]![s2]!];
      put(p, k0); put(q, k0); put(t, k1);
      put(p, k0); put(t, k1); put(r, k1);
    }
  }
  return finish(pos, col);
}

function finish(pos: number[], col: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.computeVertexNormals();
  return g;
}

const DARK_VINE = 0x35521f;
const VINE = 0x5c9130;
const TIP = 0x9fdc4e;
const LEAF = 0x6cc23a;
const LEAF_LIGHT = 0xb4ec62;

/** Leaves (two folded triangles each) at points, `size` long, turned by `r`. */
export function leaves(at: readonly P3[], size: number, r: () => number): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  for (const [x, y, z] of at) {
    const a = r() * Math.PI * 2;
    const s = size * (0.7 + r() * 0.6);
    const [dx, dz] = [Math.cos(a), Math.sin(a)];
    const tip = [x + dx * s, y + s * 0.35, z + dz * s];
    const l = [x + dx * s * 0.45 - dz * s * 0.32, y + s * 0.38, z + dz * s * 0.45 + dx * s * 0.32];
    const q = [x + dx * s * 0.45 + dz * s * 0.32, y + s * 0.38, z + dz * s * 0.45 - dx * s * 0.32];
    pos.push(x, y, z, ...l, ...tip, x, y, z, ...tip, ...q);
    const c1 = new Color(LEAF);
    const c2 = new Color(r() < 0.4 ? LEAF_LIGHT : TIP);
    for (const c of [c1, c2, c2, c1, c2, c1]) col.push(c.r, c.g, c.b);
  }
  return finish(pos, col);
}

/** Churned earth and trodden leaves under a cell's vines: an uneven patch, dark in the middle, that runs into its neighbours. */
function soil(r: () => number): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const N = 12;
  const rim = Array.from({ length: N }, (_, i) => {
    const d = 0.95 + r() * 0.4;
    return [Math.cos((i / N) * Math.PI * 2) * d, Math.sin((i / N) * Math.PI * 2) * d] as const;
  });
  const mid = new Color(0x1c160c);
  const edge = new Color(0x2c3a16);
  for (let i = 0; i < N; i++) {
    const p = rim[i]!;
    const q = rim[(i + 1) % N]!;
    pos.push(0, 0.05, 0, q[0], 0.02, q[1], p[0], 0.02, p[1]);
    col.push(mid.r, mid.g, mid.b, edge.r, edge.g, edge.b, edge.r, edge.g, edge.b);
  }
  return finish(pos, col);
}

/** One cell's vines: runners that sprawl past the cell's edge, and tendrils that rise and curl over at the top. */
export function vineClump(variant: number): BufferGeometry {
  const r = rng(7001 + variant * 977);
  const parts: BufferGeometry[] = [soil(r)];
  const leafAt: P3[] = [];
  const turn = r() * Math.PI * 2;
  for (let i = 0; i < 4; i++) {
    let a = turn + (i / 4) * Math.PI * 2 + (r() - 0.5) * 0.6;
    let x = Math.cos(a + 2.4) * 0.3;
    let z = Math.sin(a + 2.4) * 0.3;
    const pts: P3[] = [[x, -0.05, z]];
    for (let k = 1; k <= 6; k++) {
      a += (r() - 0.5) * 1.1;
      x += Math.cos(a) * 0.27;
      z += Math.sin(a) * 0.27;
      const p: P3 = [x, k === 6 ? 0.02 : 0.05 + Math.abs(Math.sin(k * 1.7 + i)) * 0.2, z];
      pts.push(p);
      if (r() < 0.75) leafAt.push(p);
    }
    parts.push(strand(pts, 0.13, 0.045, 5, DARK_VINE, VINE));
  }
  for (let i = 0; i < 3; i++) {
    const a = turn + 0.7 + (i / 3) * Math.PI * 2 + (r() - 0.5) * 0.5;
    const d = 0.55 + r() * 0.3;
    const H = 0.7 + r() * 0.6;
    const bend = a + Math.PI + (r() - 0.5) * 1.4;
    const pts: P3[] = [];
    // Up, leaning toward the middle of the cell, then a curl.
    for (let k = 0; k <= 4; k++) {
      const u = k / 4;
      const lean = u * u * 0.32;
      pts.push([Math.cos(a) * d + Math.cos(bend) * lean, -0.05 + H * u, Math.sin(a) * d + Math.sin(bend) * lean]);
    }
    const top = pts[4]!;
    for (let k = 1; k <= 4; k++) {
      const t = (k / 4) * Math.PI * 1.5;
      const c = 0.2 * (1 - k * 0.12);
      pts.push([top[0] + Math.cos(bend) * Math.sin(t) * c, top[1] + (1 - Math.cos(t)) * c * 0.55, top[2] + Math.sin(bend) * Math.sin(t) * c]);
    }
    leafAt.push(pts[2]!, pts[3]!, pts[4]!);
    parts.push(strand(pts, 0.14, 0.035, 5, DARK_VINE, TIP));
  }
  parts.push(leaves(leafAt, 0.42, r));
  return mergeGeos(parts)!;
}

/** How far a ray from the middle of the area stays on its cells, in world units (up to `max`). */
export function reach(cells: ReadonlySet<string>, centre: GridPos, angle: number, max: number): number {
  const x0 = centre.x + 0.5;
  const z0 = centre.y + 0.5;
  let d = 0;
  while (d < max) {
    const n = d + 0.1;
    if (!cells.has(`${Math.floor(x0 + (Math.cos(angle) * n) / CELL)},${Math.floor(z0 + (Math.sin(angle) * n) / CELL)}`)) break;
    d = n;
  }
  return Math.min(d, max);
}

/** The radius of an area in world units: the middle to the far edge of its farthest cell. */
const radiusOf = (cells: readonly GridPos[], c: GridPos): number => Math.max(0, ...cells.map((p) => Math.hypot(p.x - c.x, p.y - c.y))) * CELL + CELL * 0.55;

/** A web spun over an area, about its middle: spokes out to the walls (or the area's edge), sagging rings, loose strands above it. */
export function webGeometry(cells: readonly GridPos[], centre: GridPos): { threads: BufferGeometry; sheet: BufferGeometry } {
  const r = rng(centre.x * 733 + centre.y * 91 + 5);
  const set = new Set(cells.map((c) => `${c.x},${c.y}`));
  set.add(`${centre.x},${centre.y}`);
  // A web spat at one creature splashes a little past its cell.
  const one = cells.length === 1;
  const R = one ? 1.75 : radiusOf(cells, centre);
  const N = R > 3 ? 18 : 11;
  const ang = Array.from({ length: N }, (_, i) => ((i + (r() - 0.5) * 0.4) / N) * Math.PI * 2);
  const len = ang.map((a) => (one ? R * (0.75 + r() * 0.25) : reach(set, centre, a, R * (0.88 + r() * 0.12))));
  const h = (d: number): number => 0.1 + 0.22 * (d / R) ** 2;
  const at = (i: number, d: number, sag = 0): P3 => [Math.cos(ang[i % N]!) * d, h(d) - sag, Math.sin(ang[i % N]!) * d];
  const parts: BufferGeometry[] = [];
  const a = 0xffffff;
  const b = 0xd4dbe8;
  const sheet: number[] = [];
  for (let i = 0; i < N; i++) {
    const L = len[i]!;
    if (L > 0.3) parts.push(strand([[0, h(0), 0], at(i, L * 0.5, 0.03), at(i, L)], 0.06, 0.04, 3, a, b));
    const M = len[(i + 1) % N]!;
    for (let d = 0.42 + (i % 2) * 0.05; d <= Math.min(L, M); d += 0.46) {
      const p = at(i, d);
      const q = at(i + 1, d);
      parts.push(strand([p, [((p[0] + q[0]) / 2) * 0.9, (p[1] + q[1]) / 2 - 0.02, ((p[2] + q[2]) / 2) * 0.9], q], 0.036, 0.036, 3, a, b));
    }
    const m = Math.min(L, M);
    sheet.push(0, h(0) - 0.03, 0, ...at(i + 1, m, 0.03), ...at(i, m, 0.03));
  }
  // A few long strands strung higher, so the web has some height.
  for (let i = 0; i < (one ? 0 : Math.round(N / 2)); i++) {
    const j = Math.floor(r() * N);
    const k = (j + 3 + Math.floor(r() * 4)) % N;
    const p = at(j, len[j]! * 0.9);
    const q = at(k, len[k]! * 0.7);
    const top = 0.45 + r() * 0.45;
    parts.push(strand([p, [(p[0] + q[0]) / 2, top, (p[2] + q[2]) / 2], q], 0.03, 0.03, 3, a, b));
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(sheet), 3));
  return { threads: mergeGeos(parts)!, sheet: g };
}

/** The rings, triangles and rune strokes of a Binding Glyph, flat on the floor about its middle; whatever falls outside its cells (into a wall) is left out. */
export function glyphGeometry(cells: readonly GridPos[], centre: GridPos): BufferGeometry {
  const R = radiusOf(cells, centre) - 0.12;
  const set = new Set(cells.map((c) => `${c.x},${c.y}`));
  const inside = (x: number, z: number): boolean => set.has(`${Math.floor(centre.x + 0.5 + x / CELL)},${Math.floor(centre.y + 0.5 + z / CELL)}`);
  const parts: BufferGeometry[] = [];
  const W = 0xffffff;
  const line = (x0: number, z0: number, x1: number, z1: number, w: number): void => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.25));
    const at = (k: number): P3 => [x0 + ((x1 - x0) * k) / n, 0, z0 + ((z1 - z0) * k) / n];
    for (let k = 0; k < n; k++) {
      const [p, q] = [at(k), at(k + 1)];
      if (inside(p[0], p[2]) && inside(q[0], q[2])) parts.push(strand([p, q], w, w, 3, W, W));
    }
  };
  const loop = (rad: number, n: number, w: number, turn = 0): void => {
    for (let i = 0; i < n; i++) {
      const [a, b] = [turn + (i / n) * Math.PI * 2, turn + ((i + 1) / n) * Math.PI * 2];
      line(Math.cos(a) * rad, Math.sin(a) * rad, Math.cos(b) * rad, Math.sin(b) * rad, w);
    }
  };
  loop(R, 40, 0.06);
  loop(R * 0.8, 36, 0.04);
  loop(R * 0.78, 3, 0.045, Math.PI / 2);
  loop(R * 0.78, 3, 0.045, -Math.PI / 2);
  loop(R * 0.3, 20, 0.04);
  const N = 10;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const at = (out: number, side: number): [number, number] => {
      const d = R * 0.9 + out * R * 0.07;
      return [Math.cos(a) * d - Math.sin(a) * side * R * 0.05, Math.sin(a) * d + Math.cos(a) * side * R * 0.05];
    };
    const [p, q] = [hash2(i, 1, 9) - 0.5, hash2(i, 2, 9) - 0.5];
    line(...at(-1, p), ...at(1, p), 0.035);
    line(...at(q, -1), ...at(-q, 1), 0.035);
  }
  return mergeGeos(parts)!;
}

interface VineCell {
  x: number;
  y: number;
  z: number;
  /** Seconds after the cast that this cell bursts, its turn and its size. */
  delay: number;
  yaw: number;
  size: number;
}

interface Cover {
  kind: SpellGroundView['kind'];
  group: Group;
  t: number;
  /** Seconds since it began to wither (-1: it stands). */
  dying: number;
  vines: { mesh: InstancedMesh; cells: VineCell[] }[];
  fade: { mat: Material; opacity: number }[];
  owned: { dispose(): void }[];
}

const _m = new Matrix4();
const _q = new Quaternion();
const _tilt = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _up = new Vector3(0, 1, 0);
const _axis = new Vector3();
const FRESH = new Color(1, 1, 1);
const DRY = new Color(0.55, 0.38, 0.2);
const _c = new Color();

/** Springs past full size and settles. */
const spring = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : 1 + 2.2 * (u - 1) ** 3 + 1.2 * (u - 1) ** 2);

export class SpellGround {
  readonly group = new Group();
  /** No sway, and covers appear at once. */
  reducedMotion = false;
  private speed = 1;
  private readonly covers = new Map<string, Cover>();
  private readonly dying: Cover[] = [];
  private readonly clumps: BufferGeometry[] = [];
  private readonly vineMat = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, emissive: 0x16240a });

  setSpeed(k: number): void {
    this.speed = k;
  }

  /** Spread a cover over its cells (in place of one with this id). `instant`: already full grown (a fight taken up again after a reload). */
  set(id: string, view: SpellGroundView, groundAt: (x: number, y: number) => number, instant = false): void {
    this.drop(id);
    if (view.cells.length === 0) return;
    const group = new Group();
    const c: Cover = { kind: view.kind, group, t: instant || this.reducedMotion ? 10 : 0, dying: -1, vines: [], fade: [], owned: [] };
    const ground = groundAt(view.centre.x, view.centre.y);
    const X = view.centre.x * CELL + CELL / 2;
    const Z = view.centre.y * CELL + CELL / 2;
    const own = <T extends { dispose(): void }>(o: T): T => {
      c.owned.push(o);
      return o;
    };
    const mat = <T extends Material>(m: T): T => {
      c.fade.push({ mat: m, opacity: m.opacity });
      return own(m);
    };
    if (view.kind === 'vines') {
      if (this.clumps.length === 0) for (let v = 0; v < 3; v++) this.clumps.push(vineClump(v));
      const lists: VineCell[][] = this.clumps.map(() => []);
      for (const p of view.cells) {
        const d = Math.hypot(p.x - view.centre.x, p.y - view.centre.y);
        lists[Math.floor(hash2(p.x, p.y, 61) * lists.length)]!.push({
          x: p.x * CELL + CELL / 2,
          y: groundAt(p.x, p.y),
          z: p.y * CELL + CELL / 2,
          delay: d * 0.09 + hash2(p.x, p.y, 62) * 0.06,
          yaw: hash2(p.x, p.y, 63) * Math.PI * 2,
          size: 0.85 + hash2(p.x, p.y, 64) * 0.3,
        });
      }
      lists.forEach((cells, v) => {
        if (cells.length === 0) return;
        const mesh = new InstancedMesh(this.clumps[v]!, this.vineMat, cells.length);
        mesh.frustumCulled = false;
        mesh.receiveShadow = true;
        c.owned.push(mesh);
        c.vines.push({ mesh, cells });
        group.add(mesh);
      });
    } else if (view.kind === 'web') {
      group.position.set(X, ground, Z);
      const { threads, sheet } = webGeometry(view.cells, view.centre);
      const line = new Mesh(own(threads), mat(new MeshLambertMaterial({ vertexColors: true, emissive: 0x8a90a0, transparent: true, opacity: 0.95, side: DoubleSide })));
      line.renderOrder = 3;
      const film = new Mesh(own(sheet), mat(new MeshBasicMaterial({ color: 0xdfe6f2, transparent: true, opacity: 0.3, depthWrite: false, side: DoubleSide })));
      film.renderOrder = 2;
      group.add(film, line);
    } else {
      group.position.set(X, ground + 0.07, Z);
      const glow = mat(new MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false, fog: false }));
      const ring = new Mesh(own(glyphGeometry(view.cells, view.centre)), glow);
      ring.renderOrder = 3;
      group.add(ring);
    }
    this.group.add(group);
    this.covers.set(id, c);
    this.pose(c, 0);
  }

  /** Take a cover away: it withers, then it is gone. */
  remove(id: string): void {
    const c = this.covers.get(id);
    if (!c) return;
    this.covers.delete(id);
    c.dying = 0;
    this.dying.push(c);
  }

  get count(): number {
    return this.covers.size + this.dying.length;
  }

  update(dt: number, time: number): void {
    if (this.covers.size === 0 && this.dying.length === 0) return;
    const step = dt * this.speed;
    for (const c of this.covers.values()) {
      c.t += step;
      this.pose(c, time);
    }
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const c = this.dying[i]!;
      c.dying += step;
      if (c.dying >= WITHER) {
        this.free(c);
        this.dying.splice(i, 1);
      } else this.pose(c, time);
    }
  }

  private pose(c: Cover, time: number): void {
    const gone = c.dying < 0 ? 0 : Math.min(1, c.dying / WITHER);
    if (c.kind === 'vines') {
      _c.copy(FRESH).lerp(DRY, Math.min(1, gone * 1.6));
      for (const { mesh, cells } of c.vines) {
        cells.forEach((v, i) => {
          const k = spring((c.t - v.delay) / GROW);
          const wide = v.size * Math.min(1.1, 0.35 + 0.65 * k) * (k > 0 ? 1 : 0) * (1 - gone * 0.25);
          _q.setFromAxisAngle(_up, v.yaw);
          if (!this.reducedMotion) _q.premultiply(_tilt.setFromAxisAngle(_axis.set(1, 0, 0.6).normalize(), Math.sin(time * 1.7 + v.x + v.z * 0.7) * 0.035));
          mesh.setMatrixAt(i, _m.compose(_p.set(v.x, v.y - gone * 0.08, v.z), _q, _s.set(wide, Math.max(1e-4, v.size * k * (1 - gone)), wide)));
          mesh.setColorAt(i, _c);
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      return;
    }
    const k = Math.max(1e-3, spring(c.t / (c.kind === 'web' ? 0.35 : 0.45)));
    c.group.scale.set(k, c.kind === 'web' ? Math.max(1e-3, 1 - gone * 0.9) : 1, k);
    const beat = c.kind === 'glyph' && !this.reducedMotion ? 0.8 + 0.2 * Math.sin(time * 3) : 1;
    for (const f of c.fade) f.mat.opacity = f.opacity * (1 - gone) * beat;
  }

  private drop(id: string): void {
    const c = this.covers.get(id);
    if (!c) return;
    this.covers.delete(id);
    this.free(c);
  }

  private free(c: Cover): void {
    this.group.remove(c.group);
    for (const o of c.owned) o.dispose();
  }

  clear(): void {
    for (const c of [...this.covers.values(), ...this.dying]) this.free(c);
    this.covers.clear();
    this.dying.length = 0;
  }

  dispose(): void {
    this.clear();
    for (const g of this.clumps) g.dispose();
    this.vineMat.dispose();
  }
}

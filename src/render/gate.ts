import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial } from 'three';
import type { GridPos } from '../core/types';
import type { Bake } from './bake';
import type { Fow } from './fow';
import { CELL } from './util';

/**
 * The floor's locked door (src/game/lock.ts): over each cell of the sealed doorway a heavy plank door, iron bands across it and a
 * brass padlock on every face, and above the padlock a brass plate with a dark keyhole that glints: the door asks for a key. One small
 * mesh (a few dozen boxes) and a second, additive one for the glints, no assets. They follow the fog of war like the floor does (their
 * cell is hidden until the hero has seen it); the door takes the floor's baked light, so it sits in the room.
 */

type RGB = readonly [number, number, number];

const WOOD: RGB = [0.34, 0.22, 0.12];
const WOOD_DARK: RGB = [0.24, 0.15, 0.08];
const IRON: RGB = [0.13, 0.14, 0.17];
const BRASS: RGB = [1.0, 0.78, 0.22];
const HOLE: RGB = [0.02, 0.02, 0.03];
const HEIGHT = 1.9;

/** Crossed glint quads (a four-pointed twinkle) over a keyhole: additive, one colour, per-cell index so the fog hides them. */
class Glints {
  pos: number[] = [];
  col: number[] = [];
  cell: number[] = [];
  idx: number[] = [];

  /** A star centred on (cx, cy, cz) in the plane spanned by the horizontal axis (ax, az) and up. */
  star(cx: number, cy: number, cz: number, ax: number, az: number, cellIdx: number): void {
    const quad = (hw: number, hh: number): void => {
      const base = this.pos.length / 3;
      for (const [u, v] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]] as const) {
        this.pos.push(cx + ax * u, cy + v, cz + az * u);
        this.col.push(1, 0.86, 0.42);
        this.cell.push(cellIdx);
      }
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    quad(0.3, 0.035);
    quad(0.035, 0.3);
    quad(0.09, 0.09);
  }
}

class Boxes {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  cell: number[] = [];
  idx: number[] = [];

  add(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: RGB, light: RGB, cellIdx: number, glow = 0): void {
    const k = (i: number): number => Math.min(1.3, Math.max(0.22, light[i] as number) + glow) * (c[i] as number);
    const col: RGB = [k(0), k(1), k(2)];
    // [normal, four corners] per face, counter-clockwise seen from outside.
    const faces: Array<[number[], number[][]]> = [
      [[0, 1, 0], [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]],
      [[0, -1, 0], [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]]],
      [[1, 0, 0], [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]],
      [[-1, 0, 0], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]],
      [[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]],
      [[0, 0, -1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]],
    ];
    for (const [n, corners] of faces) {
      const base = this.pos.length / 3;
      for (const p of corners) {
        this.pos.push(p[0] as number, p[1] as number, p[2] as number);
        this.nor.push(n[0] as number, n[1] as number, n[2] as number);
        this.col.push(col[0], col[1], col[2]);
        this.cell.push(cellIdx);
      }
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
}

export class LockedGate {
  readonly group = new Group();
  private mesh: Mesh | null = null;
  private mat: MeshLambertMaterial | null = null;
  private glint: Mesh | null = null;
  private glintMat: MeshBasicMaterial | null = null;

  /** The keyholes' twinkle: a slow pulse. */
  update(time: number): void {
    if (this.glintMat) this.glintMat.opacity = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * 2.4));
  }

  /** Show the door over `cells` (replacing any shown before). `ground(x, y)` is the floor height of a cell. */
  set(cells: readonly GridPos[], width: number, fow: Fow, bake: Bake, ground: (x: number, y: number) => number): void {
    this.clear();
    if (cells.length === 0) return;
    const b = new Boxes();
    const gl = new Glints();
    const S = new Float32Array(3);
    for (const c of cells) {
      const g = ground(c.x, c.y);
      const x0 = c.x * CELL;
      const z0 = c.y * CELL;
      const x1 = x0 + CELL;
      const z1 = z0 + CELL;
      const mx = (x0 + x1) / 2;
      const mz = (z0 + z1) / 2;
      bake.sample(mx, mz, S);
      const light: RGB = [S[0] as number, S[1] as number, S[2] as number];
      const ci = c.y * width + c.x;
      const m = 0.06;
      // The planks, set in a little from the cell edge so neighbouring doors show a seam.
      b.add(x0 + m, g, z0 + m, x1 - m, g + HEIGHT, z1 - m, WOOD, light, ci);
      b.add(x0 + m + 0.2, g + HEIGHT - 0.12, z0 + m + 0.2, x1 - m - 0.2, g + HEIGHT + 0.04, z1 - m - 0.2, WOOD_DARK, light, ci);
      // Iron bands across all four faces, and studs at their corners.
      for (const y of [0.3, 0.9, 1.5]) {
        b.add(x0 + m - 0.05, g + y, z0 + m - 0.05, x1 - m + 0.05, g + y + 0.16, z1 - m + 0.05, IRON, light, ci);
      }
      // A padlock on each face: body, shackle, keyhole.
      const lk = 0.5;
      const faces: Array<[number, number, number, number]> = [
        [mx, z0 + m - 0.07, 1, 0],
        [mx, z1 - m + 0.07, 1, 0],
        [x0 + m - 0.07, mz, 0, 1],
        [x1 - m + 0.07, mz, 0, 1],
      ];
      for (const [px, pz, ax, az] of faces) {
        const hw = 0.2 * ax + 0.09 * az;
        const hd = 0.09 * ax + 0.2 * az;
        b.add(px - hw, g + lk, pz - hd, px + hw, g + lk + 0.34, pz + hd, BRASS, light, ci, 0.35);
        const sw = 0.13 * ax + 0.035 * az;
        const sd = 0.035 * ax + 0.13 * az;
        b.add(px - sw, g + lk + 0.34, pz - sd, px + sw, g + lk + 0.5, pz + sd, IRON, light, ci, 0.1);
        b.add(px - 0.04 * ax - 0.02 * az, g + lk + 0.1, pz - 0.02 * ax - 0.04 * az, px + 0.04 * ax + 0.02 * az, g + lk + 0.22, pz + 0.02 * ax + 0.04 * az, IRON, light, ci);
        // The keyhole: a brass plate between the bands, a round hole over a slot, and a glint that says "a key goes here".
        b.add(px - 0.19 * ax - 0.045 * az, g + 1.05, pz - 0.045 * ax - 0.19 * az, px + 0.19 * ax + 0.045 * az, g + 1.47, pz + 0.045 * ax + 0.19 * az, BRASS, light, ci, 0.45);
        b.add(px - 0.05 * ax - 0.052 * az, g + 1.29, pz - 0.052 * ax - 0.05 * az, px + 0.05 * ax + 0.052 * az, g + 1.39, pz + 0.052 * ax + 0.05 * az, HOLE, light, ci, -0.2);
        b.add(px - 0.02 * ax - 0.052 * az, g + 1.12, pz - 0.052 * ax - 0.02 * az, px + 0.02 * ax + 0.052 * az, g + 1.3, pz + 0.052 * ax + 0.02 * az, HOLE, light, ci, -0.2);
        const out = 0.11;
        gl.star(px + out * (ax === 1 ? 0 : px < (x0 + x1) / 2 ? -1 : 1), g + 1.26, pz + out * (az === 1 ? 0 : pz < (z0 + z1) / 2 ? -1 : 1), ax, az, ci);
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(b.pos), 3));
    geo.setAttribute('normal', new BufferAttribute(new Float32Array(b.nor), 3));
    geo.setAttribute('color', new BufferAttribute(new Float32Array(b.col), 3));
    geo.setAttribute('cellIdx', new BufferAttribute(new Float32Array(b.cell), 1));
    geo.setIndex(b.idx);
    geo.computeBoundingSphere();
    const mat = new MeshLambertMaterial({ vertexColors: true });
    fow.patch(mat, { hero: true });
    const mesh = new Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.name = 'lockedGate';
    this.mesh = mesh;
    this.mat = mat;
    this.group.add(mesh);
    // The glints: additive, drawn over the door, hidden with it in the fog.
    const gg = new BufferGeometry();
    gg.setAttribute('position', new BufferAttribute(new Float32Array(gl.pos), 3));
    gg.setAttribute('color', new BufferAttribute(new Float32Array(gl.col), 3));
    gg.setAttribute('cellIdx', new BufferAttribute(new Float32Array(gl.cell), 1));
    gg.setIndex(gl.idx);
    gg.computeBoundingSphere();
    const gm = new MeshBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false });
    fow.patch(gm);
    const glint = new Mesh(gg, gm);
    glint.frustumCulled = false;
    glint.renderOrder = 3;
    glint.name = 'lockedGateGlint';
    glint.userData.noShadow = true;
    this.glint = glint;
    this.glintMat = gm;
    this.group.add(glint);
  }

  clear(): void {
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
    this.mat?.dispose();
    this.mat = null;
    if (this.glint) {
      this.group.remove(this.glint);
      this.glint.geometry.dispose();
      this.glint = null;
    }
    this.glintMat?.dispose();
    this.glintMat = null;
  }

  dispose(): void {
    this.clear();
  }
}

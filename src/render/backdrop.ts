import { BufferAttribute, BufferGeometry, Color, Mesh, MeshLambertMaterial } from 'three';
import type { FloorPlan } from '../core/types';
import { CellKind } from '../core/types';
import type { ThemeLook } from './themeLooks';
import { STEP, hash2 } from './util';

/**
 * The rock the dungeon is cut into: one faceted, dim sheet far below and around the floor, so the screen beyond the walls is not an
 * empty colour (a wood or a fen: the dark undergrowth between its trees). It never follows the layout (unexplored rooms stay secret). One draw call, no texture. Themes open to
 * the sky with no `under` colour get none.
 */
export const BACKDROP_TUNING = {
  /** World units between the points of the sheet, how far it reaches past the floor's edge, and how rough it is. */
  grid: 3.5,
  margin: 56,
  relief: 2.6,
  /** Depth below the lowest floor; under a chasm it lies below the chasm's own glow. */
  drop: 5,
  chasmDrop: 22,
  /** Share of the theme's wall colour kept (the rest is its fog colour), and its brightness. */
  mix: 0.45,
  bright: 0.4,
};

export interface Backdrop {
  mesh: Mesh;
  dispose(): void;
}

export function buildBackdrop(plan: FloorPlan, look: ThemeLook, t = BACKDROP_TUNING): Backdrop | null {
  if ((look.skyTop !== undefined || look.sky) && look.under === undefined) return null;
  let low = 0;
  let chasm = false;
  for (let i = 0; i < plan.kinds.length; i++) {
    const k = plan.kinds[i];
    if (k === CellKind.Chasm) chasm = true;
    else if (k === CellKind.Floor || k === CellKind.Water || k === CellKind.Door) low = Math.min(low, (plan.elevation[i] ?? 0) * STEP);
  }
  const y0 = low - (chasm ? t.chasmDrop : t.drop);
  const nx = Math.ceil((plan.width * 2 + t.margin * 2) / t.grid);
  const nz = Math.ceil((plan.height * 2 + t.margin * 2) / t.grid);
  const point = (i: number, j: number): [number, number, number] => [
    -t.margin + (i + (hash2(i, j, 501) - 0.5) * 0.7) * t.grid,
    y0 - hash2(i, j, 502) * t.relief,
    -t.margin + (j + (hash2(i, j, 503) - 0.5) * 0.7) * t.grid,
  ];
  const pos = new Float32Array(nx * nz * 18);
  const col = new Float32Array(nx * nz * 18);
  const fog = new Color(look.fog);
  const a = look.under === undefined ? new Color(look.wall).lerp(fog, 1 - t.mix) : new Color(look.under);
  const b = look.under === undefined ? new Color(look.wall2).lerp(fog, 1 - t.mix) : a;
  const bright = look.under === undefined ? t.bright : 1;
  const c = new Color();
  let o = 0;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const p = [point(i, j), point(i, j + 1), point(i + 1, j), point(i + 1, j), point(i, j + 1), point(i + 1, j + 1)];
      for (let v = 0; v < 6; v++) {
        if (v % 3 === 0) c.copy(a).lerp(b, hash2(i, j, 510 + v)).multiplyScalar(bright * (0.8 + 0.4 * hash2(i, j, 520 + v)));
        pos.set(p[v]!, o);
        col[o] = c.r;
        col[o + 1] = c.g;
        col[o + 2] = c.b;
        o += 3;
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('color', new BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mat = new MeshLambertMaterial({ vertexColors: true, fog: look.under === undefined });
  const mesh = new Mesh(geo, mat);
  mesh.name = 'backdrop';
  mesh.frustumCulled = false;
  return {
    mesh,
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

import { Color } from 'three';
import type { FloorPlan } from '../core/types';
import { CellKind } from '../core/types';
import type { ThemeLook } from './themeLooks';
import { CELL, ENTITY_LIGHT, STEP } from './util';
import { BAKE_LIGHT_SCALE } from './lightPools';
import { SURFACE_TUNING, surfaceSetFor } from './surfaceGen';

const WHITE = new Color(1, 1, 1);
/** Indoor themes: extra ambient baked into floors, walls and props, so a room reads to its corners. */
const ROOM_LIFT = 1.2;

/**
 * Bakes plan lights and a cheap ambient-occlusion term onto the lattice of cell
 * corners. Geometry vertices then sample the lattice bilinearly, so lighting
 * costs nothing at runtime.
 */
export class Bake {
  private readonly lat: Float32Array;
  private readonly lw: number;
  private readonly lh: number;

  constructor(
    readonly plan: FloorPlan,
    look: ThemeLook,
  ) {
    const { width: W, height: H, kinds, elevation } = plan;
    this.lw = W + 1;
    this.lh = H + 1;
    const lw = this.lw;
    const lat = new Float32Array(lw * this.lh * 3);
    this.lat = lat;
    const opaque = (x: number, y: number): boolean => {
      if (x < 0 || y < 0 || x >= W || y >= H) return true;
      const k = kinds[y * W + x];
      return k === CellKind.Wall || k === CellKind.Void;
    };
    const lift = look.skyTop === undefined ? ROOM_LIFT : 1;
    // Ambient + AO per corner, and mean standing height for distance falloff.
    const cornerY = new Float32Array(lw * this.lh);
    // Cavity (surface themes): extra darkening where the floor meets a wall, deepest in inside corners.
    const cavity = SURFACE_TUNING.enabled ? (surfaceSetFor(look.id)?.cavity ?? 0) : 0;
    for (let j = 0; j <= H; j++) {
      for (let i = 0; i <= W; i++) {
        let open = 0;
        let ysum = 0;
        let ycount = 0;
        for (let k = 0; k < 4; k++) {
          const cx = i - 1 + (k & 1);
          const cy = j - 1 + (k >> 1);
          if (!opaque(cx, cy)) {
            open++;
            ysum += elevation[cy * W + cx]! * STEP;
            ycount++;
          }
        }
        let ao = open === 4 ? 1 : open === 0 ? 0.45 : 0.45 + open * 0.14;
        if (cavity > 0 && open > 0 && open < 4) ao *= 1 - cavity * (open === 1 ? 1 : open === 2 ? 0.8 : 0.45);
        const o = (j * lw + i) * 3;
        const v = (look.baseLight / ENTITY_LIGHT) * ao * lift;
        lat[o] = v;
        lat[o + 1] = v;
        lat[o + 2] = v;
        cornerY[j * lw + i] = ycount ? ysum / ycount : 0;
      }
    }
    // Lights.
    const c = new Color();
    for (const L of plan.lights) {
      c.setHex(L.color).lerp(WHITE, 0.4);
      const lx = L.pos.x;
      const ly = L.pos.y;
      const lyElev = (elevation[ly * W + lx] ?? 0) * STEP + 1.4;
      const r = Math.max(0.5, L.radius);
      const x0 = Math.max(0, Math.floor(lx - r) );
      const x1 = Math.min(W, Math.ceil(lx + r) + 1);
      const y0 = Math.max(0, Math.floor(ly - r));
      const y1 = Math.min(H, Math.ceil(ly + r) + 1);
      for (let j = y0; j <= y1; j++) {
        for (let i = x0; i <= x1; i++) {
          // Corner (i, j) is at cell coords; light centre is at lx+0.5, ly+0.5.
          const dx = i - (lx + 0.5);
          const dz = j - (ly + 0.5);
          const dy = (lyElev - cornerY[j * lw + i]! - 0.3) / CELL;
          const d = Math.sqrt(dx * dx + dz * dz + dy * dy);
          if (d >= r) continue;
          // Visible if any adjacent open cell has a clear line from the light cell.
          let vis = false;
          for (let k = 0; k < 4 && !vis; k++) {
            const cx = i - 1 + (k & 1);
            const cy = j - 1 + (k >> 1);
            if (opaque(cx, cy)) continue;
            if (this.clear(lx, ly, cx, cy, opaque)) vis = true;
          }
          if (!vis) continue;
          const t = 1 - d / r;
          const f0 = t * t * L.intensity * (look.lightGain / ENTITY_LIGHT) * 0.55 * BAKE_LIGHT_SCALE;
          const f = f0 / (1 + 0.55 * f0);
          const o = (j * lw + i) * 3;
          lat[o] = lat[o]! + c.r * f;
          lat[o + 1] = lat[o + 1]! + c.g * f;
          lat[o + 2] = lat[o + 2]! + c.b * f;
        }
      }
    }
    this.bakeLava(look, opaque);
  }

  /** Molten slag (look.lava) acts as a low orange light: corners within ~3.2 cells of a lava cell warm up. */
  private bakeLava(look: ThemeLook, opaque: (x: number, y: number) => boolean): void {
    if (!look.lava) return;
    const { width: W, height: H, kinds } = this.plan;
    const lw = this.lw;
    const lat = this.lat;
    const c = new Color().setHex(look.lava.color).lerp(WHITE, 0.15);
    const R = 3.2;
    const add = new Float32Array(lw * this.lh);
    for (let cy = 0; cy < H; cy++) {
      for (let cx = 0; cx < W; cx++) {
        if (kinds[cy * W + cx] !== CellKind.Chasm) continue;
        // Only slag that borders something solid matters; skip deep interior cells.
        let edge = false;
        for (let dy = -1; dy <= 1 && !edge; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && kinds[(cy + dy) * W + cx + dx] !== CellKind.Chasm) { edge = true; break; }
        if (!edge) continue;
        for (let j = Math.max(0, Math.floor(cy - R)); j <= Math.min(H, Math.ceil(cy + R) + 1); j++) {
          for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(W, Math.ceil(cx + R) + 1); i++) {
            const d = Math.hypot(i - (cx + 0.5), j - (cy + 0.5));
            if (d >= R) continue;
            const t = 1 - d / R;
            add[j * lw + i] = Math.max(add[j * lw + i]!, t * t);
          }
        }
      }
    }
    for (let j = 0; j <= H; j++) {
      for (let i = 0; i <= W; i++) {
        const a = add[j * lw + i]!;
        if (a <= 0) continue;
        const open = !opaque(i - 1, j - 1) || !opaque(i, j - 1) || !opaque(i - 1, j) || !opaque(i, j);
        if (!open) continue;
        const f = a * 0.7 * look.lightGain;
        const o = (j * lw + i) * 3;
        lat[o] = lat[o]! + c.r * f;
        lat[o + 1] = lat[o + 1]! + c.g * f;
        lat[o + 2] = lat[o + 2]! + c.b * f;
      }
    }
  }

  /** Bresenham over cells; true if no opaque cell lies strictly between the two. */
  private clear(ax: number, ay: number, bx: number, by: number, opaque: (x: number, y: number) => boolean): boolean {
    let x = ax;
    let y = ay;
    const dx = Math.abs(bx - ax);
    const dy = Math.abs(by - ay);
    const sx = ax < bx ? 1 : -1;
    const sy = ay < by ? 1 : -1;
    let err = dx - dy;
    for (let guard = 0; guard < 64; guard++) {
      if (x === bx && y === by) return true;
      if ((x !== ax || y !== ay) && opaque(x, y)) return false;
      const e2 = err * 2;
      if (e2 > -dy) {
        err -= dy;
        x += sx;
      }
      if (e2 < dx) {
        err += dx;
        y += sy;
      }
    }
    return true;
  }

  /** Bilinear lattice sample at a world XZ position. Writes r,g,b into out. */
  sample(wx: number, wz: number, out: Float32Array): void {
    const u = Math.min(Math.max(wx / CELL, 0), this.lw - 1.0001);
    const v = Math.min(Math.max(wz / CELL, 0), this.lh - 1.0001);
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fu = u - i;
    const fv = v - j;
    const lat = this.lat;
    const o00 = (j * this.lw + i) * 3;
    const o10 = o00 + 3;
    const o01 = o00 + this.lw * 3;
    const o11 = o01 + 3;
    for (let k = 0; k < 3; k++) {
      const a = lat[o00 + k]! * (1 - fu) + lat[o10 + k]! * fu;
      const b = lat[o01 + k]! * (1 - fu) + lat[o11 + k]! * fu;
      out[k] = a * (1 - fv) + b * fv;
    }
  }
}

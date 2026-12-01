/**
 * Floor-surface variety, computed once per floor from the plan (pure: no three.js, deterministic by plan.seed).
 *
 *  - Wear fields: per-cell scalar maps (worn walking routes, edge/corner dirt, damp near water, soot near fires) that the
 *    floor builder uses to tint the floor smoothly across tile boundaries and to bias where cracks and grime gather.
 *  - Macro features: one room-scale random walk per room (fissure, roots, dried channel, glow vein, frost crack, drag
 *    trail) that crosses tile boundaries and is drawn as ONE continuous strip chain.
 *  - Slab layouts: per-room tile subdivision style (running bond, irregular flags, radial, border course, cave plates).
 */
import type { FloorPlan } from '../core/types';
import { CellKind } from '../core/types';
import { CELL, clamp, hash2 } from './util';

export type MacroKind = 'fissure' | 'roots' | 'channel' | 'vein' | 'frost' | 'drag';
export type SlabLayout = 'classic' | 'bond' | 'flag' | 'radial' | 'border' | 'plain' | 'plates';

/** Per-theme weights for the wear fields, macro features and layouts. Everything is optional (default 1 / sensible). */
export interface WearLook {
  /** Strength of the worn walking routes (fewer cracks, lighter and smoother tint). */
  worn?: number;
  /** Dirt and grime gathering along walls and in corners. */
  edge?: number;
  /** Damp / moss tint near water. */
  damp?: number;
  /** Soot / warm stain near torches, braziers, forges. */
  soot?: number;
  /** Multiplier colours (white = none) for the damp and soot stains. */
  dampColor?: number;
  sootColor?: number;
  /** Damp patches away from water too, 0..1 (sewers, marsh). */
  ambientDamp?: number;
  /** Chance that a room gets a macro feature (default 0.45). */
  macro?: number;
  macroKinds?: Partial<Record<MacroKind, number>>;
  /** Relative weights of the slab layouts. Default: built themes classic/bond/flag/radial/border, cave themes plain only. */
  layouts?: Partial<Record<SlabLayout, number>>;
}

export interface ResolvedWear {
  worn: number;
  edge: number;
  damp: number;
  soot: number;
  dampColor: number;
  sootColor: number;
  ambientDamp: number;
  macro: number;
  macroKinds: Partial<Record<MacroKind, number>>;
  layouts: Partial<Record<SlabLayout, number>>;
}

export function resolveWear(w: WearLook | undefined, slabs: boolean): ResolvedWear {
  return {
    worn: w?.worn ?? 1,
    edge: w?.edge ?? 1,
    damp: w?.damp ?? 1,
    soot: w?.soot ?? 1,
    dampColor: w?.dampColor ?? 0x86a070,
    sootColor: w?.sootColor ?? 0x5e5246,
    ambientDamp: w?.ambientDamp ?? 0,
    macro: w?.macro ?? 0.45,
    macroKinds: w?.macroKinds ?? { fissure: 1 },
    layouts: w?.layouts ?? (slabs ? { classic: 3, bond: 2, flag: 2, radial: 1, border: 2 } : { plain: 1 }),
  };
}

/** Small seeded generator (mulberry32 over a hash of three ints). */
export function rngFor(a: number, b: number, c: number): () => number {
  let s = (Math.floor(hash2(a, b, c) * 4294967296) ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- wear fields -------------------------------------------------------------------------------------------------

export interface WearFields {
  w: number;
  h: number;
  /** 1 on walking routes (door to door in rooms, whole corridors), 0.5 beside them, fading out. */
  worn: Float32Array;
  /** 1 on solid cells and right at walls, fading over three cells; corners a little more. */
  edge: Float32Array;
  /** Proximity to water (and optional ambient patches). */
  damp: Float32Array;
  /** Proximity to fire props and lights. */
  soot: Float32Array;
}

const SOOT_PROPS = new Set(['brazier', 'torch', 'forge', 'campfire']);

const N8: readonly (readonly [number, number])[] = [
  [-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1],
];

const vnoiseAt = (x: number, y: number, s: number): number => {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, s);
  const b = hash2(xi + 1, yi, s);
  const c = hash2(xi, yi + 1, s);
  const d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
};

export function computeWearFields(plan: FloorPlan, wear: ResolvedWear): WearFields {
  const W = plan.width;
  const H = plan.height;
  const n = W * H;
  const { kinds, roomIds } = plan;
  const isWalk = (i: number): boolean => kinds[i] === CellKind.Floor || kinds[i] === CellKind.Door;
  const blocked = (i: number): boolean => kinds[i] !== CellKind.Floor && kinds[i] !== CellKind.Door && kinds[i] !== CellKind.Water;
  const kindAt = (x: number, y: number): number => (x < 0 || y < 0 || x >= W || y >= H ? CellKind.Void : kinds[y * W + x]!);

  // ---- edge ----
  const edge = new Float32Array(n);
  const F = [1, 0.95, 0.42, 0.13];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (blocked(i)) {
        edge[i] = 1;
        continue;
      }
      let best = 0;
      let n8 = 0;
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const d = Math.max(Math.abs(dx), Math.abs(dy));
          if (d === 0) continue;
          const k = kindAt(x + dx, y + dy);
          if (k === CellKind.Floor || k === CellKind.Door || k === CellKind.Water) continue;
          if (F[d]! > best) best = F[d]!;
          if (d === 1) n8++;
        }
      }
      edge[i] = clamp(best + (n8 >= 3 ? 0.1 * (n8 - 2) : 0), 0, 1);
    }
  }

  // ---- worn routes ----
  const path = new Uint8Array(n);
  const wornF = new Float32Array(n);
  for (let i = 0; i < n; i++) if (isWalk(i) && (roomIds[i]! < 0 || plan.rooms[roomIds[i]!]?.role === 'passage')) wornF[i] = 0.85;
  const onWallSide = (i: number): number => {
    const x = i % W;
    const y = (i / W) | 0;
    return kindAt(x, y - 1) === CellKind.Wall || kindAt(x + 1, y) === CellKind.Wall || kindAt(x, y + 1) === CellKind.Wall || kindAt(x - 1, y) === CellKind.Wall ? 1 : 0;
  };
  for (const room of plan.rooms) {
    if (room.role === 'passage') continue;
    const { x0, y0, x1, y1 } = room.bounds;
    const bx0 = Math.max(0, x0 - 1);
    const by0 = Math.max(0, y0 - 1);
    const bx1 = Math.min(W - 1, x1 + 1);
    const by1 = Math.min(H - 1, y1 + 1);
    const bw = bx1 - bx0 + 1;
    const bh = by1 - by0 + 1;
    const targets: number[] = [];
    for (let y = by0; y <= by1; y++) {
      for (let x = bx0; x <= bx1; x++) {
        const i = y * W + x;
        if (kinds[i] !== CellKind.Door) continue;
        const touches = (dx: number, dy: number): boolean => kindAt(x + dx, y + dy) !== CellKind.Void && roomIds[(y + dy) * W + x + dx] === room.id && kinds[(y + dy) * W + x + dx] === CellKind.Floor;
        if (touches(1, 0) || touches(-1, 0) || touches(0, 1) || touches(0, -1)) targets.push(i);
      }
    }
    for (const p of [plan.entrance, plan.exit]) if (roomIds[p.y * W + p.x] === room.id) targets.push(p.y * W + p.x);
    if (targets.length === 1) targets.push(room.center.y * W + room.center.x);
    if (targets.length < 2) continue;
    const allowed = (x: number, y: number): boolean => {
      if (x < bx0 || y < by0 || x > bx1 || y > by1) return false;
      const i = y * W + x;
      return kinds[i] === CellKind.Door || (kinds[i] === CellKind.Floor && roomIds[i] === room.id);
    };
    const dist = new Float32Array(bw * bh);
    const prev = new Int32Array(bw * bh);
    for (let a = 0; a < targets.length; a++) {
      for (let b = a + 1; b < targets.length; b++) {
        dist.fill(Infinity);
        prev.fill(-1);
        const sx = targets[a]! % W;
        const sy = (targets[a]! / W) | 0;
        const tx = targets[b]! % W;
        const ty = (targets[b]! / W) | 0;
        const s = (sy - by0) * bw + (sx - bx0);
        dist[s] = 0;
        const queue = [s];
        for (let qi = 0; qi < queue.length; qi++) {
          const cur = queue[qi]!;
          const cx = (cur % bw) + bx0;
          const cy = ((cur / bw) | 0) + by0;
          for (const [dx, dy] of N8) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (!allowed(nx, ny)) continue;
            if (dx !== 0 && dy !== 0 && (!allowed(cx + dx, cy) || !allowed(cx, cy + dy))) continue;
            const ni = ny * W + nx;
            const step = (dx !== 0 && dy !== 0 ? 1.414 : 1) + 0.5 * onWallSide(ni) + 0.3 * hash2(nx, ny, 101);
            const nd = dist[cur]! + step;
            const li = (ny - by0) * bw + (nx - bx0);
            if (nd < dist[li]!) {
              dist[li] = nd;
              prev[li] = cur;
              queue.push(li);
            }
          }
        }
        let c = (ty - by0) * bw + (tx - bx0);
        if (!Number.isFinite(dist[c]!)) continue;
        while (c >= 0) {
          const gx = (c % bw) + bx0;
          const gy = ((c / bw) | 0) + by0;
          path[gy * W + gx] = 1;
          c = prev[c]!;
        }
      }
    }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!isWalk(i)) continue;
      if (path[i]) {
        wornF[i] = Math.max(wornF[i]!, 1);
        continue;
      }
      let o4 = 0;
      let o8 = 0;
      for (const [dx, dy] of N8) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || !path[ny * W + nx]) continue;
        o8 = 1;
        if (dx === 0 || dy === 0) o4 = 1;
      }
      wornF[i] = Math.max(wornF[i]!, o4 ? 0.5 : o8 ? 0.28 : 0);
    }
  }

  // ---- damp ----
  const damp = new Float32Array(n);
  const R = 4;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (kinds[y * W + x] !== CellKind.Water) continue;
      for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R; dx <= R; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const d = Math.hypot(dx, dy);
          if (d > R) continue;
          const v = Math.pow(1 - d / (R + 0.5), 1.5);
          const j = ny * W + nx;
          if (v > damp[j]!) damp[j] = v;
        }
      }
    }
  }
  if (wear.ambientDamp > 0) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const nz = vnoiseAt(x * 0.28 + 3, y * 0.28 + 9, 111);
        const v = clamp((nz - 0.45) / 0.3, 0, 1) * wear.ambientDamp;
        const i = y * W + x;
        if (v > damp[i]!) damp[i] = v;
      }
    }
  }

  // ---- soot ----
  const soot = new Float32Array(n);
  const splat = (px: number, py: number, rad: number, k: number): void => {
    const r = Math.ceil(rad);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = px + dx;
        const ny = py + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const d = Math.hypot(dx, dy);
        if (d > rad) continue;
        const v = (1 - d / rad) * (1 - d / rad) * k;
        const j = ny * W + nx;
        if (v > soot[j]!) soot[j] = v;
      }
    }
  };
  for (const L of plan.lights) splat(L.pos.x, L.pos.y, clamp(L.radius * 0.45, 1.8, 3.5), clamp(0.5 + 0.35 * L.intensity, 0.5, 1));
  for (const p of plan.props) if (SOOT_PROPS.has(p.type)) splat(p.pos.x, p.pos.y, 2.6, 0.9);

  return { w: W, h: H, worn: wornF, edge, damp, soot };
}

/** Bilinear sample of a cell field at a world position (cell centres are the sample points). */
export function sampleField(f: Float32Array, W: number, H: number, wx: number, wz: number): number {
  const u = wx / CELL - 0.5;
  const v = wz / CELL - 0.5;
  const xi = Math.floor(u);
  const yi = Math.floor(v);
  const fx = u - xi;
  const fy = v - yi;
  const at = (x: number, y: number): number => f[clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)]!;
  const a = at(xi, yi);
  const b = at(xi + 1, yi);
  const c = at(xi, yi + 1);
  const d = at(xi + 1, yi + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** How much more or less likely a cell is to crack than the baseline: low on walking routes, high at the edges. */
export function crackMultiplier(f: WearFields, i: number, wear: ResolvedWear): number {
  const worn = clamp(f.worn[i]! * wear.worn, 0, 1);
  const edge = clamp(f.edge[i]! * wear.edge, 0, 1.2);
  return (1 - 0.85 * worn) * (1 + 0.8 * edge);
}

// ---- macro features ---------------------------------------------------------------------------------------------

export interface MacroFeature {
  kind: MacroKind;
  roomId: number;
  /** Main path in cell units (cell (cx, cy) spans [cx, cx+1)). */
  main: [number, number][];
  /** Side paths, each starting on the main path. */
  branches: [number, number][][];
  /** Starting width in world units. */
  width: number;
}

const MACRO_WIDTH: Record<MacroKind, number> = { fissure: 0.075, roots: 0.1, channel: 0.15, vein: 0.07, frost: 0.045, drag: 0.55 };

/** Cells a polyline touches. */
export function pathCells(pts: [number, number][]): Set<number> {
  const s = new Set<number>();
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.2));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      s.add(Math.floor(a[1] + (b[1] - a[1]) * t) * 4096 + Math.floor(a[0] + (b[0] - a[0]) * t));
    }
  }
  return s;
}

export function featureCells(f: MacroFeature): Set<number> {
  const s = pathCells(f.main);
  for (const b of f.branches) for (const c of pathCells(b)) s.add(c);
  return s;
}

/**
 * One macro feature per room that gets one. `blocked(cx, cy)` marks cells it must not cross (carpet, heavy props);
 * door cells and their neighbours are always avoided so thresholds stay clean.
 */
export function planMacros(plan: FloorPlan, wear: ResolvedWear, blocked: (cx: number, cy: number) => boolean): MacroFeature[] {
  const W = plan.width;
  const H = plan.height;
  const out: MacroFeature[] = [];
  const kindEntries = Object.entries(wear.macroKinds).filter(([, v]) => (v ?? 0) > 0) as [MacroKind, number][];
  if (kindEntries.length === 0 || wear.macro <= 0) return out;
  const totalW = kindEntries.reduce((a, [, v]) => a + v, 0);
  const doorNear = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (plan.kinds[i] !== CellKind.Door) continue;
    const x = i % W;
    const y = (i / W) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (x + dx >= 0 && y + dy >= 0 && x + dx < W && y + dy < H) doorNear[(y + dy) * W + x + dx] = 1;
  }
  for (const room of plan.rooms) {
    if (room.role === 'passage') continue;
    const rnd = rngFor(plan.seed, room.id, 7001);
    const pick = rnd();
    let kr = rnd() * totalW;
    let kind = kindEntries[0]![0];
    for (const [k, v] of kindEntries) {
      kr -= v;
      if (kr <= 0) {
        kind = k;
        break;
      }
    }
    if (pick > wear.macro) continue;
    const { x0, y0, x1, y1 } = room.bounds;
    const longSide = Math.max(x1 - x0 + 1, y1 - y0 + 1);
    const cells: number[] = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x;
      if (plan.roomIds[i] === room.id && plan.kinds[i] === CellKind.Floor) cells.push(i);
    }
    if (cells.length < 12) continue;
    /** Elevation the current feature is confined to (a crack never runs over a step or ledge); null while picking a start. */
    let level: number | null = null;
    const ok = (px: number, py: number): boolean => {
      const cx = Math.floor(px);
      const cy = Math.floor(py);
      if (cx < 0 || cy < 0 || cx >= W || cy >= H) return false;
      const i = cy * W + cx;
      return plan.roomIds[i] === room.id && plan.kinds[i] === CellKind.Floor && !doorNear[i] && !blocked(cx, cy) && (level === null || plan.elevation[i] === level);
    };
    const style = {
      fissure: { turn: 0.7, len: [0.6, 1.0], forks: 2 },
      roots: { turn: 1.0, len: [0.35, 0.6], forks: 4 },
      channel: { turn: 0.32, len: [0.8, 1.2], forks: 0 },
      vein: { turn: 0.8, len: [0.55, 0.9], forks: 2 },
      frost: { turn: 0.9, len: [0.4, 0.7], forks: 3 },
      drag: { turn: 0.4, len: [0.45, 0.8], forks: 0 },
    }[kind];
    const walk = (sx: number, sy: number, ang: number, maxLen: number, turn: number): [number, number][] => {
      const pts: [number, number][] = [[sx, sy]];
      let px = sx;
      let py = sy;
      let a = ang;
      const step = 0.4;
      for (let l = 0; l < maxLen; l += step) {
        a += (rnd() - 0.5) * turn * (rnd() < 0.15 ? 2.2 : 1);
        const nx = px + Math.cos(a) * step;
        const ny = py + Math.sin(a) * step;
        const clear = (tx: number, ty: number): boolean => ok(tx, ty) && ok((px + tx) / 2, (py + ty) / 2) && ok(px + (tx - px) * 0.25, py + (ty - py) * 0.25) && ok(px + (tx - px) * 0.75, py + (ty - py) * 0.75);
        if (!clear(nx, ny)) {
          // Try to slide along: a few alternative headings before giving up.
          let found = false;
          for (const da of [0.6, -0.6, 1.2, -1.2]) {
            const tx = px + Math.cos(a + da) * step;
            const ty = py + Math.sin(a + da) * step;
            if (clear(tx, ty)) {
              a += da;
              px = tx;
              py = ty;
              found = true;
              break;
            }
          }
          if (!found) break;
        } else {
          px = nx;
          py = ny;
        }
        pts.push([px, py]);
      }
      return pts;
    };
    let best: [number, number][] = [];
    let bestLevel: number | null = null;
    const cxm = (x0 + x1 + 1) / 2;
    const cym = (y0 + y1 + 1) / 2;
    for (let attempt = 0; attempt < 10 && best.length < 10; attempt++) {
      // Start at a floor cell that touches a wall when the feature creeps in from one (roots, fissure, frost).
      const wallStart = kind === 'roots' || kind === 'fissure' || kind === 'frost' || kind === 'vein';
      let sx = 0;
      let sy = 0;
      let tries = 0;
      level = null;
      do {
        const c = cells[Math.floor(rnd() * cells.length)]!;
        sx = (c % W) + 0.2 + 0.6 * rnd();
        sy = ((c / W) | 0) + 0.2 + 0.6 * rnd();
        tries++;
      } while (tries < 24 && (!ok(sx, sy) || (wallStart && !touchesWall(plan, Math.floor(sx), Math.floor(sy)))));
      if (!ok(sx, sy)) continue;
      level = plan.elevation[Math.floor(sy) * W + Math.floor(sx)]!;
      const toward = Math.atan2(cym - sy, cxm - sx);
      const ang = toward + (rnd() - 0.5) * (kind === 'channel' ? 0.6 : 1.4);
      const maxLen = clamp(longSide * (style.len[0]! + (style.len[1]! - style.len[0]!) * rnd()), 3, 13);
      const pts = walk(sx, sy, ang, maxLen, style.turn);
      if (pts.length > best.length) {
        best = pts;
        bestLevel = level;
      }
    }
    if (best.length < 8) continue;
    level = bestLevel;
    const branches: [number, number][][] = [];
    for (let f = 0; f < style.forks; f++) {
      const at = 2 + Math.floor(rnd() * Math.max(1, best.length - 5));
      const p = best[at]!;
      const prevP = best[Math.max(0, at - 1)]!;
      const base = Math.atan2(p[1] - prevP[1], p[0] - prevP[0]);
      const ang = base + (rnd() < 0.5 ? 1 : -1) * (0.5 + 0.7 * rnd());
      const b = walk(p[0], p[1], ang, best.length * 0.4 * (0.4 + 0.6 * rnd()), style.turn);
      if (b.length >= 3) branches.push(b);
    }
    const feat: MacroFeature = { kind, roomId: room.id, main: best, branches, width: MACRO_WIDTH[kind] };
    // Confined to one level, a walk can end up short: a feature must still span several tiles to be worth drawing.
    if (featureCells(feat).size < 5) continue;
    out.push(feat);
  }
  return out;
}

function touchesWall(plan: FloorPlan, cx: number, cy: number): boolean {
  const W = plan.width;
  const H = plan.height;
  for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
    const x = cx + dx;
    const y = cy + dy;
    if (x < 0 || y < 0 || x >= W || y >= H || plan.kinds[y * W + x] === CellKind.Wall) return true;
  }
  return false;
}

// ---- layouts ----------------------------------------------------------------------------------------------------

/** One layout per room id. Rooms next to a room that already has a layout lean away from repeating it. */
export function pickLayouts(plan: FloorPlan, wear: ResolvedWear): SlabLayout[] {
  const out: SlabLayout[] = [];
  const entries = Object.entries(wear.layouts).filter(([, v]) => (v ?? 0) > 0) as [SlabLayout, number][];
  for (const room of plan.rooms) {
    const bw = room.bounds.x1 - room.bounds.x0 + 1;
    const bh = room.bounds.y1 - room.bounds.y0 + 1;
    const rnd = rngFor(plan.seed, room.id, 7002);
    const used = new Set(room.neighbors.filter((n) => n < room.id).map((n) => out[n]));
    let total = 0;
    const ws = entries.map(([l, v]) => {
      let w = v;
      if (l === 'radial' && (Math.min(bw, bh) < 5 || room.role === 'passage')) w = 0;
      if (l === 'bond' && room.role === 'passage') w *= 2;
      if (used.has(l)) w *= 0.3;
      total += w;
      return w;
    });
    let r = rnd() * total;
    let choice: SlabLayout = entries[0]?.[0] ?? 'plain';
    for (let k = 0; k < entries.length; k++) {
      r -= ws[k]!;
      if (r <= 0) {
        choice = entries[k]![0];
        break;
      }
    }
    out[room.id] = choice;
  }
  return out;
}

export interface Cut {
  px: number;
  pz: number;
  dx: number;
  dz: number;
  /** Pieces on the same side as this point get `mul` applied to their tone (border course). */
  ref?: [number, number];
  mul?: number;
}

const N_SPOKES = 10;
const RING = 3.4;

/**
 * The cut lines that split one tile for a layout (world coordinates). Joints continue across neighbouring tiles where
 * they share an edge point (flags) or a line through the room centre (radial spokes).
 */
export function tileCuts(
  layout: SlabLayout,
  seed: number,
  cx: number,
  cy: number,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  room: { cx: number; cy: number } | undefined,
  wallSides: readonly boolean[],
): Cut[] {
  const cuts: Cut[] = [];
  const tcx = (x0 + x1) / 2;
  const tcz = (z0 + z1) / 2;
  if (layout === 'flag') {
    const h = hash2(cx, cy, seed ^ 0x51);
    if (h < 0.2) return cuts;
    // Edge points are hashed by the edge they sit on, so a joint carries on into the next tile.
    const ex = (ix: number, iy: number): number => x0 + (x1 - x0) * (0.25 + 0.5 * hash2(ix, iy, seed ^ 0x52));
    const ez = (ix: number, iy: number): number => z0 + (z1 - z0) * (0.25 + 0.5 * hash2(ix, iy, seed ^ 0x53));
    if (h < 0.6) {
      const ax = ex(cx, cy);
      const bx = ex(cx, cy + 1);
      cuts.push({ px: ax, pz: z0, dx: bx - ax, dz: z1 - z0 });
    } else {
      const az = ez(cx, cy);
      const bz = ez(cx + 1, cy);
      cuts.push({ px: x0, pz: az, dx: x1 - x0, dz: bz - az });
    }
    if (h > 0.9) {
      const a = hash2(cx, cy, seed ^ 0x54) * Math.PI;
      cuts.push({ px: tcx + (hash2(cx, cy, seed ^ 0x55) - 0.5) * 0.6, pz: tcz, dx: Math.cos(a), dz: Math.sin(a) });
    }
  } else if (layout === 'plates') {
    const a = hash2(cx, cy, seed ^ 0x61) * Math.PI;
    cuts.push({ px: tcx + (hash2(cx, cy, seed ^ 0x62) - 0.5) * 0.6, pz: tcz + (hash2(cx, cy, seed ^ 0x63) - 0.5) * 0.6, dx: Math.cos(a), dz: Math.sin(a) });
    if (hash2(cx, cy, seed ^ 0x64) < 0.7) {
      const b = a + 0.9 + hash2(cx, cy, seed ^ 0x65) * 1.2;
      cuts.push({ px: tcx + (hash2(cx, cy, seed ^ 0x66) - 0.5) * 0.9, pz: tcz + (hash2(cx, cy, seed ^ 0x67) - 0.5) * 0.9, dx: Math.cos(b), dz: Math.sin(b) });
    }
  } else if (layout === 'radial' && room) {
    const rx = (room.cx + 0.5) * CELL;
    const rz = (room.cy + 0.5) * CELL;
    const vx = tcx - rx;
    const vz = tcz - rz;
    const dc = Math.hypot(vx, vz);
    if (dc < 1.2) return cuts;
    const ux = vx / dc;
    const uz = vz / dc;
    const half = (Math.abs(ux) + Math.abs(uz)) * (CELL / 2);
    const ringR = Math.max(RING, Math.round(dc / RING) * RING);
    const s = ringR - dc;
    if (Math.abs(s) < half - 0.12) cuts.push({ px: tcx + ux * s, pz: tcz + uz * s, dx: -uz, dz: ux });
    if (dc > 2.8) {
      const step = (Math.PI * 2) / N_SPOKES;
      const q = Math.round(Math.atan2(vz, vx) / step) * step;
      const sx = Math.cos(q);
      const sz = Math.sin(q);
      const off = Math.abs((tcx - rx) * sz - (tcz - rz) * sx);
      if (off < (Math.abs(sx) + Math.abs(sz)) * (CELL / 2) - 0.12) cuts.push({ px: rx, pz: rz, dx: sx, dz: sz });
    }
  } else if (layout === 'border') {
    const off = 0.62;
    // wallSides: N, E, S, W
    if (wallSides[0]) cuts.push({ px: tcx, pz: z0 + off, dx: 1, dz: 0, ref: [tcx, z0], mul: 0.84 });
    if (wallSides[1]) cuts.push({ px: x1 - off, pz: tcz, dx: 0, dz: 1, ref: [x1, tcz], mul: 0.84 });
    if (wallSides[2]) cuts.push({ px: tcx, pz: z1 - off, dx: 1, dz: 0, ref: [tcx, z1], mul: 0.84 });
    if (wallSides[3]) cuts.push({ px: x0 + off, pz: tcz, dx: 0, dz: 1, ref: [x0, tcz], mul: 0.84 });
  }
  return cuts;
}

export type Pt2 = [number, number];

/** Split a convex polygon by a line; either side may come back empty. */
export function splitPoly(poly: Pt2[], px: number, pz: number, dx: number, dz: number): [Pt2[], Pt2[]] {
  const side = (q: Pt2): number => dx * (q[1] - pz) - dz * (q[0] - px);
  const a: Pt2[] = [];
  const b: Pt2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i]!;
    const nxt = poly[(i + 1) % poly.length]!;
    const sc = side(cur);
    const sn = side(nxt);
    if (sc >= 0) a.push(cur);
    if (sc <= 0) b.push(cur);
    if ((sc > 0 && sn < 0) || (sc < 0 && sn > 0)) {
      const t = sc / (sc - sn);
      const ip: Pt2 = [cur[0] + (nxt[0] - cur[0]) * t, cur[1] + (nxt[1] - cur[1]) * t];
      a.push(ip);
      b.push(ip);
    }
  }
  return [a, b];
}

/** The part of an infinite line inside an axis-aligned rectangle, or null. */
export function chordOf(px: number, pz: number, dx: number, dz: number, x0: number, z0: number, x1: number, z1: number): [Pt2, Pt2] | null {
  let t0 = -1e9;
  let t1 = 1e9;
  const clip = (p: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-9) return p >= lo && p <= hi;
    let a = (lo - p) / d;
    let b = (hi - p) / d;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    return t0 < t1;
  };
  if (!clip(px, dx, x0, x1) || !clip(pz, dz, z0, z1)) return null;
  return [
    [px + dx * t0, pz + dz * t0],
    [px + dx * t1, pz + dz * t1],
  ];
}

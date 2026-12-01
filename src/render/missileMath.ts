import { Quaternion, Vector3 } from 'three';
import { CELL } from './util';

/** Pure maths for weapon projectiles: flight time, arc, orientation along the velocity, and where a miss lands. No allocation per call. */

export type MissileKind =
  | 'arrow' | 'bolt' | 'stone' | 'dagger' | 'axe' | 'javelin' | 'dart'
  | 'arrowShort' | 'arrowCrude' | 'shot' | 'glob' | 'spit' | 'shard' | 'feather' | 'spike' | 'boulder' | 'flame';
export const MISSILE_KINDS: readonly MissileKind[] = [
  'arrow', 'bolt', 'stone', 'dagger', 'axe', 'javelin', 'dart',
  'arrowShort', 'arrowCrude', 'shot', 'glob', 'spit', 'shard', 'feather', 'spike', 'boulder', 'flame',
];

/** Effect shape name to missile kind (`rock` is the sling stone). Null for magic orbs. */
export function missileKindOf(shape: string): MissileKind | null {
  switch (shape) {
    case 'arrow': return 'arrow';
    case 'arrowS': return 'arrowShort';
    case 'arrowG': return 'arrowCrude';
    case 'bolt': return 'bolt';
    case 'rock': return 'stone';
    case 'dagger': return 'dagger';
    case 'axe': return 'axe';
    case 'javelin': return 'javelin';
    case 'dart': return 'dart';
    case 'shot': return 'shot';
    case 'glob': return 'glob';
    case 'spit': return 'spit';
    case 'shard': return 'shard';
    case 'feather': return 'feather';
    case 'spike': return 'spike';
    case 'boulder': return 'boulder';
    case 'flame': return 'flame';
    default: return null;
  }
}

/** Short shots snap in ~0.18 s, long ones take ~0.45 s (distance in world units, 2 per cell). */
export function flightTime(dist: number, kind: MissileKind): number {
  const t = 0.18 + (0.45 - 0.18) * Math.min(1, Math.max(0, (dist - 4) / 20));
  switch (kind) {
    case 'bolt': return t * 0.85;
    case 'shot': return t * 0.6;
    case 'spike': return t * 0.8;
    case 'flame': return t * 0.9;
    case 'glob': return t * 1.15;
    case 'boulder': return t * 1.45;
    default: return t;
  }
}

/** Height of the arc's apex above the straight line: grows with distance, flatter for bolts and darts. */
export function arcApex(dist: number, kind: MissileKind): number {
  const base = Math.min(2.4, 0.12 + dist * 0.11);
  switch (kind) {
    case 'bolt': return base * 0.22;
    case 'shot': return base * 0.08;
    case 'dart': return base * 0.45;
    case 'spike':
    case 'flame': return base * 0.3;
    case 'feather': return base * 0.5;
    case 'spit': return base * 0.7;
    case 'stone': return base * 0.9;
    case 'glob': return base * 0.85;
    case 'dagger':
    case 'axe':
    case 'shard': return base * 0.75;
    case 'boulder': return Math.min(3.2, base * 1.4);
    case 'javelin': return base * 1.05;
    default: return base;
  }
}

/** Position along the parabola from s to e at u in [0,1] (apex above the chord's midpoint). */
export function ballisticPos(out: Vector3, sx: number, sy: number, sz: number, ex: number, ey: number, ez: number, apex: number, u: number): Vector3 {
  return out.set(sx + (ex - sx) * u, sy + (ey - sy) * u + 4 * apex * u * (1 - u), sz + (ez - sz) * u);
}

/** Velocity direction (unnormalised, per unit u) along the same parabola. */
export function ballisticVel(out: Vector3, sx: number, sy: number, sz: number, ex: number, ey: number, ez: number, apex: number, u: number): Vector3 {
  return out.set(ex - sx, ey - sy + 4 * apex * (1 - 2 * u), ez - sz);
}

const _z = new Vector3(0, 0, 1);
/** Orient a body built along +Z so its nose points along `vel`. The nose dips as the arc falls. */
export function orientAlong(out: Quaternion, vx: number, vy: number, vz: number): Quaternion {
  const l = Math.hypot(vx, vy, vz);
  if (l < 1e-6) return out.identity();
  _d.set(vx / l, vy / l, vz / l);
  return out.setFromUnitVectors(_z, _d);
}
const _d = new Vector3();

export interface MissOut {
  x: number;
  z: number;
  /** True when the path ended against a wall (the missile embeds in it); false when it simply ran out of distance (lands in the floor). */
  wall: boolean;
}

/**
 * Where a miss lands: the shot carries on past the target along its line (with a sideways offset) and ends in the floor
 * or against the first solid cell. `side` in [-1, 1] picks the sideways offset, `len` in [0, 1] how far past the target it runs
 * (1 to 4 cells). Never leaves the map (out of bounds counts as solid) and never ends inside a solid cell.
 */
export function missPoint(
  sx: number, sz: number, tx: number, tz: number,
  side: number, len: number,
  solid: (cx: number, cy: number) => boolean, w: number, h: number,
  out: MissOut,
  /** How far past the target the shot may run, in cells: `base + len * span`. */
  base = 1,
  span = 3,
): MissOut {
  let dx = tx - sx;
  let dz = tz - sz;
  const l = Math.hypot(dx, dz) || 1;
  dx /= l;
  dz /= l;
  const extra = (base + Math.min(1, Math.max(0, len)) * span) * CELL;
  const lat = Math.sign(side || 1) * (0.35 + 0.55 * Math.min(1, Math.abs(side))) * CELL;
  // The path bends from the target line to the offset end point.
  const ex = tx + dx * extra - dz * lat;
  const ez = tz + dz * extra + dx * lat;
  const steps = Math.max(2, Math.ceil(Math.hypot(ex - tx, ez - tz) / 0.2));
  let px = tx;
  let pz = tz;
  // Start on an open cell (the target's own); if even that is solid, stay at the target.
  out.wall = false;
  for (let i = 1; i <= steps; i++) {
    const u = i / steps;
    const x = tx + (ex - tx) * u;
    const z = tz + (ez - tz) * u;
    const cx = Math.floor(x / CELL);
    const cy = Math.floor(z / CELL);
    if (cx < 0 || cy < 0 || cx >= w || cy >= h || solid(cx, cy)) {
      out.wall = true;
      break;
    }
    px = x;
    pz = z;
  }
  out.x = px;
  out.z = pz;
  return out;
}

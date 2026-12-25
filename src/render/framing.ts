import { MathUtils, PerspectiveCamera, Vector3 } from 'three';

export interface FramePoint {
  x: number;
  z: number;
  /** Height above the ground to keep in view (a standing figure is about 1.6). */
  y?: number;
}

export interface FrameRequest {
  points: FramePoint[];
  yaw: number;
  pitch: number;
  fov: number;
  aspect: number;
  /** Never zoom in past this (the distance the camera has now): framing only ever backs off. */
  minDist: number;
  maxDist: number;
  /** Clear border, as a fraction of the half-viewport (0.1 = 10 percent of each side's half extent). */
  marginX?: number;
  marginY?: number;
  /** The part of the viewport the HUD leaves clear, in NDC (-1..1, y up). Overrides the margins; the frame is centred in it. */
  box?: { left: number; right: number; top: number; bottom: number };
  /** When the points cannot fit at maxDist: centre between these two (the hero and the nearest hostile). */
  fallback?: { a: FramePoint; b: FramePoint };
}

export interface FrameResult {
  x: number;
  z: number;
  dist: number;
  /** False when the box did not fit even at the largest distance. */
  fits: boolean;
}

const probe = new PerspectiveCamera(40, 1, 0.5, 400);
const v = new Vector3();

function setProbe(req: Omit<FrameRequest, 'points' | 'minDist' | 'maxDist'>, tx: number, tz: number, dist: number): void {
  probe.fov = req.fov;
  probe.aspect = req.aspect;
  probe.updateProjectionMatrix();
  const cp = Math.cos(req.pitch);
  probe.position.set(tx + Math.sin(req.yaw) * cp * dist, Math.sin(req.pitch) * dist, tz + Math.cos(req.yaw) * cp * dist);
  probe.lookAt(tx, 0, tz);
  probe.updateMatrixWorld(true);
}

function boxOf(req: Omit<FrameRequest, 'points' | 'minDist' | 'maxDist'>): { left: number; right: number; top: number; bottom: number } {
  if (req.box) return req.box;
  const mx = req.marginX ?? 0.1;
  const my = req.marginY ?? 0.18;
  return { left: -1 + mx, right: 1 - mx, top: 1 - my, bottom: -1 + my };
}

/** True when every point lands inside the viewport box from a camera orbiting `(tx, tz)` at `dist`. */
export function fitsAt(req: FrameRequest, tx: number, tz: number, dist: number): boolean {
  const b = boxOf(req);
  setProbe(req, tx, tz, dist);
  for (const p of req.points) {
    v.set(p.x, p.y ?? 1, p.z).project(probe);
    if (v.z > 1 || v.z < -1) return false;
    if (v.x < b.left || v.x > b.right || v.y > b.top || v.y < b.bottom) return false;
  }
  return true;
}

/** The target at `dist` that puts `(cx, cz)` in the middle of the clear box (the HUD may cover more of one side). */
export function placeAt(req: Omit<FrameRequest, 'points' | 'minDist' | 'maxDist'>, cx: number, cz: number, dist: number): { x: number; z: number } {
  const b = boxOf(req);
  const bx = (b.left + b.right) / 2;
  const by = (b.top + b.bottom) / 2;
  if (Math.abs(bx) < 1e-6 && Math.abs(by) < 1e-6) return { x: cx, z: cz };
  const t = Math.tan(MathUtils.degToRad(req.fov) / 2);
  const rx = Math.cos(req.yaw);
  const rz = -Math.sin(req.yaw);
  const fx = -Math.sin(req.yaw);
  const fz = -Math.cos(req.yaw);
  const sinP = Math.max(0.3, Math.sin(req.pitch));
  let tx = cx;
  let tz = cz;
  for (let i = 0; i < 4; i++) {
    setProbe(req, tx, tz, dist);
    v.set(cx, 1, cz).project(probe);
    const dx = (v.x - bx) * dist * t * req.aspect;
    const dz = ((v.y - by) * dist * t) / sinP;
    tx += rx * dx + fx * dz;
    tz += rz * dx + fz * dz;
  }
  return { x: tx, z: tz };
}

/**
 * The camera target and distance that frame every point with a margin, for the current view angles and aspect. The target is
 * the middle of the points' box in the view's own axes; the distance is the smallest one in [minDist, maxDist] that fits (found
 * by bisection on the real projection, so perspective and any aspect, phone portrait included, are right). Pure.
 */
export function fitFrame(req: FrameRequest): FrameResult {
  const pts = req.points;
  if (pts.length === 0) return { x: 0, z: 0, dist: req.minDist, fits: true };
  const rx = Math.cos(req.yaw);
  const rz = -Math.sin(req.yaw);
  const fx = -Math.sin(req.yaw);
  const fz = -Math.cos(req.yaw);
  let rMin = Infinity;
  let rMax = -Infinity;
  let fMin = Infinity;
  let fMax = -Infinity;
  for (const p of pts) {
    const r = p.x * rx + p.z * rz;
    const f = p.x * fx + p.z * fz;
    rMin = Math.min(rMin, r);
    rMax = Math.max(rMax, r);
    fMin = Math.min(fMin, f);
    fMax = Math.max(fMax, f);
  }
  const rc = (rMin + rMax) / 2;
  const fc = (fMin + fMax) / 2;
  const cx = rc * rx + fc * fx;
  const cz = rc * rz + fc * fz;
  const lo0 = Math.min(req.minDist, req.maxDist);
  const at = (d: number): { x: number; z: number; ok: boolean } => {
    const t = placeAt(req, cx, cz, d);
    return { ...t, ok: fitsAt(req, t.x, t.z, d) };
  };
  const first = at(lo0);
  if (first.ok) return { x: first.x, z: first.z, dist: lo0, fits: true };
  const last = at(req.maxDist);
  if (!last.ok) {
    const fb = req.fallback;
    if (fb) {
      const m = placeAt(req, (fb.a.x + fb.b.x) / 2, (fb.a.z + fb.b.z) / 2, req.maxDist);
      return { x: m.x, z: m.z, dist: req.maxDist, fits: false };
    }
    return { x: last.x, z: last.z, dist: req.maxDist, fits: false };
  }
  let lo = lo0;
  let hi = req.maxDist;
  let best = last;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    const r = at(mid);
    if (r.ok) {
      hi = mid;
      best = r;
    } else lo = mid;
  }
  return { x: best.x, z: best.z, dist: hi, fits: true };
}

/**
 * The smallest shift of the camera target (at a fixed distance) that brings every point inside the box, or null when the points
 * cannot all fit at this distance (the caller then backs off). `moved` is false when they already fit: no move at all. Pure.
 */
export function minimalPan(req: FrameRequest, tx: number, tz: number, dist: number): { x: number; z: number; moved: boolean } | null {
  if (req.points.length === 0 || fitsAt(req, tx, tz, dist)) return { x: tx, z: tz, moved: false };
  const b = boxOf(req);
  const t = Math.tan(MathUtils.degToRad(req.fov) / 2);
  const rx = Math.cos(req.yaw);
  const rz = -Math.sin(req.yaw);
  const fx = -Math.sin(req.yaw);
  const fz = -Math.cos(req.yaw);
  const sinP = Math.max(0.3, Math.sin(req.pitch));
  /** A place that fits, brought back toward the present view as far as everything still fits (a step can overshoot under perspective). */
  const shortest = (gx: number, gz: number): { x: number; z: number; moved: boolean } => {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (fitsAt(req, tx + (gx - tx) * mid, tz + (gz - tz) * mid, dist)) hi = mid;
      else lo = mid;
    }
    return { x: tx + (gx - tx) * hi, z: tz + (gz - tz) * hi, moved: true };
  };
  /** The steps did not get there (how far apart the points look depends on where they stand on screen): try them in the middle. */
  const centred = (): { x: number; z: number; moved: boolean } | null => {
    const c = fitFrame({ ...req, minDist: dist, maxDist: dist });
    return c.fits ? shortest(c.x, c.z) : null;
  };
  let x = tx;
  let z = tz;
  for (let i = 0; i < 10; i++) {
    setProbe(req, x, z, dist);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of req.points) {
      v.set(p.x, p.y ?? 1, p.z).project(probe);
      if (v.z > 1) return centred();
      minX = Math.min(minX, v.x);
      maxX = Math.max(maxX, v.x);
      minY = Math.min(minY, v.y);
      maxY = Math.max(maxY, v.y);
    }
    if (maxX - minX > b.right - b.left + 1e-6 || maxY - minY > b.top - b.bottom + 1e-6) return centred();
    // Screen shift (NDC) the points need: the least that puts the spread inside the box. Aimed a hair inside it (as far as the spread
    // leaves room), or the steps close in on the edge from outside and never count as in.
    const inX = Math.min(0.01, (b.right - b.left - (maxX - minX)) / 2);
    const inY = Math.min(0.01, (b.top - b.bottom - (maxY - minY)) / 2);
    const sx = minX < b.left ? b.left + inX - minX : maxX > b.right ? b.right - inX - maxX : 0;
    const sy = minY < b.bottom ? b.bottom + inY - minY : maxY > b.top ? b.top - inY - maxY : 0;
    if (sx === 0 && sy === 0) break;
    // The points move by (sx, sy) on screen: the camera target moves the opposite way on the ground.
    const dx = -sx * dist * t * req.aspect;
    const dz = (-sy * dist * t) / sinP;
    x += rx * dx + fx * dz;
    z += rz * dx + fz * dz;
  }
  if (!fitsAt(req, x, z, dist)) return centred();
  return shortest(x, z);
}

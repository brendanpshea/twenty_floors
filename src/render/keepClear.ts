/** Keeping a fight in view when a panel comes up over part of the screen. Pure. */
import { fitFrame, fitsAt, minimalPan } from './framing';
import type { FramePoint, FrameRequest } from './framing';
import type { NdcBox } from './cameraTuning';

/** Shrinking by less than this (NDC) is the HUD breathing, not a panel. */
const SLIGHT = 0.03;

/** Some side of the clear part of the screen has moved in. */
export function boxShrank(a: NdcBox, b: NdcBox): boolean {
  return b.left - a.left > SLIGHT || a.right - b.right > SLIGHT || a.top - b.top > SLIGHT || b.bottom - a.bottom > SLIGHT;
}

export interface ClearView {
  /** The camera as it will be (its desired target and distance). */
  x: number;
  z: number;
  dist: number;
  maxDist: number;
  yaw: number;
  pitch: number;
  fov: number;
  aspect: number;
}

/** A point to keep in view; `spare` ones (the companion) are the first to be let go when they cannot all fit. */
export type KeepPoint = FramePoint & { spare?: boolean };

/**
 * Where the camera goes so that every point that was inside `before` is inside `now`: the least slide, else backing off up to
 * `maxDist`, else the same in `tight` (a little closer to the HUD), then without the spare points. Null when nothing was lost, or when it cannot be done (the edge arrows then point at what is hidden).
 */
export function planKeepClear(points: readonly KeepPoint[], before: NdcBox, now: NdcBox, view: ClearView, tight: NdcBox = now): { x: number; z: number; dist: number } | null {
  const req = (pts: FramePoint[], box: NdcBox): FrameRequest => ({ points: pts, yaw: view.yaw, pitch: view.pitch, fov: view.fov, aspect: view.aspect, minDist: view.dist, maxDist: view.maxDist, box });
  const seen = points.filter((p) => fitsAt(req([p], before), view.x, view.z, view.dist));
  if (seen.length === 0) return null;
  // Head to foot first; when the clear part is too low for that, the heads.
  const whole = (pts: readonly KeepPoint[]): KeepPoint[] => pts.flatMap((p) => [p, { ...p, y: 0.2 }]);
  const must = seen.filter((p) => !p.spare);
  const tries: [KeepPoint[], NdcBox][] = [[whole(seen), now], [whole(seen), tight], [whole(must), tight], [seen, tight], [must, tight]];
  for (const [pts, box] of tries) {
    if (pts.length === 0) continue;
    const pan = minimalPan(req(pts, box), view.x, view.z, view.dist);
    if (pan) return pan.moved ? { x: pan.x, z: pan.z, dist: view.dist } : null;
    const fit = fitFrame(req(pts, box));
    if (fit.fits) return { x: fit.x, z: fit.z, dist: fit.dist };
  }
  return null;
}

/**
 * Every camera number in one place (pure: no three.js scene, no DOM). Tune here; the rest of the camera code reads this table.
 * Distances are the orbit camera's distance from its target in world units (one grid cell is CELL = 2 units).
 */
import { MathUtils } from 'three';
import { fitFrame } from './framing';
import type { FramePoint } from './framing';
import { CELL } from './util';

export const CAMERA_TUNING = {
  // ---- viewport classes (CSS px of the short side of the screen) ----
  /** At or below this the screen is a phone: the closest default. */
  phoneShortSide: 500,
  /** At or above this it is a large tablet or a desktop window: the widest default. In between the two are interpolated. */
  tabletShortSide: 700,

  // ---- default zoom: how much ground the clear part of the screen should show ----
  /** Side, in grid cells, of the square of floor kept inside the clear part of the screen (the part the HUD leaves free). Phones. */
  coverageCellsPhone: 5.5,
  /** Same, large tablet / desktop: the hero's room and its neighbours. */
  coverageCellsLarge: 7.5,
  /** The default distance never goes below this (closer is only for the player's own zoom) or above `defaultMaxDist`. */
  defaultMinDist: 13,
  defaultMaxDist: 36,
  /** Readability floor: never let a world unit be drawn smaller than this many CSS px at the target (models stay readable on a small screen). */
  minPxPerUnit: 21,
  /**
   * Phone readability floor: the least CSS px a floor cell may be drawn at, by the horizontal edge at the target. It fades to nothing
   * as the screen grows from the phone line to the tablet line, so a desktop is never limited.
   */
  minPxPerCellPortrait: 56,
  minPxPerCellLandscape: 48,
  /** On a phone an enemy turn may back the camera off by at most this factor of its current distance (fades out toward tablet size). */
  phoneActionZoomFactor: 1.15,
  /** World text (damage numbers, barks) is drawn at least this many CSS px tall on a phone (fades out toward tablet size). */
  phoneMinTextPx: 13,
  phoneMaxTextBoost: 2.2,

  // ---- the player's own zoom (wheel, pinch, keys) ----
  /** Closest and farthest the player can zoom (the rig's hard clamps; the overview may go farther). */
  zoomMinDist: 8,
  zoomMaxDist: 44,

  // ---- framing an action ----
  /** Clear border kept around framed points, as a fraction of the half view (0.05 = 5 percent), on top of the HUD insets. */
  frameMargin: 0.06,
  /** Margin used to decide "already on screen" (0 = the very edge of the clear area). */
  onScreenMargin: 0,
  /** Height above the ground (world units) of the point kept in view for a standing figure. */
  figureHeight: 1.4,
  /** A walk longer than this many cells that leaves the frame is followed instead of framed. */
  longPathCells: 5,

  // ---- exploring: the hero is followed with a dead zone ----
  /**
   * While exploring, the hero may wander inside the middle of the clear part of the screen without the camera moving. These are the dead
   * zone's half sizes as a fraction of the clear box's half width / half height (0.55 = the middle 55 percent). Past it the camera glides
   * just far enough to keep the hero on the zone's edge, so it follows during the walk, not after it.
   */
  exploreDeadZoneX: 0.55,
  exploreDeadZoneY: 0.5,

  /** The fastest (world units per second) the exploring camera slides over to take in a chest, and back again. Lower is gentler. */
  exploreLookSpeed: 24,
  /** When a fight does not fit the clear area, how far (px) past it, toward the HUD, the opening frame may go. */
  tightFrameSlackPx: 18,
  /** A tip or card that covers part of a fight may back the camera off by at most this factor to show everyone again. */
  keepClearZoomFactor: 1.35,

  // ---- timing ----
  /** The camera arrives in roughly this many milliseconds (the rig eases with an exponential; about 90 percent after this long). */
  settleMs: 300,
  /** The game waits at most this long (ms, before animation-speed scaling) for the camera before an attack plays. */
  waitMaxMs: 400,
} as const;

/** 0 at or below the phone line, 1 at or above the tablet line, linear between. */
export function sizeClass(shortSide: number, t = CAMERA_TUNING): number {
  const span = Math.max(1, t.tabletShortSide - t.phoneShortSide);
  return MathUtils.clamp((shortSide - t.phoneShortSide) / span, 0, 1);
}

/** The side, in cells, of the floor square the default view shows. */
export function coverageCells(shortSide: number, t = CAMERA_TUNING): number {
  return MathUtils.lerp(t.coverageCellsPhone, t.coverageCellsLarge, sizeClass(shortSide, t));
}

/** The most CSS px of the camera's vertical field a world unit covers at distance `dist`: px per world unit at the target. */
export function pxPerUnit(height: number, fov: number, dist: number): number {
  return height / (2 * Math.tan(MathUtils.degToRad(fov) / 2) * Math.max(0.001, dist));
}

/**
 * How far out the camera may go on this viewport and still draw a floor cell at the phone readability floor. A desktop (size class 1)
 * gets the tuning's `zoomMaxDist` back unchanged; phones get less. Pure.
 */
export function zoomOutLimit(width: number, height: number, fov: number, t = CAMERA_TUNING): number {
  const floor = (width >= height ? t.minPxPerCellLandscape : t.minPxPerCellPortrait) * (1 - sizeClass(Math.min(width, height), t));
  if (floor <= 0) return t.zoomMaxDist;
  const d = (height * CELL) / (2 * Math.tan(MathUtils.degToRad(fov) / 2) * floor);
  return MathUtils.clamp(d, t.defaultMinDist, t.zoomMaxDist);
}

/** The farthest an enemy-turn frame may back off from `dist`: unbounded (the rig's limit) on a desktop, a small step on a phone. */
export function actionMaxDist(dist: number, rigMax: number, shortSide: number, t = CAMERA_TUNING): number {
  const sc = sizeClass(shortSide, t);
  if (sc >= 1) return rigMax;
  return Math.max(dist, Math.min(rigMax, dist * MathUtils.lerp(t.phoneActionZoomFactor, rigMax / Math.max(1, dist), sc)));
}

/** How much to enlarge world text so its glyphs are at least the phone minimum on screen (1 = leave it; always 1 on a desktop). */
export function floatTextBoost(fontPx: number, spriteHeightUnits: number, canvasHeightPx: number, pxUnit: number, shortSide: number, t = CAMERA_TUNING): number {
  const minPx = t.phoneMinTextPx * (1 - sizeClass(shortSide, t));
  if (minPx <= 0) return 1;
  const onScreen = (fontPx / canvasHeightPx) * spriteHeightUnits * pxUnit;
  if (onScreen >= minPx || onScreen <= 0) return 1;
  return Math.min(t.phoneMaxTextBoost, minPx / onScreen);
}

export interface DefaultZoomInput {
  /** Canvas size in CSS px. */
  width: number;
  height: number;
  yaw: number;
  pitch: number;
  fov: number;
  /** The clear part of the view in NDC (the HUD leaves the rest covered). Default: the whole view. */
  box?: { left: number; right: number; top: number; bottom: number };
}

/**
 * The default camera distance for a viewport: the smallest distance at which a square of `coverageCells` floor cells (side along the view's axes), centred
 * on the target, fits inside the clear box, held between the tuning's default limits and the readability floor. Pure.
 */
export function defaultDistance(v: DefaultZoomInput, t = CAMERA_TUNING): number {
  const short = Math.min(v.width, v.height);
  const half = (coverageCells(short, t) * CELL) / 2;
  // The square is square in the view's own axes (right and away), so a turned camera shows the same amount of floor.
  const rx = Math.cos(v.yaw);
  const rz = -Math.sin(v.yaw);
  const fx = -Math.sin(v.yaw);
  const fz = -Math.cos(v.yaw);
  const corner = (a: number, b: number): FramePoint => ({ x: (a * rx + b * fx) * half, z: (a * rz + b * fz) * half, y: 0 });
  const corners: FramePoint[] = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
  const aspect = v.width / Math.max(1, v.height);
  const res = fitFrame({
    points: corners,
    yaw: v.yaw,
    pitch: v.pitch,
    fov: v.fov,
    aspect,
    minDist: t.defaultMinDist,
    maxDist: t.defaultMaxDist,
    box: v.box ?? { left: -1, right: 1, top: 1, bottom: -1 },
  });
  // Readability: at distance d a world unit is height / (2 d tan(fov/2)) px tall at the target.
  const readableMax = v.height / (2 * Math.tan(MathUtils.degToRad(v.fov) / 2) * t.minPxPerUnit);
  return MathUtils.clamp(res.dist, t.defaultMinDist, Math.max(t.defaultMinDist, Math.min(t.defaultMaxDist, readableMax, zoomOutLimit(v.width, v.height, v.fov, t))));
}

export interface NdcBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The dead zone inside a clear box (NDC): the same centre, `fx` / `fy` of its half width / height. Pure. */
export function deadZoneBox(box: NdcBox, fx: number = CAMERA_TUNING.exploreDeadZoneX, fy: number = CAMERA_TUNING.exploreDeadZoneY): NdcBox {
  const cx = (box.left + box.right) / 2;
  const cy = (box.top + box.bottom) / 2;
  const hx = ((box.right - box.left) / 2) * fx;
  const hy = ((box.top - box.bottom) / 2) * fy;
  return { left: cx - hx, right: cx + hx, top: cy + hy, bottom: cy - hy };
}

/**
 * Where on screen (NDC) the hero should be brought to, given where it is: null while it is inside the dead zone (the camera stays still),
 * otherwise the nearest point of the dead zone (the camera moves just enough to put the hero there). Pure.
 */
export function deadZoneTarget(p: { x: number; y: number }, box: NdcBox, fx: number = CAMERA_TUNING.exploreDeadZoneX, fy: number = CAMERA_TUNING.exploreDeadZoneY): { x: number; y: number } | null {
  const z = deadZoneBox(box, fx, fy);
  const x = MathUtils.clamp(p.x, z.left, z.right);
  const y = MathUtils.clamp(p.y, z.bottom, z.top);
  return x === p.x && y === p.y ? null : { x, y };
}

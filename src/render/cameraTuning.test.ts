import { describe, expect, it } from 'vitest';
import { MathUtils } from 'three';
import { CAMERA_TUNING, actionMaxDist, coverageCells, defaultDistance, floatTextBoost, pxPerUnit, sizeClass, zoomOutLimit } from './cameraTuning';
import { fitFrame, fitsAt, minimalPan } from './framing';
import type { FrameRequest } from './framing';
import { CELL } from './util';

const yaw = 0.55;
const pitch = MathUtils.degToRad(55);
const fov = 40;

/** The clear box a typical HUD leaves: a phone loses its lower half, a desktop a thin top and bottom band. */
const phoneBox = { left: -1, right: 1, top: 0.78, bottom: -0.05 };
const deskBox = { left: -1, right: 1, top: 0.88, bottom: -0.7 };

/** The floor area (world units squared) visible inside the clear box at the target: a measure of how much the default shows. */
function groundArea(w: number, h: number, box: typeof phoneBox): number {
  const d = defaultDistance({ width: w, height: h, yaw, pitch, fov, box });
  const t = Math.tan(MathUtils.degToRad(fov) / 2);
  const across = ((box.right - box.left) / 2) * d * t * (w / h) * 2;
  const down = (((box.top - box.bottom) / 2) * d * t * 2) / Math.sin(pitch);
  return across * down;
}

describe('default zoom by viewport', () => {
  it('classes the screen by its short side, interpolating between the phone and tablet lines', () => {
    expect(sizeClass(390)).toBe(0);
    expect(sizeClass(500)).toBe(0);
    expect(sizeClass(900)).toBe(1);
    expect(sizeClass(600)).toBeCloseTo(0.5, 5);
    expect(coverageCells(390)).toBe(CAMERA_TUNING.coverageCellsPhone);
    expect(coverageCells(834)).toBe(CAMERA_TUNING.coverageCellsLarge);
    const mid = coverageCells(600);
    expect(mid).toBeGreaterThan(CAMERA_TUNING.coverageCellsPhone);
    expect(mid).toBeLessThan(CAMERA_TUNING.coverageCellsLarge);
  });

  it('a large screen shows far more floor than a phone, and the distance stays within the limits', () => {
    expect(groundArea(1440, 900, deskBox)).toBeGreaterThan(groundArea(390, 844, phoneBox) * 2);
    for (const [w, h, b] of [
      [390, 844, phoneBox],
      [1194, 834, deskBox],
      [1440, 900, deskBox],
      [844, 390, deskBox],
    ] as const) {
      const d = defaultDistance({ width: w, height: h, yaw, pitch, fov, box: b });
      expect(d).toBeGreaterThanOrEqual(CAMERA_TUNING.defaultMinDist);
      expect(d).toBeLessThanOrEqual(CAMERA_TUNING.defaultMaxDist);
    }
  });

  it('the default distance frames the coverage square inside the clear box (phone and desktop)', () => {
    for (const [w, h, b] of [
      [390, 844, phoneBox],
      [1440, 900, deskBox],
    ] as const) {
      const d = defaultDistance({ width: w, height: h, yaw, pitch, fov, box: b });
      const half = (coverageCells(Math.min(w, h)) * CELL) / 2;
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const corner = (a: number, c: number): { x: number; z: number; y: number } => ({ x: (a * rx + c * fx) * half, z: (a * rz + c * fz) * half, y: 0 });
      const req: FrameRequest = {
        points: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)],
        yaw,
        pitch,
        fov,
        aspect: w / h,
        minDist: d,
        maxDist: d,
        box: b,
      };
      // Some target position at this distance holds the whole square (the camera is placed in the middle of the clear box).
      const r = fitFrame({ ...req, minDist: d + 0.3, maxDist: d + 0.3 });
      expect(r.fits).toBe(true);
    }
  });

  it('a short landscape phone is held by the readability floor (models never drawn below minPxPerUnit)', () => {
    const d = defaultDistance({ width: 844, height: 390, yaw, pitch, fov });
    const pxPerUnit = 390 / (2 * d * Math.tan(MathUtils.degToRad(fov) / 2));
    expect(pxPerUnit).toBeGreaterThanOrEqual(CAMERA_TUNING.minPxPerUnit - 0.01);
  });
});

describe('minimalPan', () => {
  const base = (points: { x: number; z: number }[]): FrameRequest => ({
    points,
    yaw,
    pitch,
    fov,
    aspect: 1.6,
    minDist: 22,
    maxDist: 40,
    box: { left: -0.9, right: 0.9, top: 0.8, bottom: -0.6 },
  });

  it('does not move when everything already fits', () => {
    const r = minimalPan(base([{ x: 40, z: 40 }, { x: 44, z: 42 }]), 42, 41, 22);
    expect(r).toEqual({ x: 42, z: 41, moved: false });
  });

  it('slides just far enough to bring a point at the edge inside, without changing zoom', () => {
    const req = base([{ x: 40, z: 40 }, { x: 52, z: 40 }]);
    const r = minimalPan(req, 40, 40, 22)!;
    expect(r).not.toBeNull();
    expect(r.moved).toBe(true);
    expect(fitsAt(req, r.x, r.z, 22)).toBe(true);
    // The least motion: a smaller step in the same direction no longer fits.
    const back = { x: 40 + (r.x - 40) * 0.8, z: 40 + (r.z - 40) * 0.8 };
    expect(fitsAt(req, back.x, back.z, 22)).toBe(false);
  });

  it('gives up (null) when the points cannot fit at this distance, so the caller zooms out', () => {
    expect(minimalPan(base([{ x: 20, z: 20 }, { x: 80, z: 70 }]), 50, 45, 22)).toBeNull();
  });
});

describe('phone readability floor', () => {
  const cellPx = (h: number, d: number): number => pxPerUnit(h, fov, d) * CELL;
  it('desktop and large tablets are unchanged', () => {
    expect(zoomOutLimit(1440, 900, fov)).toBe(CAMERA_TUNING.zoomMaxDist);
    expect(zoomOutLimit(1024, 768, fov)).toBe(CAMERA_TUNING.zoomMaxDist);
    expect(actionMaxDist(20, 44, 900)).toBe(44);
    expect(floatTextBoost(60, 1, 128, 20, 900)).toBe(1);
    // The default distance on a desktop is what it was before the floor existed.
    const off = { ...CAMERA_TUNING, minPxPerCellPortrait: 0, minPxPerCellLandscape: 0 } as unknown as typeof CAMERA_TUNING;
    const v = { width: 1440, height: 900, yaw, pitch, fov, box: deskBox };
    expect(defaultDistance(v)).toBe(defaultDistance(v, off));
  });
  it('a phone never draws a cell below the floor, even at the farthest zoom', () => {
    const p = zoomOutLimit(390, 664, fov);
    expect(cellPx(664, p)).toBeGreaterThanOrEqual(CAMERA_TUNING.minPxPerCellPortrait - 0.01);
    const l = zoomOutLimit(844, 390, fov);
    expect(cellPx(390, l)).toBeGreaterThanOrEqual(CAMERA_TUNING.minPxPerCellLandscape - 0.01);
    expect(p).toBeLessThan(CAMERA_TUNING.zoomMaxDist);
    expect(l).toBeLessThan(p);
  });
  it('the default distance respects the floor on phones', () => {
    const d = defaultDistance({ width: 844, height: 390, yaw, pitch, fov, box: { left: -1, right: 1, top: 0.7, bottom: -0.3 } });
    expect(cellPx(390, d)).toBeGreaterThanOrEqual(CAMERA_TUNING.minPxPerCellLandscape - 0.01);
    const q = defaultDistance({ width: 390, height: 664, yaw, pitch, fov, box: phoneBox });
    expect(cellPx(664, q)).toBeGreaterThanOrEqual(CAMERA_TUNING.minPxPerCellPortrait - 0.01);
  });
  it('the floor fades out between the phone and tablet lines', () => {
    expect(zoomOutLimit(560, 664, fov)).toBeGreaterThan(zoomOutLimit(500, 664, fov));
  });
  it('an enemy turn backs off only a little on a phone', () => {
    expect(actionMaxDist(20, 44, 390)).toBeCloseTo(23, 5);
    expect(actionMaxDist(40, 44, 390)).toBe(44);
    expect(actionMaxDist(30, 28, 390)).toBe(30);
  });
  it('world text is lifted to the minimum size on a phone only', () => {
    const b = floatTextBoost(60, 1, 128, 10, 390);
    expect(b).toBeGreaterThan(1);
    expect(b).toBeLessThanOrEqual(CAMERA_TUNING.phoneMaxTextBoost);
    expect(floatTextBoost(60, 1, 128, 40, 390)).toBe(1);
    expect(floatTextBoost(60, 1, 128, 10, 1000)).toBe(1);
  });
});

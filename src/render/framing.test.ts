import { describe, expect, it } from 'vitest';
import { MathUtils } from 'three';
import { fitFrame, fitsAt, minimalPan } from './framing';
import type { FrameRequest } from './framing';

const base = (aspect: number, points: { x: number; z: number }[]): FrameRequest => ({
  points,
  yaw: 0.55,
  pitch: MathUtils.degToRad(55),
  fov: 40,
  aspect,
  minDist: 14,
  maxDist: 40,
  fallback: { a: points[0]!, b: points[1] ?? points[0]! },
});

describe('fitFrame', () => {
  const near = [
    { x: 40, z: 40 },
    { x: 46, z: 42 },
  ];
  const far = [
    { x: 40, z: 40 },
    { x: 58, z: 52 },
    { x: 44, z: 38 },
  ];

  it('keeps the current distance when everything already fits (never zooms in)', () => {
    const r = fitFrame(base(1.7, near));
    expect(r.fits).toBe(true);
    expect(r.dist).toBeCloseTo(14, 5);
    expect(r.x).toBeCloseTo(43, 5);
    expect(r.z).toBeCloseTo(41, 5);
  });

  it.each([
    ['desktop', 1.78],
    ['square', 1],
    ['phone portrait', 0.46],
  ])('backs off just enough to fit a spread party on %s', (_n, aspect) => {
    const req = base(aspect, far);
    const r = fitFrame(req);
    expect(r.fits).toBe(true);
    expect(r.dist).toBeGreaterThan(14);
    expect(r.dist).toBeLessThanOrEqual(40);
    expect(fitsAt(req, r.x, r.z, r.dist)).toBe(true);
    // Minimal: a little closer does not fit (unless it is the floor of the range).
    expect(fitsAt(req, r.x, r.z, r.dist - 0.3)).toBe(false);
  });

  it('needs more distance on a narrow phone than on a wide screen for the same spread', () => {
    const wide = fitFrame(base(1.78, far)).dist;
    const phone = fitFrame(base(0.46, far)).dist;
    expect(phone).toBeGreaterThan(wide);
  });

  it('falls back to the middle of hero and nearest hostile at the largest distance when the box cannot fit', () => {
    const pts = [
      { x: 10, z: 10 },
      { x: 30, z: 14 },
      { x: 150, z: 120 },
    ];
    const r = fitFrame({ ...base(0.46, pts), fallback: { a: pts[0]!, b: pts[1]! } });
    expect(r.fits).toBe(false);
    expect(r.dist).toBe(40);
    expect(r.x).toBeCloseTo(20, 5);
    expect(r.z).toBeCloseTo(12, 5);
  });

  it('respects a smaller zoom-out limit', () => {
    const r = fitFrame({ ...base(1.78, far), maxDist: 16 });
    expect(r.dist).toBe(16);
    expect(r.fits).toBe(false);
  });
});

describe('minimalPan', () => {
  it('finds a slide whenever the points fit at this distance, and never moves farther than centring them would', () => {
    let s = 7;
    const rnd = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
    let tried = 0;
    for (let i = 0; i < 1500; i++) {
      const points = Array.from({ length: 2 + Math.floor(rnd() * 3) }, () => ({ x: rnd() * 20 - 10, z: rnd() * 20 - 10, y: 1.4 }));
      const req = { points, yaw: 0.55, pitch: 0.96, fov: 40, aspect: rnd() < 0.5 ? 0.46 : 1.78, minDist: 30, maxDist: 30, box: { left: -0.8, right: 0.8, top: 0.62, bottom: -0.35 } };
      const mid = fitFrame(req);
      if (!mid.fits) continue;
      tried++;
      const tx = rnd() * 30 - 15;
      const tz = rnd() * 30 - 15;
      const pan = minimalPan(req, tx, tz, 30);
      expect(pan).not.toBeNull();
      if (!pan) continue;
      expect(fitsAt(req, pan.x, pan.z, 30)).toBe(true);
      expect(Math.hypot(pan.x - tx, pan.z - tz)).toBeLessThan(Math.hypot(mid.x - tx, mid.z - tz) * 1.35 + 0.5);
    }
    expect(tried).toBeGreaterThan(400);
  });
});

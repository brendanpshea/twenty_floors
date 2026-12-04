import { describe, expect, it } from 'vitest';
import { buildPoolContour, contourRibbon, pointInPolygon, poolSpots, type Pt } from './pool';

const SHAPES: Record<string, Pt[]> = {
  single: [{ x: 5, y: 5 }],
  pair: [{ x: 5, y: 5 }, { x: 6, y: 5 }],
  square: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }],
  L: [{ x: 2, y: 2 }, { x: 2, y: 3 }, { x: 2, y: 4 }, { x: 3, y: 4 }],
  T: [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }, { x: 2, y: 2 }],
};

/** Distance from a point to the union of the cell squares (0 inside). */
function outside(cells: Pt[], x: number, y: number): number {
  let best = Infinity;
  for (const c of cells) best = Math.min(best, Math.hypot(Math.max(c.x - x, 0, x - (c.x + 1)), Math.max(c.y - y, 0, y - (c.y + 1))));
  return best;
}

describe('buildPoolContour', () => {
  for (const [name, cells] of Object.entries(SHAPES)) {
    it(`${name}: one closed contour round every cell centre, within the footprint`, () => {
      const c = buildPoolContour(cells, 7);
      expect(c.length).toBeGreaterThan(12);
      // No repeated end point and no gaps: consecutive points (wrapping round) are close.
      for (let i = 0; i < c.length; i++) {
        const a = c[i] as Pt;
        const b = c[(i + 1) % c.length] as Pt;
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.2);
      }
      for (const cell of cells) expect(pointInPolygon(c, cell.x + 0.5, cell.y + 0.5)).toBe(true);
      for (const p of c) expect(outside(cells, p.x, p.y)).toBeLessThan(0.12);
    });
  }

  it('is deterministic and varies with the seed', () => {
    const cells = SHAPES['L'] as Pt[];
    expect(buildPoolContour(cells, 3)).toEqual(buildPoolContour(cells, 3));
    expect(buildPoolContour(cells, 3)).not.toEqual(buildPoolContour(cells, 4));
  });

  it('merges touching cells into one pool (the join is filled, not pinched)', () => {
    const c = buildPoolContour(SHAPES['pair'] as Pt[], 1);
    expect(pointInPolygon(c, 6.0, 5.5)).toBe(true);
    expect(pointInPolygon(c, 6.0, 5.15)).toBe(true);
  });

  it('inset contours sit inside the outer one; spots and ribbons stay inside', () => {
    const cells = SHAPES['T'] as Pt[];
    const outer = buildPoolContour(cells, 2);
    for (const p of buildPoolContour(cells, 2, { inset: 0.15 })) expect(pointInPolygon(outer, p.x, p.y)).toBe(true);
    const spots = poolSpots(cells, 2, 6);
    expect(spots.length).toBeGreaterThan(2);
    for (const s of spots) expect(pointInPolygon(outer, s.x, s.y)).toBe(true);
    const rib = contourRibbon(outer, 0.06);
    for (let i = 1; i < rib.points.length; i += 2) expect(pointInPolygon(outer, (rib.points[i] as Pt).x, (rib.points[i] as Pt).y)).toBe(true);
  });
});

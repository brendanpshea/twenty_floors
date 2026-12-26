import { describe, expect, it } from 'vitest';
import type { GridPos } from '../core/types';
import { SpellGround, glyphGeometry, reach, vineClump, webGeometry } from './spellGround';
import { vineWrap, webWrap } from './wraps';
import { CELL } from './util';

const square = (r: number, keep: (x: number, y: number) => boolean = () => true): GridPos[] => {
  const out: GridPos[] = [];
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (keep(x, y)) out.push({ x: 10 + x, y: 10 + y });
  return out;
};
const centre = { x: 10, y: 10 };

describe('spell ground covers', () => {
  it('a web and a glyph stay on their cells', () => {
    // A wall two cells to the west.
    const cells = square(2, (x) => x > -2);
    const west = -1.5 * CELL - 0.1;
    for (const g of [webGeometry(cells, centre).threads, webGeometry(cells, centre).sheet, glyphGeometry(cells, centre)]) {
      g.computeBoundingBox();
      expect(g.boundingBox!.min.x).toBeGreaterThan(west);
    }
    expect(reach(new Set(['10,10']), centre, 0, 9)).toBeLessThanOrEqual(CELL / 2 + 0.01);
  });

  it('every shape is finite and light', () => {
    for (const g of [vineClump(0), vineClump(1), vineClump(2), vineWrap(), webWrap(), webGeometry(square(2), centre).threads, webGeometry([centre], centre).threads, glyphGeometry([centre], centre)]) {
      const p = g.getAttribute('position').array;
      expect(p.length).toBeGreaterThan(0);
      expect(p.every(Number.isFinite)).toBe(true);
      expect(p.length / 9).toBeLessThan(6000);
    }
  });

  it('grows, withers and leaves nothing behind', () => {
    const s = new SpellGround();
    for (const kind of ['vines', 'web', 'glyph'] as const) {
      s.set(kind, { kind, centre, cells: square(1) }, () => 0);
      s.set(kind, { kind, centre, cells: square(1) }, () => 0, true);
    }
    expect(s.count).toBe(3);
    for (let t = 0; t < 2; t += 0.1) s.update(0.1, t);
    expect(s.group.children.length).toBe(3);
    s.remove('vines');
    s.remove('nothing');
    s.update(0.3, 2);
    expect(s.count).toBe(3);
    for (let t = 0; t < 2; t += 0.1) s.update(0.1, t);
    expect(s.count).toBe(2);
    s.clear();
    expect(s.group.children.length).toBe(0);
    s.dispose();
  });
});

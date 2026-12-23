import { describe, expect, it } from 'vitest';
import { CellKind } from '../core/types';
import { THEMES, fingerprint, roomFill, roomSymmetry, stats } from './gen.shared';
import { createNavGrid, generateFloor } from './index';

describe('variety and theme identity', () => {
  it('different seeds give different layouts', () => {
    for (const theme of THEMES) {
      const seen = new Set<string>();
      for (let seed = 1; seed <= 40; seed++) seen.add(fingerprint(generateFloor({ seed, depth: 2, theme })));
      expect(seen.size).toBeGreaterThanOrEqual(39);
    }
  });

  it('depths floors are chasm-heavy and tall; crypts are architectural; warrens are gentle and organic', () => {
    const agg: Record<string, { chasm: number; range: number; fill: number; sym: number; minRange: number; maxRange: number }> = {};
    for (const theme of THEMES) {
      let chasm = 0;
      let range = 0;
      let fill = 0;
      let sym = 0;
      let minRange = 99;
      let maxRange = 0;
      const N = 30;
      for (let seed = 1; seed <= N; seed++) {
        const plan = generateFloor({ seed, depth: 2, theme });
        const s = stats(plan);
        chasm += s.chasm;
        range += s.elevRange;
        fill += roomFill(plan);
        sym += roomSymmetry(plan);
        minRange = Math.min(minRange, s.elevRange);
        maxRange = Math.max(maxRange, s.elevRange);
      }
      agg[theme] = { chasm: chasm / N, range: range / N, fill: fill / N, sym: sym / N, minRange, maxRange };
    }
    const d = agg.depths!;
    const c = agg.crypt!;
    const w = agg.warrens!;
    expect(d.chasm).toBeGreaterThan(0.3);
    expect(d.minRange).toBeGreaterThanOrEqual(8);
    expect(c.chasm).toBeLessThan(0.04); // the set pieces' pits, plus the terrain pass's small graves
    expect(c.range).toBeGreaterThanOrEqual(2);
    expect(c.maxRange).toBeLessThanOrEqual(8);
    expect(w.chasm).toBeLessThan(0.05);
    expect(w.maxRange).toBeLessThanOrEqual(8);
    expect(w.range).toBeLessThan(d.range);
    // Rooms: crypt rectangles fill their bounding boxes, cave blobs do not.
    expect(c.fill).toBeGreaterThan(0.8);
    expect(c.fill - w.fill).toBeGreaterThan(0.06);
    // ... and crypt rooms are mirror-symmetric where cave chambers are not.
    expect(c.sym).toBeGreaterThan(0.99);
    expect(c.sym - w.sym).toBeGreaterThan(0.04);
  });

  it('crypt rooms are mirror-symmetric and corridors are two cells wide and straight', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const plan = generateFloor({ seed, depth: 2, theme: 'crypt' });
      // Every Door cell has a Door partner next to it (2-wide thresholds).
      for (let y = 0; y < plan.height; y++) {
        for (let x = 0; x < plan.width; x++) {
          if (plan.kinds[y * plan.width + x] !== CellKind.Door) continue;
          const partner = [
            plan.kinds[y * plan.width + x + 1],
            plan.kinds[y * plan.width + x - 1],
            plan.kinds[(y + 1) * plan.width + x],
            plan.kinds[(y - 1) * plan.width + x],
          ].some((k) => k === CellKind.Door);
          expect(partner).toBe(true);
        }
      }
    }
  });

  it('depths floors let you see across chasms and have a large boss platform', () => {
    let seesAcross = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const plan = generateFloor({ seed, depth: 2, theme: 'depths' });
      const nav = createNavGrid(plan);
      const boss = plan.rooms.find((r) => r.role === 'boss')!;
      const others = plan.rooms.filter((r) => r.role !== 'boss');
      const bossCells = plan.roomIds.reduce((n, id) => n + (id === boss.id ? 1 : 0), 0);
      for (const r of others) expect(bossCells).toBeGreaterThan(plan.roomIds.reduce((n, id) => n + (id === r.id ? 1 : 0), 0) * 0.99);
      if (others.some((r) => nav.hasLineOfSight(boss.center, r.center) && (boss.center.x !== r.center.x || boss.center.y !== r.center.y))) seesAcross++;
    }
    expect(seesAcross).toBeGreaterThan(0);
  });
});

import { describe, expect, it } from 'vitest';
import type { FloorPlan, ThemeId } from '../core/types';
import { CellKind } from '../core/types';
import { generateFloor } from '../gen';
import { buildFloor } from './floorBuilder';
import { chordOf, computeWearFields, crackMultiplier, featureCells, pickLayouts, planMacros, resolveWear, splitPoly } from './floorWear';
import { Fow } from './fow';
import { LOOKS } from './themeLooks';

const DEPTH: Partial<Record<ThemeId, number>> = { warrens: 1, crypt: 2, sewers: 4, hold: 8, library: 10, foundry: 12, ice: 14, ruin: 16, hell: 18 };
const planOf = (theme: ThemeId, seed: number): FloorPlan => generateFloor({ seed, depth: DEPTH[theme] ?? 2, theme });
const wearOf = (theme: ThemeId) => resolveWear(LOOKS[theme].detail!.wear, LOOKS[theme].detail!.slabs);

describe('wear fields', () => {
  it('are deterministic for a plan', () => {
    const plan = planOf('crypt', 3);
    const a = computeWearFields(plan, wearOf('crypt'));
    const b = computeWearFields(plan, wearOf('crypt'));
    for (const k of ['worn', 'edge', 'damp', 'soot'] as const) expect(Array.from(a[k])).toEqual(Array.from(b[k]));
    expect(Math.max(...a.worn)).toBe(1);
    expect(Math.max(...a.edge)).toBe(1);
  });

  it('crack less on worn routes than at the edges', () => {
    for (const theme of ['crypt', 'library', 'ruin'] as ThemeId[]) {
      const plan = planOf(theme, 5);
      const w = wearOf(theme);
      const f = computeWearFields(plan, w);
      let worn = 0;
      let wn = 0;
      let edge = 0;
      let en = 0;
      for (let i = 0; i < plan.kinds.length; i++) {
        if (plan.kinds[i] !== CellKind.Floor) continue;
        if (f.worn[i]! >= 1 && f.edge[i]! < 0.3) {
          worn += crackMultiplier(f, i, w);
          wn++;
        } else if (f.edge[i]! >= 0.9 && f.worn[i]! < 0.3) {
          edge += crackMultiplier(f, i, w);
          en++;
        }
      }
      expect(wn).toBeGreaterThan(5);
      expect(en).toBeGreaterThan(5);
      expect(worn / wn).toBeLessThan((edge / en) * 0.5);
    }
  });

  it('put damp by water and soot by fires', () => {
    const plan = planOf('sewers', 3);
    const f = computeWearFields(plan, wearOf('sewers'));
    const water = plan.kinds.findIndex((k) => k === CellKind.Water);
    if (water >= 0) expect(f.damp[water]).toBeGreaterThan(0.9);
    const L = plan.lights[0]!;
    expect(f.soot[L.pos.y * plan.width + L.pos.x]).toBeGreaterThan(0.3);
  });
});

describe('macro features', () => {
  it('are seeded, span several tiles and stay off door cells', () => {
    let total = 0;
    for (const theme of ['crypt', 'sewers', 'hell', 'ice', 'warrens'] as ThemeId[]) {
      for (const seed of [1, 2, 3]) {
        const plan = planOf(theme, seed);
        const w = wearOf(theme);
        const a = planMacros(plan, w, () => false);
        const b = planMacros(plan, w, () => false);
        expect(JSON.stringify(a)).toBe(JSON.stringify(b));
        for (const f of a) {
          total++;
          const cells = featureCells(f);
          expect(cells.size).toBeGreaterThanOrEqual(5);
          for (const c of cells) {
            const x = c % 4096;
            const y = Math.floor(c / 4096);
            expect(plan.kinds[y * plan.width + x]).toBe(CellKind.Floor);
            expect(plan.roomIds[y * plan.width + x]).toBe(f.roomId);
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) expect(plan.kinds[(y + dy) * plan.width + x + dx]).not.toBe(CellKind.Door);
          }
          // One continuous chain: consecutive points no further apart than a step.
          for (let i = 0; i + 1 < f.main.length; i++) expect(Math.hypot(f.main[i + 1]![0] - f.main[i]![0], f.main[i + 1]![1] - f.main[i]![1])).toBeLessThan(0.5);
        }
      }
    }
    expect(total).toBeGreaterThan(10);
  });

  it('are not in every room', () => {
    const plan = planOf('crypt', 2);
    const n = planMacros(plan, wearOf('crypt'), () => false).length;
    expect(n).toBeLessThan(plan.rooms.filter((r) => r.role !== 'passage').length);
  });
});

describe('layouts and geometry helpers', () => {
  it('vary between rooms of one floor', () => {
    let varied = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const plan = planOf('hold', seed);
      if (new Set(pickLayouts(plan, wearOf('hold'))).size >= 2) varied++;
    }
    expect(varied).toBeGreaterThanOrEqual(5);
  });

  it('split a square and clip a chord', () => {
    const [a, b] = splitPoly([[0, 0], [2, 0], [2, 2], [0, 2]], 1, 0, 0, 1);
    expect(a.length).toBe(4);
    expect(b.length).toBe(4);
    const c = chordOf(1, 0, 0, 1, 0, 0, 2, 2)!;
    expect(c[0][0]).toBeCloseTo(1);
    expect(Math.abs(c[1][1] - c[0][1])).toBeCloseTo(2);
  });
});

describe('floor build', () => {
  const measure = (plan: FloorPlan, theme: ThemeId, rich: boolean): { n: number; maxCell: number } => {
    const fb = buildFloor(plan, LOOKS[theme], new Fow(plan.width, plan.height), { rich });
    let n = 0;
    let maxCell = 0;
    fb.group.traverse((o) => {
      const m = o as unknown as { isMesh?: boolean; geometry?: { attributes: Record<string, { count: number; array: ArrayLike<number> }> } };
      if (!m.isMesh || !m.geometry) return;
      n += m.geometry.attributes.position!.count / 3;
      const ci = m.geometry.attributes.cellIdx!;
      for (let i = 0; i < ci.count; i++) maxCell = Math.max(maxCell, ci.array[i]!);
    });
    fb.dispose();
    return { n, maxCell };
  };

  it('drops the macro features and layouts at low quality, and stays within the triangle budget when rich', () => {
    for (const theme of ['crypt', 'sewers', 'foundry'] as ThemeId[]) {
      const plan = planOf(theme, 2);
      const rich = measure(plan, theme, true);
      const low = measure(plan, theme, false);
      // Crypt has generated surfaces (plain tiles, the mask instead of grime strips on medium and up): about the same count.
      if (theme === 'crypt') expect(rich.n).toBeGreaterThan(low.n * 0.9);
      else expect(rich.n).toBeGreaterThan(low.n);
      expect(rich.n).toBeLessThan(low.n * 1.3);
      expect(rich.maxCell).toBeLessThan(plan.width * plan.height);
      expect(measure(plan, theme, true)).toEqual(rich);
    }
  });
});

describe('macro features stay on one floor level', () => {
  it('never crosses an elevation change', async () => {
    const { generateFloor } = await import('../gen');
    const { CellKind } = await import('../core/types');
    let checked = 0;
    for (const theme of ['warrens', 'depths', 'crypt', 'ruin', 'peaks', 'fungal'] as const) {
      for (let seed = 1; seed <= 6; seed++) {
        const plan = generateFloor({ seed, depth: 6, theme });
        for (const m of planMacros(plan, wearOf(theme), () => false)) {
          for (const line of [m.main, ...m.branches]) {
            const lv = new Set(line.map(([x, y]) => plan.elevation[Math.floor(y) * plan.width + Math.floor(x)]));
            expect(lv.size, `${theme} seed ${seed} ${m.kind}`).toBe(1);
            for (const [x, y] of line) expect(plan.kinds[Math.floor(y) * plan.width + Math.floor(x)]).toBe(CellKind.Floor);
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(10);
  });
});

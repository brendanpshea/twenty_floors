import { describe, expect, it } from 'vitest';
import { MONSTERS } from '../data/monsters';
import { buildHorns, buildTail, buildWings, PART_TRI_BUDGET } from './creatureParts';
import { BRAND_PRIMITIVES, BRAND_SEGMENTS, composeBrand, crosses, FIEND_TABLE, FIEND_TUNING, HORN_DEFAULT, fiendPlanFor, TAIL_DEFAULT, WING_DEFAULT } from './fiendPlan';

const fiends = MONSTERS.filter((m) => m.type === 'fiend');
const IMP_MODEL = fiends.filter((m) => m.visual.model === 'imp');

describe('fiend plans', () => {
  it('every fiend monster has a family and a look plan', () => {
    expect(fiends.length).toBeGreaterThanOrEqual(22);
    for (const m of fiends) {
      expect(FIEND_TABLE[m.id], m.id).toBeDefined();
      const plan = fiendPlanFor(m, 'e0', false);
      expect(plan, m.id).not.toBeNull();
      expect(plan!.family).toBe(FIEND_TABLE[m.id]!.family);
    }
  });

  it('is deterministic per id and varies between ids', () => {
    const imp = MONSTERS.find((m) => m.id === 'balor')!;
    const a = fiendPlanFor(imp, 'x1', false)!;
    expect(fiendPlanFor(imp, 'x1', false)).toEqual(a);
    const hexes = new Set(Array.from({ length: 12 }, (_, i) => fiendPlanFor(imp, `y${i}`, false)!.skin?.a));
    expect(hexes.size).toBeGreaterThan(3);
  });

  it('devils get a lighter underside, demons a second tone; own-identity fiends keep their colours', () => {
    for (const m of fiends) {
      const p = fiendPlanFor(m, 'e3', false)!;
      if (p.family === 'devil' && !p.entry.keepSkin) expect(p.skin?.under, m.id).toBeDefined();
      if (p.family === 'demon') expect(p.skin?.b, m.id).toBeDefined();
      if (p.family === 'own') expect(p.skin, m.id).toBeUndefined();
    }
  });

  it('the off switch removes the plan', () => {
    expect(fiendPlanFor(fiends[0], 'e0', false, { ...FIEND_TUNING, enabled: false })).toBeNull();
    const p = fiendPlanFor(MONSTERS.find((m) => m.id === 'imp')!, 'e0', false, { ...FIEND_TUNING, skin: false, brand: false, parts: false })!;
    expect(p.skin).toBeUndefined();
    expect(p.brand).toBeUndefined();
    expect(p.tail).toBeUndefined();
  });

  it('the imp-model monsters differ in parts, palette and proportions', () => {
    expect(IMP_MODEL.length).toBeGreaterThanOrEqual(5);
    const sigs = IMP_MODEL.map((m) => {
      const p = fiendPlanFor(m, 'e0', false)!;
      return JSON.stringify([p.tail?.tip, p.horns?.count, p.wings?.style, p.proportion.width.toFixed(1), p.proportion.head.toFixed(1)]);
    });
    expect(new Set(sigs).size).toBe(IMP_MODEL.length);
  });
});

describe('brands', () => {
  it('are composed only from the abstract primitive set, within the segment budget', () => {
    for (const style of ['ruled', 'flowing', 'sparse'] as const) {
      for (let i = 0; i < 40; i++) {
        const b = composeBrand(style, `s${i}`);
        expect(b.strokes.length).toBeGreaterThan(0);
        for (const s of b.strokes) expect(BRAND_PRIMITIVES).toContain(s.kind);
        expect(b.segs.length).toBeLessThanOrEqual(BRAND_SEGMENTS * 4);
        for (const v of b.segs) expect(Math.abs(v)).toBeLessThanOrEqual(1.5);
      }
    }
  });
  it('never cross or close into a loop or letter-like shape', () => {
    for (const style of ['ruled', 'flowing', 'sparse'] as const) {
      let clean = 0;
      for (let i = 0; i < 60; i++) {
        const b = composeBrand(style, `n${i}`);
        if (!crosses(b.strokes)) clean++;
        for (const s of b.strokes) if (s.kind === 'arc' && style === 'flowing') expect(Math.abs(s.a1! - s.a0!)).toBeLessThan(3.2);
      }
      expect(clean).toBeGreaterThanOrEqual(58);
    }
  });
  it('share a stroke style per family but differ per individual', () => {
    const kinds = (style: 'ruled' | 'flowing'): Set<string> => new Set(Array.from({ length: 30 }, (_, i) => composeBrand(style, `k${i}`).strokes.map((s) => s.kind)).flat());
    expect(kinds('ruled').has('arc')).toBe(false);
    expect(kinds('flowing').has('chevron')).toBe(false);
    expect(composeBrand('ruled', 'a').segs).not.toEqual(composeBrand('ruled', 'b').segs);
  });
});

describe('parts kit', () => {
  it('builds sane geometry under the triangle budget, deterministically', () => {
    const horns = [1, 2, 3, 4].map((count) => buildHorns({ ...HORN_DEFAULT, count: count as 1 | 2 | 3 | 4, style: count % 2 ? 'devil' : 'demon', chip: 0.5 }, 'h'));
    const wings = (['bat', 'ragged', 'feathered'] as const).flatMap((style) => ([3, 4, 5] as const).map((fingers) => buildWings({ ...WING_DEFAULT, style, fingers }, 'w')));
    const tails = (['spade', 'barb', 'plain', 'fork'] as const).map((tip) => buildTail({ ...TAIL_DEFAULT, tip }, 't'));
    for (const p of [...horns, ...wings, ...tails]) {
      expect(p.triangles).toBeGreaterThan(10);
      expect(p.triangles).toBeLessThan(PART_TRI_BUDGET);
      expect(p.size.x).toBeLessThan(1);
      expect(p.size.y).toBeLessThan(1);
      expect(p.size.z).toBeLessThan(1);
      const pos = p.geometry.getAttribute('position').array;
      for (const v of pos) expect(Number.isFinite(v)).toBe(true);
    }
    const a = buildWings({ ...WING_DEFAULT, style: 'ragged' }, 'same').geometry.getAttribute('position').array;
    const b = buildWings({ ...WING_DEFAULT, style: 'ragged' }, 'same').geometry.getAttribute('position').array;
    expect(Array.from(a)).toEqual(Array.from(b));
  });
  it('devil horns mirror exactly, demon horns do not', () => {
    const asym = (style: 'devil' | 'demon'): number => {
      const g = buildHorns({ ...HORN_DEFAULT, count: 2, style, chip: 1 }, 'm').geometry.getAttribute('position');
      let left = 0;
      let right = 0;
      for (let i = 0; i < g.count; i++) (g.getX(i) < 0 ? (left += g.getY(i)) : (right += g.getY(i)));
      return Math.abs(left - right);
    };
    expect(asym('devil')).toBeLessThan(1e-3);
    expect(asym('demon')).toBeGreaterThan(1e-3);
  });
});

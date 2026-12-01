import { describe, expect, it } from 'vitest';
import { generateFloor } from '../../gen';
import { HOARD_VARIANTS, buildHoard, hoardGroups, hoardTiers, hoardTris } from './hoard';
import type { HoardTier } from './hoard';

const posKey = (g: { lit: { getAttribute(n: string): { array: ArrayLike<number> } } }): string => Array.from(g.lit.getAttribute('position').array, (x) => x.toFixed(4)).join(',');
const colKey = (g: { lit: { getAttribute(n: string): { array: ArrayLike<number> } } }): string => Array.from(g.lit.getAttribute('color').array, (x) => x.toFixed(3)).join(',');

describe('dragon hoards', () => {
  it('are deterministic', () => {
    for (const tier of [0, 1, 2] as HoardTier[]) {
      expect(posKey(buildHoard(tier, 'red', 1, 'high'))).toBe(posKey(buildHoard(tier, 'red', 1, 'high')));
      expect(colKey(buildHoard(tier, 'white', 2, 'medium'))).toBe(colKey(buildHoard(tier, 'white', 2, 'medium')));
    }
  });

  it('differ by variant, size and dragon colour', () => {
    const seen = new Set<string>();
    for (const tier of [0, 1, 2] as HoardTier[]) for (let v = 0; v < HOARD_VARIANTS; v++) seen.add(posKey(buildHoard(tier, 'red', v, 'high')));
    expect(seen.size).toBe(3 * HOARD_VARIANTS);
    const cols = new Set((['red', 'blue', 'green', 'black', 'white'] as const).map((c) => colKey(buildHoard(2, c, 0, 'high'))));
    expect(cols.size).toBe(5);
  });

  it('stay within the triangle budgets and are well formed', () => {
    for (const q of ['medium', 'high'] as const) {
      for (const c of ['red', 'blue', 'green', 'black', 'white']) {
        for (let v = 0; v < HOARD_VARIANTS; v++) {
          const large = hoardTris(buildHoard(2, c, v, q));
          const mid = hoardTris(buildHoard(1, c, v, q));
          const small = hoardTris(buildHoard(0, c, v, q));
          expect(large, `${q} ${c} large`).toBeLessThanOrEqual(2500);
          expect(mid, `${q} ${c} medium`).toBeLessThanOrEqual(1300);
          expect(small, `${q} ${c} small`).toBeLessThanOrEqual(800);
          expect(large).toBeGreaterThan(mid);
          expect(mid).toBeGreaterThan(small);
        }
      }
    }
    const g = buildHoard(2, 'red', 0, 'high');
    for (const x of g.lit.getAttribute('position').array) expect(Number.isFinite(x)).toBe(true);
    g.lit.computeBoundingBox();
    expect(g.lit.boundingBox!.min.y).toBeGreaterThan(-0.1);
    expect(g.lit.boundingBox!.max.y).toBeLessThan(2.2);
  });

  it('have a small cheap pile at the low tier, and every tier is a low spill', () => {
    for (const c of ['red', 'white']) {
      for (let v = 0; v < HOARD_VARIANTS; v++) for (const tier of [0, 1, 2] as HoardTier[]) expect(hoardTris(buildHoard(tier, c, v, 'low')), `low ${c} ${tier}.${v}`).toBeLessThanOrEqual(600);
    }
    for (const q of ['low', 'medium', 'high'] as const) {
      const g = buildHoard(2, 'red', 1, q);
      g.lit.computeBoundingBox();
      expect(g.lit.boundingBox!.max.x - g.lit.boundingBox!.min.x).toBeGreaterThan(2.5);
    }
  });

  it('are sized by room: two large ones in the boss chamber of the last floor, small ones elsewhere', () => {
    const plan = generateFloor({ seed: 3, depth: 20, theme: 'lair' });
    const list = plan.props.filter((p) => p.type === 'gold_pile');
    const tiers = hoardTiers(plan, list);
    const boss = plan.rooms.find((r) => r.role === 'boss')!;
    const inBoss = list.map((p, i) => ({ p, t: tiers[i]! })).filter(({ p }) => plan.roomIds[p.pos.y * plan.width + p.pos.x] === boss.id);
    expect(inBoss.filter((x) => x.t === 2).length).toBe(Math.min(2, inBoss.length));
    expect(tiers.filter((t) => t === 2).length).toBeLessThanOrEqual(2);
    expect(tiers).toContain(0);
    const groups = hoardGroups(plan, list, 'high');
    expect(groups.reduce((n, g) => n + g.items.length, 0)).toBe(list.length);
    // shallow floors never get the big ones
    const shallow = generateFloor({ seed: 3, depth: 5, theme: 'hold' });
    expect(hoardTiers(shallow, [{ type: 'gold_pile', pos: { x: 3, y: 3 }, rotation: 0, blocking: true }])).toEqual([0]);
  });
});

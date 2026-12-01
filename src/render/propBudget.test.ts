import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import type { ThemeId } from '../core/types';
import { PROP_TYPES, buildPropGeo } from './props';
import { LOOKS } from './themeLooks';

const tris = (g: BufferGeometry | null): number => (g ? (g.index ? g.index.count : g.getAttribute('position').count) / 3 : 0);

/** Triangle budget per code-built prop (lit + glow parts) on one instance; types not listed get DEFAULT_BUDGET. */
const DEFAULT_BUDGET = 700;
const BUDGET: Record<string, number> = {
  // dozens of these per floor: keep them cheap
  rubble: 260, crystal: 400, chain: 340, torch: 160, bones: 240, mushrooms: 450, cobweb: 260, candles: 520, sack: 200, pot: 240, gold_pile: 1050,
  // one per floor / big set pieces
  lm_obelisk: 900, lm_mushroom_tree: 1500, lm_ice_spire: 1500, bookshelf: 1500, forge: 1200, dragon_bones: 1300, gnarled_tree: 1500, giant_mushroom: 800,
};

describe('code-built prop triangle budgets', () => {
  for (const type of PROP_TYPES) {
    it(`${type} stays under its budget in every theme`, () => {
      const budget = BUDGET[type] ?? (type.startsWith('lm_') ? 1500 : DEFAULT_BUDGET);
      for (const theme of Object.keys(LOOKS) as ThemeId[]) {
        const g = buildPropGeo(type, LOOKS[theme]);
        const n = tris(g.lit) + tris(g.glow);
        expect(n, `${type} in ${theme}`).toBeLessThanOrEqual(budget);
        g.lit?.dispose();
        g.glow?.dispose();
      }
    });
  }
});

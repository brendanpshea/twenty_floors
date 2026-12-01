import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import type { ThemeId } from '../../core/types';
import { LOOKS } from '../themeLooks';
import { buildGiantMushroom } from './giant_mushroom';
import { buildMushrooms } from './mushrooms';
import { buildIceSpike } from './ice_spike';
import { THEME_BUILDERS, THEME_VARIANTS } from './index';
import { variantCount } from '../props';

const sig = (g: BufferGeometry | null): string => {
  if (!g) return '-';
  const p = g.getAttribute('position').array as Float32Array;
  const c = g.getAttribute('color').array as Float32Array;
  let h = 0;
  for (let i = 0; i < p.length; i++) h = (Math.imul(h, 31) + Math.round(p[i]! * 1e4)) | 0;
  for (let i = 0; i < c.length; i++) h = (Math.imul(h, 31) + Math.round(c[i]! * 1e4)) | 0;
  return `${p.length}:${h}`;
};

describe('theme prop builders are deterministic', () => {
  const themes: ThemeId[] = ['crypt', 'fungal', 'ice', 'hell'];
  for (const [type, build] of Object.entries(THEME_BUILDERS)) {
    it(`${type} builds identical geometry on every call`, () => {
      for (const t of themes) {
        const a = build(LOOKS[t]);
        const b = build(LOOKS[t]);
        expect(sig(a.lit), `${type} lit in ${t}`).toBe(sig(b.lit));
        expect(sig(a.glow), `${type} glow in ${t}`).toBe(sig(b.glow));
        expect(a.lit !== null || a.glow !== null).toBe(true);
        for (const g of [a.lit, a.glow, b.lit, b.glow]) {
          if (!g) continue;
          const p = g.getAttribute('position').array as Float32Array;
          expect(p.every((v) => Number.isFinite(v))).toBe(true);
          g.dispose();
        }
      }
    });
  }

  it('seeded natural props vary with the seed', () => {
    const look = LOOKS.fungal;
    expect(sig(buildMushrooms(look, 1).glow)).not.toBe(sig(buildMushrooms(look, 2).glow));
    expect(sig(buildGiantMushroom(look, 1).glow)).not.toBe(sig(buildGiantMushroom(look, 2).glow));
    expect(sig(buildIceSpike(look, 1).lit)).not.toBe(sig(buildIceSpike(look, 2).lit));
  });
});

const tris = (g: BufferGeometry | null): number => (g ? (g.index ? g.index.count : g.getAttribute('position').count) / 3 : 0);

/** Per-variant triangle budget (lit + glow); the default is the common-prop budget of 700. */
const VARIANT_BUDGET: Record<string, number> = { giant_mushroom: 800, mushrooms: 450, dummy: 750, fallen_column: 850 };

describe('theme prop variants', () => {
  for (const [type, vp] of Object.entries(THEME_VARIANTS)) {
    it(`${type}: ${vp.variants} deterministic, distinct variants within budget in every theme`, () => {
      expect(vp.variants).toBeGreaterThanOrEqual(3);
      expect(vp.variants).toBeLessThanOrEqual(4);
      const budget = VARIANT_BUDGET[type] ?? 700;
      for (const t of Object.keys(LOOKS) as ThemeId[]) {
        const sigs = new Set<string>();
        for (let v = 0; v < vp.variants; v++) {
          const a = vp.build(LOOKS[t], v), b = vp.build(LOOKS[t], v);
          expect(sig(a.lit)).toBe(sig(b.lit));
          expect(sig(a.glow)).toBe(sig(b.glow));
          expect(tris(a.lit) + tris(a.glow), `${type}#${v} in ${t}`).toBeLessThanOrEqual(budget);
          sigs.add(sig(a.lit) + sig(a.glow));
          for (const g of [a.lit, a.glow, b.lit, b.glow]) g?.dispose();
        }
        expect(sigs.size, `${type} variants distinct in ${t}`).toBe(vp.variants);
      }
    });
    it(`${type}: variant 0 is the default build, low tier builds at most 2`, () => {
      const a = vp.build(LOOKS.crypt, 0), b = THEME_BUILDERS[type]!(LOOKS.crypt);
      expect(sig(a.lit)).toBe(sig(b.lit));
      expect(variantCount(type, 'low')).toBeLessThanOrEqual(2);
      expect(variantCount(type, 'high')).toBe(vp.variants);
    });
  }
});

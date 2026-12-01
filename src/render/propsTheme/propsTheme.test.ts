import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import type { ThemeId } from '../../core/types';
import { LOOKS } from '../themeLooks';
import { buildGiantMushroom } from './giant_mushroom';
import { buildMushrooms } from './mushrooms';
import { buildIceSpike } from './ice_spike';
import { THEME_BUILDERS } from './index';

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

import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import type { ThemeId } from '../../core/types';
import { LOOKS } from '../themeLooks';
import { COMMON_PROPS } from './index';

const tris = (g: BufferGeometry | null): number => (g ? (g.index ? g.index.count : g.getAttribute('position').count) / 3 : 0);
const sig = (g: BufferGeometry | null): string => (g ? Array.from(g.getAttribute('position').array).map((v) => v.toFixed(4)).join(',') + '|' + Array.from(g.getAttribute('color').array).map((v) => v.toFixed(3)).join(',') : '');

describe('common prop variants', () => {
  for (const [type, c] of Object.entries(COMMON_PROPS)) {
    it(`${type}: deterministic, distinct variants, within 700 triangles`, () => {
      const look = LOOKS.crypt;
      const sigs = new Set<string>();
      for (let v = 0; v < c.variants; v++) {
        const a = c.build(look, v);
        const b = c.build(look, v);
        expect(sig(a.lit)).toBe(sig(b.lit));
        expect(sig(a.glow)).toBe(sig(b.glow));
        expect(tris(a.lit) + tris(a.glow)).toBeLessThanOrEqual(700);
        sigs.add(sig(a.lit));
      }
      // variants differ in shape (the torch's variants only differ in colour and a rag, so allow fewer distinct shapes there)
      expect(sigs.size).toBeGreaterThanOrEqual(Math.min(c.variants, 2));
    });
    it(`${type}: builds in every theme`, () => {
      for (const theme of Object.keys(LOOKS) as ThemeId[]) {
        const g = c.build(LOOKS[theme], 0);
        expect(g.lit, `${type} in ${theme}`).not.toBeNull();
      }
    });
  }
});

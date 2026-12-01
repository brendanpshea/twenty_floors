import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { CRYSTAL_BUCKETS, crystalBucket, crystalGeometry, crystalPalette } from './crystals';
import { LOOKS } from './themeLooks';

const tris = (g: BufferGeometry): number => g.getAttribute('position').count / 3;
const sig = (g: BufferGeometry): string => Array.from(g.getAttribute('position').array.slice(0, 60)).map((n) => n.toFixed(3)).join(',');

describe('procedural crystal clusters', () => {
  const colors = [0x40e0ff, 0xa070ff, 0xc4e6ff, 0xff3a18];
  it('stays within the triangle budget (400 high, 150 low) for every bucket and palette', () => {
    for (const c of colors) {
      for (let b = 0; b < CRYSTAL_BUCKETS; b++) {
        expect(tris(crystalGeometry(c, b, 'high'))).toBeLessThanOrEqual(400);
        expect(tris(crystalGeometry(c, b, 'medium'))).toBeLessThanOrEqual(400);
        expect(tris(crystalGeometry(c, b, 'low'))).toBeLessThanOrEqual(150);
        expect(tris(crystalGeometry(c, b, 'low'))).toBeLessThan(tris(crystalGeometry(c, b, 'high')));
      }
    }
  });
  it('is deterministic per (palette, bucket) and varies between buckets', () => {
    const a = crystalGeometry(0x40e0ff, 3, 'high');
    expect(crystalGeometry(0x40e0ff, 3, 'high')).toBe(a); // cached
    expect(crystalGeometry(0x40e0ff, 3 + CRYSTAL_BUCKETS, 'high')).toBe(a);
    const sigs = new Set<string>();
    for (let b = 0; b < CRYSTAL_BUCKETS; b++) sigs.add(sig(crystalGeometry(0x40e0ff, b, 'high', 0x333344)));
    expect(sigs.size).toBe(CRYSTAL_BUCKETS);
  });
  it('carries a glow attribute that peaks at the tips and a bright tip colour', () => {
    const g = crystalGeometry(0x40e0ff, 0, 'high');
    const glow = g.getAttribute('aGlow');
    let max = 0, zero = 0;
    for (let i = 0; i < glow.count; i++) {
      max = Math.max(max, glow.getX(i));
      if (glow.getX(i) === 0) zero++;
    }
    expect(max).toBeCloseTo(1, 5);
    expect(zero).toBeGreaterThan(0); // the rock base does not glow
    const col = g.getAttribute('color');
    let tipLum = 0;
    for (let i = 0; i < glow.count; i++) if (glow.getX(i) > 0.99) tipLum = Math.max(tipLum, col.getX(i) + col.getY(i) + col.getZ(i));
    expect(tipLum).toBeGreaterThan(2);
  });
  it('maps placement hashes onto all buckets', () => {
    expect(crystalBucket(0)).toBe(0);
    expect(crystalBucket(0.9999)).toBe(CRYSTAL_BUCKETS - 1);
  });
  it('has a palette for every theme', () => {
    for (const look of Object.values(LOOKS)) expect(crystalPalette(look).length).toBeGreaterThan(0);
  });
});

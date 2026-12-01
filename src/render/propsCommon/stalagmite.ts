import type { BufferGeometry } from 'three';
import { GeoBuilder } from '../gb';
import type { ThemeLook } from '../themeLooks';
import { blob, mergeGeos, mixHex, noise3, rng, tube } from '../procgeo';
import { palette } from './shared';
import type { CommonGeo } from './shared';

/**
 * Stalagmite cluster: tapered, wandering tubes with per-ring radius noise, horizontal strata stripes (alternating stone tones),
 * a wet bluish highlight near each tip, a fused twin at the base on some variants, and a dark wet drip spot on the floor.
 * 2 or 3 spires of different heights. ~300 triangles.
 */
export function stalagmite(look: ThemeLook, variant: number): CommonGeo {
  const p = palette(look);
  const r = rng(2203 + variant * 1291);
  const wet = mixHex(p.stone, 0xcfe0ff, 0.6);
  const parts: BufferGeometry[] = [];
  const spire = (x: number, z: number, h: number, rad: number, seed: number, seg: number): void => {
    const bands = 6 + Math.floor(r() * 3);
    const off = r() * 5;
    parts.push(
      tube(x, z, h, (t) => rad * (0.1 + 0.9 * Math.pow(1 - t, 0.85)) * (1 + 0.12 * Math.sin(t * 11 + seed)), seed, {
        segments: seg,
        rings: 7,
        wander: 0.1,
        rough: 0.2,
        colorAt: (t) => {
          const stripe = Math.floor(t * bands + off + noise3(t * 4, seed, 0, seed) * 0.8) % 2 === 0;
          const c = stripe ? p.stone : mixHex(p.stone, p.stoneDark, 0.55);
          return t > 0.72 ? mixHex(c, wet, Math.min(0.85, (t - 0.72) * 3.4)) : c;
        },
        lumAt: (t) => 0.9 + 0.35 * t,
      }),
    );
  };
  const n = variant % 4 === 0 ? 2 : 3;
  spire(0, 0, 1.75 + r() * 0.35, 0.43, 11 + variant, 7);
  spire(0.52, 0.22, 0.95 + r() * 0.3, 0.3, 23 + variant, 6);
  if (n === 3) spire(-0.42, -0.24, 0.55 + r() * 0.25, 0.24, 37 + variant, 6);
  if (variant % 2 === 1) spire(0.18, 0.1, 1.05, 0.3, 51 + variant, 6); // twin fused at the base
  parts.push(blob(0.5, mixHex(p.stone, p.stoneDark, 0.5), 5 + variant, { y: 0.0, sy: 0.22, sx: 1.2, amp: 0.25, floor: -0.2, under: 0.7 }));
  const g = new GeoBuilder();
  // wet spot on the floor where the water drips
  g.cyl(0.34, 0.38, 0.012, 9, mixHex(p.stoneDark, 0x30405a, 0.5), { x: -0.55, z: 0.5, y: 0.006, sx: 1.2, shade: 0.9 });
  g.ico(0.04, 0, wet, { x: -0.55, z: 0.5, y: 0.03, sy: 0.7, shade: 1.3 });
  parts.push(g.build() as BufferGeometry);
  return { lit: mergeGeos(parts), glow: null };
}

import { Soup, rng } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';
import { addMushroom } from './mushroomParts';
import type { CapKind } from './mushroomParts';

/**
 * Cluster of glowing mushrooms growing from a shared root: stalks start close together and lean outward, sizes fall off
 * with distance from the biggest, and the cap shape varies (domed, flattened, funnel). Pure function of `seed`; ~370 triangles.
 */
export function buildMushrooms(_look: ThemeLook, seed = 5): PG {
  const r = rng(seed);
  const lit = new Soup();
  const glow = new Soup(true);
  const kinds: CapKind[] = ['dome', 'flat', 'dome', 'funnel', 'dome', 'flat', 'dome'];
  const N = 4;
  for (let i = 0; i < N; i++) {
    const fall = Math.pow(0.8, i);
    const ang = i === 0 ? 0 : (i / (N - 1)) * Math.PI * 2 + r() * 0.6;
    const rad = i === 0 ? 0 : 0.14 + 0.09 * i;
    addMushroom(lit, glow, {
      x: Math.cos(ang) * rad * 0.6, z: Math.sin(ang) * rad * 0.6, h: (0.82 * fall + 0.1) * (0.85 + 0.3 * r()), R: (0.3 * fall + 0.07) * (0.9 + 0.2 * r()),
      kind: kinds[i]!, seed: seed * 10 + i, lean: i === 0 ? 0.06 : 0.45, dir: ang, spots: i % 2 === 0 ? 2 : 1, stalkSeg: 4, capSeg: 6,
    });
  }
  for (let i = 0; i < 1; i++) {
    const a = 1.1 + i * 3.3 + r();
    addMushroom(lit, glow, { x: Math.cos(a) * 0.62, z: Math.sin(a) * 0.62, h: 0.14 + 0.06 * r(), R: 0.09, kind: 'dome', seed: seed * 100 + i, lean: 0.3, dir: a, stalkSeg: 3, capSeg: 5 });
  }
  return { lit: lit.geo(), glow: glow.geo(), glowKind: 'steady' };
}

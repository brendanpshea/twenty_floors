import { Soup, rng } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';
import { addMushroom } from './mushroomParts';

/**
 * Tall glowing mushroom (~2.6 tall): a curved, swollen-footed stalk with a hanging skirt ring, a broad domed cap with dark
 * gills under the rim and a dozen raised spots, and a few small ones sprouting at its foot. Pure function of `seed`.
 */
export function buildGiantMushroom(_look: ThemeLook, seed = 3): PG {
  const r = rng(seed);
  const lit = new Soup();
  const glow = new Soup(true);
  addMushroom(lit, glow, { x: 0, z: 0, h: 1.85, R: 0.8, kind: 'dome', seed, lean: 0.12, dir: 0.8, spots: 9, stalkSeg: 7, capSeg: 11, stalkR: 0.2, skirt: true });
  for (let i = 0; i < 3; i++) {
    const a = 0.5 + i * 2.2 + r() * 0.4;
    addMushroom(lit, glow, { x: Math.cos(a) * 0.5, z: Math.sin(a) * 0.5, h: 0.3 - i * 0.05, R: 0.15 - i * 0.02, kind: i === 1 ? 'flat' : 'dome', seed: seed * 31 + i, lean: 0.4, dir: a, spots: 1, stalkSeg: 4, capSeg: 6 });
  }
  return { lit: lit.geo(), glow: glow.geo(), glowKind: 'steady' };
}

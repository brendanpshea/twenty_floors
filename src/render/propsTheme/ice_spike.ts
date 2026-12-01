import { Soup, blob, rng } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';
import { addIcicle } from './iceParts';

/**
 * Cluster of icicle spikes (tallest ~2.1): noisy faceted cones in a blue-to-white ramp whose tips glow faintly, a few
 * lean outward, sitting in a low frosted mound. Pure function of `seed`.
 */
export function buildIceSpike(_look: ThemeLook, seed = 4): PG {
  const r = rng(seed);
  const lit = new Soup();
  const glow = new Soup(true);
  blob(lit, 0.7, [0, 0.02, 0], { sy: 0.2, noise: 0.2, seed, detail: 1, color: (y) => [0.72 + 0.3 * y, 0.84 + 0.2 * y, 0.95 + 0.05 * y] });
  const n = 7;
  for (let i = 0; i < n; i++) {
    const fall = Math.pow(0.78, i);
    const a = i === 0 ? 0 : (i / (n - 1)) * Math.PI * 2 + r() * 0.5;
    const d = i === 0 ? 0 : 0.28 + 0.32 * r();
    addIcicle(lit, glow, { x: Math.cos(a) * d, z: Math.sin(a) * d, h: 2.1 * fall * (0.85 + 0.3 * r()) + 0.15, r: 0.33 * Math.pow(fall, 0.6) + 0.04, lean: i === 0 ? 0.04 : 0.1 + 0.12 * r(), dir: a, seed: seed * 10 + i, seg: i < 3 ? 6 : 5 });
  }
  return { lit: lit.geo(), glow: glow.geo(), glowKind: 'steady' };
}

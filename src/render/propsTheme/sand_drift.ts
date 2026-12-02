import { Soup, noise3, ramp, rgb, rng } from '../procgeoTheme';
import type { PG, RGB, V3 } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';
import { SAND } from './necroColors';

const RAMP = SAND.map(rgb);

/**
 * Sand drift: a heightfield (two soft lobes, a long shallow windward slope and a short steep lee) on a 10 x 10 grid with
 * fine wind ripples and an ochre-to-pale ramp, ~1.9 across and ~0.34 high; flat edge cells are dropped. Pure function of `seed`.
 */
export function buildSandDrift(_look: ThemeLook, seed = 2): PG {
  const s = new Soup();
  const N = 10;
  const wind = 0.4 + seed * 0.35;
  const rr = rng(seed * 11 + 3);
  const l1 = [0.4 + (rr() - 0.5) * 0.4, -0.3 + (rr() - 0.5) * 0.4, 0.14 + 0.16 * rr(), 0.32 + 0.16 * rr()] as const;
  const l2 = [-0.45 + (rr() - 0.5) * 0.4, 0.35 + (rr() - 0.5) * 0.4, 0.08 + 0.16 * rr(), 0.28 + 0.12 * rr()] as const;
  const peak = 0.3 + 0.14 * rr();
  const wx = Math.cos(wind), wz = Math.sin(wind);
  const height = (x: number, z: number): number => {
    const lobe = (cx: number, cz: number, a: number, w: number): number => a * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (w * w));
    const along = x * wx + z * wz, across = -x * wz + z * wx;
    const scale = along > 0 ? 0.55 : 1.0;
    const base = peak * Math.exp(-((along / scale) ** 2 + (across / 0.7) ** 2)) + lobe(l1[0], l1[1], l1[2], l1[3]) + lobe(l2[0], l2[1], l2[2], l2[3]);
    const ripple = 1 + 0.07 * Math.sin(along * 17 + 2 * noise3(x * 2, z * 2, 0, seed)) * Math.min(1, base * 5);
    return Math.max(0, base * ripple - 0.01);
  };
  const grid: { p: V3; c: RGB }[][] = [];
  for (let i = 0; i <= N; i++) {
    const row: { p: V3; c: RGB }[] = [];
    for (let k = 0; k <= N; k++) {
      const x = -1 + (2 * k) / N, z = -1 + (2 * i) / N;
      const y = height(x, z);
      row.push({ p: [x, y + 0.004, z], c: ramp(RAMP, y / 0.45 + 0.1 * noise3(x * 3, z * 3, 1, seed)) });
    }
    grid.push(row);
  }
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < N; k++) {
      const a = grid[i]![k]!, b = grid[i]![k + 1]!, c = grid[i + 1]![k + 1]!, d = grid[i + 1]![k]!;
      if (a.p[1] + b.p[1] + c.p[1] + d.p[1] < 0.04) continue;
      s.tri(a.p, d.p, c.p, a.c, d.c, c.c);
      s.tri(a.p, c.p, b.p, a.c, c.c, b.c);
    }
  }
  return { lit: s.geo(), glow: null };
}

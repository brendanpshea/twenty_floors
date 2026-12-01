import { Soup, noise3, ramp, rgb, rng } from '../procgeoTheme';
import type { PG, RGB, V3 } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

const SNOW = [rgb(0xb8cce4), rgb(0xe2edf8), rgb(0xf8fcff), rgb(0xffffff)];

/**
 * Snow drift: a heightfield (two soft lobes) on a 10 x 10 grid with wind ripples (a sine across the wind direction,
 * wobbled by noise) and a white-to-blue-grey ramp, ~1.9 across and ~0.4 high; flat edge cells are dropped. Pure function of `seed`.
 */
export function buildSnowDrift(_look: ThemeLook, seed = 2): PG {
  const s = new Soup();
  const N = 10;
  const wind = 0.6 + seed * 0.3;
  const rr = rng(seed * 7 + 5);
  const l1 = [0.45 + (rr() - 0.5) * 0.4, -0.35 + (rr() - 0.5) * 0.4, 0.2 + 0.2 * rr(), 0.3 + 0.2 * rr()] as const;
  const l2 = [-0.5 + (rr() - 0.5) * 0.4, 0.4 + (rr() - 0.5) * 0.4, 0.1 + 0.2 * rr(), 0.28 + 0.14 * rr()] as const;
  const peak = 0.4 + 0.2 * rr();
  const wx = Math.cos(wind), wz = Math.sin(wind);
  const height = (x: number, z: number): number => {
    const lobe = (cx: number, cz: number, a: number, w: number): number => a * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (w * w));
    // stretched along the wind: lee-side tails
    const along = x * wx + z * wz, across = -x * wz + z * wx;
    const base = peak * Math.exp(-((along / 1.0) ** 2 + (across / 0.62) ** 2)) + lobe(l1[0], l1[1], l1[2], l1[3]) + lobe(l2[0], l2[1], l2[2], l2[3]);
    const ripple = 1 + 0.09 * Math.sin(along * 12 + 3 * noise3(x * 2, z * 2, 0, seed)) * Math.min(1, base * 4);
    return Math.max(0, base * ripple - 0.012);
  };
  const grid: { p: V3; c: RGB }[][] = [];
  for (let i = 0; i <= N; i++) {
    const row: { p: V3; c: RGB }[] = [];
    for (let k = 0; k <= N; k++) {
      const x = -1 + (2 * k) / N, z = -1 + (2 * i) / N;
      const y = height(x, z);
      row.push({ p: [x, y + 0.004, z], c: ramp(SNOW, y / 0.55 + 0.12 * noise3(x * 3, z * 3, 1, seed)) });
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

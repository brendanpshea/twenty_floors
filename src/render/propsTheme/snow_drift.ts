import { Soup, noise3, ramp, rgb } from '../procgeoTheme';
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
  const wx = Math.cos(wind), wz = Math.sin(wind);
  const height = (x: number, z: number): number => {
    const lobe = (cx: number, cz: number, a: number, w: number): number => a * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (w * w));
    // stretched along the wind: lee-side tails
    const along = x * wx + z * wz, across = -x * wz + z * wx;
    const base = 0.5 * Math.exp(-((along / 1.0) ** 2 + (across / 0.62) ** 2)) + lobe(0.45, -0.35, 0.3, 0.42) + lobe(-0.5, 0.4, 0.2, 0.34);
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

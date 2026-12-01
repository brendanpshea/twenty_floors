import { Soup, mixc, noise3, rgb, rng, tube } from '../procgeoTheme';
import type { PG, RGB, V3 } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/**
 * Clump of reeds (~1.8 tall): many thin tapered three-sided blades with random lean and curve, darker at the root and
 * yellow-green at the tips, and four taller stalks ending in brown cattail heads. Pure function of `seed`.
 */
export function buildReeds(look: ThemeLook, seed = 12): PG {
  const r = rng(seed);
  const s = new Soup();
  const leaf = rgb(look.prop.leaf ?? 0x7a9a30);
  const base = mixc(leaf, rgb(0x8a9a30), 0.4);
  const tipC = rgb(0xd0d070);
  const N = 22;
  for (let i = 0; i < N; i++) {
    const a = i * 2.399 + r() * 0.4;
    const rad = 0.08 + 0.5 * Math.sqrt((i + 0.5) / N);
    const h = 1.0 + 0.6 * r() + (rad < 0.3 ? 0.15 : 0);
    const tilt = 0.08 + 0.3 * (rad / 0.6) + 0.1 * r();
    const bx = Math.cos(a) * rad, bz = Math.sin(a) * rad;
    const dx = Math.cos(a), dz = Math.sin(a);
    const bend = 0.3 + 0.3 * r(); // how much the tip arcs over
    const pts: V3[] = [
      [bx, 0, bz],
      [bx + dx * Math.sin(tilt) * h * 0.5, h * 0.5, bz + dz * Math.sin(tilt) * h * 0.5],
      [bx + dx * (Math.sin(tilt) * h * 0.9 + bend * 0.2), h * 0.97 - bend * 0.12, bz + dz * (Math.sin(tilt) * h * 0.9 + bend * 0.2)],
    ];
    const tone = 0.8 + 0.3 * noise3(i, 1, 2, seed);
    tube(s, pts, [0.045, 0.034, 0.004], 3, { capEnd: true, color: (t) => { const c = mixc(mixc(base, tipC, 0.25 + 0.6 * t), [0.3, 0.3, 0.12], Math.max(0, 0.45 - t * 1.2)); return c.map((v) => v * tone) as RGB; } });
  }
  // cattails: a taller stalk each, with a brown sausage head and a thin spike
  for (let i = 0; i < 4; i++) {
    const a = 0.8 + i * 1.6 + r() * 0.5;
    const rad = 0.1 + 0.3 * r();
    const h = 1.55 + 0.2 * r();
    const bx = Math.cos(a) * rad, bz = Math.sin(a) * rad;
    const lx = Math.cos(a) * 0.12, lz = Math.sin(a) * 0.12;
    const stalk: V3[] = [[bx, 0, bz], [bx + lx * 0.5, h * 0.5, bz + lz * 0.5], [bx + lx, h, bz + lz]];
    tube(s, stalk, [0.04, 0.03, 0.026], 3, { color: (t) => mixc(base, tipC, 0.2 + 0.3 * t) });
    const head: V3[] = [[bx + lx, h - 0.02, bz + lz], [bx + lx * 1.05, h + 0.16, bz + lz * 1.05], [bx + lx * 1.1, h + 0.3, bz + lz * 1.1]];
    tube(s, head, [0.065, 0.075, 0.05], 5, { capEnd: true, capStart: true, color: (t) => mixc(rgb(0x7a4a28), rgb(0x9a6a3a), t) });
    const spike: V3[] = [[bx + lx * 1.1, h + 0.3, bz + lz * 1.1], [bx + lx * 1.12, h + 0.45, bz + lz * 1.12]];
    tube(s, spike, [0.014, 0.004], 3, { color: () => rgb(0xb8a060) });
  }
  return { lit: s.geo(), glow: null };
}

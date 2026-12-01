import { Soup, mixc, noise3, rgb, rng, tube } from '../procgeoTheme';
import type { PG, RGB, V3 } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/**
 * Vines on a wall (authored for a wall on the -Z side): a growth simulated downward from the wall top. Each tendril sways
 * as it descends, forks sometimes into a thinner branch, and carries diamond leaves of varying size along it; two creepers
 * climb up from the floor and a dense leafy band hangs at the top. Pure function of `seed`.
 */
export function buildVines(look: ThemeLook, seed = 17): PG {
  const r = rng(seed);
  const s = new Soup();
  const z = -0.945;
  const leaf = rgb(look.prop.leaf ?? 0x3f6e32), leafL = rgb(look.prop.leafLight ?? 0x7ab04a);
  const stemC = mixc(leaf, rgb(0x4a3a22), 0.5);
  const leafAt = (x: number, y: number, size: number, rot: number): void => {
    const w = size * 0.55, h = size;
    const c1 = mixc(leaf, leafL, 0.2 + 0.7 * r());
    const c2 = mixc(c1, leafL, 0.4);
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const P = (lx: number, ly: number): V3 => [x + lx * cs - ly * sn, y + lx * sn + ly * cs, z + 0.03 + 0.03 * r()];
    s.tri(P(-w, 0), P(w, 0), P(0, h), c1, c1, c2);
    s.tri(P(-w, 0), P(0, -h * 0.4), P(w, 0), c1, c1, c1);
  };
  const branch = (x0: number, y0: number, dir: number, steps: number, step: number, depth: number, up: boolean): void => {
    const pts: V3[] = [[x0, y0, z + 0.015]];
    let x = x0, y = y0, d = dir;
    for (let i = 0; i < steps; i++) {
      d += (noise3(x * 3 + i, y * 2, depth, seed) - 0.5) * 0.9;
      d = Math.max(-0.9, Math.min(0.9, d)); // angle from the downward direction
      x += Math.sin(d) * step;
      y += (up ? 1 : -1) * Math.cos(d) * step;
      x = Math.max(-0.92, Math.min(0.92, x));
      pts.push([x, y, z + 0.015 + 0.01 * (i % 2)]);
      leafAt(x + (i % 2 ? 0.08 : -0.08), y, (0.3 - 0.06 * depth) * (0.8 + 0.5 * r()), (i % 2 ? -1 : 1) * (0.5 + 0.5 * r()));
      if (depth === 0 && i === 2 + Math.floor(r() * 2) && steps > 3) branch(x, y, d + (r() < 0.5 ? -0.8 : 0.8), 3, step * 0.85, 1, up);
    }
    const w = 0.05 - 0.014 * depth;
    tube(s, pts, pts.map((_, i) => w * (1 - 0.5 * (i / pts.length))), 3, { color: (t) => mixc(stemC, leaf, 0.5 * t) });
  };
  for (const [i, x] of [-0.7, -0.22, 0.25, 0.72].entries()) branch(x, 2.15, (r() - 0.5) * 0.4, 6 + (i % 2), 0.27, 0, false);
  for (const x of [-0.5, 0.45]) branch(x, 0.0, (r() - 0.5) * 0.5, 4, 0.25, 0, true);
  // dense leafy top band
  for (let i = 0; i < 11; i++) leafAt(-0.9 + i * 0.18 + 0.06 * r(), 2.15 - 0.1 * r(), 0.3 + 0.1 * r(), (r() - 0.5) * 1.2);
  const band: RGB = mixc(leaf, rgb(0x203a1a), 0.35);
  s.quad([-0.95, 2.1, z + 0.01], [0.95, 2.1, z + 0.01], [0.95, 2.28, z + 0.01], [-0.95, 2.28, z + 0.01], band);
  return { lit: s.geo(), glow: null };
}

import { GeoBuilder } from '../gb';
import { Soup, bezier, blob, mergeGeos, mixc, noise3, rgb, tube } from '../procgeoTheme';
import type { PG, RGB, V3 } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/**
 * Fallen log (~2 long, 0.6 thick): a noisy cylinder on a slight curve with vertex-colour bark, a pale cut end with growth rings,
 * a splintered break at the other end, a snapped branch stub, a patch of moss on top and a small bracket fungus and toadstool.
 */
export function buildLog(look: ThemeLook, seed = 8): PG {
  const p = look.prop;
  const s = new Soup();
  const R = 0.29;
  const bark = rgb(p.wood), dark = rgb(p.woodDark);
  const P: [V3, V3, V3, V3] = [[-0.95, R, 0.05], [-0.3, R + 0.03, -0.06], [0.35, R + 0.02, 0.08], [0.95, R, -0.02]];
  const pts: V3[] = [];
  for (let i = 0; i <= 7; i++) pts.push(bezier(P[0], P[1], P[2], P[3], i / 7));
  const radii = pts.map((_, i) => R * (1.08 - 0.1 * (i / 7)) * (i === 0 ? 0.9 : 1));
  tube(s, pts, radii, 8, {
    noise: 0.07, seed,
    color: (t, k) => {
      const n = noise3(k * 1.9, t * 7, 3, seed);
      const groove = noise3(k * 4.1, t * 2, 9, seed) > 0.62 ? 0.65 : 1; // dark bark furrows
      return mixc(dark, bark, 0.25 + 0.75 * n).map((v) => v * groove * (0.9 + 0.2 * t)) as RGB;
    },
  });
  // snapped branch stub with a pale break
  const stub: V3[] = [[-0.2, R * 1.9, 0.18], [-0.26, R * 2.4, 0.3], [-0.3, R * 2.75, 0.42]];
  tube(s, stub, [0.075, 0.06, 0.05], 5, { color: (t) => mixc(dark, bark, 0.5 + 0.3 * t), capEnd: true });
  // moss, on top and over the far end
  const leaf = rgb(p.leaf ?? 0x5c8a38), leafL = rgb(p.leafLight ?? 0x86b04a);
  for (const [x, z, r, sx] of [[0.15, 0.0, 0.2, 1.5], [-0.55, -0.06, 0.15, 1.3], [0.62, 0.05, 0.12, 1.2]] as const) {
    blob(s, r, [x, R * 1.95, z], { sy: 0.3, sx, noise: 0.15, seed: x * 10, detail: 0, color: (y) => mixc(leaf, leafL, y) });
  }
  const g = new GeoBuilder();
  // growth-ring end (+x) and splintered end (-x)
  g.cyl(R * 0.95, R * 0.95, 0.04, 8, 0xd6b886, { x: 0.96, y: R, z: -0.02, rz: Math.PI / 2 });
  g.cyl(R * 0.7, R * 0.7, 0.05, 8, 0xb48a56, { x: 0.975, y: R, z: -0.02, rz: Math.PI / 2 });
  g.cyl(R * 0.45, R * 0.45, 0.06, 8, 0xd2b07c, { x: 0.99, y: R, z: -0.02, rz: Math.PI / 2 });
  g.cyl(R * 0.2, R * 0.2, 0.07, 6, 0x9a7444, { x: 1.0, y: R, z: -0.02, rz: Math.PI / 2 });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    g.cone(0.07, 0.3 + 0.1 * ((i * 7) % 3), 4, 0xc8a878, { x: -1.05, y: R + Math.cos(a) * R * 0.6, z: 0.05 + Math.sin(a) * R * 0.6, rz: Math.PI / 2, shade: 1.0 });
  }
  // bracket fungus on the side and a toadstool by the log's foot
  for (const [i, y] of [0.3, 0.46].entries()) g.cyl(0.17 - i * 0.04, 0.15 - i * 0.04, 0.045, 7, i ? 0xe8d8b8 : 0xd8b88a, { x: 0.5, y, z: R * 1.1, rx: Math.PI / 2 - 0.3, shade: 1.0 });
  g.cyl(0.03, 0.04, 0.2, 5, 0xefe6d0, { x: -0.25, y: 0.1, z: -0.5 });
  g.sphere(0.13, 7, 4, 0xc8502a, { x: -0.25, y: 0.22, z: -0.5, sy: 0.6, shade: 1.0 });
  for (const [dx, dz] of [[-0.05, -0.03], [0.05, 0.04], [0.0, 0.07]] as const) g.sphere(0.025, 4, 3, 0xf2e8d0, { x: -0.25 + dx, y: 0.28, z: -0.5 + dz, sy: 0.5 });
  return { lit: mergeGeos(s.geo(), g.build()), glow: null };
}

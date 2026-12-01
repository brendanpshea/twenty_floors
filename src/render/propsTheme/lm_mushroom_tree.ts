import { Soup, bezier, noise3, rng, tube } from '../procgeoTheme';
import type { PG, RGB, V3 } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';
import { addMushroom } from './mushroomParts';

/**
 * Landmark: a huge mushroom tree (~4.5 tall). A fluted, curving trunk (lit), a vast spotted cap with dark gills, shelf
 * fungi (half-discs, glowing) spiralling up the trunk, and a few young mushrooms at the roots. Pure function of `seed`.
 */
export function buildMushroomTree(_look: ThemeLook, seed = 9): PG {
  const r = rng(seed);
  const lit = new Soup();
  const glow = new Soup(true);
  const P: [V3, V3, V3, V3] = [[0, 0, 0], [0.15, 1.1, 0.1], [-0.12, 2.1, -0.1], [0.05, 3.0, 0]];
  const trunk: V3[] = [];
  for (let i = 0; i <= 6; i++) trunk.push(bezier(P[0], P[1], P[2], P[3], i / 6));
  const bark: RGB = [0.95, 0.9, 0.8];
  tube(lit, trunk, [0.78, 0.55, 0.46, 0.42, 0.4, 0.42, 0.45], 8, {
    noise: 0.14, seed,
    color: (t, k) => { const v = 0.62 + 0.38 * t + 0.14 * (noise3(k * 1.7, t * 5, 0, seed) - 0.5); return [bark[0] * v, bark[1] * v, bark[2] * v]; },
  });
  // a pale collar of roots
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const root: V3[] = [[Math.cos(a) * 0.4, 0.35, Math.sin(a) * 0.4], [Math.cos(a) * 0.7, 0.12, Math.sin(a) * 0.7], [Math.cos(a) * 1.0, 0.0, Math.sin(a) * 1.0]];
    tube(lit, root, [0.13, 0.1, 0.05], 4, { color: (t) => [0.7 - 0.2 * t, 0.66 - 0.2 * t, 0.58 - 0.2 * t] });
  }
  // the cap, growing from the trunk's top
  addMushroom(lit, glow, { x: 0.05, z: 0, h: 0.02, R: 1.4, kind: 'dome', seed: seed + 1, y: 3.0, lean: 0, spots: 11, stalkSeg: 3, capSeg: 12, stalkR: 0.3 });
  // shelf fungi spiralling up the trunk: glowing half-discs, bright on top, dark underneath
  const nSh = 7;
  for (let i = 0; i < nSh; i++) {
    const t = (i + 0.5) / (nSh + 0.5);
    const y = 0.55 + t * 2.1;
    const a = i * 2.4 + 0.5;
    const rad = 0.5 - 0.1 * t + 0.02;
    const R = 0.62 - 0.32 * t + 0.08 * r();
    const cx = Math.cos(a) * rad + P[3][0] * t * 0.5, cz = Math.sin(a) * rad;
    const sp = 6;
    const base0: V3 = [cx, y, cz];
    const ring: V3[] = [];
    for (let k = 0; k <= sp; k++) {
      const u = a - Math.PI / 2 + (k / sp) * Math.PI;
      const rr = R * (0.92 + 0.12 * noise3(k, i, 1, seed));
      ring.push([cx + Math.cos(u) * rr, y - 0.03 - 0.04 * Math.sin((k / sp) * Math.PI), cz + Math.sin(u) * rr]);
    }
    const under: V3 = [cx, y - 0.1, cz];
    for (let k = 0; k < sp; k++) {
      glow.tri([cx, y + 0.07, cz], ring[k + 1]!, ring[k]!, [1.1, 1.1, 1.1], [0.95, 0.95, 0.95], [0.95, 0.95, 0.95]); // upper face
      glow.tri(under, ring[k]!, ring[k + 1]!, [0.4, 0.4, 0.4], [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]); // gills
    }
    void base0;
  }
  for (let i = 0; i < 3; i++) {
    const a = 0.9 + i * 2.1 + r() * 0.5;
    addMushroom(lit, glow, { x: Math.cos(a) * 1.15, z: Math.sin(a) * 1.15, h: 0.4 - i * 0.07, R: 0.24 - i * 0.03, kind: i === 1 ? 'flat' : 'dome', seed: seed * 17 + i, lean: 0.4, dir: a, spots: 2, stalkSeg: 5, capSeg: 7 });
  }
  return { lit: lit.geo(), glow: glow.geo(), glowKind: 'steady' };
}

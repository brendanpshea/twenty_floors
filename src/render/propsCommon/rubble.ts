import type { ThemeLook } from '../themeLooks';
import { blob, mergeGeos, mixHex, rng } from '../procgeo';
import { palette } from './shared';
import type { CommonGeo } from './shared';

/**
 * Rubble: three size classes of noise-displaced, squashed low icospheres (two big, three medium, a scatter of chips), placed
 * by rejection sampling so they do not overlap, with dark undersides baked into vertex colour. Floor-detail themes tint the
 * rocks toward the floor so they read as scenery. ~180 triangles.
 */
export function rubble(look: ThemeLook, variant: number): CommonGeo {
  const p = palette(look);
  const r = rng(1301 + variant * 977);
  const toFloor = look.detail ? 0.3 : 0;
  const base = mixHex(p.stone, look.floorB, toFloor);
  const dark = mixHex(p.stoneDark, look.floorB, toFloor);
  const lite = mixHex(p.stone, 0xffffff, 0.16);
  const placed: [number, number, number][] = [];
  const parts = [];
  const classes: [number, number, number][] = [[2, 0.3, 0.4], [3, 0.17, 0.25], [4, 0.07, 0.11]];
  for (const [count, rMin, rMax] of classes) {
    for (let k = 0; k < count; k++) {
      let x = 0, z = 0, rad = rMin + r() * (rMax - rMin);
      for (let tries = 0; tries < 14; tries++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 0.78;
        x = Math.cos(a) * d; z = Math.sin(a) * d;
        if (placed.every(([px, pz, pr]) => Math.hypot(px - x, pz - z) > (pr + rad) * 0.85)) break;
        if (tries === 13) rad *= 0.6;
      }
      placed.push([x, z, rad]);
      const c = r() < 0.3 ? dark : r() < 0.5 ? lite : base;
      parts.push(blob(rad, c, Math.floor(r() * 9999), { x, z, y: rad * 0.28, sy: 0.62 + r() * 0.2, sx: 1 + r() * 0.35, sz: 1 + r() * 0.3, ry: r() * 6.28, rx: (r() - 0.5) * 0.4, floor: -0.35, amp: 0.3, under: 0.5, top: mixHex(c, 0xffffff, 0.2), topMix: 0.6 }));
    }
  }
  return { lit: mergeGeos(parts), glow: null };
}

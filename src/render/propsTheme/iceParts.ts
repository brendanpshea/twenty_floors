import { lathe, noise3, ramp, rgb } from '../procgeoTheme';
import type { RGB, Soup } from '../procgeoTheme';

export const ICE_RAMP: RGB[] = [rgb(0x3c64a4), rgb(0x5c92d0), rgb(0x9ccaee), rgb(0xeaf8ff)];

export interface IcicleOpts {
  x: number;
  z: number;
  h: number;
  r: number;
  /** Lean away from vertical, towards yaw `dir`. */
  lean: number;
  dir: number;
  seed: number;
  seg?: number;
}

/**
 * Icicle: a tapered noisy cone with faceted shading and a deep-blue to white ramp (lit part). Its upper 40% is repeated as a
 * glow part at low luminance, so the tip looks translucent and faintly self-lit.
 */
export function addIcicle(lit: Soup, glow: Soup, o: IcicleOpts): void {
  const seg = o.seg ?? 5;
  const { h, r } = o;
  const prof: [number, number][] = [[r, 0], [0.84 * r, 0.3 * h], [0.55 * r, 0.62 * h]];
  const l0 = lit.pos.length;
  lathe(lit, prof, seg, { noise: 0.18, seed: o.seed, color: (t, a) => ramp(ICE_RAMP, t * 0.62 + 0.1 * noise3(a * 2, t * 3, o.seed, 4)) });
  const tip: [number, number][] = [[0.55 * r, 0.62 * h], [0.3 * r, 0.82 * h], [0.1 * r, 0.96 * h]];
  const g0 = glow.pos.length;
  lathe(glow, tip, seg, { noise: 0.18, seed: o.seed, color: (t) => { const l = 0.62 + 0.4 * t; return [l, l, l]; }, capTop: true });
  const rx = Math.sin(o.dir) * o.lean, rz = -Math.cos(o.dir) * o.lean;
  lit.place(l0, { x: o.x, z: o.z, rx, rz, ry: o.seed });
  glow.place(g0, { x: o.x, z: o.z, rx, rz, ry: o.seed });
}

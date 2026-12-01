import { bezier, lathe, noise3, poissonDisc, rgb, rng, tube } from '../procgeoTheme';
import type { RGB, Soup, V3 } from '../procgeoTheme';

export type CapKind = 'dome' | 'flat' | 'funnel';

export interface MushOpts {
  /** Where the stalk's foot is. */
  x: number;
  y?: number;
  z: number;
  /** Stalk height, cap radius. */
  h: number;
  R: number;
  kind: CapKind;
  seed: number;
  /** Sideways offset of the cap relative to the foot, as a fraction of the height, towards yaw `dir`. */
  lean?: number;
  dir?: number;
  /** Raised spots on the cap (Poisson sampled). */
  spots?: number;
  /** Stalk and cap sides. */
  stalkSeg?: number;
  capSeg?: number;
  stalkR?: number;
  /** A hanging ring around the stalk, under the cap. */
  skirt?: boolean;
  stalkColor?: RGB;
}

const STALK: RGB = rgb(0xe8dfca);

/**
 * One mushroom: a curved, tapered stalk (lit part, pale, with a darkened foot), and a cap (glow part) made by a lathe of a
 * noisy profile. The cap's luminance ramps from dark gills under the rim to a bright crown; spots are raised bright discs.
 * Returns the cap's top, for callers that hang things on it.
 */
export function addMushroom(lit: Soup, glow: Soup, o: MushOpts): V3 {
  const r = rng(o.seed * 7919 + 13);
  const y0 = o.y ?? 0;
  const dir = o.dir ?? r() * Math.PI * 2;
  const lean = o.lean ?? 0.15;
  const top: V3 = [o.x + Math.cos(dir) * lean * o.h, y0 + o.h, o.z + Math.sin(dir) * lean * o.h];
  const foot: V3 = [o.x, y0, o.z];
  const c1: V3 = [o.x, y0 + o.h * 0.45, o.z];
  const c2: V3 = [top[0] - Math.cos(dir) * lean * o.h * 0.3, y0 + o.h * 0.75, top[2] - Math.sin(dir) * lean * o.h * 0.3];
  const sr = o.stalkR ?? Math.max(0.035, o.R * 0.2);
  const pts: V3[] = [];
  const nS = 3;
  for (let i = 0; i <= nS; i++) pts.push(bezier(foot, c1, c2, top, i / nS));
  const sc = o.stalkColor ?? STALK;
  tube(lit, pts, [sr * 1.35, sr * 1.0, sr * 0.85, sr * 0.8], o.stalkSeg ?? 5, {
    noise: 0.08, seed: o.seed,
    color: (t) => { const k = 0.6 + 0.4 * Math.min(1, t * 2.2); return [sc[0] * k, sc[1] * k, sc[2] * k]; },
  });
  if (o.skirt) {
    const sy = y0 + o.h * 0.78;
    const sx = pts[2]![0], sz = pts[2]![2];
    lathe(lit, [[sr * 3.1, sy - 0.18], [sr * 2.5, sy - 0.07], [sr * 1.0, sy]], o.capSeg ?? 8, {
      at: [sx, 0, sz], noise: 0.1, seed: o.seed + 3, color: (t) => [sc[0] * (0.8 + 0.2 * t), sc[1] * (0.8 + 0.2 * t), sc[2] * (0.78 + 0.2 * t)],
    });
  }
  // cap profile (radius, height) relative to the cap's centre at the stalk's top
  const R = o.R;
  let profile: [number, number][];
  let ch: number;
  let lum: number[];
  if (o.kind === 'dome') {
    ch = R * 0.62;
    profile = [[0.26 * R, -0.07 * ch], [R, 0], [0.94 * R, 0.42 * ch], [0.62 * R, 0.82 * ch], [0.2 * R, ch]];
    lum = [0.42, 0.55, 0.88, 1.02, 1.18];
  } else if (o.kind === 'flat') {
    ch = R * 0.3;
    profile = [[0.3 * R, -0.12 * ch], [R, -0.1 * ch], [0.9 * R, 0.55 * ch], [0.5 * R, 0.95 * ch], [0.18 * R, ch]];
    lum = [0.42, 0.5, 0.85, 1.0, 1.15];
  } else {
    ch = R * 0.7;
    profile = [[0.1 * R, -0.05 * ch], [0.38 * R, 0.25 * ch], [0.8 * R, 0.72 * ch], [R, ch], [0.82 * R, 0.96 * ch], [0.3 * R, 0.5 * ch]];
    lum = [0.4, 0.55, 0.8, 1.0, 0.7, 0.5];
  }
  const cc = (t: number, ang: number, ring: number): RGB => {
    const n = 0.9 + 0.2 * noise3(Math.cos(ang) * 2, ring * 1.3, Math.sin(ang) * 2, o.seed);
    const l = lum[ring]! * n;
    return [l, l, l];
  };
  lathe(glow, profile, o.capSeg ?? 7, { at: [top[0], top[1], top[2]], noise: 0.13, seed: o.seed, color: cc, capTop: true, wobble: (a) => 1 + 0.06 * Math.sin(a * 3 + o.seed) });
  // spots: Poisson points on the cap, each a small raised diamond
  const n = o.spots ?? 0;
  if (n > 0 && o.kind !== 'funnel') {
    for (const [px, pz] of poissonDisc(r, n, R * 0.72, R * 0.34)) {
      const d = Math.hypot(px, pz) / R;
      const y = top[1] + ch * (1 - d * d * 0.95) * 0.98 + 0.012;
      const w = R * (0.1 + 0.05 * r());
      const X = top[0] + px, Z = top[2] + pz;
      glow.quad([X - w, y, Z], [X, y, Z + w], [X + w, y, Z], [X, y, Z - w], [2.6, 2.6, 2.6]);
    }
  }
  return [top[0], top[1] + ch, top[2]];
}

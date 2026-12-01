import type { BufferGeometry } from 'three';
import type { FloorPlan, PropPlacement, QualityLevel } from '../../core/types';
import { Soup, lathe, mixc, noise3, poissonDisc, ramp, rgb, rng, scalec } from '../procgeoTheme';
import type { RGB, V3 } from '../procgeoTheme';
import { hash2 } from '../util';

/**
 * Dragon hoards (the `gold_pile` prop of the lair): a smooth, noisy dune of coins as a polar heightfield (flat shaded, darker in
 * the hollows, bright on the ridges) with things poking out of it, placed by dart throwing on the surface: cut gems, goblets, a
 * crown, sword hilts, a half-buried shield and a few loose coins round the base. Three sizes (small, medium, large); the boss's
 * chamber gets the large ones. Gems and the coins' tint follow the dragon's colour. Pure functions of their inputs, cached.
 */

export type DragonTint = 'red' | 'blue' | 'green' | 'black' | 'white';
export type HoardTier = 0 | 1 | 2;

export interface HoardSpec {
  /** Radius and height of the dune (a low spill: height about a third of the radius at most). */
  R: number;
  H: number;
  /** Polar grid (angular segments, rings) per quality (low, medium, high). */
  ns: [number, number, number];
  nr: [number, number, number];
  gems: [number, number];
  /** Coins lying on the dune, and loose ones on the floor round it, per quality. */
  on: [number, number, number];
  loose: [number, number, number];
  coinR: number;
}

const SPEC: Record<HoardTier, HoardSpec> = {
  0: { R: 0.8, H: 0.24, ns: [9, 12, 14], nr: [3, 4, 5], gems: [2, 3], on: [14, 26, 36], loose: [8, 15, 18], coinR: 0.1 },
  1: { R: 1.05, H: 0.32, ns: [10, 14, 18], nr: [3, 5, 7], gems: [4, 6], on: [20, 40, 62], loose: [10, 18, 22], coinR: 0.105 },
  2: { R: 1.5, H: 0.44, ns: [12, 18, 24], nr: [4, 7, 10], gems: [7, 10], on: [28, 60, 100], loose: [12, 24, 30], coinR: 0.11 },
};

/** Variants per tier (distinct seeds), per dragon colour. */
export const HOARD_VARIANTS = 3;

interface Palette {
  coin: number[]; // hollow, body, bright, highlight (ramp stops)
  gems: [number, number][]; // [colour, weight]
  gold: number;
  silver: number;
}

const GEM = { ruby: 0xd4203a, sapphire: 0x2a5ae0, emerald: 0x20b458, diamond: 0xe6f4ff, amethyst: 0x9a44d6, topaz: 0xf0aa22, onyx: 0x2c2c3c };

const PALETTES: Record<DragonTint, Palette> = {
  red: { coin: [0x7a3c06, 0xd48a10, 0xffc428, 0xfff4b0], gems: [[GEM.ruby, 55], [GEM.topaz, 15], [GEM.diamond, 10], [GEM.emerald, 10], [GEM.sapphire, 10]], gold: 0xf0b020, silver: 0xc4c8d0 },
  blue: { coin: [0x6a5218, 0xd0a830, 0xf4d058, 0xfffadc], gems: [[GEM.sapphire, 50], [GEM.diamond, 20], [GEM.emerald, 10], [GEM.ruby, 10], [GEM.amethyst, 10]], gold: 0xe0c040, silver: 0xd0d8e8 },
  green: { coin: [0x4e5410, 0xb4a824, 0xe8d838, 0xfcf8b0], gems: [[GEM.emerald, 50], [GEM.topaz, 15], [GEM.diamond, 10], [GEM.ruby, 15], [GEM.sapphire, 10]], gold: 0xd8c030, silver: 0xc0ccb8 },
  black: { coin: [0x4a3410, 0xb48a24, 0xe4b838, 0xf8e8a0], gems: [[GEM.onyx, 35], [GEM.amethyst, 25], [GEM.ruby, 15], [GEM.diamond, 15], [GEM.emerald, 10]], gold: 0xc8a030, silver: 0xa8aab8 },
  white: { coin: [0x74643c, 0xd0b468, 0xf4e0a0, 0xfffff0], gems: [[GEM.diamond, 45], [GEM.sapphire, 30], [GEM.amethyst, 10], [GEM.ruby, 8], [GEM.emerald, 7]], gold: 0xe8d890, silver: 0xe0e8f0 },
};

const palOf = (c: string | undefined): Palette => PALETTES[(c as DragonTint) in PALETTES ? (c as DragonTint) : 'red'];

function pickGem(p: Palette, r: () => number): number {
  const tot = p.gems.reduce((a, g) => a + g[1], 0);
  let x = r() * tot;
  for (const [c, w] of p.gems) if ((x -= w) < 0) return c;
  return p.gems[0]![0];
}

const hex = (c: number): RGB => rgb(c);

// ----------------------------------------------------------------------------------------------------- pieces

/** A cut gem about the origin: girdle at y 0, table above, point below. Detail 0 is a plain octahedron. */
function gem(s: Soup, r: number, colour: number, fine: boolean): void {
  const c = hex(colour);
  const bright = mixc(c, [1, 1, 1], 0.45);
  if (!fine) {
    const top: V3 = [0, r * 0.8, 0], bot: V3 = [0, -r * 0.9, 0];
    const eq: V3[] = [[r, 0, 0], [0, 0, r], [-r, 0, 0], [0, 0, -r]];
    for (let k = 0; k < 4; k++) {
      s.tri(top, eq[(k + 1) % 4]!, eq[k]!, k % 2 ? bright : c, c, c);
      s.tri(bot, eq[k]!, eq[(k + 1) % 4]!, scalec(c, 0.6), scalec(c, 0.7), scalec(c, 0.7));
    }
    return;
  }
  const n = 6;
  const ring = (rr: number, y: number, off = 0): V3[] => Array.from({ length: n }, (_, k) => [Math.cos(((k + off) / n) * Math.PI * 2) * rr, y, Math.sin(((k + off) / n) * Math.PI * 2) * rr] as V3);
  const g = ring(r, 0), t = ring(r * 0.5, r * 0.4, 0.5), bot: V3 = [0, -r * 0.95, 0];
  for (let k = 0; k < n; k++) {
    const k2 = (k + 1) % n;
    s.tri([0, r * 0.4, 0], t[k2]!, t[k]!, bright); // table
    const sh = 0.8 + 0.45 * (((k * 5) % 3) / 2);
    s.quad(g[k2]!, g[k]!, t[k]!, t[k2]!, scalec(c, sh * 1.25)); // crown facets
    s.tri(bot, g[k]!, g[k2]!, scalec(c, 0.5 + 0.2 * (k % 2)), scalec(c, 0.75), scalec(c, 0.75)); // pavilion
  }
}

function goblet(s: Soup, col: number, seg: number): void {
  const m = hex(col);
  const profile: [number, number][] = [[0.11, 0], [0.1, 0.02], [0.032, 0.07], [0.03, 0.16], [0.085, 0.23], [0.135, 0.37], [0.13, 0.4], [0.105, 0.39], [0.0, 0.29]];
  lathe(s, profile, seg, { color: (t, _a, ring) => (ring >= 6 ? scalec(m, 0.55) : scalec(mixc(m, [1, 1, 1], 0.15), 0.8 + 0.4 * t)), capBottom: true });
}

function crown(s: Soup, col: number, gemCol: number, seg: number): void {
  const m = hex(col);
  const hi = mixc(m, [1, 1, 1], 0.25);
  lathe(s, [[0.21, 0], [0.22, 0.015], [0.22, 0.1], [0.21, 0.115]], seg, { color: (t) => (t > 0.3 && t < 0.7 ? hi : m), capBottom: false });
  const pts = 5;
  for (let k = 0; k < pts; k++) {
    const a = ((k + 0.5) / pts) * Math.PI * 2, w = Math.PI / pts * 0.8;
    const base = (da: number): V3 => [Math.cos(a + da) * 0.215, 0.11, Math.sin(a + da) * 0.215];
    const tip: V3 = [Math.cos(a) * 0.215, 0.23 + (k % 2) * 0.05, Math.sin(a) * 0.215];
    s.tri(base(-w), base(w), tip, m, m, hi);
    s.tri(base(w), base(-w), tip, scalec(m, 0.7), scalec(m, 0.7), hi); // inner face
    const from = s.pos.length;
    gem(s, 0.035, k % 2 ? gemCol : GEM.diamond, false);
    s.place(from, { x: tip[0], y: tip[1] + 0.02, z: tip[2] });
  }
  const from = s.pos.length;
  gem(s, 0.05, gemCol, false);
  s.place(from, { x: Math.cos(0.3) * 0.22, y: 0.06, z: Math.sin(0.3) * 0.22 });
}

/** An axis-aligned box with all faces wound outward. */
function box(s: Soup, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, c: RGB): void {
  s.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], mixc(c, [1, 1, 1], 0.2));
  s.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], c);
  s.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], scalec(c, 0.7));
  s.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], scalec(c, 0.85));
  s.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], scalec(c, 0.8));
}

/** A sword's hilt and a bit of blade, standing along +y from its blade end. */
function hilt(s: Soup, iron: number, gold: number): void {
  const m = hex(iron), g = hex(gold);
  box(s, -0.045, 0.045, -0.22, 0, -0.008, 0.008, m); // blade stub
  box(s, -0.16, 0.16, 0, 0.045, -0.03, 0.03, g); // crossguard
  lathe(s, [[0.024, 0.045], [0.024, 0.2]], 5, { color: () => hex(0x4a2e1c) }); // grip
  const from = s.pos.length;
  gem(s, 0.04, gold, false); // pommel
  s.place(from, { y: 0.225 });
}

/** A round shield lying nearly flat: rim, face and boss. */
function shield(s: Soup, iron: number, trim: number, seg: number): void {
  const m = hex(iron), t = hex(trim);
  lathe(s, [[0.62, 0], [0.64, 0.04], [0.62, 0.08], [0.5, 0.07], [0.12, 0.1], [0.0, 0.14]], seg, { color: (u, _a, ring) => (ring <= 2 ? t : scalec(m, 0.85 + 0.2 * u)), capBottom: false });
  lathe(s, [[0.12, 0.1], [0.1, 0.2], [0.0, 0.25]], Math.max(6, seg >> 1), { color: () => mixc(m, [1, 1, 1], 0.2) });
}

/** A coin about the origin: a hexagonal disc lying in xz, top at y h. Flat shaded with a little per-facet glint; sides only when asked (leaning coins). */
function coin(s: Soup, col: RGB, r: number, sides: boolean, rnd: () => number, phase = 0): void {
  const h = r * 0.2;
  const top: V3[] = [], bot: V3[] = [];
  for (let k = 0; k < 6; k++) {
    const a = phase + (k / 6) * Math.PI * 2, rr = r * (0.92 + 0.16 * rnd());
    top.push([Math.cos(a) * rr, h, Math.sin(a) * rr]);
    bot.push([Math.cos(a) * rr, 0, Math.sin(a) * rr]);
  }
  for (let k = 1; k < 5; k++) s.tri(top[0]!, top[k + 1]!, top[k]!, scalec(col, 0.9 + 0.25 * rnd()));
  if (!sides) return;
  const edge = scalec(col, 0.62);
  for (let k = 0; k < 6; k++) {
    const k2 = (k + 1) % 6;
    s.quad(bot[k2]!, bot[k]!, top[k]!, top[k2]!, edge);
  }
}

// ----------------------------------------------------------------------------------------------------- the dune

interface Dune {
  R: number;
  H: number;
  at: (x: number, z: number) => number;
  outline: (a: number) => number;
}

/** A low, wide, irregular spill: lobed outline with a long tail, flat at the rim, lumpy on top. */
function makeDune(R: number, H: number, seed: number): Dune {
  const tailA = hash2(seed, 1, 3) * Math.PI * 2;
  const lobes = [0, 1, 2].map((i) => ({ a: hash2(seed, i, 4) * Math.PI * 2, k: 0.18 + hash2(seed, i, 5) * 0.2 }));
  const angd = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const core = (a: number): number => {
    let v = 0.72 + 0.22 * noise3(Math.cos(a) * 1.6 + seed, Math.sin(a) * 1.6, 0.5, seed);
    for (const l of lobes) v += l.k * Math.exp(-((angd(a, l.a) / 0.5) ** 2));
    return R * v;
  };
  const outline = (a: number): number => core(a) + R * 0.85 * Math.exp(-((angd(a, tailA) / 0.3) ** 2));
  const lumps = Array.from({ length: 4 }, (_, i) => {
    const a = hash2(seed, i, 6) * Math.PI * 2;
    return { x: Math.cos(a) * R * 0.3, z: Math.sin(a) * R * 0.3, k: 0.22 + hash2(seed, i, 7) * 0.3, w: R * (0.3 + hash2(seed, i, 8) * 0.18) };
  });
  const at = (x: number, z: number): number => {
    const a = Math.atan2(z, x);
    const Ro = outline(a);
    const t = Math.hypot(x, z) / Ro;
    if (t >= 1) return -0.02;
    const prof = (1 - t) * (1 - t) * (1 + 2 * t); // flat at the rim and the crest
    const thin = Math.pow(core(a) / Ro, 1.3); // the tail is a low ridge
    let h = H * prof * thin * (0.7 + 0.5 * noise3(x * 1.1 + 3, z * 1.1, 1.5, seed));
    for (const l of lumps) h += H * l.k * Math.exp(-((x - l.x) ** 2 + (z - l.z) ** 2) / (l.w * l.w)) * (1 - t) * thin;
    h += (noise3(x * 3.2, z * 3.2, 2.2, seed + 1) - 0.5) * 0.35 * H * (1 - t);
    return Math.max(0, h) - 0.01;
  };
  return { R, H, at, outline };
}

/** The base under the coins: a dark lumpy skin (coins hide most of it, the gaps read as hollows). */
function dune(s: Soup, d: Dune, pal: Palette, ns: number, nr: number, seed: number): void {
  const stops = pal.coin.map(hex);
  const cols = (x: number, z: number, y: number): RGB => {
    const e = 0.22;
    const curv = y - (d.at(x + e, z) + d.at(x - e, z) + d.at(x, z + e) + d.at(x, z - e)) / 4;
    const t = 0.08 + curv * 3 + (y / d.H) * 0.22 + (noise3(x * 9, z * 9, 7, seed) - 0.5) * 0.14;
    return ramp(stops, Math.max(0, Math.min(0.55, t)));
  };
  const grid: { p: V3; c: RGB }[][] = [];
  for (let i = 0; i <= nr; i++) {
    const row: { p: V3; c: RGB }[] = [];
    for (let k = 0; k < (i === 0 ? 1 : ns); k++) {
      const a = (k / ns) * Math.PI * 2;
      const r = (i / nr) * d.outline(a);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const y = d.at(x, z);
      row.push({ p: [x, y, z], c: cols(x, z, y) });
    }
    grid.push(row);
  }
  let n = 0;
  const flat = (...v: { p: V3; c: RGB }[]): void => {
    const m = scalec(mixc(mixc(v[0]!.c, v[1]!.c, 0.5), v[2]!.c, 0.34), 0.75 + 0.4 * hash2(seed, n++, 9));
    s.tri(v[0]!.p, v[1]!.p, v[2]!.p, m);
  };
  for (let k = 0; k < ns; k++) flat(grid[0]![0]!, grid[1]![(k + 1) % ns]!, grid[1]![k]!);
  for (let i = 1; i < nr; i++) {
    for (let k = 0; k < ns; k++) {
      const k2 = (k + 1) % ns;
      const a = grid[i]![k]!, b = grid[i]![k2]!, c = grid[i + 1]![k2]!, e = grid[i + 1]![k]!;
      flat(a, b, c);
      flat(a, c, e);
    }
  }
}

export interface HoardGeo {
  lit: BufferGeometry;
  /** Sparkles on the ridges (unlit, steady). */
  glow: BufferGeometry | null;
}

const cache = new Map<string, HoardGeo>();

/** The geometry of one hoard variant, cached and shared (callers that hand it to a disposing owner must clone it). Fine detail at `high`, a cheap pile at `low`. */
export function hoardGeometry(tier: HoardTier, colour: string | undefined, variant: number, quality: QualityLevel): HoardGeo {
  const key = `${tier}/${colour ?? 'red'}/${variant}/${quality}`;
  let out = cache.get(key);
  if (!out) cache.set(key, (out = buildHoard(tier, colour, variant, quality)));
  return out;
}

/** One hoard variant, uncached. */
export function buildHoard(tier: HoardTier, colour: string | undefined, variant: number, quality: QualityLevel): HoardGeo {
  const fine = quality === 'high';
  const low = quality === 'low';
  const sp = SPEC[tier];
  const pal = palOf(colour);
  const seed = 1000 + tier * 97 + variant * 13 + ((colour ?? 'red').charCodeAt(0) | 0) * 7;
  const q = low ? 0 : fine ? 2 : 1;
  const r = rng(seed);
  const s = new Soup();
  const d = makeDune(sp.R, sp.H, seed);
  dune(s, d, pal, sp.ns[q]!, sp.nr[q]!, seed);
  const stops = pal.coin.map(hex);

  // coins over the dune: flat discs lying on the surface (a few tilted or standing), bright on the crest, with glints
  const nOn = sp.on[q]!;
  const cr = sp.coinR * (low ? 1.3 : 1);
  for (let i = 0; i < nOn; i++) {
    const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * d.outline(a) * 0.96;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const y = d.at(x, z);
    const e = 0.15;
    const sx = (d.at(x + e, z) - d.at(x - e, z)) / (2 * e), sz = (d.at(x, z + e) - d.at(x, z - e)) / (2 * e);
    const lean = r() < 0.18 ? 0.9 + r() * 0.5 : 0.3;
    const rx = -Math.atan(sz) + (r() - 0.5) * 2 * lean, rz = Math.atan(sx) + (r() - 0.5) * 2 * lean;
    const glint = r() < 0.1;
    const u = glint ? 1 : Math.min(1, 0.3 + 0.55 * r() + (y / d.H) * 0.25 - (rr / d.outline(a)) * 0.15);
    const col = ramp(stops.slice(1), glint ? 1 : u * 0.85);
    const from = s.pos.length;
    coin(s, col, cr * (0.8 + 0.5 * r()), !low && lean > 0.8, r, r() * 1.05);
    s.place(from, { x, y: Math.max(0, y) + 0.005, z, rx, rz });
  }

  // objects, dart-thrown onto the surface (largest first so they find room)
  const cand: [number, number][] = [];
  for (let i = 0; i < 140; i++) {
    const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * d.outline(a) * 0.85;
    cand.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  const placed: { x: number; z: number; r: number }[] = [];
  const spot = (radius: number, prefer: 'high' | 'any' = 'any'): { x: number; y: number; z: number } | null => {
    let best: { x: number; y: number; z: number; sc: number } | null = null;
    for (const [x, z] of cand) {
      if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + radius)) continue;
      const y = d.at(x, z);
      const sc = prefer === 'high' ? y + r() * 0.1 : r();
      if (!best || sc > best.sc) best = { x, y, z, sc };
    }
    if (best) placed.push({ x: best.x, z: best.z, r: radius });
    return best;
  };
  const obj = (build: (z: Soup) => void, radius: number, o: { prefer?: 'high' | 'any'; sink?: number; tilt?: number; yaw?: number; lift?: number; k?: number }): void => {
    const p = spot(radius * (o.k ?? 1), o.prefer);
    if (!p) return;
    const from = s.pos.length;
    build(s);
    const t = o.tilt ?? 0.5;
    s.place(from, { x: p.x, y: p.y - (o.sink ?? 0) + (o.lift ?? 0), z: p.z, rx: (r() - 0.5) * 2 * t, rz: (r() - 0.5) * 2 * t, ry: o.yaw ?? r() * 6.28, s: o.k ?? 1 });
  };
  const seg = low ? 5 : fine ? 8 : 6;
  const gold = pal.gold, silver = pal.silver;
  const hl = (c: number, tilt = 0.7, k = 1.6): void => obj((z) => hilt(z, c, gold), 0.12, { sink: 0.0, tilt, lift: 0.32, k });
  const crownO = (): void => obj((z) => crown(z, gold, pickGem(pal, r), seg + 2), 0.26, { prefer: 'high', sink: 0.04, tilt: 0.55, k: tier === 2 ? 2.0 : 1.9 });
  const shieldO = (k: number): void => obj((z) => shield(z, 0x7a3a2a, gold, low ? 7 : fine ? 12 : 9), 0.6, { sink: 0.2 * k, tilt: 0.8, k });
  if (low) {
    if (tier === 2) { shieldO(0.7); crownO(); hl(silver); }
    else if (tier === 1) { if (variant === 1) hl(silver); else crownO(); }
    else if (variant === 1) hl(silver);
    else if (variant === 2) crownO();
  } else if (tier === 2) {
    shieldO(0.8);
    crownO();
    obj((z) => goblet(z, gold, seg), 0.13, { prefer: 'high', sink: 0.1, tilt: 0.5, k: 1.6 });
    obj((z) => goblet(z, silver, seg), 0.13, { sink: 0.1, tilt: 0.7, k: 1.6 });
    hl(silver, 0.75, 1.7);
    hl(0x8a8e98, 0.75, 1.6);
    hl(0x6a6e78, 0.75, 1.5);
  } else if (tier === 1) {
    obj((z) => goblet(z, variant === 1 ? silver : gold, seg), 0.13, { prefer: 'high', sink: 0.1, tilt: 0.5, k: 1.5 });
    if (variant !== 1) crownO();
    else shieldO(0.5);
    hl(silver, 0.75);
    if (variant === 2) hl(0x8a8e98, 0.75);
  } else {
    if (variant === 0) obj((z) => goblet(z, gold, seg - 1), 0.13, { sink: 0.1, tilt: 0.6, k: 1.5 });
    else if (variant === 2) crownO();
    hl(silver, 0.75, 1.5);
  }
  const nGems = low ? 2 + tier : sp.gems[0] + Math.floor(r() * (sp.gems[1] - sp.gems[0] + 1));
  for (let i = 0; i < nGems; i++) {
    const gr = 0.11 + r() * 0.08 + tier * 0.02;
    const col = pickGem(pal, r);
    obj((z) => gem(z, gr, col, fine), gr * 1.2, { prefer: i % 3 === 0 ? 'high' : 'any', sink: gr * 0.2, tilt: 0.7 });
  }
  // loose coins on the floor round the base, a few leaning or in little drifts
  const nLoose = sp.loose[q]!;
  for (let i = 0; i < nLoose; i++) {
    const a = r() * Math.PI * 2;
    const rr = d.outline(a) * (0.95 + r() * 0.5);
    const lean = i % 5 === 0;
    const col = ramp(stops.slice(1), 0.25 + 0.6 * r());
    const from = s.pos.length;
    coin(s, col, cr * (0.9 + 0.5 * r()), lean && !low, r, r() * 1.05);
    s.place(from, { x: Math.cos(a) * rr, y: 0.0, z: Math.sin(a) * rr, rz: lean ? 0.3 + r() * 0.5 : 0, rx: lean ? (r() - 0.5) * 0.6 : 0, ry: r() * 6.28 });
  }
  for (let i = 1; i < s.pos.length; i += 3) if (s.pos[i]! < -0.04) s.pos[i] = -0.04; // nothing sticks out under the floor
  const lit = s.geo()!;
  // sparkles: tiny octahedra on the highest ridge points (unlit, so they read as glints)
  let glow: BufferGeometry | null = null;
  if (!low && (tier > 0 || fine)) {
    const gs = new Soup(true);
    const n = tier === 2 ? 6 : tier === 1 ? 4 : 2;
    const pts = poissonDisc(rng(seed + 5), 40, d.R * 0.7, d.R * 0.45).map(([x, z]) => ({ x, z, y: d.at(x, z) })).sort((a, b) => b.y - a.y).slice(0, n);
    for (const p of pts) {
      const from = gs.pos.length;
      const rr = 0.045;
      const e: V3[] = [[rr, 0, 0], [0, 0, rr], [-rr, 0, 0], [0, 0, -rr]];
      for (let k = 0; k < 4; k++) {
        gs.tri([0, rr * 1.3, 0], e[(k + 1) % 4]!, e[k]!, [1, 1, 1]);
        gs.tri([0, -rr * 1.3, 0], e[k]!, e[(k + 1) % 4]!, [1, 1, 1]);
      }
      gs.place(from, { x: p.x, y: p.y + 0.06, z: p.z, ry: p.x * 7 });
    }
    glow = gs.geo();
  }
  return { lit, glow };
}

export const hoardTris = (g: HoardGeo): number => (g.lit.getAttribute('position').count + (g.glow?.getAttribute('position').count ?? 0)) / 3;

/**
 * The size of each hoard of a floor, by placement (same order as `list`). Piles on shallow floors are small; on the last floor the
 * boss's chamber gets two large ones (picked by cell hash) and medium ones for the rest of its ring, and a treasure room one medium.
 */
export function hoardTiers(plan: Pick<FloorPlan, 'width' | 'rooms' | 'roomIds' | 'depth'>, list: readonly PropPlacement[]): HoardTier[] {
  const roomRole = (p: PropPlacement): string | undefined => {
    const id = plan.roomIds[p.pos.y * plan.width + p.pos.x] as number;
    return id >= 0 ? plan.rooms[id]?.role : undefined;
  };
  const out: HoardTier[] = list.map(() => 0);
  if (plan.depth < 10) return out;
  const rank = (role: string): number[] =>
    list.map((p, i) => ({ i, h: hash2(p.pos.x, p.pos.y, 53) })).filter((o) => roomRole(list[o.i]!) === role).sort((a, b) => a.h - b.h).map((o) => o.i);
  if (plan.depth < 20) {
    list.forEach((p, i) => { out[i] = hash2(p.pos.x, p.pos.y, 54) < 0.4 ? 1 : 0; });
    return out;
  }
  rank('boss').forEach((i, n) => { out[i] = n < 2 ? 2 : 1; });
  rank('treasure').forEach((i, n) => { out[i] = n === 0 ? 1 : 0; });
  return out;
}

export interface HoardGroup {
  items: PropPlacement[];
  lit: BufferGeometry;
  glow: BufferGeometry | null;
  label: string;
}

/** Instancing groups of a floor's hoards: one per (size, variant). The geometry is a fresh clone (the field disposes it). */
export function hoardGroups(plan: Pick<FloorPlan, 'width' | 'rooms' | 'roomIds' | 'depth' | 'lair'>, list: readonly PropPlacement[], quality: QualityLevel): HoardGroup[] {
  const tiers = hoardTiers(plan, list);
  const colour = plan.lair?.colour;
  const by = new Map<string, PropPlacement[]>();
  list.forEach((p, i) => {
    const v = Math.min(HOARD_VARIANTS - 1, Math.floor(hash2(p.pos.x, p.pos.y, 55) * HOARD_VARIANTS));
    const k = `${tiers[i]}:${v}`;
    (by.get(k) ?? (by.set(k, []), by.get(k)!)).push(p);
  });
  return [...by].map(([k, items]) => {
    const [t, v] = k.split(':').map(Number) as [HoardTier, number];
    const g = hoardGeometry(t, colour, v, quality);
    return { items, lit: g.lit.clone(), glow: g.glow ? g.glow.clone() : null, label: `gold_pile:${t}.${v}` };
  });
}

/** Mean triangles per placement (for the tablet cap). */
export function hoardAvgTris(plan: Pick<FloorPlan, 'width' | 'rooms' | 'roomIds' | 'depth' | 'lair'>, list: readonly PropPlacement[], quality: QualityLevel): number {
  const tiers = hoardTiers(plan, list);
  let sum = 0;
  list.forEach((p, i) => {
    const v = Math.min(HOARD_VARIANTS - 1, Math.floor(hash2(p.pos.x, p.pos.y, 55) * HOARD_VARIANTS));
    sum += hoardTris(hoardGeometry(tiers[i]!, plan.lair?.colour, v, quality));
  });
  return list.length ? sum / list.length : 0;
}

import { BufferAttribute, BufferGeometry, Color, IcosahedronGeometry } from 'three';

/**
 * Procedural crystal druse: a squashed, noise-displaced rock base (lit part) with a fan of hexagonal-prism shards (glow part).
 * Each shard is a prism with an off-axis pyramidal tip, so its facets are uneven. The glow part's vertex colours are a
 * luminance ramp (dark at the root, bright at the tip) with the facet shade baked in, because that part is drawn unlit and
 * tinted per instance with the theme's crystal colour. Pure function of the seed; ~150-230 triangles in all.
 */

function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LIGHT = [0.4, 0.8, 0.45];
const LL = Math.hypot(LIGHT[0]!, LIGHT[1]!, LIGHT[2]!);

class Soup {
  pos: number[] = [];
  col: number[] = [];
  /** A triangle with per-vertex luminance; flat normal is baked into the shade. */
  tri(a: number[], b: number[], c: number[], la: number, lb: number, lc: number, jitter: number): void {
    const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!;
    const vx = c[0]! - a[0]!, vy = c[1]! - a[1]!, vz = c[2]! - a[2]!;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    const sh = 0.62 + 0.5 * Math.max(0, (nx * LIGHT[0]! + ny * LIGHT[1]! + nz * LIGHT[2]!) / LL) + jitter;
    for (const [p, l] of [[a, la], [b, lb], [c, lc]] as const) {
      this.pos.push(p[0]!, p[1]!, p[2]!);
      const v = Math.min(1.6, l * sh);
      this.col.push(v, v, v);
    }
  }
  geo(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.computeVertexNormals();
    return g;
  }
}

interface Shard {
  /** Root position and lean (radians) from vertical, towards yaw `dir`. */
  x: number; z: number; y: number; lean: number; dir: number; len: number; rad: number; sides: number; twist: number; double: boolean;
}

function addShard(s: Soup, sh: Shard, r: () => number): void {
  const { sides: n, len, rad } = sh;
  const bodyTop = len * 0.7;
  const ringBot: number[][] = [];
  const ringTop: number[][] = [];
  const ox = (r() - 0.5) * rad * 0.9;
  const oz = (r() - 0.5) * rad * 0.9;
  const cl = Math.cos(sh.lean), sl = Math.sin(sh.lean);
  const cd = Math.cos(sh.dir), sd = Math.sin(sh.dir);
  /** Local (x, y, z) -> world: tilt about the axis perpendicular to `dir`, then translate to the root. */
  const place = (lx: number, ly: number, lz: number): number[] => {
    // tilt towards +dir direction (dx = cd, dz = sd): rotate the (along, y) plane
    const along = lx * cd + lz * sd;
    const side = -lx * sd + lz * cd;
    const a2 = along * cl + ly * sl;
    const y2 = -along * sl + ly * cl;
    return [sh.x + a2 * cd - side * sd, sh.y + y2, sh.z + a2 * sd + side * cd];
  };
  for (let i = 0; i < n; i++) {
    const a = sh.twist + (i / n) * Math.PI * 2;
    const wob = 1 + (((i * 7) % 5) - 2) * 0.05;
    ringBot.push(place(Math.cos(a) * rad * wob, 0, Math.sin(a) * rad * wob));
    ringTop.push(place(Math.cos(a) * rad * 0.94 * wob, bodyTop, Math.sin(a) * rad * 0.94 * wob));
  }
  const tip = place(ox, len, oz);
  const bot = place(-ox * 0.6, -len * 0.3, -oz * 0.6);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const jt = (r() - 0.5) * 0.14;
    const root = sh.double ? 0.8 : 0.3;
    s.tri(ringBot[i]!, ringBot[j]!, ringTop[j]!, root, root, 0.82, jt);
    s.tri(ringBot[i]!, ringTop[j]!, ringTop[i]!, root, 0.82, 0.82, jt);
    s.tri(ringTop[i]!, ringTop[j]!, tip, 0.9, 0.9, 1.3, (r() - 0.5) * 0.22);
    if (sh.double) s.tri(ringBot[j]!, ringBot[i]!, bot, 0.8, 0.8, 1.2, (r() - 0.5) * 0.2);
  }
}

export interface CrystalGeo {
  lit: BufferGeometry;
  glow: BufferGeometry;
}

/** One cluster: dominant shard, a few medium, several small satellites fanned outwards on a rock base. `rock` is the base colour. */
export function crystalCluster(seed: number, rock: number): CrystalGeo {
  const r = rng(seed * 7919 + 13);
  const soup = new Soup();
  const count = 8 + Math.floor(r() * 4);
  for (let i = 0; i < count; i++) {
    const big = i === 0;
    // log-normal-ish lengths: one dominant, a few medium, rest small
    const len = big ? 1.5 + r() * 0.3 : i < 4 ? 0.8 + r() * 0.4 : 0.3 + r() * 0.35;
    const dir = big ? r() * 6.28 : (i / count) * 6.28 + r() * 0.6;
    const out = big ? 0 : 0.18 + r() * 0.22 + (i >= 4 ? 0.1 : 0);
    const lean = big ? 0.08 + r() * 0.12 : (0.2 + r() * 0.6) * (1.2 - len / 2);
    const rad = Math.max(0.07, len * (0.12 + r() * 0.07));
    const double = !big && i > 4 && r() < 0.35;
    addShard(
      soup,
      {
        x: Math.cos(dir) * out,
        z: Math.sin(dir) * out,
        y: 0.06,
        lean,
        dir,
        len: double ? len * 0.8 : len,
        rad,
        sides: big ? 6 : r() < 0.2 ? 5 : r() < 0.15 ? 4 : 6,
        twist: r() * 3,
        double,
      },
      r,
    );
  }
  // rock base: squashed noise-displaced low icosphere, half sunk
  const ico = new IcosahedronGeometry(0.5, 1).toNonIndexed();
  const p = ico.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  const base = new Color(rock);
  for (let i = 0; i < p.count; i += 3) {
    const jit = 0.85 + r() * 0.3;
    for (let k = 0; k < 3; k++) {
      const x = p.getX(i + k), y = p.getY(i + k), z = p.getZ(i + k);
      const d = 1 + Math.sin(x * 9 + seed) * 0.18 + Math.cos(z * 7 - seed) * 0.15;
      p.setXYZ(i + k, x * d * 1.15, y * 0.42 * d + 0.04, z * d * 1.15);
      const sh = jit * (0.8 + 0.3 * Math.min(1, Math.max(0, (y + 0.5) * 1.4)));
      col[(i + k) * 3] = base.r * sh;
      col[(i + k) * 3 + 1] = base.g * sh;
      col[(i + k) * 3 + 2] = base.b * sh;
    }
  }
  ico.setAttribute('color', new BufferAttribute(col, 3));
  ico.deleteAttribute('uv');
  ico.computeVertexNormals();
  return { lit: ico, glow: soup.geo() };
}

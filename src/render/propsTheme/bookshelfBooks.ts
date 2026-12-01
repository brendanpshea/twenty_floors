import { Color, IcosahedronGeometry, InstancedMesh, Matrix4 } from 'three';
import type { BufferGeometry, Material } from 'three';
import type { PropPlacement, QualityLevel, ThemeId } from '../../core/types';
import { Soup, lathe, lift, mixc, rgb, rng, scalec } from '../procgeoTheme';
import type { RGB, V3 } from '../procgeoTheme';
import { hash2 } from '../util';

/**
 * Books for the bookcase models (Quaternius Bookcase_2 and its low copy): the pack's shelves are empty frames, so each placement gets
 * generated contents in the frame's openings: rows of books of varied height, thickness and colour, a leaning one, gaps, a stack
 * lying flat, and now and then a scroll bundle, skull, candle stub or jar. A few cached variants per theme and quality are merged
 * into one geometry each and drawn instanced over the model with the model's own matrix, so a library's ~90 shelves cost
 * a handful of draw calls. Pure functions of (theme, quality, variant).
 */

interface ShelfSpec {
  /** Clear width of an opening, x from -w to +w. */
  hw: number;
  /** Back and front of the usable depth (z). */
  zBack: number;
  zFront: number;
  /** Rows: top of the board and the clear height above it. */
  rows: { y: number; gap: number }[];
}

/** Measured on the baked variant geometry (scale 0.8): four openings between the boards, the top one low. */
const BOOKCASE: ShelfSpec = {
  hw: 0.455,
  zBack: -0.065,
  zFront: 0.105,
  rows: [{ y: 0.63, gap: 0.235 }, { y: 0.94, gap: 0.235 }, { y: 1.24, gap: 0.245 }, { y: 1.55, gap: 0.13 }],
};

/**
 * The low tier's procedural bookcase frame (props.ts `bookshelfFrame`, books left out): double-sided, so the same openings are
 * filled on both faces of the central back panel. Rows sit on the frame's four boards, the opening reaching the board above.
 */
export const PROC_SHELF = 'Proc';
const PROC: ShelfSpec = {
  hw: 0.83,
  zBack: 0.015,
  zFront: 0.3,
  rows: [{ y: 0.19, gap: 0.46 }, { y: 0.72, gap: 0.46 }, { y: 1.25, gap: 0.46 }, { y: 1.78, gap: 0.46 }],
};

/** Models that get books (the cabinet has doors). */
const SHELVES: Record<string, ShelfSpec> = { Bookcase_2: BOOKCASE, Bookcase_2_lo: BOOKCASE, [PROC_SHELF]: PROC };

export const hasBooks = (node: string): boolean => node in SHELVES;

/** Variants per quality: low (the procedural stand-in's only, kept chunky and cheap), medium and high. */
export const BOOK_VARIANTS: Record<QualityLevel, number> = { low: 2, medium: 6, high: 8 };
/** Triangle budget of one shelf's books. */
export const BOOK_BUDGET: Record<QualityLevel, number> = { low: 150, medium: 300, high: 350 };

const LEATHER = [0x5a3a24, 0x74492a, 0x3e2a1c, 0x86603a];
const RED = [0x6a1f22, 0x7e2a28, 0x5a1a24];
const GREEN = [0x2e4a34, 0x3c5a3a, 0x2a3e2e];
const NAVY = [0x24304e, 0x2e3e62, 0x1e2a44];
const MISC = [0x8a6a30, 0xb8a47a, 0x5e4268, 0x4a4a58];
const BRIGHT = [0xc83a2a, 0xd6a02a, 0x2a86b8, 0xe0d8b8, 0x3a9a6a];

/** Theme colouring: the muted palette is moved this far toward the colour (the cold and rotten themes shift their books). */
const THEME_SHIFT: Partial<Record<ThemeId, [number, number]>> = {
  ice: [0x3a5a88, 0.3], hell: [0x7a1410, 0.3], fungal: [0x2a6a5a, 0.25], sewers: [0x3a5a3a, 0.25], marsh: [0x4a5a30, 0.25], forest: [0x3a5a2a, 0.2],
  crypt: [0x4a4a62, 0.25], depths: [0x30386a, 0.25], lair: [0x7a2a14, 0.2], foundry: [0x6a3a1a, 0.2], peaks: [0x4a5a7a, 0.2], ruin: [0x5a5a40, 0.2],
};

function spineColour(theme: ThemeId, r: () => number): number {
  const x = r();
  const pick = (a: number[]): number => a[Math.floor(r() * a.length) % a.length]!;
  if (x < 0.1) return pick(BRIGHT);
  const base = x < 0.38 ? pick(LEATHER) : x < 0.55 ? pick(RED) : x < 0.7 ? pick(GREEN) : x < 0.85 ? pick(NAVY) : pick(MISC);
  const sh = THEME_SHIFT[theme];
  const c = sh ? mixc(rgb(base), rgb(sh[0]), sh[1]) : rgb(base);
  return rgbToHex(c);
}

const rgbToHex = (c: RGB): number => new Color().setRGB(c[0], c[1], c[2], 'srgb-linear').getHex();

interface BookStyle {
  c: RGB;
  top: RGB;
  band: RGB;
}
function style(theme: ThemeId, r: () => number): BookStyle {
  const hexc = lift(spineColour(theme, r), 0.12);
  const c = rgb(hexc);
  const gold = r() < 0.5;
  return { c, top: scalec(c, 0.72), band: gold ? rgb(0xc8a850) : mixc(c, [1, 1, 1], 0.4) };
}

/** A book standing with its bottom-left-back corner at the origin: spine (+z) in up to three strips, top, and the ends given. */
function book(s: Soup, w: number, h: number, d: number, st: BookStyle, sides: { l: boolean; r: boolean }, banded: boolean): void {
  const dark = scalec(st.c, 0.82);
  if (banded) {
    const y1 = h * 0.74, y2 = h * 0.84;
    s.quad([0, 0, d], [w, 0, d], [w, y1, d], [0, y1, d], dark, dark, st.c, st.c);
    s.quad([0, y1, d], [w, y1, d], [w, y2, d], [0, y2, d], st.band);
    s.quad([0, y2, d], [w, y2, d], [w, h, d], [0, h, d], st.c);
  } else s.quad([0, 0, d], [w, 0, d], [w, h, d], [0, h, d], dark, dark, st.c, st.c);
  s.quad([0, h, d], [w, h, d], [w, h, 0], [0, h, 0], st.top);
  if (sides.l) s.quad([0, 0, 0], [0, 0, d], [0, h, d], [0, h, 0], scalec(st.c, 0.8));
  if (sides.r) s.quad([w, 0, d], [w, 0, 0], [w, h, 0], [w, h, d], scalec(st.c, 0.8));
}

/** A book lying flat, spine toward the front: all four visible faces. */
function flatBook(s: Soup, w: number, h: number, d: number, st: BookStyle): void {
  book(s, w, h, d, st, { l: true, r: true }, false);
}

function extra(s: Soup, kind: number, r: () => number): number {
  // returns the width it needs
  const from = s.pos.length;
  if (kind === 0) {
    // scroll bundle: three rolls lying along x
    for (const [dy, dz, k] of [[0.03, 0.0, 0], [0.03, 0.065, 1], [0.08, 0.032, 2]] as const) {
      const f = s.pos.length;
      lathe(s, [[0.032, 0], [0.032, 0.2]], 5, { color: (t) => (t < 0.08 || t > 0.92 ? rgb(0xa88a58) : rgb(k === 2 ? 0xe0d4b0 : 0xd0c298)), capTop: true });
      s.place(f, { y: dy, z: dz, rz: -Math.PI / 2, x: 0.2 });
    }
    s.place(from, { z: -0.0 });
    return 0.2;
  }
  if (kind === 1) {
    // skull
    const g = new IcosahedronGeometry(0.055, 0).toNonIndexed();
    const p = g.getAttribute('position');
    const bone = rgb(0xd8d0b8);
    for (let i = 0; i < p.count; i += 3) {
      const v = (j: number): V3 => [p.getX(i + j) * 0.95, p.getY(i + j) * 1.0 + 0.06, p.getZ(i + j) * 1.1];
      s.tri(v(0), v(1), v(2), scalec(bone, 0.85 + 0.2 * hash2(i, 3, 5)));
    }
    g.dispose();
    s.quad([-0.03, 0.0, 0.05], [0.03, 0.0, 0.05], [0.03, 0.035, 0.05], [-0.03, 0.035, 0.05], scalec(bone, 0.7)); // jaw
    s.quad([-0.035, 0.07, 0.052], [-0.012, 0.07, 0.056], [-0.012, 0.09, 0.056], [-0.035, 0.09, 0.052], rgb(0x1e1a16)); // eye sockets
    s.quad([0.012, 0.07, 0.056], [0.035, 0.07, 0.052], [0.035, 0.09, 0.052], [0.012, 0.09, 0.056], rgb(0x1e1a16));
    s.place(from, { x: 0.07, z: 0.04, ry: (r() - 0.5) * 0.6 });
    return 0.14;
  }
  if (kind === 2) {
    // candle stub on a saucer
    lathe(s, [[0.07, 0], [0.075, 0.014]], 6, { color: () => rgb(0xb89848), capTop: true });
    const f = s.pos.length;
    lathe(s, [[0.028, 0.014], [0.026, 0.1]], 6, { color: (t) => rgb(t > 0.7 ? 0xe8dcb8 : 0xd8c898), capTop: true });
    s.place(f, { x: 0.0 });
    s.place(from, { x: 0.08, z: 0.04 });
    return 0.16;
  }
  // jar
  const glass = mixc(rgb(0x4a7a5a), rgb(0xc8a040), r() < 0.5 ? 0 : 1);
  lathe(s, [[0.04, 0], [0.056, 0.035], [0.056, 0.1], [0.034, 0.125], [0.036, 0.15]], 6, { color: (t) => (t > 0.95 ? rgb(0x6a4a2a) : glass), capTop: true });
  s.place(from, { x: 0.07, z: 0.04 });
  return 0.14;
}

function shelfBooks(theme: ThemeId, quality: QualityLevel, variant: number, spec: ShelfSpec, thick: number, s = new Soup()): Soup {
  const r = rng(hashSeed(theme, quality, variant));
  const low = quality === 'low';
  const nRows = spec.rows.length;
  // which row carries the oddity, and the stack
  const oddRow = r() < 0.2 && !low ? Math.floor(r() * 3) : -1;
  const stackRow = r() < 0.7 ? Math.floor(r() * 3) : -1;
  spec.rows.forEach((row, ri) => {
    const x0 = -spec.hw + 0.01;
    let xa = x0, xb = spec.hw - 0.01;
    const side = r() < 0.5 ? -1 : 1;
    // reserved end: a flat stack or an oddity
    if (ri === stackRow && row.gap > 0.2) {
      const n = low ? 2 : 2 + Math.floor(r() * 2);
      const sw = 0.2 + r() * 0.07;
      const cx = side < 0 ? xa + sw / 2 + 0.01 : xb - sw / 2 - 0.01;
      let y = row.y;
      for (let i = 0; i < n; i++) {
        const th = 0.032 + r() * 0.025, w = sw * (0.82 + r() * 0.18), d = 0.12 + r() * 0.04;
        const f = s.pos.length;
        flatBook(s, w, th, d, style(theme, r));
        s.place(f, { x: cx - w / 2 + (r() - 0.5) * 0.03, y, z: spec.zBack + 0.02 + r() * 0.015, ry: Math.abs(r() - 0.5) * 0.2 });
        y += th;
      }
      if (side < 0) xa += sw + 0.03;
      else xb -= sw + 0.03;
    } else if (ri === oddRow) {
      const f = s.pos.length;
      const w = extra(s, Math.floor(r() * 4), r);
      s.place(f, { x: side < 0 ? xa + 0.02 : xb - w - 0.02, y: row.y, z: spec.zBack + 0.03 });
      if (side < 0) xa += w + 0.04;
      else xb -= w + 0.04;
    }
    // the run of books
    let x = xa;
    let prevGap = true;
    let guard = 0;
    while (x < xb - 0.04 && guard++ < 40) {
      const gapNow = !prevGap && r() < 0.09;
      if (gapNow) {
        // a gap, and the book after it leans into it
        const g = 0.07 + r() * 0.08;
        const t = (0.05 + r() * 0.05) * thick, h = row.gap * (0.7 + r() * 0.25), d = 0.12 + r() * 0.04;
        const lean = Math.min(0.4, Math.asin(Math.min(0.9, (g * 0.85) / h)));
        if (x + g + t + 0.02 < xb) {
          const f = s.pos.length;
          book(s, t, h, d, style(theme, r), { l: true, r: true }, t > 0.06);
          s.place(f, { x: x + g, y: row.y, z: spec.zBack + 0.015, rz: lean });
          x += g + t * 1.05 + 0.01;
          prevGap = false;
          continue;
        }
        break;
      }
      const t = (0.045 + r() * 0.055) * thick;
      if (x + t > xb) break;
      // heights between 60% and 100% of the opening (a few crowd the board above)
      const h = Math.min(row.gap - 0.012, row.gap * (0.6 + r() * 0.4));
      const d = 0.12 + r() * 0.04;
      const f = s.pos.length;
      const nextEnd = x + t * 2 + 0.05 >= xb;
      book(s, t, h, d, style(theme, r), { l: prevGap, r: nextEnd }, t > 0.062 && h > 0.14);
      s.place(f, { x, y: row.y, z: spec.zBack + 0.015 + (r() < 0.2 ? 0.015 : 0) });
      x += t + 0.002;
      prevGap = false;
    }
    void nRows;
  });
  return s;
}

const hashSeed = (theme: ThemeId, quality: QualityLevel, variant: number): number => {
  let h = variant * 7919 + (quality === 'low' ? 11 : quality === 'medium' ? 23 : 37);
  for (let i = 0; i < theme.length; i++) h = (Math.imul(h, 31) + theme.charCodeAt(i)) | 0;
  return h >>> 0;
};

const cache = new Map<string, BufferGeometry>();

/** One book-contents variant for a bookcase model, uncached. Rebuilt chunkier until it fits the budget. */
export function buildBookGeometry(theme: ThemeId, node: string, variant: number, quality: QualityLevel): BufferGeometry | null {
  const spec = SHELVES[node];
  if (!spec) return null;
  const budget = BOOK_BUDGET[quality];
  let thick = quality === 'low' ? 1.9 : 1.0;
  const make = (): Soup => {
    const s = shelfBooks(theme, quality, variant, spec, thick);
    if (node === PROC_SHELF) {
      const from = s.pos.length;
      shelfBooks(theme, quality, variant + 50, spec, thick, s);
      s.place(from, { ry: Math.PI }); // the other face of the case
    }
    return s;
  };
  let s = make();
  for (let i = 0; i < 16 && s.pos.length / 9 > budget; i++) {
    thick *= 1.1;
    s = make();
  }
  return s.geo();
}

/** The cached, shared geometry of a variant (never dispose it). */
export function bookGeometry(theme: ThemeId, node: string, variant: number, quality: QualityLevel): BufferGeometry | null {
  const key = `${theme}/${node}/${quality}/${variant}`;
  let g = cache.get(key);
  if (!g) {
    g = buildBookGeometry(theme, node, variant, quality) ?? undefined;
    if (g) cache.set(key, g);
  }
  return g ?? null;
}

export const bookVariantOf = (p: PropPlacement, quality: QualityLevel): number => Math.min(BOOK_VARIANTS[quality] - 1, Math.floor(hash2(p.pos.x, p.pos.y, 49) * BOOK_VARIANTS[quality]));

/** Mean triangles of one shelf's books for this model (0 when it holds none). */
export function bookTris(theme: ThemeId, node: string, quality: QualityLevel): number {
  if (!hasBooks(node)) return 0;
  let sum = 0;
  for (let v = 0; v < BOOK_VARIANTS[quality]; v++) sum += bookGeometry(theme, node, v, quality)!.getAttribute('position').count / 3;
  return sum / BOOK_VARIANTS[quality];
}

const _m = new Matrix4();
const _c = new Color();

/** Instanced meshes of the books over a model group: the shelf instances' own matrices and colours, one mesh per variant used. */
export function bookMeshes(lit: InstancedMesh, node: string, items: readonly PropPlacement[], theme: ThemeId, quality: QualityLevel, mat: Material): InstancedMesh[] {
  const by = new Map<number, number[]>();
  items.forEach((p, i) => {
    const v = bookVariantOf(p, quality);
    (by.get(v) ?? (by.set(v, []), by.get(v)!)).push(i);
  });
  const out: InstancedMesh[] = [];
  for (const [v, idx] of by) {
    const geo = bookGeometry(theme, node, v, quality);
    if (!geo) continue;
    const m = new InstancedMesh(geo, mat, idx.length);
    idx.forEach((si, j) => {
      lit.getMatrixAt(si, _m);
      m.setMatrixAt(j, _m);
      if (lit.instanceColor) {
        lit.getColorAt(si, _c);
        m.setColorAt(j, _c);
      }
    });
    m.userData.label = `bookshelf+books#${v}`;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.frustumCulled = false;
    m.receiveShadow = true;
    out.push(m);
  }
  return out;
}

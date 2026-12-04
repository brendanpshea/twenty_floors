/**
 * Procedural abstract pictures for Picture Lock, in the manner of early twentieth century formalism: each style below is a small
 * grammar that composes a few deliberate elements (bars, blocks, a disc, a wedge, nested squares, steps) with an eye to balance,
 * rather than scattering tiles. De Stijl style grids, Suprematist floating shapes, Bauhaus shapes and nested squares, Constructivist
 * diagonals, Art Deco steps and chevrons, faceted cubist still lifes (overlapping XOR planes), flat bold figures built from crescents and
 * planes, and drip tangles (smooth meandering lines laid over a half-field), each in its own grammar and not after any particular work.
 *
 * The generator is pure: (style, side, colour, seed) always draws the same picture and the same title. A picture is only offered once
 * it has passed `abstractIssues` here (density, no crosses, stars or speckle) and, in tools/curateAbstract.ts, the solver (unique,
 * solved by line logic alone); the offered seeds are listed in abstractCurated.ts and the tests re-check every one.
 *
 * No cross shapes, no stars, no letters, no real-world symbols: the grammars never make a plus or an X, and `abstractIssues` rejects
 * any picture that happens to contain one.
 */
import { Rng, hashSeed } from '../core/rng';
import { ABSTRACT_CURATED } from './abstractCurated';

export type AbstractStyle = 'stijl' | 'supre' | 'bauhaus' | 'albers' | 'constr' | 'deco' | 'cubist' | 'figure' | 'drip';
export const ABSTRACT_STYLES: readonly AbstractStyle[] = ['stijl', 'supre', 'bauhaus', 'albers', 'constr', 'deco', 'cubist', 'figure', 'drip'];

/** The density window an abstract picture keeps to (the game's own window for painted pictures). */
/** The smallest board a style is offered on: the diagonal and floating grammars need room to read as intended. */
export const STYLE_MIN_SIDE: Record<AbstractStyle, number> = { stijl: 5, albers: 5, bauhaus: 5, supre: 5, constr: 8, deco: 7, cubist: 8, figure: 10, drip: 12 };

export const ABSTRACT_DENSITY = { min: 0.4, max: 0.65 };

export interface Ink {
  hex: string;
  name: string;
}
const BLACK: Ink = { hex: '#1f1c1a', name: 'black' };
const RED: Ink = { hex: '#c3281f', name: 'red' };
const BLUE: Ink = { hex: '#1c4a9b', name: 'blue' };
const YELLOW: Ink = { hex: '#e3a91c', name: 'yellow' };
const OCHRE: Ink = { hex: '#c0832a', name: 'ochre' };
const RUST: Ink = { hex: '#92391f', name: 'rust' };
const GREY: Ink = { hex: '#7f7a73', name: 'grey' };
const TEAL: Ink = { hex: '#1f6f78', name: 'teal' };
const UMBER: Ink = { hex: '#6a5443', name: 'umber' };
const SILVER: Ink = { hex: '#a3abb0', name: 'silver' };

/** Period palettes: primaries with black, ochre earths, the constructivist red and black. Ordered by role (main ink first). */
const PALETTES: readonly (readonly Ink[])[] = [
  [BLACK, RED, BLUE],
  [BLACK, YELLOW, RED],
  [RED, BLUE, BLACK],
  [BLUE, RED, YELLOW],
  [BLACK, BLUE, YELLOW],
  [BLACK, OCHRE, RUST],
  [OCHRE, BLACK, RUST],
  [RED, BLACK, GREY],
  [BLACK, RED, GREY],
  [BLACK, TEAL, YELLOW],
];

/** Palettes of the styles that keep to their own (earth tones for the faceted still lifes, black with a silver or yellow ink for the drips). */
const STYLE_PALETTES: Partial<Record<AbstractStyle, readonly (readonly Ink[])[]>> = {
  cubist: [[BLACK, OCHRE, UMBER], [BLACK, UMBER, OCHRE], [BLACK, OCHRE, GREY]],
  figure: [[BLACK, RED, OCHRE], [BLUE, BLACK, OCHRE], [BLACK, TEAL, YELLOW], [BLACK, BLUE, OCHRE]],
  drip: [[BLACK, SILVER, YELLOW], [BLACK, YELLOW, RED], [BLACK, SILVER, RED], [BLACK, YELLOW, SILVER]],
};

export interface AbstractPicture {
  style: AbstractStyle;
  side: number;
  colour: boolean;
  seed: number;
  /** Row-major: 0 paper, 1..3 an ink (always 1 in one-colour pictures). */
  cells: number[];
  /** The inks, in order: ink 1 first. One-colour pictures have one. */
  inks: Ink[];
  /** The gallery title shown with the reveal, without the full stop: "Composition in black, no. 7". */
  title: string;
  /** The grammar's variant ("inset", "stripes"): the curation keeps a mix. */
  form: string;
}

// ---------------------------------------------------------------------------
// Canvas
// ---------------------------------------------------------------------------

class Canvas {
  readonly a: number[];
  constructor(readonly n: number) {
    this.a = new Array<number>(n * n).fill(0);
  }
  get(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.n || y >= this.n ? 0 : (this.a[y * this.n + x] as number);
  }
  set(x: number, y: number, ink: number): void {
    if (x >= 0 && y >= 0 && x < this.n && y < this.n) this.a[y * this.n + x] = ink;
  }
  /** Cells x0..x1-1, y0..y1-1. */
  rect(x0: number, y0: number, x1: number, y1: number, ink: number): void {
    for (let y = Math.max(0, y0); y < Math.min(this.n, y1); y++) for (let x = Math.max(0, x0); x < Math.min(this.n, x1); x++) this.a[y * this.n + x] = ink;
  }
  /** Cells whose centre is within r of (cx, cy) (cell units; the centre of cell (0,0) is 0.5, 0.5). */
  disc(cx: number, cy: number, r: number, ink: number): void {
    for (let y = 0; y < this.n; y++) for (let x = 0; x < this.n; x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r + 1e-9) this.a[y * this.n + x] = ink;
  }
  /** A disc in the box x0..x0+d, y0..y0+d (d tiles across): the cells whose centres lie within d / 2 of the middle. */
  discBox(x0: number, y0: number, d: number, ink: number): void {
    this.disc(x0 + d / 2, y0 + d / 2, d / 2, ink);
  }
  /** A convex polygon (cell units), by cell centres. */
  poly(pts: readonly (readonly [number, number])[], ink: number): void {
    for (let y = 0; y < this.n; y++) {
      for (let x = 0; x < this.n; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        let pos = false;
        let neg = false;
        for (let i = 0; i < pts.length; i++) {
          const [ax, ay] = pts[i] as readonly [number, number];
          const [bx, by] = pts[(i + 1) % pts.length] as readonly [number, number];
          const cr = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
          if (cr > 1e-9) pos = true;
          else if (cr < -1e-9) neg = true;
        }
        if (!(pos && neg)) this.a[y * this.n + x] = ink;
      }
    }
  }
  /** The cells a mask covers (every cell in `other` that is inked). */
  count(): number {
    return this.a.reduce((s, v) => s + (v > 0 ? 1 : 0), 0);
  }
  /** Mirror the left half onto the right. */
  mirror(): void {
    for (let y = 0; y < this.n; y++) for (let x = 0; x < Math.floor(this.n / 2); x++) this.a[y * this.n + (this.n - 1 - x)] = this.a[y * this.n + x] as number;
  }
  /** Is any cell within `gap` (Chebyshev) of the cells of `other` filled here? */
  near(other: Canvas, gap: number): boolean {
    for (let y = 0; y < this.n; y++) {
      for (let x = 0; x < this.n; x++) {
        if ((other.a[y * this.n + x] as number) === 0) continue;
        for (let dy = -gap; dy <= gap; dy++) for (let dx = -gap; dx <= gap; dx++) if (this.get(x + dx, y + dy) > 0) return true;
      }
    }
    return false;
  }
  /** Draw `layer` over this, in its own ink where it has ink. */
  over(layer: Canvas): void {
    for (let i = 0; i < this.a.length; i++) if ((layer.a[i] as number) > 0) this.a[i] = layer.a[i] as number;
  }
  /** Centre of ink mass, in cell units. */
  centroid(): [number, number] {
    let sx = 0;
    let sy = 0;
    let m = 0;
    for (let y = 0; y < this.n; y++) {
      for (let x = 0; x < this.n; x++) {
        if ((this.a[y * this.n + x] as number) > 0) {
          sx += x + 0.5;
          sy += y + 0.5;
          m++;
        }
      }
    }
    return m === 0 ? [this.n / 2, this.n / 2] : [sx / m, sy / m];
  }
}

// ---------------------------------------------------------------------------
// Checks every offered picture passes
// ---------------------------------------------------------------------------

/** Same-ink 4-connected components of inked cells: [ink, size] each. */
function components(cells: readonly number[], n: number): { ink: number; size: number }[] {
  const seen = new Array<boolean>(cells.length).fill(false);
  const out: { ink: number; size: number }[] = [];
  for (let s = 0; s < cells.length; s++) {
    if (seen[s] || (cells[s] as number) === 0) continue;
    const ink = cells[s] as number;
    const stack = [s];
    seen[s] = true;
    let size = 0;
    while (stack.length) {
      const i = stack.pop() as number;
      size++;
      const x = i % n;
      const y = Math.floor(i / n);
      for (const j of [x > 0 ? i - 1 : -1, x < n - 1 ? i + 1 : -1, y > 0 ? i - n : -1, y < n - 1 ? i + n : -1]) {
        if (j >= 0 && !seen[j] && cells[j] === ink) {
          seen[j] = true;
          stack.push(j);
        }
      }
    }
    out.push({ ink, size });
  }
  return out;
}

/**
 * Does the one-colour footprint hold a plus or an X: a cross whose four arms (strips of width t) meet in a t x t centre with the four
 * corner cells beside the centre empty? Used to keep every picture free of cross shapes.
 */
export function hasCross(filled: readonly boolean[], n: number): boolean {
  const at = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < n && y < n && (filled[y * n + x] as boolean);
  const all = (x0: number, y0: number, w: number, h: number): boolean => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (!at(x, y)) return false;
    return true;
  };
  for (let t = 1; t <= 3; t++) {
    for (let y = 0; y + 3 * t <= n; y++) {
      for (let x = 0; x + 3 * t <= n; x++) {
        // a t x t centre, a t-wide strip on each side, the four t x t corners empty
        if (!all(x + t, y + t, t, t) || !all(x + t, y, t, t) || !all(x + t, y + 2 * t, t, t) || !all(x, y + t, t, t) || !all(x + 2 * t, y + t, t, t)) continue;
        let corners = true;
        for (const [cx, cy] of [[x, y], [x + 2 * t, y], [x, y + 2 * t], [x + 2 * t, y + 2 * t]] as const) {
          for (let yy = cy; yy < cy + t; yy++) for (let xx = cx; xx < cx + t; xx++) if (at(xx, yy)) corners = false;
        }
        if (corners) return true;
      }
    }
  }
  // an X: centre cell, its four diagonal neighbours, the four orthogonal neighbours empty
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      if (at(x, y) && at(x - 1, y - 1) && at(x + 1, y - 1) && at(x - 1, y + 1) && at(x + 1, y + 1) && !at(x - 1, y) && !at(x + 1, y) && !at(x, y - 1) && !at(x, y + 1)) return true;
    }
  }
  return false;
}

/**
 * A small blob that reads as a plus: its bounding box is at most 5 x 5, the four corners of the box are empty and it fills at most
 * about 85 % of the box (a 4 or 5 tile disc, a stubby cross). Larger discs and squares pass.
 */
export function hasPlusBlob(cells: readonly number[], n: number): boolean {
  const seen = new Array<boolean>(cells.length).fill(false);
  for (let s = 0; s < cells.length; s++) {
    if (seen[s] || (cells[s] as number) === 0) continue;
    const stack = [s];
    seen[s] = true;
    const members: number[] = [];
    while (stack.length) {
      const i = stack.pop() as number;
      members.push(i);
      const x = i % n;
      const y = Math.floor(i / n);
      for (const j of [x > 0 ? i - 1 : -1, x < n - 1 ? i + 1 : -1, y > 0 ? i - n : -1, y < n - 1 ? i + n : -1]) {
        if (j >= 0 && !seen[j] && (cells[j] as number) > 0) {
          seen[j] = true;
          stack.push(j);
        }
      }
    }
    const xs = members.map((i) => i % n);
    const ys = members.map((i) => Math.floor(i / n));
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const y0 = Math.min(...ys);
    const y1 = Math.max(...ys);
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    if (w > 5 || h > 5 || w < 3 || h < 3) continue;
    const has = (x: number, y: number): boolean => members.includes(y * n + x);
    if (!has(x0, y0) && !has(x1, y0) && !has(x0, y1) && !has(x1, y1) && members.length <= 0.86 * w * h) return true;
  }
  return false;
}

/** Why a picture is not fit to offer (empty: fine). Density, speckle, crosses. */
export function abstractIssues(cells: readonly number[], n: number): string[] {
  const issues: string[] = [];
  const total = cells.length;
  const on = cells.filter((v) => v > 0).length;
  if (on < Math.ceil(total * ABSTRACT_DENSITY.min) || on > Math.floor(total * ABSTRACT_DENSITY.max)) issues.push('density');
  const minComp = n >= 8 ? 4 : 3;
  const comps = components(cells, n);
  if (comps.some((c) => c.size < minComp)) issues.push('speckle');
  // a single empty cell shut in on all four sides is speckle too
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      const i = y * n + x;
      if (cells[i] === 0 && cells[i - 1] !== 0 && cells[i + 1] !== 0 && cells[i - n] !== 0 && cells[i + n] !== 0) issues.push('pinhole');
    }
  }
  if (hasPlusBlob(cells, n)) issues.push('plus');
  if (hasCross(cells.map((v) => v > 0), n) || hasCross(cells.map((v) => v === 0), n)) issues.push('cross');
  // the empty ground must not be broken into crumbs either: every empty region at least as big as the speckle bound
  const empty = components(cells.map((v) => (v === 0 ? 1 : 0)), n);
  if (empty.some((c) => c.size < minComp)) issues.push('crumb');
  return issues;
}

// ---------------------------------------------------------------------------
// Helpers for the grammars
// ---------------------------------------------------------------------------

const golden = (r: Rng): number => (r.chance(0.5) ? 0.382 : 0.618) + r.range(-0.04, 0.04);
const roundTo = (v: number): number => Math.round(v);
/** A disc's diameter in tiles: even from 6 up, because an odd disc has three-wide tips and reads as a plus. */
const evenD = (d: number): number => (d <= 6 ? 6 : d % 2 === 0 ? d : d + 1);

const NUM = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const numWord = (k: number): string => NUM[k] ?? String(k);
const CAP = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** What a grammar returns: the canvas (ink roles 1..3) and the gallery title. */
interface Draft {
  c: Canvas;
  /** Which variant of the grammar made it (the curation keeps a mix of them). */
  form: string;
  title: string;
}

type StyleFn = (n: number, colour: boolean, r: Rng, inks: readonly Ink[], no: number) => Draft | null;

const inkName = (inks: readonly Ink[], role: number): string => (inks[role - 1] as Ink).name;

// --- De Stijl: a few straight cuts into unequal rectangles ---------------------------------------------------------------

interface Rc {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
interface Bar extends Rc {
  vertical: boolean;
}

/** Guillotine cuts into unequal rectangles with gutters (so every junction is a T, never a crossing). */
function stijlCuts(n: number, r: Rng, target: number, gw: number): { rects: Rc[]; bars: Bar[] } | null {
  const rects: Rc[] = [{ x0: 0, y0: 0, x1: n, y1: n }];
  const bars: Bar[] = [];
  const minD = n <= 9 ? 2 : 3;
  for (let guard = 0; rects.length < target && guard < 30; guard++) {
    const sorted = [...rects].sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0));
    const rc = r.chance(0.7) ? (sorted[0] as Rc) : (sorted[Math.min(1, sorted.length - 1)] as Rc);
    const w = rc.x1 - rc.x0;
    const h = rc.y1 - rc.y0;
    const vertical = w === h ? r.chance(0.5) : w > h; // a vertical cut splits the width
    const len = vertical ? w : h;
    if (len < 2 * minD + gw) continue;
    let pos = roundTo(len * golden(r));
    pos = Math.max(minD, Math.min(len - gw - minD, pos));
    if (vertical) {
      bars.push({ x0: rc.x0 + pos, y0: rc.y0, x1: rc.x0 + pos + gw, y1: rc.y1, vertical });
      rects.splice(rects.indexOf(rc), 1, { ...rc, x1: rc.x0 + pos }, { ...rc, x0: rc.x0 + pos + gw });
    } else {
      bars.push({ x0: rc.x0, y0: rc.y0 + pos, x1: rc.x1, y1: rc.y0 + pos + gw, vertical });
      rects.splice(rects.indexOf(rc), 1, { ...rc, y1: rc.y0 + pos }, { ...rc, y0: rc.y0 + pos + gw });
    }
  }
  return rects.length >= 3 || (n <= 6 && rects.length >= 2) ? { rects, bars } : null;
}

const rcArea = (q: Rc): number => (q.x1 - q.x0) * (q.y1 - q.y0);
const touches = (bar: Bar, q: Rc): boolean =>
  bar.vertical ? (q.x1 === bar.x0 || q.x0 === bar.x1) && q.y0 < bar.y1 && q.y1 > bar.y0 : (q.y1 === bar.y0 || q.y0 === bar.y1) && q.x0 < bar.x1 && q.x1 > bar.x0;

const stijl: StyleFn = (n, colour, r, inks, no) => {
  const c = new Canvas(n);
  const target = n <= 6 ? r.int(3, 4) : n <= 8 ? r.int(4, 5) : n <= 10 ? r.int(4, 6) : r.int(5, 7);
  const gw = n >= 13 && r.chance(0.4) ? 2 : 1;
  const cut = stijlCuts(n, r, target, gw);
  if (!cut) return null;
  const { rects, bars } = cut;
  const order = [...rects].sort((a, b) => rcArea(b) - rcArea(a));
  if ((colour && r.chance(0.55)) || (!colour && n >= 8 && r.chance(0.4))) {
    // Neo-plastic proper: black bars on the ground, a few blocks in primary colours (or black), the rest left white.
    for (const b of bars) c.rect(b.x0, b.y0, b.x1, b.y1, 1);
    const picks = r.shuffle([...order]).slice(0, r.int(2, 3));
    const blockInks = r.shuffle([2, 3]);
    picks.forEach((q, i) => c.rect(q.x0, q.y0, q.x1, q.y1, colour ? (blockInks[i % 2] as number) : 1));
    const big = picks.slice().sort((a, b) => rcArea(b) - rcArea(a))[0] as Rc;
    const bigInk = c.get(big.x0, big.y0);
    if (!colour) return { c, form: 'bars', title: r.pick([`Bars and blocks, no. ${no}`, `Black bars, black blocks`, `Open fields, no. ${no}`]) };
    return { c, form: 'bars', title: r.pick([`Composition in ${inkName(inks, 1)}, ${inkName(inks, 2)} and ${inkName(inks, 3)}, no. ${no}`, `${CAP(inks[bigInk - 1]?.name ?? 'red')} block, ${inkName(inks, 1)} bars`, `Bars and open fields, no. ${no}`]) };
  }
  // Blocks and gutters: rectangles filled, separated by bare lines of ground; a gutter between two empty fields is drawn as a bar.
  const fillMin = Math.ceil(n * n * 0.4);
  const fillMax = Math.floor(n * n * 0.6);
  let chosen: Rc[] | null = null;
  for (let t = 0; t < 40 && !chosen; t++) {
    const pick = rects.filter(() => r.chance(0.55));
    const sum = pick.reduce((s, q) => s + rcArea(q), 0);
    if (pick.length >= 2 && pick.length < rects.length && sum >= fillMin && sum <= fillMax) chosen = pick;
  }
  if (!chosen) return null;
  const sortedPick = [...chosen].sort((a, b) => rcArea(b) - rcArea(a));
  for (const q of chosen) c.rect(q.x0, q.y0, q.x1, q.y1, colour ? (q === sortedPick[0] ? 1 : sortedPick.indexOf(q) % 2 === 1 ? 2 : 3) : 1);
  let barred = 0;
  if (n >= 7) {
    for (const b of bars) {
      const near = rects.filter((q) => touches(b, q));
      if (near.length > 0 && near.every((q) => !chosen?.includes(q)) && r.chance(0.8)) {
        c.rect(b.x0, b.y0, b.x1, b.y1, 1);
        barred++;
      }
    }
  }
  const title = colour
    ? r.pick([`Composition in ${inkName(inks, 1)}, no. ${no}`, `${CAP(inkName(inks, 1))} weight, ${inkName(inks, 2)} counterpoint`, `Study in ${numWord(chosen.length)} rectangles, no. ${no}`])
    : barred > 0
      ? r.pick([`Composition in black, no. ${no}`, `Bars and blocks, no. ${no}`, `Black bar, black weight`])
      : r.pick([`Composition in black, no. ${no}`, `Blocks and gutters, no. ${no}`, `Study in ${numWord(chosen.length)} rectangles`, `Black weight, white field`]);
  return { c, form: 'gutters', title };
};

// --- Suprematist: shapes floating on bare ground ---------------------------------------------------------------------------

type Shape = 'rect' | 'bar' | 'disc' | 'square' | 'slant';
const SHAPE_WORD: Record<Shape, string> = { rect: 'rectangle', bar: 'bar', disc: 'circle', square: 'square', slant: 'slanted bar' };

interface Tpl {
  w: number;
  h: number;
  on: boolean[];
}

/** A shape as a small stencil (its bounding box), drawn by `draw` on a scratch canvas. */
function stencil(draw: (c: Canvas) => void, n: number): Tpl | null {
  const c = new Canvas(Math.max(n, 20));
  draw(c);
  let x0 = c.n;
  let y0 = c.n;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < c.n; y++) {
    for (let x = 0; x < c.n; x++) {
      if (c.get(x, y) > 0) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    }
  }
  if (x1 < 0 || x1 - x0 + 1 > n || y1 - y0 + 1 > n) return null;
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const on: boolean[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) on.push(c.get(x, y) > 0);
  return { w, h, on };
}

function shapeStencil(kind: Shape, n: number, r: Rng, big: boolean): Tpl | null {
  const u = n;
  switch (kind) {
    case 'rect': {
      if (n <= 7) {
        const [w, h] = r.pick([[3, 3], [4, 3], [3, 2], [4, 2], [3, 4], [2, 4], [5, 2], [2, 5]] as const);
        return stencil((c) => c.rect(0, 0, w, h, 1), n);
      }
      const w = Math.max(3, roundTo(u * (big ? r.range(0.4, 0.58) : r.range(0.28, 0.4))));
      const h = Math.max(2, roundTo(w * r.range(0.4, 0.75)));
      return r.chance(0.5) ? stencil((c) => c.rect(0, 0, w, h, 1), n) : stencil((c) => c.rect(0, 0, h, w, 1), n);
    }
    case 'bar': {
      const len = n <= 7 ? r.int(3, n - 1) : Math.max(4, roundTo(u * r.range(0.5, 0.8)));
      const th = n >= 12 ? r.int(1, 2) : 1;
      return r.chance(0.5) ? stencil((c) => c.rect(0, 0, len, th, 1), n) : stencil((c) => c.rect(0, 0, th, len, 1), n);
    }
    case 'square': {
      const s = n <= 7 ? r.int(2, 3) : Math.max(2, roundTo(u * r.range(0.2, 0.3)));
      return stencil((c) => c.rect(0, 0, s, s, 1), n);
    }
    case 'disc': {
      const d = evenD(roundTo(u * (big ? r.range(0.4, 0.52) : r.range(0.28, 0.36))));
      return stencil((c) => c.discBox(0, 0, d, 1), n);
    }
    case 'slant': {
      const th = Math.max(2, roundTo(u * r.range(0.16, 0.24)));
      const rise = Math.max(3, roundTo(u * r.range(0.32, 0.5)));
      const lean = r.chance(0.5);
      const pts: [number, number][] = lean ? [[0, 0], [th, 0], [th + rise, rise], [rise, rise]] : [[rise, 0], [rise + th, 0], [th, rise], [0, rise]];
      return stencil((c) => c.poly(pts, 1), n);
    }
  }
}

const supre: StyleFn = (n, colour, r, inks, no) => {
  const count = n <= 7 ? 2 : n <= 10 ? r.int(2, 3) : r.int(3, 4);
  for (let attempt = 0; attempt < 80; attempt++) {
    const kinds: Shape[] = [];
    const bag: Shape[] = n <= 7 ? ['rect', 'bar', 'disc', 'square'] : ['rect', 'bar', 'disc', 'disc', 'slant', 'slant', 'square', 'rect'];
    for (let i = 0; i < count; i++) kinds.push(i === 0 ? r.pick(n <= 7 ? (['rect', 'disc'] as Shape[]) : (['rect', 'slant', 'disc'] as Shape[])) : r.pick(bag));
    const c = new Canvas(n);
    let ok = true;
    const used: Shape[] = [];
    for (let i = 0; i < kinds.length && ok; i++) {
      const t = shapeStencil(kinds[i] as Shape, n, r, i === 0);
      if (!t) {
        ok = false;
        break;
      }
      const spots: [number, number][] = [];
      for (let y = 0; y + t.h <= n; y++) {
        for (let x = 0; x + t.w <= n; x++) {
          let clash = false;
          for (let k = 0; k < t.on.length && !clash; k++) {
            if (!t.on[k]) continue;
            const px = x + (k % t.w);
            const py = y + Math.floor(k / t.w);
            for (let dy = -1; dy <= 1 && !clash; dy++) for (let dx = -1; dx <= 1; dx++) if (c.get(px + dx, py + dy) > 0) clash = true;
          }
          if (!clash) spots.push([x, y]);
        }
      }
      if (spots.length === 0) {
        ok = false;
        break;
      }
      let pick: [number, number];
      if (i === 0) pick = r.pick(spots);
      else {
        const [mx, my] = c.centroid();
        const scored = spots.map((s) => ({ s, d: Math.hypot(s[0] + t.w / 2 - mx, s[1] + t.h / 2 - my) })).sort((a, b) => b.d - a.d);
        pick = (scored[r.int(0, Math.max(0, Math.floor(scored.length * 0.35)))] as { s: [number, number] }).s;
      }
      const ink = colour ? 1 + (i % 3) : 1;
      for (let k = 0; k < t.on.length; k++) if (t.on[k]) c.set(pick[0] + (k % t.w), pick[1] + Math.floor(k / t.w), ink);
      used.push(kinds[i] as Shape);
    }
    if (!ok) continue;
    const [cx, cy] = c.centroid();
    const off = Math.hypot(cx - n / 2, cy - n / 2) / n;
    if (off < 0.03 || off > 0.24) continue;
    const dens = c.count() / (n * n);
    if (dens < 0.4 || dens > 0.65) continue;
    const words = used.map((s) => SHAPE_WORD[s]);
    const lead = SHAPE_WORD[used[0] as Shape];
    const other = words[1] as string;
    const title = colour
      ? r.pick([`${CAP(inkName(inks, 1))} ${lead}, ${inkName(inks, 2)} weight`, `Study of a ${lead} and ${/^[aeiou]/.test(other) ? 'an' : 'a'} ${other}`, `Floating ${lead}, no. ${no}`, `${CAP(inkName(inks, 2))} counterweight, no. ${no}`])
      : r.pick([`Study of a ${lead} and ${/^[aeiou]/.test(other) ? 'an' : 'a'} ${other}`, `Floating ${lead}, no. ${no}`, `Black on white, no. ${no}`, `Tension, no. ${no}`, count === 3 ? `Three forms in tension` : `Two forms in tension`]);
    return { c, form: 'float', title };
  }
  return null;
};

// --- Bauhaus: circle, square, triangle; a square with a disc ------------------------------------------------------------

function tri(c: Canvas, x: number, y: number, w: number, h: number, ink: number, kind: 'iso' | 'right' | 'rightl'): void {
  // an isosceles triangle needs an even base of six or more, so its apex is two tiles wide and it reads as a pyramid, not a spike
  const ww = w - (w % 2);
  if (kind === 'iso' && ww >= 6) {
    const hh = Math.min(h, Math.round(ww * 0.7));
    c.poly([[x + ww / 2, y + h - hh], [x + ww, y + h], [x, y + h]], ink);
  } else if (kind === 'right' || kind === 'iso') c.poly([[x, y], [x, y + h], [x + w, y + h]], ink);
  else c.poly([[x + w, y], [x + w, y + h], [x, y + h]], ink);
}

const bauhaus: StyleFn = (n, colour, r, inks, no) => {
  const c = new Canvas(n);
  const base = n >= 12 ? r.pick(['row', 'row', 'inset', 'pair', 'half', 'wedge', 'wedge', 'pair']) : n >= 9 ? r.pick(['inset', 'pair', 'half', 'pair', 'wedge', 'wedge']) : n >= 7 ? r.pick(['pair', 'pair', 'wedge', 'wedge', 'half']) : r.pick(['pair', 'pair', 'wedge']);
  // the newer variants take a share of the picks so that no one pairing of forms dominates
  const form = n >= 8 && r.chance(0.55) ? r.pick(n >= 9 ? ['tiles', 'tiles', 'ring', 'stack', 'arcs', 'arcs'] : ['tiles', 'arcs']) : base;
  const ink = (role: number): number => (colour ? role : 1);
  if (form === 'tiles') {
    // a quilt of square tiles, each a quarter disc, a diagonal half, a hollow corner or a solid
    const k = n >= 15 || (n === 12 && r.chance(0.5)) ? 3 : 2;
    const t = Math.floor(n / k);
    const ox = Math.floor((n - t * k) / 2);
    const oy = n - t * k;
    const motifs = ['quarter', 'quarter', 'spandrel', 'tri', 'solid'] as const;
    for (let ty = 0; ty < k; ty++) {
      for (let tx = 0; tx < k; tx++) {
        const m = r.pick(motifs);
        const q = r.int(0, 3);
        const role = colour ? 1 + ((tx + ty) % 2 === 0 ? 0 : r.int(1, 2)) : 1;
        for (let y = 0; y < t; y++) {
          for (let x = 0; x < t; x++) {
            let u = x + 0.5;
            let v = y + 0.5;
            if (q & 1) u = t - u;
            if (q & 2) v = t - v;
            const on = m === 'quarter' ? u * u + v * v <= t * t : m === 'spandrel' ? u * u + v * v >= t * t * 0.9 && u * u + v * v <= 2 * t * t : m === 'tri' ? u + v <= t : true;
            if (on) c.set(ox + tx * t + x, oy + ty * t + y, role);
          }
        }
      }
    }
    return { c, form: 'tiles', title: r.pick([`Quilt of quarters, no. ${no}`, `Tiles, no. ${no}`, `Quarter circles and wedges, no. ${no}`]) };
  }
  if (form === 'ring') {
    // a ring with a block beside it
    const d = evenD(roundTo(n * r.range(0.66, 0.78)));
    const left = r.chance(0.5);
    const x0 = left ? 0 : n - d;
    const y0 = n - d;
    c.discBox(x0, y0, d, ink(1));
    const hole = evenD(roundTo(d * r.range(0.4, 0.55)));
    c.discBox(x0 + (d - hole) / 2 + r.int(-1, 1), y0 + (d - hole) / 2 + r.int(-1, 1), hole, 0);
    const bw = n - d - 1;
    if (bw >= 2) {
      const bh = roundTo(n * r.range(0.3, 0.55));
      const yy = r.chance(0.5) ? 0 : n - bh;
      c.rect(left ? n - bw : 0, yy, left ? n : bw, yy + bh, ink(2));
    }
    return { c, form: 'ring', title: colour ? r.pick([`${CAP(inkName(inks, 1))} ring, no. ${no}`, `Ring and block, no. ${no}`]) : r.pick([`Ring and block, no. ${no}`, `Circle with a window, no. ${no}`, 'Ring, no. ' + no]) };
  }
  if (form === 'stack') {
    // forms piled up: a wide base, a block, a disc on top
    const w1 = n - r.int(0, 2) * 2;
    const h1 = Math.max(2, roundTo(n * r.range(0.2, 0.28)));
    const w2 = Math.max(4, roundTo(w1 * r.range(0.55, 0.75)));
    const h2 = Math.max(2, roundTo(n * r.range(0.22, 0.3)));
    const d = evenD(Math.min(roundTo(n * r.range(0.32, 0.4)), n - h1 - h2 - 2));
    const cx = r.int(0, 1);
    c.rect(Math.floor((n - w1) / 2), n - h1, Math.floor((n - w1) / 2) + w1, n, ink(1));
    const x2 = Math.floor((n - w2) / 2) + cx;
    c.rect(x2, n - h1 - 1 - h2, x2 + w2, n - h1 - 1, ink(2));
    const dy = n - h1 - h2 - 2 - d;
    if (dy < 0 || d < 4) return null;
    c.discBox(Math.floor((n - d) / 2) + cx, dy, d, ink(colour ? 3 : 1));
    return { c, form: 'stack', title: colour ? r.pick([`Stack of three, no. ${no}`, `${CAP(inkName(inks, 3))} disc on ${inkName(inks, 2)}, no. ${no}`]) : r.pick([`Stack of forms, no. ${no}`, `Disc, block and base`, `Balance, no. ${no}`]) };
  }
  if (form === 'arcs') {
    // a quarter circle swung from a corner, hollowed by a smaller one, and a block in the far corner
    const R = roundTo(n * r.range(0.78, 0.95));
    const q = r.int(0, 3);
    const hollow = R * r.range(0.4, 0.6);
    const tmp = new Canvas(n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const dd = (x + 0.5) ** 2 + (y + 0.5) ** 2;
        if (dd <= R * R) tmp.set(x, y, dd <= hollow * hollow ? (colour ? 2 : 0) : 1);
      }
    }
    const rot = transform(tmp, q);
    c.over(rot);
    const s = Math.max(2, roundTo(n * r.range(0.22, 0.3)));
    const far = q === 0 ? [n - s, n - s] : q === 1 ? [0, n - s] : q === 2 ? [n - s, 0] : [0, 0];
    const blk = new Canvas(n);
    blk.rect(far[0] as number, far[1] as number, (far[0] as number) + s, (far[1] as number) + s, ink(colour ? 3 : 1));
    if (!rot.near(blk, 1)) c.over(blk);
    return { c, form: 'arcs', title: colour ? r.pick([`Quarter circle in ${inkName(inks, 1)}, no. ${no}`, `Swing, no. ${no}`]) : r.pick([`Quarter circles, no. ${no}`, `Swing and block, no. ${no}`, `Arc, no. ${no}`]) };
  }
  if (form === 'row') {
    // circle, square, triangle on one baseline, graded in size
    const order = r.shuffle(['disc', 'square', 'tri'] as const);
    const sizes = r.shuffle([roundTo(n * 0.42), roundTo(n * 0.33), roundTo(n * 0.25)]).map((v, i) => (order[i] === 'disc' ? evenD(v) : v));
    const gap = 1;
    const total = sizes.reduce((s, v) => s + v, 0) + gap * 2;
    if (total > n) return null;
    let x = r.int(0, n - total);
    const base = r.chance(0.5) ? n : n - r.int(1, 2);
    order.forEach((k, i) => {
      const s = sizes[i] as number;
      const y = base - s;
      if (k === 'disc') c.discBox(x, y, s, ink(1 + i));
      else if (k === 'square') c.rect(x, y, x + s, y + s, ink(1 + i));
      else tri(c, x, y, s, s, ink(1 + i), 'iso');
      x += s + gap;
    });
    return { c, form: 'row', title: colour ? r.pick([`${CAP(inkName(inks, 1))}, ${inkName(inks, 2)} and ${inkName(inks, 3)}: circle, square, triangle`, `Three forms, no. ${no}`]) : r.pick([`Circle, square, triangle`, `Three forms in black, no. ${no}`, `Graded forms, no. ${no}`]) };
  }
  if (form === 'inset') {
    // a block with a disc cut out of it, off the middle
    const sq = n - (n >= 9 ? r.int(0, 1) : 0);
    const ox = r.int(0, n - sq);
    const oy = n - sq;
    c.rect(ox, oy, ox + sq, oy + sq, ink(1));
    const d = evenD(roundTo(sq * r.range(0.38, 0.52)));
    const dx = ox + 1 + r.int(0, Math.max(0, sq - d - 2));
    const dy = oy + 1 + r.int(0, Math.max(0, Math.floor((sq - d) / 2) - 1));
    if (sq - d < 3) return null;
    c.discBox(dx, dy, d, colour ? ink(2) : 0);
    return { c, form: 'inset', title: colour ? r.pick([`${CAP(inkName(inks, 2))} circle in ${inkName(inks, 1)}, no. ${no}`, `Circle in a square, no. ${no}`]) : r.pick([`Circle in a square, no. ${no}`, `Study of a circle and a block`, `Window in black, no. ${no}`]) };
  }
  if (form === 'pair') {
    // a large and a small form on one diagonal, sharing the ground line
    const smallBoard = n < 9;
    const bigIsDisc = !smallBoard && r.chance(0.5);
    const second = smallBoard ? r.pick(['rtri', 'square']) : r.chance(0.5) ? 'tri' : bigIsDisc ? 'square' : 'disc';
    const big0 = roundTo(n * r.range(0.5, 0.62));
    const small0 = roundTo(n * r.range(0.3, 0.4));
    const big = bigIsDisc ? evenD(big0) : big0;
    const small = second === 'disc' ? evenD(small0) : small0;
    const left = r.chance(0.5);
    const gap = 1;
    if (big + small + gap > n) return null;
    const bx = left ? 0 : n - big;
    const sx = left ? r.int(big + gap, n - small) : r.int(0, bx - small - gap);
    const by = n - big;
    const sy = r.chance(0.5) ? n - small : 0;
    if (bigIsDisc) c.discBox(bx, by, big, ink(1));
    else c.rect(bx, by, bx + big, by + big, ink(1));
    if (second === 'rtri') tri(c, sx, sy, small, small, ink(2), r.chance(0.5) ? 'right' : 'rightl');
    else if (second === 'tri') tri(c, sx, sy, small, small, ink(2), 'iso');
    else if (second === 'square') c.rect(sx, sy, sx + small, sy + small, ink(2));
    else c.discBox(sx, sy, small, ink(2));
    return { c, form: 'pair', title: colour ? r.pick([`${CAP(inkName(inks, 1))} and ${inkName(inks, 2)}, no. ${no}`, `Two forms, no. ${no}`]) : r.pick([`Two forms, no. ${no}`, `Large and small, no. ${no}`, `Study of a ${bigIsDisc ? 'circle' : 'square'} and a ${second === 'tri' || second === 'rtri' ? 'triangle' : second === 'square' ? 'square' : 'circle'}`]) };
  }
  if (form === 'wedge') {
    // a right triangle on the ground line and a disc in the clear corner opposite
    const leg = roundTo(n * r.range(0.55, 0.7));
    const left = r.chance(0.5);
    tri(c, left ? 0 : n - leg, n - leg, leg, leg, ink(1), left ? 'right' : 'rightl');
    if (n < 10) {
      const q = Math.max(2, roundTo(n * r.range(0.25, 0.33)));
      c.rect(left ? n - q : 0, 0, left ? n : q, q, ink(2));
    } else {
      const d = evenD(roundTo(n * r.range(0.3, 0.4)));
      c.discBox(left ? n - d - r.int(0, 1) : r.int(0, 1), r.int(0, 1), d, ink(2));
    }
    return { c, form: 'wedge', title: colour ? r.pick([`${CAP(inkName(inks, 1))} wedge, ${inkName(inks, 2)} disc`, `Triangle and circle, no. ${no}`]) : r.pick([`${n < 10 ? 'Triangle and square' : 'Triangle and circle'}, no. ${no}`, `Wedge and ${n < 10 ? 'block' : 'disc'}, no. ${no}`, `Study of a triangle and a ${n < 10 ? 'square' : 'circle'}`]) };
  }
  // half: a half-disc standing on a block
  const w = n - r.int(0, 2) * 2;
  const x0 = Math.floor((n - w) / 2);
  const baseH = Math.max(2, roundTo(n * 0.28));
  c.rect(x0, n - baseH, x0 + w, n, ink(1));
  const rad = w / 2;
  const cx = x0 + w / 2;
  const gapRow = colour ? 0 : 1;
  for (let y = 0; y < n - baseH - gapRow; y++) for (let x = 0; x < n; x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - (n - baseH - gapRow)) ** 2 <= rad * rad + 1e-9) c.set(x, y, ink(2));
  return { c, form: 'half', title: colour ? `Dome on a ${inkName(inks, 1)} base, no. ${no}` : r.pick([`Dome and base, no. ${no}`, `Half circle on a block`]) };
};

// --- Albers-like nested squares ---------------------------------------------------------------------------------------

const albers: StyleFn = (n, colour, r, inks, no) => {
  // Nested squares: each layer is a square a band narrower than the last, sitting a little low (equal sides, unequal margins).
  // One colour: filled, bare, filled ... Colour: inks nested, with one bare band inside the first.
  for (let attempt = 0; attempt < 40; attempt++) {
    const c = new Canvas(n);
    const layers = n <= 7 ? 2 + (r.chance(0.35) ? 1 : 0) : colour ? r.int(3, 4) : 3;
    const m = colour && n >= 10 && r.chance(0.35) ? 1 : 0;
    const maxBand = Math.max(1, Math.floor((n - 2 * m) / 5));
    const bare = colour ? r.int(1, 2) : -1;
    let x0 = m;
    let x1 = n - m;
    let y0 = m;
    let y1 = n - m;
    let drawn = 0;
    for (let i = 0; i < layers; i++) {
      const role = colour ? (i === bare ? 0 : 1 + ((i - (bare >= 0 && i > bare ? 1 : 0)) % 3)) : i % 2 === 0 ? 1 : 0;
      c.rect(x0, y0, x1, y1, role);
      drawn++;
      const band = r.int(1, maxBand + (i === 1 && !colour ? 1 : 0));
      const shift = r.int(0, band);
      x0 += band;
      x1 -= band;
      y0 += band + shift;
      y1 -= band - shift;
      if (x1 - x0 < 2 || y1 - y0 < 2) break;
    }
    if (drawn < layers) continue;
    const dens = c.count() / (n * n);
    if (dens < 0.42 || dens > 0.62) continue;
    const word = ['', '', 'two', 'three', 'four'][drawn] ?? 'several';
    return { c, form: 'nest', title: colour ? r.pick([`${CAP(inkName(inks, 1))}, ${inkName(inks, 2)}${drawn > 2 ? ` and ${inkName(inks, 3)}` : ''}: nested squares`, `Squares within squares, no. ${no}`, `${CAP(word)} squares, one ground, no. ${no}`]) : r.pick([`Squares within squares, no. ${no}`, `${CAP(word)} squares, no. ${no}`, `Nesting, no. ${no}`]) };
  }
  return null;
};

// --- Constructivist: a band across, a wedge, a disc ------------------------------------------------------------------------

/** Cells where lo <= a*x + y <= hi (a steep or shallow diagonal), in the canonical corner orientation. */
function diagBand(c: Canvas, a: number, lo: number, hi: number, ink: number): void {
  for (let y = 0; y < c.n; y++) for (let x = 0; x < c.n; x++) if (a * x + y >= lo && a * x + y <= hi) c.a[y * c.n + x] = ink;
}

/** The dihedral transform of a canvas (0..7). */
function transform(c: Canvas, t: number): Canvas {
  const n = c.n;
  const o = new Canvas(n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let sx = x;
      let sy = y;
      if (t & 1) sx = n - 1 - sx;
      if (t & 2) sy = n - 1 - sy;
      if (t & 4) [sx, sy] = [sy, sx];
      o.a[y * n + x] = c.a[sy * n + sx] as number;
    }
  }
  return o;
}

const constr: StyleFn = (n, colour, r, inks, no) => {
  for (let attempt = 0; attempt < 60; attempt++) {
    const a = r.chance(0.7) ? 1 : 2;
    const form = r.pick(['across', 'across', 'stripes']);
    const top = a * (n - 1) + (n - 1);
    const c = new Canvas(n);
    if (form === 'across') {
      const t = Math.max(2, roundTo((n * r.range(0.2, 0.3)) * (a === 1 ? 1 : 1.6)));
      const s = roundTo(top * r.range(0.4, 0.6));
      diagBand(c, a, s, s + t, 1);
      const gap = 2;
      // a wedge in the near corner, parallel to the band (some of the time), and a disc in the far region
      const wedgeOn = r.chance(0.45);
      const leg = s - gap - r.int(0, 1);
      if (wedgeOn && leg >= 4) diagBand(c, a, 0, leg - 1, colour ? 2 : 1);
      // a disc in the far region
      const d = evenD(roundTo(n * r.range(0.3, 0.4)));
      const spots: [number, number][] = [];
      for (let y = 0; y + d <= n; y++) for (let x = 0; x + d <= n; x++) if (a * x + y >= s + t + gap + 1) spots.push([x, y]);
      const ink3 = colour ? 3 : 1;
      if (spots.length > 0 && n >= 8 && (!wedgeOn || r.chance(0.5))) {
        const layer = new Canvas(n);
        const [dx, dy] = r.pick(spots);
        layer.discBox(dx, dy, d, ink3);
        let clash = false;
        for (let i = 0; i < layer.a.length; i++) if (layer.a[i]) for (const [ox, oy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (c.get((i % n) + ox, Math.floor(i / n) + oy) > 0) clash = true;
        if (clash) continue;
        c.over(layer);
      }
    } else {
      // graded parallel bands: thick, thinner, thin
      let pos = r.int(0, Math.max(1, Math.floor(top * 0.15)));
      const widths = [Math.max(3, roundTo(n * 0.3)), Math.max(2, roundTo(n * 0.18)), 1];
      const gaps = n >= 10 ? [2, 2] : [1, 1];
      widths.forEach((w, i) => {
        diagBand(c, a, pos, pos + w - 1, colour ? 1 + (i % 3) : 1);
        pos += w + (gaps[i] ?? 0) + (a === 2 ? 1 : 0);
      });
    }
    const fin = transform(c, r.int(0, 7));
    const dens = fin.count() / (n * n);
    if (dens < 0.41 || dens > 0.63) continue;
    return { c: fin, form: form, title: colour ? r.pick([`${CAP(inkName(inks, 1))} diagonal, no. ${no}`, `Band and wedge in ${inkName(inks, 1)}, no. ${no}`, `Cutting across, no. ${no}`]) : r.pick([`Diagonal, no. ${no}`, `Band and wedge, no. ${no}`, `Cutting across, no. ${no}`, `Black diagonal, white field`]) };
  }
  return null;
};

// --- Art Deco: mirrored steps, arches and chevrons -----------------------------------------------------------------------

const deco: StyleFn = (n, colour, r, inks, no) => {
  const c = new Canvas(n);
  const form = r.pick(n <= 7 ? ['zig', 'chev', 'arch'] : ['zig', 'arch', 'chev', 'arch']);
  const ink = (role: number): number => (colour ? role : 1);
  if (form === 'zig') {
    const tiers = n <= 7 ? 3 : n <= 10 ? r.int(3, 4) : r.int(4, 5);
    const step = n >= 10 && r.chance(0.5) ? 2 : 1;
    const gapRows = n >= 9 && r.chance(0.45);
    let y = n;
    let w = n - (r.chance(0.3) ? 2 : 0);
    for (let t = 0; t < tiers; t++) {
      const h = Math.max(1, Math.round((n * (0.8 - 0.1 * t)) / (tiers + 1)));
      const x0 = Math.floor((n - w) / 2);
      c.rect(x0, y - h, x0 + w, y, ink(1 + (t % 2 === 1 ? 1 : 0)));
      y -= h + (gapRows ? 1 : 0);
      w -= 2 * step;
      if (w < 2 || y < 1) break;
    }
    if (!gapRows && !colour && n >= 10 && r.chance(0.5)) {
      // a door: a slot up the middle
      const sw = n % 2 === 0 ? 2 : 1;
      c.rect(Math.floor((n - sw) / 2), n - Math.max(3, roundTo(n * 0.35)), Math.floor((n - sw) / 2) + sw, n, 0);
    }
    return { c, form: 'zig', title: colour ? r.pick([`Ziggurat in ${inkName(inks, 1)}, no. ${no}`, `Terraces, no. ${no}`]) : r.pick([`Ziggurat, no. ${no}`, `Terraces in black, no. ${no}`, `Stepped form, no. ${no}`]) };
  }
  if (form === 'arch') {
    // nested stepped arches: a filled band, a gap, a core
    const bands = n <= 8 ? 2 : r.int(2, 3);
    let inset = 0;
    const th = n >= 12 ? 2 : 1;
    for (let b = 0; b < bands; b++) {
      const x0 = inset;
      const x1 = n - inset;
      const top = inset;
      const ink1 = b % 2 === 0 ? ink(1 + (b >= 2 ? 1 : 0)) : 0;
      const chamfer = Math.max(1, Math.floor((x1 - x0) / 4));
      for (let y = top; y < n; y++) {
        const cut = Math.max(0, chamfer - (y - top));
        c.rect(x0 + cut, y, x1 - cut, y + 1, ink1);
      }
      inset += th + 1;
      if (x1 - x0 - 2 * (th + 1) < 3) break;
    }
    return { c, form: 'arch', title: colour ? r.pick([`Stepped arch in ${inkName(inks, 1)}, no. ${no}`, `Gateway, no. ${no}`]) : r.pick([`Stepped arch, no. ${no}`, `Gateway in black, no. ${no}`, `Arch within arch, no. ${no}`]) };
  }
  // chevrons: stacked V-bands, mirrored
  const w = n >= 12 ? 2 : 1;
  const period = 2 * w + (n >= 9 ? r.int(0, 1) : 0);
  const top = r.int(0, 2);
  const flip = r.chance(0.3);
  for (let y = top; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const d = Math.abs(2 * x + 1 - n) / 2; // distance from the middle axis
      const k = Math.floor(d) + (flip ? n - y : y);
      if (k % period < w) c.set(x, y, ink(colour ? 1 + (Math.floor(k / period) % 2) : 1));
    }
  }
  return { c, form: 'chev', title: colour ? r.pick([`Chevrons in ${inkName(inks, 1)}, no. ${no}`, `Rising chevrons, no. ${no}`]) : r.pick([`Chevrons, no. ${no}`, `Rising chevrons, no. ${no}`, `Stacked roofs, no. ${no}`]) };
};

// --- Shared by the faceted styles: regions as masks, drawn with XOR or with a gutter -------------------------------------------

type Pred = (x: number, y: number) => boolean;
const maskOf = (n: number, f: Pred): boolean[] => {
  const m: boolean[] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) m.push(f(x + 0.5, y + 0.5));
  return m;
};
const rectP = (x0: number, y0: number, x1: number, y1: number): Pred => (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1;
const discP = (cx: number, cy: number, rad: number): Pred => (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= rad * rad + 1e-9;
/** A right isosceles triangle with legs s in the box at (x0, y0): its 45 degree edge makes a staircase. `o` (0..3) turns the right angle to another corner. */
const wedgeP = (x0: number, y0: number, s: number, o: number): Pred => (x, y) => {
  let u = x - x0;
  let v = y - y0;
  if (u < 0 || v < 0 || u > s || v > s) return false;
  if (o & 1) u = s - u;
  if (o & 2) v = s - v;
  return u + v <= s;
};
/** A band of the slope-one diagonal: lo <= x - y <= hi (or x + y when `anti`). */
const bandP = (lo: number, hi: number, anti: boolean): Pred => (x, y) => {
  const d = anti ? x + y : x - y;
  return d >= lo && d <= hi;
};
const andP = (a: Pred, b: Pred): Pred => (x, y) => a(x, y) && b(x, y);
const orP = (...ps: Pred[]): Pred => (x, y) => ps.some((p) => p(x, y));
const notP = (a: Pred): Pred => (x, y) => !a(x, y);
/** A shape turned about (cx, cy) by `ang` radians. */
const turned = (p: Pred, cx: number, cy: number, ang: number): Pred => {
  const co = Math.cos(ang);
  const si = Math.sin(ang);
  return (x, y) => p(cx + (x - cx) * co + (y - cy) * si, cy - (x - cx) * si + (y - cy) * co);
};

interface Layer {
  m: boolean[];
  ink: number;
}
/** Overlapping layers, XOR style: one layer shows its ink, two cancel (to ink 1 in colour, to paper in one colour), three show the last again. */
function xorLayers(n: number, layers: readonly Layer[], colour: boolean): Canvas {
  const c = new Canvas(n);
  for (let i = 0; i < n * n; i++) {
    let cnt = 0;
    let last = 0;
    for (const l of layers) {
      if (l.m[i]) {
        cnt++;
        last = l.ink;
      }
    }
    c.a[i] = cnt === 0 ? 0 : cnt % 2 === 1 ? (colour ? last : 1) : colour ? 1 : 0;
  }
  return c;
}

/** Paint a region over the canvas, clearing a gutter of bare ground (g tiles) round it first so it keeps a strong contour. */
function stamp(c: Canvas, m: readonly boolean[], ink: number, g: number): void {
  const n = c.n;
  if (g > 0) {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (m[y * n + x]) continue;
        let near = false;
        for (let dy = -g; dy <= g && !near; dy++) for (let dx = -g; dx <= g; dx++) if (x + dx >= 0 && y + dy >= 0 && x + dx < n && y + dy < n && m[(y + dy) * n + x + dx]) near = true;
        if (near) c.a[y * n + x] = 0;
      }
    }
  }
  for (let i = 0; i < n * n; i++) if (m[i]) c.a[i] = ink;
}

const clean = (c: Canvas): boolean => abstractIssues(c.a, c.n).length === 0;

// --- Cubist: a field broken into overlapping facets, in the manner of analytic cubism -------------------------------------

const cubist: StyleFn = (n, colour, r, inks, no) => {
  // below 10 tiles a jug or a guitar is not legible, so the small boards get the broken planes alone
  const picked = r.pick(['planes', 'jug', 'jug', 'guitar', 'guitar']);
  const form = n < 10 ? 'planes' : picked;
  for (let attempt = 0; attempt < 50; attempt++) {
    const layers: Layer[] = [];
    const shard = (ink: number): void => {
      const k = r.pick(['rect', 'wedge', 'wedge', 'band', 'rect']);
      const s = Math.round(n * r.range(0.4, 0.8));
      const x0 = Math.round(r.range(-0.1, 0.55) * n);
      const y0 = Math.round(r.range(-0.1, 0.55) * n);
      if (k === 'rect') layers.push({ m: maskOf(n, rectP(x0, y0, x0 + Math.round(s * r.range(0.5, 1)), y0 + s)), ink });
      else if (k === 'wedge') layers.push({ m: maskOf(n, wedgeP(x0, y0, s, r.int(0, 3))), ink });
      else {
        const w = Math.max(2, Math.round(n * r.range(0.14, 0.24)));
        const anti = r.chance(0.5);
        const lo = anti ? Math.round(n * r.range(0.5, 1.2)) : Math.round(r.range(-0.4, 0.4) * n);
        layers.push({ m: maskOf(n, bandP(lo, lo + w, anti)), ink });
      }
    };
    const shardInk = (): number => (colour ? (r.chance(0.65) ? 2 : 3) : 1);
    let title: string;
    if (form === 'planes') {
      const k = n <= 9 ? r.int(3, 4) : n <= 12 ? r.int(4, 5) : r.int(5, 6);
      for (let i = 0; i < k; i++) shard(shardInk());
      title = colour ? r.pick([`Broken planes in ${inkName(inks, 2)} and ${inkName(inks, 3)}`, `Facets, no. ${no}`, `Fractured field, no. ${no}`]) : r.pick([`Broken planes, no. ${no}`, `Facets, no. ${no}`, `Fractured field, no. ${no}`, 'Shards in black']);
    } else {
      const ang = r.range(-0.35, 0.35);
      const cx = n * r.range(0.42, 0.58);
      const cy = n * 0.5;
      let sil: Pred;
      let hole: Pred;
      if (form === 'jug') {
        const rb = n * r.range(0.28, 0.34);
        const by = n * r.range(0.6, 0.66);
        const nk = n >= 12 ? 1.5 : 1;
        const top = n * r.range(0.1, 0.18);
        const lip = nk + (n >= 12 ? 1.5 : 1);
        sil = orP(discP(cx, by, rb), rectP(cx - nk, top + 1.5, cx + nk, by), rectP(cx - lip, top, cx + lip, top + (n >= 12 ? 2 : 1)));
        hole = discP(cx, by - 0.02 * n, n >= 12 ? 1.6 : 0);
        title = r.pick(['Still life with jug, in pieces', `Jug and planes, no. ${no}`, 'The jug, taken apart', 'Jug in facets']);
      } else {
        const rb = n * r.range(0.25, 0.29);
        const rw = rb * 0.72;
        const by = n * r.range(0.66, 0.7);
        const wy = by - rb * 1.15;
        const nk = n >= 12 ? 1 : 0.5;
        sil = orP(discP(cx, by, rb), discP(cx, wy, rw), rectP(cx - nk, n * 0.04, cx + nk, wy));
        hole = discP(cx, by - rb * 0.2, n >= 12 ? 2 : 1);
        title = r.pick(['Guitar, in pieces', 'The guitar, taken apart', `Guitar and planes, no. ${no}`, 'Still life with guitar, in facets']);
      }
      // the ground behind: a half-field (upright or slanted) that turns the part of the subject over it, and a shard or two
      const dx = Math.round(r.range(-0.12, 0.12) * n);
      if (r.chance(0.55)) layers.push({ m: maskOf(n, rectP(cx + dx, -1, n + 1, n + 1)), ink: shardInk() });
      else {
        const slope = r.chance(0.5) ? 0.5 : -0.5;
        layers.push({ m: maskOf(n, (x, y) => x - cx - dx + (y - cy) * slope > 0), ink: shardInk() });
      }
      const k = r.int(0, n >= 12 ? 2 : 1);
      for (let i = 0; i < k; i++) shard(shardInk());
      if (r.chance(0.25)) layers.push({ m: maskOf(n, rectP(0, Math.round(n * r.range(0.76, 0.84)), n, n)), ink: shardInk() });
      const sc = turned(sil, cx, cy, ang);
      layers.push({ m: maskOf(n, sc), ink: colour ? 3 : 1 });
      // one crease across the silhouette, and the sound hole or the shine on the belly
      const lo = Math.round(cx - cy + r.range(-0.12, 0.12) * n);
      const anti = r.chance(0.5);
      const crease = anti ? bandP(lo + cy * 2 - 0.6, lo + cy * 2 + 0.6, true) : bandP(lo - 0.6, lo + 0.6, false);
      layers.push({ m: maskOf(n, andP(sc, crease)), ink: 1 });
      if (r.chance(0.8)) layers.push({ m: maskOf(n, turned(hole, cx, cy, ang)), ink: 1 });
    }
    const c = xorLayers(n, layers, colour);
    const dens = c.count() / (n * n);
    if (dens < 0.4 || dens > 0.64 || !clean(c)) continue;
    return { c, form, title };
  }
  return null;
};

// --- Figure: bold flat shapes with a strong contour, a curve against angles ---------------------------------------------------

/** A crescent face (a disc with a bite out of one side) with an eye in its hollow and a nose wedge, in a gutter of bare ground. */
function crescent(c: Canvas, cx: number, cy: number, R: number, left: boolean, ink: number, eyeInk: number, noseInk: number, nose = true): void {
  const n = c.n;
  const dir = left ? -1 : 1;
  const sh = R * 0.38;
  const bite = discP(cx + dir * sh, cy - 0.04 * n, R * 0.86);
  stamp(c, maskOf(n, andP(discP(cx, cy, R), notP(bite))), ink, 1);
  const e = n >= 12 ? 1.1 : 1;
  stamp(c, maskOf(n, discP(Math.round(cx + dir * sh * 0.9), Math.round(cy - R * 0.2), e)), eyeInk, 1);
  const s = Math.max(2, Math.round(R * 0.5));
  if (nose) stamp(c, maskOf(n, wedgeP(Math.round(cx + dir * sh * 0.7) - (left ? s : 0), Math.round(cy + R * 0.05), s, left ? 3 : 2)), noseInk, 1);
}

const figure: StyleFn = (n, colour, r, inks, no) => {
  const form = r.pick(['crescent', 'crescent', 'planes']);
  const ink = (role: number): number => (colour ? role : 1);
  for (let attempt = 0; attempt < 50; attempt++) {
    const c = new Canvas(n);
    let title: string;
    if (form === 'planes') {
      // two cuts make four planes, filled in turn; a disc then crosses a cut, turning what it covers
      const vx = Math.round(n * r.range(0.35, 0.65));
      const lo = Math.round(r.range(-0.15, 0.2) * n);
      const anti = r.chance(0.5);
      const side = (x: number, y: number): boolean => (anti ? x + y - n * 0.9 : x - y - lo) > 0;
      const mask = maskOf(n, (x, y) => (x < vx) === side(x, y));
      const first = r.chance(0.5);
      for (let i = 0; i < n * n; i++) if (mask[i] === first) c.a[i] = ink(1);
      const d = evenD(Math.round(n * r.range(0.4, 0.5)));
      const dcx = vx + r.int(-1, 1);
      const dcy = Math.round(r.range(0.3, 0.6) * n);
      const disc = maskOf(n, discP(dcx, dcy, d / 2));
      for (let i = 0; i < n * n; i++) if (disc[i]) c.a[i] = c.a[i] ? 0 : ink(2);
      title = r.pick([`Interlocking planes, no. ${no}`, 'Half moon and set square', `Bold planes, no. ${no}`]);
    } else {
      // a crescent face with an eye and a nose, set against an angular plane
      const R = evenD(Math.round(n * r.range(0.62, 0.74))) / 2;
      const cx = n * r.range(0.4, 0.5);
      const cy = n * r.range(0.4, 0.5);
      const plane = maskOf(n, r.chance(0.5) ? wedgeP(Math.round(n * 0.45), Math.round(n * 0.1), Math.round(n * 0.55), 1) : rectP(Math.round(n * 0.55), Math.round(n * 0.12), n, n));
      stamp(c, plane, ink(2), 0);
      crescent(c, cx, cy, R, false, ink(1), ink(colour ? 3 : 1), ink(colour ? 3 : 1), r.chance(0.6));
      title = colour ? r.pick(['Portrait of a crescent', `Crescent and plane, no. ${no}`, `${CAP(inkName(inks, 1))} crescent, no. ${no}`]) : r.pick(['Portrait of a crescent', `Crescent and plane, no. ${no}`, 'Moon face']);
    }
    if (r.chance(0.75)) {
      const t = transform(c, r.int(1, 7));
      for (let k = 0; k < n * n; k++) c.a[k] = t.a[k] as number;
    }
    const dens = c.count() / (n * n);
    if (dens < 0.4 || dens > 0.64 || !clean(c)) continue;
    return { c, form, title };
  }
  return null;
};

// --- Drip: a few long meandering lines in a tangle, with a drop or two --------------------------------------------------------

/** One continuous stroke: a random walk with smooth turns, swept by a brush of radius `rad` tiles; it enters from an edge and either runs off the board or loops inside it. */
function stroke(c: Canvas, r: Rng, rad: number, ink: number, len: number): void {
  const n = c.n;
  const edge = r.int(0, 3);
  const t = r.range(0.15, 0.85) * n;
  let x = edge === 0 ? t : edge === 1 ? n : edge === 2 ? t : 0;
  let y = edge === 0 ? 0 : edge === 1 ? t : edge === 2 ? n : t;
  let th = ([Math.PI / 2, Math.PI, -Math.PI / 2, 0][edge] as number) + r.range(-0.7, 0.7);
  const bleed = r.chance(0.45);
  let kappa = r.range(-0.2, 0.2);
  let hold = 0;
  let inside = false;
  const pts: [number, number][] = [];
  const step = 0.45;
  for (let i = 0; i < len; i++) {
    if (--hold <= 0) {
      kappa = r.range(-0.26, 0.26) * (r.chance(0.3) ? 0.25 : 1);
      hold = r.int(6, 16);
    }
    // keep a looping stroke on the board: turn towards the middle when about to leave
    const m = 1.2 + rad;
    if (!bleed && inside && (x < m || y < m || x > n - m || y > n - m)) {
      const want = Math.atan2(n / 2 - y, n / 2 - x);
      let dth = want - th;
      while (dth > Math.PI) dth -= 2 * Math.PI;
      while (dth < -Math.PI) dth += 2 * Math.PI;
      kappa = Math.max(-0.3, Math.min(0.3, dth * 0.4));
    }
    th += kappa;
    x += Math.cos(th) * step;
    y += Math.sin(th) * step;
    const onBoard = x >= 0 && y >= 0 && x < n && y < n;
    if (onBoard) inside = true;
    else if (inside && bleed) break;
    pts.push([x, y]);
  }
  for (let cy = 0; cy < n; cy++) {
    for (let cx = 0; cx < n; cx++) {
      const px = cx + 0.5;
      const py = cy + 0.5;
      if (pts.some(([qx, qy]) => (qx - px) ** 2 + (qy - py) ** 2 <= rad * rad)) c.a[cy * n + cx] = ink;
    }
  }
}

const drip: StyleFn = (n, colour, r, inks, no) => {
  const form = r.pick(['tangle', 'tangle', 'skein', 'drops']);
  for (let attempt = 0; attempt < 40; attempt++) {
    // the ground: a half of the board (a slanted or upright field); the lines turn it, so a line is ink on paper and paper on ink
    const gm = r.chance(0.5) ? Math.round(n * r.range(0.25, 0.38)) : -1;
    const ang = r.range(0, Math.PI);
    const off = r.range(-0.3, -0.12) * n;
    const ground = maskOf(n, (x, y) => (gm >= 0 ? x < gm : (x - n / 2) * Math.cos(ang) + (y - n / 2) * Math.sin(ang) < off));
    const cv = new Canvas(n);
    const lines = form === 'skein' ? r.int(5, 8) : r.int(4, 6);
    for (let i = 0; i < lines; i++) {
      const rad = form === 'skein' ? (r.chance(0.7) ? 0.62 : 1.1) : r.chance(0.5) ? 1.1 : 0.62;
      const ink = colour ? ([1, 2, 1, 3, 2, 1, 3, 2][i] as number) : 1;
      // a stroke may cross what is there but must not lie alongside it: otherwise the tangle clots
      for (let t = 0; t < 25; t++) {
        const s = new Canvas(n);
        stroke(s, r, rad, ink, Math.round(n * r.range(5, 9)));
        const mine = s.count();
        if (mine < n * 1.2) continue;
        let over = 0;
        let beside = 0;
        for (let k = 0; k < n * n; k++) {
          if (!s.a[k]) continue;
          if (cv.a[k]) {
            over++;
            continue;
          }
          const x = k % n;
          const y = Math.floor(k / n);
          let touch = false;
          for (let dy = -1; dy <= 1 && !touch; dy++) for (let dx = -1; dx <= 1; dx++) if (cv.get(x + dx, y + dy) > 0) touch = true;
          if (touch) beside++;
        }
        if (over > mine * 0.2 || beside > mine * 0.3) continue;
        cv.over(s);
        break;
      }
    }
    // a drop or two of paint, clear of the lines
    const drops = form === 'drops' || (n >= 12 && r.chance(0.5)) ? r.int(1, 3) : 0;
    for (let k = 0; k < drops; k++) {
      for (let t = 0; t < 12; t++) {
        const dx = r.int(0, n - 2);
        const dy = r.int(0, n - 2);
        const probe = new Canvas(n);
        probe.rect(dx, dy, dx + 2, dy + 2, 1);
        if (cv.near(probe, 1)) continue;
        cv.rect(dx, dy, dx + 2, dy + 2, colour ? 3 - (k % 2) : 1);
        break;
      }
    }
    const c = new Canvas(n);
    for (let i = 0; i < n * n; i++) {
      const line = cv.a[i] as number;
      c.a[i] = line > 0 ? (ground[i] && line === 1 ? 0 : colour ? line : 1) : ground[i] ? 1 : 0;
    }
    const dens = c.count() / (n * n);
    if (dens < 0.4 || dens > 0.64 || !clean(c)) continue;
    const accent = colour ? (inks[2] as Ink).name : '';
    const title = colour
      ? r.pick([`Tangle in ${inkName(inks, 1)} and ${accent}`, `Skein in ${inkName(inks, 1)}, ${accent} and ${inkName(inks, 2)}`, `Loops and drops, no. ${no}`])
      : r.pick(['Tangle in black', `Skein, no. ${no}`, 'Loops and drops', 'Black tangle, white ground']);
    return { c, form, title };
  }
  return null;
};

const STYLE_FNS: Record<AbstractStyle, StyleFn> = { stijl, supre, bauhaus, albers, constr, deco, cubist, figure, drip };

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/** Compose a picture, or null when this seed's attempt does not make a picture that passes the checks. Pure. */
export function composeAbstract(style: AbstractStyle, side: number, colour: boolean, seed: number): AbstractPicture | null {
  if (side < STYLE_MIN_SIDE[style]) return null;
  const r = new Rng(hashSeed(seed >>> 0, `abstract:${style}:${side}:${colour ? 'c' : 'b'}`));
  const pal = colour ? (r.pick(STYLE_PALETTES[style] ?? PALETTES) as readonly Ink[]) : [BLACK];
  const no = 1 + (seed % 97);
  const d = STYLE_FNS[style](side, colour, r, colour ? pal : [BLACK, BLACK, BLACK], no);
  if (!d) return null;
  // renumber the inks actually used 1..k in order of first use by number
  const used = [...new Set(d.c.a.filter((v) => v > 0))].sort((a, b) => a - b);
  const cells = d.c.a.map((v) => (v === 0 ? 0 : used.indexOf(v) + 1));
  if (!colour && used.length > 1) return null;
  const inks = colour ? used.map((v) => pal[v - 1] as Ink) : [BLACK];
  if (colour && inks.length < 2) return null;
  if (abstractIssues(cells, side).length > 0) return null;
  return { style, side, colour, seed, cells, inks, title: d.title, form: d.form };
}

/** The key of a picture in the pool: "ab/<style>_<side><b|c>_<seed>". */
export const abstractKey = (style: AbstractStyle, side: number, colour: boolean, seed: number): string => `ab/${style}_${side}${colour ? 'c' : 'b'}_${seed}`;
export const isAbstractKey = (key: string): boolean => key.startsWith('ab/');

const KEY_RE = /^ab\/([a-z]+)_(\d+)([bc])_(\d+)$/;
export function parseAbstractKey(key: string): { style: AbstractStyle; side: number; colour: boolean; seed: number } | null {
  const m = KEY_RE.exec(key);
  if (!m) return null;
  const style = m[1] as AbstractStyle;
  if (!ABSTRACT_STYLES.includes(style)) return null;
  return { style, side: Number(m[2]), colour: m[3] === 'c', seed: Number(m[4]) };
}

const cache = new Map<string, AbstractPicture | null>();
/** The picture a pool key names (cached). */
export function abstractPicture(key: string): AbstractPicture | null {
  if (cache.has(key)) return cache.get(key) ?? null;
  const p = parseAbstractKey(key);
  const pic = p ? composeAbstract(p.style, p.side, p.colour, p.seed) : null;
  cache.set(key, pic);
  return pic;
}

/** The pool keys offered at a board side and mode, styles in a fixed order (the curated seeds). */
const keyCache = new Map<string, readonly string[]>();
export function abstractKeys(side: number, colour: boolean): readonly string[] {
  const id = `${side}${colour ? 'c' : 'b'}`;
  let keys = keyCache.get(id);
  if (!keys) {
    const row = ABSTRACT_CURATED[id] ?? {};
    keys = ABSTRACT_STYLES.flatMap((st) => (row[st] ?? []).map((seed) => abstractKey(st, side, colour, seed)));
    keyCache.set(id, keys);
  }
  return keys;
}

/** The style of a key ("ab/stijl_10b_7" is "stijl"). */
export const abstractStyleOf = (key: string): AbstractStyle | null => parseAbstractKey(key)?.style ?? null;

/** The board side of a key. */
export const abstractSideOf = (key: string): number => parseAbstractKey(key)?.side ?? 0;

/** The picture as an SVG data URL, one square per inked tile: in its own inks, or black (for the gilded mask of a one-colour picture). */
export function abstractUrl(key: string): string {
  const p = abstractPicture(key);
  if (!p) return '';
  const rects: string[] = [];
  for (let i = 0; i < p.cells.length; i++) {
    const v = p.cells[i] as number;
    if (v === 0) continue;
    const fill = p.colour ? ` fill='${(p.inks[v - 1] as Ink).hex}'` : '';
    rects.push(`<rect x='${i % p.side}' y='${Math.floor(i / p.side)}' width='1.02' height='1.02'${fill}/>`);
  }
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${p.side} ${p.side}' shape-rendering='crispEdges'>${rects.join('')}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

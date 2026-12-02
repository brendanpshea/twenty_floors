/**
 * Strongbox Packing art: every tray piece is a different treasure (colour, a pattern over it and a small glyph in one cell, so the
 * pieces read without telling the colours apart), and the pieces already in the box are iron-grey with a painted item on them. Built
 * with createElementNS and plain elements only (never innerHTML).
 */
import { STRONGBOX_LOOKS } from '../../puzzles';
import type { StrongboxPiece } from '../../puzzles/types';
import { itemIconUrl } from '../itemIcons';
import { svgEl } from './glyphs';
import { h } from './util';

export interface Look {
  name: string;
  /** Body colour, light edge, dark edge. */
  c: string;
  hi: string;
  lo: string;
  /** CSS pattern class laid over the colour. */
  pat: string;
  /** Glyph path in a 24 x 24 box. */
  d: string;
  /** What kind of glyph: strokes only (rings) or filled. */
  fill: boolean;
}

/** Same order as STRONGBOX_LOOKS in src/puzzles/strongbox.ts. */
export const LOOKS: readonly Look[] = [
  { name: 'gold coins', c: '#e3b53a', hi: '#ffe28a', lo: '#8a6412', pat: 'sb-p0', d: 'M12 5a7 7 0 1 0 .01 0zM12 9a3 3 0 1 0 .01 0z', fill: false },
  { name: 'ruby', c: '#d6414f', hi: '#ff9aa2', lo: '#7d1420', pat: 'sb-p1', d: 'M12 3.8l7 8.2-7 8.2-7-8.2z', fill: true },
  { name: 'emerald', c: '#33b176', hi: '#97efc2', lo: '#136a41', pat: 'sb-p2', d: 'M12 3.4l7 4v9.2l-7 4-7-4V7.4z', fill: true },
  { name: 'sapphire', c: '#4a82e6', hi: '#a9c8ff', lo: '#1f4590', pat: 'sb-p3', d: 'M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', fill: true },
  { name: 'amethyst', c: '#a56be0', hi: '#dcbdff', lo: '#5b2f96', pat: 'sb-p4', d: 'M12 4.2l8 14.2H4z', fill: true },
  { name: 'oak', c: '#c9a05a', hi: '#f1d69a', lo: '#7a5420', pat: 'sb-p5', d: 'M12 4.5a7.5 7.5 0 1 0 .01 0zM12 8.3a3.7 3.7 0 1 0 .01 0z', fill: false },
  { name: 'leather', c: '#94603f', hi: '#d09a72', lo: '#4d2c18', pat: 'sb-p6', d: 'M5 8h14v8H5zM9 12h6', fill: false },
  { name: 'silver', c: '#b6c0ce', hi: '#f1f5fb', lo: '#5d6878', pat: 'sb-p7', d: 'M12 3.4l2.5 6.1 6.1 2.5-6.1 2.5L12 20.6l-2.5-6.1L3.4 12l6.1-2.5z', fill: true },
  { name: 'jade', c: '#29b3ae', hi: '#8ff0ea', lo: '#0f6663', pat: 'sb-p8', d: 'M12 4.2a7.8 7.8 0 1 0 .01 0zM12 9a3 3 0 1 0 .01 0z', fill: false },
  { name: 'pearl', c: '#ece4d2', hi: '#ffffff', lo: '#8f866f', pat: 'sb-p9', d: 'M12 6a6 6 0 1 0 .01 0zM9.2 10.2a3.4 3.4 0 0 1 3.2-1.9', fill: false },
  { name: 'copper', c: '#de7a3a', hi: '#ffbe8a', lo: '#80390f', pat: 'sb-p10', d: 'M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z', fill: true },
  { name: 'rose quartz', c: '#e07ba8', hi: '#ffc2dc', lo: '#8c3260', pat: 'sb-p11', d: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z', fill: true },
];

/** The pieces already in the box: iron, with rivets, and their painted item on one cell. */
export const IRON: Look = { name: 'iron', c: '#6b7384', hi: '#aab2c2', lo: '#2c3140', pat: 'sb-p-iron', d: '', fill: false };

export const lookCount = STRONGBOX_LOOKS.length;

export function lookOf(piece: StrongboxPiece): Look {
  if (piece.fixed) return IRON;
  return LOOKS[(piece.art as number) % LOOKS.length] as Look;
}

/** Which cell of a shape carries the glyph: the one nearest its centre. */
export function keyCell(cells: readonly (readonly [number, number])[]): number {
  let cr = 0;
  let cc = 0;
  for (const [r, c] of cells) {
    cr += r;
    cc += c;
  }
  cr /= cells.length;
  cc /= cells.length;
  let best = 0;
  let bestD = Infinity;
  cells.forEach(([r, c], i) => {
    const d = (r - cr) ** 2 + (c - cc) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** Edge classes of a cell: which of its four sides border something that is not part of the same piece. */
export function edgeClasses(has: (r: number, c: number) => boolean, r: number, c: number): string {
  return `${has(r - 1, c) ? '' : ' e-t'}${has(r, c + 1) ? '' : ' e-r'}${has(r + 1, c) ? '' : ' e-b'}${has(r, c - 1) ? '' : ' e-l'}`;
}

export function glyphEl(look: Look): SVGSVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 24 24', class: 'tf-sb-glyph', 'aria-hidden': 'true', focusable: 'false' });
  svg.appendChild(
    svgEl('path', look.fill
      ? { d: look.d, fill: 'rgba(255,255,255,0.55)', stroke: 'rgba(24,12,8,0.7)', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }
      : { d: look.d, fill: 'none', stroke: 'rgba(24,12,8,0.72)', 'stroke-width': 2.1, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'fill-rule': 'evenodd' }),
  );
  return svg;
}

/** Fill a cell element with a piece's look. `withMark`: it carries the glyph (or the painted item of a fixed piece). */
export function paintCell(el: HTMLElement, piece: StrongboxPiece, edges: string, withMark: boolean): void {
  const look = lookOf(piece);
  el.className = `tf-sb-cell is-filled ${look.pat}${edges}${piece.fixed ? ' is-fixed' : ''}`;
  el.style.setProperty('--sb-c', look.c);
  el.style.setProperty('--sb-hi', look.hi);
  el.style.setProperty('--sb-lo', look.lo);
  el.replaceChildren();
  if (!withMark) return;
  if (piece.fixed && typeof piece.art === 'string') {
    const img = document.createElement('img');
    img.className = 'tf-sb-item';
    img.alt = '';
    img.draggable = false;
    img.src = itemIconUrl(piece.art);
    el.appendChild(img);
  } else if (!piece.fixed) el.appendChild(glyphEl(look));
}

/** A whole piece as a small grid of cells (the tray, the drag preview, the explainer). `px` is one cell. */
export function shapeEl(cells: readonly (readonly [number, number])[], piece: StrongboxPiece, px: number, cls = ''): HTMLElement {
  const rows = Math.max(...cells.map((c) => c[0])) + 1;
  const cols = Math.max(...cells.map((c) => c[1])) + 1;
  const el = h('span', `tf-sb-shape ${cls}`.trim());
  el.style.setProperty('--sb-px', `${px}px`);
  el.style.gridTemplateColumns = `repeat(${cols}, var(--sb-px))`;
  el.style.gridTemplateRows = `repeat(${rows}, var(--sb-px))`;
  const set = new Set(cells.map(([r, c]) => `${r},${c}`));
  const has = (r: number, c: number): boolean => set.has(`${r},${c}`);
  const mark = keyCell(cells);
  cells.forEach(([r, c], i) => {
    const cell = h('span', 'tf-sb-cell');
    cell.style.gridArea = `${r + 1} / ${c + 1}`;
    paintCell(cell, piece, edgeClasses(has, r, c), i === mark);
    el.appendChild(cell);
  });
  return el;
}

export const pieceLabel = (piece: StrongboxPiece): string => (piece.fixed ? `${piece.look} (fixed)` : `${piece.look}, ${piece.shape}`);

/** A tiny finished box for the explainer: two corner pieces (ruby and emerald) filling a 3 x 2 box. */
export function miniBoxEl(px: number): HTMLElement {
  const ruby: StrongboxPiece = { cells: [[0, 0], [1, 0], [1, 1]], shape: 'corner', fixed: false, look: 'ruby', art: 1 };
  const emerald: StrongboxPiece = { cells: [[0, 1], [0, 2], [1, 2]], shape: 'corner', fixed: false, look: 'emerald', art: 2 };
  const el = h('span', 'tf-sb-shape tf-sb-mini');
  el.style.setProperty('--sb-px', `${px}px`);
  el.style.gridTemplateColumns = 'repeat(3, var(--sb-px))';
  el.style.gridTemplateRows = 'repeat(2, var(--sb-px))';
  for (const p of [ruby, emerald]) {
    const set = new Set(p.cells.map(([r, c]) => `${r},${c}`));
    const has = (r: number, c: number): boolean => set.has(`${r},${c}`);
    const mark = keyCell(p.cells);
    p.cells.forEach(([r, c], i) => {
      const cell = h('span', 'tf-sb-cell');
      cell.style.gridArea = `${r + 1} / ${c + 1}`;
      paintCell(cell, p, edgeClasses(has, r, c), i === mark);
      el.appendChild(cell);
    });
  }
  return el;
}

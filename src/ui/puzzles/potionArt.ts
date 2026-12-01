/**
 * Potion Drop art: capsule halves and curse motes. Every colour has its own SHAPE as well (circle, drop, leaf, diamond, square), so
 * the board reads without telling the colours apart. Built with createElementNS only (never innerHTML).
 */
import { MOTE, colourOf, isMote } from '../../puzzles';
import { svgEl } from './glyphs';
import { h } from './util';

export interface PotionHue {
  name: string;
  shape: string;
  /** Body colour, its light edge and its dark edge. */
  c: string;
  hi: string;
  lo: string;
  /** Glyph path in a 24 x 24 box. */
  d: string;
}

/** Index 0 is colour 1 (red) ... index 4 is colour 5 (purple). */
export const POTION_HUES: readonly PotionHue[] = [
  { name: 'red', shape: 'circle', c: '#e8505f', hi: '#ffb0b6', lo: '#9c2330', d: 'M12 6.2a5.8 5.8 0 1 0 .01 0z' },
  { name: 'blue', shape: 'drop', c: '#5b8ff2', hi: '#b6d0ff', lo: '#2c4f9e', d: 'M12 4.2c3.2 4 5.2 6.5 5.2 9.3a5.2 5.2 0 0 1-10.4 0c0-2.8 2-5.3 5.2-9.3z' },
  { name: 'green', shape: 'leaf', c: '#4fc47a', hi: '#a8efc3', lo: '#237a47', d: 'M5.2 18.8C4.6 10.2 9.8 5.2 18.8 5.2c.6 9-4.4 14.2-13.6 13.6zM5.6 18.4l7.4-7.4' },
  { name: 'gold', shape: 'diamond', c: '#f0b93e', hi: '#ffe39a', lo: '#a2701a', d: 'M12 4l7 8-7 8-7-8z' },
  { name: 'purple', shape: 'square', c: '#b184ea', hi: '#dcc6ff', lo: '#6a43a8', d: 'M6.6 6.6h10.8v10.8H6.6z' },
];

export const hueOf = (colour: number): PotionHue => POTION_HUES[(colour - 1 + POTION_HUES.length) % POTION_HUES.length] as PotionHue;

/** "red circle" for a screen reader. */
export const potionName = (colour: number): string => `${hueOf(colour).name} ${hueOf(colour).shape}`;

function glyphSvg(colour: number, mote: boolean): SVGSVGElement {
  const hue = hueOf(colour);
  const svg = svgEl('svg', { viewBox: '0 0 24 24', class: 'tf-pd-glyph', 'aria-hidden': 'true', focusable: 'false' });
  if (mote) {
    svg.appendChild(svgEl('path', { d: hue.d, fill: hue.c, 'fill-opacity': 0.22, stroke: hue.c, 'stroke-width': 1.9, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  } else {
    svg.appendChild(svgEl('path', { d: hue.d, fill: 'rgba(255,255,255,0.5)', stroke: 'rgba(30,10,20,0.62)', 'stroke-width': 1.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  }
  return svg;
}

/**
 * One flask cell's piece: a potion half (value 1..5) or a curse mote (value MOTE + colour). `join` rounds only the outer side, so a
 * capsule in the queue reads as one pill.
 */
export function potionPiece(value: number, join?: 'left' | 'right' | 'top' | 'bottom'): HTMLElement {
  const colour = colourOf(value);
  const mote = isMote(value);
  const hue = hueOf(colour);
  const el = h('span', `tf-pd-piece ${mote ? 'is-mote' : 'is-half'}${join ? ` is-join-${join}` : ''}`);
  el.style.setProperty('--pd-c', hue.c);
  el.style.setProperty('--pd-hi', hue.hi);
  el.style.setProperty('--pd-lo', hue.lo);
  el.dataset.colour = String(colour);
  el.appendChild(glyphSvg(colour, mote));
  return el;
}

/** A capsule (two halves) as one element: `rot` as in the rules (0 flat A left, 1 upright A on top, 2 flat B left, 3 upright B on top). */
export function capsuleEl(cap: readonly [number, number], rot: number, cls = ''): HTMLElement {
  const el = h('span', `tf-pd-capsule ${rot % 2 === 0 ? 'is-flat' : 'is-upright'} ${cls}`.trim());
  const first = rot === 0 || rot === 1 ? cap[0] : cap[1];
  const second = rot === 0 || rot === 1 ? cap[1] : cap[0];
  const flat = rot % 2 === 0;
  el.append(potionPiece(first, flat ? 'left' : 'top'), potionPiece(second, flat ? 'right' : 'bottom'));
  el.setAttribute('aria-label', `${potionName(first)} and ${potionName(second)}`);
  return el;
}

export { MOTE };

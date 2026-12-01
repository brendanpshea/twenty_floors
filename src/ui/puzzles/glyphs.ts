/** SVG glyphs for the puzzle views. Built with createElementNS only (never innerHTML). */

const NS = 'http://www.w3.org/2000/svg';

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  ...children: SVGElement[]
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  for (const c of children) e.appendChild(c);
  return e;
}

interface GlyphDef {
  name: string;
  color: string;
  /** Stroked outline paths. */
  strokes: string[];
  /** Paths filled (translucent) in the same colour. */
  fills?: string[];
  /** Solid fills (dots). */
  solids?: string[];
  /** Thin facet lines drawn over the fill. */
  facets?: string[];
}

/** Six cut gems as painted pegs: each differs in SHAPE (round, cushion, step-cut, drop, hexagon, kite) as well as colour. No letters or sacred marks. */
export const GLYPHS: GlyphDef[] = [
  { name: 'Ruby', color: '#e8505f', strokes: ['M12 3.8a8.2 8.2 0 1 0 .01 0z'], fills: ['M12 3.8a8.2 8.2 0 1 0 .01 0z'], facets: ['M12 8.2a3.8 3.8 0 1 0 .01 0z', 'M12 3.8v4.4', 'M12 15.8v4.4', 'M3.8 12h4.4', 'M15.8 12h4.4'] },
  { name: 'Sapphire', color: '#5b8ff2', strokes: ['M6.5 4.5h11A2 2 0 0 1 19.5 6.5v11a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2z'], fills: ['M6.5 4.5h11A2 2 0 0 1 19.5 6.5v11a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2z'], facets: ['M8.8 8.8h6.4v6.4H8.8z', 'M4.5 4.5l4.3 4.3', 'M19.5 4.5l-4.3 4.3', 'M4.5 19.5l4.3-4.3', 'M19.5 19.5l-4.3-4.3'] },
  { name: 'Emerald', color: '#4fc47a', strokes: ['M8.5 2.8h7l3.5 3.5v11.4l-3.5 3.5h-7L5 17.7V6.3z'], fills: ['M8.5 2.8h7l3.5 3.5v11.4l-3.5 3.5h-7L5 17.7V6.3z'], facets: ['M9 7h6v10H9z', 'M5 6.3L9 7', 'M19 6.3L15 7', 'M5 17.7L9 17', 'M19 17.7L15 17'] },
  { name: 'Topaz', color: '#f0b93e', strokes: ['M12 2.8c3.6 4.6 6.2 7.7 6.2 11.2a6.2 6.2 0 0 1-12.4 0C5.8 10.5 8.4 7.4 12 2.8z'], fills: ['M12 2.8c3.6 4.6 6.2 7.7 6.2 11.2a6.2 6.2 0 0 1-12.4 0C5.8 10.5 8.4 7.4 12 2.8z'], facets: ['M12 2.8v17.4', 'M12 10l-4.6 5.6', 'M12 10l4.6 5.6'] },
  { name: 'Amethyst', color: '#b184ea', strokes: ['M12 2.8l7.8 4.5v9.4L12 21.2l-7.8-4.5V7.3z'], fills: ['M12 2.8l7.8 4.5v9.4L12 21.2l-7.8-4.5V7.3z'], facets: ['M12 12L4.2 7.3', 'M12 12l7.8-4.7', 'M12 12v9.2', 'M8.2 9.6L12 7.4l3.8 2.2'] },
  { name: 'Diamond', color: '#cfe8f5', strokes: ['M7 4.2h10l4 5.3-9 10.8-9-10.8z'], fills: ['M7 4.2h10l4 5.3-9 10.8-9-10.8z'], facets: ['M3 9.5h18', 'M9.2 4.2L7.6 9.5l4.4 10.8', 'M14.8 4.2l1.6 5.3-4.4 10.8'] },
];

export function runeName(i: number): string {
  return GLYPHS[i % GLYPHS.length]?.name ?? 'Gem';
}

/** Glyph by 0-based index. */
export function glyph(index: number): SVGSVGElement {
  const g = GLYPHS[index % GLYPHS.length] as GlyphDef;
  const svg = svgEl('svg', { viewBox: '0 0 24 24', class: 'tf-pz-glyph', 'aria-hidden': 'true', focusable: 'false' });
  svg.style.color = g.color;
  for (const d of g.fills ?? []) svg.appendChild(svgEl('path', { d, fill: 'currentColor', 'fill-opacity': 0.5, stroke: 'none' }));
  for (const d of g.strokes) {
    svg.appendChild(svgEl('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  }
  for (const d of g.facets ?? []) {
    svg.appendChild(svgEl('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1, 'stroke-opacity': 0.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  }
  for (const d of g.solids ?? []) svg.appendChild(svgEl('path', { d, fill: 'currentColor', stroke: 'none' }));
  return svg;
}

const BITS = [1, 2, 4, 8];
const ENDS: Array<[number, number]> = [
  [50, 0],
  [100, 50],
  [50, 100],
  [0, 50],
];
/** Short perpendicular bar marking a loose end, per direction. */
const LOOSE: Array<[number, number, number, number]> = [
  [28, 4, 72, 4],
  [96, 28, 96, 72],
  [28, 96, 72, 96],
  [4, 28, 4, 72],
];

export interface PipeStyle {
  powered: boolean;
  /** Mask of loose ends. */
  loose: number;
  source: boolean;
  locked: boolean;
}

/** One conduit tile, drawn from its mask. */
export function pipeTile(mask: number, st: PipeStyle): SVGSVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 100 100', class: 'tf-pz-pipe', 'aria-hidden': 'true', focusable: 'false' });
  const col = st.powered ? '#66cfc1' : '#a8905a';
  const sink = BITS.filter((b) => mask & b).length === 1;
  for (let d = 0; d < 4; d++) {
    if (!(mask & (BITS[d] as number))) continue;
    const [x, y] = ENDS[d] as [number, number];
    svg.appendChild(svgEl('line', { x1: 50, y1: 50, x2: x, y2: y, stroke: col, 'stroke-width': 24 }));
    svg.appendChild(svgEl('line', { x1: 50, y1: 50, x2: x, y2: y, stroke: '#0b0a10', 'stroke-width': 7, 'stroke-opacity': 0.5 }));
  }
  svg.appendChild(svgEl('circle', { cx: 50, cy: 50, r: sink ? 22 : 16, fill: col }));
  svg.appendChild(svgEl('circle', { cx: 50, cy: 50, r: sink ? 11 : 6, fill: '#0b0a10', 'fill-opacity': 0.55 }));
  if (st.source) {
    svg.appendChild(svgEl('circle', { cx: 50, cy: 50, r: 31, fill: 'none', stroke: '#efd391', 'stroke-width': 5 }));
    svg.appendChild(svgEl('circle', { cx: 50, cy: 50, r: 25, fill: 'none', stroke: '#0b0a10', 'stroke-width': 2, 'stroke-opacity': 0.6 }));
  }
  for (let d = 0; d < 4; d++) {
    if (!(st.loose & (BITS[d] as number))) continue;
    const [x1, y1, x2, y2] = LOOSE[d] as [number, number, number, number];
    svg.appendChild(svgEl('line', { x1, y1, x2, y2, stroke: '#e24a50', 'stroke-width': 7, 'stroke-linecap': 'round' }));
  }
  if (st.locked) {
    for (const [cx, cy] of [
      [12, 12],
      [88, 12],
      [12, 88],
      [88, 88],
    ] as const) {
      svg.appendChild(svgEl('circle', { cx, cy, r: 5.5, fill: '#c9a45c' }));
      svg.appendChild(svgEl('circle', { cx, cy, r: 2, fill: '#0b0a10', 'fill-opacity': 0.6 }));
    }
  }
  return svg;
}

/** Ward mark: a small red glint (a four-point sparkle in the warning colour of a trapped cache's glint) on a tile marked as a trap. */
export function wardFlag(): SVGSVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 24 24', class: 'tf-pz-glyph tf-pz-glint', 'aria-hidden': 'true', focusable: 'false' });
  svg.style.color = '#e60a05';
  svg.appendChild(svgEl('circle', { cx: 12, cy: 12, r: 8.5, fill: 'currentColor', 'fill-opacity': 0.16 }));
  svg.appendChild(svgEl('path', { d: 'M12 2.5c.7 5.2 1.8 8.8 9.5 9.5-7.7.7-8.8 4.3-9.5 9.5-.7-5.2-1.8-8.8-9.5-9.5C10.2 11.3 11.3 7.7 12 2.5z', fill: 'currentColor', 'fill-opacity': 0.9 }));
  svg.appendChild(svgEl('circle', { cx: 12, cy: 12, r: 2.2, fill: '#ffd7c8' }));
  return svg;
}

/** A sprung trap: spiked burst with a cross. */
export function wardSprung(): SVGSVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 24 24', class: 'tf-pz-glyph', 'aria-hidden': 'true', focusable: 'false' });
  svg.style.color = '#f06a6f';
  const pts: string[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (Math.PI * 2 * i) / 16;
    const r = i % 2 === 0 ? 10 : 5.2;
    pts.push(`${(12 + Math.cos(a) * r).toFixed(2)},${(12 + Math.sin(a) * r).toFixed(2)}`);
  }
  svg.appendChild(svgEl('polygon', { points: pts.join(' '), fill: 'currentColor', 'fill-opacity': 0.35, stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linejoin': 'round' }));
  svg.appendChild(svgEl('path', { d: 'M9 9l6 6M15 9l-6 6', stroke: '#fff', 'stroke-width': 1.8, 'stroke-linecap': 'round', fill: 'none' }));
  return svg;
}

export function hourglass(): SVGSVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 24 24', class: 'tf-pz-hourglass', 'aria-hidden': 'true', focusable: 'false' });
  svg.appendChild(svgEl('path', { d: 'M6 3h12M6 21h12M7 3c0 5 4 6 5 9-1 3-5 4-5 9M17 3c0 5-4 6-5 9 1 3 5 4 5 9', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  svg.appendChild(svgEl('path', { d: 'M9.5 18.5c.7-1.4 1.6-1.9 2.5-2 .9.1 1.8.6 2.5 2z', fill: 'currentColor', 'fill-opacity': 0.7 }));
  return svg;
}

/** Padlock for the solved flourish; the shackle lifts via CSS on `.is-open`. */
export function padlock(): SVGSVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 48 56', class: 'tf-pz-padlock', 'aria-hidden': 'true', focusable: 'false' });
  const shackle = svgEl('path', {
    class: 'tf-pz-shackle',
    d: 'M14 26V16a10 10 0 0 1 20 0v10',
    fill: 'none',
    stroke: '#efd391',
    'stroke-width': 5,
    'stroke-linecap': 'round',
  });
  svg.appendChild(shackle);
  svg.appendChild(svgEl('rect', { x: 6, y: 24, width: 36, height: 28, rx: 5, fill: '#c9a45c', stroke: '#7d6535', 'stroke-width': 2 }));
  svg.appendChild(svgEl('circle', { cx: 24, cy: 35, r: 4.5, fill: '#0b0a10' }));
  svg.appendChild(svgEl('path', { d: 'M24 38v8', stroke: '#0b0a10', 'stroke-width': 4, 'stroke-linecap': 'round' }));
  return svg;
}

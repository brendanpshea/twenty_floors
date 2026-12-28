import './floorMap.css';
import type { FloorMapModel, GridPos, MapMarkKind } from '../core/types';
import { usesPointer } from '../input/device';
import { actionFor } from '../input/keymap';
import { button, h } from './dom';

const LABEL: Record<MapMarkKind, string> = {
  npc: 'Someone to talk to', shrine: 'Shrine', quest: 'Your quest', hero: 'You', companion: 'Companion', stairs: 'Stairs', stairsShut: 'Sealed stairs', chest: 'Chest', campfire: 'Campfire', lock: 'Locked door', cache: 'To search', trap: 'Trap', foe: 'Foe', unexplored: 'Unexplored',
};
const COLOUR: Record<MapMarkKind, string> = {
  npc: '#9fd0ff', shrine: '#ffe9a8', quest: '#ffd84a', hero: '#fff3d0', companion: '#66cfc1', stairs: '#8fd46a', stairsShut: '#8c8674', chest: '#efc25a', campfire: '#ff8a3c', lock: '#d9b45a', cache: '#c9a0ff', trap: '#ff6a5a', foe: '#e24a50', unexplored: '#9fc4ff',
};
const CELL_COLOUR = ['', '#5b5344', '#2b2633', '#2f5a72', '#0d0b12'];

/** One mark, centred on (x, y), `r` px in radius: every kind has its own shape, so colour is never the only difference. */
function drawMark(g: CanvasRenderingContext2D, kind: MapMarkKind, x: number, y: number, r: number): void {
  const poly = (pts: number[][]): void => {
    g.beginPath();
    pts.forEach(([a, b], i) => (i ? g.lineTo(x + a! * r, y + b! * r) : g.moveTo(x + a! * r, y + b! * r)));
    g.closePath();
  };
  g.fillStyle = COLOUR[kind];
  g.strokeStyle = '#0b0a10';
  g.lineWidth = Math.max(1, r * 0.28);
  g.lineJoin = 'round';
  switch (kind) {
    case 'hero':
      poly([[0, -1.25], [0.95, 0.95], [0, 0.45], [-0.95, 0.95]]);
      break;
    case 'stairs':
    case 'stairsShut':
      poly([[-1, -1], [-0.3, -1], [-0.3, -0.3], [0.35, -0.3], [0.35, 0.35], [1, 0.35], [1, 1], [-1, 1]]);
      break;
    case 'chest':
      poly([[-1, -0.7], [1, -0.7], [1, 0.8], [-1, 0.8]]);
      break;
    case 'campfire':
      poly([[0, -1.2], [0.85, 0.3], [0.5, 1], [-0.5, 1], [-0.85, 0.3]]);
      break;
    case 'lock':
      poly([[-0.9, -0.1], [-0.5, -0.1], [-0.5, -1], [0.5, -1], [0.5, -0.1], [0.9, -0.1], [0.9, 1], [-0.9, 1]]);
      break;
    case 'trap':
      poly([[0, -1.05], [1.05, 0.9], [-1.05, 0.9]]);
      break;
    case 'cache':
      poly([[0, -1], [0.8, 0], [0, 1], [-0.8, 0]]);
      break;
    case 'npc':
      // A speech bubble.
      poly([[-1, -0.9], [1, -0.9], [1, 0.4], [0, 0.4], [-0.5, 1.1], [-0.5, 0.4], [-1, 0.4]]);
      break;
    case 'shrine':
      // A four-pointed star.
      poly([[0, -1.3], [0.3, -0.3], [1.2, 0], [0.3, 0.3], [0, 1.3], [-0.3, 0.3], [-1.2, 0], [-0.3, -0.3]]);
      break;
    case 'quest':
      // A flag.
      poly([[-0.7, -1.2], [1.1, -0.6], [-0.3, 0], [-0.3, 1.2], [-0.7, 1.2]]);
      break;
    case 'unexplored':
      g.font = `700 ${Math.round(r * 2.6)}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.strokeText('?', x, y);
      g.fillText('?', x, y);
      return;
    default:
      g.beginPath();
      g.arc(x, y, r * (kind === 'foe' ? 0.85 : 0.75), 0, Math.PI * 2);
  }
  g.stroke();
  g.fill();
}

export interface MapView {
  /** Cell coordinates (cell middles are at .5) to canvas px. */
  toPx(x: number, y: number): { x: number; y: number };
  toCell(px: number, py: number): { x: number; y: number };
  scale: number;
}

/** Fit the seen part of the floor, turned by the camera's yaw, into a `w` x `h` box. Pure. */
export function mapView(m: Pick<FloorMapModel, 'cells' | 'width' | 'height' | 'yaw'>, w: number, h: number, pad = 14, maxScale = 22): MapView {
  const c = Math.cos(m.yaw);
  const s = Math.sin(m.yaw);
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < m.cells.length; i++) {
    if (!m.cells[i]) continue;
    const cx = (i % m.width) + 0.5;
    const cy = Math.floor(i / m.width) + 0.5;
    const u = cx * c - cy * s;
    const v = cx * s + cy * c;
    x0 = Math.min(x0, u - 0.7);
    x1 = Math.max(x1, u + 0.7);
    y0 = Math.min(y0, v - 0.7);
    y1 = Math.max(y1, v + 0.7);
  }
  if (x0 > x1) [x0, x1, y0, y1] = [0, 1, 0, 1];
  const scale = Math.min(maxScale, (w - pad * 2) / (x1 - x0), (h - pad * 2) / (y1 - y0));
  const ox = w / 2 - ((x0 + x1) / 2) * scale;
  const oy = h / 2 - ((y0 + y1) / 2) * scale;
  return {
    scale,
    toPx: (x, y) => ({ x: ox + (x * c - y * s) * scale, y: oy + (x * s + y * c) * scale }),
    toCell: (px, py) => {
      const u = (px - ox) / scale;
      const v = (py - oy) / scale;
      return { x: u * c + v * s, y: -u * s + v * c };
    },
  };
}

/** The cell a click at (px, py) means: the nearest mark within reach, else the walkable seen cell under it, else null. Pure. */
export function mapPick(m: FloorMapModel, view: MapView, px: number, py: number, reach = 14): GridPos | null {
  let best: { pos: GridPos; d: number } | null = null;
  for (const k of m.marks) {
    if (k.kind === 'hero' || k.kind === 'companion') continue;
    const p = view.toPx(k.pos.x + 0.5, k.pos.y + 0.5);
    const d = Math.hypot(p.x - px, p.y - py);
    if (d <= reach && (!best || d < best.d)) best = { pos: k.pos, d };
  }
  if (best) return { ...best.pos };
  const c = view.toCell(px, py);
  const x = Math.floor(c.x);
  const y = Math.floor(c.y);
  if (x < 0 || y < 0 || x >= m.width || y >= m.height) return null;
  const code = m.cells[y * m.width + x];
  return code === 1 || code === 3 ? { x, y } : null;
}

/** The floor map screen. `done` gets the cell to walk to, or null. */
export function buildFloorMap(m: FloorMapModel, done: (to: GridPos | null) => void): HTMLElement {
  const root = h('div', 'tf-screen tf-screen--menu tf-screen--map');
  root.tabIndex = -1;
  const box = h('div', 'tf-modal tf-map');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'Floor map');
  const canvas = h('canvas', 'tf-map-canvas');
  const kinds = (Object.keys(LABEL) as MapMarkKind[]).filter((k) => m.marks.some((x) => x.kind === k));
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `Map of ${m.title}. ${kinds.filter((k) => k !== 'hero').map((k) => `${LABEL[k]}: ${m.marks.filter((x) => x.kind === k).length}`).join(', ')}`);
  const legend = h('ul', 'tf-map-legend');
  for (const k of kinds) {
    const li = h('li');
    const ic = h('canvas', 'tf-map-key');
    ic.width = ic.height = 36;
    const g = ic.getContext('2d');
    if (g) drawMark(g, k, 18, 18, 11);
    li.append(ic, h('span', '', LABEL[k]));
    legend.append(li);
  }
  const close = button('tf-btn tf-btn--primary', 'Close', () => done(null));
  const foot = h('footer', 'tf-map-foot');
  foot.append(close, h('span', 'tf-map-note', `${usesPointer() ? 'Click' : 'Tap'} a place to walk there.`));
  box.append(h('h1', 'tf-modal-title', m.title), ...(m.goal ? [h('p', 'tf-map-goal', m.goal)] : []), canvas, legend, foot);
  root.append(box);

  let view = mapView(m, 1, 1);
  const draw = (): void => {
    const w = canvas.clientWidth;
    const hh = canvas.clientHeight;
    const g = canvas.getContext('2d');
    if (!g || w < 2 || hh < 2) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(hh * dpr);
    view = mapView(m, w, hh);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Cells overlap by a hair, so the turned grid shows no seams.
    const e = 0.08;
    for (let i = 0; i < m.cells.length; i++) {
      const code = m.cells[i] as number;
      if (!code) continue;
      const x = i % m.width;
      const y = Math.floor(i / m.width);
      g.fillStyle = CELL_COLOUR[code] ?? '';
      g.beginPath();
      for (const [a, b] of [[-e, -e], [1 + e, -e], [1 + e, 1 + e], [-e, 1 + e]] as const) {
        const p = view.toPx(x + a, y + b);
        g.lineTo(p.x, p.y);
      }
      g.fill();
    }
    const r = Math.max(5, Math.min(9, view.scale * 0.6));
    for (const k of m.marks) {
      const p = view.toPx(k.pos.x + 0.5, k.pos.y + 0.5);
      drawMark(g, k.kind, p.x, p.y, r);
    }
  };
  const at = (ev: MouseEvent): GridPos | null => {
    const b = canvas.getBoundingClientRect();
    return mapPick(m, view, ev.clientX - b.left, ev.clientY - b.top);
  };
  canvas.addEventListener('click', (ev) => {
    const to = at(ev);
    if (to) done(to);
  });
  canvas.addEventListener('mousemove', (ev) => (canvas.style.cursor = at(ev) ? 'pointer' : 'default'));
  root.addEventListener('keydown', (ev) => {
    if (ev.key === 'Tab') {
      // The Close button is the only stop.
      ev.preventDefault();
      close.focus({ preventScroll: true });
      return;
    }
    const a = actionFor(ev);
    if (ev.key !== 'Escape' && a !== 'map' && a !== 'more') return;
    ev.preventDefault();
    ev.stopPropagation();
    done(null);
  });
  root.addEventListener('pointerdown', (ev) => {
    if (ev.target === root) queueMicrotask(() => close.focus({ preventScroll: true }));
  });
  // Drawn when it has a size, and again when that changes; the observer lets go once the screen is gone.
  const obs = new ResizeObserver(() => (root.isConnected ? draw() : obs.disconnect()));
  obs.observe(canvas);
  queueMicrotask(() => close.focus({ preventScroll: true }));
  return root;
}

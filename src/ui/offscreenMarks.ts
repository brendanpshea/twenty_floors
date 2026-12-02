/**
 * Off-screen enemy arrows. During a fight each living hostile that is not in view gets a small arrow at the screen edge, pointing
 * toward it and tinted by threat (normal / elite / boss), with its woodcut portrait when it has one (else a dot). Tapping one pans
 * the camera to that enemy. The layer ignores the pointer except on the arrows themselves, and does nothing outside a fight.
 */
import type { ThreatMark } from '../core/types';
import { setMonsterPortrait } from './monsterPortraits';
import './offscreen.css';

export type { Threat, ThreatMark } from '../core/types';

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface EdgeMark {
  /** Where the arrow sits, on the rectangle's border. */
  x: number;
  y: number;
  /** Direction toward the target, radians (0 = right, clockwise on screen). */
  angle: number;
}

/** True when a screen point is inside the rectangle. */
export function insideRect(x: number, y: number, r: Rect): boolean {
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

/**
 * Where an arrow for an off-screen point goes: the point where the line from the middle of `r` to (x, y) crosses r's border,
 * and the angle of that line. A point inside `r` has no arrow (null). Pure.
 */
export function edgeMark(x: number, y: number, r: Rect): EdgeMark | null {
  if (insideRect(x, y, r)) return null;
  const cx = (r.left + r.right) / 2;
  const cy = (r.top + r.bottom) / 2;
  const hw = (r.right - r.left) / 2;
  const hh = (r.bottom - r.top) / 2;
  const dx = x - cx;
  const dy = y - cy;
  const t = Math.min(dx === 0 ? Infinity : hw / Math.abs(dx), dy === 0 ? Infinity : hh / Math.abs(dy));
  return { x: cx + dx * t, y: cy + dy * t, angle: Math.atan2(dy, dx) };
}

/** Arrows of the same side that would overlap are pushed apart along the border (a few px). Keeps the order of `marks`. */
export function spreadMarks(marks: { x: number; y: number }[], r: Rect, gap: number): void {
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < marks.length; i++) {
      for (let j = i + 1; j < marks.length; j++) {
        const a = marks[i]!;
        const b = marks[j]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d >= gap) continue;
        const k = (gap - d) / 2;
        // Slide along the border they share: horizontal on the top and bottom edges, vertical on the sides.
        const onSide = (m: { x: number; y: number }): boolean => m.x <= r.left + 1 || m.x >= r.right - 1;
        const ux = onSide(a) && onSide(b) ? 0 : dx >= 0 ? 1 : -1;
        const uy = onSide(a) && onSide(b) ? (dy >= 0 ? 1 : -1) : 0;
        a.x -= ux * k;
        b.x += ux * k;
        a.y -= uy * k;
        b.y += uy * k;
        for (const m of [a, b]) {
          m.x = Math.min(r.right, Math.max(r.left, m.x));
          m.y = Math.min(r.bottom, Math.max(r.top, m.y));
        }
      }
    }
  }
}

/**
 * Keep arrows clear of a tip banner: a box in the top half pushes the rect's top below it, a box in the bottom half pulls its
 * bottom above it. The result never collapses below `minSpan` tall. A null box (no tip up) leaves the rect alone. Pure.
 */
export function avoidBox(r: Rect, box: Rect | null, h: number, size: number, minSpan = 48): Rect {
  if (!box) return r;
  const pad = size / 2 + 4;
  const out = { ...r };
  if ((box.top + box.bottom) / 2 < h / 2) out.top = Math.max(r.top, box.bottom + pad);
  else out.bottom = Math.min(r.bottom, box.top - pad);
  if (out.bottom - out.top < minSpan) return r;
  return out;
}

/** One enemy as the renderer sees it this frame: where it is on screen, in client pixels (may be outside the viewport). */
export interface ProjectedMark {
  id: string;
  x: number;
  y: number;
}

interface Item {
  el: HTMLButtonElement;
  arrow: HTMLSpanElement;
  face: HTMLSpanElement;
  key: string;
  shown: boolean;
}

const SIZE = 44;

export class OffscreenMarks {
  readonly el: HTMLDivElement;
  /** A tap on an arrow: pan to that enemy. */
  onPick: ((id: string) => void) | null = null;
  private marks: ThreatMark[] = [];
  private items = new Map<string, Item>();
  private hudBand: { top: number; bottom: number } | null = null;
  private hudAt = 0;
  private hudW = 0;
  private hudH = 0;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'tf-offmarks';
    this.el.hidden = true;
    parent.prepend(this.el); // under the HUD and the screens
  }

  /** The hostiles to mark (null or empty outside a fight). */
  setMarks(marks: ThreatMark[] | null): void {
    this.marks = marks ?? [];
    for (const [id, it] of this.items) {
      if (!this.marks.some((m) => m.id === id)) {
        it.el.remove();
        this.items.delete(id);
      }
    }
    if (this.marks.length === 0) this.el.hidden = true;
  }

  /** Flash one enemy's arrow (it struck out of view): a pulse for about a second. No-op when the enemy is on screen. */
  flash(id: string): void {
    const it = this.items.get(id);
    if (!it || !it.shown) return;
    it.el.classList.remove('is-flash');
    void it.el.offsetWidth; // restart the animation
    it.el.classList.add('is-flash');
    window.setTimeout(() => it.el.classList.remove('is-flash'), 1300);
  }

  get active(): boolean {
    return this.marks.length > 0;
  }

  /** The marks as set, for the renderer to project. */
  get wanted(): readonly ThreatMark[] {
    return this.marks;
  }

  /**
   * Where arrows may sit: the viewport less the HUD's top and bottom blocks (measured, about four times a second), in client
   * pixels. Shared with the renderer, which counts an enemy under the HUD as off screen too.
   */
  safeRect(w: number, h: number): Rect {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    if (!this.hudBand || now - this.hudAt > 250 || this.hudW !== w || this.hudH !== h) {
      this.hudAt = now;
      this.hudW = w;
      this.hudH = h;
      const edge = (sel: string, bottom: boolean): number | null => {
        const el = typeof document !== 'undefined' ? document.querySelector(sel) : null;
        if (!el || el.getClientRects().length === 0) return null;
        const r = el.getBoundingClientRect();
        return bottom ? r.bottom : r.top;
      };
      this.hudBand = { top: edge('.tf-hud-top', true) ?? 60, bottom: edge('.tf-hud-bottom', false) ?? h - 140 };
    }
    const side = SIZE / 2 + 8;
    const top = this.hudBand.top + SIZE / 2 + 4;
    const bottom = this.hudBand.bottom - SIZE / 2 - 4;
    const base = { left: side, top, right: Math.max(side + 1, w - side), bottom: Math.max(top + 1, bottom) };
    // The tip banner comes and goes quickly, so it is read every call (a query, plus one rect while it is up).
    return avoidBox(base, this.tipBox(), h, SIZE);
  }

  /** The tip banner on screen, if one is up (not one fading out). */
  private tipBox(): Rect | null {
    const el = typeof document !== 'undefined' ? document.querySelector('.tf-hintbox:not(.is-out)') : null;
    if (!el || el.getClientRects().length === 0) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }

  /** Per frame: place an arrow for each projected enemy that is outside the safe rectangle, hide the rest. */
  update(projected: ProjectedMark[], w: number, h: number): void {
    if (this.marks.length === 0) return;
    const rect = this.safeRect(w, h);
    const out: { m: ThreatMark; e: EdgeMark; id: string; x: number; y: number }[] = [];
    for (const p of projected) {
      const m = this.marks.find((q) => q.id === p.id);
      if (!m) continue;
      const e = edgeMark(p.x, p.y, rect);
      if (e) out.push({ m, e, id: p.id, x: e.x, y: e.y });
    }
    spreadMarks(out, rect, SIZE + 4);
    const shownIds = new Set<string>();
    for (const o of out) {
      shownIds.add(o.id);
      const it = this.item(o.m);
      it.el.style.transform = `translate(${(o.x - SIZE / 2).toFixed(1)}px, ${(o.y - SIZE / 2).toFixed(1)}px)`;
      it.arrow.style.transform = `rotate(${o.e.angle.toFixed(3)}rad)`;
      if (!it.shown) {
        it.shown = true;
        it.el.hidden = false;
      }
    }
    for (const [id, it] of this.items) {
      if (!shownIds.has(id) && it.shown) {
        it.shown = false;
        it.el.hidden = true;
      }
    }
    this.el.hidden = shownIds.size === 0;
  }

  private item(m: ThreatMark): Item {
    let it = this.items.get(m.id);
    if (!it) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `tf-offmark tf-offmark--${m.threat}`;
      el.hidden = true;
      const arrow = document.createElement('span');
      arrow.className = 'tf-offmark__arrow';
      const face = document.createElement('span');
      face.className = 'tf-mport tf-mport--tile tf-offmark__face';
      const dot = document.createElement('span');
      dot.className = 'tf-offmark__dot';
      el.append(arrow, face, dot);
      const id = m.id;
      el.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.onPick?.(id);
      });
      el.setAttribute('aria-label', `${m.name ?? 'Enemy'} is off screen. Pan to it.`);
      this.el.append(el);
      const hasFace = setMonsterPortrait(face, m.defId, m.id, m.depth, 'tile');
      face.hidden = !hasFace;
      dot.hidden = hasFace;
      it = { el, arrow, face, key: `${m.defId ?? ''}`, shown: false };
      this.items.set(m.id, it);
    }
    return it;
  }
}

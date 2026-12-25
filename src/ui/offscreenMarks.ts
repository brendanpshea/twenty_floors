/**
 * Off-screen enemy arrows. During a fight each living hostile that is not in view gets a small arrow at the screen edge, pointing
 * toward it and tinted by threat (normal / elite / boss), with its woodcut portrait when it has one (else a dot). Tapping one pans
 * the camera to that enemy. The layer ignores the pointer except on the arrows themselves, and does nothing outside a fight.
 */
import type { Threat, ThreatMark } from '../core/types';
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

/**
 * Keep clear of a card that stands at the left of a wide screen: the rect starts to the right of it. Null when the card is not at the
 * left, or leaves less than 45 percent of the width (then it is avoided above or below, `avoidBox`). Pure.
 */
export function avoidLeftCard(r: Rect, box: Rect, w: number, size: number): Rect | null {
  const left = box.right + size / 2 + 4;
  if (box.left > w * 0.1 || r.right - left < w * 0.45) return null;
  return { ...r, left: Math.max(r.left, left) };
}

/**
 * A phone on its side: the hero panel in the corner is far taller than the rest of the bottom HUD, and counting its height across the
 * whole width leaves a thin strip. When standing to the right of it gives a quarter more height and keeps over half the width, the
 * clear rect is that instead. `panel` is the corner block, `rest` the top of everything else at the bottom. Pure.
 */
export function besidePanel(r: Rect, panel: Rect, rest: number, w: number, h: number, size: number): Rect {
  if (h > 520 || w <= h) return r;
  const pad = size / 2 + 4;
  const out = { ...r, left: Math.max(r.left, panel.right + pad), bottom: Math.max(r.bottom, rest - pad) };
  if (out.bottom - r.top < (r.bottom - r.top) * 1.25 || out.right - out.left < (r.right - r.left) * 0.55) return r;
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
  dot: HTMLSpanElement;
  badge: HTMLSpanElement;
  /** Whose portrait is drawn now. */
  leadId: string;
  /** Members of the cluster this arrow stands for, nearest first (tap order). */
  members: string[];
  tap: number;
  shown: boolean;
}

/** At most this many arrows are drawn; the rest of the clusters are dropped (least threatening, farthest first). */
export const MAX_ARROWS = 4;

const RANK: Record<Threat, number> = { boss: 2, elite: 1, normal: 0 };

/** One off-screen enemy at its edge position, with its distance from the safe rectangle's middle (smaller = nearer). */
export interface ClusterItem {
  mark: ThreatMark;
  x: number;
  y: number;
  angle: number;
  dist: number;
}

export interface Cluster {
  /** The most threatening member (ties: nearest): its portrait and tint show. */
  lead: ClusterItem;
  /** All members, nearest first. */
  members: ClusterItem[];
  x: number;
  y: number;
  angle: number;
}

function moreThreatening(a: ClusterItem, b: ClusterItem): number {
  return RANK[b.mark.threat] - RANK[a.mark.threat] || a.dist - b.dist;
}

function angleGap(a: number, b: number): number {
  const d = Math.abs(a - b) % (Math.PI * 2);
  return d > Math.PI ? Math.PI * 2 - d : d;
}

/**
 * Merge arrows that would crowd each other: two whose edge positions are within 1.5 arrow sizes, or that point within 20 degrees
 * of each other, share one arrow (transitively). The arrow shows its most threatening member (boss > elite > normal, then
 * nearest). At most `max` clusters are kept, the most threatening / nearest first. Pure.
 */
export function clusterMarks(items: ClusterItem[], size: number, max = MAX_ARROWS, angleLimit = (20 * Math.PI) / 180): Cluster[] {
  const parent = items.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]!;
      const b = items[j]!;
      if (Math.hypot(a.x - b.x, a.y - b.y) <= size * 1.5 || angleGap(a.angle, b.angle) <= angleLimit) parent[find(j)] = find(i);
    }
  }
  const groups = new Map<number, ClusterItem[]>();
  items.forEach((it, i) => {
    const r = find(i);
    const g = groups.get(r);
    if (g) g.push(it);
    else groups.set(r, [it]);
  });
  const out: Cluster[] = [];
  for (const g of groups.values()) {
    const lead = [...g].sort(moreThreatening)[0]!;
    out.push({ lead, members: [...g].sort((a, b) => a.dist - b.dist), x: lead.x, y: lead.y, angle: lead.angle });
  }
  out.sort((a, b) => moreThreatening(a.lead, b.lead));
  return out.slice(0, Math.max(0, max));
}

/** What the fight code knows about a creature, for choosing who gets an arrow. */
export interface MarkCandidate {
  id: string;
  dead: boolean;
  hostile: boolean;
  visible: boolean;
  mark: ThreatMark;
}

/** Only creatures in the current fight (initiative order), alive, hostile and seen by the player get an arrow. Pure. */
export function selectThreatMarks(order: readonly string[], candidates: readonly MarkCandidate[]): ThreatMark[] {
  const inFight = new Set(order);
  return candidates.filter((c) => inFight.has(c.id) && !c.dead && c.hostile && c.visible).map((c) => c.mark);
}

const SIZE = 44;
/** How far outside the arrows' rectangle an enemy still counts as in view (px). */
const VIEW_SLACK = 20;

export class OffscreenMarks {
  readonly el: HTMLDivElement;
  /** A tap on an arrow: pan to that enemy. */
  onPick: ((id: string) => void) | null = null;
  private marks: ThreatMark[] = [];
  private items = new Map<string, Item>();
  /** Which arrow (by lead id) stands for each member this frame. */
  private memberLead = new Map<string, string>();
  private hudBand: { top: number; bottom: number; panel: Rect | null; rest: number } | null = null;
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
    const it = this.items.get(this.memberLead.get(id) ?? id);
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
      const bottom = edge('.tf-hud-bottom', false) ?? h - 140;
      this.hudBand = { top: edge('.tf-hud-top', true) ?? 60, bottom, panel: this.boxOf('.tf-hud-bottom .tf-bl'), rest: Math.min(edge('.tf-hud-bottom .tf-bc', false) ?? h, edge('.tf-hud-bottom .tf-br', false) ?? h) };
    }
    const side = SIZE / 2 + 8;
    const top = this.hudBand.top + SIZE / 2 + 4;
    const bottom = this.hudBand.bottom - SIZE / 2 - 4;
    const band = { left: side, top, right: Math.max(side + 1, w - side), bottom: Math.max(top + 1, bottom) };
    const base = this.hudBand.panel ? besidePanel(band, this.hudBand.panel, this.hudBand.rest, w, h, SIZE) : band;
    // The tip banner comes and goes quickly, so it is read every call (a query, plus one rect while it is up).
    const card = this.boxOf('.tf-layer--bossintro.is-open .tf-bi-card');
    if (card) return avoidLeftCard(base, card, w, SIZE) ?? avoidBox(base, card, h, SIZE);
    return avoidBox(base, this.boxOf('.tf-hintbox:not(.is-out)'), h, SIZE);
  }

  /** A passing panel on screen (the tip banner, the boss's card), if one is up. */
  private boxOf(sel: string): Rect | null {
    const el = typeof document !== 'undefined' ? document.querySelector(sel) : null;
    if (!el || el.getClientRects().length === 0) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }

  /** Per frame: cluster the projected enemies that are outside the safe rectangle and place one arrow per cluster (at most four). */
  update(projected: ProjectedMark[], w: number, h: number): void {
    if (this.marks.length === 0) return;
    const rect = this.safeRect(w, h);
    const cx = (rect.left + rect.right) / 2;
    const cy = (rect.top + rect.bottom) / 2;
    const items: ClusterItem[] = [];
    for (const p of projected) {
      const mark = this.marks.find((q) => q.id === p.id);
      // The rect is inset so that an arrow fits beside the HUD: an enemy standing in that border is in plain view and needs none.
      if (!mark || insideRect(p.x, p.y, { left: rect.left - VIEW_SLACK, right: rect.right + VIEW_SLACK, top: rect.top - VIEW_SLACK, bottom: rect.bottom + VIEW_SLACK })) continue;
      const e = edgeMark(p.x, p.y, rect);
      if (e) items.push({ mark, x: e.x, y: e.y, angle: e.angle, dist: Math.hypot(p.x - cx, p.y - cy) });
    }
    const clusters = clusterMarks(items, SIZE);
    const placed = clusters.map((c) => ({ c, x: c.x, y: c.y }));
    spreadMarks(placed, rect, SIZE + 4);
    const shownIds = new Set<string>();
    this.memberLead.clear();
    for (const o of placed) {
      const lead = o.c.lead.mark;
      shownIds.add(lead.id);
      const it = this.item(lead);
      const ids = o.c.members.map((m) => m.mark.id);
      if (ids.join(',') !== it.members.join(',')) it.tap = 0;
      it.members = ids;
      for (const id of ids) this.memberLead.set(id, lead.id);
      it.badge.hidden = ids.length < 2;
      it.badge.textContent = `×${ids.length}`;
      it.el.setAttribute('aria-label', ids.length > 1 ? `${ids.length} enemies are off screen. Pan to the nearest.` : `${lead.name ?? 'Enemy'} is off screen. Pan to it.`);
      it.el.style.transform = `translate(${(o.x - SIZE / 2).toFixed(1)}px, ${(o.y - SIZE / 2).toFixed(1)}px)`;
      it.arrow.style.transform = `rotate(${o.c.angle.toFixed(3)}rad)`;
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

  /** The arrow for a cluster led by `m`; its look follows the lead. */
  private item(m: ThreatMark): Item {
    let it = this.items.get(m.id);
    if (!it) {
      const el = document.createElement('button');
      el.type = 'button';
      el.hidden = true;
      const arrow = document.createElement('span');
      arrow.className = 'tf-offmark__arrow';
      const face = document.createElement('span');
      face.className = 'tf-mport tf-mport--tile tf-offmark__face';
      const dot = document.createElement('span');
      dot.className = 'tf-offmark__dot';
      const badge = document.createElement('span');
      badge.className = 'tf-offmark__count';
      badge.hidden = true;
      el.append(arrow, face, dot, badge);
      const item: Item = { el, arrow, face, dot, badge, leadId: '', members: [m.id], tap: 0, shown: false };
      el.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const ids = item.members;
        if (ids.length === 0) return;
        const id = ids[item.tap % ids.length]!;
        item.tap = (item.tap + 1) % ids.length;
        this.onPick?.(id);
      });
      this.el.append(el);
      this.items.set(m.id, item);
      it = item;
    }
    if (it.leadId !== m.id) {
      it.leadId = m.id;
      it.el.className = `tf-offmark tf-offmark--${m.threat}`;
      const hasFace = setMonsterPortrait(it.face, m.defId, m.id, m.depth, 'tile');
      it.face.hidden = !hasFace;
      it.dot.hidden = hasFace;
    }
    return it;
  }
}

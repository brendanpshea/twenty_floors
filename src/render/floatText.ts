import { CanvasTexture, Sprite, SpriteMaterial } from 'three';
import type { Group } from 'three';
import type { FloatTextStyle } from '../core/types';
import { floatTextBoost } from './cameraTuning';

interface StyleDef {
  fill: string;
  stroke: string;
  font: string;
  scale: number;
  life: number;
  rise: number;
  pop: boolean;
}

/** The speech bubble is a style of its own: only `say` uses it. */
type Style = FloatTextStyle | 'bark';

const STYLES: Record<Style, StyleDef> = {
  damage: { fill: '#ffffff', stroke: '#b01818', font: 'bold 60px system-ui, sans-serif', scale: 1.0, life: 1.1, rise: 1.8, pop: false },
  crit: { fill: '#ffd820', stroke: '#8a3a00', font: 'bold 84px system-ui, sans-serif', scale: 1.5, life: 1.4, rise: 2.0, pop: true },
  heal: { fill: '#6af08a', stroke: '#0f4a22', font: 'bold 60px system-ui, sans-serif', scale: 1.0, life: 1.2, rise: 1.7, pop: false },
  miss: { fill: '#c4c4c4', stroke: '#2a2a2a', font: 'italic 52px system-ui, sans-serif', scale: 0.9, life: 1.0, rise: 1.2, pop: false },
  smite: { fill: '#fff0a8', stroke: '#8a5a00', font: 'bold 66px system-ui, sans-serif', scale: 1.25, life: 1.3, rise: 1.9, pop: true },
  bark: { fill: '#241a10', stroke: '#241a10', font: 'bold 38px system-ui, sans-serif', scale: 1.25, life: 2.5, rise: 0.35, pop: false },
  info: { fill: '#bfe0ff', stroke: '#1a3a5a', font: 'bold 46px system-ui, sans-serif', scale: 0.9, life: 1.5, rise: 1.2, pop: false },
};

const W = 384;
const H = 128;

interface Item {
  sprite: Sprite;
  mat: SpriteMaterial;
  tex: CanvasTexture;
  canvas: HTMLCanvasElement;
  active: boolean;
  t: number;
  life: number;
  rise: number;
  scale: number;
  pop: boolean;
  /** Fraction of the life after which it fades out. */
  fade: number;
  x: number;
  y: number;
  z: number;
  /** Anchor the text was requested at (before stacking offsets). */
  ax: number;
  az: number;
  /** A speech bubble, and where to find its speaker each frame. */
  bark: boolean;
  /** Glyph height in canvas px (bubbles fit their words, so about 34). */
  fontPx: number;
  follow: ((out: { x: number; y: number; z: number }) => boolean) | null;
}

/** A speech bubble: cream, rounded, a small tail below, the words on up to two lines. */
function drawBubble(ctx: CanvasRenderingContext2D, text: string, def: StyleDef): void {
  const maxW = W - 52;
  let size = 40;
  let lines: string[] = [text];
  // A narrated line ("*The blink dog nudges your potion.*") is drawn in italics without the stars.
  const narrated = text.length > 2 && text.startsWith('*') && text.endsWith('*') && text.includes(' ');
  if (narrated) text = text.slice(1, -1);
  for (; size >= 28; size -= 4) {
    ctx.font = `${narrated ? 'italic ' : 'bold '}${size}px system-ui, sans-serif`;
    lines = wrapWords(ctx, text, maxW);
    if (lines.length <= 2) break;
  }
  const lh = size * 1.15;
  const textW = Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l).width)));
  const bw = Math.max(72, textW + 36);
  const bh = lines.length * lh + 22;
  const bx = (W - bw) / 2;
  const by = H - 22 - bh;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 18);
  ctx.moveTo(W / 2 - 12, by + bh - 1);
  ctx.lineTo(W / 2, by + bh + 18);
  ctx.lineTo(W / 2 + 12, by + bh - 1);
  ctx.closePath();
  ctx.fillStyle = '#f6edd6';
  ctx.strokeStyle = def.stroke;
  ctx.lineWidth = 5;
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = def.fill;
  lines.forEach((l, i) => ctx.fillText(l, W / 2, by + 11 + lh * (i + 0.5)));
}

function wrapWords(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const w of text.split(' ')) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && ctx.measureText(next).width > maxW) {
      out.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
}

/** Pooled canvas-texture billboards for rising, fading text. */
export class FloatText {
  private pool: Item[] = [];
  private readonly tmp = { x: 0, y: 0, z: 0 };
  private pxUnit = 0;
  private shortSide = 1e4;

  /** The screen scale this frame (CSS px per world unit at the target, and the short side): small screens get a minimum text size. */
  setView(pxUnit: number, shortSide: number): void {
    this.pxUnit = pxUnit;
    this.shortSide = shortSide;
  }

  constructor(
    private readonly parent: Group,
    size = 24,
  ) {
    for (let i = 0; i < size; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const tex = new CanvasTexture(canvas);
      const mat = new SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false });
      const sprite = new Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 20;
      parent.add(sprite);
      this.pool.push({ sprite, mat, tex, canvas, active: false, t: 0, life: 1, rise: 1, scale: 1, pop: false, fade: 0.6, x: 0, y: 0, z: 0, ax: 0, az: 0, bark: false, fontPx: 60, follow: null });
    }
  }

  spawn(x: number, y: number, z: number, text: string, style: Style, follow?: (out: { x: number; y: number; z: number }) => boolean, reduced = false): void {
    // One bubble at a time: a new line replaces the current one.
    if (style === 'bark') {
      for (const p of this.pool) {
        if (p.active && p.bark) {
          p.active = false;
          p.sprite.visible = false;
        }
      }
    }
    let item = this.pool.find((p) => !p.active);
    if (!item) {
      // Recycle the oldest.
      item = this.pool.reduce((a, b) => (a.t > b.t ? a : b));
    }
    const def = STYLES[style];
    const ctx = item.canvas.getContext('2d')!;
    ctx.clearRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (style === 'bark') {
      drawBubble(ctx, text, def);
    } else {
      ctx.font = def.font;
      ctx.lineJoin = 'round';
      ctx.lineWidth = 12;
      ctx.strokeStyle = def.stroke;
      ctx.strokeText(text, W / 2, H / 2, W - 16);
      ctx.fillStyle = def.fill;
      ctx.fillText(text, W / 2, H / 2, W - 16);
    }
    item.tex.needsUpdate = true;
    // Texts spawned at the same anchor within ~1 s stack upwards and alternate sideways, so each stays readable.
    const same = style === 'bark' ? [] : this.pool.filter((p) => p !== item && p.active && p.t < 1.0 && Math.abs(p.ax - x) < 0.6 && Math.abs(p.az - z) < 0.6);
    const k = same.length;
    // At most ~4 per anchor on screen: the older ones fade out quickly.
    same.sort((a, b) => a.t - b.t);
    for (let i = 3; i < same.length; i++) same[i]!.life = Math.min(same[i]!.life, same[i]!.t + 0.25);
    item.ax = x;
    item.az = z;
    item.x = x + (k === 0 ? 0 : k % 2 ? 0.45 : -0.45) * Math.min(1.5, 0.6 + k * 0.3);
    // A speech bubble sits above any numbers over the same head.
    item.y = y + k * 0.6 + (style === 'bark' ? 0.7 : 0);
    item.z = z;
    item.t = 0;
    item.life = def.life;
    item.rise = reduced && style === 'bark' ? 0 : def.rise;
    item.bark = style === 'bark';
    item.fontPx = style === 'bark' ? 34 : Number(/(\d+)px/.exec(def.font)?.[1] ?? 60);
    item.follow = style === 'bark' ? (follow ?? null) : null;
    item.scale = def.scale;
    item.pop = def.pop;
    item.fade = style === 'bark' ? (reduced ? 1 : 0.8) : 0.6;
    item.active = true;
    item.mat.opacity = 1;
    item.sprite.visible = true;
    item.sprite.position.set(item.x, item.y, item.z);
    item.sprite.scale.set(item.scale * 3, item.scale * 1, 1);
  }

  update(dt: number): void {
    for (const it of this.pool) {
      if (!it.active) continue;
      it.t += dt;
      const u = it.t / it.life;
      if (u >= 1) {
        it.active = false;
        it.sprite.visible = false;
        continue;
      }
      const ease = 1 - (1 - u) * (1 - u);
      if (it.follow) {
        // The bubble rides along with its speaker.
        const seen = it.follow(this.tmp);
        it.sprite.visible = seen;
        if (seen) {
          it.x = this.tmp.x;
          it.y = this.tmp.y + 0.7;
          it.z = this.tmp.z;
        }
        it.sprite.position.x = it.x;
        it.sprite.position.z = it.z;
      }
      it.sprite.position.y = it.y + it.rise * ease;
      it.mat.opacity = u < it.fade ? 1 : 1 - (u - it.fade) / (1 - it.fade);
      let s = it.scale * (this.pxUnit > 0 ? floatTextBoost(it.fontPx, it.scale, H, this.pxUnit, this.shortSide) : 1);
      if (it.pop) s *= 1 + 0.35 * Math.max(0, 1 - u * 6);
      it.sprite.scale.set(s * 3, s, 1);
    }
  }

  dispose(): void {
    for (const it of this.pool) {
      this.parent.remove(it.sprite);
      it.mat.dispose();
      it.tex.dispose();
    }
    this.pool.length = 0;
  }
}

/**
 * The floor's dressing around a lock puzzle: the rug as the board's mat (under a dark vignette), the floor's wall-hanging style as
 * slim banners at the sides on wide screens and a band across the top on a phone. Everything starts as flat palette colours and the
 * painted images are fetched lazily and faded in: nothing here ever delays or blocks the puzzle.
 */
import type { PuzzleDressing } from '../../core/types';
import { dress, pickBanners } from '../../puzzles/dressing';
import type { SetPalette } from '../../puzzles/dressing';
import { h } from './util';

function base(): string {
  const b = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  return typeof document === 'undefined' ? b : new URL(b, document.baseURI).href;
}

export const rugUrl = (file: string): string => `${base()}assets/rugs/${file}`;
export const hangingUrl = (file: string): string => `${base()}assets/hangings/${file}`;
/** A Picture Lock painting by its pool key ("longsword" is an item icon, "monsters/aboleth" a portrait ...). */
export const pictureUrl = (path: string): string => `${base()}assets/${path}.webp`;
export const decalUrl = (name: string): string => `${base()}assets/decals/${name}.webp`;

/** Fetch an image off the main path; `ok` runs once it has loaded (never on failure: the placeholder colours stay). */
export function lazyImage(url: string, ok: () => void): void {
  if (typeof Image === 'undefined') return;
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => ok();
  img.src = url;
}

export interface Dressing {
  /** Goes behind the board (a child of the stage, first). */
  mat: HTMLElement;
  /** The two side banners (wide layout) and the band (tall layout); the stage shows the one its layout wants. */
  left: HTMLElement;
  right: HTMLElement;
  band: HTMLElement;
  palette: SetPalette;
  /** Sets the palette variables on the panel. */
  applyTo(panel: HTMLElement): void;
  info: { set: string; rug: string | null; hanging: string; band: string };
}

function patternCss(p: SetPalette): string {
  const t = p.trim;
  switch (p.pattern) {
    case 'diamonds':
      return `linear-gradient(45deg, transparent 42%, ${t}55 42% 58%, transparent 58%), linear-gradient(-45deg, transparent 42%, ${t}55 42% 58%, transparent 58%)`;
    case 'waves':
      return `radial-gradient(circle at 50% 120%, transparent 52%, ${t}66 53% 60%, transparent 61%), radial-gradient(circle at 50% 0%, transparent 52%, ${t}44 53% 60%, transparent 61%)`;
    case 'gears':
      return `repeating-linear-gradient(90deg, ${t}55 0 6px, transparent 6px 12px), repeating-linear-gradient(0deg, transparent 0 8px, ${t}33 8px 10px)`;
    case 'fringe':
      return `repeating-linear-gradient(90deg, ${t}66 0 2px, transparent 2px 7px)`;
    case 'stars':
      return `radial-gradient(circle, ${t}cc 0 1.5px, transparent 2px), radial-gradient(circle, ${t}66 0 1px, transparent 1.5px)`;
    case 'runes':
      return `repeating-conic-gradient(from 0deg at 50% 50%, ${t}44 0 12deg, transparent 12deg 30deg)`;
    case 'weave':
      return `repeating-linear-gradient(45deg, ${t}44 0 3px, transparent 3px 8px), repeating-linear-gradient(-45deg, ${t}33 0 3px, transparent 3px 8px)`;
    case 'knots':
      return `radial-gradient(circle, transparent 5px, ${t}66 5px 7px, transparent 7px), radial-gradient(circle, transparent 5px, ${t}44 5px 7px, transparent 7px)`;
    case 'stripes':
      return `repeating-linear-gradient(0deg, ${t}55 0 3px, transparent 3px 9px)`;
  }
}

function patternSize(p: SetPalette): string {
  switch (p.pattern) {
    case 'diamonds':
      return '14px 14px';
    case 'waves':
      return '18px 12px, 18px 12px';
    case 'stars':
      return '23px 17px, 11px 13px';
    case 'runes':
      return '26px 26px';
    case 'knots':
      return '16px 16px, 16px 16px';
    default:
      return 'auto';
  }
}

export function buildDressing(d: PuzzleDressing): Dressing {
  const dr = dress(d);
  const { palette } = dr;
  const banners = pickBanners(d, dr.set);

  const mat = h('div', 'tf-pz-mat');
  mat.setAttribute('aria-hidden', 'true');
  mat.dataset.set = dr.set;
  mat.appendChild(h('div', 'tf-pz-mat-rug'));
  mat.appendChild(h('div', 'tf-pz-mat-vignette'));
  if (dr.rug) {
    const rugEl = mat.firstElementChild as HTMLElement;
    const url = rugUrl(dr.rug.file);
    rugEl.style.setProperty('--pz-rug-ratio', String(dr.rug.w / dr.rug.h));
    lazyImage(url, () => {
      rugEl.style.backgroundImage = `url("${url}")`;
      rugEl.classList.add('is-loaded');
    });
  }

  const banner = (side: 'l' | 'r'): HTMLElement => {
    const el = h('div', `tf-pz-banner tf-pz-banner--${side}`);
    el.setAttribute('aria-hidden', 'true');
    el.appendChild(h('div', 'tf-pz-rod'));
    const cloth = h('div', 'tf-pz-banner-cloth');
    el.appendChild(cloth);
    const url = hangingUrl(banners.side.file);
    lazyImage(url, () => {
      cloth.style.backgroundImage = `url("${url}")`;
      cloth.classList.add('is-loaded');
    });
    return el;
  };

  const band = h('div', 'tf-pz-band');
  band.setAttribute('aria-hidden', 'true');
  const pat = h('div', 'tf-pz-band-pattern');
  pat.style.backgroundImage = patternCss(palette);
  pat.style.backgroundSize = patternSize(palette);
  const piece = (file: string): HTMLElement => {
    const el = h('div', 'tf-pz-band-piece');
    const url = hangingUrl(file);
    lazyImage(url, () => {
      el.style.backgroundImage = `url("${url}")`;
      el.classList.add('is-loaded');
    });
    return el;
  };
  band.append(piece(banners.side.file), pat, piece(banners.band.file), pat.cloneNode(false) as HTMLElement, piece(banners.side.file));

  return {
    mat,
    left: banner('l'),
    right: banner('r'),
    band,
    palette,
    applyTo(panel) {
      panel.dataset.set = dr.set;
      panel.style.setProperty('--pz-frame', palette.frame);
      panel.style.setProperty('--pz-cloth', palette.cloth);
      panel.style.setProperty('--pz-trim', palette.trim);
      panel.style.setProperty('--pz-glow', palette.glow);
    },
    info: { set: dr.set, rug: dr.rug?.id ?? null, hanging: banners.side.id, band: banners.band.id },
  };
}

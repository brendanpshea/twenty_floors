import { h } from './dom';

/** How long the "now playing" note stays up, including its fade out. */
export const TRACK_TOAST_MS = 3000;

/**
 * A quiet one-line note when a new piece of music starts ("♪ Gnossienne No. 2 - Erik Satie"). It never takes focus or
 * taps, is dropped while a dialog or screen is open (the Music page shows the piece itself), and with reduced motion
 * it simply appears and disappears.
 */
export class TrackToast {
  private el: HTMLElement | null = null;
  private timer = 0;

  constructor(
    private readonly layer: HTMLElement,
    private readonly modalOpen: () => boolean = () => false,
  ) {}

  get current(): HTMLElement | null {
    return this.el;
  }

  /** Returns whether it was shown. */
  show(title: string, composer: string): boolean {
    if (this.modalOpen()) return false;
    this.clear();
    const el = h('div', 'tf-track');
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.append(h('span', 'tf-track-note', '♪'), h('span', 'tf-track-text', `${title} — ${composer}`));
    this.el = el;
    this.layer.append(el);
    this.timer = window.setTimeout(() => this.clear(), TRACK_TOAST_MS);
    return true;
  }

  clear(): void {
    window.clearTimeout(this.timer);
    this.el?.remove();
    this.el = null;
  }
}

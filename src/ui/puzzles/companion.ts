/**
 * The companion in the corner of the lock puzzle: its painted portrait (calm, or alarmed after a mistake) and a speech bubble styled
 * like the game's bark bubbles. With no companion the same slot only carries the plain hint note.
 */
import type { PuzzleKind } from '../../core/types';
import { puzzleBark } from '../../data/puzzleBarks';
import { companionPortraitBase, hasPortrait, largeUrl } from '../portraits';
import { h, reducedMotion } from './util';

export interface CompanionView {
  el: HTMLElement;
  greet(kind: PuzzleKind): void;
  mistake(kind: PuzzleKind): void;
  solve(kind: PuzzleKind): void;
  skip(kind: PuzzleKind): void;
  /** A hint: the companion's lead-in line, then the hint's own words. Without a companion, just the words as a plain note. */
  hint(words: string): void;
  /** A whole line in the companion's voice (the chess hints), or as a plain note without one. */
  line(words: string): void;
  /** Whether a companion portrait is shown (false: plain hint note only). */
  readonly has: boolean;
  dispose(): void;
}

export function buildCompanion(companion: { id: string; name: string } | undefined, onChange?: () => void): CompanionView {
  const base = companion ? companionPortraitBase(companion.id) : null;
  const el = h('div', 'tf-pz-comp');
  const face = h('div', 'tf-pz-comp-face');
  const bubble = h('div', 'tf-pz-bubble');
  bubble.setAttribute('role', 'status');
  const text = h('span', 'tf-pz-bubble-text');
  bubble.appendChild(text);
  let img: HTMLImageElement | null = null;
  if (companion && base) {
    face.setAttribute('role', 'img');
    face.setAttribute('aria-label', companion.name);
    img = document.createElement('img');
    img.alt = '';
    img.width = 64;
    img.height = 64;
    img.decoding = 'async';
    img.draggable = false;
    img.src = largeUrl(base);
    face.appendChild(img);
    el.append(face, bubble);
    el.classList.add('has-face');
  } else {
    el.appendChild(bubble);
    el.classList.add('is-plain');
  }
  el.hidden = !base;
  let counter = 0;
  let calmTimer = 0;
  let fadeTimer = 0;

  const setFace = (alarmed: boolean): void => {
    if (!img || !base) return;
    const id = alarmed && hasPortrait(`${base}_alarmed`) ? `${base}_alarmed` : base;
    img.src = largeUrl(id);
    face.classList.toggle('is-alarmed', alarmed);
  };

  function show(line: string, opts: { alarmed?: boolean; hold?: number; plain?: boolean } = {}): void {
    if (!line) return;
    window.clearTimeout(calmTimer);
    window.clearTimeout(fadeTimer);
    el.hidden = false;
    text.textContent = line;
    bubble.classList.toggle('is-note', opts.plain === true);
    bubble.classList.remove('is-pop');
    if (!reducedMotion()) {
      void bubble.offsetWidth;
      bubble.classList.add('is-pop');
    }
    setFace(opts.alarmed === true);
    if (opts.alarmed) calmTimer = window.setTimeout(() => setFace(false), 2400);
    if (opts.hold) fadeTimer = window.setTimeout(() => bubble.classList.add('is-quiet'), opts.hold);
    bubble.classList.remove('is-quiet');
    onChange?.();
  }

  const id = companion?.id ?? '';
  const say = (kind: 'greet' | 'mistake' | 'solve' | 'skip', puzzle: PuzzleKind, opts: Parameters<typeof show>[1]): void => {
    if (!companion) return;
    show(puzzleBark(id, kind, puzzle, counter++), opts);
  };

  return {
    el,
    get has() {
      return base !== null;
    },
    greet: (k) => say('greet', k, { hold: 9000 }),
    mistake: (k) => say('mistake', k, { alarmed: true, hold: 6000 }),
    solve: (k) => say('solve', k, { hold: 0 }),
    skip: (k) => say('skip', k, {}),
    hint(words) {
      if (companion && base) {
        // `counter` keeps the lead-in rotating: the sphinx does not say "Perhaps this." every time.
        show(`${puzzleBark(id, 'hint', 'runes', counter++)} ${words}`, { hold: 12000 });
      } else show(`Hint: ${words}`, { plain: true, hold: 12000 });
    },
    line(words) {
      if (companion && base) show(words, { hold: 12000 });
      else show(`Hint: ${words}`, { plain: true, hold: 12000 });
    },
    dispose() {
      window.clearTimeout(calmTimer);
      window.clearTimeout(fadeTimer);
    },
  };
}

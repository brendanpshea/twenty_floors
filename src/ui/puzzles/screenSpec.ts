import type { PuzzleDressing, PuzzlePreview, PuzzleSpec } from '../../core/types';

/**
 * A Picture Lock must fit the screen: the spec gets the longest side the viewport shows at a tappable tile size (a phone gets a
 * smaller board), which becomes part of the spec, so the puzzle stays a pure function of it. The picture is not the chest's reward
 * (the reward has its own box): the generator picks it from the pool by seed and the floor's theme. Other kinds, and specs that
 * already say, are left alone.
 */
export function withScreen(spec: PuzzleSpec, opts: { preview?: PuzzlePreview; dressing?: PuzzleDressing }, vw = window.innerWidth, vh = window.innerHeight): PuzzleSpec {
  if (spec.kind !== 'picturecross') return spec;
  const out = { ...spec };
  if (out.theme === undefined && opts.dressing) out.theme = opts.dressing.theme;
  if (out.maxSide === undefined) out.maxSide = pictureMaxSide(vw, vh);
  return out;
}

/**
 * The longest side a screen shows with tiles of at least 30 px, clue numbers beside them included (about four tiles' worth).
 * Up to 15 on any screen that fits it; 16 to 20 (the big scenes) only on a wide, tall screen (a desktop or a big tablet).
 */
export function pictureMaxSide(vw: number, vh: number): number {
  const wide = vw / vh >= 1.2;
  const room = wide ? Math.min(vw * 0.55, 720) : Math.min(vw - 28, 560);
  const byWidth = Math.floor(room / 30) - 3;
  const byHeight = wide && vh <= 520 ? Math.floor((vh - 40) / 30) - 3 : wide ? Math.max(15, Math.floor((vh - 150) / 27 - 4.7)) : 15;
  return Math.max(5, Math.min(20, byWidth, byHeight));
}

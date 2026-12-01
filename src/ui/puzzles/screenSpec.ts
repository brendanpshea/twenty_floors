import type { PuzzlePreview, PuzzleSpec } from '../../core/types';
import { prizeIcon } from './prize';

/**
 * A Picture Lock draws the chest's main reward and must fit the screen: the spec gets that item's icon and the longest side the
 * viewport shows at a tappable tile size (a phone gets a smaller board). Both become part of the spec, so the puzzle stays a pure
 * function of it. Other kinds, and specs that already say, are left alone.
 */
export function withScreen(spec: PuzzleSpec, opts: { preview?: PuzzlePreview }, vw = window.innerWidth, vh = window.innerHeight): PuzzleSpec {
  if (spec.kind !== 'picturecross') return spec;
  const out = { ...spec };
  if (out.picture === undefined && opts.preview) out.picture = prizeIcon(opts.preview.main, opts.preview.gold);
  if (out.maxSide === undefined) out.maxSide = pictureMaxSide(vw, vh);
  return out;
}

/** The longest side a screen shows with tiles of at least 30 px, clue numbers beside them included (about four tiles' worth). */
export function pictureMaxSide(vw: number, vh: number): number {
  const wide = vw / vh >= 1.2;
  const room = wide ? Math.min(vw * 0.55, 560) : Math.min(vw - 28, 560);
  const byWidth = Math.floor(room / 30) - 3;
  const byHeight = wide && vh <= 520 ? Math.floor((vh - 40) / 30) - 3 : 15;
  return Math.max(5, Math.min(15, byWidth, byHeight));
}

import type { ThemeLook } from './themeLooks';

/**
 * How unexplored cells read. Indoor themes cut them out (hidden vertices are pushed off-screen, so the
 * dark backdrop shows). Outdoor themes (those with a sky gradient) keep the ground mesh and shroud it
 * instead: darkened and desaturated like shadowed floor, so unknown terrain never reads as sky or cloud.
 * Only the area beyond the floor's outer edge shows the sky.
 */
export interface FogStyle {
  mode: 'cut' | 'shroud';
  /** Shroud only: brightness multiplier of a fully unseen cell (0..1). */
  dark: number;
  /** Shroud only: how much colour is drained from unseen cells (0..1). */
  desat: number;
}

export function fogStyleFor(look: Pick<ThemeLook, 'skyTop' | 'sky'>): FogStyle {
  if (look.skyTop !== undefined || look.sky) return { mode: 'shroud', dark: 0.45, desat: 0.4 };
  return { mode: 'cut', dark: 0, desat: 0 };
}

/**
 * How hurt a creature is, in three bands shared by every HP readout (HUD bars, initiative tiles, the bars over
 * figures) and by the low-HP cues: 'ok' above half, 'hurt' at half or less, 'low' at a quarter or less.
 */
export type HpBand = 'ok' | 'hurt' | 'low';

/** At or below this fraction of maximum HP a creature is hurt. */
export const HP_HURT = 0.5;
/** At or below this fraction it is badly hurt (low). */
export const HP_LOW = 0.25;
/** At or below this fraction the hero's warning vignette beats harder. */
export const HP_CRITICAL = 0.1;

/** The band of a fraction of maximum HP (0..1). */
export function hpBandOf(fraction: number): HpBand {
  if (!(fraction > HP_LOW)) return 'low';
  return fraction > HP_HURT ? 'ok' : 'hurt';
}

/** The band of `hp` out of `max`. A creature with no maximum is 'ok' (nothing to show). */
export function hpBand(hp: number, max: number): HpBand {
  if (!(max > 0)) return 'ok';
  return hpBandOf(Math.max(0, hp) / max);
}

/** At most a tenth of maximum HP left (and still standing). */
export function hpCritical(hp: number, max: number): boolean {
  return max > 0 && hp > 0 && hp / max <= HP_CRITICAL;
}

import { mulberry32 } from '../helpers';
import { isPedalProgram } from './instruments';
import { applyPedal, autoPedal } from './pedal';
import type { Score } from './types';

export interface HumanizeOptions {
  enabled: boolean;
  seed: number;
  /** +- seconds of onset jitter. */
  timing?: number;
  /** +- fraction of velocity. */
  velocity?: number;
  autoPedal?: boolean;
}

/**
 * Returns a new score ready to play: optional humanize pass (seeded, so deterministic), optional automatic pedal
 * for piano scores without CC64 data, and note release times resolved against the pedal.
 */
export function prepareScore(src: Score, o: HumanizeOptions): Score {
  const rng = mulberry32(o.seed);
  const timing = o.timing ?? 0.014;
  const velVar = o.velocity ?? 0.07;
  const bar = (60 / src.bpm) * src.beatsPerBar;
  const notes = src.notes.map((n) => ({ ...n }));
  const score: Score = { ...src, notes, pedals: src.pedals.map((p) => ({ ...p })) };
  if (o.enabled) {
    // The top note of each chord (same onset within 30 ms) is a touch louder; slow swell over eight bars.
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i]!;
      if (n.drum) continue;
      const phrase = 1 + 0.06 * Math.sin((2 * Math.PI * n.t) / (8 * bar));
      let top = true;
      for (let j = i + 1; j < notes.length && notes[j]!.t - n.t < 0.03; j++) if (notes[j]!.midi > n.midi && !notes[j]!.drum) top = false;
      n.vel = Math.min(1, Math.max(0.05, n.vel * phrase * (1 + (rng() * 2 - 1) * velVar) * (top ? 1.04 : 0.97)));
    }
    for (const n of notes) {
      n.t = Math.max(0, n.t + (rng() * 2 - 1) * timing);
    }
    notes.sort((a, b) => a.t - b.t || a.midi - b.midi);
  }
  const wantPedal = (o.autoPedal ?? o.enabled) && !src.hasPedal && notes.some((n) => !n.drum && isPedalProgram(n.program));
  if (wantPedal) score.pedals = autoPedal(score);
  score.hasPedal = score.pedals.length > 0;
  return applyPedal(score);
}

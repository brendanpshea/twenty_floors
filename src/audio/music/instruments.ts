import type { InstrumentId, InstrumentMeta, QualityTier, SampleMeta } from './types';

export const isPedalProgram = (program: number): boolean => program >= 0 && program <= 7;

/** GM program (0-127) to sample set. `pianoSet` picks the Salamander or FluidR3 piano. */
export function programToInstrument(program: number, pianoSet: 'piano' | 'pianoFluid' = 'piano'): InstrumentId {
  const p = Math.max(0, Math.min(127, Math.floor(program)));
  if (p <= 7) return pianoSet;
  if (p <= 15) return 'harp'; // celesta, glockenspiel, music box, vibes ...
  if (p <= 23) return 'organ';
  if (p <= 31) return 'harp'; // guitars
  if (p <= 44) return 'strings'; // basses, strings
  if (p === 45 || p === 46) return 'harp';
  if (p === 47) return 'timpani';
  if (p <= 51) return 'strings';
  if (p <= 54) return 'choir';
  if (p === 55) return 'timpani';
  if (p <= 63) return 'horn'; // brass
  if (p <= 87) return 'flute'; // reeds, pipes, synth leads
  if (p <= 95) return 'strings'; // pads
  if (p <= 103) return 'choir';
  if (p <= 111) return 'harp';
  if (p <= 119) return 'timpani';
  return 'organ';
}

export type DrumName = 'bass' | 'snare' | 'tom' | 'cymbal';
export interface DrumHit {
  name: DrumName;
  rate: number;
  gain: number;
  /** Cut the sample short after this many seconds (hats, ride). */
  cut?: number;
}

/** GM drum note to one of the four kit samples. */
export function drumHit(note: number): DrumHit {
  if (note === 35 || note === 36) return { name: 'bass', rate: 1, gain: 1 };
  if (note === 38 || note === 40) return { name: 'snare', rate: 1, gain: 0.9 };
  if (note === 37 || note === 39) return { name: 'snare', rate: 1.35, gain: 0.5, cut: 0.25 };
  if ([41, 43, 45, 47, 48, 50].includes(note)) return { name: 'tom', rate: Math.pow(2, ((note - 50) * 0.7) / 12), gain: 0.9 };
  if (note === 42 || note === 44) return { name: 'cymbal', rate: 1.5, gain: 0.3, cut: 0.09 };
  if (note === 46) return { name: 'cymbal', rate: 1.5, gain: 0.35, cut: 0.4 };
  if (note === 51 || note === 53 || note === 59 || note === 56) return { name: 'cymbal', rate: 1.2, gain: 0.45, cut: 0.9 };
  if (note === 49 || note === 52 || note === 55 || note === 57) return { name: 'cymbal', rate: 1, gain: 0.7 };
  return { name: 'snare', rate: 1.1, gain: 0.4, cut: 0.3 };
}

/** The samples that are actually downloaded for a tier (low: soft layer on every second piano note, no release samples). */
export function selectSamples(id: InstrumentId, meta: InstrumentMeta, tier: QualityTier): SampleMeta[] {
  if (tier === 'low' && (id === 'piano' || id === 'pianoFluid')) {
    const soft = meta.samples.filter((s) => s.layer === 0);
    return soft.filter((_, i) => i % 2 === 0);
  }
  return meta.samples;
}

export function decodedBytes(samples: readonly SampleMeta[], rate: number): number {
  let s = 0;
  for (const x of samples) s += x.dur * rate * 4;
  return s;
}

export interface Pick {
  sample: SampleMeta;
  /** playbackRate to reach the note. */
  rate: number;
}

/** Nearest sample (the louder layer for hard hits) and the pitch ratio to reach `note`. */
export function pickSample(samples: readonly SampleMeta[], note: number, vel: number): Pick | null {
  if (samples.length === 0) return null;
  const wantLoud = vel > 0.62 && samples.some((s) => s.layer === 1);
  const pool = wantLoud ? samples.filter((s) => s.layer === 1) : samples.filter((s) => s.layer === 0);
  const list = pool.length ? pool : samples;
  let best = list[0]!;
  let bd = Infinity;
  for (const s of list) {
    // Repitching down sounds warmer than up: a sample below the note is penalised a little.
    const d = Math.abs(note - s.note) + (s.note < note ? 0.5 : 0);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return { sample: best, rate: Math.pow(2, (note - best.note) / 12) };
}

export function pickRelease<T extends { note: number }>(rel: T[] | undefined, note: number): T | null {
  if (!rel || rel.length === 0) return null;
  let best = rel[0]!;
  for (const r of rel) if (Math.abs(r.note - note) < Math.abs(best.note - note)) best = r;
  return best;
}

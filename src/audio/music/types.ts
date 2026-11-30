/** Shared music types. Pure data: safe in node. */
export type QualityTier = 'low' | 'medium' | 'high';

export interface NoteEvent {
  /** Onset, seconds from the start of the score. */
  t: number;
  /** Written length, seconds. */
  dur: number;
  /** Time the key is released after sustain pedal is applied (>= t + dur). */
  end: number;
  midi: number;
  /** 0..1 */
  vel: number;
  ch: number;
  program: number;
  drum: boolean;
}

export interface PedalEvent {
  t: number;
  down: boolean;
  ch: number;
}

export interface Score {
  notes: NoteEvent[];
  pedals: PedalEvent[];
  duration: number;
  bpm: number;
  beatsPerBar: number;
  /** True when the file carried its own CC64 data. */
  hasPedal: boolean;
  name?: string;
}

export type InstrumentId = 'piano' | 'pianoFluid' | 'harp' | 'organ' | 'strings' | 'horn' | 'flute' | 'choir' | 'timpani' | 'drums';

export interface SampleMeta {
  /** MIDI note the sample was recorded at (fractional for timpani). 0 for drum-kit pieces. */
  note: number;
  layer: number;
  file: string;
  dur: number;
  name?: string;
  loopStart?: number;
  loopEnd?: number;
}

export interface InstrumentMeta {
  kind: 'piano' | 'sustain' | 'pluck' | 'perc' | 'drums';
  rate: number;
  samples: SampleMeta[];
  release?: { note: number; file: string; dur: number }[];
  decodedMB: number;
}

export interface MusicManifest {
  version: number;
  instruments: Partial<Record<InstrumentId, InstrumentMeta>>;
  midi: { id: string; file: string; bytes: number }[];
}

import { Midi } from '@tonejs/midi';
import type { NoteEvent, PedalEvent, Score } from './types';

export const MAX_MIDI_BYTES = 512 * 1024;
const MAX_NOTES = 40000;
const MAX_SECONDS = 20 * 60;

/** Parses a Standard MIDI File into a flat, time-sorted score (seconds). Throws on garbage. */
export function parseMidi(data: ArrayBuffer | Uint8Array): Score {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.byteLength > MAX_MIDI_BYTES) throw new Error('MIDI file too large');
  const midi = new Midi(bytes);
  const notes: NoteEvent[] = [];
  const pedals: PedalEvent[] = [];
  for (const tr of midi.tracks) {
    const drum = tr.instrument.percussion || tr.channel === 9;
    for (const n of tr.notes) {
      if (notes.length >= MAX_NOTES) break;
      if (!(n.time >= 0) || n.time > MAX_SECONDS) continue;
      const dur = Math.max(0.02, n.duration);
      notes.push({ t: n.time, dur, end: n.time + dur, midi: n.midi, vel: Math.min(1, Math.max(0.05, n.velocity)), ch: tr.channel, program: tr.instrument.number, drum });
    }
    for (const c of tr.controlChanges[64] ?? []) pedals.push({ t: c.time, down: c.value >= 0.5, ch: tr.channel });
  }
  notes.sort((a, b) => a.t - b.t || a.midi - b.midi);
  pedals.sort((a, b) => a.t - b.t);
  const sig = midi.header.timeSignatures[0]?.timeSignature;
  const bpm = midi.header.tempos[0]?.bpm ?? 100;
  let duration = 0;
  for (const n of notes) duration = Math.max(duration, n.t + n.dur);
  return {
    notes,
    pedals,
    duration,
    bpm: bpm > 20 && bpm < 400 ? bpm : 100,
    beatsPerBar: sig && sig[0] && sig[1] ? sig[0] * (4 / sig[1]) : 4,
    hasPedal: pedals.length > 0,
    ...(midi.name ? { name: midi.name } : {}),
  };
}

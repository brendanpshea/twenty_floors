/**
 * Original music written as MIDI events in code: the combat layer (timpani + drum kit + low strings, minor mode,
 * key-agnostic: any root) and the victory / defeat stings. No samples of anyone's composition.
 */
import { mulberry32 } from '../helpers';
import type { NoteEvent, Score } from './types';

const PROG = { piano: 0, harp: 46, strings: 48, choir: 52, horn: 60, timpani: 47 } as const;

function ev(t: number, dur: number, midi: number, vel: number, ch: number, program: number, drum = false): NoteEvent {
  return { t, dur, end: t + dur, midi, vel, ch, program, drum };
}
function score(notes: NoteEvent[], bpm: number, beatsPerBar = 4, name?: string): Score {
  notes.sort((a, b) => a.t - b.t || a.midi - b.midi);
  let duration = 0;
  for (const n of notes) duration = Math.max(duration, n.t + n.dur);
  return { notes, pedals: [], duration, bpm, beatsPerBar, hasPedal: false, ...(name ? { name } : {}) };
}

export const COMBAT_BARS = 8;

/** An 8-bar looping fight loop at 90-110 bpm in a minor mode on `root` (MIDI note, default D2). */
export function combatLayer(seed = 1, root = 38, bpm?: number): Score {
  const rng = mulberry32(seed);
  const tempo = bpm ?? 92 + Math.floor(rng() * 17);
  const beat = 60 / tempo;
  const eighth = beat / 2;
  const notes: NoteEvent[] = [];
  const motifs = [
    [0, 0, 1, 0, 0, 3, 1, 0],
    [0, 0, 0, 3, 0, 1, 0, 7],
  ];
  const motif = motifs[Math.floor(rng() * motifs.length)]!;
  for (let bar = 0; bar < COMBAT_BARS; bar++) {
    const t0 = bar * 4 * beat;
    const phraseEnd = bar % 4 === 3;
    // Timpani on the root, a fifth below on the last beat; a fill into each phrase turn.
    notes.push(ev(t0, beat * 1.5, root, 0.85, 1, PROG.timpani));
    notes.push(ev(t0 + 2 * beat, beat, root, 0.7, 1, PROG.timpani));
    notes.push(ev(t0 + 3.5 * beat, beat, root - 5, 0.75, 1, PROG.timpani));
    if (phraseEnd) {
      notes.push(ev(t0 + 3 * beat, eighth, root, 0.6, 1, PROG.timpani));
      notes.push(ev(t0 + 3.25 * beat, eighth, root - 5, 0.7, 1, PROG.timpani));
    }
    // Drum kit: kick on 1 and 3, low tom answers, sparse snare, cymbal at each phrase start.
    notes.push(ev(t0, beat, 36, 0.8, 9, 0, true), ev(t0 + 2 * beat, beat, 36, 0.7, 9, 0, true));
    notes.push(ev(t0 + beat, beat, 45, 0.45, 9, 0, true), ev(t0 + 3 * beat, beat, 43, 0.5, 9, 0, true));
    if (bar % 2 === 1) notes.push(ev(t0 + 3.5 * beat, beat, 38, 0.5, 9, 0, true));
    if (bar % 4 === 0) notes.push(ev(t0, beat * 2, 49, 0.45, 9, 0, true));
    // Low strings: staccato eighth-note ostinato on the root with a flat second and a minor third.
    const base = bar < 4 ? root + 12 : root + 12;
    motif.forEach((deg, i) => {
      const lift = phraseEnd && i >= 6 ? 7 : deg;
      notes.push(ev(t0 + i * eighth, eighth * 0.75, base + lift, 0.5 + (i % 4 === 0 ? 0.1 : 0), 2, PROG.strings));
    });
    if (bar % 4 === 0) notes.push(ev(t0, beat * 8, root + 15, 0.3, 3, PROG.strings), ev(t0, beat * 8, root + 19, 0.28, 3, PROG.strings));
  }
  const s = score(notes, tempo, 4, 'combat layer');
  s.duration = COMBAT_BARS * 4 * beat;
  return s;
}

/** About five seconds: a rising major arpeggio on harp, a string and horn chord, a timpani hit. */
export function victorySting(root = 50): Score {
  const bpm = 120;
  const q = 60 / bpm / 2;
  const notes: NoteEvent[] = [];
  [0, 4, 7, 12, 16, 19, 24].forEach((d, i) => notes.push(ev(i * q * 0.6, 2.2, root + d, 0.6 + i * 0.04, 0, PROG.harp)));
  const t = 7 * q * 0.6;
  for (const d of [0, 7, 12, 16]) notes.push(ev(t, 3.2, root + d, 0.6, 1, PROG.strings));
  notes.push(ev(t, 3.2, root + 12, 0.7, 2, PROG.horn));
  notes.push(ev(0, 1.5, root - 12, 0.9, 3, PROG.timpani));
  return score(notes, bpm, 4, 'victory sting');
}

/** About eight seconds: slow minor chord with low strings and choir, a falling piano line, two timpani hits. */
export function defeatSting(root = 50): Score {
  const bpm = 54;
  const beat = 60 / bpm;
  const notes: NoteEvent[] = [];
  for (const d of [-12, 0, 3, 7]) notes.push(ev(0, beat * 5, root + d, 0.5, 1, PROG.strings));
  for (const d of [0, 7]) notes.push(ev(0.2, beat * 5, root + d, 0.35, 2, PROG.choir));
  [19, 15, 14, 12, 7].forEach((d, i) => notes.push(ev(0.4 + i * beat * 0.9, beat * 1.4, root + d, 0.55 - i * 0.04, 0, PROG.piano)));
  notes.push(ev(0, beat * 2, root - 12, 0.9, 3, PROG.timpani), ev(beat * 2, beat * 3, root - 17, 0.8, 3, PROG.timpani));
  return score(notes, bpm, 4, 'defeat sting');
}

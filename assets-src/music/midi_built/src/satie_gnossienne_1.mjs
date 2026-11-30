// Erik Satie, Gnossienne No. 1 (1890), "Lent".
// Transcribed bar by bar from the printed score: assets-src/music_scores/commons_Gnossiennes_1-6.pdf, PDF pages 2-3
// (Les Editions Outremontaises edition). Key signature F minor (Bb Eb Ab Db), 4/4 (C) throughout.
// Pitch convention in this file: a bare letter is a natural (as printed); flats from the key signature are
// written explicitly (eb5, bb4, ab4, db4, eb3, bb3, ab3). Accidentals last to the end of the bar as printed.
// Grace notes (acciaccatura, slashed): 1/8 beat, taken from the following note.
// Repeats are written out: bars 1-9, 10-13, 14-19, 20-23, 24-27, 36-41 are each played twice.
// Bars 28-35 have a repeat start at 28 and no closing repeat sign in the printed score, so they are played once.
// Dynamics (velocity): p at bar 1, f at bar 8, f at bar 20 (kept to bar 23), p at bar 24, p at bar 32,
// f at bar 42, p at bar 46. Hairpins are not modelled.
// Left hand: rest on beat 1, two-beat and one-beat chords, and a whole-bar pedal (F2 or Bb1; Bb from the key signature, fixed by the coordinator) under each bar.
import { Score } from '../../../../tools/music/midi.mjs';

const A = 'ab3+c4+f4';   // Ab3 C4 F4  (F minor, first inversion)
const F = 'f3+bb3+db4';  // F3 Bb3 Db4 (Bb minor, second inversion)
const E = 'eb3+g3+c4';   // Eb3 G3 C4  (bar 7 half-note chord)

// Each entry: treble string, bass string (chords and rests), bass pedal (whole bar, sustained).
const BARS = {
  1:  { rh: 'r:1 c5:0.5 eb5:0.5 d5:1 c5:1',                         lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  2:  { rh: 'c5:0.125 b4:1.875 c5:0.125 b4:1.875',                  lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  3:  { rh: 'r:1 c5:0.5 eb5:0.5 d5:1 c5:1',                         lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  4:  { rh: 'e5:0.125 f5:1.875 e5:0.125 f5:1.875',                  lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  5:  { rh: 'r:1 c5:0.5 eb5:0.5 d5:1 c5:1',                         lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  6:  { rh: 'c5:0.125 b4:1.875 ab4:0.125 g4:1.875',                 lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  7:  { rh: 'f4:0.125 g4:0.875 f4:0.125 g4:1.875 g4:0.5 r:0.5',     lh: `r:1 ${E}:2 ${A}:1`, ped: 'f2' },
  8:  { rh: 'ab4:0.125 g4:0.875 g4:0.125 f4:0.875 f4:2',            lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  9:  { rh: 'f4:4',                                                 lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  10: { rh: 'ab4:0.125 bb4:1.875 ab4:0.125 g4:1.875',               lh: `r:1 ${F}:2 ${F}:1`, ped: 'bb1' },
  11: { rh: 'ab4:0.125 bb4:1.875 ab4:0.125 g4:1.875',               lh: `r:1 ${F}:2 ${F}:1`, ped: 'bb1' },
  12: { rh: 'ab4:0.125 g4:0.875 g4:0.125 f4:0.875 f4:2',            lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  13: { rh: 'f4:4',                                                 lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  14: { rh: 'r:0.5 c5:0.5 d5:0.5 e5:0.5 f5:0.5 g5:0.5 b5:0.5 g5:0.5', lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  15: { rh: 'f5:1 g5:0.125 f5:0.875 f5:2',                          lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  16: { rh: 'g5:0.125 f5:1.875 f5:0.125 e5:1.875',                  lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  17: { rh: 'd5:0.125 c5:1.875 c5:0.125 b4:1.875',                  lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  18: { rh: 'ab4:0.125 g4:0.875 g4:0.125 f4:0.875 f4:2',            lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  19: { rh: 'f4:4',                                                 lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  20: { rh: 'ab4:0.125 bb4:1.875 ab4:0.125 g4:1.875',               lh: `r:1 ${F}:2 ${F}:1`, ped: 'bb1' },
  21: { rh: 'ab4:0.125 bb4:1.875 ab4:0.125 g4:1.875',               lh: `r:1 ${F}:2 ${F}:1`, ped: 'bb1' },
  22: { rh: 'ab4:0.125 g4:0.875 g4:0.125 f4:0.875 f4:2',            lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  23: { rh: 'f4:4',                                                 lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  24: { rh: 'r:1 c5:0.5 eb5:0.5 d5:1 c5:1',                         lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  25: { rh: 'c5:0.125 b4:3.875',                                    lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  26: { rh: 'r:1 c5:0.5 eb5:0.5 d5:1 c5:1',                         lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  27: { rh: 'e5:0.125 f5:3.875',                                    lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  28: { rh: 'ab4:0.125 bb4:1.875 ab4:0.125 g4:1.875',               lh: `r:1 ${F}:2 ${F}:1`, ped: 'bb1' },
  29: { rh: 'ab4:0.125 bb4:1.875 ab4:0.125 g4:1.875',               lh: `r:1 ${F}:2 ${F}:1`, ped: 'bb1' },
  30: { rh: 'ab4:0.125 g4:0.875 g4:0.125 f4:0.875 f4:2',            lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  31: { rh: 'f4:4',                                                 lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  32: { rh: 'ab4:0.125 bb4:1.875 ab4:0.125 g4:1.875',               lh: `r:1 ${F}:2 ${F}:1`, ped: 'bb1' },
  33: { rh: 'ab4:0.125 bb4:1.875 ab4:0.125 g4:1.875',               lh: `r:1 ${F}:2 ${F}:1`, ped: 'bb1' },
  34: { rh: 'ab4:0.125 g4:0.875 g4:0.125 f4:0.875 f4:2',            lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  35: { rh: 'f4:4',                                                 lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  36: { rh: 'r:0.5 c5:0.5 d5:0.5 e5:0.5 f5:0.5 g5:0.5 b5:0.5 g5:0.5', lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  37: { rh: 'f5:1 g5:0.125 f5:2.875',                               lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  38: { rh: 'g5:0.125 f5:1.875 f5:0.125 e5:1.875',                  lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  39: { rh: 'd5:0.125 c5:1.875 c5:0.125 b4:1.875',                  lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  40: { rh: 'ab4:0.125 g4:0.875 g4:0.125 f4:0.875 f4:2',            lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  41: { rh: 'f4:4',                                                 lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  42: { rh: 'ab4:0.125 bb4:1.875 ab4:0.125 g4:1.875',               lh: `r:1 ${F}:2 ${F}:1`, ped: 'bb1' },
  43: { rh: 'ab4:0.125 bb4:1.875 ab4:0.125 g4:1.875',               lh: `r:1 ${F}:2 ${F}:1`, ped: 'bb1' },
  44: { rh: 'ab4:0.125 g4:0.875 g4:0.125 f4:0.875 f4:2',            lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  45: { rh: 'f4:4',                                                 lh: `r:1 ${A}:2 ${A}:1`, ped: 'f2' },
  46: { rh: 'ab4:0.125 bb4:1.875 ab4:0.125 g4:1.875',               lh: `r:1 ${F}:2 ${F}:1`, ped: 'bb1' },
  47: { rh: 'ab4:0.125 bb4:1.875 ab4:0.125 g4:1.875',               lh: `r:1 ${F}:2 ${F}:1`, ped: 'bb1' },
  48: { rh: 'ab4:0.125 g4:0.875 g4:0.125 f4:2.875',                lh: `r:1 ${A}:3`,        ped: 'f2' },
};

// Playing order with repeats written out.
const ORDER = [
  1, 2, 3, 4, 5, 6, 7, 8, 9,  1, 2, 3, 4, 5, 6, 7, 8, 9,             // bars 1-9, repeated
  10, 11, 12, 13,  10, 11, 12, 13,                                   // bars 10-13, repeated
  14, 15, 16, 17, 18, 19,  14, 15, 16, 17, 18, 19,                   // bars 14-19, repeated
  20, 21, 22, 23,  20, 21, 22, 23,                                   // bars 20-23, repeated
  24, 25, 26, 27,  24, 25, 26, 27,                                   // bars 24-27, repeated
  28, 29, 30, 31, 32, 33, 34, 35,                                    // bars 28-35, once
  36, 37, 38, 39, 40, 41,  36, 37, 38, 39, 40, 41,                   // bars 36-41, repeated
  42, 43, 44, 45, 46, 47, 48,                                        // bars 42-48, once
];

// Dynamics by printed bar (velocity): p 48, f 84.
function velFor(n) {
  if (n >= 8 && n <= 23) return 84;
  if (n >= 42 && n <= 45) return 84;
  return 48;
}

const s = new Score({ title: 'Gnossienne No. 1', composer: 'Erik Satie', bpm: 60, timeSig: [4, 4] });
const rh = s.track('Right hand');
const lh = s.track('Left hand');
rh.at(0);
lh.at(0);

for (const n of ORDER) {
  const b = BARS[n];
  const v = velFor(n);
  const t0 = rh.cursor;
  rh.notes(`${b.rh} |`, v);
  lh.notes(`${b.lh} |`, v - 6);
  lh.put(t0, b.ped, 3.8, v - 14);
}

s.save(import.meta.url);

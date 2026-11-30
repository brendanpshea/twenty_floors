// J. S. Bach, Goldberg Variations BWV 988, Aria (3/4, G major, key signature F#).
// Source: assets-src/music_scores/commons_Goldberg_Variations_complete_score.pdf (CC0), PDF page 2 (bars 1-16)
// and page 3 (bars 17-32). Read from 350 dpi strips. Repeats: bars 1-16 and 17-32 are each played twice.
// Status: PARTIAL. Right hand bars 1-4 read clearly (verified ok). Bars 5-32 right hand is read at strip scale:
// figures are transcribed but NOT verified bar by bar, so every bar 5-32 is marked UNSURE. Left hand is the OMR
// draft, checked for pitch range only, and is UNSURE throughout.
// Pitch convention: a bare letter is a natural (as printed); F# from the key signature is written explicitly.
// Ornaments: mordent = main, lower neighbour, main, quickly. Trill = four 32nds alternating upper and main note.
// Grace notes: 0.125 beat taken from the following note.
// Tempo: no tempo mark printed on the Aria; 60 bpm placeholder. Dynamics: none printed; velocity 64-70.
import { Score } from '../../../../tools/music/midi.mjs';

const s = new Score({ title: 'Goldberg Variations BWV 988: Aria', composer: 'J. S. Bach', bpm: 60, timeSig: [3, 4] });
const RH = s.track('Right hand');
const LH = s.track('Left hand');

// Each bar: right-hand voices and left-hand voices, each laid from the bar start (3 beats).
const BARS = {
  // ---- page 2, bars 1-16 ----
  1:  { rh: ['g5:1 g5:1 a5:0.125 g5:0.125 a5:0.5 b5:0.25'], lh: ['r:1 b3:2', 'g3:3'] }, // ok (RH); mordent on a5
  2:  { rh: ['a5:0.5 g5:0.125 f#5:0.375 e5:0.125 d5:1.875'], lh: ['r:1 a3:2', 'f#3:3'] }, // ok (RH)
  3:  { rh: ['g4:0.125 a4:0.125 g4:0.125 g4:0.625 g4:0.125 a4:0.125 g4:0.125 a4:0.125 g4:1 f#4:0.25 g4:0.25'], lh: ['c#4:1 r:1 g3:2', 'e3:3'] }, // ok (RH)
  4:  { rh: ['a4:0.125 g4:0.125 f#4:0.25 g4:0.125 f#4:0.125 e4:0.25 e4:0.125 d4:1.875'], lh: ['a3:1 r:1 f#3:2', 'd3:2 d3:0.5 c3:0.5'] }, // ok (RH); LH UNSURE
  5:  { rh: ['d5:1 d5:1 e5:0.125 d5:0.125 e5:0.5 f5:0.25'], lh: ['r:1 d3:2', 'b2:3'] }, // UNSURE
  6:  { rh: ['e5:0.5 c5:0.5 a4:1.5 f#5:0.5'], lh: ['r:1 e3:1.5', 'c3:2 c3:0.5 d3:0.5'] }, // UNSURE
  7:  { rh: ['g5:0.125 f#5:0.375 a5:0.125 g5:0.375 f#5:0.125 e5:0.375 d5:0.125 c5:0.375 a5:0.75 c5:0.25'], lh: ['r:0.5 c4:0.5 c4:0.5 b3:0.25 a3:0.25 g3:0.25 f#3:0.25 e3:0.25 f#3:0.25', 'e3:0.5 c3:0.5 d3:2'] }, // UNSURE
  8:  { rh: ['b4:0.125 g4:0.375 f#4:0.5 g4:2'], lh: ['g3:0.5 a3:0.5 b3:2', 'g2:1.5 d3:0.5 e3:0.75 f#3:0.25'] }, // UNSURE
  9:  { rh: ['b4:1 b4:1 c#5:0.75 d5:0.25'], lh: ['r:1 b3:2', 'g3:3'] }, // UNSURE
  10: { rh: ['d5:0.25 c#5:0.25 b4:0.25 a4:0.25 d5:2', 'a4:2'], lh: ['a3:1 f#3:0.5 e3:0.5 f#3:0.5 b3:0.5', 'g3:1'] }, // UNSURE
  11: { rh: ['g5:1 g5:1.5 f#5:0.25 g5:0.25', 'e5:1', 'b4:1', 'g4:1'], lh: ['r:0.5 b3:0.5 e4:1.5 d4:0.5', 'e3:1.5 e3:0.5 f#3:0.5 g3:0.5'] }, // UNSURE
  12: { rh: ['g5:0.5 e5:0.5 c#5:1.5 e5:0.5'], lh: ['c#4:0.5 d4:0.5 e4:2', 'a3:1.5 b3:0.5 a3:0.5 g3:0.5'] }, // UNSURE
  13: { rh: ['a5:0.25 g5:0.25 f#5:0.25 e5:0.25 d5:0.5 a4:1 a4:0.125 b4:0.25 c5:0.25'], lh: ['r:1 a3:2', 'f#3:3'] }, // UNSURE
  14: { rh: ['b4:0.25 a4:0.25 g4:0.25 f#4:0.25 e4:0.5 c#5:1 d5+e5:1'], lh: ['r:1 b3:1 e4:1', 'g3:3'] }, // UNSURE
  15: { rh: ['d5:0.25 c#5:0.25 b4:0.25 a4:0.25 g5:0.5 b4:1 c#5:0.5', 'f#4:1 e4:0.75 f#4:0.25 g4:1'], lh: ['a3:3'] }, // UNSURE
  16: { rh: ['c5:0.25 d5:0.5 d5:0.125 e5:0.125 d5:0.125 c#5:0.125 d5:2', 'g4:1 f#4:2'], lh: ['r:1 r:0.5 a3:0.5 d4:1', 'd3:3'] }, // UNSURE
  // ---- page 3, bars 17-32 ----
  17: { rh: ['a4:1 a4:1 a4:0.25 a4:0.125 b4:0.125 c5:0.125 d5:0.125 e5:0.25'], lh: ['r:0.5 e4:0.5 f#4:2', 'd4:2 c4:1'] }, // UNSURE
  18: { rh: ['d5:0.5 b4:0.5 a4:0.5', 'g4:1.5 g5:0.5'], lh: ['r:0.5 c4:0.5 d4:2', 'b3:1.5 a3:0.5 b3:1'] }, // UNSURE
  19: { rh: ['e5:0.75 f#5:0.1875 r:1 d5:0.125 e5:1.5', 'a5:0.125 b5:0.125 a5:0.125 g5:0.125'], lh: ['f#4:0.5 e4:0.5', 'r:0.5 e4:0.5', 'c4:1.5', 'g4:1 b3:0.5 a3:1'] }, // UNSURE
  20: { rh: ['a5:0.75 f#5:0.25 d5:1.5 b4:0.5'], lh: ['d#4:0.5 e4:0.5 f#4:2', 'b3:1.5 a3:0.5 g3:0.5 f#3:0.5'] }, // UNSURE
  21: { rh: ['g5:0.75 f#5:0.25 e5:1 e5:0.25 b4:0.25 c5:0.125 b4:0.125 a4:0.125 b4:0.125'], lh: ['r:0.5 a3:0.5 g3:0.5 f#3:0.5 g3:1', 'e3:2 d3:1'] }, // UNSURE
  22: { rh: ['g5:0.125 e5:0.375 f#5:0.125 d#5:0.375 e5:1 e5:0.25 g4:0.25 f#4:0.25 e4:0.25'], lh: ['r:0.5 a3:0.5 g3:0.5 f#3:0.5 g3:0.5 b3:0.5', 'c3:2 b2:1'] }, // UNSURE
  23: { rh: ['f#4:0.5 e5:0.25 e5:0.25 d#5:0.5 a5:0.5 g5:0.5 f#5:0.5', 'f#4:1.5 c5:0.5 b4:0.5 a4:0.5'], lh: ['r:1 r:1 r:0.5 d#3:0.5', 'a2:0.5 c3:0.5 b2:0.5 a2:0.5 b2:1'] }, // UNSURE
  24: { rh: ['e5:0.75 f#5:0.125 d#5:0.125 e5:2', 'a4:1 g4:2'], lh: ['e3:1', 'e3:0.5 b2:0.5 e2:0.5 b2:0.5 e3:0.5 d3:0.5'] }, // UNSURE
  25: { rh: ['e5:0.5 c5:0.5 a4:1.5', 'b4:0.25 c5:0.25'], lh: ['r:1 e3:2 a3:1', 'c3:3'] }, // UNSURE
  26: { rh: ['d5:0.125 c5:0.125 b4:0.25 c5:0.125 b4:0.125 a4:0.25 g4:1.5 a4:0.25 b4:0.25'], lh: ['a3:0.5 f#3:0.5 e3:0.25', 'b2:3', 'd3:0.5 e3:0.25 f#3:0.25 g3:0.25 f#3:0.25 g3:0.5'] }, // UNSURE
  27: { rh: ['c5:0.25 d5:0.25 c5:0.25 b4:0.25 c5:0.25 a4:0.25 e4:0.25 a4:0.25 c5:1', 'e4:0.5 e4:0.25 b4:0.25 a4:0.25 g4:0.25'], lh: ['g3:0.5 e3:0.5 a3:0.5 r:0.5 r:1', 'a2:1.5 g2:0.5 f#2:0.5 e2:0.5'] }, // UNSURE
  28: { rh: ['c5:0.25 d5:0.25 c5:0.25 b4:0.25 c5:0.25 a4:0.25 f#4:0.25 a4:0.25 c5:0.25 e5:0.25 d5:0.25 c5:0.25', 'f#4:1 r:0.5 f#4:1.5'], lh: ['d2:0.5 a2:0.5 d3:0.5 c3:0.5 b2:0.5 a2:0.5'] }, // UNSURE
  29: { rh: ['b4:0.25 c5:0.25 b4:0.25 a4:0.25 b4:0.25 g4:0.25 d4:0.25 g4:0.25 b4:0.25 g4:0.25 c5:0.25 d5:0.25', 'g4:0.5 r:0.5 r:0.5 d4:0.75 g4:0.75'], lh: ['g2:0.5 d3:0.5 g3:0.5 f3:0.5 e3:0.5 d3:0.5'] }, // UNSURE
  30: { rh: ['e5:0.25 f5:0.25 e5:0.25 d5:0.25 e5:0.25 c5:0.25 g4:0.25 c5:0.25 e5:0.25 c5:0.25 f#5:0.25 g5:0.25', 'g4:1 r:0.5 g4:0.75 c5:0.75'], lh: ['c3:0.5 g3:0.5 c4:0.5 b3:0.5 a3:0.5 g3:0.5'] }, // UNSURE
  31: { rh: ['a5:0.25 c5:0.25 b4:0.25 a4:0.25 b4:0.25 c5:0.25 d5:0.25 g4:0.25 b4:0.25 a4:0.25 g4:0.25 f#4:0.25'], lh: ['f#3:0.5 d3:0.5 g3:0.5 b3:0.5 d4:0.5 d3:0.5'] }, // UNSURE
  32: { rh: ['g4:1 g4:0.25 d4:0.25 g4:0.25 f#4:0.25 f#4:0.5', 'r:0.25 c4:0.25 b3:0.25 a3:0.25 b3:2', 'g4:1'], lh: ['g3:1.5 d3:0.5 g2:1'] }, // UNSURE
};

// Playing order: bars 1-16 twice, then bars 17-32 twice (both halves repeated).
const ORDER = [];
for (const [a, b] of [[1, 16], [17, 32]]) {
  for (let rep = 0; rep < 2; rep++) for (let n = a; n <= b; n++) ORDER.push(n);
}

let at = 0;
for (const n of ORDER) {
  const b = BARS[n];
  for (const v of b.rh) if (v.trim()) RH.at(at).notes(v, 66);
  for (const v of b.lh) if (v.trim()) LH.at(at).notes(v, 56);
  at += 3;
}

s.save(import.meta.url);

// Erik Satie, Gnossienne No. 2 (1890), "Avec etonnement" / "Ne sortez pas" / "Dans une grande bonte".
// Transcribed from the printed score: assets-src/music_scores/commons_Gnossiennes_1-6.pdf, PDF pages 4-5
// (Les Editions Outremontaises, 2006). No key signature, 4/4 (C) throughout, 32 bars, final bar with fermata.
// Pitch convention: every accidental is written explicitly; accidentals carry to the end of the bar as printed
// (so a Bb or Ab printed once in a bar stays flat for the later B/A of that bar).
// Triplet brackets: a bracket over 8th+quarter sounds 1 beat (1/3 + 2/3); the tied note that follows is merged
// into one long note. Bars 3,7,10,17,21,24,31: 8th+quarter (1 beat) tied to a dotted quarter (1.5), 8th rest, quarter rest.
// Bars 12,20,26: 8th, quarter tied to half tied to quarter, 8th = 1/3 + 10/3 + 1/3.
// Bars 13-14: A4 whole tied to half tied to quarter (7 beats), then quarter rest.
// Dynamics: p at bar 1, pp at bar 32 (hairpins not modelled). No repeats printed.
import { Score } from '../../../../tools/music/midi.mjs';

const T1 = 'd5:1/3 e5:5/3 c5:1/3 d5:1/3 c5:1/3 d5:1/3 c5:1/3 d5:1/3';
const T2 = 'bb4:1/3 c5:5/3 a4:1/3 bb4:1/3 a4:1/3 bb4:1/3 a4:1/3 bb4:1/3';
const L1 = 'r:1 bb3+d4+g4:1 a3+c4+f4:2';
const L3 = 'r:1 g3+b3+e4:2 g3+b3+e4:1';
const L4 = 'r:1 f3+a3+c4:1 g3+b3+e4:2';
const L7 = 'r:1 f3+ab3+d4:2 f3+ab3+d4:1';
const L13 = 'r:1 a3+c#4+e4:2 a3+c#4+e4:1';
const L16 = 'r:1 a#3+c#4+f#4:2 a#3+c#4+f#4:1';
const L17 = 'r:1 a3+c4+f4:2 a3+c4+f4:1';
const L21 = 'r:1 a3+d4+f4:2 a3+d4+f4:1';
const L22 = 'r:1 g3+c4+eb4:1 a3+d4+f4:2';
const T3 = 'g4:1/3 b4:13/6 r:0.5 r:1';
const T7 = 'ab4:1/3 f4:13/6 r:0.5 r:1';
const T9 = 'r:1/3 f4:1/3 g4:1/3 ab4:1/3 bb4:1/3 ab4:1/3 g4:1/3 f4:1/3 g4:1/3 ab4:1/3 bb4:1/3 ab4:1/3';
const T10 = 'b4:1/3 b4:13/6 r:0.5 r:1';
const T11 = 'r:1/3 f4:1/3 g4:1/3 ab4:1/3 bb4:1/3 c5:1/3 d5:1/3 c5:1/3 bb4:1/3 ab4:1/3 bb4:1/3 ab4:1/3';
const T12 = 'b4:1/3 b4:10/3 b4:1/3';
const T15 = 'r:1/3 e5:1/3 d#5:1/3 c#5:1/3 d#5:1/3 e5:1/3 f#5:1/3 g#5:1/3 f#5:1/3 e5:1/3 d#5:1/3 c#5:1/3';
const T16 = 'a#4:1/3 c#5:1/3 a#4:3 b4:1/3';
const T17 = 'c5:1/3 c5:13/6 r:0.5 r:1';
const T20 = 'c5:1/3 c5:10/3 c5:1/3';
const T21 = 'a4:1/3 a4:13/6 r:0.5 r:1';

// rh, lh (bass chords, laid from bar start), ped (bass whole note), len (beats the treble line occupies).
const BARS = {
  1:  { rh: T1,  lh: L1,  ped: 'g2' },   // ok
  2:  { rh: T2,  lh: L1,  ped: 'g2' },   // ok
  3:  { rh: T3,  lh: L3,  ped: 'e2' },   // ok
  4:  { rh: 'r:4', lh: L4, ped: 'e2' },   // ok
  5:  { rh: T1,  lh: L1,  ped: 'g2' },   // ok
  6:  { rh: T2,  lh: L1,  ped: 'g2' },   // ok
  7:  { rh: T7,  lh: L7,  ped: 'd2' },   // ok
  8:  { rh: 'r:4', lh: 'r:1 e3+g3+b3:1 f3+ab3+d4:2', ped: 'd2' }, // ok
  9:  { rh: T9,  lh: L7,  ped: 'd2' },   // ok
  10: { rh: T10, lh: L3,  ped: 'e2' },   // ok
  11: { rh: T11, lh: L7,  ped: 'd2' },   // ok
  12: { rh: T12, lh: L3,  ped: 'e2' },   // ok
  13: { rh: 'a4:7', lh: L13, ped: 'a2', len: 7 }, // ok (A4 tied through bar 14)
  14: { rh: 'r:3 r:1', lh: 'r:1 g3+b3+d4:1 a3+c#4+e4:2', ped: 'a2' }, // ok
  15: { rh: T15, lh: L13, ped: 'a2' },   // ok
  16: { rh: T16, lh: L16, ped: 'f#2' },  // ok
  17: { rh: T17, lh: L17, ped: 'f2' },   // ok
  18: { rh: T15, lh: L13, ped: 'a2' },   // ok
  19: { rh: T16, lh: L16, ped: 'f#2' },  // ok
  20: { rh: T20, lh: L17, ped: 'f2' },   // ok
  21: { rh: T21, lh: L21, ped: 'd2' },   // ok
  22: { rh: 'r:4', lh: L22, ped: 'd2' }, // ok
  23: { rh: T9,  lh: L7,  ped: 'd2' },   // ok
  24: { rh: T10, lh: L3,  ped: 'e2' },   // ok
  25: { rh: T11, lh: L7,  ped: 'd2' },   // ok
  26: { rh: T12, lh: L3,  ped: 'e2' },   // ok
  27: { rh: 'a4:4', lh: L13, ped: 'a2' }, // ok
  28: { rh: 'e5:3 r:1', lh: 'r:1 g3+c4+e4:2 g3+c4+e4:1', ped: 'c3' }, // ok
  29: { rh: T1,  lh: L1,  ped: 'g2' },   // ok
  30: { rh: T2,  lh: L1,  ped: 'g2' },   // ok
  31: { rh: T3,  lh: L3,  ped: 'e2' },   // ok
  32: { rh: 'r:4', lh: L4, ped: 'e2' },  // ok (pp, fermata)
};

const ORDER = Array.from({ length: 32 }, (_, i) => i + 1);
const DYN = { 1: 48, 32: 35 };

const s = new Score({ title: 'Gnossienne No. 2', composer: 'Erik Satie', bpm: 66, timeSig: [4, 4] });
const rh = s.track('Right hand');
const lh = s.track('Left hand');

let vel = 48;
let t0 = 0;
for (const n of ORDER) {
  const b = BARS[n];
  if (DYN[n]) vel = DYN[n];
  rh.at(t0).notes(b.rh, vel);
  const got = rh.cursor - t0;
  const want = b.len ?? 4;
  if (Math.abs(got - want) > 1e-6) throw new Error(`bar ${n}: treble sums to ${got}, expected ${want}`);
  lh.at(t0).notes(`${b.lh} |`, vel - 6);
  lh.put(t0, b.ped, 3.8, vel - 14);
  t0 += 4;
}

s.save(import.meta.url);

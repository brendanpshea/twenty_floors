// Erik Satie, Gnossienne No. 3 (1890), "Lent".
// Transcribed bar by bar from the printed score: assets-src/music_scores/commons_Gnossiennes_1-6.pdf, PDF pages 6-7
// (Les Editions Outremontaises edition; the piece ends with the final barline at the end of p.7, bar 54; p.8 is No. 4).
// No key signature, 4/4 (C) throughout. Accidentals written explicitly and last to the end of the bar as printed.
// Grace notes (acciaccatura, slashed): 1/8 beat, taken from the following note.
// Ties (written as one long note): bars 10-11 (d5), 35-36 (a4), 37-38 (ab4), 41-42 (d5). The tied note in the next bar is a rest here.
// No repeat signs in the printed score, so nothing to unroll.
// All 54 bars checked against the zoomed score ("// ok" for every bar); none UNSURE.
// Dynamics: p throughout (velocity 48); hairpins are not modelled. Left hand: rest on beat 1, two-beat and one-beat chords,
// and a whole-bar bass note (printed whole note below the bass staff) under each bar.
import { Score } from '../../../../tools/music/midi.mjs';

const Am = 'c4+e4+a4';    // bars 1-2, 5-6, 46-47, 50-51
const Em = 'g3+b3+e4';
const EmG = 'g#3+b3+e4';  // bar 9 (G# printed)
const Dm = 'a3+d4+f4';
const Am7 = 'a3+c4+e4';
const Bm = 'f#3+b3+d4';
const Fsm = 'a3+c#4+f#4'; // bar 23 (two sharps printed)
const Fm = 'ab3+c4+f4';

const A = 'a5:0.5 a5:0.5 d#5:0.5 d#5:0.5 f#5:0.5 f#5:1.5';
const B = 'r:1 e5:0.5 e5:0.5 d#5:0.5 d#5:0.5 c5:0.5 c5:0.5';
const C = 'b4:0.5 b4:1.5 r:2';
const R = 'r:4';
const E1 = 'e4:0.5 f#4:0.5 g4:0.5 a#4:0.5 b4:0.5 c#5:0.5 e5:0.5 c#5:0.5';
const E2 = 'b4:0.5 a#4:0.5 g4:0.5 f#4:0.5 e4:0.5 f#4:0.5 g4:0.5 a#4:0.5';
const E3 = 'b4:0.5 c#5:0.5 e5:0.5 c#5:0.5 b4:0.5 a#4:0.5 g4:0.5 f#4:0.5';
const F1 = 'ab4:0.5 b4:0.5 c5:0.5 eb5:0.5 d5:0.5 c5:0.5 b4:0.5 ab4:0.5';
const F2 = 'c5:0.5 c5:1.5 r:2';
const G = 'e5:0.5 e5:0.5 a#4:0.5 a#4:0.5 c#5:0.5 c#5:1.5';
const G2 = 'r:1 b4:0.5 b4:0.5 a#4:0.5 a#4:0.5 g4:0.5 g4:0.5';
const H = 'f#4:0.5 f#4:1.5 r:2';
const L = (ch) => `r:1 ${ch}:2 ${ch}:1`;

// rh, chord, bass pedal, tie (beats the last RH note is extended into the next bar)
const BARS = {
  1: [A, Am, 'a2'], 2: [B, Am, 'a2'], 3: [C, Em, 'e2'], 4: [R, Em, 'e2'], 5: [A, Am, 'a2'],
  6: [B, Am, 'a2'], 7: [C, Em, 'e2'],
  8: ['b4:0.125 d5:0.875 b4:0.5 b4:0.5 c5:0.5 c5:1.5', Dm, 'd2'],
  9: [C, EmG, 'e2'],
  10: ['b4:0.125 d5:3.875', Dm, 'd2', 1],
  11: ['r:1 b4:0.5 b4:0.5 d5:0.5 d5:0.5 b4:0.5 b4:0.5', Dm, 'd2'],
  12: ['g#4:0.5 a4:0.5 b4:0.5 d5:0.5 b4:0.5 a4:0.5 g#4:0.5 a4:0.5', Dm, 'd2'],
  13: ['b4:0.5 d5:0.5 b4:0.5 a4:0.5 g#4:0.5 a4:0.5 b4:0.5 d5:0.5', Dm, 'd2'],
  14: ['f5:0.5 f5:0.5 a4:0.5 a4:1.5 r:1', Am7, 'a1'],
  15: [R, Am7, 'a2'],
  16: [G, Em, 'e2'], 17: [G2, Em, 'e2'], 18: [H, Bm, 'b1'], 19: [R, Bm, 'b1'],
  20: [G, Em, 'e2'], 21: [G2, Em, 'e2'], 22: [H, Bm, 'b1'],
  23: ['f#4:0.125 a4:3.875', Fsm, 'f#1'],
  24: [E1, Em, 'e2'], 25: [E2, Em, 'e2'], 26: [E3, Em, 'e2'], 27: [E1, Em, 'e2'],
  28: [H.replace(/f#4/g, 'd5'), Bm, 'b1'], 29: [R, Bm, 'b1'],
  30: [E1, Em, 'e2'], 31: [E2, Em, 'e2'], 32: [E3, Em, 'e2'], 33: [E1, Em, 'e2'],
  34: [H.replace(/f#4/g, 'd5'), Bm, 'b1'],
  35: ['f#4:0.125 a4:3.875', Am7, 'a1', 2],
  36: [R, Am7, 'a2'],
  37: ['c5:0.125 ab4:3.875', Fm, 'f2', 2],
  38: [R, Fm, 'f2'],
  39: [F1, Fm, 'f2'], 40: [F2, Fm, 'f2'],
  41: ['b4:0.125 d5:3.875', Dm, 'd2', 2],
  42: [R, Dm, 'd2'],
  43: [F1, Fm, 'f2'], 44: [F2, Fm, 'f2'],
  45: ['b4:0.125 d5:3.875', Dm, 'd2'],
  46: [A, Am, 'a2'], 47: [B, Am, 'a2'], 48: [C, Em, 'e2'], 49: [R, Em, 'e2'],
  50: [A, Am, 'a2'], 51: [B, Am, 'a2'],
  52: ['b4:0.5 b4:1.5 r:1 b4:0.5 b4:0.5', Em, 'e2'],
  53: ['e5:0.5 e5:1.5 r:2', Am7, 'a1'],
  54: [R, Am7, 'a2'],
};

const s = new Score({ title: 'Gnossienne No. 3', composer: 'Erik Satie', bpm: 60, timeSig: [4, 4] });
const rh = s.track('Right hand');
const lh = s.track('Left hand');
rh.at(0);
lh.at(0);

const V = 48; // p
for (let n = 1; n <= 54; n++) {
  const [r, ch, ped, tie] = BARS[n];
  const t0 = rh.cursor;
  rh.notes(`${r} |`, V);
  if (tie) rh.events[rh.events.length - 1].d += tie; // tie: the last note of this bar sounds on into the next bar
  lh.notes(`${L(ch)} |`, V - 6);
  lh.put(t0, ped, 3.8, V - 14);
}
s.save(import.meta.url);

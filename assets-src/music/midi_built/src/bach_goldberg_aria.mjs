// J. S. Bach, Goldberg Variations BWV 988, Aria (3/4, G major, key signature F#).
// Source: assets-src/music_scores/commons_Goldberg_Variations_complete_score.pdf (CC0), PDF page 2 (bars 1-16)
// and page 3 (bars 17-32). Every bar of both hands re-read against 480-650 dpi crops; all bars verified.
// Pitch convention: a bare letter is a natural (as printed); F# from the key signature is written explicitly.
// Ornaments (simple): slashed mordent = main, lower neighbour, main (three quick notes, 32nds);
//   plain short zigzag (Pralltriller) = main, upper neighbour, main; "tr" trill = four 32nds, upper note first,
//   then the main note held; the turn in bar 6 = upper, main, lower, main (32nds).
// Grace notes: 0.125 beat taken from the following note. Ties: "~pitch:dur" extends the same pitch from the
//   previous bar (one long note). Voices that share a notehead (bars 24, 27-30) strike the note once.
// Tempo: no tempo mark printed on the Aria; 60 bpm (quarter). No dynamics printed: velocity RH 66, LH 56.
import { Score, pitch } from '../../../../tools/music/midi.mjs';

const s = new Score({ title: 'Goldberg Variations BWV 988: Aria', composer: 'J. S. Bach', bpm: 60, timeSig: [3, 4] });
const RH = s.track('Right hand');
const LH = s.track('Left hand');

// Each bar: right-hand voices and left-hand voices, each laid from the bar start (3 beats).
// A voice with no notes after its last token is simply shorter than the bar (printed rests omitted).
const BARS = {
  // ---- page 2, bars 1-16 ----
  1:  { rh: ['g5:1 g5:1 a5:0.125 g5:0.125 a5:0.5 b5:0.25'], lh: ['g3:3', 'r:1 b3:2', 'r:2 d4:1'] }, // ok
  2:  { rh: ['a5:0.5 g5:0.125 f#5:0.375 e5:0.125 d5:1.875'], lh: ['f#3:3', 'r:1 a3:2', 'r:2 d4:1'] }, // ok
  3:  { rh: ['g4:0.125 f#4:0.125 g4:0.75 a4:0.125 g4:0.125 a4:0.125 g4:1.125 f#4:0.25 g4:0.25'], lh: ['e3:3', 'r:1 g3:2', 'r:2 c#4:1'] }, // ok
  4:  { rh: ['a4:0.125 g4:0.125 f#4:0.25 g4:0.125 f#4:0.125 e4:0.25 e4:0.125 d4:1.875'], lh: ['d3:2.5 c3:0.5', 'r:1 f#3:2', 'r:2 a3:1'] }, // ok
  5:  { rh: ['d5:1 d5:1 e5:0.125 d5:0.125 e5:0.5 f5:0.25'], lh: ['b2:3', 'r:1 d3:2', 'r:2 g3:1'] }, // ok
  6:  { rh: ['e5:0.5 d5:0.125 c5:0.375 b4:0.125 a4:1.375 g5:0.125 f#5:0.125 e5:0.125 f#5:0.125'], lh: ['c3:2.5 d3:0.5', 'r:1 e3:1.5', 'r:2 g3:1'] }, // ok (turn on last f#5)
  7:  { rh: ['g5:0.125 f#5:0.375 a5:0.125 g5:0.375 f#5:0.125 e5:0.375 d5:0.125 c5:0.375 c5:0.125 a5:0.625 c5:0.25'], lh: ['e3:0.5 c3:0.5 d3:2', 'r:0.5 c4:1 b3:0.25 a3:0.25 g3:0.25 f#3:0.25 e3:0.25 f#3:0.25'] }, // ok
  8:  { rh: ['b4:0.125 g4:0.375 f#4:0.5 f#4:0.125 g4:0.125 f#4:0.125 g4:1.625'], lh: ['g2:1.5 d3:0.5 e3:0.125 d3:0.125 e3:0.5 f#3:0.25', 'g3:0.5 a3:0.5 b3:2'] }, // ok
  9:  { rh: ['b4:1 b4:1 c#5:0.125 b4:0.125 c#5:0.5 d5:0.25'], lh: ['g3:3', 'r:1 b3:2', 'r:2 e4:1'] }, // ok
  10: { rh: ['d5:0.25 c#5:0.25 b4:0.25 r:0.25 d5:2', 'r:0.75 a4:2.25'], lh: ['a3:1 f#3:0.125 g3:0.125 f#3:0.25 e3:0.5 f#3:0.5 b3:0.5', '~g3:1'] }, // ok
  11: { rh: ['g5:1 a5:0.125 g5:0.125 a5:0.125 g5:1.125 f#5:0.25 g5:0.25', 'e5:1', 'b4:1', 'g4:1'], lh: ['e3:1.5 e3:0.5 f#3:0.5 g3:0.5', 'r:0.5 b3:0.5 e4:1.5 d4:0.5'] }, // ok (arpeggiated chord played together)
  12: { rh: ['g5:0.5 f#5:0.125 e5:0.375 d5:0.125 c#5:0.125 d5:0.125 c#5:1.125 e5:0.5'], lh: ['c#4:0.5 d4:0.5 e4:2', 'a3:1.5 b3:0.5 a3:0.5 g3:0.5'] }, // ok
  13: { rh: ['a5:0.25 g5:0.25 f#5:0.25 e5:0.25 d5:0.5 a4:1.125 b4:0.125 c5:0.25'], lh: ['f#3:3', 'r:1 a3:2', 'r:2 d4:1'] }, // ok
  14: { rh: ['b4:0.25 a4:0.25 g4:0.25 f#4:0.25 e4:0.5 d5:0.125 c#5:1 d5:0.125 e5:0.25'], lh: ['g3:3', 'r:1 b3:1 e4:1'] }, // ok
  15: { rh: ['d5:0.25 c#5:0.25 b4:0.25 a4:0.25 g5:0.5 b4:1 c#5:0.5', 'f#4:1 e4:0.75 f#4:0.25 g4:1'], lh: ['a3:3'] }, // ok
  16: { rh: ['c#5:0.125 d5:0.5 e5:0.125 d5:0.125 c#5:0.125 c#5:0.125 d5:1.875', '~g4:1 f#4:2'], lh: ['d3:3', 'r:1 r:0.5 a3:0.5 d4:1'] }, // ok
  // ---- page 3, bars 17-32 ----
  17: { rh: ['a4:0.125 g4:0.125 a4:0.75 b4:0.125 a4:0.125 b4:0.125 a4:0.875 a4:0.125 b4:0.125 c5:0.125 d5:0.125 e5:0.25'], lh: ['d4:2 c4:1', 'r:0.5 e4:0.5 f#4:0.125 e4:0.125 f#4:1.75'] }, // ok
  18: { rh: ['e5:0.125 d5:0.375 c5:0.125 b4:0.375 a4:0.125 g4:1.375 g5:0.5'], lh: ['b3:1.5 a3:0.5 b3:1', 'r:0.5 c4:0.5 d4:2'] }, // ok
  19: { rh: ['f#5:0.125 e5:0.625 f#5:0.125 d#5:0.125 d#5:0.125 e5:0.125 d#5:0.125 e5:1.125 a5:0.125 b5:0.125 a5:0.125 g5:0.125'], lh: ['c4:1.5 b3:0.5 a3:1', 'r:0.5 e4:0.5 g4:1 f#4:0.125 g4:0.125 f#4:0.25 e4:0.5'] }, // ok
  20: { rh: ['a5:0.75 f#5:0.25 e5:0.125 d#5:1.375 b4:0.5'], lh: ['b3:1.5 a3:0.5 g3:0.5 f#3:0.5', 'd#4:0.5 e4:0.5 f#4:2'] }, // ok
  21: { rh: ['a5:0.125 g5:0.125 a5:0.125 g5:0.375 f#5:0.25 f#5:0.125 e5:1.125 b4:0.25 c5:0.125 b4:0.125 a4:0.125 b4:0.125'], lh: ['e3:2 d3:1', 'r:0.5 a3:0.5 g3:0.125 a3:0.125 g3:0.25 f#3:0.5 g3:1'] }, // ok
  22: { rh: ['g5:0.125 e5:0.375 f#5:0.125 d#5:0.375 d#5:0.125 e5:1.125 g4:0.25 f#4:0.25 e4:0.25'], lh: ['c3:2 b2:1', 'r:0.5 a3:0.5 g3:0.125 a3:0.125 g3:0.25 f#3:0.5 g3:0.5 b3:0.5'] }, // ok
  23: { rh: ['f#4:0.75 e5:0.25 e5:0.125 d#5:0.125 e5:0.125 d#5:0.125 a5:0.5 g5:0.5 f#5:0.5', 'r:1.5 c5:0.5 b4:0.5 a4:0.5'], lh: ['a2:0.5 c3:0.5 b2:0.5 a2:0.5 b2:1', 'r:2.5 d#3:0.5'] }, // ok
  24: { rh: ['f#5:0.125 e5:0.625 f#5:0.125 d#5:0.125 d#5:0.125 e5:1.875', '~a4:1 g4:2'], lh: ['e3:1', 'r:0.5 b2:0.5 e2:0.5 b2:0.5 e3:0.5 d3:0.5'] }, // ok
  25: { rh: ['e5:0.5 d5:0.125 c5:0.375 b4:0.125 a4:1.375 b4:0.25 c5:0.25'], lh: ['c3:3', 'r:1 e3:2', 'r:2 a3:1'] }, // ok
  26: { rh: ['d5:0.125 c5:0.125 b4:0.25 c5:0.125 b4:0.125 a4:0.25 a4:0.125 g4:1.375 a4:0.25 b4:0.25'], lh: ['~a3:0.5 f#3:0.5 e3:0.125 d3:0.375 e3:0.25 f#3:0.25 g3:0.25 f#3:0.25 g3:0.5', 'b2:3'] }, // ok
  27: { rh: ['c5:0.25 d5:0.25 c5:0.25 b4:0.25 c5:0.25 a4:0.25 r:0.25 a4:0.25 c5:1', 'r:1.5 e4:0.75 b4:0.25 a4:0.25 g4:0.25'], lh: ['~g3:0.5 e3:0.5 a3:0.5 r:0.5 r:1', 'a2:1.5 g2:0.5 f#2:0.5 e2:0.5'] }, // ok (e4 shared notehead, struck once)
  28: { rh: ['c5:0.25 d5:0.25 c5:0.25 b4:0.25 c5:0.25 a4:0.25 r:0.25 a4:0.25 c5:0.25 e5:0.25 d5:0.25 c5:0.25', 'f#4:1 r:0.5 f#4:1.5'], lh: ['d2:0.5 a2:0.5 d3:0.5 c3:0.5 b2:0.5 a2:0.5'] }, // ok
  29: { rh: ['b4:0.25 c5:0.25 b4:0.25 a4:0.25 b4:0.25 g4:0.25 r:0.25 g4:0.25 b4:0.25 r:0.25 c5:0.25 d5:0.25', 'g4:0.5 r:1 d4:0.75 g4:0.75'], lh: ['g2:0.5 d3:0.5 g3:0.5 f3:0.5 e3:0.5 d3:0.5'] }, // ok
  30: { rh: ['e5:0.25 f5:0.25 e5:0.25 d5:0.25 e5:0.25 c5:0.25 r:0.25 c5:0.25 e5:0.25 r:0.25 f#5:0.25 g5:0.25', '~g4:1 r:0.5 g4:0.75 c5:0.75'], lh: ['c3:0.5 g3:0.5 c4:0.5 b3:0.5 a3:0.5 g3:0.5'] }, // ok
  31: { rh: ['a5:0.25 c5:0.25 b4:0.25 a4:0.25 b4:0.25 c5:0.25 d5:0.25 g4:0.25 b4:0.25 a4:0.25 g4:0.25 f#4:0.25'], lh: ['f#3:0.5 d3:0.5 g3:0.5 b3:0.5 d4:0.5 d3:0.5'] }, // ok
  32: { rh: ['g4:1.25 d4:0.25 g4:0.25 f#4:0.25 f#4:0.125 g4:0.875', 'r:0.25 c4:0.25 b3:0.25 a3:0.25 b3:2'], lh: ['g3:1.5 d3:0.5 g2:1'] }, // ok
};

// Lay one voice onto a track at beat `at`. "~p:d" extends the previous note of the same pitch (tie).
function lay(track, at, text, vel) {
  track.at(at);
  for (const tok of text.trim().split(/\s+/)) {
    if (tok[0] === '~') {
      const [name, d] = tok.slice(1).split(':');
      const len = Number(d), p = pitch(name);
      const ev = [...track.events].reverse().find(e => e.p === p && Math.abs(e.t + e.d / 0.95 - track.cursor) < 0.02);
      if (!ev) throw new Error(`tie without a preceding ${name} at beat ${track.cursor}`);
      ev.d += len * 0.95;
      track.rest(len);
    } else track.notes(tok, vel);
  }
}

// Playing order: bars 1-16 twice, then bars 17-32 twice (both halves repeated).
const ORDER = [];
for (const [a, b] of [[1, 16], [17, 32]]) {
  for (let rep = 0; rep < 2; rep++) for (let n = a; n <= b; n++) ORDER.push(n);
}

const total = (v) => v.trim().split(/\s+/).reduce((t, k) => t + Number(k.split(':')[1]), 0);
let at = 0;
for (const n of ORDER) {
  const b = BARS[n];
  for (const hand of ['rh', 'lh']) {
    const longest = Math.max(...b[hand].map(total));
    if (Math.abs(longest - 3) > 1e-9) throw new Error(`bar ${n} ${hand}: longest voice is ${longest}, not 3`);
    for (const v of b[hand]) if (total(v) > 3 + 1e-9) throw new Error(`bar ${n} ${hand}: voice over 3 beats`);
  }
  for (const v of b.rh) lay(RH, at, v, 66);
  for (const v of b.lh) lay(LH, at, v, 56);
  at += 3;
}

s.save(import.meta.url);

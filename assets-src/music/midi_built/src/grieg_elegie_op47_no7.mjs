// Edvard Grieg, Lyric Pieces Op. 47 No. 7, "Elegie" (Poco Andante), B minor (two sharps: F# C#), 2/4.
// Transcribed bar by bar from the printed score: assets-src/music_scores/grieg_lyric_op47_bergen.pdf, PDF pages 20-21
// (Bergen Public Library scan, public domain). Corrected from the Audiveris OMR draft.
// Pitch convention in this file: pitches include the key signature (f#5, c#5), accidentals written out
// ('x' = double sharp, e.g. cx5), accidentals last to the end of the bar as printed.
// Token syntax as in midi.mjs ("pitch:dur", chords "a+b:dur", rests "r:dur") with one addition used here:
//   "b5:3?1" = a tied note: sounds for 3 beats but advances the voice only 1 beat (its tied continuation in the
//   next bar is written as a rest). Every voice of a bar must add up to the bar length (checked at build).
// Grace notes (small notes) are written as 1/8 beat taken from the following note.
// Dynamics: p 48, f 85, pp 35; "cresc." is stepped bar by bar. Pedal only where printed (Ped. / asterisk).
import { Score } from '../../../../tools/music/midi.mjs';
const s = new Score({ title: 'Elegie Op. 47 No. 7', composer: 'Edvard Grieg', bpm: 63, timeSig: [2, 4] });
const RH = s.track('Right hand'), LH = s.track('Left hand');
let at = 0;
let barLen = 2;
const meter = (num, den) => { s.meter(at, [num, den]); return (num * 4) / den; };
let dv = 48;                       // current dynamic (velocity)
const starts = {};                 // bar number -> start beat
const num = (x) => { const m = /^([\d.]+)\/([\d.]+)$/.exec(x); return m ? Number(m[1]) / Number(m[2]) : Number(x); };
// Lay one voice from beat t0; returns the number of beats it advances.
function lay(track, t0, text, vel) {
  let t = t0;
  for (const tok of text.trim().split(/\s+/)) {
    if (!tok) continue;
    const [body, v] = tok.split('@');
    const i = body.lastIndexOf(':');
    const head = body.slice(0, i), d = body.slice(i + 1);
    const [dur, adv] = d.includes('?') ? d.split('?').map(num) : [num(d), num(d)];
    if (head !== 'r') for (const p of head.split('+')) track.put(t, p, dur * 0.95, v ? Number(v) : vel);
    t += adv;
  }
  return t - t0;
}
// bar(n, [right-hand voices], [left-hand voices], marks): marks = { dyn, tempo: [[beatInBar, bpm]...] }
function bar(n, rh, lh, marks = {}) {
  starts[n] = at;
  if (marks.dyn) dv = marks.dyn;
  for (const [b, bpm] of marks.tempo || []) s.tempo(at + b, bpm);
  const check = (track, voices, vel) => voices.forEach((v, k) => {
    const sum = lay(track, at, v, vel);
    if (Math.abs(sum - barLen) > 1e-6) throw new Error(`bar ${n} ${track.name} voice ${k + 1} adds up to ${sum}, bar is ${barLen}: ${v}`);
  });
  check(RH, rh, dv + 4);
  check(LH, lh, dv - 4);
  at += barLen;
}
const ped = (a, b) => LH.pedal(starts[a], b === 'end' ? at : starts[b]);

// ---- Poco Andante (p, la melodia ben tenuta) ----
const R = 'r:1/2 d5+f#5:1 d5+f#5:1/2';
bar(1, [R], ['b4:1 f#4:3/4 b4:1/4'], { dyn: 48 }); // ok
bar(2, [R], ['a#4:1 f#4:1']); // ok
bar(3, [R], ['a4:1 f#4:3/4 a4:1/4']); // ok
bar(4, [R], ['g#4:2']); // ok
bar(5, ['r:1/2 a#4+d5:1 a#4+d5:1/2'], ['g4:1 d4:3/4 g4:1/4']); // ok
bar(6, ['r:1/2 a#4+d5:1 a#4+d5:1/2'], ['f#4:1 d4:1']); // ok
bar(7, ['r:1/2 a#4+d5:1 a#4+d5:1/2'], ['e#4:1 d4:3/4 e#4:1/4']); // ok
bar(8, ['r:1/2 e4+g4+b4:1 e4+g4+b4:1/2'], ['c#4:2', 'c#4:1 f#3:1']); // ok
bar(9, ['r:1/2 d4+f#4:1 d4+f#4:1/2'], ['b2+b3:1 f#2+f#3:3/4 b2+b3:1/4']); // ok
bar(10, ['r:1/2 d4+f#4:1 d4+f#4:1/2'], ['a#2+a#3:1 f#2+f#3:1']); // ok
bar(11, ['r:1/2 d4+f#4:1 d4+f#4:1/2'], ['a2+a3:1 f#2+f#3:3/4 a2+a3:1/4']); // ok
bar(12, ['r:1/2 d4+f#4:1 d4+f#4:1/2'], ['g#2+g#3:2']); // ok
bar(13, ['r:1/2 a#3+d4:1 a#3+d4:1/2'], ['g2+g3:1 d2+d3:3/4 g2+g3:1/4']); // ok
bar(14, ['r:1/2 a#3+d4:1 a#3+d4:1/2'], ['f#2+f#3:1 d2+d3:1']); // ok
bar(15, ['r:1/2 a#3+d4:1 a#3+d4:1/2'], ['e#2+e#3:1 d2+d3:3/4 e#2+e#3:1/4']); // ok
bar(16, ['r:1/2 e3+g3+b3:1 e3+g3+b3:1/2'], ['c#2+c#3:1 f#1+f#2:1']); // ok
// ---- poco mosso (espressivo) ----
bar(17, ['d5:1 d5:3/4 d5:1/4'], ['r:1/2 a#4:1/2 a4:1/2 g#4:1/2', 'b3+d4:3/2 r:1/2'], { dyn: 52, tempo: [[0, 72]] }); // ok
bar(18, ['c#5:1 f#5:1'], ['r:1/2 g#4:1/2 g4:1/2 f#4:1/2', 'a#3+c#4:3/2 r:1/2']); // ok
bar(19, ['r:1/4 c#5:1/4 d5:1/4 e5:1/4 d5:1/8 d5:1/8 c#5:1/4 d5:1/4 b4:1/4'], ['r:1/2 a#4:1/2 a4:1/2 g#4:1/2', 'b3+d4:3/2 r:1/2']); // ok
bar(20, ['c#5:2'], ['r:1/2 g#4:1/2 g4:1/2 f#4:1/2', 'a#3+c#4:3/2 r:1/2']); // ok
bar(21, ['e5:1 e5:3/4 e5:1/4'], ['r:1/2 b#4:1/2 b4:1/2 a#4:1/2', 'c#4+e4:3/2 r:1/2']); // ok
bar(22, ['d#5:1 g#5:1'], ['r:1/2 a#4:1/2 a4:1/2 g#4:1/2', 'b#3+d#4:3/2 r:1/2']); // ok
bar(23, ['r:1/4 d#5:1/4 e5:1/4 f#5:1/4 e5:1/8 e5:1/8 d#5:1/4 e5:1/4 c#5:1/4'], ['r:1/2 b#4:1/2 b4:1/2 a#4:1/2', 'c#4+e4:3/2 r:1/2']); // ok
bar(24, ['d#5:2'], ['r:1/2 a#4:1/2 a4:1/2 g#4:1/2', 'b#3+d#4:3/2 r:1/2']); // ok
// ---- cresc. ed agitato ----
bar(25, ['f#5:1 f#5:3/4 f#5:1/4'], ['r:1/2 cx5:1/2 c#5:1/2 b#4:1/2', 'd#4+f#4:3/2 r:1/2'], { dyn: 54, tempo: [[0, 76]] }); // ok
bar(26, ['e#5:1 a#5:1'], ['r:1/2 b#4:1/2 b4:1/2 a#4:1/2', 'cx4+e#4:3/2 r:1/2'], { dyn: 58 }); // ok
bar(27, ['e#5:1 a#5:1'], ['r:1/2 b#4:1/2 b4:1/2 a#4:1/2', 'cx4+e#4:3/2 r:1/2'], { dyn: 62 }); // ok
bar(28, ['e#5:1/2 a#5:1/2 e#5:1/2 a#5:1/2'], ['r:1/2 b#4:1/2 b4:1/2 a#4:1/2', 'cx4+e#4:3/2 r:1/2'], { dyn: 66 }); // ok
bar(29, ['e#5:1 b5:3?1'], ['r:1/2 c#3:1/2 g#3:1/2 b3:1/2'], { dyn: 70 }); // ok
bar(30, ['r:2', 'r:1/2 g#4:1/2 b4:1/2 e#5:1/2'], ['e#4:1/2 r:3/2'], { dyn: 76 }); // ok
bar(31, ['a#5:1 e6:7?1'], ['r:1/2 c3:1/2 g3:1/2 a#3:1/2'], { dyn: 85 }); // ok
bar(32, ['r:2', 'r:1/2 g4:1/2 a#4:1/2 e5:1/2'], ['e4:1/2 r:3/2']); // ok
bar(33, ['r:2'], ['r:1/2 f#1+f#2:1/2 c#3:1/2 e3:1/2'], { dyn: 70, tempo: [[0, 68], [1, 60]] }); // ok
bar(34, ['r:1 e4:1/2 a#4:1/2', 'r:2'], ['a#3:1/2 c#4:1/2 r:1'], { dyn: 55, tempo: [[0, 54]] }); // ok
bar(35, ['r:2'], ['r:1 a5:2?1'], { dyn: 48, tempo: [[0, 48]] }); // ok
bar(36, ['r:2'], ['r:1 g5:1']); // ok
bar(37, ['r:2'], ['f#5:1/2 e#5:1/2 c#5:1/2 e#5:1/2']); // ok
bar(38, ['r:2'], ['e5:1/2 c5:1/2 e5:1/2 d#5:1/2'], { tempo: [[1, 36]] }); // ok
// ---- Tempo I ----
bar(39, ['r:1/2 d5+f#5:1 d5+f#5:1/2'], ['b4:1 f#4:3/4 b4:1/4'], { dyn: 48, tempo: [[0, 63]] }); // ok
bar(40, [R], ['a#4:1 f#4:1']); // ok
bar(41, [R], ['a4:1 f#4:3/4 a4:1/4']); // ok
bar(42, [R], ['g#4:2']); // ok
bar(43, ['r:1/2 a#4+d5:1 a#4+d5:1/2'], ['g4:1 d4:3/4 g4:1/4']); // ok
bar(44, ['r:1/2 a#4+d5:1 a#4+d5:1/2'], ['f#4:1 d4:1']); // ok
bar(45, ['r:1/2 a#4+d5:1 a#4+d5:1/2'], ['e#4:1 d4:3/4 e#4:1/4']); // ok
bar(46, ['r:1/2 e4+g4+b4:1 e4+g4+b4:1/2'], ['c#4:2', 'c#4:1 f#3:1']); // ok
bar(47, ['r:1/2 d4+f#4:1 d4+f#4:1/2'], ['b2+b3:1 f#2+f#3:3/4 b2+b3:1/4']); // ok
bar(48, ['r:1/2 d4+f#4:1 d4+f#4:1/2'], ['a#2+a#3:1 f#2+f#3:1']); // ok
bar(49, ['r:1/2 d4+f#4:1 d4+f#4:1/2'], ['a2+a3:1 f#2+f#3:3/4 a2+a3:1/4']); // ok
bar(50, ['r:1/2 d4+f#4:1 d4+f#4:1/2'], ['g#2+g#3:2']); // ok
bar(51, ['r:1/2 a#3+d4:1 a#3+d4:1/2'], ['g2+g3:1 d2+d3:3/4 g2+g3:1/4']); // ok
bar(52, ['r:1/2 a#3+d4:1 a#3+d4:1/2'], ['f#2+f#3:1 d2+d3:1']); // ok
bar(53, ['r:1/2 a#3+d4:1 a#3+d4:1/2'], ['e#2+e#3:1 d2+d3:3/4 e#2+e#3:1/4']); // ok
bar(54, ['r:1/2 e3+g3+b3:1 e3+g3+b3:5/2?1/2'], ['c#2+c#3:1 f#1+f#2:3?1']); // ok
bar(55, ['r:2'], ['r:2']); // ok: tied chords from bar 54 (half notes)
// ---- poco mosso (espressivo) ----
bar(56, ['d5:1 d5:3/4 d5:1/4'], ['r:1/2 a#4:1/2 a4:1/2 g#4:1/2', 'b3+d4:3/2 r:1/2'], { dyn: 52, tempo: [[0, 72]] }); // ok
bar(57, ['c#5:1 f#5:1'], ['r:1/2 g#4:1/2 g4:1/2 f#4:1/2', 'a#3+c#4:3/2 r:1/2']); // ok
bar(58, ['r:1/4 c#5:1/4 d5:1/4 e5:1/4 d5:1/8 d5:1/8 c#5:1/4 d5:1/4 b4:1/4'], ['r:1/2 a#4:1/2 a4:1/2 g#4:1/2', 'b3+d4:3/2 r:1/2']); // ok
bar(59, ['c#5:2'], ['r:1/2 g#4:1/2 g4:1/2 f#4:1/2', 'a#3+c#4:3/2 r:1/2']); // ok
bar(60, ['e5:1 e5:3/4 e5:1/4'], ['r:1/2 b#4:1/2 b4:1/2 a#4:1/2', 'c#4+e4:3/2 r:1/2']); // ok
bar(61, ['d#5:1 g#5:1'], ['r:1/2 a#4:1/2 a4:1/2 g#4:1/2', 'b#3+d#4:3/2 r:1/2']); // ok
bar(62, ['r:1/4 d#5:1/4 e5:1/4 f#5:1/4 e5:1/8 e5:1/8 d#5:1/4 e5:1/4 c#5:1/4'], ['r:1/2 b#4:1/2 b4:1/2 a#4:1/2', 'c#4+e4:3/2 r:1/2']); // ok
bar(63, ['d#5:2'], ['r:1/2 a#4:1/2 a4:1/2 g#4:1/2', 'b#3+d#4:3/2 r:1/2']); // ok
// ---- cresc. ed agitato ----
bar(64, ['f#5:1 f#5:3/4 f#5:1/4'], ['r:1/2 cx5:1/2 c#5:1/2 b#4:1/2', 'd#4+f#4:3/2 r:1/2'], { dyn: 54, tempo: [[0, 76]] }); // ok
bar(65, ['e#5:1 a#5:1'], ['r:1/2 b#4:1/2 b4:1/2 a#4:1/2', 'cx4+e#4:3/2 r:1/2'], { dyn: 58 }); // ok
bar(66, ['e#5:1 a#5:1'], ['r:1/2 b#4:1/2 b4:1/2 a#4:1/2', 'cx4+e#4:3/2 r:1/2'], { dyn: 62 }); // ok
bar(67, ['e#5:1/2 a#5:1/2 e#5:1/2 a#5:1/2'], ['r:1/2 b#4:1/2 b4:1/2 a#4:1/2', 'cx4+e#4:3/2 r:1/2'], { dyn: 66 }); // ok
bar(68, ['e#5:1 b5:3?1'], ['r:1/2 c#3:1/2 g#3:1/2 b3:1/2'], { dyn: 70 }); // ok
bar(69, ['r:2', 'r:1/2 g#4:1/2 b4:1/2 e#5:1/2'], ['e#4:1/2 r:3/2'], { dyn: 76 }); // ok
bar(70, ['a#5:1 e6:7?1'], ['r:1/2 c3:1/2 g3:1/2 a#3:1/2'], { dyn: 85 }); // ok
bar(71, ['r:2', 'r:1/2 g4:1/2 a#4:1/2 e5:1/2'], ['e4:1/2 r:3/2']); // ok
bar(72, ['r:2'], ['r:1/2 f#1+f#2:1/2 c#3:1/2 e3:1/2'], { dyn: 70, tempo: [[0, 68], [1, 60]] }); // ok
bar(73, ['r:1 e4:1/2 a#4:1/2', 'r:2'], ['a#3:1/2 c#4:1/2 r:1'], { dyn: 55, tempo: [[0, 54]] }); // ok
bar(74, ['r:2'], ['r:1 a5:2?1'], { dyn: 48, tempo: [[0, 48]] }); // ok
bar(75, ['r:2'], ['r:1 g5:1']); // ok
bar(76, ['r:2'], ['f#5:1/2 e#5:1/2 c#5:1/2 e#5:1/2']); // ok
bar(77, ['r:2'], ['e5:1/2 c5:1/2 e5:1/2 d#5:1/2'], { tempo: [[1, 36]] }); // ok (fermata on the third note and over the rest)
// ---- Tempo I ----
bar(78, ['r:1/2 d5+f#5:1 d5+f#5:1/2'], ['b4:1 f#4:3/4 b4:1/4'], { dyn: 48, tempo: [[0, 63]] }); // ok
bar(79, [R], ['a#4:1 f#4:1']); // ok
bar(80, [R], ['a4:1 f#4:3/4 a4:1/4']); // ok
bar(81, [R], ['g#4:2']); // ok
bar(82, ['r:1/2 a#4+d5:1 a#4+d5:1/2'], ['g4:1 d4:3/4 g4:1/4']); // ok
bar(83, ['r:1/2 a#4+d5:1 a#4+d5:1/2'], ['f#4:1 d4:1']); // ok
bar(84, ['r:1/2 a#4+d5:1 a#4+d5:1/2'], ['e#4:1 d4:3/4 e#4:1/4']); // ok
bar(85, ['r:1/2 e4+g4+b4:1 e4+g4+b4:1/2'], ['c#4:2', 'c#4:1 f#3:1']); // ok
bar(86, ['r:1/2 d4+f#4:1 d4+f#4:1/2'], ['b2+b3:1 f#2+f#3:3/4 b2+b3:1/4']); // ok
bar(87, ['r:1/2 d4+f#4:1 d4+f#4:1/2'], ['a#2+a#3:1 f#2+f#3:1']); // ok
bar(88, ['r:1/2 d4+f#4:1 d4+f#4:1/2'], ['a2+a3:1 f#2+f#3:3/4 a2+a3:1/4']); // ok
bar(89, ['r:1/2 d4+f#4:1 d4+f#4:1/2'], ['g#2+g#3:2']); // ok
bar(90, ['r:1/2 a#3+d4:1 a#3+d4:1/2'], ['g2+g3:1 d2+d3:3/4 g2+g3:1/4']); // ok
bar(91, ['r:1/2 a#3+d4:1 a#3+d4:1/2'], ['f#2+f#3:1 d2+d3:1']); // ok
bar(92, ['r:1/2 a#3+d4:1 a#3+d4:1/2'], ['e#2+e#3:1 d2+d3:3/4 e#2+e#3:1/4']); // ok
bar(93, ['r:1/2 e3+g3+b3:1 e3+g3+b3:5/2?1/2'], ['c#2+c#3:1 f#1+f#2:3?1']); // ok
bar(94, ['r:2'], ['r:2']); // ok: tied chords from bar 93 (half notes)
// ---- morendo ----
bar(95, ['r:1/2 d3+f#3+b3:1 d3+f#3+b3:5/2?1/2'], ['f#1+f#2:1 b0+b1:3?1'], { dyn: 42, tempo: [[0, 58]] }); // ok
bar(96, ['r:2'], ['r:2'], { dyn: 38, tempo: [[0, 50]] }); // ok: tied half-note chords from bar 95
// final chord, pp, fermata (held 4 beats)
bar(97, ['d5+f#5+b5:4?2'], ['b3+d4+f#4+b4:4?2'], { dyn: 35, tempo: [[0, 40]] }); // ok
ped(1, 9);
ped(68, 70); ped(70, 72);
ped(29, 31); ped(31, 33);
LH.pedal(starts[33], starts[37] + 1);
LH.pedal(starts[72], starts[76] + 1);
LH.pedal(starts[95], at + 2);
s.save(import.meta.url);

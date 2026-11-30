// Prelude in A minor, Op. 28 No. 2 (Frederic Chopin), "Lento", C (cut), no key signature.
// Transcribed from assets-src/music_scores/chopin_op28_complete_jbc.pdf (1839 edition), PDF page 3, 23 bars.
// Started from the Audiveris draft; every bar checked against the scan. Pitch spelling includes accidentals
// (key signature is empty; accidentals last to the end of the bar). Grace notes: 1/8 beat taken from the next note.
// Ties are written as one long note that overflows the bar (e.g. bars 6-7, 11-12, 14-15, 18-19, 20-21).
import { Score } from '../../../../tools/music/midi.mjs';
const s = new Score({ title: 'Prelude in A minor, Op. 28 No. 2', composer: 'Frederic Chopin', bpm: 56, timeSig: [2, 2] });
const RH = s.track('Right hand'), LH = s.track('Left hand');
const BAR = 4;       // beats per bar (quarter-note beats)
let at = 0;
const meter = (num, den) => { s.meter(at, [num, den]); return (num * 4) / den; };
let barLen = BAR;
// Dynamics (velocity of the right hand; left hand is 8 lower): p at bar 1, small swell bars 11-12, dim. from 13, slentando from 17.
const DYN = { 1: 48, 11: 56, 13: 46, 17: 40 };
let vel = 48;
function bar(n, rh, lh, len = barLen) {
  if (DYN[n]) vel = DYN[n];
  for (const v of rh) if (v.trim()) RH.at(at).notes(v, vel);
  for (const v of lh) if (v.trim()) LH.at(at).notes(v, vel - 8);
  at += len;
}
// Left-hand figure shorthands (two groups of four eighths per bar)
const x2 = (g) => `${g} ${g}`;
// ---- page 3 ----
// System 1
bar(1, ['r:4'], [x2('b2:1/2 a#2:1/2 b2:1/2 g2:1/2'), x2('e2:1/2 g3:1/2')+' '+x2('e2:1/2 g3:1/2')]); // ok
bar(2, ['r:4'], [x2('b2:1/2 a#2:1/2 b2:1/2 g2:1/2'), x2('e2:1/2 g3:1/2')+' '+x2('e2:1/2 g3:1/2')]); // ok
bar(3, ['e4:7/2 b3:1/2'], [x2('e2+b2:1/2 a#2+g3:1/2 e2+b2:1/2 g2+g3:1/2')]); // ok
bar(4, ['d4:4'], [x2('d2+b2:1/2 a#2+g3:1/2 d2+b2:1/2 g2+g3:1/2')]); // ok
// System 2
bar(5, ['d4:3/2 f#4:1/8 e4:3/8 d4:3/2 a3:1/2'], ['d2+a2:1/2 g#2+g3:1/2 d2+a2:1/2 g2+g3:1/2 d2+a2:1/2 g#2+f#3:1/2 d2+a2:1/2 f#2+f#3:1/2']); // ok
bar(6, ['b3:1 b3:3/4 b3:1/4 b3:4'], ['g1+g2:1/2 e3+g3:1/2 g2+d3:1/2 eb3+g3:1/2 g2+d3:1/2 e3+g3:1/2 g2+d3:1/2 eb3+g3:1/2']); // ok (B3 tied into bar 7)
bar(7, ['r:4'], ['g2+d3:1/2 e3+g3:1/2 g2+d3:1/2 eb3+g3:1/2 g2+d3:1/2 e3+g3:1/2 g2+d3:1/2 e3+g3:1/2']); // ok
bar(8, ['r:2 b4:3/2 f#4:1/2'], ['b2+f#3:1/2 e#3+d4:1/2 b2+f#3:1/2 d3+d4:1/2 b2+f#3:1/2 e#3+d4:1/2 b2+f#3:1/2 d3+d4:1/2']); // ok
// System 3
bar(9, ['a4:4'], ['a2+f#3:1/2 e#3+d4:1/2 a2+f#3:1/2 d3+d4:1/2 a2+f#3:1/2 e#3+d4:1/2 a2+f#3:1/2 d3+d4:1/2']); // ok
bar(10, ['a4:3/2 c#5:1/8 b4:3/8 a4:3/2 e4:1/2'], ['a2+e3:1/2 d#3+d4:1/2 a2+e3:1/2 d3+d4:1/2 a2+e3:1/2 d#3+c#4:1/2 a2+e3:1/2 c#3+c#4:1/2']); // ok
bar(11, ['f#4:1 f#4:3/4 f#4:1/4 f#4:4'], [x2('a2+d#3:1/2 cx3+c#4:1/2 a2+d#3:1/2 c#3+c#4:1/2')]); // ok (F#4 tied into bar 12)
bar(12, ['r:4'], ['a2+d#3:1/2 cx3+c#4:1/2 a2+d#3:1/2 c#3+c#4:1/2 a2+d#3:1/2 cx3+c4:1/2 a2+d#3:1/2 c3+c4:1/2']); // ok
// System 4
bar(13, ['r:4'], ['f#2+d#3:1/2 cx3+a3:1/2 f#2+d#3:1/2 c3+a3:1/2 f#2+d#3:1/2 cx3+a3:1/2 f#2+d#3:1/2 c3+a3:1/2']); // ok
bar(14, ['r:1 a4:13/2'], ['f#2+d#3:1/2 cx3+a3:1/2 f#2+d#3:1/2 c3+a3:1/2 f2+d#3:1/2 cx3+a3:1/2 f2+d#3:1/2 b2+a3:1/2']); // ok (A4 tied into bar 15)
bar(15, ['r:7/2 e4:1/2'], [x2('e2+c3:1/2 b2+a3:1/2 e2+c3:1/2 a2+a3:1/2')]); // ok
bar(16, ['f4:4'], [x2('e2+c3:1/2 b2+a3:1/2 e2+c3:1/2 a2+a3:1/2')]); // ok
s.tempo(at, 52); // "slentando" begins in bar 17
bar(17, ['f4:3/2 a4:1/8 g4:3/8 f4:3/2 c4:1/2'], ['r:4']); // ok
// System 5
bar(18, ['d4:1 d4:3/4 d4:1/4 d4:4'], ['r:2 e2+c3:1/2 b2+f3:1/2 e2+c3:1/2 a2+f3:1/2']); // ok (D4 tied into bar 19)
bar(19, ['r:4'], ['e2+c3:1/2 b2+f3:1/2 e2+c3:1/2 a2+f3:1/2 r:2']); // ok
bar(20, ['d4:3/2 f4:1/8 e4:3/8 d4:3/2 a3:5/2'], ['r:4']); // ok (A3 tied into bar 21)
s.tempo(at, 46); // "sostenuto"
bar(21, ['b3:1 b3:3/4 b3:1/4 r:2'], ['r:2 e2+e3+g#3+b3:1 b1+b2+d#3+f#3+b3:1']); // ok
bar(22, ['r:2 b3:3/2 c4:1/2'], ['e2+b2+e3+g#3+b3:2 e1+e2+d3+e3+g3:2']); // ok
bar(23, ['r:4'], ['a1+e2+c3+e3+a3:4']); // ok (fermata, final chord)
LH.pedal(at - 4 * 6 + 2, at - 4 * 5 + 2); // Ped. at bar 18 beat 3 ... released bar 19 beat 3
s.save(import.meta.url);

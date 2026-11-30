// Prelude in E major, Op. 28 No. 9 (Frederic Chopin), "Largo", C, 4 sharps (F# C# G# D#), 12 bars.
// Score: assets-src/music_scores/chopin_op28_complete_jbc.pdf, PDF page 11 only (top four systems; the prelude ends
// with a fermata chord and a double bar on p.11, 'Fine' on p.12 belongs to No. 10 / No. 11). The OMR draft was unusable
// (triplets read as dotted rhythms), so bars 1-7 were re-read from zoomed crops; bars 8-12 follow the OMR draft pitches
// laid out in the verified texture and are marked UNSURE.
// Both staves are in bass clef. Texture per bar: melody (stems up, quarter / dotted-eighth+sixteenth), inner triplet
// eighths [upper chord, single note, upper chord] on every beat, and a bass line (double-dotted eighth + 32nd on beat 4).
// Tiny ornamental notes (after-beats) are written as 1/8-beat notes taken from the preceding note. Trills are not played.
import { Score } from '../../../../tools/music/midi.mjs';
const s = new Score({ title: 'Prelude in E major, Op. 28 No. 9', composer: 'Frederic Chopin', bpm: 44, timeSig: [4, 4] });
const RH = s.track('Right hand'), LH = s.track('Left hand');
const BAR = 4;
let at = 0;
const meter = (num, den) => { s.meter(at, [num, den]); return (num * 4) / den; };
let barLen = BAR;
const DYN = { 1: 85, 5: 78, 6: 88, 8: 100, 9: 48, 10: 55, 11: 66, 12: 100 };
let vel = 85;
function bar(n, rh, lh, len = barLen) {
  if (DYN[n]) vel = DYN[n];
  for (const v of rh) if (v.trim()) RH.at(at).notes(v, vel);
  for (const v of lh) if (v.trim()) LH.at(at).notes(v, vel - 10);
  at += len;
}
// triplet cells: one [chord, single] pair per beat -> "chord:1/3 single:1/3 chord:1/3"
const T = (...beats) => beats.map(([c, x]) => `${c}:1/3 ${x}:1/3 ${c}:1/3`).join(' ');
bar(1, ['b3:1 b3:3/4 b3:1/4 b3:1 c#4:1', T(['e3+g#3', 'b2'], ['d#3+f#3', 'b2'], ['e3+g#3', 'b2'], ['e3+a3', 'c#3'])],
       ['e2:1 b1:1 e2:1 a2:7/8 g#2:1/8']); // ok
bar(2, ['c#4:1 d#4:3/4 d#4:1/4 d#4:1 d#4:1', T(['a3+f#3', 'c#3'], ['a3+f#3', 'd#3'], ['b3+f#3', 'd#3'], ['b3+g#3', 'd#3'])],
       ['f#2:2 b1:1 b2:7/8 b2:1/8']); // ok
bar(3, ['e4:1 e4:3/4 e4:1/4 e4:1 d#4:3/4 d#4:1/4', T(['b3+g#3', 'e3'], ['c#4+f#3', 'e3'], ['b3+f#3', 'e3'], ['b3+f#3', 'd#3'])],
       ['c#2:1 a2:7/8 a2:1/8 b1:3/4 a#1:1/8 b1:1/8 b1:3/4 a#1:1/8 b1:1/8']); // ok
bar(4, ['e4:1 d#4:3/4 c#4:1/4 c#4:1 c#4:3/4 b3:1/4', T(['b3+g#3', 'e3'], ['a#3+f#3', 'e3'], ['a3+f#3', 'c#3'], ['a3+f#3', 'b2'])],
       ['c#2+b1:1 f#2:7/8 f#2:1/8 d#2:3/4 c#2:1/8 e2:1/8 d#2:1/2 c#2:1/8 d#2:1/8 e2:1/8 f#2:1/8']); // ok (bar-initial dyad and the ornaments read at 600 dpi)
bar(5, ['b3:1 b3:3/4 b3:1/4 b3:1 b3:3/4 b3:1/4', T(['g#3+e3', 'b2'], ['f#3+d#3', 'b2'], ['g3+d3', 'a2'], ['g3+d3', 'b2'])],
       ['e2:1 b1:1 g1:1 g2:7/8 f2:1/8']); // ok
bar(6, ['c4:1 d4:1 e4:1 e4:3/4 e4:1/4', T(['g3', 'c3'], ['g3+bb3', 'd3'], ['g3+bb3', 'e3'], ['g3+c4', 'e3'])],
       ['e2:1 d2:1 c2:1 c2+c3:7/8 bb1+bb2:1/8']); // ok
bar(7, ['e4:1 f#4:3/4 e4:1/4 f4:1 g4:1', T(['a3+c#4', 'e3'], ['bb3+c#4', 'e3'], ['bb3+d4', 'f3'], ['b3+d4', 'g3'])],
       ['a1+a2:1 g1+g2:7/8 g1+g2:1/8 f1+f2:1 eb1+eb2:1']); // UNSURE (accidentals, bass pitches on beats 3-4)
bar(8, ['bb4:3/4 f4:1/4 e4:3/4 db4:1/4 d4:3/4 c4:1/4 b3:3/4 b3:1/4', T(['ab3+c4', 'e3'], ['ab3+c4', 'e3'], ['ab3+bb3', 'e3'], ['g#3+c4', 'e3'])],
       ['e1+e2:2 ab1:1 d2:1']); // UNSURE (melody and chords from OMR draft + glimpses; not verified)
bar(9, ['b3:1 b3:7/8 b3:1/8 b3:1 c4:1', T(['e3+g#3', 'b2'], ['d#3+f#3', 'b2'], ['e3+g#3', 'b2'], ['e3+a3', 'c#3'])],
       ['e1+e2:1 b1:1 e2:1 a1+a2:7/8 a1+a2:1/8']); // UNSURE (matches bar 1 pattern; piano p)
bar(10, ['c4:1 c4:3/4 c4:1/4 c4:1 d#4:1', T(['f3+a3', 'c#3'], ['e3+g3', 'c#3'], ['f3+b3', 'd3'], ['f3+a3', 'c#3'])],
       ['c#1+c#2:1 f#1+f#2:1 bb1+bb2:7/8 bb1+bb2:1/8 r:1']); // UNSURE
bar(11, ['d#4:1 d#4:3/4 d#4:1/4 d#4:1 e4:1', T(['f#3+b3', 'd#3'], ['g#3+bb3', 'd#3'], ['g#3+b3', 'd#3'], ['f#3+a3', 'd#3'])],
       ['g1+g2:1 g1+g2:1 g1+g2:1 b1+b2:7/8 b1+b2:1/8']); // UNSURE
s.tempo(at, 38); // ritenuto in bar 11-12
bar(12, ['e4:1 e4:3/4 e4:1/4 e3+g#3+b3+e4:2', T(['g#3+b3', 'e3'], ['g#3+b3', 'e3'])],
       ['e2:1 b1:1 e1+b1+e2:2']); // UNSURE (final fermata chord)
s.save(import.meta.url);

// Prelude in G minor, Op. 28 No. 22 (Frederic Chopin), "Molto agitato", 6/8, key signature Bb Eb.
// Transcribed from assets-src/music_scores/chopin_op28_complete_jbc.pdf (1839 edition), PDF page 32,
// 42 printed bars: bar 1 is a half-bar upbeat (3 eighths), bars 2-42 are full bars.
// The Audiveris draft was unusable (rests only), so every bar was read by hand from zoomed crops.
// Pitch spelling includes accidentals (key signature Bb Eb; a plain b or e is a printed natural).
// UNSURE marks readings that are ambiguous in the scan.
import { Score } from '../../../../tools/music/midi.mjs';
const s = new Score({ title: 'Prelude in G minor, Op. 28 No. 22', composer: 'Frederic Chopin', bpm: 150, timeSig: [6, 8] });
const RH = s.track('Right hand'), LH = s.track('Left hand');
const BAR = 3;       // beats per bar (quarter-note beats); 6/8
let at = 0;
// Dynamics (right-hand velocity; left hand is 8 lower): f at start, local accents, cresc. bars 16-17 into ff
// at bar 18 (and 26), ff at bar 41.
const DYN = { 1: 85, 2: 70, 7: 62, 14: 68, 16: 76, 17: 82, 18: 100, 19: 80, 22: 74, 26: 100, 27: 80, 28: 92, 29: 78, 30: 72, 35: 66, 36: 66, 37: 70, 38: 78, 39: 86, 40: 100, 41: 105 };
let vel = 85;
function bar(n, rh, lh, len = BAR) {
  if (DYN[n]) vel = DYN[n];
  for (const v of rh) if (v.trim()) RH.at(at).notes(v, vel);
  for (const v of lh) if (v.trim()) LH.at(at).notes(v, vel - 8);
  at += len;
}
// ---- left-hand figures (octave pairs, six eighths unless stated) ----
const LH_DB = 'db3+db2:1/2 ' + 'db4+db3:1/2 '.repeat(5).trim();            // bars 18, 20, 26, 28
const LH_AB = 'c4+c3:1/2 bb3+bb2:1/2 ab3+ab2:1/2 g3+g2:1/2 f3+f2:1/2 eb3+eb2:1/2'; // bars 19, 21, 27, 29
const LH_D = 'd3+d2:1/2 ' + 'c4+c3:1/2 '.repeat(5).trim();                 // bars 22, 30
const LH_BB = 'bb3+bb2:1/2 a3+a2:1/2 g3+g2:1/2 eb3+eb2:1/2 d3+d2:1/2 c3+c2:1/2'; // bars 23, 31
const LH_B24 = ['bb2+bb1:1 r:1/2 eb3+eb2:1 r:1/2'];                         // bars 24, 32, 34
const LH_2 = ['g2+g1:3/2 g2+g1:1/2 f#2+f#1:1/2 a2+a1:1/2'];                 // bars 2, 36 (opening)
const LH_3 = ['a2+a1:3/2 a2+a1:1/2 bb2+bb1:1/2 g2+g1:1/2'];                 // bars 3, 37, 38, 39
// ---- right-hand patterns ----
const RH_2 = ['r:1/2 a3+c4+eb4:1/2 eb3:1/2 d3+a3+c4+d4:1 r:1/2'];
const RH_3 = ['r:1/2 c4+eb4+f#4:1/2 f#3:1/2 g3+eb4+g4:1 r:1/2'];
const RH_18 = ['r:1/2 f5:1 r:1/2 g5:1', 'r:1/2 db5+ab4:1/2 f4:1/2 r:1/2 eb5+bb4:1/2 g4:1/2'];
const RH_20 = ['r:1/2 f5:1 r:1/2 g5:1', 'r:1/2 db5+a4:1/2 f4:1/2 r:1/2 eb5+bb4:1/2 g4:1/2'];
const RH_19 = ['r:1/2 ab5:1 r:1/2 eb5:1', 'r:1/2 eb5+c5:1/2 ab4:1/2 r:1/2 c5+ab4:1/2 eb4:1/2'];
const RH_21 = ['r:1/2 ab5:1 r:1/2 g5:1', 'r:1/2 eb5+c5:1/2 ab4:1/2 r:1/2 eb5+c5:1/2 g4:1/2'];
const RH_22 = ['r:1/2 f5:1 r:1/2 f#5:1', 'r:1/2 d5+ab4:1/2 f4:1/2 r:1/2 d5+a4:1/2 f#4:1/2'];
const RH_23 = ['r:1/2 g5:1 r:1/2 c5:1', 'r:1/2 d5+bb4:1/2 g4:1/2 r:1/2 g4+a4:1/2 c4:1/2'];
const RH_24 = ['r:1/2 d5:1 r:1/2 g4:1', 'r:1/2 bb4+g4:1/2 d4:1/2 r:1/2 eb4+bb3:1/2 g3:1/2'];
const RH_25 = ['r:1/2 c5:1 r:1/2 bb4+f#4:1/2 a4+c4:1/2', 'r:1/2 g4+eb4:1/2 c4:1/2 r:3/2'];
const LH_25 = ['a2+a1:1 r:1/2 d3+d2:1 r:1/2'];

// ---- System 1 ----
bar(1, ['r:3/2'], ['bb2+bb1:1/2 a2+a1:3/4 g2+g1:1/4'], 3 / 2); // ok (upbeat: Bb A G octaves, dotted-eighth + sixteenth)
bar(2, RH_2, LH_2); // ok
bar(3, RH_3, LH_3); // ok
bar(4, ['r:1/2 c4+eb4+g4:1/2 g3:1/2 f#3+c4+eb4+f#4:1 r:1/2'], ['bb2+bb1:3/2 bb2+bb1:1/2 a2+a1:1/2 c3+c2:1/2']); // ok
bar(5, ['r:1/2 eb4+f#4+a4:1/2 a3:1/2 bb3+g4+bb4:1 r:1/2'], ['c3+c2:3/2 c3+c2:1/2 d3+d2:1/2 bb2+bb1:1/2']); // ok
bar(6, ['r:1/2 eb5+g5:1 f#4+a4+d5+f#5:1 r:1/2', 'r:1/2 bb4:1/2 g4:1/2 r:2'], ['c#4+c#3:3/2 c#4+c#3:1/2 d4+d3:1/2 a3+a2:1/2']); // ok
// ---- System 2 ----
bar(7, ['r:1/2 f5+db5:1 e4+g4+c5+e5:1 r:1/2', 'r:1/2 ab4:1/2 f4:1/2 r:2'], ['b3+b2:3/2 b3+b2:1/2 c4+c3:1/2 g3+g2:1/2']); // ok (chord 1 flats read as Db5/Ab4; UNSURE)
bar(8, ['r:1/2 f5+db5:1 e4+g4+c5+e5:1 r:1/2', 'r:1/2 ab4:1/2 f4:1/2 r:2'], ['b3+b2:3/2 b3+b2:1/2 c4+c3:1/2 g3+g2:1/2']); // ok (same as 7)
bar(9, ['r:1/2 eb4+a4+c5+eb5:1 r:1/2 r:1/2 r:1/2'], ['g3+g2:1/2 f#3+f#2:1/2 g3+g2:1/2 bb3+bb2:1/2 a3+a2:1/4 r:1/4 g3+g2:1/2']); // UNSURE (LH Bb-A-rest rhythm: beam shows 16ths)
bar(10, ['r:1/2 c5+eb5:1 d4+a4+c5+d5:1 r:1/2', 'r:1/2 a4:1/2 eb4:1/2 r:2'], ['g3+g2:3/2 g3+g2:1/2 f#3+f#2:1/2 a3+a2:1/2']); // ok
bar(11, ['r:1/2 eb5+f#5:1 g4+eb5+g5:1 r:1/2', 'r:1/2 c5:1/2 f#4:1/2 r:2'], ['a3+a2:3/2 a3+a2:1/2 bb3+bb2:1/2 g3+g2:1/2']); // ok
bar(12, ['r:1/2 eb5+g5:1 f#4+c5+eb5+f#5:1 r:1/2', 'r:1/2 c5:1/2 g4:1/2 r:2'], ['bb3+bb2:3/2 bb3+bb2:1/2 a3+a2:1/2 c4+c3:1/2']); // ok
bar(13, ['r:1/2 a5+f#5:1 bb4+g5+bb5:1 r:1/2', 'r:1/2 eb5:1/2 a4:1/2 r:2'], ['c4+c3:3/2 c4+c3:1/2 d4+d3:1/2 bb3+bb2:1/2']); // ok
// ---- System 3 ----
bar(14, ['r:1/2 bb5:1 r:1/2 a5:1', 'r:1/2 g5:1/2 bb4:1/2 r:1/2 g5+e5:1/2 a4:1/2'], ['g4+g3:1/2 eb4+eb3:1/2 d4+d3:1/2 d4+d3:1 c#4+c#3:1/2']); // ok
bar(15, ['r:1/2 ab5:1 r:1/2 g5:1', 'r:1/2 f5:1/2 ab4:1/2 r:1/2 f5+d5:1/2 g4:1/2'], ['f4+f3:1/2 db4+db3:1/2 c4+c3:1/2 c4+c3:1 b3+b2:1/2']); // ok
bar(16, ['r:1/2 eb5+c5:1 r:1/2 eb5+c5:1', 'r:1/2 g4:1/2 eb4:1/2 r:1/2 gb4:1/2 eb4:1/2'], ['eb4+eb3:1/2 c4+c3:1/2 bb3+bb2:1/2 a3+a2:1/2 c4+c3:1/2 ab3+ab2:1/2']); // ok
bar(17, ['eb4+g4+c5+eb5:1/2 eb4+a4+c5+eb5:1/2 r:1/2 r:1 r:1/2'], ['g3+g2:1/2 gb3+gb2:1/2 f3+f2:1/2 e3+e2:1/2 eb3+eb2:1/2 d3+d2:1/2']); // ok (chromatic descent; chord b A natural UNSURE)
bar(18, RH_18, [LH_DB]); // ok
bar(19, RH_19, [LH_AB]); // ok
bar(20, RH_20, [LH_DB]); // UNSURE (chord 1: only one flat printed, read as Db5 with A natural; bar 28 identical)
// ---- System 4 ----
bar(21, RH_21, [LH_AB]); // UNSURE (top note printed A5 without flat; Ab5 by analogy with bars 19, 27, 29)
bar(22, RH_22, [LH_D]); // ok
bar(23, RH_23, [LH_BB]); // ok
bar(24, RH_24, LH_B24); // ok
bar(25, RH_25, LH_25); // ok
bar(26, RH_18, [LH_DB]); // ok (same as 18)
bar(27, RH_19, [LH_AB]); // ok (same as 19)
// ---- System 5 ----
bar(28, RH_20, [LH_DB]); // UNSURE (same as 20)
bar(29, RH_21, [LH_AB]); // ok (Ab5 flat printed here)
bar(30, RH_22, [LH_D]); // ok
bar(31, RH_23, [LH_BB]); // ok
bar(32, RH_24, LH_B24); // ok
bar(33, RH_25, LH_25); // ok
bar(34, RH_24, LH_B24); // ok
// ---- System 6 ----
bar(35, ['r:1/2 c5:1 r:1/2 g4:1', 'r:1/2 g4+eb4:1/2 f#4+c4:1/2 r:1/2 eb4+bb3:1/2 g3:1/2'], ['a2+a1:3/2 bb2+bb1:1/2 a2+a1:1/4 r:1/4 g2+g1:1/2']); // ok
bar(36, RH_2, LH_2); // ok (recap of bar 2)
bar(37, RH_3, LH_3); // ok (bar 3)
bar(38, RH_3, LH_3); // ok (bar 3 again)
bar(39, ['r:1/2 f#5:1 r:1/2 g4+eb5+g5:1', 'r:1/2 eb5+c5:1/2 f#4:1/2 r:3/2'], LH_3); // ok
// bar 40: right-hand chord is under "8va" (written G4 Bb4 Eb5 G5, sounds an octave higher)
bar(40, ['g5+bb5+eb6+g6:1 r:1/2 r:1 r:1/2'], ['c#2+c#1:1 r:1/2 r:1 r:1/2']); // UNSURE (LH low C#2/C#1 octave)
bar(41, ['d5+bb4+g4+d4:3/2 f#4+d4+c4:3/2'], ['d2+d1:3/2 d2+a2+d3+f#3:3/2']); // UNSURE (chord 2 upper notes)
// bar 42: final chord with fermata (held longer than the bar), arpeggiated in the print (not rendered)
RH.at(at).notes('g4+d4:4.5', 92); LH.at(at).notes('g1+g2+d3+g3+bb3:4.5', 84); // UNSURE (exact chord spelling)
at += 3;
s.save(import.meta.url);

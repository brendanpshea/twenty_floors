// Modest Mussorgsky, Pictures at an Exhibition (piano original), No. 10 "The Great Gate of Kiev" ("Bogatyrskiya vorota").
// Hand-transcribed from the printed score: assets-src/music_scores/commons_Mussorgsky_Pictures_Exhibition_Piano_Score.pdf,
// PDF pages 31-35 (printed pages 30-34). Allegro alla breve, Maestoso, con grandezza; key signature Eb major (Bb Eb Ab), cut time
// (2/2, written as 4 quarter beats per bar). Pitches are written with the key signature included (eb, bb, ab).
// Bass grace notes ("tied" repeats of the lowest chord note) are omitted.
import { Score } from '../../../../tools/music/midi.mjs';
const s = new Score({ title: 'The Great Gate of Kiev', composer: 'Modest Mussorgsky', bpm: 100, timeSig: [4, 4] });
const RH = s.track('Right hand'), LH = s.track('Left hand');
const BAR = 4;
let at = 0;
let vel = 85;   // current dynamic (f)
const meter = (num, den) => { s.meter(at, [num, den]); return (num * 4) / den; };
let barLen = BAR;
function bar(n, rh, lh, len = barLen) {
  for (const v of rh) if (v.trim()) RH.at(at).notes(v, vel);
  for (const v of lh) if (v.trim()) LH.at(at).notes(v, vel - 6);
  at += len;
}
// Diatonic helper for the printed scale runs: n = octave*7 + step (c=0 .. b=6), flats of the key signature applied.
const LET = 'cdefgab';
const nm = (n) => { const l = LET[((n % 7) + 7) % 7]; return l + ((l === 'b' || l === 'e' || l === 'a') ? 'b' : '') + Math.floor(n / 7); };
// Eighth-note run of `count` octave pairs (top note first = diatonic index `start`, moving by `step` each eighth).
const run = (start, count, step = -1, dbl = 7) => Array.from({ length: count }, (_, i) => { const n = start + step * i; return (dbl ? nm(n) + '+' + nm(n - dbl) : nm(n)) + ':0.5'; }).join(' ');
// Page 33 "bell" figure: a chord and a low note alternating in triplets (3 notes of 2/3 beat per half-note beat).
const trip = (chord, low) => [chord, low, chord, low, chord, low].map((t) => t + ':2/3').join(' ');
// Page 33 eighth-note figure (under 8va, so written pitches +12): high chord, F, middle chord, low note, middle chord, F, high chord, F.
const fig = (hi, f, mid, low) => [hi, f, mid, low, mid, f, hi, f].map((t) => t + ':0.5').join(' ');
// Sixteenth-note scale run (single notes), diatonic index as for run().
const run16 = (start, count, step = -1) => Array.from({ length: count }, (_, i) => nm(start + step * i) + ':0.25').join(' ');
// ---- page 31 (printed 30), system 1 ----
bar(1, ['eb4+g4+bb4+eb5:4'], ['g2+bb2+eb3+g3:4']); // ok
bar(2, ['f4+bb4+d5+f5:4'], ['f2+bb2+d3+f3:4']); // ok
bar(3, ['g4+bb4+eb5+g5:2 eb4+g4+c5+eb5:1 g4+g5:1'], ['eb2+g2+bb2+eb3:2 c2+eb2+g2+c3:2']); // ok
bar(4, ['f4+bb4+d5+f5:2 bb3+bb4:2'], ['d2+f2+bb2+d3:2 bb2:2']); // UNSURE (inner voice or accidental read from a degraded scan)
bar(5, ['g4+bb4+eb5+g5:1 bb4+bb5:1 f4+f5:1 eb4+eb5:1', 'r:2 bb4:2'], ['eb2+eb3:2 d2+d3:1 c2+c3:1', 'bb2:2 bb2:2']); // ok
bar(6, ['d4+bb4+d5:2 bb3+g4+bb4:2'], ['d2+f2+bb2:2 g1+eb2+g2:2']); // ok
bar(7, ['g4+bb4+eb5+g5:1 bb4+bb5:1 f4+f5:1 eb4+eb5:1', 'r:2 bb4:2'], ['eb2+eb3:2 d2+d3:1 c2+c3:1', 'bb2:2 bb2:2']); // ok
// ---- page 31, system 2 (the opening idea restated) ----
bar(8, ['d4+bb4+d5:2 bb3+g4+bb4:2'], ['bb1+g2+bb2:2 g1+eb2+g2:2']); // ok
bar(9, ['eb4+g4+bb4+eb5:4'], ['g2+bb2+eb3+g3:4']); // ok
bar(10, ['f4+bb4+d5+f5:4'], ['f2+bb2+d3+f3:4']); // ok
bar(11, ['g4+bb4+eb5+g5:2 eb4+g4+c5+eb5:1 g4+eb5:1'], ['eb2+g2+bb2+eb3:2 c2+eb2+g2+c3:2']); // ok
bar(12, ['f4+bb4+d5+f5:2 bb3+bb4:2'], ['d2+f2+bb2+d3:2 bb2:2']); // UNSURE (inner voice or accidental read from a degraded scan)
bar(13, ['eb6+eb5:1 eb6+eb5:1 d6+d5:1 bb5+bb4:1', 'ab5:2 ab5:2'], ['c4+c3:1 c4+c3:1 bb3+bb2:1 g3+g2:1', 'ab3:2 eb3:2']); // ok
bar(14, ['c6+c5:1 c6+c5:1 ab5+ab4:1 c6+c5:1', 'eb5:4'], ['ab3+ab2:1 ab3+ab2:1 f3+f2:1 ab3+ab2:1', 'eb3:4']); // ok
bar(15, ['bb5+bb4:2 ab5+ab4:1 g5+g4:1', 'eb5:3 r:1'], ['g3+g2:2 f3+f2:1 eb3+eb2:1', 'eb3:3 r:1']); // ok
// ---- page 31, system 3 ----
vel = 70; // mf
bar(16, ['f4+ab4+c5+f5:4'], ['f3+ab3+c4:4']); // ok
bar(17, ['bb4+d5+f5+bb5:2 c5+eb5+g5+c6:2'], ['d3+f3+bb3+d4:2 c3+eb3+g3+eb4:2']); // ok
vel = 85; // f
bar(18, ['eb5+eb4:1 eb5+eb4:1 d5+d4:1 c5+c4:1', 'r:2 ab4:2'], ['c4+c3:1 c4+c3:1 bb3+bb2:1 ab3+ab2:1', 'r:2 eb3:2']); // ok
bar(19, ['bb4+bb3:2 ab4+ab3:1 g4+g3:1', 'eb4:3 r:1'], ['g3+g2:2 f3+f2:1 eb3+eb2:1', 'eb3:3 r:1']); // ok
bar(20, ['f3+ab3+c4+eb4+f4:4'], ['ab3+ab2:4']); // ok
vel = 90; // cresc.
bar(21, ['bb3+d4+g4+bb4:4'], ['g3+g2:4']); // ok
vel = 100; // ff
bar(22, ['eb4+g4+bb4+eb5:4', 'eb3:4'], ['g2+bb2+eb3+g3:4', 'eb2:4']); // ok
bar(23, ['f4+bb4+d5+f5:4', 'eb3:4'], ['f2+bb2+d3+f3:4', 'eb2:4']); // ok
// ---- page 31, system 4: the theme returns over a held low bell (Eb3 / Eb2) ----
bar(24, ['g4+bb4+eb5+g5:2 eb4+g4+c5+eb5:1 g4+g5:1', 'eb3:4'], ['eb2+g2+bb2+eb3:2 c2+eb2+g2+c3:2', 'eb2:4']); // ok
bar(25, ['f4+bb4+d5+f5:2 bb3+bb4:2'], ['d2+f2+bb2+d3:2 bb2+bb1:2']); // UNSURE (inner voice or accidental read from a degraded scan)
bar(26, ['g4+bb4+eb5+g5:1 bb4+bb5:1 f4+f5:1 eb4+eb5:1', 'r:2 bb4:2', 'eb3:8'], ['g2+bb2+g3:2 d3+d2:1 c3+c2:1', 'r:2 bb2:2', 'eb2:8']); // ok
bar(27, ['d4+bb4+d5:2 bb3+g4+bb4:2'], ['bb1+g2+bb2:2 d2+bb2+d3:2']); // UNSURE (inner voice or accidental read from a degraded scan)
bar(28, ['g4+bb4+eb5+g5:1 bb4+bb5:1 f4+f5:1 eb4+eb5:1', 'r:2 bb4:2', 'eb3:8'], ['g2+bb2+g3:2 d3+d2:1 c3+c2:1', 'r:2 bb2:2', 'eb2:8']); // ok
bar(29, ['d4+bb4+d5:2 bb3+g4+bb4:2'], ['bb1+g2+bb2:2 d2+bb2+d3:2']); // UNSURE (inner voice or accidental read from a degraded scan)
// ---- page 31, bar 30: the chorale begins (p), Ab minor chord ----
vel = 48; // p
bar(30, ['cb4+eb4+ab4:4'], ['ab2+eb3:4']); // ok
// ---- page 31, system 5: chorale ("espressione"), spelled in flats/double flats as printed ----
bar(31, ['cb4+eb4:2 cb4+eb4:2'], ['ab2+eb3:2 cb3+ab3:2']); // ok
bar(32, ['db4+fb4:2 eb4+gb4:2'], ['db3+ab3:2 cb3+cb4:2']); // ok
bar(33, ['fb4+ab4:4'], ['fb3+cb4:4']); // ok
bar(34, ['eb4+gb4:4'], ['cb4:4']); // ok
vel = 55; // crescendo
bar(35, ['fb4+ab4:2 gb4+bbb4:2'], ['ab3+cb4:2 gb3+db4:2']); // ok
bar(36, ['ab4+cb5:2 ab4+cb5:2'], ['fb3+fb4:2 fb3+fb4:2']); // ok
bar(37, ['gb4+bbb4:2 ab4+cb5:2'], ['bbb3+gb4:2 fb3+gb4:2']); // UNSURE (inner voice or accidental read from a degraded scan)
bar(38, ['bbb4+db5:4'], ['bbb3+gb4:4']); // ok
// ---- page 31, system 6: chorale continues through remote keys (spelled with double flats), diminuendo ----
vel = 58;
bar(39, ['ebb5+gb4:2 db5+bbb4:2'], ['cb4+ebb4:2 bbb3+fb4:2']); // UNSURE (inner voice or accidental read from a degraded scan)
bar(40, ['ab4+cb5:4'], ['fb3+fb4:4']); // ok
bar(41, ['fb4+db5:2 ab4+cb5:2'], ['bbb3+db4:2 fb3+cb4:2']); // ok
vel = 50; // dimin.
bar(42, ['bbb4+db4:2 fb4+ab4:2'], ['bbb3+gb3:2 db3+ab3:2']); // UNSURE (inner voice or accidental read from a degraded scan)
bar(43, ['eb4+gb4:4'], ['eb3+gb3:4']); // ok
bar(44, ['d4+fb4:4'], ['fb3+ab3:4']); // UNSURE (inner voice or accidental read from a degraded scan)
bar(45, ['ab3+eb4:4'], ['ab2+eb3:4']); // ok
bar(46, ['ab3+eb4:2 ab3+eb4:2'], ['ab2+eb3:2 ab2+eb3:2']); // ok
// ---- page 32 (printed 31): "f energico", the opening idea again with octave-pair scale runs in the right hand ----
// The 8va bracket printed over bar 47 is applied (the descending scale then continues G6/G5 -> F6/F5 into bar 48).
vel = 85;
bar(47, [run(53, 8)], ['g2+bb2+eb3+g3:4']); // ok (written G6/G5 down to G5/G4 under an 8va bracket, so sounding an octave higher; it then continues into bar 48 F6/F5)
bar(48, [run(45, 8)], ['f2+bb2+d3+f3:4']); // ok (F6/F5 down to F5/F4)
bar(49, [run(38, 8)], ['eb2+g2+bb2+eb3:2 c2+eb2+g2+c3:2']); // UNSURE: run read (F5/F4 down to F4/F3), left-hand chords copied from bar 3 by analogy
bar(50, [run(41, 8)], ['f2+bb2+f3:2 bb1+bb2:2']); // ok (Bb5/Bb4 down to Bb4/Bb3; left-hand chord notes partly UNSURE)
bar(51, [run(35, 8, 1, 0)], ['g2+bb2+g3:1 bb2+eb3+bb3:1 f2+f3:1 eb2+eb3:1', 'r:2 bb2:2']); // ok (single-line ascending run C5 to C6)
bar(52, [run(31, 8, 1, 7)], ['d2+bb2+d3:2 bb1+g2+bb2:2']); // ok (ascending F4/F3 to F5/F4; left-hand chord notes UNSURE)
bar(53, [run(39, 8, 1, 7)], ['g3+g2:1 bb3+bb2:1 f3+f2:1 eb3+eb2:1', 'eb3:2 bb2:2']); // ok (ascending G5/G4 to G6/G5, the second half under 8va)
bar(54, [run(45, 8)], ['d2+bb2+d3:2 bb1+g2+bb2:2']); // ok (written F5..C5 under 8va then B4..F4: sounding F6/F5 down to F5/F4)
bar(55, ['eb4+g4+bb4+eb5:4', run(37, 8)], []); // ok (whole Eb chord; the run E5/E4 down to E4/E3 is written across both staves, left hand in treble clef)
bar(56, ['f4+bb4+d5+f5:4'], [run(30, 8)]); // ok (whole Bb chord; left-hand run E4/E3 down to E3/E2)
// ---- page 32, system 3: the theme in the right hand again, now over running octave-pair scales in the left hand ----
bar(57, ['g4+bb4+eb5+g5:2 eb4+g4+c5+eb5:1 g4+bb4+eb5+g5:1'], [run(21, 8)]); // ok (left-hand run C3/C2 down to C2/C1)
bar(58, ['f4+bb4+d5+f5:2 bb3+bb4:2'], ['d2+d1:0.5 eb2+eb1:0.5 f2+f1:0.5 g2+g1:0.5 a2+a1:0.5 bb2+bb1:0.5 c3+c2:0.5 d3+d2:0.5']); // UNSURE (ascending run D2/D1 to D3/D2; natural sign before A read from the scan)
bar(59, ['eb6+eb5:1 eb6+eb5:1 d6+d5:1 bb5+bb4:1', 'ab5:2 ab5:2'], ['eb3+eb2:0.5 f3+f2:0.5 g3+g2:0.5 ab3+ab2:0.5 bb3+bb2:0.5 c4+c3:0.5 d4+d3:0.5 bb3+bb2:0.5']); // UNSURE (left-hand run read note by note; last note doubtful)
bar(60, ['c6+c5:1 c6+c5:1 ab5+ab4:1 c6+c5:1', 'eb5:4'], [run(26, 8)]); // ok (right hand as bar 14; left-hand run A3/A2 down to A2/A1)
bar(61, ['bb5+bb4:2 ab5+ab4:1 g5+g4:1', 'eb5:3 r:1'], ['g2+g1:0.5 f2+f1:0.5 eb2+eb1:0.5 d2+d1:0.5 d2+d1:0.5 eb2+eb1:0.5 f2+f1:0.5 g2+g1:0.5']); // UNSURE (right hand copied from bar 15 by analogy; left-hand run read from the heads)
// ---- page 32, system 4: chord, scale, then the chorale again ("sempre espressione") at ff ----
bar(62, ['f4+c5+eb5+f5:4'], [run(19, 8, 1, 7)]); // ok (ascending run A2/A1 to A3/A2)
bar(63, ['bb4+d5+g5+bb5:1.5 r:0.5 r:2'], [run(27, 8, 1, 7)]); // ok (left-hand run B3/B2 to B4/B3, clef changes to treble mid-bar)
vel = 100; // ff
bar(64, ['gb4+bb4:4'], ['g1+d2:4']); // UNSURE (left-hand low chord)
bar(65, ['gb4+bb4:2 gb4+bb4:2'], ['g1+d2:2 bb1+g2:2']); // UNSURE (left-hand chords)
bar(66, ['ab4+cb5:2 bb4+db5:2'], ['eb2+g2:2 bb1+bb2:2']); // UNSURE (left-hand chords)
bar(67, ['cb5+eb5:4'], ['bb2+eb2:4']); // UNSURE (left-hand)
bar(68, ['bb4+db5:4'], ['bb2:4']); // UNSURE (right-hand accidental)
// ---- page 32, system 5: chorale continues (both staves in treble clef), ff then diminuendo ----
bar(69, ['cb5+eb5:2 db5+fb5:2'], ['fb4+ab4:2 db4+ab4:2']); // UNSURE (left hand)
bar(70, ['eb5+gb5:2 eb5+gb5:2'], ['cb4+cb5:2 cb4+cb5:2']); // UNSURE (left hand)
bar(71, ['db5+fb5:2 eb5+gb5:2'], ['fb4+cb5:2 cb4+cb5:2']); // UNSURE (left hand)
bar(72, ['fb5+ab5:4'], ['fb4+cb5:4']); // UNSURE (left hand)
bar(73, ['db5+bbb5:2 fb5+ab5:2'], ['gb4+bbb4:2 ab4+cb5:2']); // UNSURE
bar(74, ['eb5+gb5:4'], ['cb4+cb5:4']); // UNSURE (left hand)
vel = 90; // dimin.
bar(75, ['cb5+ab5:2 eb5+gb5:2'], ['fb4+ab4:2 cb4+gb4:2']); // UNSURE
bar(76, ['fb5+ab4:2 cb5+eb5:2'], ['db4+fb4:2 ab3+eb4:2']); // UNSURE
// ---- page 32, system 6: chorale dies away onto bare Eb fifths ----
vel = 70;
bar(77, ['bb4+db5:4'], ['bb3+db4:4']); // UNSURE (accidentals)
bar(78, ['ab4+cb5:4'], ['cb4+eb4:4']); // UNSURE (accidentals)
vel = 58;
bar(79, ['eb4+bb4:4'], ['eb3+bb3:4']); // ok
bar(80, ['eb4+bb4:2 eb4+bb4:2'], ['eb3+bb3:2 eb3+bb3:2']); // ok
// ---- page 32, end: marcato whole-note dyads over low half notes (mf) ----
vel = 70;
bar(81, ['eb4:4', 'f3:4'], ['cb4:4', 'r:2 ab2:2']); // UNSURE (all pitches and accidentals)
bar(82, ['eb4:4', 'fb3:4'], ['ab3:4', 'r:2 c2:2']); // UNSURE
bar(83, ['eb4:4', 'f3:4'], ['cb4:4', 'r:2 ab2:2']); // UNSURE
bar(84, ['eb4:4', 'fb3:4'], ['ab3:4', 'r:2 c2:2']); // UNSURE
// ---- page 33 (printed 32): pedal-point section, chord/low-note triplet figure over long bass notes (crescendo) ----
// All bars of pages 33-35 are coarse readings: chord notes read per bar, accidentals and repeats assumed from the neighbouring bars.
vel = 85;
bar(85, [trip('ab4+eb5+f5', 'f4')], ['f3+ab3+eb4:4', 'r:2 ab2:2']); // UNSURE
bar(86, [trip('ab4+cb5+eb5', 'fb4')], ['fb3+ab3+eb4:4', 'r:2 cb2:2']); // UNSURE
bar(87, [trip('ab4+e5+f5', 'f4')], ['f3+ab3+e4:4', 'r:2 ab2:2']); // UNSURE
bar(88, [trip('ab4+cb5+eb5', 'fb4')], ['fb3+ab3+eb4:4', 'r:2 cb2:2']); // UNSURE
bar(89, ['eb7:0.5 f6:0.5 eb6+f6:0.5 f5:0.5 eb6+f6:0.5 f6:0.5 eb7+f7:0.5 f6:0.5'], ['f3+ab3+e4:4', 'r:2 ab2:2']); // UNSURE (8va applied to the whole figure)
bar(90, [fig('ab6+cb7+eb7', 'f6', 'ab5+cb6+eb6', 'fb5')], ['fb3+ab3+eb4:4', 'r:2 cb2:2']); // UNSURE
bar(91, [fig('ab6+e7+f7', 'f6', 'ab5+e6+f6', 'f5')], ['f3+ab3+e4:4', 'r:2 ab2:2']); // UNSURE
bar(92, [fig('ab6+cb7+eb7', 'f6', 'ab5+cb6+eb6', 'fb5')], ['fb3+ab3+eb4:4', 'r:2 cb2:2']); // UNSURE
vel = 90; // cresc.
bar(93, [fig('ab6+e7+f7', 'f6', 'ab5+e6+f6', 'f5')], ['eb4:4', 'r:2 ab1:2']); // UNSURE
bar(94, [fig('ab6+e7+f7', 'f6', 'ab5+e6+f6', 'f5')], ['eb4:4', 'r:2 bb1:2']); // UNSURE
bar(95, [fig('ab6+cb7+eb7', 'f6', 'ab5+cb6+eb6', 'fb5')], ['eb4:4', 'r:2 bb1:2']); // UNSURE
bar(96, [fig('ab6+e7+f7', 'f6', 'ab5+e6+f6', 'f5')], ['eb4:4', 'r:2 bb1:2']); // UNSURE
vel = 100; // f
bar(97, [fig('ab6+e7+f7', 'f6', 'ab5+e6+f6', 'f5')], ['eb4:4', 'r:2 bb1:2']); // UNSURE (right hand printed as two descending beamed groups; figure approximated)
bar(98, [fig('g6+bb6+eb7', 'g6', 'g5+bb5+eb6', 'eb5')], ['eb4:4', 'r:2 bb1:2']); // UNSURE (chord notes approximated)
bar(99, [fig('g6+bb6+eb7', 'g6', 'g5+bb5+eb6', 'eb5')], ['eb4:4', 'r:2 bb1:2']); // UNSURE
bar(100, [fig('g6+bb6+eb7', 'g6', 'g5+bb5+eb6', 'eb5')], ['eb4:4', 'r:2 bb1:2']); // UNSURE
bar(101, [fig('g6+bb6+eb7', 'g6', 'g5+bb5+eb6', 'eb5')], ['eb4:4', 'r:2 bb1:2']); // UNSURE
vel = 70; // mf, cresc.
bar(102, [fig('g6+bb6+eb7', 'g6', 'g5+bb5+eb6', 'eb5')], ['bb1:4']); // UNSURE
bar(103, [fig('g6+bb6+eb7', 'g6', 'g5+bb5+eb6', 'eb5')], ['eb4:4', 'r:2 bb1:2']); // UNSURE
bar(104, [fig('g6+bb6+eb7', 'g6', 'g5+bb5+eb6', 'eb5')], ['eb4:4', 'r:2 bb1:2']); // UNSURE
vel = 80;
bar(105, [fig('g6+bb6+eb7', 'g6', 'g5+bb5+eb6', 'eb5')], ['eb4:2 r:2', 'r:2 bb1:2']); // UNSURE
bar(106, [fig('g6+bb6+eb7', 'g6', 'g5+bb5+eb6', 'eb5')], ['eb4:2 r:2', 'r:2 bb1:2']); // UNSURE
vel = 85; // poco a poco piu crescendo
const rep = () => Array.from({ length: 4 }, () => 'bb5+eb6:0.5 g4:0.5').join(' ') + ' ' + Array.from({ length: 4 }, () => 'bb5+eb6:0.5 g4:0.5').join(' ');
bar(107, [rep()], ['g4+bb4+eb5:3 g4+bb4+eb5:0.5 r:0.5', 'r:2 eb1+bb1:2']); // UNSURE (repeated-chord figure approximated)
vel = 90;
bar(108, [rep()], ['g4+bb4+eb5:3 g4+bb4+eb5:0.5 r:0.5', 'r:2 eb1+bb1:2']); // UNSURE
vel = 95;
bar(109, [rep()], ['g4+bb4+eb5:3 g4+bb4+eb5:0.5 r:0.5', 'r:2 eb1+bb1:2']); // UNSURE
vel = 100;
bar(110, [rep()], ['g4+bb4+eb5:3 g4+bb4+eb5:0.5 r:0.5', 'r:2 eb1+bb1:2']); // UNSURE
// ---- page 34 (printed 33): sixteenth-note scales in both hands, a pause, then Meno mosso, sempre maestoso ----
vel = 100;
bar(111, [run16(54, 16)], [run16(47, 16)]); // ok (right hand under 8va: A7 down to G5; left hand A6 down to G4)
bar(112, [run16(38, 16)], [run16(31, 16)]); // ok (right hand F5 down to E3, left hand F4 down to E2; clefs change to bass)
bar(113, [run16(22, 16)], [run16(15, 9) + ' r:1.75']); // ok (right hand D3 down 16 notes in bass clef; left hand 9 sixteenths then rests; fermata at the barline)

s.save(import.meta.url);

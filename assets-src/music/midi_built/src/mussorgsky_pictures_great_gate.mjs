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
// NOTE: the 8va bracket printed over bar 47 is NOT applied (the same written heights recur in bar 48 without a bracket).
vel = 85;
bar(47, [run(46, 8)], ['g2+bb2+eb3+g3:4']); // ok (run read from the heads: G6/G5 down to G5/G4; 8va not applied)
bar(48, [run(45, 8)], ['f2+bb2+d3+f3:4']); // ok (F6/F5 down to F5/F4)
bar(49, [run(38, 8)], ['eb2+g2+bb2+eb3:2 c2+eb2+g2+c3:2']); // UNSURE: run read (F5/F4 down to F4/F3), left-hand chords copied from bar 3 by analogy

s.save(import.meta.url);

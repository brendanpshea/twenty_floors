// Modest Mussorgsky, Pictures at an Exhibition (piano original), No. 4 "Bydlo" (Sempre moderato, pesante).
// Transcribed bar by bar from the printed score: assets-src/music_scores/commons_Mussorgsky_Pictures_Exhibition_Piano_Score.pdf,
// PDF pages 13-14 (Bessel-type engraving, printed page 12 onward). Key signature G# minor (5 sharps: F# C# G# D# A#), 2/4.
// Pitch convention: OMR style, key signature already applied (bare 'a' = natural only where a natural sign is printed/assumed,
// written 'a1' etc.; sharps from the key are written explicitly 'f#', 'c#', 'g#', 'd#', 'a#'; 'x' = double sharp).
// Both staves open in bass clef; the right hand changes to treble clef after the double bar (bar 21).
// Ties are written as one long note (bar() 'over' argument lets a voice run into the next bar).
// Dynamics: no opening dynamic is printed on page 13; ff (100) is set from bar 1 as directed (original piano version).
// Printed markings used: dimin. (bar 31), sf/cresc. (bars 34-36), 'con tutta forza' (bar 37), p (46), pp (54), dimin. e ritard. (58-59),
// ppp (60), perdendosi (61-63), fermata on the last bar. Tempo: Sempre moderato pesante = 80; 'poco allargando' (37-40) and the final ritard. are tempo steps.
// No pedal marks are printed. Bars 1-63 = printed pages 12-13 (PDF pages 13-14); the OMR draft's 64th bar was a duplicate.
import { Score } from '../../../../tools/music/midi.mjs';
const s = new Score({ title: 'Bydlo', composer: 'Modest Mussorgsky', bpm: 80, timeSig: [2, 4] });
const RH = s.track('Right hand'), LH = s.track('Left hand');
let at = 0;
let barLen = 2;
const meter = (num, den) => { s.meter(at, [num, den]); return (num * 4) / den; };
const evalDur = (t) => { const m = /^([\d.]+)(?:\/([\d.]+))?$/.exec(t); return m[2] ? Number(m[1]) / Number(m[2]) : Number(m[1]); };
const voiceLen = (v) => v.trim().split(/\s+/).filter(Boolean).reduce((a, tok) => a + evalDur(tok.split('@')[0].slice(tok.split('@')[0].lastIndexOf(':') + 1)), 0);
let dyn = 100;                      // current dynamic (velocity)
const DYN = {1: 100, 31: 85, 32: 70, 33: 58, 34: 90, 35: 95, 36: 100, 37: 100, 46: 48, 54: 35, 58: 30, 60: 20, 61: 18, 62: 15, 63: 12};   // ff start; dimin. bar 31; sf/cresc. bars 34-36
let nextNum = 1;
// bar(rh voices, lh voices, over): over = extra beats a tied voice may run into the next bar.
function bar(rh, lh, over = 0) {
  const n = nextNum++;
  if (DYN[n] !== undefined) dyn = DYN[n];
  for (const [vs, tr, d] of [[rh, RH, 0], [lh, LH, -10]]) {
    for (const v of vs) {
      if (!v.trim()) continue;
      const L = voiceLen(v);
      const okLen = Math.abs(L - barLen) < 1e-6 || (over && Math.abs(L - barLen - over) < 1e-6);
      if (!okLen) throw new Error(`bar ${n}: voice "${v}" sums to ${L}, bar is ${barLen}`);
      tr.at(at).notes(v, Math.max(1, dyn + d));
    }
  }
  at += barLen;
}
const G = 'g#1+d#2+g#2', B = 'b1+d#2+b2', Am = 'a1+c#2+a2';
const STD = [`${G}:1/2 ${B}:1/2 ${G}:1/2 ${B}:1/2`];
const AM = [`${Am}:1/2 c#2+e2+c#3:1/2 e1+g#1+e2:1/2 g#1+b1+g#2:1/2`];
const FX = 'fx1+a#1+fx2', AS = 'a#1+d#2+a#2';

// ---- page 13, system 1 (bars 1-6) ----
bar(['r:1 d#3:3/2'], STD, 1/2);                                                                     // 1 ok  (pickup-like D#3 tied into bar 2)
bar(['r:1/2 f#3:1/4 e3:1/4 d#3:1/2 e3:1/2'], [`${G}:1/2 ${B}:1/2 g#1+d#2+g#2+a#2:1/2 ${B}:1/2`]);  // 2 ok (A#2 second in chord 3: UNSURE)
bar(['d#3:1/2 g#3:1/2 a#3:1/2 b3:1/2'], STD);                                                       // 3 ok
bar(['a#3:1 g#3:1/2 r:1/2'], STD);                                                                  // 4 ok
bar(['c#4:1 g#4:1/2 r:1/2'], AM);                                                                   // 5 ok
bar(['c#4:1 g#4:1/2 g#4:1/2'], AM);                                                                 // 6 ok
// ---- system 2 (bars 7-12) ----
bar(['d#4:1 c#4:1'], ['fx1+c#2+fx2:1/2 ' + AS + ':1/2 ' + FX + ':1/2 ' + AS + ':1/2']);              // 7 ok
bar(['b3:1/2 d#4:1/2 a#3:1/2 r:1/2'], [`${G}:1/2 ${B}:1/2 ${FX}:1/2 ${AS}:1/2`]);                    // 8 ok
bar(['g#3:1 f#3:1/2 e3:1/2'], ['g#1+b1+g#2:1/2 ' + B + ':1/2 ' + Am + ':1/2 c#2+e2+c#3:1/2']);       // 9 ok
bar(['d#3:1/2 r:1/2 d#3:3/2'], STD, 1/2);                                                           // 10 ok (quarter tied into bar 11)
bar(['r:1/2 f#3:1/4 e3:1/4 d#3:1/2 e3:1/2'], STD);                                                  // 11 ok
bar(['d#3:1/2 g#3:1/2 a#3:1/2 b3:1/2'], STD);                                                       // 12 ok
// ---- system 3 (bars 13-18) ----
bar(['a#3:1 g#3:1/2 r:1/2'], STD);                                                                  // 13 ok
bar(['c#4+a2:1 e4:1/2 r:1/2'], AM);                                                                 // 14 ok (RH A2 natural assumed, UNSURE)
bar(['e4:1 e4:1'], AM);                                                                             // 15 ok
bar(['d4:3'], ['f#1+a1+f#2:1/2 a1+d2+a2:1/2 f#1+d2+f#2:1/2 a1+d2+a2:1/2'], 1);                      // 16 ok (D natural; LH naturals implied, UNSURE)
bar(['r:1 b#3:1/2 r:1/2'], ['f#1+d2+f#2:1/2 a1+f#2+a2:1/2 ' + G + ':1/2 b#1+d#2+b#2:1/2']);          // 17 ok
bar(['c#4:1 g#4:1/2 g#4:1/2'], AM);                                                                 // 18 ok
// ---- system 4 (bars 19-23), treble clef in RH from bar 21 ----
bar(['d#4:1/2 b3:1/2 a#3:1'], ['b1+f#2+b2:1/2 d#2+f#2+d#3:1/2 fx1+d#2+fx2:1/2 ' + AS + ':1/2']);     // 19 ok
bar(['g#3:3/2 r:1/2'], STD);                                                                        // 20 ok (G#3 quarter tied to eighth)
bar(['c#5+e5+a5+c#6:1/2 a4+a5:1/2 f#4+a4+d5+f#5:1'],
    ['c#3+e2:1/2 c#3+e2:1/2 d3+f#2:1/2 d3+f#2:1/2', 'c#2+e2+c#3:1 d2+f#2+d3:1']);                  // 21 ok
bar(['e5+a5+c#6+e6:1/2 c#6+c#5:1/2 d#5+f#5+b5+d#6:1/2 b5+b4:1/2'],
    ['a2+c#2:1/2 a2+c#2:1/2 b2+d#2:1/2 b2+d#2:1/2', 'a1+c#2+a2:1 b1+d#2+b2:1']);                    // 22 ok
bar(['c#5+e5+a5+c#6:1/2 r:1/2 f#4+a4+d5+f#5:1'],
    ['c#2+e2+c#3:1/2 c#3+e2:1/2 d3+f#2:1/2 d3+f#2:1/2', 'c#2+e2+c#3:1 d2+f#2+d3:1']);              // 23 ok
// ---- system 5 (bars 24-29) ----
bar(['e5+a5+c#6+e6:1/2 c#6+c#5:1/2 d#5+f#5+b5+d#6:1/2 b5+b4:1/2'],
    ['a2+c#2:1/2 a2+c#2:1/2 b2+d#2:1/2 b2+d#2:1/2', 'a1+c#2+a2:1 b1+d#2+b2:1']);                    // 24 ok
bar(['c#5+e5+a5+c#6:1/2 a5+a4:1/2 f#4+a4+d5+f#5:1'],
    ['c#3+e2:1/2 c#3+e2:1/2 d3+f#2:1/2 d3+f#2:1/2', 'c#2+e2+c#3:1 d2+f#2+d3:1']);                  // 25 ok (A natural assumed, UNSURE)
const E3R = ['c#5+f#5+a5+c#6:1 f#4+a4+d5+f#5:1'];
const E3L = ['a2+c#2:1/2 a2+c#2:1/2 d3+f#2:1/2 d3+f#2:1/2', 'a1+c#2+a2:1 d2+f#2+d3:1'];
bar(E3R, E3L);                                                                                      // 26 ok
bar(['c#5+f#5+a5+c#6:1 g#4+b4+d5+g#5:1/2 f#4+f#5:1/2'],
    ['a2+c#2:1/2 a2+c#2:1/2 b2+d2:1/2 b2+d2:1/2', 'a1+c#2+a2:1 b1+d2+b2:1']);                       // 27 ok
bar(E3R, E3L);                                                                                      // 28 ok
bar(['c#5+f#5+a5+c#6:1 d#5+f#5+b#5+d#6:1'],
    ['c#3+f#2:1/2 c#3+f#2:1/2 b#2+g#2:1/2 b#2+g#2:1/2', 'c#2+f#2+c#3:1 b#1+g#2+b#2:1']);            // 29 ok (A natural assumed bar 29 chord 1, UNSURE)
// ---- system 6 (bars 30-36); 'dimin.' under bar 31, 'sf'/'cresc.' from bar 34 ----
bar(['e5+g#5+c#6+e6:1/2 g#5+g#6:1/2 d5+f#5+a5+d6:1'],
    ['c#3+g#2:1/2 c#3+g#2:1/2 d3+f#2:1/2 d3+f#2:1/2', 'c#2+g#2+c#3:1 d2+f#2+d3:1']);                // 30 ok
bar(['b#4+f#5+g#5+b#5:1 c#5+e5+g#5+c#6:1/2 g#4+g#5:1/2'],
    ['d#3+g#2:1/2 d#3+g#2:1/2 e3+c#3:1/2 e3+c#3:1/2', 'd#2+g#2+d#3:1 e2+c#3+e3:1']);                // 31 ok
bar(['a4+c#5+d#5+a5:1 g#4+c#5+e5+g#5:1'],
    ['f#3+c#3:1/2 f#3+c#3:1/2 g#3+c#3:1/2 g#3+c#3:1/2', 'f#2+c#3+f#3:1 g#2+c#3+g#3:1']);            // 32 ok
bar(['f#4+c#5+d#5+f#5:1 c#5+c#6:1/2 r:1/2'],
    ['a3+c#3:1/2 a3+c#3:1/2 f#3+d#3:1/2 f#3+d#3:1/2', 'a2+c#3+a3:1 f#2+d#3+f#3:1']);                // 33 ok
bar(['a#4+c#5+fx5+a#5:2'],
    ['fx3+d#3:1/2 fx3+d#3:1/2 d#3+a#2:1/2 d#3+a#2:1/2', 'fx2+d#3+fx3:1 d#2+a#2+d#3:1']);            // 34 ok
bar(['b4+d#5+g#5+b5:1/2 r:1/2 g#5+g#6:1/2 r:1/2'],
    ['g#3+d#3:1/2 g#3+d#3:1/2 b2+d#2:1/2 b2+d#2:1/2', 'g#2+d#3+g#3:1 b1+d#2+b2:1']);                // 35 ok
bar(['e5+a#5+c#6+e6:1/2 r:1/2 d#5+fx5+b5+d#6:1/2 b4+b5:1/2'],
    ['c#3+g#2:1/2 c#3+g#2:1/2 d#3+fx2:1/2 d#3+fx2:1/2', 'c#2+g#2+c#3:1 d#2+fx2+d#3:1']);            // 36 ok (A# literal: no natural printed, UNSURE)
// ---- page 14, system 1 (bars 37-42): 'sempre pesante e poco allargando', 'con tutta forza'; right hand in treble clef, melody in octaves ----
s.tempo(at, 76);
bar(['g#4+g#5:1/2 r:1/2 d#4+d#5:3/2'], STD, 1/2);                                                   // 37 ok (quarter D# octave tied into bar 38)
bar(['r:1/2 f#4+f#5:1/4 e4+e5:1/4 d#4+d#5:1/2 e4+e5:1/2'], STD);                                    // 38 ok
bar(['d#4+d#5:1/2 g#4+g#5:1/2 a#4+a#5:1/2 b4+b5:1/2'], STD);                                        // 39 ok
s.tempo(at, 72);
bar(['a#4+a#5:1 g#4+g#5:1/2 r:1/2'], STD);                                                          // 40 ok
const AM2 = ['a1+c#2+a2:1/2 c#2+e2+c#3:1/2 e2+g#2+e3:1/2 g#2+b2+g#3:1/2'];
bar(['c#5+c#6:1 g#5+g#6:1/2 r:1/2'], AM2);                                                          // 41 ok
bar(['c#5+c#6:1 g#5+g#6:1/2 g#5+g#6:1/2'], AM2);                                                    // 42 ok
// ---- system 2 (bars 43-47): the opening phrase again, 'p' at bar 46 ----
const FX4 = 'fx1+a#1+fx2';
bar(['d#5+d#6:1 c#5+c#6:1'], [`${FX4}:1/2 ${AS}:1/2 ${FX4}:1/2 ${AS}:1/2`]);                          // 43 ok
bar(['b4+b5:1/2 d#5+d#6:1/2 a#4+a#5:1/2 r:1/2'], [`${G}:1/2 ${B}:1/2 d#1+a#1+d#2:1/2 fx1+a#1+d#2+fx2:1/2`]); // 44 ok
bar(['g#4+g#5:1 f#4+f#5:1/2 e4+e5:1/2'], [`${G}:1/2 ${B}:1/2 ${Am}:1/2 c#2+e2+c#3:1/2`]);             // 45 ok
bar(['d#4+d#5:1/2 r:1/2 d#3:3/2'], STD, 1/2);                                                       // 46 ok (RH changes to bass clef; D#3 tied into bar 47)
bar(['r:1/2 f#3:1/4 e3:1/4 d#3:1/2 e3:1/2'], STD);                                                  // 47 ok
// ---- system 3 (bars 48-52), bass clef, p ----
bar(['d#3:1/2 g#3:1/2 a#3:1/2 b3:1/2'], STD);                                                       // 48 ok
bar(['a#3:1 g#3:1/2 r:1/2'], STD);                                                                  // 49 ok
bar(['c#4:1 e4:1/2 r:1/2'], AM);                                                                    // 50 ok
bar(['e4:1 e4:1'], AM);                                                                             // 51 ok (A natural assumed in LH chord 1, not reprinted: UNSURE)
bar(['r:1 g#4:1'], AM);                                                                             // 52 ok
// ---- system 4 (bars 53-57), pp at bar 54 ----
bar(['d#4:1/2 b3:1/2 a#3:1'],
    ['b1+g#2+b2:1/2 d#2+g#2+d#3:1/2 d#3+fx2:1/2 d#3+fx2:1/2', 'r:1 d#2+fx2+d#3:1']);                // 53 ok
bar(['g#3:1 r:1'],
    ['g#2+d#2:1/2 g#2+d#2:1/2 a2+c#2:1/2 a2+c#2:1/2', 'g#1+d#2+g#2:1 a1+c#2+a2:1']);                // 54 ok
bar(['r:2'],
    ['d3+f#2:1/2 d3+f#2:1/2 c#3+e2:1/2 c#3+e2:1/2', 'd2+f#2+d3:1 c#2+e2+c#3:1']);                  // 55 ok
bar(['r:1 d#3:3/2'], STD, 1/2);                                                                     // 56 ok
bar(['r:1/2 f#3:1/4 e3:1/4 d#3:1/2 e3:1/2'], STD);                                                  // 57 ok
// ---- system 5 (bars 58-63): dimin. e ritard., ppp, perdendosi, fermata ----
s.tempo(at, 66);
bar(['r:2'], ['g#2+d#2:1/2 g#2+d#2:1/2 a2+c#2:1/2 a2+c#2:1/2', 'g#1+d#2+g#2:1 a1+c#2+a2:1']);          // 58 ok
s.tempo(at, 60);
bar(['r:2'], ['e2+g#1:1/2 e2+g#1:1/2 f#2+a1:1/2 f#2+a1:1/2', 'e1+g#1+e2:1 f#1+a1+f#2:1']);           // 59 ok
s.tempo(at, 54);
bar(['d#3:3/2 r:1/2'], [`${G}:1/2 ${B}:1/2 ${G}:1/2 ${B}:1/2`]);                                    // 60 ok (ppp; D#3 quarter tied to eighth)
bar(['r:2'], ['g#1+b1:1/2 b1+d#2:1/2 g#1+b1:1/2 b1+d#2:1/2']);                                      // 61 ok (perdendosi)
bar(['r:2'], ['g#1:1 b1:1']);                                                                       // 62 ok
s.tempo(at, 46);
bar(['r:2'], ['g#1:1 b1:3'], 2);                                                                    // 63 ok (fermata on the last bar: last chord held)

s.save(import.meta.url);

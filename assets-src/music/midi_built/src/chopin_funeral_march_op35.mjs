// Chopin, Piano Sonata No. 2 in B-flat minor Op. 35, 3rd movement "Marche funebre" (Lento).
// Source: assets-src/music_scores/chopin_sonata2_op35_BH.pdf (Breitkopf & Haertel, plate C. VIII. 1.), the movement starts
// at the foot of printed page 12 (PDF page 11). Key signature B-flat minor (5 flats), 4/4 (common time).
//
// Layout of the print:   march bars 1-12 | march bars 13-30 (NOT YET TRANSCRIBED) | D-flat trio (24 bars, repeats) |
//                        return of the march, written out in full: bars 1-12 again, then the bars 13-30 material again.
// This file currently contains: march bars 1-12, the whole trio, and the return's bars 1-12 (it reuses march1(), because the
// print of the return is identical to the opening for those bars). See notes/agent_h.md.
//
// Hand assignment: everything printed on the bass staff is on "Left hand" (this includes the stem-up B-flat3 "tolling"
// voice of bars 1-3 and 9-10); everything printed on the treble staff is on "Right hand".
import { Score } from '../../../../tools/music/midi.mjs';

const s = new Score({ title: 'Marche funebre (Piano Sonata No. 2, Op. 35, mvt 3)', composer: 'Frederic Chopin', bpm: 52, timeSig: [4, 4] });
const rh = s.track('Right hand');
const lh = s.track('Left hand');

// Left-hand block chords: octave-and-fifth stacks (no third). 4-note version in bars 1-6 and 9-10,
// 3-note version in bars 7-8 and 11-12.
const A4 = 'bb1+f2+bb2+f3', B4 = 'db2+gb2+db3+gb3';
const A3 = 'bb1+f2+bb2', B3 = 'db2+gb2+db3';
const chords4 = (v) => lh.notes(`${A4}:1 ${B4}:1 ${A4}:1 ${B4}:1 |`, v);
const chords3 = (v) => lh.notes(`${A3}:1 ${B3}:1 ${A3}:1 ${B3}:1 |`, v);

const P = 48, F = 85;

// ======================= MARCH, bars 1-12 (12 bars = 48 beats) =======================
function bars34(t) {                                          // bars 3-4 (also bars 9-10): RH melody enters on beat 4 of bar 3
  lh.at(t); chords4(P);                                       // bar 3
  lh.at(t).notes('bb3:1 bb3:0.75 bb3:0.25 bb3:1 r:1 |', P);
  rh.at(t).notes('r:3 db4:0.75 c4:0.25 |', P);
  lh.at(t + 4); chords4(P);                                   // bar 4
  rh.at(t + 4).notes('c4:0.75 bb3:0.25 bb3:0.75 bb3:0.25 bb3:2 |', P);
}
function bars78(t) {                                          // melody B-flat4. A-flat4  G-flat4. F4 over quarter dyads, decrescendo hairpins
  for (let b = 0; b < 2; b++) {
    const u = t + 4 * b;
    lh.at(u); chords3(P - 4 * b);
    rh.at(u).notes('bb4:0.75@50 ab4:0.25@46 gb4:0.75@44 f4:0.25@42 r:2 |');
    rh.at(u).notes('bb3+db4:1@46 bb3+db4:1@44 bb3+db4:1@40 bb3+db4:1@38 |');
  }
}
function march1(T) {
  // Bars 1-2: introduction, LH alone (p). Top voice: B-flat3 quarter, dotted eighth + sixteenth, half note.
  // Bar 1 beat 2 carries an extra stem-less G-flat4 head on the dotted eighth (read from the scan; doubtful).
  lh.at(T); chords4(P);
  lh.at(T).notes('bb3:1 bb3+gb4:0.75 bb3:0.25 bb3:2 |', P);
  rh.at(T).notes('r:4 |');
  lh.at(T + 4); chords4(P);
  lh.at(T + 4).notes('bb3:1 bb3:0.75 bb3:0.25 bb3:2 |', P);
  rh.at(T + 4).notes('r:4 |');
  bars34(T + 8);                                              // bars 3-4
  // Bars 5-6: the melodic shape a third higher as two-note chords (a slashed grace note before bar 6 beat 1 is omitted).
  lh.at(T + 16); chords4(P);
  rh.at(T + 16).notes('bb3+db4:1 bb3+db4:0.75 db4:0.25 bb3+db4:1 db4+eb4:0.75 c4+eb4:0.25 |', P);
  lh.at(T + 20); chords4(P);
  rh.at(T + 20).notes('c4+eb4:0.75 bb3+db4:0.25 bb3+db4:0.75 bb3+db4:0.25 bb3+db4:2 |', P);
  bars78(T + 24);                                             // bars 7-8
  bars34(T + 32);                                             // bars 9-10 (same as 3-4)
  // Bars 11-12 (f): the bar 7 melody doubled in octaves, LH 3-note chords, pedal once per bar. Beats 3-4 are dense clusters
  // in the print; only the dyad B-flat4+D-flat5 is given there (doubtful).
  for (let b = 0; b < 2; b++) {
    const u = T + 40 + 4 * b;
    lh.at(u); chords3(F);
    rh.at(u).notes('bb5:0.75 ab5:0.25 gb5:0.75 f5:0.25 r:2 |', F);
    rh.at(u).notes('bb4+db5:0.75 ab4:0.25 gb4:0.75 f4:0.25 bb4+db5:1 bb4+db5:1 |', F - 5);
    lh.pedal(u, u + 3.9);
  }
}

// ======================= TRIO in D-flat major (printed with the same 5-flat signature), 4/4 =======================
// LH: rising eighth-note arpeggios, four notes per half bar (slurred, pedal each bar). RH: melody.
const g = (a, b, c, d) => `${a}:0.5 ${b}:0.5 ${c}:0.5 ${d}:0.5`;
function tBar(t, rhStr, lhStr, v, pedal = true) {
  rh.at(t).notes(rhStr + ' |', v + 6);
  lh.at(t).notes(lhStr + ' |', v);
  if (pedal) lh.pedal(t, t + 3.85);
}
const TH = 'f5:2 gb5:0.5 f5:0.5 eb5:0.5 db5:0.5';             // trio bar 1 / 13 / 17 RH: F5 half, G-flat5 F5 E-flat5 D-flat5
const T1L = `${g('db2', 'ab2', 'f3', 'db4')} ${g('db2', 'ab2', 'f3', 'db4')}`;
const T2R = 'c5:1 bb5:1 ab5:2', T2L = `${g('eb2', 'ab2', 'gb3', 'c4')} ${g('eb2', 'ab2', 'gb3', 'c4')}`;
const T3R = 'gb5:2 ab5:0.5 gb5:0.5 f5:0.5 eb5:0.5', T3L = `${g('ab1', 'ab2', 'gb3', 'c4')} ${g('ab1', 'ab2', 'gb3', 'c4')}`;
const T4R = 'db5:1 db6:1 ab5:2';
const T5R = 'f5:2 gb5:0.5 f5:0.5 eb5:0.5 d5:0.5', T5L = `${g('db2', 'ab2', 'f3', 'db4')} ${g('bb1', 'bb2', 'ab3', 'd4')}`;
// bar 6: eighths with a trill on the first E-flat5 (realised as 4 thirty-seconds E-flat5/F5) and a natural on D
const T6R = 'eb5:0.125 f5:0.125 eb5:0.125 f5:0.125 d5:0.5 eb5:0.5 f5:0.5 gb5:0.5 bb4:0.5 f5:0.5 eb5:0.5';
const T6L = `${g('eb2', 'bb2', 'gb3', 'eb4')} ${g('gb2', 'eb3', 'bb3', 'eb4')}`;
// bar 7: grace C5 D-flat5 + D-flat5 half (trill, not realised) + B-flat5 A-flat5 G-flat5 A-flat4; LH G(nat) half-diminished then A-flat
const T7R = 'db5:2 bb5:0.5 ab5:0.5 gb5:0.5 ab4:0.5';
const T7L = `${g('g2', 'f3', 'db4', 'bb4')} ${g('ab2', 'eb3', 'c4', 'ab4')}`;
const T8R = 'eb5:2 db5:1 r:1', T8L = `${g('ab1', 'ab2', 'gb3', 'c4')} ${g('db2', 'ab2', 'f3', 'db4')}`;
const grace7 = (t) => rh.put(t - 0.2, 'c5', 0.1, 30).put(t - 0.1, 'db5', 0.1, 30);   // grace notes before the trilled half note

function trioA(t) {                                           // bars 1-8 (printed with a repeat sign)
  tBar(t, TH, T1L, 35);
  tBar(t + 4, T2R, T2L, 35);
  tBar(t + 8, T3R, T3L, 35);
  tBar(t + 12, T4R, T1L, 35);
  tBar(t + 16, T5R, T5L, 35);
  tBar(t + 20, T6R, T6L, 35);
  grace7(t + 24); tBar(t + 24, T7R, T7L, 35);
  tBar(t + 28, T8R, T8L, 35);
}
function trioBcommon(t) {                                     // bars 9-23 (60 beats): bars 13-16 are new, 17-23 repeat bars 1-7
  tBar(t, 'db5:2 db5:0.5 c5:0.5 bb4:0.5 ab4:0.5', `${g('ab1', 'ab2', 'eb3', 'c4')} ${g('ab1', 'ab2', 'eb3', 'c4')}`, 35);                       // 9
  tBar(t + 4, 'g4:1 f5:1 eb5:2', `${g('bb1', 'bb2', 'eb3', 'db4')} ${g('bb1', 'bb2', 'eb3', 'db4')}`, 38);                                         // 10 (G natural; cresc.)
  tBar(t + 8, 'db5:2 eb5:0.5 db5:0.5 c5:0.5 bb4:0.5', `${g('bb1', 'bb2', 'e3', 'db4')} ${g('bb1', 'bb2', 'e3', 'db4')}`, 42);                       // 11 (E natural)
  tBar(t + 12, 'b4:1 gb5:1 f5:2', `${g('c2', 'c3', 'gb3', 'eb4')} ${g('c2', 'c3', 'eb3', 'eb4')}`, 46);                                              // 12 (B natural)
  tBar(t + 16, TH, T1L, 40);                                                                                                                       // 13
  tBar(t + 20, 'db5:1 c5:1 r:0.5 c5:0.5 db5:0.75 c5:0.25', `${g('eb2', 'eb3', 'bb3', 'gb4')} ${g('f2', 'f3', 'bb3', 'f4')}`, 40);                  // 14 (grace E-flat5 omitted)
  tBar(t + 24, 'c5:1 bb4:1 r:0.5 c5:0.5 db5:0.75 c5:0.25', `${g('gb2', 'eb3', 'bb3', 'eb4')} ${g('gb2', 'gb3', 'bb3', 'e4')}`, 40);                // 15
  tBar(t + 28, 'c5:1 f5:1 gb5:1 ab4:1', `${g('f2', 'c3', 'ab3', 'f4')} ${g('eb2', 'eb3', 'ab3', 'c4+f4')}`, 40);                                   // 16
  tBar(t + 32, TH, T1L, 35);                                                                                                                       // 17 (pp)
  tBar(t + 36, T2R, T2L, 35);                                                                                                                      // 18
  tBar(t + 40, T3R, T3L, 35);                                                                                                                      // 19
  tBar(t + 44, T4R, T1L, 35);                                                                                                                      // 20
  tBar(t + 48, T5R, T5L, 35);                                                                                                                      // 21
  tBar(t + 52, T6R, T6L, 35);                                                                                                                      // 22
  grace7(t + 56); tBar(t + 56, T7R, T7L, 35);                                                                                                      // 23
}
function trio(t) {
  trioA(t); trioA(t + 32);                                    // bars 1-8, repeated
  const u = t + 64;
  trioBcommon(u); tBar(u + 60, T8R, T8L, 35);                 // bars 9-23 + first ending (bar 24)
  trioBcommon(u + 64);                                        // repeat
  const e = u + 124;                                          // second ending (bar 24): LH arpeggio then a quarter chord D-flat3+F3+D-flat4 and a rest
  tBar(e, 'eb5:2 db5:1 r:1', `${g('ab1', 'ab2', 'gb3', 'c4')} db3+f3+db4:1 r:1`, 35);
  return e + 4;
}


// ======================= MARCH, bars 13-28 (f/ff section; 16 bars = 64 beats; the same 8-bar phrase is printed twice) =======================
// The print has 16 bars here (system 1 of printed p.13 = bars 13-16, then 6 + 6 bars), not 18. The phrase of bars 13-20 is
// repeated in bars 21-28 with identical notes (checked by comparing the notehead positions bar by bar). The return of the march
// (p.14) prints the same 16 bars, but its last bar is shortened: two quarter beats, then a half-note chord with a fermata.
// Reading method: 600 dpi bar crops with notehead detection; dense chords are the main risk, uncertain spots are marked UNSURE.
const trill = (a, b, beats) => Array.from({ length: Math.round(beats * 8) }, (_, i) => `${i % 2 ? b : a}:0.125`).join(' ');
function marchB(T, ending) {
  const HV = 85, PP = 48, FF = 100;
  const ped = (t) => lh.pedal(t, t + 3.9);
  // ---- bar 13 (f): quarter chord, then three "dotted eighth + sixteenth" pairs in 3-note chords; LH single notes/chords above a Db bass.
  let t = T;
  rh.at(t).notes('db4+f4+db5:1 f4+db5+f5:0.75 gb4+gb5:0.25 ab4+db5+ab5:0.75 bb4+bb5:0.25 c5+ab5+c6:0.75 db5+db6:0.25 |', HV);   // ok
  lh.at(t).notes('db2:1 db3+ab3+db4:0.75 f4:0.25 db3+ab3+f4:0.75 gb4:0.25 ab3+eb4+ab4:0.75 f4:0.25 |', HV);                       // ok
  ped(t);
  // ---- bar 14: the 8va chord (Ab major: Eb Ab C Eb, sounding an octave above the written pitch) as a half note tied to a dotted
  // quarter = 3.5 beats, sixteenth rest, then a sixteenth chord Gb4 C5 Eb5 Gb5. LH: Ab octave, then the figure in treble clef.
  t = T + 4;
  for (const p of ['eb6', 'ab6', 'c7', 'eb7']) rh.put(t, p, 3.5, HV);                                                          // UNSURE (first chord: five hollow heads, read as the tied chord)
  rh.at(t + 4.75).chord(['gb4', 'c5', 'eb5', 'gb5'], 0.25, HV);                                                                  // UNSURE (top note G5 or A5)
  lh.at(t).notes('ab1+ab2:1 eb4+gb4+c5:0.75 db4+gb4+bb4:0.25 db4+gb4+bb4:0.75 c4+gb4+ab4:0.25 c4+gb4+ab4:0.75 ab3+c4+eb4:0.25 |', HV);   // UNSURE (LH is in treble clef from beat 2)
  ped(t);
  // ---- bar 15 (Bb minor again): same shape as bar 13
  t = T + 8;
  rh.at(t).notes('f4+c5+eb5+f5:1 f4+bb4+db5+f5:0.75 gb4+gb5:0.25 ab4+db5+f5+ab5:0.75 bb4+bb5:0.25 c5+c6:0.75 db5+db6:0.25 |', HV);   // UNSURE (beat 1 inner notes, beat 4 chord)
  lh.at(t).notes('bb1+bb2:1 f3+bb3+db4:1 db2+db3:1 f3+bb3+db4+f4:1 |', HV);                                                       // UNSURE
  ped(t);
  // ---- bar 16: hollow chord (half) with arpeggio sign, beat 2 cross-staff chord, beat 3 F minor chord, beat 4 rest
  t = T + 12;
  rh.at(t).notes('bb4+db5+eb5+gb5+db6:2 ab4+c5+f5+c6:1 r:1 |', HV);                                                              // UNSURE (dense five-note half chord; a grace chord before it is omitted)
  rh.at(t).notes('r:1 db4+gb4:1 r:2 |', HV - 8);
  lh.at(t).notes('f1+f2:1 f3+bb3:1 f3+ab3+c4:1 f3:1 |', HV);                                                                      // UNSURE
  ped(t);
  // ---- bar 17 (f): sparse chords, LH trill on Ab2 with a closing turn (Ab2+Db3), chords share stems across the staves
  t = T + 16;
  rh.at(t).notes('c4+gb4+ab4:1 c4+eb4+ab4:1 db4+ab4:1 r:1 |', HV - 5);                                                           // UNSURE (inner chord notes)
  lh.at(t).notes('gb3:1 ab3:1 db3+f3:1 db3:1 |', HV - 5);                                                                        // UNSURE
  lh.at(t).notes(trill('ab2', 'bb2', 2) + ' r:0.75 ab2+db3:0.25 r:1 |', HV - 15);                                                 // UNSURE (trill and the small notes before it simplified)
  ped(t);
  // ---- bar 18: two chords, then rests in the RH; LH trill on Bb2 and a descending figure into the p bars
  t = T + 20;
  rh.at(t).notes('db4+f4:1 c4+f4:1 r:2 |', HV - 5);                                                                              // UNSURE
  lh.at(t).notes('eb3+ab3:1 eb3+ab3:1 r:2 |', HV - 5);                                                                           // UNSURE
  lh.at(t).notes(trill('bb2', 'c3', 2) + ' bb2:0.5 gb2:0.5 f2:0.5 db2:0.25 ab1:0.25 |', HV - 15);                                 // UNSURE
  ped(t);
  // ---- bars 19-20 (p): LH alone, as in bars 1-2: quarter chords with a Bb3 / Db4 voice above in dotted rhythm
  t = T + 24;
  lh.at(t).notes('bb1+bb2+f3:1 db2+gb2+db3+gb3:1 bb1+f2+bb2+f3:1 db2+gb2+db3+gb3:1 |', PP);                                       // UNSURE (bottom note of beat 1: Ab1 or Bb1)
  lh.at(t).notes('bb3:1 bb3:0.75 bb3:0.25 bb3:1 db4:0.75 c4:0.25 |', PP + 6);                                                    // ok
  t = T + 28;
  lh.put(t - 0.12, 'db4', 0.12, PP);                                                                                              // slashed grace note before the bar
  lh.at(t).notes('bb1+f2+bb2+f3:1 db2+gb2+db3+gb3:1 bb1+f2+bb2+f3:1 ab1+bb2+f3+ab3:0.75 ab1+ab2+gb3:0.25 |', PP);               // UNSURE (last two chords: Bb minor 7 then Ab7, crescendo to ff)
  lh.at(t).notes('c4:0.75 bb3:0.25 bb3:0.75 bb3:0.25 bb3:1 r:1 |', PP + 6);
  rh.at(t).notes('r:3 db4:0.75 c4+eb4:0.25 |', FF);                                                                              // UNSURE
  // ---- bars 21-24: bars 13-16 again (ff)
  rh.at(T + 32).notes('db4+f4+db5:1 f4+db5+f5:0.75 gb4+gb5:0.25 ab4+db5+ab5:0.75 bb4+bb5:0.25 c5+ab5+c6:0.75 db5+db6:0.25 |', FF);
  lh.at(T + 32).notes('db2+f3:1 db3+ab3+db4:0.75 f4:0.25 db3+ab3+f4:0.75 gb4:0.25 ab3+eb4+ab4:0.75 f4:0.25 |', FF);
  ped(T + 32);
  t = T + 36;
  for (const p of ['eb6', 'ab6', 'c7', 'eb7']) rh.put(t, p, 3.5, FF);
  rh.at(t + 4.75).chord(['gb4', 'c5', 'eb5', 'gb5'], 0.25, FF);
  lh.at(t).notes('ab1+ab2:1 eb4+gb4+c5:0.75 db4+gb4+bb4:0.25 db4+gb4+bb4:0.75 c4+gb4+ab4:0.25 c4+gb4+ab4:0.75 ab3+c4+eb4:0.25 |', FF);
  ped(t);
  t = T + 40;
  rh.at(t).notes('f4+c5+eb5+f5:1 f4+bb4+db5+f5:0.75 gb4+gb5:0.25 ab4+db5+f5+ab5:0.75 bb4+bb5:0.25 c5+c6:0.75 db5+db6:0.25 |', FF);
  lh.at(t).notes('bb1+bb2:1 f3+bb3+db4:1 db2+db3:1 f3+bb3+db4+f4:1 |', FF);
  ped(t);
  t = T + 44;
  rh.at(t).notes('bb4+db5+eb5+gb5+db6:2 ab4+c5+f5+c6:1 r:1 |', FF);
  rh.at(t).notes('r:1 db4+gb4:1 r:2 |', FF - 8);
  lh.at(t).notes('f1+f2:1 f3+bb3:1 f3+ab3+c4:1 f3:1 |', FF);
  ped(t);
  // ---- bars 25-26 (sempre f): bars 17-18 again
  t = T + 48;
  rh.at(t).notes('c4+gb4+ab4:1 c4+eb4+ab4:1 db4+ab4:1 r:1 |', HV - 5);
  lh.at(t).notes('gb3:1 ab3:1 db3+f3:1 db3:1 |', HV - 5);
  lh.at(t).notes(trill('ab2', 'bb2', 2) + ' r:0.75 ab2+db3:0.25 r:1 |', HV - 15);
  ped(t);
  t = T + 52;
  rh.at(t).notes('db4+f4:1 c4+f4:1 r:2 |', HV - 5);
  lh.at(t).notes('eb3+ab3:1 eb3+ab3:1 r:2 |', HV - 5);
  lh.at(t).notes(trill('bb2', 'c3', 2) + ' bb2:0.5 gb2:0.5 f2:0.5 db2:0.25 ab1:0.25 |', HV - 15);
  ped(t);
  // ---- bars 27-28 (p): bars 19-20 again; the first statement ends on an Ab octave (dominant of the trio's D-flat),
  // the return ends with two quarter beats and the fermata half-note chord.
  t = T + 56;
  lh.at(t).notes('bb1+bb2+f3:1 db2+gb2+db3+gb3:1 bb1+f2+bb2+f3:1 db2+gb2+db3+gb3:1 |', PP);
  lh.at(t).notes('bb3:1 bb3:0.75 bb3:0.25 bb3:1 db4:0.75 c4:0.25 |', PP + 6);
  t = T + 60;
  lh.put(t - 0.12, 'db4', 0.12, PP);
  if (!ending) {
    lh.at(t).notes('bb1+f2+bb2+f3:1 db2+gb2+db3+gb3:1 bb1+f2+bb2+f3:1 ab1+ab2:1 |', PP);                                         // UNSURE (beat 4 chord)
    lh.at(t).notes('c4:0.75 bb3:0.25 bb3:0.75 bb3:0.25 bb3:1 r:1 |', PP + 6);
    return T + 64;
  }
  lh.at(t).notes('bb1+f2+bb2+f3:1 db2+gb2+db3+gb3:1 r:2 |', PP);
  lh.at(t).notes('c4:0.75 bb3:0.25 bb3:0.75 bb3:0.25 r:2 |', PP + 6);
  for (const p of ['bb1', 'f2', 'bb2', 'db3', 'f3', 'bb3']) lh.put(t + 2, p, 4.5, PP + 10);                                      // UNSURE (final chord notes); fermata: held for 4.5 beats
  return T + 64;
}

// ======================= assembly =======================
march1(0);                                                   // march bars 1-12
marchB(48, false);                                           // march bars 13-28 (beats 48-111)
const trioStart = 112;
const afterTrio = trio(trioStart);
march1(afterTrio);                                           // return of the march: bars 1-12, written out identically in the print
marchB(afterTrio + 48, true);                                // return of bars 13-28, ending on the fermata chord

s.save(import.meta.url);

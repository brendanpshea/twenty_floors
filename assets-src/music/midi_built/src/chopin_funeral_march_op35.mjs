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

// ======================= assembly =======================
march1(0);                                                   // march bars 1-12
// march bars 13-30: not yet transcribed (would start at beat 48)
const trioStart = 48;
const afterTrio = trio(trioStart);
march1(afterTrio);                                           // return of the march: bars 1-12, written out identically in the print
// return of bars 13-30: not yet transcribed

s.save(import.meta.url);

// Franz Liszt, Mephisto Waltz No. 1 (Der Tanz in der Dorfschenke), S.514, piano solo.
// PARTIAL: bars 1-14 transcribed so far (printed bar 1 = first bar of the piece; bars numbered sequentially
// by this file, not by the printed rehearsal digits 1-4, which repeat per group).
// Source: C:\Github\twenty_floors\assets-src\music_scores\liszt_mephisto1.pdf, PDF page 3 (d'Albert ed., Bote & Bock).
// Key signature A major (F# C# G#), 3/8 throughout so far. Tempo: "Allegro vivace (quasi presto)", no metronome
// mark printed; 132 bpm (quarter) is an estimate, UNSURE.
// Conventions: bare letters are naturals; flats/sharps from the key signature are written explicitly.
// Grace notes: 0.125 beat taken from the following note.
// Many chord members and the grace-note pitches below are read at low resolution: marked UNSURE in comments.
import { Score } from '../../../../tools/music/midi.mjs';

// Bass pattern in bars 2-5: E2 repeated eighths (staccato), grace note before the first E on bars 2, 4, 5.
// Bars 6-9: E2+B2 chords on eighths (UNSURE: upper chord member read as B2).
// Bars 10-13: treble staff switches to bass clef at the end of bar 9 (bass clef from bar 10 to 13);
//             the top staff in bar 10-13 is read as F#3 (bass clef) and F#3+C#4 chords (UNSURE on grace pitches).
// Bar 14: treble clef returns in the top staff; A4+C#4 chords (UNSURE).

const BARS = {
  1:  { rh: 'r:1.5',                                    lh: 'r:1.5' },
  2:  { rh: 'r:1.5',                                    lh: 'g#2:0.125 e2:0.375 e2:0.5 e2:0.5' },        // mf (printed in bass, bar 2)
  3:  { rh: 'r:1.5',                                    lh: 'e2:0.5 e2:0.5 e2:0.5' },
  4:  { rh: 'r:1.5',                                    lh: 'g#2:0.125 e2:0.375 e2:0.5 e2:0.5' },
  5:  { rh: 'r:1.5',                                    lh: 'g#2:0.125 e2:0.375 e2:0.5 e2:0.5' },
  6:  { rh: 'r:1.5',                                    lh: 'g#2:0.125 e2+b2:0.375 e2+b2:0.5 e2+b2:0.5' },  // UNSURE chord
  7:  { rh: 'r:1.5',                                    lh: 'e2+b2:0.5 e2+b2:0.5 e2+b2:0.5' },              // UNSURE chord
  8:  { rh: 'r:1.5',                                    lh: 'g#2:0.125 e2+b2:0.375 e2+b2:0.5 e2+b2:0.5' },  // UNSURE chord
  9:  { rh: 'r:1.5',                                    lh: 'g#2:0.125 e2+b2:0.375 e2+b2:0.5 e2+b2:0.5' },  // UNSURE chord; bass clef sign at end of bar in top staff
  // bar 10: top staff now bass clef
  10: { rh: 'e3:0.125 f#3:0.375 f#3:0.5 f#3:0.5',       lh: 'e2+b2:0.5 e2+b2:0.5 e2+b2:0.5' },               // UNSURE grace pitch and bass chords
  11: { rh: 'f#3:0.5 f#3:0.5 f#3:0.5',                  lh: 'e2+b2:0.5 e2+b2:0.5 e2+b2:0.5' },               // UNSURE bass chords
  12: { rh: 'f#3:0.125 f#3+c#4:0.375 f#3+c#4:0.5 f#3+c#4:0.5', lh: 'e2+b2:0.5 e2+b2:0.5 e2+b2:0.5' },        // UNSURE grace and chords
  13: { rh: 'f#3+c#4:0.5 f#3+c#4:0.5 f#3+c#4:0.5',    lh: 'e2+b2:0.5 e2+b2:0.5 e2+b2:0.5' },               // UNSURE
  // bar 14: top staff now treble clef
  14: { rh: 'b3:0.125 a4+c#5:0.375 a4+c#5:0.5 a4+c#5:0.5', lh: 'a2+c#3+e3:0.5 a2+c#3+e3:0.5 a2+c#3+e3:0.5' }, // UNSURE throughout
};

const ORDER = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
const VEL = { 2: 70 };  // mf at bar 2
const vel = (n) => (VEL[n] ?? 64);

const s = new Score({ title: 'Mephisto Waltz No. 1', composer: 'Franz Liszt', bpm: 132, timeSig: [3, 8] });
const rh = s.track('Right hand');
const lh = s.track('Left hand');
rh.at(0); lh.at(0);

for (const n of ORDER) {
  const b = BARS[n];
  rh.notes(`${b.rh} |`, vel(n));
  lh.notes(`${b.lh} |`, vel(n) - 6);
}
// Sustain: pedal down at bar 2 (printed Ped.), released at end of bar 7 (printed *), down again at bar 8. UNSURE.
lh.pedal(1.5, 10.5);  // bar 2 to end of bar 7 (UNSURE)
lh.pedal(10.5, 21);  // bar 8 to end of bar 14 (UNSURE)
s.save(import.meta.url);

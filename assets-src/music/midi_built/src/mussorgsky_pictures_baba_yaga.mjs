// Modest Mussorgsky, Pictures at an Exhibition (piano, original), No. 9 "The Hut on Fowl's Legs (Baba Yaga)".
// PARTIAL: first Allegro molto system only (PDF page 28, 2/4, no key signature shown). Bars below are local (1 = first Allegro bar).
// Source: assets-src/music_scores/commons_Mussorgsky_Pictures_Exhibition_Piano_Score.pdf, PDF page 28 (printed p. 27).
// The scan is low resolution at this zoom: pitches are best readings marked UNSURE; bass chords are approximate.
// Not transcribed yet: the second and later Allegro systems on PDF page 28, and PDF pages 29-30.
import { Score } from '../../../../tools/music/midi.mjs';

const BARS = [
  // 1  f: treble quarter on beat 1 (UNSURE pitch, ledger area), rest on beat 2; bass chord on beat 1, rest on beat 2
  { rh: 'g3:1 r:1',                              lh: 'c2+g2+c3:1 r:1',                          v: 85 }, // UNSURE
  // 2  whole-bar rest (both hands)
  { rh: 'r:2',                                  lh: 'r:2',                                     v: 70 },
  // 3  two quarter notes in each hand (UNSURE pitches)
  { rh: 'g3:1 g3:1',                            lh: 'c2+g2:1 c2+g2:1',                         v: 70 }, // UNSURE
  // 4  whole-bar rest (both hands)
  { rh: 'r:2',                                  lh: 'r:2',                                     v: 70 },
  // 5  two quarter notes in the treble, two bass chords (UNSURE)
  { rh: 'g3:1 g3:1',                            lh: 'c2+g2:1 c2+g2:1',                         v: 70 }, // UNSURE
  // 6  sf: four eighths beamed in the treble (second eighth flat-marked; UNSURE), bass chords with ledger notes (UNSURE)
  { rh: 'g3:0.5 gb3:0.5 g3:0.5 e4:0.5',         lh: 'g1+g2:0.5 g2:0.5 g2:0.5 d3:0.5',          v: 85 }, // UNSURE
  // 7  two quarter chords (UNSURE)
  { rh: 'g3:1 g3:1',                            lh: 'g1+g2:1 g1+g2:1',                         v: 75 }, // UNSURE
];

const s = new Score({ title: "Pictures at an Exhibition: The Hut on Fowl's Legs (partial)", composer: 'Modest Mussorgsky', bpm: 120, timeSig: [2, 4] });
const rh = s.track('Right hand');
const lh = s.track('Left hand');
rh.at(0);
lh.at(0);

for (const b of BARS) {
  rh.notes(`${b.rh} |`, b.v);
  lh.notes(`${b.lh} |`, b.v - 8);
}

s.save(import.meta.url);

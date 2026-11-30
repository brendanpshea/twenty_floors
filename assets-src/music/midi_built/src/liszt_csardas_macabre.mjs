// Franz Liszt, Csardas macabre S.224 (1881 version), "Allegro", 2/4, key signature one flat (Bb), D minor.
// Transcribed bar by bar from the printed score: assets-src/music_scores/liszt_csardas_macabre.pdf, PDF page 1 (bars 1-3 so far).
// PARTIAL: bars 1-3 only. Bars 4 onward (rest of page 1 and pages 2-12) are NOT transcribed yet; see the notes file.
// Both staves are printed in bass clef on page 1 (upper staff = right hand, lower = left hand); pitches are written as
// printed in that clef. Pitch convention: a bare letter is a natural as printed; accidentals carry to the end of the bar.
// No metronome mark is printed on page 1; 120 is a placeholder (UNSURE).
// Dynamics: p at bar 1 (48). Bar 1 both staves: half-note chords. Bar 2: half-note chords with naturals printed.
// Bar 3: dotted quarter then eighth, same pitch pair; the eighth's pitches are carried from the sharps (UNSURE: the eighth-note
// heads are small at this print resolution).
import { Score } from '../../../../tools/music/midi.mjs';

const s = new Score({ title: 'Csardas macabre', composer: 'Franz Liszt', bpm: 120, timeSig: [2, 4], keySig: 'Bb' });
const rh = s.track('Right hand');
const lh = s.track('Left hand');
rh.at(0);
lh.at(0);

// Bar 1 (p): F#3+C#4 half note.
rh.notes('f#3+c#4:2 |', 48);
lh.notes('f#2+c#3:2 |', 42);

// Bar 2: C4+F3 half note, both naturals printed.
rh.notes('c4+f3:2 |', 48);
lh.notes('c3+f2:2 |', 42);

// Bar 3 (UNSURE in the eighth-note pitches): C#4+F#3 dotted quarter, eighth on the same pair.
rh.notes('c#4+f#3:1.5 c#4+f#3:0.5 |', 48);
lh.notes('c#3+f#2:1.5 c#3+f#2:0.5 |', 42);

s.save(import.meta.url);

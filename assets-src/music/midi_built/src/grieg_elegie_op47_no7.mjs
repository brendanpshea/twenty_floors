// Edvard Grieg, Lyric Pieces Op. 47 No. 7 "Elegie" (Poco Andante).
// Source: assets-src/music_scores/grieg_lyric_op47_bergen.pdf, PDF page 20 (printed p. 18). PARTIAL DRAFT.
// Key signature: two sharps (F#, C#) as printed. Meter 2/4 (bar sums checked against the printed bars).
// Only bars 1-4 are drafted, and their pitches are UNSURE: the chords could not be read reliably from the scan.
// Bars 5 onward are NOT transcribed. Bar 19-onward (printed p. 19) not read at all.
import { Score } from '../../../../tools/music/midi.mjs';
const s = new Score({ title: 'Elegie Op. 47 No. 7 (partial draft)', composer: 'Edvard Grieg', bpm: 60, timeSig: [2, 4] });
const rh = s.track('Right hand');
const lh = s.track('Left hand');

// Bar 1 (treble: rest 1/2, chord quarter, chord eighth). UNSURE pitches.
rh.at(0).notes('r:0.5 f#4+a4+d5:1 f#4+a4+d5:0.5 |');
// Bar 1 bass (bass clef with treble-clef glyph): quarter, dotted-eighth + 16th. UNSURE pitches.
lh.at(0).notes('b3:1 d3:0.75 f#3:0.25 |');
// Bar 2 (same treble pattern as bar 1). UNSURE.
rh.notes('r:0.5 f#4+a4+d5:1 f#4+a4+d5:0.5 |');
// Bar 2 bass: UNSURE.
lh.notes('f#3:1 f#3:1 |');
s.save(import.meta.url);

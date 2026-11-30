// J. S. Bach, Goldberg Variations BWV 988, Aria (3/4, G major, key signature F#).
// Source: assets-src/music_scores/commons_Goldberg_Variations_complete_score.pdf, PDF page 2 (bars 1-16) and page 3 (bars 17-32).
// Read from 400 dpi strips, halved and enlarged. Status: PARTIAL, bars 1-4 transcribed (of 32).
// Right hand: bars 1-4 read clearly (32nd-note figures in bar 4 read at 2x zoom). Mordent = main, upper neighbour, main.
//   Trill = four 32nd notes alternating with the upper note, then the main note.
// Left hand (lower bass voice) and inner voice (third track): UNSURE throughout bars 1-4, the two-voice bass is hard to resolve at this scan size.
// Grace notes: 0.125 beat taken from the following note.
// Tempo: no tempo mark printed on the Aria; 60 bpm placeholder. Dynamics: none printed in bars 1-4; velocity 64-70.
import { Score } from '../../../../tools/music/midi.mjs';

const s = new Score({ title: 'Goldberg Variations BWV 988: Aria (partial, bars 1-4)', composer: 'J. S. Bach', bpm: 60, timeSig: [3, 4] });
const rh = s.track('Right hand');
const lh = s.track('Left hand');
const lh2 = s.track('Left hand 2');

// Bar 1: G5 q, G5 q, A5 dotted eighth with mordent (a5 b5 a5 then a5), B5 sixteenth.
rh.at(0).notes('g5:1 g5:1 a5:0.125 b5:0.125 a5:0.125 a5:0.375 b5:0.25 |', 70);
// Bar 2: A5 eighth, grace G5 + F#5 eighth, grace E5 + D5 half.
rh.notes('a5:0.5 g5:0.125 f#5:0.375 e5:0.125 d5:1.875 |', 70);
// Bar 3: G4 q with mordent, G4 dotted q with trill, F#4 16th, G4 16th.
rh.notes('g4:0.125 a4:0.125 g4:0.125 g4:0.625 g4:0.125 a4:0.125 g4:0.125 a4:0.125 g4:1.0 f#4:0.25 g4:0.25 |', 64);
// Bar 4: 32nd A4 G4 16th F#4, 32nd G4 F#4 16th E4; grace E4 + D4 half.
rh.notes('a4:0.125 g4:0.125 f#4:0.25 g4:0.125 f#4:0.125 e4:0.25 e4:0.125 d4:1.875 |', 64);

// Left hand (lower voice), UNSURE: bar 1 G3 dotted half, bar 2 F3 dotted half, bar 3 E3 dotted half, bar 4 D3 half then D3/C3 eighths.
lh.at(0).notes('g3:3 | f3:3 | e3:3 | d3:2 d3:0.5 c3:0.5 |', 56);
// Inner voice (third track), UNSURE: rests and single notes read at the limit of the scan.
lh2.at(0).notes('r:1 b3:1 d4:1 | r:1 b3:2 | r:1 g3:1 c#4:1 | r:1 f3:1 a3:1 |', 50);

s.save(import.meta.url);

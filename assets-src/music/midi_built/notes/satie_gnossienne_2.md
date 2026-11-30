# Satie, Gnossienne No. 2 (OMR correction), COMPLETE

Score: assets-src/music_scores/commons_Gnossiennes_1-6.pdf, pages 4-5 (title on p.4; final double bar with fermata and pp at the end of p.5; No. 3 starts on p.6, so p.6 is not used).
Bars in piece: 32 (no repeats). Bars verified (// ok): 1-32. Bars UNSURE: none.
Source: assets-src/music/midi_built/src/satie_gnossienne_2.mjs (rewritten; 4/4, bpm 66, p at bar 1, pp at bar 32, bass whole-note pedal per bar).

Corrections made to the older bars 1-12 (re-checked against zoomed strips):
- Rhythm: 8th+quarter triplet bracket = 1 beat, tied to a dotted quarter, so bars 3, 7, 10 sum to 4 beats (the old file read 3.5 beats and flagged UNSURE). Bar 12 (and 20, 26) = 1/3 + 10/3 + 1/3.
- Accidentals carry: later A/B in bars 2, 6, 9, 11 are Ab/Bb (flat printed earlier in the bar).
- Left-hand chords re-read: bar 3/10/12 = G3 B3 E4 (not G3 C4 E4); bars 4, 7-11 as in the OMR draft (F3 A3 C4 / G3 B3 E4; F3 Ab3 D4; E3 G3 B3 in bar 8); bar 1/2/5/6 half chord = A3 C4 F4.
- Bass notes: bar 3 = E2 (not G2); bars 7-9, 11 = D2.
Bars 13-32: OMR pitches checked against zoomed strips; fixes: bars 13-14 A4 tied 7 beats, tied triplet notes merged, carried accidentals (d#5, c#5, bb4/ab4), bass pedals (A2, F#2, F2, D2, C3, E2), triplet values.
midi.mjs: 3 tracks, 372 notes, range 38-80, 127.9 beats, tempo 66.
Not done: hairpins not modelled; sustain pedal modelled as sustained bass note only.

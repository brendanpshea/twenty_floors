# Bach, Goldberg Variations BWV 988: Aria

- Title: Aria (Goldberg Variations BWV 988), J. S. Bach, 3/4, G major (key signature F#), 60 bpm (quarter; no tempo mark printed).
- Score: assets-src/music_scores/commons_Goldberg_Variations_complete_score.pdf (CC0, vector), PDF pages 2 (bars 1-16) and 3 (bars 17-32).
- Bars in the piece: 32, both halves repeated (playing order 1-16, 1-16, 17-32, 17-32 = 64 bars, 192 beats).
- Bars verified ("// ok"): all 32, both hands, each re-read against 480-650 dpi crops of the vector PDF.
- Bars UNSURE: none.
- Main corrections to the earlier partial file: the left hand's third voice (d4/e4/c#4/a3 on beat 3 in bars 1-4, 9, 13, 14); ties across bars (9-10 g3, 15-16 g4, 23-24 a4, 25-26 a3, 26-27 g3, 29-30 g4); 32nd figures and grace notes in bars 13, 14, 16, 18, 19, 24; d#5 in bars 20, 22, 23; f natural in bars 5 and 30; shared-notehead voices (bars 24, 27-30); ornaments.
- Ornaments: slashed mordent = main, lower neighbour, main; plain short zigzag = main, upper neighbour, main; "tr" = four 32nds, upper first; turn (bar 6, last f#5) = upper, main, lower, main. Grace notes take 0.125 beat from the following note. The arpeggio sign in bar 11 is played as a plain chord.
- Not marked in the score: tempo, dynamics, pedal (velocity RH 66, LH 56). The fermata over the final repeat bar is not held.
- Not finished: nothing.
- Build: node assets-src/music/midi_built/src/bach_goldberg_aria.mjs, then node tools/music/midi.mjs assets-src/music/midi_built/bach_goldberg_aria.mid gives:
  bach_goldberg_aria.mid: 3 tracks [Goldberg Variations BWV 988: Aria, Right hand, Left hand], 930 notes, range 38-83, 192.0 beats, tempos 60

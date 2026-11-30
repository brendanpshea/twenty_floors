# Bach, Goldberg Variations BWV 988: Aria (partial)

- Title: Aria (Goldberg Variations BWV 988), J. S. Bach, 3/4, G major (key signature F#), 60 bpm placeholder (no tempo mark printed).
- Score: assets-src/music_scores/commons_Goldberg_Variations_complete_score.pdf (CC0, vector), PDF pages 2 (bars 1-16) and 3 (bars 17-32).
- Bars in the piece: 32, both halves repeated (written out as 1-16, 1-16, 17-32, 17-32 in the playing order).
- Bars verified ("// ok"): right hand of bars 1-4 only. Bar 4 left hand is still UNSURE.
- Bars UNSURE: 5-32 (all). Right hand transcribed from 350 dpi strips but not checked bar by bar; left hand is the OMR draft, not corrected.
- Not finished: bar-by-bar verification of bars 5-32 (both hands), left-hand voicing throughout, ornaments (mordents and trills are not expanded into 32nds yet, except the bar 1 mordent), dynamics, the ties and grace notes in bars 5-32.
- Build: node assets-src/music/midi_built/src/bach_goldberg_aria.mjs, then node tools/music/midi.mjs assets-src/music/midi_built/bach_goldberg_aria.mid gives:
  bach_goldberg_aria.mid: 3 tracks [Goldberg Variations BWV 988: Aria, Right hand, Left hand], 860 notes, range 38-83, 191.9 beats, tempos 60
- Note: the scratch venv had no PyMuPDF (fitz); installed pymupdf 2.2 and ran strips.py through a shim that maps fitz to pymupdf.

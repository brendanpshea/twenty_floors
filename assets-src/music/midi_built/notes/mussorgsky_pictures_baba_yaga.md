# Mussorgsky, Pictures at an Exhibition: The Hut on Fowl's Legs (Baba Yaga)

Score: commons_Mussorgsky_Pictures_Exhibition_Piano_Score.pdf (public domain), PDF pages 28-30 (printed p. 27 onward).
Draft: assets-src/music/midi_built/omr/mussorgsky_pictures_baba_yaga.mjs (62 bars, built from p28.mxl + p29.mxl; p30 has no OMR result).
Working copy: assets-src/music/midi_built/src/mussorgsky_pictures_baba_yaga.mjs (builds, but is UNCORRECTED).

Status: NOT FINISHED.
- Bars in the piece: not determined. The draft has 62 bars; most "// CHECK" bars do not add up.
- Bars verified ("// ok"): 0.
- Bars UNSURE: not yet listed; no bars were corrected.
- Piece boundary unresolved: PDF page 28 (printed 27) carries earlier material (m.d. marks, "non legato ten.Ped", 4/4 bars with sustained chords). The "Allegro molto" heading with 2/4 meter appears partway down page 28, which is the likely start of the piece. Draft bars 1-27 probably belong to the preceding movement and need deleting, but this was not confirmed.
- Tempo marking, meter changes, dynamics and pedal are not yet set (bpm 120 is a placeholder).
- Page 30 has no OMR result and was not transcribed.
- Strips rendered at 350 dpi: assets were rendered with the system Python (pymupdf); the venv lacks fitz.

Next steps: confirm the start bar from the printed "Allegro molto", re-transcribe pages 28-30 system by system, set the tempo and meter, then run node on the src file and tools/music/midi.mjs on the .mid output.

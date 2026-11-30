# agent_h: Chopin, Piano Sonata No. 2 Op. 35, mvt 3 "Marche funebre"

Source: assets-src/music_scores/chopin_sonata2_op35_BH.pdf (B&H plate C. VIII. 1.), PDF pages 11-13 (printed pp. 12-14).
Output: assets-src/music/midi_built/src/chopin_funeral_march_op35.mjs -> chopin_funeral_march_op35.mid (288 beats = 72 bars of 4/4, 52 bpm; overwrote an older file of that name).
Reading method: 400 dpi renders of the scan, cropped per bar with a labelled staff-step grid (own script; I tried tools/music/strips.py but my crops were already at higher zoom with a pitch grid, so I kept them). No OMR, nothing from memory.

## Print structure
march bars 1-12 | march bars 13-30 (the dense f/ff section, 3 systems at top of printed p.13) | trio in D-flat (printed p.13, |: bars 1-8 :| |: bars 9-23, 1st ending bar 24 :| 2nd ending bar 24) | return of the march, written out in full on printed p.14 (bars 1-12 again, then the 13-30 material again with a different last bars: ends on a fermata chord).

## DONE in the file
1. March bars 1-12 (beats 0-47). Details as before: bars 1-4, 9-10 high confidence; 5-8 medium; 11-12 low (dense chords on beats 3-4 simplified to a dyad; slashed grace notes before bars 6 and 7 omitted).
2. The whole trio, 24 bars, with both repeats played out (beats 48-239): A (bars 1-8) twice; B (bars 9-23) + 1st ending bar 24, then B again + 2nd ending bar 24 (E-flat5 half, D-flat5 quarter, rest; LH arpeggio then quarter chord D-flat3+F3+D-flat4, rest). Eighth-note LH arpeggios, 4 notes per half bar; pedal once per bar; pp 35, crescendo through bars 10-12, bars 13-16 a little louder, pp again at bar 17.
   Confidence: RH melody and LH arpeggios of bars 1-4, 8, 17-21 high (identical figures, checked at 3x zoom). Bars 5-7, 9-16 medium: single accidentals (G, E, D, B naturals) are read from the natural signs in the print; LH top notes sitting on ledger lines are the main risk (a step either way). Bar 7 is the weakest: the print has grace notes and a trill on the half note (written as a plain D-flat5; only two grace notes C5 D-flat5 added), and the last eighth of the RH group (A-flat4) and the LH group (G natural, F3, D-flat4, B-flat4 | A-flat2, E-flat3, C4, A-flat4) are partly guessed from cross-staff stems. Bar 6 trill is realised as four 32nds E-flat5/F5. Bar 3, 19 half note is G-flat5 (head sits above the top line; bars 1, 5, 13, 17 F5). Bar 14-15 grace notes omitted.
   Bars 19-23 were compared with bars 3-7 only at overview level (same figures) and not re-read note by note.
3. Return of the march, bars 1-12 (beats 240-287): the print is identical to the opening (checked by the overview of both systems), so the same march1() function is called again.

## NOT done
- March bars 13-30 (first statement, and the same material in the return, including the fermata ending). The texture is three-voice RH chords over arpeggios with grace notes, trills and clef changes; at the zoom needed each bar takes several views and I could not get reliable pitches in the effort available. Rather than invent them, these bars are omitted, so the MIDI jumps from march bar 12 to the trio, and ends after the return's bar 12.
- Not transcribed: the final bars of the return (last chord with fermata).

## Session 2 (OMR correction attempt, bars 13-30)
- OMR draft built: assets-src/music/midi_built/omr/chopin_funeral_march_op35_omr.mjs (from p11.mvt2.mxl, p12.mxl, p13.mxl). Quality is poor: 82 bars, most bars have voices that do not add up, bar numbering starts at the wrong place (draft bar 1 is the movement start, draft bars 13-30 do not line up with the march's bars 13-30 by content), and many chords are mis-spelt. It was not used as a source for the notes.
- Score: march bars 13-30 are the first system at the top of PDF page 12 (printed p.13, the f/ff section with grace notes and trills), continuing onto the following systems. The page number "13" printed at top right is NOT a bar number.
- Not inserted: no bars 13-30 were added to src/chopin_funeral_march_op35.mjs. The dense three-layer chords, grace notes and trills of this section could not be read to a verified standard at the zoom available, so nothing was written with a "// ok" mark. The src file is unchanged from session 1.
- Remaining work: transcribe march bars 13-30 bar by bar from high-zoom slices of PDF page 12 (system 1 first; the slice renders were at 600 dpi, 4 horizontal slices per system), then insert before the trio (beat 48) and in the return (after the return's bar 12, beat 288), ending with the fermata chord.

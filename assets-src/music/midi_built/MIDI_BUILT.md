# Hand-built MIDI from public-domain scores (30 Nov 2026)

Our own encodings of public-domain compositions, transcribed bar by bar from score
scans by cheap sub-agents (Claude Haiku; the Funeral March by Claude Sonnet) using
tools/music/midi.mjs (bar-checked note lists -> MIDI) and tools/music/strips.py
(zoomed page strips). No existing MIDI, LilyPond, MusicXML or MuseScore encoding was
consulted. Each piece's source script is in src/; the agents' working notes (with
per-bar doubts) are in notes/. Rebuild a piece with `node src/<name>.mjs` from the
repository root of this branch.

Rows marked COMPLETE are finished pieces.
> Work in progress: omr/ holds raw Audiveris drafts, and any src/ or .mid file NOT listed in the table below is an unfinished correction still being worked on. Only trust the rows in the table.
 The rest are PARTIAL and only useful as a
starting point for a later pass.

| file | piece | score used | done | confidence |
|---|---|---|---|---|
| satie_gnossienne_1 | Satie, Gnossienne No. 1 | Wikimedia Commons "Gnossiennes 1-6.pdf" (CC BY 3.0, Pierre Gouin / Les Editions Outremontaises: credit them) | COMPLETE, 48 bars, repeats written out | high; the coordinator checked bars 1-9 against the page and fixed one key-signature slip (bass B-flat). Open question: the print has a repeat start at bar 28 with no end sign; played once |
| satie_gnossienne_3 | Satie, Gnossienne No. 3 | same Commons PDF as No. 1 (CC BY 3.0, Pierre Gouin) | COMPLETE, 54 bars (Audiveris OMR draft corrected by a Sonnet agent) | high; coordinator spot-checked bars 6-11 against the page |
| chopin_prelude_op28_no2 | Chopin, Prelude Op. 28 No. 2 in A minor | 1839 edition, Jagiellonian Digital Library via Internet Archive jbc.bj.uj.edu.pl.NDIGMUZ094783 (public domain), PDF p.3 | COMPLETE, 23 bars | high (every bar checked; OMR draft heavily corrected) |
| chopin_prelude_op28_no22 | Chopin, Prelude Op. 28 No. 22 in G minor | same 1839 edition, PDF p.32 | COMPLETE, 42 bars incl. upbeat (read by hand, OMR failed) | medium-high: UNSURE bars 9, 17, 20, 21, 28, 40-42 (flat/natural readings, final chord); tempo 150 chosen |
| chopin_prelude_op28_no9 | Chopin, Prelude Op. 28 No. 9 in E major | same 1839 edition, PDF p.11 | all 12 bars present | bars 1-6 high; bars 7-12 UNSURE (partly follow the OMR draft and bar 1; final chord simplified): check before use |
| chopin_funeral_march_op35 | Chopin, Sonata No. 2 Op. 35, III. Marche funebre | Breitkopf & Hartel scan, Internet Archive imslp-sonata-no2-op35-chopin-frdric (public domain) | WHOLE MOVEMENT in order: march 1-12, middle section 13-28 (an 8-bar phrase printed twice), D-flat trio with repeats, return of 1-28 ending on the fermata chord | bars 1-10 and the trio mostly high; bars 11-12 low; the middle section 13-28 is mostly UNSURE (dense five-note chords, LH trills simplified, a grace chord omitted) in both statements: listen before using that passage |
| satie_gnossienne_2 | Satie, Gnossienne No. 2 | same Commons PDF as No. 1 (CC BY 3.0, Pierre Gouin) | COMPLETE, 32 bars (OMR draft corrected by a Sonnet agent, which also fixed errors in the earlier hand-made bars 1-12) | high (agent: every bar checked, none unsure) |
| mussorgsky_pictures_great_gate | Mussorgsky, Pictures: The Great Gate of Kiev | Wikimedia Commons "Mussorgsky Pictures Exhibition Piano Score.pdf" (public domain) pp. 31-35 | PARTIAL: bars 1-113 (pp. 31-33 and the first bars of p.34); MISSING the "Meno mosso, sempre maestoso" section and the finale (rest of p.34 and p.35) | p.31 mostly verified; p.32 good with UNSURE LH chords (64-78) and bars 81-84; p.33 (bars 85-110) COARSE: rhythm and bass read, chord notes approximated from the repeating shape: do not use as a transcription |
| liszt_mephisto_waltz_1 | Liszt, Mephisto Waltz No. 1 S.514 | Sibley Library scan (d'Albert ed.), Internet Archive imslp-waltz-no1-s514-liszt-franz | bars 1-14 of several hundred | low for chords and grace notes |
| mussorgsky_pictures_gnomus | Mussorgsky, Pictures: Gnomus | Wikimedia Commons "Mussorgsky Pictures Exhibition Piano Score.pdf" (public domain) pp. 5-7 | COMPLETE, 99 bars (bars 19-28 repeated), meters, tempo words, dynamics, trills | medium-high: OMR draft was largely rebuilt by hand; check whether double flats in bars 44 and 52-54 carry through the bar (else a semitone higher); chords in bars 78-83 partly follow the pattern of bars 21-26 |
| mussorgsky_pictures_bydlo | Mussorgsky, Pictures: Bydlo | Wikimedia Commons "Mussorgsky Pictures Exhibition Piano Score.pdf" (public domain) pp. 13-14 | COMPLETE, 63 bars, G-sharp minor, 2/4, ff opening (original piano version), printed dynamics and tempo steps | medium-high: transcribed by hand (OMR failed on p.13); judgement calls on missing naturals in bars 14, 16, 25, 29, 51-52; bar 36 left as A-sharp (possibly A natural like bars 21-29) |
| mussorgsky_pictures_baba_yaga | Mussorgsky, Pictures: The Hut on Fowl's Legs (Baba Yaga) | Wikimedia Commons "Mussorgsky Pictures Exhibition Piano Score.pdf" (public domain) pp. 24-30 | COMPLETE movement, 211 bars: Allegro con brio (1-94), Andante mosso (95-122), Allegro molto (123-211) | medium: 160 bars ok, 51 UNSURE (some chords under 8va, most of the Andante mosso 104-122, a few Allegro molto bars); grace notes, pedal and most dynamics omitted |
| bach_goldberg_aria | Bach, Goldberg Variations BWV 988, Aria | Wikimedia Commons "Goldberg Variations complete score.pdf" (CC0, vector) pp. 2-3 | COMPLETE, 32 bars, both halves repeated (64 bars played); ornaments realised simply | high (agent: every bar checked at 480-650 dpi; arpeggio in bar 11 played as a plain chord; final fermata not held) |
| liszt_csardas_macabre | Liszt, Csardas macabre S.224 | Internet Archive imslp-macabre-s224-liszt-franz (public domain) | bars 1-3 | medium/low |
| grieg_elegie_op47_no7 | Grieg, Lyric Pieces Op. 47 No. 7 Elegie | Bergen Public Library scan, Internet Archive BSG_4SCSUP5003_4NOR (public domain), PDF pp. 20-21 | COMPLETE, 97 bars (OMR draft corrected by a Sonnet agent); tempo words, dynamics and printed pedal entered | medium-high: soft 1400 px scan; inner chords a#3+c#4 / b#3+d#4 (bars 18-24, 57-63) rest on reading small sharps; bars 58-97 checked at lower zoom; pedal release at bar 9 is a guess |

Not built (no attempt survived):
- No usable score found: Debussy Voiles and La cathedrale engloutie (the "cathedrale" scan found was an orchestral arrangement); Liszt Nuages gris; Grieg Notturno Op. 54 No. 4 (only Grieg's handwritten orchestral manuscript); Scriabin Prelude Op. 11 No. 4; Alkan Le festin d'Esope (the Archive item stops at etude No. 7).
- Score found but the agents could not read it reliably (0 bars): Chopin Preludes Op. 28 Nos. 2, 9, 16, 22, 24 (1839 edition, Jagiellonian Digital Library via the Internet Archive, jbc.bj.uj.edu.pl.NDIGMUZ094783: legible at 300 dpi); Schumann Waldszenen (1850 first edition, Internet Archive free-scores.com item); Mussorgsky Gnomus, Bydlo, Great Gate of Kiev; Satie Gnossienne No. 3.
- IMSLP itself serves its PDFs behind a bot check and was not used directly.

Earlier memory-based drafts (written without a score in the first round) were deleted.
Lesson: cheap agents transcribe clean modern engravings well (Gnossienne No. 1) but give
up on dense 19th-century engravings after a few bars, even at high zoom. Optical music
recognition (e.g. Audiveris, which reads scans into MusicXML) or a stronger model would
be the next step for the rest.

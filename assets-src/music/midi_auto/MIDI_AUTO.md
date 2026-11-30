# Automatic MIDI from score scans (no hand checking)

Made by script only: page straightening and rescaling (tools/music/omr_pre.py), Audiveris 5.11 optical music
recognition, and tools/music/omr2mid.py (cleanup: grace notes dropped, ties joined, duplicate notes merged; a
`<name>.report.md` next to each file lists the bars most worth checking). No agent read these bars.

Measured quality on three pieces where a hand-verified version exists (Chopin Prelude 2, Gnossienne 2, Goldberg
Aria): about 0.8 note-level F1. Notes that ARE written are 80-97% correct; the main fault is ~20% MISSING notes
(inner chord notes, second voices), so textures can sound thin, with occasional wrong or misplaced notes. Repeats are
not written out. Tempos are rough guesses from the tempo words. Treat every file as a draft.

| file | piece | score (public domain) | pages | bars recognised |
|---|---|---|---|---|
| schumann_waldszenen_1..9_* | Schumann, Waldszenen Op. 82, Nos. 1-9 | 1850 first edition, Internet Archive free-scores.com item (PD mark) | 2-23 (No. 1: 2-3, 2: 4-5, 3: 6-7, 4: 8-9, 5: 10-11, 6: 12-14, 7: 15-17, 8: 18-20, 9: 21-23) | 35-127 each |
| chopin_prelude_op28_no16 | Chopin, Prelude Op. 28 No. 16 | 1839 edition, Jagiellonian Digital Library via Internet Archive | 21-23 | 46 |
| chopin_prelude_op28_no24 | Chopin, Prelude Op. 28 No. 24 | same | 34-37 | 75 |
| liszt_csardas_macabre | Liszt, Csardas macabre S.224 | Internet Archive imslp-macabre-s224-liszt-franz | 1-12 | 628 |
| liszt_mephisto_waltz_1 | Liszt, Mephisto Waltz No. 1 S.514 | Sibley Library scan (d'Albert ed.), Internet Archive imslp-waltz-no1-s514-liszt-franz | 3-27 | 903 |
| mussorgsky_pictures_great_gate_finale_p34-35 | Mussorgsky, Great Gate of Kiev, last two pages | Wikimedia Commons "Mussorgsky Pictures Exhibition Piano Score.pdf" | 34-35 | 64 (follows the hand-made bars 1-113 in midi_built/, after a gap: page 33 failed recognition) |

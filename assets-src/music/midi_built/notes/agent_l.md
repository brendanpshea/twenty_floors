# Agent L notes: Mussorgsky, Pictures at an Exhibition (piano original)

Status: NOT DONE. No .mjs has been rewritten and no .mid has been built for either piece in this run.

Score source: C:\Github\twenty_floors\assets-src\music_scores\commons_Mussorgsky_Pictures_Exhibition_Piano_Score.pdf
(35 pages, single portrait pages, scans 3400-3800 px wide, so not spreads.)

## 1. Gnomus (file mussorgsky_pictures_gnomus)
- Starts on PDF page 5 (printed p. 4), title "1. Gnomus", 3/4, "sempre vivo" / "meno vivo" markings, ff and p dynamics.
- Page 5 read in 8 strips at 350 dpi. The first system is written on two bass-clef staves (brace on the left). The key signature looks like six flats (Cb included), which I could not confirm at high zoom. Treat this as UNSURE.
- Page 5 contains a "Poco meno mosso, pesante" section and a "Vivo" section near the bottom, with a change to C time and a 3/4 "Vivo" passage. Printed bar number "1560" appears near the bottom of page 5, which is an edition or plate number, not a bar number.
- Bars transcribed: 0 of the total. Pitch reading of the dense chord and ledger-line passages at this scan resolution was not reliable enough to write bar-by-bar content without guessing, so I did not write any bars.
- The existing draft mussorgsky_pictures_gnomus.mjs is still in place and is known to be WRONG. Do not use it.

## 2. Bydlo (file mussorgsky_pictures_bydlo)
- Not started. Bydlo is after Tuileries in the printed score (PDF pages after about 6-10 are not yet located). The existing draft mussorgsky_pictures_bydlo.mjs is still in place and is known to be WRONG.

## Recommendations
- Re-run with a fresh agent on Gnomus, one system per turn, reading each system at 600+ dpi with a crop of about half the page width, and a checked key signature from the first system.
- Use a higher resolution source for pitch reading if available.
- Overwrite the two draft .mjs files only once bars are verified against the score.

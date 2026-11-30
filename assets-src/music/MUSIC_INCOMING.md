# Music sources (incoming, 30 Nov 2026)

Raw candidates for the game's music. Not used by the game yet. assets-src/ is
git-ignored on main; these live on the `assets/incoming` branch only.
Total in this folder: 149M.

## Instruments and samples

| item | source URL | licence (exact wording) | author / attribution line | what was taken | size | status |
|---|---|---|---|---|---|---|
| Salamander Grand Piano V3 (Yamaha C5) | https://github.com/sfzinstruments/SalamanderGrandPiano (GitHub SFZ remap by kinwie; original release https://archive.org/details/SalamanderGrandPianoV3 not checked) | README: "This work is licensed under a Creative Commons Attribution 3.0 Unported License." LICENSE file: "Creative Commons Legal Code / Attribution 3.0 Unported" | "Salamander Grand Piano V3 by Alexander Holm (CC-BY 3.0); SFZ by kinwie" | 30 sampled notes (A0 to C8 in minor thirds) at velocity layers v6 (soft) and v13 (loud), 24-bit 48 kHz stereo FLAC, unedited; matching hammer-release samples rel1, rel4 ... rel88 (30 files, about 64 KB each); the .sfz, Data/ includes (notes, tuning, hammer, pedal, str_res, region, vel_06, vel_13), LICENSE, README.md. The .sfz still references all 16 layers and the string-resonance/pedal samples, which were not taken. | 91M | taken |
| VCSL Concert Harp | https://github.com/sgossner/VCSL | LICENSE: "CC0 1.0 Universal" (GitHub reports "Creative Commons Zero v1.0 Universal") | "Versilian Community Sample Library (VCSL), CC0" | 8 notes D2 A2 E3 B3 F4 C5 G5 D6, mf layer 1 (KSHarp_*_mf1.wav) | 13M | taken |
| VCSL Pipe Organ | same | same | same | Quiet manual (NT5_Man3Quiet), round robin 1, 8 notes C2 F#2 C3 F#3 C4 F#4 C5 F#5; Info.txt | 17M | taken |
| VCSL Timpani 1 | same | same | same | 3 hits (drums 1, 3, 5, velocity v3) + 1 roll (drum 3, v3) | 8.1M | taken |
| VCSL drum kit | same | same | same | Bass Drum 1 hit v5, Snare Drum Modern 1 snares-on hit v6, Tom 1 stick hit v3, Suspended Cymbal 1 hit f | 3.2M | taken |
| VCSL strings, flute, French horn / low brass, choir | same | | | VCSL has none of these (only recorders, harmonicas, saxophones, didgeridoo for winds; no bowed strings; no voices). Baroque Alto Recorder sustain was considered as a flute stand-in and dropped to stay within the size budget. Covered by FluidR3 below. | | skipped (not in VCSL) |
| FluidR3_GM via midi-js-soundfonts | https://github.com/gleitz/midi-js-soundfonts (files from https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/) | README: "Released under Creative Commons Attribution 3.0 license" (links to https://creativecommons.org/licenses/by/3.0/us/), for the Fluid Soundfont "Generated from FluidR3_GM.sf2" | "FluidR3_GM SoundFont (Frank Wen), CC-BY 3.0; MP3 renders by gleitz/midi-js-soundfonts" | MP3 folders (88 notes each) for acoustic_grand_piano, string_ensemble_1, orchestral_harp, flute, church_organ, french_horn, choir_aahs, timpani; README_gleitz.md. MusyngKite and FatBoy NOT taken (CC-BY-SA). | 17M | taken (prototyping fallback) |

Note on the FluidR3 attribution: the gleitz README names the licence but not the
SoundFont's author; "Frank Wen" is the commonly credited author of FluidR3_GM and
is not stated on that page. Check before crediting.

## MIDI (Mutopia Project)

All taken files are marked "Copyright: Public Domain" on their piece-info page.
Files: midi/<composer>_<piece>.mid plus the LilyPond source (.ly, or .ly.zip when
Mutopia ships several .ly files).

| item | source URL | licence (exact wording) | maintainer (Mutopia typesetter) | what was taken | status |
|---|---|---|---|---|---|
| Gymnopédie No. 1 | https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=37 | Copyright: Public Domain | Evin Robertson | satie_gymnopedie_1.ly satie_gymnopedie_1.mid  | taken |
| Gymnopédie No. 2 | https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=38 | Copyright: Public Domain | Evin Robertson | satie_gymnopedie_2.ly satie_gymnopedie_2.mid  | taken |
| Gymnopédie No. 3 | https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=39 | Copyright: Public Domain | Evin Robertson | satie_gymnopedie_3.ly satie_gymnopedie_3.mid  | taken |
| Prelude: Op. 28, No. 4 ('Suffocation') | https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=468 | Copyright: Public Domain | Magnus Lewis-Smith | chopin_prelude_op28_no4.ly chopin_prelude_op28_no4.mid  | taken |
| Prelude: Op. 28, No. 6 | https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=469 | Copyright: Public Domain | Magnus Lewis-Smith | chopin_prelude_op28_no6.ly.zip chopin_prelude_op28_no6.mid  | taken |
| Prelude: Op. 28, No. 15 | https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=471 | Copyright: Public Domain | Magnus Lewis-Smith | chopin_prelude_op28_no15.ly.zip chopin_prelude_op28_no15.mid  | taken |
| Prelude: Op. 28, No. 20 | https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=472 | Copyright: Public Domain | Magnus Lewis-Smith | chopin_prelude_op28_no20.ly chopin_prelude_op28_no20.mid  | taken |
| Kinderscenen - Glückes genug | https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=372 | Copyright: Public Domain | Ying-Chun Liu | schumann_kinderszenen_gluckes_genug.ly schumann_kinderszenen_gluckes_genug.mid  | taken |
| Kinderscenen - Traümerei | https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=504 | Copyright: Public Domain | Ying-Chun Liu | schumann_kinderszenen_traumerei.ly schumann_kinderszenen_traumerei.mid  | taken |
| Das Wohltemperierte Clavier I, Praeludium II | https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=550 | Copyright: Public Domain | Davide Castellone | bach_wtc1_prelude_c_minor_bwv847.ly bach_wtc1_prelude_c_minor_bwv847.mid  | taken |
| In the Hall of the Mountain King | https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1888 | Copyright: Public Domain | Coyau | grieg_hall_of_the_mountain_king_op46_no4.ly grieg_hall_of_the_mountain_king_op46_no4.mid  | taken |

Notes: "In the Hall of the Mountain King" here is Op. 46 No. 4 (Peer Gynt Suite
No. 1 arranged for piano), not a Lyric Piece. "Glückes genug" and "Träumerei" are
Kinderszenen Op. 15 Nos. 5 and 7. The C minor WTC I prelude is BWV 847 (Praeludium II).

## Requested but not taken

Skipped because the only Mutopia edition is share-alike (CC BY-SA):
- Satie: Gnossiennes 1, 2, 3 (CC BY-SA 4.0)
- Chopin: Preludes Op. 28 Nos. 2 (CC BY-SA 3.0), 9, 16, 22, 24 (CC BY-SA 4.0)
- Bach: Goldberg Variations, Aria (every Goldberg entry is CC BY-SA 3.0/4.0)
- Debussy: Préludes Book 1, incl. Voiles and La cathédrale engloutie (CC BY-SA 4.0)
- Mussorgsky: Pictures at an Exhibition (CC BY-SA 4.0)

Not on Mutopia (searched the composer tables and the site search):
- Chopin: Funeral March (Sonata No. 2, 3rd mvt). Mutopia's Sonata No. 2 entry is the
  4th movement (Finale) only; not taken.
- Schumann: Waldszenen
- Liszt: Mephisto Waltz No. 1, Nuages gris, Csárdás macabre
- Grieg: Lyric Pieces Notturno and Elegie (no Lyric Pieces besides other titles)
- Scriabin: Prelude Op. 11 No. 4 (Mutopia has Op. 11 No. 1, public domain, not taken)
- Alkan: Le festin d'Ésope

Public-domain or CC-BY pieces on Mutopia that were NOT requested but might suit the
game (not downloaded): Chopin Prelude Op. 28 No. 7, Ballade No. 4, Etudes; Grieg
Aase's Death, Anitra's Dance, March of the Dwarfs; Schumann Kinderszenen Nos. 1, 2, 3,
4, 6 (Nos. 2-4 and 6 CC-BY 3.0); Liszt Consolations 1, 3, 4 (CC-BY 3.0) and Ballade
No. 2; Mussorgsky Night on Bald Mountain (CC-BY 3.0); Debussy Arabesque No. 1, Clair
de Lune; Scriabin Op. 11 No. 1, Op. 59 No. 2.

Not used, as instructed: piano-midi.de, Kunst der Fuge, MAESTRO, Lakh.

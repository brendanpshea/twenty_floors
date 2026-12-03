# Music pool: first batch (shipped)

Status 3 December 2026: this page is the audit of the first twelve pieces only. `public/assets/music/midi/` now holds 34 MIDI files (later additions include Satie's Gymnopedies and Gnossiennes, Chopin preludes, Bach, Schumann, more Grieg and Mussorgsky; the Drowned Temple plays Debussy Arabesque 1, Chopin Prelude 15 and Schubert Impromptu D 899 No. 3, the Sunken Necropolis Satie Gnossiennes 1 to 3 and the Death of Aase). The "slot" column below is the first batch's intent; the live assignment of pieces to themes is `PIECES` and `ASSIGNMENT` in `src/audio/music/pieces.ts`.

Twelve candidate piano pieces prepared by `node tools/audio/prep-pool.mjs` from `assets-src/music/midi_ready` (raw, git-ignored).
Output: `public/assets/music/midi/<id>.mid` plus `public/assets/music/pool.json`. They are now in `PIECES`/`ASSIGNMENT` (owner approved all twelve); `pool.json` remains the preview list. Audition: `npm run dev`, open `/dev/music-preview.html`, section "Pool (preview)".

Common cleanup: only piano notes kept (no percussion or other programs were present), folded to two tracks the sampler expects
(ch0 "Right hand", ch1 "Left hand", program 0), duplicate same-pitch/same-onset notes merged, overlapping same-pitch retriggers clipped,
tempo map and time signatures kept, CC64 pedal collapsed and copied to both hands, velocities rescaled so the note-weighted velocity RMS is
0.644 (the shipped set's value; floor 0.12). Sources with a constant velocity (0.71 or 1.0) get a mild shape: downbeat +6%, left hand -10%
(the humanize pass adds more). Written-out repeats are only reported, never removed.

| id | title | composer | source | licence / attribution | duration | slot | cleanup | concerns |
|---|---|---|---|---|---|---|---|---|
| mussorgsky_old_castle | The Old Castle | Mussorgsky | commons Il_vecchio_castello.mid | Public domain, Wikimedia Commons | 3:38 | ruin | 2 tracks kept, flat vel reshaped | none (88 bpm, 6/8, no pedal data) |
| grieg_ase_death | The Death of Åse | Grieg | mutopia GriegE/02-lamortdase.mid | Public Domain (Mutopia 246) | 3:36 | crypt | 3rd unnamed track split by pitch, 10 retriggers clipped | no pedal data (auto-pedal applies); raw velocities 0.09-1.0 |
| grieg_troll_march | March of the Trolls Op. 54 No. 3 | Grieg | mutopia GriegE/Troldtog.mid | Public Domain (Mutopia 2014) | 3:13 | warrens, peaks | vel rescaled | dense (25 notes/s peak); bars 1-69 reappear at bar 124 (written-out da capo, left in) |
| debussy_snow_dancing | The Snow Is Dancing | Debussy | commons Debussy_Children_s_Corner_No._4.mid | CC0, Michael Bednarek | 2:23 | ice | single track split at middle C, vel rescaled | hands are a crude pitch split; raw velocities 0.06-0.84 (floored) |
| chopin_sonata35_finale | Sonata Op. 35, Finale | Chopin | mutopia ChopinFF/chp-op-35-4-scholz-fi.mid | Public Domain (Mutopia 1727) | 1:22 | hell | flat vel reshaped | 22 notes/s at 224 bpm, constant-speed unison texture; short, loops fast |
| beethoven_tempest_1 | Tempest Sonata, 1st mvt | Beethoven | mutopia BeethovenLv/LVB_Sonate_31no2_1.mid | Public Domain (Mutopia 1509) | 6:13 | peaks, boss | flat vel reshaped | long; tempo map 40 to 224 bpm (Largo/Allegro, 10 changes); a 12 s sustain (final bars) |
| brahms_op118_no3 | Ballade Op. 118 No. 3 | Brahms | commons Brahms_Six_Pieces_for_Piano_Op._118_No._3.mid | CC0, Michael Bednarek | 3:43 | hold, boss | single track split at middle C, vel rescaled | min raw velocity 0.02 (floored); hand split crude; 10 s sustain |
| schubert_marche_militaire_1 | Marche militaire No. 1, D. 733 | Schubert | mutopia SchubertF/SchubertF-D733-1-TroisMarches.mid | Public Domain (Mutopia 1545) | 4:32 | hold | piano DUET (secondo + primo, 4 tracks, program 1) folded: Up tracks to RH, Down tracks to LH | peak 58 notes/s and polyphony 13 (four hands on one piano); too busy, may sound cluttered. Trio/da capo written out (bars 25-81 repeat at 209) |
| liszt_consolation_3 | Consolation No. 3 | Liszt | mutopia LisztF/liszt-consolation-no3.mid | CC BY 3.0 (Mutopia 1647): credit the typesetter named on the piece-info page; add to CREDITS.md when shipped | 4:03 | hub | vel rescaled, 2 retriggers clipped | three notes sustained about 20 s (long final chords) |
| debussy_clair_de_lune | Clair de lune | Debussy | mutopia DebussyC/debussy_Ste_Bergamesq_Clair.mid | Public Domain (Mutopia 1778) | 5:23 | hub | flat vel reshaped, 4 retriggers clipped | long; no pedal data (auto-pedal applies) |
| debussy_arabesque_1 | Première Arabesque | Debussy | mutopia DebussyC/debussy_Arabesque_1.mid | Public Domain (Mutopia 1777) | 2:56 | hub | flat vel reshaped, 4 duplicates merged | no pedal data; reprise of bars 10-18 at bar 80 is real music, left in |
| schubert_impromptu_d899_3 | Impromptu in G-flat D. 899 No. 3 | Schubert | mutopia SchubertF/SchubertF-D899-3-Impromptu.mid | Public Domain (Mutopia 1193) | 5:54 | hub | 5 tracks folded to 2, 149 doubled notes merged | long; 11 tempo changes (ritardandi) |

## Audit numbers (from the written files)

| id | notes | notes/s avg / peak 1 s | max polyphony | longest note |
|---|---|---|---|---|
| mussorgsky_old_castle | 1151 | 5.3 / 13 | 7 | 4.8 s |
| grieg_ase_death | 746 | 3.5 / 12 | 8 | 4.8 s |
| grieg_troll_march | 2184 | 11.3 / 25 | 6 | 1.8 s |
| debussy_snow_dancing | 1386 | 9.7 / 18 | 7 | 2.7 s |
| chopin_sonata35_finale | 1808 | 21.9 / 24 | 6 | 0.5 s |
| beethoven_tempest_1 | 2864 | 7.7 / 26 | 8 | 12 s |
| brahms_op118_no3 | 2436 | 10.9 / 26 | 8 | 10.3 s |
| schubert_marche_militaire_1 | 5133 | 18.9 / 58 | 13 | 1 s |
| liszt_consolation_3 | 1029 | 4.2 / 15 | 6 | 20 s |
| debussy_clair_de_lune | 1468 | 4.6 / 21 | 9 | 6 s |
| debussy_arabesque_1 | 1444 | 8.2 / 18 | 7 | 3.3 s |
| schubert_impromptu_d899_3 | 2581 | 7.3 / 18 | 6 | 8 s |

Polyphony counts note-on to note-off only; the sampler's pedal and release tails add voices. No file was broken, had zero or stuck notes,
a zero tempo, percussion or non-piano programs, or exceeded 8 minutes. None of these has been listened to yet.

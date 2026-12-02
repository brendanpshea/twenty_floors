/**
 * The music table. Adding a piece is data only: put the .mid in assets-src/music/midi, run
 * `node tools/audio/build-music.mjs`, add one row to PIECES and list its id under the slots it belongs to in
 * ASSIGNMENT, and add a CREDITS.md line. Nothing else changes.
 */
import type { ThemeId } from '../../core/types';

export interface PieceDef {
  /** Also the .mid file's base name in public/assets/music/midi/. */
  id: string;
  title: string;
  composer: string;
  /** Run the humanize pass (score-derived, quantised files). */
  humanize: boolean;
  /** Loudness trim, 1 = normal. */
  gain?: number;
  /** Stand-in until a piece written for this place exists. */
  placeholder?: boolean;
  /** Attribution line for CC BY material (the score edition or typesetter). */
  credit?: string;
}

export const PIECES: readonly PieceDef[] = [
  { id: 'satie_gymnopedie_1', title: 'Gymnopédie No. 1', composer: 'Erik Satie', humanize: true },
  { id: 'satie_gymnopedie_2', title: 'Gymnopédie No. 2', composer: 'Erik Satie', humanize: true },
  { id: 'satie_gymnopedie_3', title: 'Gymnopédie No. 3', composer: 'Erik Satie', humanize: true },
  { id: 'satie_gnossienne_1', title: 'Gnossienne No. 1', composer: 'Erik Satie', humanize: true, credit: 'Score edition: Pierre Gouin (CC BY 3.0)' },
  { id: 'chopin_prelude_op28_no4', title: 'Prelude Op. 28 No. 4', composer: 'Frédéric Chopin', humanize: true },
  { id: 'chopin_prelude_op28_no6', title: 'Prelude Op. 28 No. 6', composer: 'Frédéric Chopin', humanize: true },
  { id: 'chopin_prelude_op28_no15', title: 'Prelude Op. 28 No. 15', composer: 'Frédéric Chopin', humanize: true },
  { id: 'chopin_prelude_op28_no20', title: 'Prelude Op. 28 No. 20', composer: 'Frédéric Chopin', humanize: true },
  { id: 'schumann_kinderszenen_gluckes_genug', title: 'Glückes genug', composer: 'Robert Schumann', humanize: true },
  { id: 'schumann_kinderszenen_traumerei', title: 'Träumerei', composer: 'Robert Schumann', humanize: true },
  { id: 'bach_wtc1_prelude_c_minor_bwv847', title: 'Prelude in C minor, BWV 847', composer: 'J. S. Bach', humanize: true },
  { id: 'grieg_hall_of_the_mountain_king_op46_no4', title: 'In the Hall of the Mountain King', composer: 'Edvard Grieg', humanize: true },
  { id: 'satie_gnossienne_2', title: 'Gnossienne No. 2', composer: 'Erik Satie', humanize: true, credit: 'Score edition: Pierre Gouin (CC BY 3.0)' },
  { id: 'satie_gnossienne_3', title: 'Gnossienne No. 3', composer: 'Erik Satie', humanize: true, credit: 'Score edition: Pierre Gouin (CC BY 3.0)' },
  { id: 'grieg_elegie_op47_no7', title: 'Elegie, Op. 47 No. 7', composer: 'Edvard Grieg', humanize: true },
  { id: 'bach_goldberg_aria', title: 'Goldberg Variations: Aria', composer: 'J. S. Bach', humanize: true },
  { id: 'mussorgsky_pictures_gnomus', title: 'Pictures at an Exhibition: Gnomus', composer: 'Modest Mussorgsky', humanize: true },
  { id: 'mussorgsky_pictures_bydlo', title: 'Pictures at an Exhibition: Bydło', composer: 'Modest Mussorgsky', humanize: true },
  { id: 'mussorgsky_pictures_baba_yaga', title: 'Pictures at an Exhibition: The Hut on Hen\'s Legs', composer: 'Modest Mussorgsky', humanize: true },
  { id: 'chopin_prelude_op28_no2', title: 'Prelude Op. 28 No. 2', composer: 'Frédéric Chopin', humanize: true },
  { id: 'chopin_prelude_op28_no22', title: 'Prelude Op. 28 No. 22', composer: 'Frédéric Chopin', humanize: true },
  { id: 'mussorgsky_old_castle', title: 'Pictures at an Exhibition: The Old Castle', composer: 'Modest Mussorgsky', humanize: true },
  { id: 'grieg_ase_death', title: 'The Death of Åse (Peer Gynt, Op. 23 No. 2)', composer: 'Edvard Grieg', humanize: true },
  { id: 'grieg_troll_march', title: 'March of the Trolls, Op. 54 No. 3', composer: 'Edvard Grieg', humanize: true },
  { id: 'debussy_snow_dancing', title: 'The Snow Is Dancing (Children\'s Corner No. 4)', composer: 'Claude Debussy', humanize: true },
  { id: 'chopin_sonata35_finale', title: 'Piano Sonata No. 2, Op. 35: Finale (Presto)', composer: 'Frédéric Chopin', humanize: true },
  { id: 'beethoven_tempest_1', title: 'Piano Sonata No. 17 "Tempest", Op. 31 No. 2: I', composer: 'Ludwig van Beethoven', humanize: true },
  { id: 'brahms_op118_no3', title: 'Ballade, Op. 118 No. 3', composer: 'Johannes Brahms', humanize: true },
  { id: 'schubert_marche_militaire_1', title: 'Marche militaire No. 1, D. 733', composer: 'Franz Schubert', humanize: true },
  { id: 'liszt_consolation_3', title: 'Consolation No. 3, S. 172', composer: 'Franz Liszt', humanize: true, credit: 'Typeset by Ryan Prince, Mutopia Project (CC BY 3.0)' },
  { id: 'debussy_clair_de_lune', title: 'Suite bergamasque: Clair de lune', composer: 'Claude Debussy', humanize: true },
  { id: 'debussy_arabesque_1', title: 'Première Arabesque', composer: 'Claude Debussy', humanize: true },
  { id: 'schubert_impromptu_d899_3', title: 'Impromptu in G-flat, D. 899 No. 3', composer: 'Franz Schubert', humanize: true },
];

export type Slot = ThemeId | 'hub' | 'boss' | 'finale';

export const SLOTS: readonly Slot[] = [
  'hub', 'warrens', 'crypt', 'depths', 'sewers', 'fungal', 'hold', 'library', 'foundry', 'ice', 'ruin', 'hell', 'lair', 'forest', 'marsh', 'peaks', 'necropolis', 'drowned', 'boss', 'finale',
];

/** Default playlists. Empty = no piece for this place yet (ambience and the combat layer only). */
export const ASSIGNMENT: Record<Slot, readonly string[]> = {
  hub: ['satie_gymnopedie_1', 'bach_goldberg_aria', 'liszt_consolation_3', 'debussy_clair_de_lune', 'debussy_arabesque_1', 'schubert_impromptu_d899_3'],
  crypt: ['chopin_prelude_op28_no4', 'chopin_prelude_op28_no6', 'chopin_prelude_op28_no2', 'satie_gnossienne_1', 'grieg_ase_death'],
  fungal: ['satie_gymnopedie_3', 'satie_gnossienne_3'],
  marsh: ['satie_gymnopedie_3', 'satie_gnossienne_3'],
  drowned: ['debussy_arabesque_1', 'chopin_prelude_op28_no15', 'schubert_impromptu_d899_3'],
  depths: ['satie_gymnopedie_2', 'chopin_prelude_op28_no20', 'satie_gnossienne_1', 'satie_gnossienne_2'],
  sewers: ['satie_gymnopedie_2', 'chopin_prelude_op28_no20', 'satie_gnossienne_2'],
  library: ['bach_wtc1_prelude_c_minor_bwv847', 'schumann_kinderszenen_traumerei', 'bach_goldberg_aria'],
  ice: ['chopin_prelude_op28_no15', 'grieg_elegie_op47_no7', 'debussy_snow_dancing'],
  ruin: ['chopin_prelude_op28_no20', 'grieg_elegie_op47_no7', 'mussorgsky_old_castle'],
  necropolis: ['satie_gnossienne_1', 'satie_gnossienne_2', 'satie_gnossienne_3', 'grieg_ase_death'],
  warrens: ['grieg_hall_of_the_mountain_king_op46_no4', 'mussorgsky_pictures_gnomus', 'grieg_troll_march'],
  peaks: ['grieg_hall_of_the_mountain_king_op46_no4', 'grieg_troll_march', 'beethoven_tempest_1'],
  forest: ['schumann_kinderszenen_gluckes_genug'],
  foundry: ['mussorgsky_pictures_bydlo'],
  hell: ['mussorgsky_pictures_baba_yaga', 'chopin_prelude_op28_no22', 'chopin_sonata35_finale'],
  lair: ['chopin_prelude_op28_no22', 'mussorgsky_pictures_gnomus'],
  hold: ['mussorgsky_pictures_bydlo', 'chopin_prelude_op28_no22', 'brahms_op118_no3', 'schubert_marche_militaire_1'],
  boss: ['grieg_hall_of_the_mountain_king_op46_no4', 'mussorgsky_pictures_gnomus', 'beethoven_tempest_1', 'brahms_op118_no3'],
  finale: ['mussorgsky_pictures_baba_yaga'],
};

export const PLACEHOLDER_SLOTS: readonly Slot[] = [];

export const pieceById = (id: string): PieceDef | undefined => PIECES.find((p) => p.id === id);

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
}

export const PIECES: readonly PieceDef[] = [
  { id: 'satie_gymnopedie_1', title: 'Gymnopédie No. 1', composer: 'Erik Satie', humanize: true },
  { id: 'satie_gymnopedie_2', title: 'Gymnopédie No. 2', composer: 'Erik Satie', humanize: true },
  { id: 'satie_gymnopedie_3', title: 'Gymnopédie No. 3', composer: 'Erik Satie', humanize: true },
  { id: 'satie_gnossienne_1', title: 'Gnossienne No. 1', composer: 'Erik Satie', humanize: true },
  { id: 'chopin_prelude_op28_no4', title: 'Prelude Op. 28 No. 4', composer: 'Frédéric Chopin', humanize: true },
  { id: 'chopin_prelude_op28_no6', title: 'Prelude Op. 28 No. 6', composer: 'Frédéric Chopin', humanize: true },
  { id: 'chopin_prelude_op28_no15', title: 'Prelude Op. 28 No. 15', composer: 'Frédéric Chopin', humanize: true },
  { id: 'chopin_prelude_op28_no20', title: 'Prelude Op. 28 No. 20', composer: 'Frédéric Chopin', humanize: true },
  { id: 'schumann_kinderszenen_gluckes_genug', title: 'Glückes genug', composer: 'Robert Schumann', humanize: true },
  { id: 'schumann_kinderszenen_traumerei', title: 'Träumerei', composer: 'Robert Schumann', humanize: true },
  { id: 'bach_wtc1_prelude_c_minor_bwv847', title: 'Prelude in C minor, BWV 847', composer: 'J. S. Bach', humanize: true },
  { id: 'grieg_hall_of_the_mountain_king_op46_no4', title: 'In the Hall of the Mountain King', composer: 'Edvard Grieg', humanize: true },
  { id: 'satie_gnossienne_2', title: 'Gnossienne No. 2', composer: 'Erik Satie', humanize: true },
  { id: 'satie_gnossienne_3', title: 'Gnossienne No. 3', composer: 'Erik Satie', humanize: true },
  { id: 'grieg_elegie_op47_no7', title: 'Elegie, Op. 47 No. 7', composer: 'Edvard Grieg', humanize: true },
  { id: 'bach_goldberg_aria', title: 'Goldberg Variations: Aria', composer: 'J. S. Bach', humanize: true },
  { id: 'mussorgsky_pictures_gnomus', title: 'Pictures at an Exhibition: Gnomus', composer: 'Modest Mussorgsky', humanize: true },
  { id: 'mussorgsky_pictures_bydlo', title: 'Pictures at an Exhibition: Bydło', composer: 'Modest Mussorgsky', humanize: true },
  { id: 'mussorgsky_pictures_baba_yaga', title: 'Pictures at an Exhibition: The Hut on Hen\'s Legs', composer: 'Modest Mussorgsky', humanize: true },
  { id: 'chopin_prelude_op28_no2', title: 'Prelude Op. 28 No. 2', composer: 'Frédéric Chopin', humanize: true },
  { id: 'chopin_prelude_op28_no22', title: 'Prelude Op. 28 No. 22', composer: 'Frédéric Chopin', humanize: true },
];

export type Slot = ThemeId | 'hub' | 'boss' | 'finale';

export const SLOTS: readonly Slot[] = [
  'hub', 'warrens', 'crypt', 'depths', 'sewers', 'fungal', 'hold', 'library', 'foundry', 'ice', 'ruin', 'hell', 'lair', 'forest', 'marsh', 'peaks', 'boss', 'finale',
];

/** Default playlists. Empty = no piece for this place yet (ambience and the combat layer only). */
export const ASSIGNMENT: Record<Slot, readonly string[]> = {
  hub: ['satie_gymnopedie_1', 'bach_goldberg_aria'],
  crypt: ['chopin_prelude_op28_no4', 'chopin_prelude_op28_no6', 'chopin_prelude_op28_no2', 'satie_gnossienne_1'],
  fungal: ['satie_gymnopedie_3', 'satie_gnossienne_3'],
  marsh: ['satie_gymnopedie_3', 'satie_gnossienne_3'],
  depths: ['satie_gymnopedie_2', 'chopin_prelude_op28_no20', 'satie_gnossienne_1', 'satie_gnossienne_2'],
  sewers: ['satie_gymnopedie_2', 'chopin_prelude_op28_no20', 'satie_gnossienne_2'],
  library: ['bach_wtc1_prelude_c_minor_bwv847', 'schumann_kinderszenen_traumerei', 'bach_goldberg_aria'],
  ice: ['chopin_prelude_op28_no15', 'grieg_elegie_op47_no7'],
  ruin: ['chopin_prelude_op28_no20', 'grieg_elegie_op47_no7'],
  warrens: ['grieg_hall_of_the_mountain_king_op46_no4', 'mussorgsky_pictures_gnomus'],
  peaks: ['grieg_hall_of_the_mountain_king_op46_no4'],
  forest: ['schumann_kinderszenen_gluckes_genug'],
  foundry: ['mussorgsky_pictures_bydlo'],
  hell: ['mussorgsky_pictures_baba_yaga', 'chopin_prelude_op28_no22'],
  lair: ['chopin_prelude_op28_no22', 'mussorgsky_pictures_gnomus'],
  hold: ['mussorgsky_pictures_bydlo', 'chopin_prelude_op28_no22'],
  boss: ['grieg_hall_of_the_mountain_king_op46_no4', 'mussorgsky_pictures_gnomus'],
  finale: ['mussorgsky_pictures_baba_yaga'],
};

export const PLACEHOLDER_SLOTS: readonly Slot[] = [];

export const pieceById = (id: string): PieceDef | undefined => PIECES.find((p) => p.id === id);

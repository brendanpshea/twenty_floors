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
];

export type Slot = ThemeId | 'hub' | 'boss' | 'finale';

export const SLOTS: readonly Slot[] = [
  'hub', 'warrens', 'crypt', 'depths', 'sewers', 'fungal', 'hold', 'library', 'foundry', 'ice', 'ruin', 'hell', 'lair', 'forest', 'marsh', 'peaks', 'boss', 'finale',
];

/** Default playlists. Empty = no piece for this place yet (ambience and the combat layer only). */
export const ASSIGNMENT: Record<Slot, readonly string[]> = {
  hub: ['satie_gymnopedie_1'],
  crypt: ['chopin_prelude_op28_no4', 'chopin_prelude_op28_no6', 'satie_gnossienne_1'],
  fungal: ['satie_gymnopedie_3'],
  marsh: ['satie_gymnopedie_3'],
  depths: ['satie_gymnopedie_2', 'chopin_prelude_op28_no20', 'satie_gnossienne_1'],
  sewers: ['satie_gymnopedie_2', 'chopin_prelude_op28_no20', 'satie_gnossienne_1'],
  library: ['bach_wtc1_prelude_c_minor_bwv847', 'schumann_kinderszenen_traumerei'],
  ice: ['chopin_prelude_op28_no15'],
  ruin: ['chopin_prelude_op28_no20'],
  warrens: ['grieg_hall_of_the_mountain_king_op46_no4'],
  peaks: ['grieg_hall_of_the_mountain_king_op46_no4'],
  forest: ['schumann_kinderszenen_gluckes_genug'],
  foundry: [],
  hell: [],
  lair: [],
  hold: [],
  // Placeholders until pieces are written for the fights: the grimmest and the most driving of the set.
  boss: ['grieg_hall_of_the_mountain_king_op46_no4'],
  finale: ['chopin_prelude_op28_no4'],
};

export const PLACEHOLDER_SLOTS: readonly Slot[] = ['boss', 'finale'];

export const pieceById = (id: string): PieceDef | undefined => PIECES.find((p) => p.id === id);

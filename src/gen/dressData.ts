import type { RoomRole, ThemeId } from '../core/types';

/**
 * Set-dressing tables for src/gen/dress.ts: vignettes (small authored clusters placed as one unit) and room purposes
 * per theme. Pure data; the dresser filters out any piece whose prop type the theme does not allow (validate.ts), so a
 * shared vignette degrades gracefully (a piece with an `alt` falls back to it, else it is skipped).
 */

/** Where a vignette's parent piece stands. */
export type Anchor = 'corner' | 'wall' | 'door' | 'centre' | 'open';

/**
 * One prop of a vignette. Offsets are in the anchor's frame: `o` steps out from the wall into the room, `a` steps
 * along the wall (for a corner, away from the other wall). Centre and open anchors use a random frame.
 */
export interface Piece {
  t: string;
  a?: number;
  o?: number;
  /** Chance the piece appears (default 1). The first piece (the parent) always does, or the vignette fails. */
  p?: number;
  /** Used instead when `t` may not stand here (not allowed in the theme, or a blocking prop where blocking is refused). */
  alt?: string;
  /** Facing: 'wall' points at the anchor's wall, 'out' into the room, 'along' along the wall; default random. */
  rot?: 'wall' | 'out' | 'along';
}

export interface Vignette {
  anchor: Anchor;
  pieces: Piece[];
  /** Small clutter strewn round the parent with distance falloff (parent/child clustering). */
  scatter?: { t: string[]; n: [number, number]; r: number };
}

export interface Purpose {
  id: string;
  w: number;
  /** Vignette ids, first ones preferred for the focal spot. */
  v: string[];
  /** Multiplier on the room's decoration budget. */
  density: number;
  /** Light colour bias (blended into the room's lights) and intensity gain. */
  light: { color: number; gain: number };
  /** Room roles this purpose may go to (default: entrance, combat, treasure). */
  roles?: RoomRole[];
}

export interface ThemeDress {
  purposes: Purpose[];
  /** Single props for the quiet corners of a room after the focal spots are dressed. */
  touch: string[];
  /** Built architecture: focal vignettes may be mirrored across the room's axis. */
  mirror: boolean;
}

/** The one landmark prop type of each theme (dress.ts places at most one per floor; see validate.ts for the types). */
export const LANDMARKS: Record<ThemeId, string> = {
  warrens: 'lm_tent',
  crypt: 'lm_mausoleum',
  depths: 'lm_obelisk',
  sewers: 'lm_fountain',
  fungal: 'lm_mushroom_tree',
  hold: 'lm_siege',
  library: 'lm_reading',
  foundry: 'lm_works',
  ice: 'lm_ice_spire',
  forest: 'lm_great_tree',
  marsh: 'lm_dead_tree',
  peaks: 'lm_cairn',
  hell: 'lm_cauldron',
  lair: 'lm_hoard',
  ruin: 'lm_statue',
  drowned: 'lm_drowned_shrine',
  necropolis: 'lm_tomb_gate',
};

export const VIGNETTES: Record<string, Vignette> = {
  camp: {
    anchor: 'wall',
    pieces: [{ t: 'bedroll', rot: 'along' }, { t: 'campfire', o: 2, alt: 'ashes' }, { t: 'pot', a: 1, o: 2, p: 0.8 }, { t: 'sack', a: -1, p: 0.7 }, { t: 'bedroll', a: 2, rot: 'along', p: 0.5 }, { t: 'barrel', a: 3, p: 0.5, alt: 'sack' }, { t: 'crate', a: 3, o: 1, p: 0.4, alt: 'sack' }, { t: 'lantern', a: -2, p: 0.4 }],
  },
  bedrolls: {
    anchor: 'wall',
    pieces: [{ t: 'bedroll', rot: 'along' }, { t: 'bedroll', a: 2, rot: 'along' }, { t: 'sack', a: 1, p: 0.6 }, { t: 'bedroll', a: 4, rot: 'along', p: 0.7 }, { t: 'pot', a: 3, o: 1, p: 0.5 }, { t: 'ashes', a: 2, o: 2, p: 0.5 }, { t: 'bedroll', a: 6, rot: 'along', p: 0.4 }, { t: 'weapon_rack', a: 5, rot: 'wall', p: 0.4, alt: 'sack' }, { t: 'lantern', a: -1, o: 1, p: 0.4 }],
  },
  crates: {
    anchor: 'corner',
    pieces: [{ t: 'crate', alt: 'planks' }, { t: 'barrel', a: 1, alt: 'sack' }, { t: 'trunk', o: 1, p: 0.7, alt: 'sack' }, { t: 'sack', a: 1, o: 1, p: 0.6 }, { t: 'sack', a: 2, p: 0.5 }, { t: 'planks', o: 2, p: 0.4 }, { t: 'pallet', a: 2, o: 1, p: 0.6, alt: 'planks' }, { t: 'keg', a: 3, p: 0.5, alt: 'sack' }, { t: 'crate', a: 3, o: 1, p: 0.4, alt: 'sack' }],
  },
  warehouse: {
    anchor: 'wall',
    pieces: [{ t: 'pallet', alt: 'planks' }, { t: 'pallet', a: 2, p: 0.8, alt: 'planks' }, { t: 'crate', a: 1, o: 1, p: 0.7, alt: 'sack' }, { t: 'barrel', a: 4, p: 0.7, alt: 'sack' }, { t: 'keg', a: 3, o: 1, p: 0.5, alt: 'sack' }, { t: 'sack', o: 1, a: -1, p: 0.6 }, { t: 'planks', o: 2, a: 1, p: 0.4 }],
  },
  barrels: {
    anchor: 'wall',
    pieces: [{ t: 'barrel', alt: 'sack' }, { t: 'keg', a: 1, p: 0.8, alt: 'sack' }, { t: 'barrel', a: 2, p: 0.7, alt: 'sack' }, { t: 'crate', a: -1, p: 0.5, alt: 'planks' }, { t: 'sack', o: 1, p: 0.4 }, { t: 'barrel', a: 3, p: 0.5, alt: 'sack' }, { t: 'keg', a: 2, o: 1, p: 0.4, alt: 'sack' }],
  },
  bonepile: {
    anchor: 'corner',
    pieces: [{ t: 'bones' }, { t: 'skull_pile', a: 1 }, { t: 'bones', o: 1, p: 0.7 }, { t: 'skull_pile', a: 1, o: 1, p: 0.5 }, { t: 'bones', a: 2, p: 0.6 }, { t: 'skull_pile', a: 2, o: 1, p: 0.4 }, { t: 'coffin', a: 3, p: 0.3, alt: 'bones', rot: 'along' }],
    scatter: { t: ['bones', 'rubble'], n: [1, 2], r: 2 },
  },
  skulls: {
    anchor: 'wall',
    pieces: [{ t: 'skull_pile' }, { t: 'candles', a: 1, p: 0.7 }, { t: 'candles', a: -1, p: 0.7 }, { t: 'bones', o: 1, p: 0.5 }, { t: 'skull_pile', a: 2, p: 0.5 }, { t: 'candles', a: 3, p: 0.5 }, { t: 'lantern', a: -2, p: 0.4 }],
  },
  shrine: {
    anchor: 'wall',
    pieces: [{ t: 'statue', alt: 'skull_pile', rot: 'out' }, { t: 'rug', o: 1, rot: 'out', p: 0.8 }, { t: 'candles', a: -1 }, { t: 'candles', a: 1 }, { t: 'urn', a: -2, p: 0.5, alt: 'candles' }, { t: 'urn', a: 2, p: 0.5, alt: 'candles' }, { t: 'lantern', a: 3, p: 0.4 }, { t: 'candles', a: -3, p: 0.5 }, { t: 'sword_mount', a: 0, o: 0, p: 0.4 }],
  },
  altar: {
    anchor: 'wall',
    pieces: [{ t: 'altar', alt: 'sigil', rot: 'out' }, { t: 'rug', o: 1, rot: 'out', p: 0.6 }, { t: 'candles', a: -1 }, { t: 'candles', a: 1 }, { t: 'sigil', o: 2, p: 0.5 }, { t: 'skull_pile', a: 2, p: 0.5 }, { t: 'cauldron', a: -2, p: 0.5, alt: 'bones' }, { t: 'skull_pile', a: -2, o: 1, p: 0.4 }, { t: 'chain', a: 3, p: 0.4 }],
  },
  brew: {
    anchor: 'open',
    pieces: [{ t: 'cauldron', alt: 'bones' }, { t: 'candles', a: 1, o: 1 }, { t: 'bones', a: -1, p: 0.8 }, { t: 'skull_pile', o: 1, p: 0.6 }, { t: 'candles', a: -1, o: -1, p: 0.6 }, { t: 'sigil', o: -1, p: 0.5, alt: 'scorch' }],
  },
  vigil: {
    anchor: 'centre',
    pieces: [{ t: 'skull_pile', alt: 'candles' }, { t: 'candles', a: 1 }, { t: 'candles', a: -1 }, { t: 'candles', o: 1 }, { t: 'candles', o: -1 }],
  },
  ritual: {
    anchor: 'centre',
    pieces: [{ t: 'sigil', alt: 'scorch' }, { t: 'candles', a: 1, o: 1 }, { t: 'candles', a: -1, o: 1 }, { t: 'candles', a: 1, o: -1 }, { t: 'candles', a: -1, o: -1 }],
  },
  collapse: {
    anchor: 'corner',
    pieces: [{ t: 'rubble' }, { t: 'rubble', a: 1 }, { t: 'rubble', o: 1 }, { t: 'broken_pillar', a: 1, o: 1, p: 0.5, alt: 'rubble' }, { t: 'planks', a: 2, p: 0.4 }],
    scatter: { t: ['rubble'], n: [1, 2], r: 2 },
  },
  tombs: {
    anchor: 'corner',
    pieces: [{ t: 'coffin', rot: 'along', alt: 'bones' }, { t: 'gravestone', a: 2, rot: 'out', alt: 'rubble' }, { t: 'lantern', a: -1, p: 0.6 }, { t: 'candles', o: 1, a: 1, p: 0.5 }, { t: 'coffin', a: 4, rot: 'along', p: 0.6, alt: 'bones' }, { t: 'urn', a: 3, o: 1, p: 0.5, alt: 'candles' }, { t: 'cobweb', a: -1, o: 0, p: 0.4 }, { t: 'sword_mount', a: 2, p: 0.35 }],
  },
  graves: {
    anchor: 'corner',
    pieces: [{ t: 'gravestone', rot: 'out', alt: 'bones' }, { t: 'gravestone', a: 2, rot: 'out', p: 0.7, alt: 'rubble' }, { t: 'bones', o: 1, p: 0.6 }, { t: 'candles', a: 1, o: 1, p: 0.4 }, { t: 'gravestone', a: 4, rot: 'out', p: 0.6, alt: 'rubble' }, { t: 'lantern', a: 3, o: 1, p: 0.4 }, { t: 'bones', a: 2, o: 2, p: 0.4 }],
    scatter: { t: ['bones', 'rubble'], n: [0, 1], r: 2 },
  },
  webs: {
    anchor: 'corner',
    pieces: [{ t: 'cobweb' }, { t: 'husk', a: 1, p: 0.6 }, { t: 'bones', a: 1, o: 1, p: 0.5 }, { t: 'husk', o: 1, p: 0.4 }],
    scatter: { t: ['bones'], n: [0, 1], r: 2 },
  },
  mushring: {
    anchor: 'open',
    pieces: [
      { t: 'giant_mushroom', alt: 'mushrooms' },
      { t: 'mushrooms', a: 1, p: 0.8 },
      { t: 'mushrooms', a: -1, p: 0.8 },
      { t: 'mushrooms', o: 1, p: 0.8 },
      { t: 'mushrooms', o: -1, p: 0.8 },
      { t: 'mushrooms', a: 1, o: 1, p: 0.4 },
      { t: 'mushrooms', a: -1, o: -1, p: 0.4 },
    ],
  },
  mushpatch: {
    anchor: 'wall',
    pieces: [{ t: 'mushrooms' }, { t: 'mushrooms', a: 1 }, { t: 'mushrooms', o: 1, p: 0.6 }, { t: 'mushrooms', a: -1, p: 0.5 }],
    scatter: { t: ['mushrooms', 'bones'], n: [0, 1], r: 2 },
  },
  study: {
    anchor: 'wall',
    pieces: [{ t: 'desk', o: 1, alt: 'book_pile', rot: 'wall' }, { t: 'rug', o: 2, rot: 'along', p: 0.7 }, { t: 'candles', a: 1 }, { t: 'book_pile', a: -1 }, { t: 'book_pile', a: 1, o: 2, p: 0.4 }, { t: 'bookshelf', a: 2, rot: 'wall', p: 0.85, alt: 'book_pile' }, { t: 'bookshelf', a: -2, rot: 'wall', p: 0.7, alt: 'book_pile' }, { t: 'lantern', a: 3, p: 0.4 }, { t: 'lectern', a: 1, o: 3, p: 0.4, alt: 'book_pile', rot: 'out' }],
  },
  stacks: {
    anchor: 'wall',
    pieces: [{ t: 'bookshelf', rot: 'wall', alt: 'book_pile' }, { t: 'bookshelf', a: 1, rot: 'wall', alt: 'book_pile' }, { t: 'bookshelf', a: 2, rot: 'wall', p: 0.9, alt: 'book_pile' }, { t: 'bookshelf', a: 3, rot: 'wall', p: 0.6, alt: 'book_pile' }, { t: 'book_pile', o: 1, a: 1, p: 0.7 }, { t: 'candelabra', o: 1, a: -1, p: 0.5, alt: 'candles' }, { t: 'book_pile', o: 1, a: 3, p: 0.5 }],
  },
  fallenshelf: {
    anchor: 'wall',
    pieces: [{ t: 'planks', rot: 'along' }, { t: 'book_pile', a: 1 }, { t: 'book_pile', o: 1 }, { t: 'book_pile', a: -1, o: 1, p: 0.6 }, { t: 'planks', a: 1, o: 1, p: 0.4 }, { t: 'bookshelf', a: 3, rot: 'wall', p: 0.6, alt: 'book_pile' }, { t: 'book_pile', a: 2, o: 2, p: 0.6 }, { t: 'cobweb', a: -2, p: 0.4 }],
    scatter: { t: ['book_pile'], n: [0, 1], r: 2 },
  },
  reading: {
    anchor: 'centre',
    pieces: [{ t: 'rug', rot: 'along' }, { t: 'lectern', o: 1, alt: 'book_pile', rot: 'out' }, { t: 'candles', a: 1, o: 1, p: 0.7 }, { t: 'book_pile', a: -1, o: -1, p: 0.6 }, { t: 'desk', a: -1, o: 1, alt: 'book_pile', rot: 'out', p: 0.6 }, { t: 'candelabra', a: 1, o: -1, p: 0.5, alt: 'candles' }, { t: 'book_pile', a: 1, p: 0.5 }],
  },
  smithy: {
    anchor: 'wall',
    pieces: [{ t: 'anvil', o: 1, alt: 'scorch' }, { t: 'scorch', o: 2 }, { t: 'ingots', a: 1, alt: 'planks' }, { t: 'rubble', a: -1, p: 0.5 }, { t: 'scorch', a: 1, o: 2, p: 0.5 }, { t: 'workbench', a: 3, rot: 'wall', p: 0.7, alt: 'planks' }, { t: 'ingots', a: 2, o: 1, p: 0.7, alt: 'rubble' }, { t: 'cauldron', a: -2, p: 0.5, alt: 'scorch' }, { t: 'chain', a: 4, p: 0.4 }, { t: 'pallet', a: -3, p: 0.4, alt: 'planks' }],
  },
  slag: {
    anchor: 'corner',
    pieces: [{ t: 'rubble' }, { t: 'scorch', a: 1 }, { t: 'scorch', o: 1 }, { t: 'ingots', a: 1, o: 1, p: 0.6, alt: 'rubble' }, { t: 'pallet', a: 2, p: 0.5, alt: 'rubble' }, { t: 'ingots', a: 2, o: 1, p: 0.4, alt: 'scorch' }],
    scatter: { t: ['scorch', 'rubble'], n: [1, 2], r: 2 },
  },
  chains: {
    anchor: 'wall',
    pieces: [{ t: 'chain', rot: 'wall' }, { t: 'bones', o: 1, p: 0.7 }, { t: 'skull_pile', a: 1, p: 0.5 }, { t: 'chain', a: 2, rot: 'wall', p: 0.6 }],
  },
  sludge: {
    anchor: 'corner',
    pieces: [{ t: 'slime' }, { t: 'slime', a: 1 }, { t: 'slime', o: 1 }, { t: 'bones', a: 1, o: 1, p: 0.5 }, { t: 'mushrooms', a: 2, p: 0.4 }, { t: 'grate', o: 2, p: 0.3 }],
  },
  flotsam: {
    anchor: 'wall',
    pieces: [{ t: 'planks', rot: 'along' }, { t: 'keg', a: 1, alt: 'sack' }, { t: 'sack', a: -1, p: 0.6 }, { t: 'rubble', o: 1, p: 0.5 }, { t: 'crate', a: 2, p: 0.4, alt: 'planks' }],
  },
  snowbank: {
    anchor: 'corner',
    pieces: [{ t: 'snow_drift' }, { t: 'snow_drift', a: 1 }, { t: 'snow_drift', o: 1 }, { t: 'snow_drift', a: 2, p: 0.5 }, { t: 'bones', a: 1, o: 1, p: 0.4 }],
  },
  frozencamp: {
    anchor: 'wall',
    pieces: [{ t: 'bedroll', rot: 'along' }, { t: 'ashes', o: 2 }, { t: 'pot', a: 1, o: 2, p: 0.7 }, { t: 'snow_drift', a: -1, p: 0.6 }, { t: 'sack', a: 1, p: 0.5 }],
  },
  icecluster: {
    anchor: 'corner',
    pieces: [{ t: 'crystal', alt: 'snow_drift' }, { t: 'ice_spike', a: 1, p: 0.7, alt: 'snow_drift' }, { t: 'snow_drift', a: 1, o: 1 }, { t: 'snow_drift', o: 2, p: 0.5 }],
  },
  armory: {
    anchor: 'wall',
    pieces: [{ t: 'weapon_rack', rot: 'wall', alt: 'banner' }, { t: 'weapon_rack', a: 2, rot: 'wall', p: 0.8, alt: 'banner' }, { t: 'crate', a: 1, p: 0.5, alt: 'sack' }, { t: 'dummy', o: 2, p: 0.5 }, { t: 'weapon_rack', a: 4, rot: 'wall', p: 0.6, alt: 'banner' }, { t: 'sword_mount', a: 1, p: 0.7, rot: 'wall' }, { t: 'workbench', a: 3, o: 1, p: 0.5, alt: 'sack', rot: 'out' }, { t: 'banner', a: -1, p: 0.6 }, { t: 'crate', a: 3, p: 0.4, alt: 'sack' }],
  },
  mess: {
    anchor: 'open',
    pieces: [{ t: 'table', alt: 'rug', rot: 'along' }, { t: 'pot', a: 1, p: 0.8 }, { t: 'sack', a: -1, p: 0.5 }, { t: 'bones', o: 1, p: 0.4 }, { t: 'keg', a: 2, p: 0.4, alt: 'sack' }, { t: 'table', a: 3, rot: 'along', p: 0.6, alt: 'rug' }, { t: 'barrel', a: -2, p: 0.5, alt: 'sack' }, { t: 'pot', a: 3, o: 1, p: 0.5 }],
  },
  hoard: {
    anchor: 'corner',
    pieces: [{ t: 'gold_pile', alt: 'skull_pile' }, { t: 'bones', a: 1 }, { t: 'skull_pile', o: 1 }, { t: 'gold_pile', a: 1, o: 1, p: 0.7, alt: 'bones' }, { t: 'gold_pile', a: 2, p: 0.5, alt: 'bones' }, { t: 'trunk', a: -1, o: 1, p: 0.5, alt: 'sack' }, { t: 'dragon_bones', a: 3, p: 0.3, alt: 'bones' }],
    scatter: { t: ['bones', 'rubble'], n: [1, 2], r: 2 },
  },
  crystals: {
    anchor: 'corner',
    pieces: [{ t: 'crystal', alt: 'rubble' }, { t: 'crystal', a: 1, p: 0.6, alt: 'rubble' }, { t: 'rubble', o: 1 }, { t: 'broken_pillar', a: 1, o: 1, p: 0.3, alt: 'rubble' }],
  },
  overgrowth: {
    anchor: 'wall',
    pieces: [{ t: 'vines', rot: 'wall', alt: 'bush' }, { t: 'bush', a: 1 }, { t: 'bush', o: 1, p: 0.6 }, { t: 'mushrooms', a: 1, o: 1, p: 0.5 }, { t: 'vines', a: 2, rot: 'wall', p: 0.5 }, { t: 'gnarled_tree', a: 3, p: 0.6, alt: 'bush' }, { t: 'bush', a: 2, o: 2, p: 0.5 }, { t: 'mushrooms', a: -1, o: 1, p: 0.4 }],
  },
  toppled: {
    anchor: 'wall',
    pieces: [{ t: 'fallen_column', o: 1, rot: 'along', alt: 'rubble' }, { t: 'rubble', a: 1 }, { t: 'rubble', a: -1, o: 1, p: 0.5 }, { t: 'bush', a: 2, o: 1, p: 0.4 }],
  },
  deadfall: {
    anchor: 'open',
    pieces: [{ t: 'log', alt: 'bush', rot: 'along' }, { t: 'mushrooms', a: 1 }, { t: 'mushrooms', o: 1, p: 0.6 }, { t: 'bush', a: -1, p: 0.6 }, { t: 'gnarled_tree', a: 2, o: 1, p: 0.5, alt: 'bush' }, { t: 'bush', a: 2, p: 0.5 }, { t: 'mushrooms', a: -2, o: 1, p: 0.4 }],
  },
  reedbed: {
    anchor: 'wall',
    pieces: [{ t: 'reeds' }, { t: 'reeds', a: 1 }, { t: 'reeds', o: 1 }, { t: 'reeds', a: -1, p: 0.6 }, { t: 'mushrooms', a: 1, o: 1, p: 0.5 }, { t: 'gnarled_tree', a: 3, p: 0.5, alt: 'reeds' }, { t: 'reeds', a: 2, o: 1, p: 0.6 }, { t: 'bush', a: -2, p: 0.4 }],
  },
  boulders: {
    anchor: 'corner',
    pieces: [{ t: 'boulder', alt: 'rubble' }, { t: 'rubble', a: 1 }, { t: 'rubble', o: 1 }, { t: 'snow_drift', a: 1, o: 1, p: 0.5 }, { t: 'boulder', a: 2, p: 0.5, alt: 'rubble' }, { t: 'gnarled_tree', a: 3, p: 0.4, alt: 'snow_drift' }, { t: 'boulder', a: 3, o: 1, p: 0.3, alt: 'rubble' }, { t: 'snow_drift', a: 2, o: 2, p: 0.5 }],
  },
  reef: {
    anchor: 'corner',
    pieces: [{ t: 'coral', alt: 'rubble' }, { t: 'shell_pile', a: 1 }, { t: 'kelp', o: 1, p: 0.7 }, { t: 'glow_anemone', a: 1, o: 1, p: 0.4 }, { t: 'shell_pile', a: 2, o: 1, p: 0.4 }, { t: 'coral', a: 3, p: 0.4, alt: 'rubble' }],
    scatter: { t: ['shell_pile'], n: [0, 1], r: 2 },
  },
  wreckage: {
    anchor: 'wall',
    pieces: [{ t: 'anchor', alt: 'chain', rot: 'wall' }, { t: 'chain', a: 1, rot: 'wall', p: 0.7 }, { t: 'sunken_chest', o: 1, a: 2, p: 0.6, alt: 'planks' }, { t: 'planks', a: -1, o: 1, rot: 'along', p: 0.6 }, { t: 'barrel', a: 3, p: 0.4, alt: 'planks' }, { t: 'shell_pile', a: -2, p: 0.5 }],
  },
  tidepool: {
    anchor: 'open',
    pieces: [{ t: 'giant_clam', alt: 'shell_pile' }, { t: 'glow_anemone', a: 1, p: 0.4 }, { t: 'shell_pile', o: 1, p: 0.7 }, { t: 'kelp', a: -1, o: 1, p: 0.5 }, { t: 'coral', a: 2, o: -1, p: 0.4, alt: 'shell_pile' }],
  },
  drownedshrine: {
    anchor: 'wall',
    pieces: [{ t: 'drowned_statue', alt: 'shell_pile', rot: 'out' }, { t: 'glow_anemone', a: -1, p: 0.8 }, { t: 'glow_anemone', a: 1, p: 0.8 }, { t: 'shell_pile', o: 1, p: 0.6 }, { t: 'kelp', a: 2, p: 0.5 }, { t: 'sunken_altar', a: -3, p: 0.3, alt: 'shell_pile' }],
  },
  // The necropolis
  jars: {
    anchor: 'wall',
    pieces: [{ t: 'canopic_jar', alt: 'candles' }, { t: 'canopic_jar', a: 1, alt: 'candles' }, { t: 'canopic_jar', a: 2, p: 0.8, alt: 'candles' }, { t: 'burial_goods', o: 1, p: 0.5, alt: 'candles' }, { t: 'canopic_jar', a: 3, p: 0.5, alt: 'candles' }, { t: 'sand_drift', a: -1, p: 0.4 }],
  },
  cases: {
    anchor: 'wall',
    pieces: [{ t: 'burial_case', rot: 'out', alt: 'bones' }, { t: 'burial_case', a: 2, rot: 'out', p: 0.85, alt: 'bones' }, { t: 'canopic_jar', a: 1, o: 1, p: 0.5, alt: 'candles' }, { t: 'burial_case', a: 4, rot: 'out', p: 0.5, alt: 'bones' }, { t: 'scarab_cluster', o: 1, a: 3, p: 0.5 }, { t: 'sand_drift', a: -1, o: 1, p: 0.4 }],
  },
  stelae: {
    anchor: 'wall',
    pieces: [{ t: 'stele', rot: 'out', alt: 'rubble' }, { t: 'stele', a: 2, rot: 'out', p: 0.8, alt: 'rubble' }, { t: 'brazier', o: 1, a: 1, p: 0.6, alt: 'candles' }, { t: 'stele', a: 4, rot: 'out', p: 0.5, alt: 'rubble' }, { t: 'burial_goods', o: 1, a: 3, p: 0.4 }],
  },
  biers: {
    anchor: 'wall',
    pieces: [{ t: 'bier', rot: 'along', alt: 'bones' }, { t: 'brazier', a: 2, alt: 'candles' }, { t: 'brazier', a: -2, p: 0.6, alt: 'candles' }, { t: 'burial_goods', o: 2, p: 0.6 }, { t: 'canopic_jar', a: 3, o: 1, p: 0.5, alt: 'candles' }, { t: 'scarab_cluster', a: -1, o: 2, p: 0.4 }],
  },
  sarcophagi: {
    anchor: 'corner',
    pieces: [{ t: 'sarcophagus', rot: 'along', alt: 'bones' }, { t: 'canopic_jar', a: 2, alt: 'candles' }, { t: 'stele', o: 1, a: 3, p: 0.5, alt: 'rubble' }, { t: 'sarcophagus', a: 4, rot: 'along', p: 0.5, alt: 'bones' }, { t: 'burial_goods', o: 2, a: 1, p: 0.5 }, { t: 'scarab_cluster', o: 1, p: 0.4 }],
  },
  offerings: {
    anchor: 'wall',
    pieces: [{ t: 'burial_goods' }, { t: 'canopic_jar', a: 1, alt: 'candles' }, { t: 'brazier', a: -1, p: 0.6, alt: 'candles' }, { t: 'burial_goods', a: 2, p: 0.6 }, { t: 'rug', o: 1, p: 0.4 }],
  },
  sandfall: {
    anchor: 'corner',
    pieces: [{ t: 'sand_drift' }, { t: 'sand_drift', a: 1 }, { t: 'sand_drift', o: 1 }, { t: 'broken_pillar', a: 1, o: 1, p: 0.5, alt: 'rubble' }, { t: 'scarab_cluster', a: 2, p: 0.5 }, { t: 'sand_drift', a: 2, o: 1, p: 0.5 }],
    scatter: { t: ['sand_drift', 'bones'], n: [0, 1], r: 2 },
  },
  beetles: {
    anchor: 'open',
    pieces: [{ t: 'scarab_cluster' }, { t: 'sand_drift', a: 1, p: 0.6 }, { t: 'bones', o: 1, p: 0.6 }, { t: 'scarab_cluster', a: -1, o: -1, p: 0.6 }, { t: 'skull_pile', a: 1, o: 1, p: 0.4 }],
  },
  cage: {
    anchor: 'wall',
    pieces: [{ t: 'cage', alt: 'chain', rot: 'out' }, { t: 'bones', o: 1 }, { t: 'skull_pile', a: 1, o: 1, p: 0.5 }, { t: 'chain', a: 1, rot: 'wall', p: 0.6 }, { t: 'cage', a: 2, p: 0.6, alt: 'chain' }, { t: 'bones', a: 2, o: 1, p: 0.5 }, { t: 'iron_bars', a: 4, p: 0.4, alt: 'chain', rot: 'along' }],
  },
};

const L = (color: number, gain: number): Purpose['light'] => ({ color, gain });
const NOFIGHT: RoomRole[] = ['entrance', 'treasure'];

/** Purposes shared by several themes. */
const P = {
  camp: (w = 1): Purpose => ({ id: 'camp', w, v: ['camp', 'bedrolls', 'barrels'], density: 1.1, light: L(0xff8a3a, 1.1) }),
  storeroom: (w = 1): Purpose => ({ id: 'storeroom', w, v: ['crates', 'barrels'], density: 1.2, light: L(0xffb868, 1.0) }),
  ossuary: (w = 1): Purpose => ({ id: 'ossuary', w, v: ['bonepile', 'skulls'], density: 1.0, light: L(0xc8d8b0, 0.85) }),
  den: (w = 1): Purpose => ({ id: 'den', w, v: ['bonepile', 'collapse'], density: 0.9, light: L(0xc08a60, 0.8) }),
  nest: (w = 1): Purpose => ({ id: 'nest', w, v: ['webs', 'bonepile'], density: 1.0, light: L(0x9ad06a, 0.75) }),
  collapsed: (w = 1): Purpose => ({ id: 'collapsed', w, v: ['collapse'], density: 0.8, light: L(0xd8c0a0, 0.9) }),
  shrine: (w = 1): Purpose => ({ id: 'shrine', w, v: ['shrine', 'vigil'], density: 0.9, light: L(0x9ab8ff, 1.15) }),
  barracks: (w = 1): Purpose => ({ id: 'barracks', w, v: ['bedrolls', 'barrels'], density: 1.1, light: L(0xffa040, 1.05) }),
  warehouse: (w = 1): Purpose => ({ id: 'warehouse', w, v: ['warehouse', 'crates', 'barrels'], density: 1.25, light: L(0xffb868, 1.0) }),
};

export const THEME_DRESS: Record<ThemeId, ThemeDress> = {
  warrens: {
    purposes: [P.camp(1.2), { id: 'larder', w: 1, v: ['bonepile', 'barrels', 'crates'], density: 1.1, light: L(0xd09060, 0.9) }, P.storeroom(0.8), { id: 'shroomery', w: 0.9, v: ['mushpatch', 'mushring'], density: 1.0, light: L(0x7ae0a0, 0.9) }, P.den(0.8)],
    touch: ['rubble', 'bones'],
    mirror: false,
  },
  crypt: {
    purposes: [P.ossuary(1.2), P.shrine(1.1), { id: 'tomb', w: 1, v: ['tombs', 'graves', 'webs', 'collapse'], density: 0.8, light: L(0x8aa0c8, 0.85) }, { id: 'reliquary', w: 0.7, v: ['skulls', 'shrine'], density: 1.1, light: L(0xffd890, 1.05), roles: NOFIGHT }],
    touch: ['cobweb', 'rubble'],
    mirror: true,
  },
  depths: {
    purposes: [P.collapsed(1.1), { id: 'grotto', w: 1, v: ['crystals', 'collapse'], density: 1.0, light: L(0x70d0ff, 1.1) }, { id: 'prison', w: 0.9, v: ['chains', 'bonepile'], density: 1.0, light: L(0xb06050, 0.8) }, P.camp(0.7)],
    touch: ['rubble', 'bones', 'sack', 'chain'],
    mirror: false,
  },
  sewers: {
    purposes: [{ id: 'cistern', w: 1.1, v: ['sludge', 'flotsam'], density: 0.9, light: L(0x60c0b0, 0.9) }, P.storeroom(1), P.nest(0.9), { id: 'shroomery', w: 0.7, v: ['mushpatch', 'sludge'], density: 1.0, light: L(0x7ae0a0, 0.9) }],
    touch: ['slime', 'cobweb'],
    mirror: true,
  },
  fungal: {
    purposes: [{ id: 'grove', w: 1.2, v: ['mushring', 'mushpatch'], density: 1.1, light: L(0x58f0c0, 1.0) }, P.nest(1), { id: 'rot', w: 0.9, v: ['mushpatch', 'bonepile'], density: 0.9, light: L(0xa0d060, 0.85) }, P.camp(0.5)],
    touch: ['mushrooms', 'cobweb'],
    mirror: false,
  },
  hold: {
    purposes: [{ id: 'barracks', w: 1.2, v: ['bedrolls', 'armory', 'barrels', 'mess'], density: 1.25, light: L(0xffa040, 1.05) }, { id: 'armory', w: 1, v: ['armory', 'crates'], density: 1.3, light: L(0xffb050, 1.05), roles: NOFIGHT }, P.warehouse(1), { id: 'mess', w: 0.9, v: ['mess', 'barrels'], density: 1.2, light: L(0xffa050, 1.1) }, P.shrine(0.5)],
    touch: ['sack', 'rubble'],
    mirror: true,
  },
  library: {
    purposes: [{ id: 'archive', w: 1.2, v: ['stacks', 'fallenshelf', 'study'], density: 1.3, light: L(0xffd090, 1.0) }, { id: 'study', w: 1, v: ['study', 'reading', 'stacks'], density: 1.2, light: L(0xffe0a8, 1.1) }, P.shrine(0.8), { id: 'ruined_stacks', w: 0.9, v: ['fallenshelf', 'collapse', 'webs'], density: 0.9, light: L(0xa8b0d0, 0.8) }],
    touch: ['cobweb', 'book_pile'],
    mirror: true,
  },
  foundry: {
    purposes: [{ id: 'smithy', w: 1.2, v: ['smithy', 'slag'], density: 1.3, light: L(0xff6a20, 1.2) }, P.warehouse(1), { id: 'slagpit', w: 0.9, v: ['slag', 'collapse'], density: 0.9, light: L(0xff8040, 1.0) }, P.barracks(0.6)],
    touch: ['rubble', 'scorch'],
    mirror: true,
  },
  ice: {
    purposes: [{ id: 'camp', w: 1, v: ['frozencamp', 'snowbank'], density: 1.0, light: L(0xff9a50, 1.05) }, { id: 'crystal_cave', w: 1.1, v: ['icecluster', 'snowbank'], density: 1.0, light: L(0x80d8ff, 1.1) }, { id: 'drifts', w: 1, v: ['snowbank'], density: 0.8, light: L(0xc8e8ff, 0.9) }, P.den(0.8)],
    touch: ['snow_drift'],
    mirror: false,
  },
  forest: {
    purposes: [P.camp(1), { id: 'grove', w: 1.1, v: ['mushring', 'deadfall', 'overgrowth'], density: 1.2, light: L(0x80e0a0, 0.95) }, P.den(0.9), { id: 'thicket', w: 1, v: ['overgrowth', 'deadfall'], density: 1.3, light: L(0xa0c070, 0.9) }],
    touch: ['bush'],
    mirror: false,
  },
  marsh: {
    purposes: [P.camp(0.9), { id: 'reedbed', w: 1.2, v: ['reedbed', 'mushpatch', 'deadfall'], density: 1.2, light: L(0x90c890, 0.9) }, P.den(0.9), { id: 'flooded', w: 0.9, v: ['reedbed', 'flotsam'], density: 0.9, light: L(0x60b0b0, 0.9) }],
    touch: ['reeds'],
    mirror: false,
  },
  peaks: {
    purposes: [P.camp(1), { id: 'rockfall', w: 1.1, v: ['boulders', 'collapse'], density: 1.2, light: L(0xd8d0c0, 0.95) }, { id: 'den', w: 1, v: ['bonepile', 'snowbank'], density: 0.9, light: L(0xc0a080, 0.85) }],
    touch: ['snow_drift', 'rubble'],
    mirror: false,
  },
  hell: {
    purposes: [{ id: 'sacrifice', w: 1.2, v: ['altar', 'ritual', 'brew'], density: 1.2, light: L(0xff3a2a, 1.1) }, { id: 'prison', w: 1, v: ['cage', 'chains'], density: 1.2, light: L(0xc05040, 0.85) }, P.ossuary(1), P.shrine(0.5)],
    touch: ['bones', 'chain'],
    mirror: true,
  },
  lair: {
    purposes: [{ id: 'hoard', w: 1.1, v: ['hoard', 'bonepile'], density: 1.0, light: L(0xffc850, 1.1) }, P.den(1.1), P.ossuary(0.8), P.collapsed(0.7)],
    touch: ['bones', 'rubble'],
    mirror: false,
  },
  drowned: {
    purposes: [{ id: 'reef', w: 1.2, v: ['reef', 'tidepool'], density: 1.1, light: L(0x40e0d0, 1.0) }, { id: 'wreck', w: 1, v: ['wreckage', 'reef'], density: 1.0, light: L(0x70b8b0, 0.85) }, { id: 'sanctuary', w: 1, v: ['drownedshrine', 'tidepool'], density: 0.9, light: L(0x60f0e0, 1.15) }, { id: 'tidepools', w: 0.9, v: ['tidepool', 'reef'], density: 1.0, light: L(0x50e8d8, 1.0) }],
    touch: ['shell_pile', 'kelp'],
    mirror: true,
  },
  necropolis: {
    purposes: [
      { id: 'burial', w: 1.3, v: ['sarcophagi', 'cases', 'jars'], density: 1.0, light: L(0xffc070, 1.0) },
      { id: 'embalming', w: 0.9, v: ['biers', 'jars', 'offerings'], density: 1.1, light: L(0xffb060, 1.05) },
      { id: 'frieze', w: 0.9, v: ['stelae', 'offerings'], density: 0.9, light: L(0x70d8c8, 1.0) },
      { id: 'sanded', w: 1, v: ['sandfall', 'beetles', 'collapse'], density: 0.8, light: L(0xe0c080, 0.9) },
      { id: 'reliquary', w: 0.7, v: ['offerings', 'jars', 'stelae'], density: 1.1, light: L(0xffd070, 1.1), roles: NOFIGHT },
    ],
    touch: ['sand_drift', 'bones', 'scarab_cluster'],
    mirror: true,
  },
  ruin: {
    purposes: [{ id: 'overgrown', w: 1.2, v: ['overgrowth', 'mushpatch', 'graves'], density: 1.1, light: L(0x90d090, 0.95) }, { id: 'toppled', w: 1, v: ['toppled', 'collapse'], density: 0.9, light: L(0xd8c8a8, 0.95) }, P.camp(0.8), P.shrine(0.7)],
    touch: ['vines', 'rubble'],
    mirror: false,
  },
};

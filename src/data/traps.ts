import type { DamageType, ThemeId } from '../core/types';

/**
 * Traps (SRD 5.2.1, "Traps"): the example traps except the Poisoned Needle (no traps on chests for now).
 * One table per trap with the SRD's four level tiers (1-4, 5-10, 11-16, 17-20), picked by floor depth.
 * All numbers (save DCs, damage, areas) are the SRD's. Player-facing text is our own and short.
 *
 * Simplifications for the grid (one cell is 5 ft):
 * - Collapsing Roof: "the unstable section" is the 3x3 cells around the trip wire; the rubble does not become Difficult Terrain.
 * - Fire-Casting Statue: the statue is not drawn. Its cone starts on the pressure plate and points the way the creature was
 *   walking (15, 30, 60 or 120 ft = 3, 6, 12 or 24 cells). It does not fire again at the start of a turn, only when a creature
 *   steps on the plate (it resets, so it stays live).
 * - Poisoned Darts: only the creature on the plate is in the darts' path. The plate works three times.
 * - Rolling Stone: a line of 12 cells (60 ft) from the plate, the way the creature was walking, stopping at walls. Everything in
 *   the line makes the save; the stone is not a creature (no initiative, cannot be slowed or destroyed). Floors 11 and deeper only.
 * - The pits have no save (as in the SRD) and the lid stays open afterwards. The creature climbs out at once and its move ends.
 * - Detect DCs are the pressure plate / lid / wire DCs (the statue's glyph DC 10 is not used). The hero notices with passive Perception
 *   (the SRD asks for Investigation on pits and the stone; the game has one passive score).
 * - Falling Net: HOUSE RULE. Restraint means nothing outside a fight (nobody has a turn to waste), so out of combat the net is a
 *   weighted net that does bludgeoning damage (`outDice`, Dexterity save negates). Inside a fight it restrains as in the SRD.
 *   Other conditions (the stone's Prone) are not applied out of combat either.
 * - Lingering effects: HOUSE RULE (TRAP_LINGER). A few traps, rarely, leave a short condition on the hero that rides into the next
 *   fight (Poisoned darts, a Slowed limb from the net). It runs out after a few rounds of that fight, or at any rest.
 * - Glyphs: HOUSE RULE, after the SRD's Glyph of Warding. Three warding glyphs that strike the mind: the Glyph of Dread (Wisdom), the Glyph
 *   of Mazes (Intelligence, and it can leave the hero slowed) and the Glyph of Binding (Charisma). They hit only the creature on them, half on a
 *   save. They are unpicked with Arcana, Religion or the hero's own spellcasting, whichever is best (or Sleight of Hand, src/rules/traps.ts).
 * - Disarm: HOUSE RULE. The SRD disarms by cutting a wire, wedging a spike or defacing a glyph, with no check. Here that is one
 *   Dexterity (Sleight of Hand) check against the trap's own detect DC, and a failed check sets the trap off on the
 *   disarmer (no second try).
 */

export type TrapId = 'dreadGlyph' | 'mazeGlyph' | 'soulGlyph' | 'collapsingRoof' | 'fallingNet' | 'fireStatue' | 'hiddenPit' | 'poisonedDarts' | 'rollingStone' | 'spikedPit';

/** One SRD level tier of a trap. */
export interface TrapTier {
  /** Save DC (Dexterity), or for the Falling Net the Net's DC (also the Athletics escape check). Pits have none. */
  dc: number;
  /** Damage dice (per dart for the darts; the fall for the spiked pit). */
  dice: string;
  /** The spiked pit's spikes (piercing). */
  spikes?: string;
  /** Area: burst radius, cone length or line length, in cells. */
  cells?: number;
  /** Pit depth in feet, for the text. */
  feet?: number;
  /** HOUSE RULE: damage dice out of combat for a trap that only holds in a fight (the Falling Net). */
  outDice?: string;
}

/** A rare condition a trap leaves on the hero out of combat (HOUSE RULE). Tunable: change `chance` (0..1) or the effect. */
export interface TrapLinger {
  /** Chance (0..1) that a hero who was hurt by the trap carries the effect. */
  chance: number;
  condition: 'poisoned' | 'slowed';
  /** Rounds it lasts once a fight starts (it does not tick while exploring). */
  rounds: number;
  /** Short log line. */
  text: string;
}

/** Which traps linger, and how often. About one trap in eight that hurts the hero out of combat leaves something behind. */
export const TRAP_LINGER: Partial<Record<TrapId, TrapLinger>> = {
  mazeGlyph: { chance: 0.15, condition: 'slowed', rounds: 5, text: 'Your thoughts drag. You are slowed.' },
  fallingNet: { chance: 0.12, condition: 'slowed', rounds: 5, text: 'You are bruised and slowed.' },
  poisonedDarts: { chance: 0.15, condition: 'poisoned', rounds: 10, text: 'The poison lingers. You are poisoned.' },
}

export interface TrapDef {
  id: TrapId;
  name: string;
  /** Floor depth from which it is placed. */
  minDepth: number;
  damageType: DamageType;
  /** What the creature that sets it off is up against. */
  shape: 'self' | 'burst' | 'cone' | 'line';
  /** Whether the victims make a save (Dexterity unless `ability` says otherwise). */
  save: boolean;
  ability?: 'wis' | 'int' | 'cha';
  /** A magic glyph: Arcana, Religion or spellcasting can unpick it. */
  glyph?: boolean;
  /** How often it is drawn against the other traps (1). */
  weight?: number;
  halfOnSave: boolean;
  /** The condition a failed save puts on the victim. */
  condition?: 'restrained' | 'prone';
  /** How often it can go off (the darts three times, the statue every time). */
  charges: number;
  /** The pit climbs the creature out and ends its move. */
  pit: boolean;
  detectDc: number;
  /** HOUSE RULE: Sleight of Hand DC to disarm (see above). */
  disarmDc: number;
  /** Short player-facing line. */
  blurb: string;
  /** Tiers 0..3 for floors 1-4, 5-10, 11-16, 17-20 (null: the trap is not used at that tier). */
  tiers: readonly (TrapTier | null)[];
}

const glyph = (id: TrapId, name: string, ability: 'wis' | 'int' | 'cha', damageType: DamageType, blurb: string): TrapDef => ({
  id,
  name,
  minDepth: 1,
  damageType,
  shape: 'self',
  save: true,
  ability,
  glyph: true,
  weight: 1.5,
  halfOnSave: true,
  charges: 1,
  pit: false,
  detectDc: 14,
  disarmDc: 14,
  blurb,
  tiers: [
    { dc: 13, dice: '2d10' },
    { dc: 15, dice: '4d10' },
    { dc: 16, dice: '10d10' },
    { dc: 17, dice: '16d10' },
  ],
});

export const TRAPS: readonly TrapDef[] = [
  glyph('dreadGlyph', 'Glyph of Dread', 'wis', 'psychic', 'A rune fills your head with terror.'),
  glyph('mazeGlyph', 'Glyph of Mazes', 'int', 'psychic', 'A rune twists your thoughts in knots.'),
  glyph('soulGlyph', 'Glyph of Binding', 'cha', 'force', 'A rune tears at your very self.'),
  {
    id: 'collapsingRoof',
    name: 'Collapsing Roof',
    minDepth: 1,
    damageType: 'bludgeoning',
    shape: 'burst',
    save: true,
    halfOnSave: true,
    charges: 1,
    pit: false,
    detectDc: 11,
    disarmDc: 11,
    blurb: 'A tripwire brings the ceiling down.',
    tiers: [
      { dc: 13, dice: '2d10', cells: 1 },
      { dc: 15, dice: '4d10', cells: 1 },
      { dc: 17, dice: '10d10', cells: 1 },
      { dc: 19, dice: '18d10', cells: 1 },
    ],
  },
  {
    id: 'fallingNet',
    name: 'Falling Net',
    minDepth: 1,
    damageType: 'bludgeoning',
    shape: 'self',
    save: true,
    halfOnSave: false,
    condition: 'restrained',
    charges: 1,
    pit: false,
    detectDc: 11,
    disarmDc: 11,
    blurb: 'A tripwire drops a heavy net.',
    // The DC is both the Dexterity save and (in a fight) the Strength (Athletics) check to get out. Out of a fight: outDice.
    tiers: [
      { dc: 10, dice: '0', outDice: '2d6' },
      { dc: 12, dice: '0', outDice: '4d6' },
      { dc: 14, dice: '0', outDice: '8d6' },
      { dc: 16, dice: '0', outDice: '12d6' },
    ],
  },
  {
    id: 'fireStatue',
    name: 'Fire-Casting Statue',
    minDepth: 1,
    damageType: 'fire',
    shape: 'cone',
    save: true,
    halfOnSave: true,
    charges: Number.POSITIVE_INFINITY,
    pit: false,
    detectDc: 15,
    disarmDc: 15,
    blurb: 'A pressure plate. A statue breathes at you.',
    tiers: [
      { dc: 15, dice: '2d10', cells: 3 },
      { dc: 15, dice: '4d10', cells: 6 },
      { dc: 15, dice: '10d10', cells: 12 },
      { dc: 15, dice: '18d10', cells: 24 },
    ],
  },
  {
    id: 'hiddenPit',
    name: 'Hidden Pit',
    minDepth: 1,
    damageType: 'bludgeoning',
    shape: 'self',
    save: false,
    halfOnSave: false,
    charges: 1,
    pit: true,
    detectDc: 15,
    disarmDc: 15,
    blurb: 'A trapdoor in the floor.',
    tiers: [
      { dc: 0, dice: '1d6', feet: 10 },
      { dc: 0, dice: '3d6', feet: 30 },
      { dc: 0, dice: '6d6', feet: 60 },
      { dc: 0, dice: '12d6', feet: 120 },
    ],
  },
  {
    id: 'poisonedDarts',
    name: 'Poisoned Darts',
    minDepth: 1,
    damageType: 'poison',
    shape: 'self',
    save: true,
    halfOnSave: false,
    charges: 3,
    pit: false,
    detectDc: 15,
    disarmDc: 15,
    blurb: 'A pressure plate. Darts fly from the walls.',
    // Dice per dart; 1d3 darts hit a creature that fails the save.
    tiers: [
      { dc: 13, dice: '1d6' },
      { dc: 13, dice: '2d6' },
      { dc: 13, dice: '4d6' },
      { dc: 13, dice: '7d6' },
    ],
  },
  {
    id: 'rollingStone',
    name: 'Rolling Stone',
    minDepth: 11,
    damageType: 'bludgeoning',
    shape: 'line',
    save: true,
    halfOnSave: false,
    condition: 'prone',
    charges: 1,
    pit: false,
    detectDc: 15,
    disarmDc: 15,
    blurb: 'A pressure plate. A boulder rolls out.',
    tiers: [null, null, { dc: 15, dice: '10d10', cells: 12 }, { dc: 15, dice: '10d10', cells: 12 }],
  },
  {
    id: 'spikedPit',
    name: 'Spiked Pit',
    minDepth: 1,
    damageType: 'bludgeoning',
    shape: 'self',
    save: false,
    halfOnSave: false,
    charges: 1,
    pit: true,
    detectDc: 15,
    disarmDc: 15,
    blurb: 'A trapdoor over sharp spikes.',
    tiers: [
      { dc: 0, dice: '1d6', spikes: '2d8', feet: 10 },
      { dc: 0, dice: '3d6', spikes: '3d8', feet: 30 },
      { dc: 0, dice: '6d6', spikes: '8d8', feet: 60 },
      { dc: 0, dice: '12d6', spikes: '13d8', feet: 120 },
    ],
  },
];

export function trapDef(id: TrapId): TrapDef {
  const d = TRAPS.find((t) => t.id === id);
  if (!d) throw new Error(`Unknown trap ${id}`);
  return d;
}

/** The SRD tier for a floor: 0 for floors 1-4, 1 for 5-10, 2 for 11-16, 3 for 17-20. */
export function trapTierIndex(depth: number): 0 | 1 | 2 | 3 {
  return depth <= 4 ? 0 : depth <= 10 ? 1 : depth <= 16 ? 2 : 3;
}

/** The traps that can be placed on a floor of this depth (those with a tier for it). */
export function trapsForDepth(depth: number): TrapDef[] {
  const tier = trapTierIndex(depth);
  return TRAPS.filter((t) => depth >= t.minDepth && t.tiers[tier] !== null && t.tiers[tier] !== undefined);
}

/**
 * HOUSE RULE: theme variants for variety, with the same numbers. The statue breathes frost on the ice floors, lightning in the
 * foundry, acid in the sewers and marsh, necrotic energy in the crypt. The sewers' darts are acid.
 */
export function trapVariant(id: TrapId, theme: ThemeId): { name: string; damageType: DamageType } {
  const def = trapDef(id);
  if (id === 'fireStatue') {
    switch (theme) {
      case 'ice':
        return { name: 'Frost-Casting Statue', damageType: 'cold' };
      case 'foundry':
        return { name: 'Lightning-Casting Statue', damageType: 'lightning' };
      case 'sewers':
      case 'marsh':
        return { name: 'Acid-Casting Statue', damageType: 'acid' };
      case 'crypt':
      case 'necropolis':
        return { name: 'Death-Casting Statue', damageType: 'necrotic' };
      default:
        break;
    }
  }
  if (id === 'hiddenPit' && theme === 'necropolis') return { name: 'Sand Pit', damageType: def.damageType };
  if (id === 'poisonedDarts' && theme === 'sewers') return { name: 'Acid Darts', damageType: 'acid' };
  return { name: def.name, damageType: def.damageType };
}

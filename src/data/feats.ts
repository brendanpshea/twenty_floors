import type { Ability, PassiveEffect } from '../core/types';

/**
 * Feats a hero may take instead of an Ability Score Improvement. These are OUR OWN feats (original names and wording).
 * The registry with the rules around it (prerequisites, offers, effects) is src/rules/feats.ts; this file is plain data.
 */
export interface FeatDef {
  id: string;
  name: string;
  /** One short, plain line. */
  summary: string;
  /** The abilities the feat's +1 may go to (the player picks when there are two). Absent: no +1. */
  abilityOptions?: Ability[];
  /** Unshakable: the +1 goes to an ability of the player's choice that gains saving throw proficiency. */
  chooseSave?: boolean;
  /** Hidden combat flags the feat grants (see util.hasFlag). */
  flags?: string[];
  /** Item-style passives the feat grants (see creaturePassives). */
  passives?: PassiveEffect[];
  /** False: in the registry but not offered. */
  implemented: boolean;
}

/** The general feats. Style feats and origin feats are added by the rules from the fighting styles and the origin feats. */
export const GENERAL_FEATS: FeatDef[] = [
  { id: 'deadeye', name: 'Deadeye', summary: 'Ranged weapon attacks ignore cover, long range and nearby foes.', abilityOptions: ['dex'], flags: ['deadeye'], implemented: true },
  { id: 'twin_blades', name: 'Twin Blades', summary: '+1 AC with a weapon in each hand. The off-hand weapon needn’t be Light.', abilityOptions: ['str', 'dex'], implemented: true },
  { id: 'ironclad', name: 'Ironclad', summary: 'In heavy armor, weapon damage you take drops by your proficiency bonus.', abilityOptions: ['str', 'con'], implemented: true },
  { id: 'fleetfoot', name: 'Fleetfoot', summary: '+10 ft speed. Foes you attacked this turn can’t hit you as you leave.', abilityOptions: ['dex'], flags: ['fleetfoot'], passives: [{ type: 'speedBonus', cells: 2 }], implemented: true },
  { id: 'enduring', name: 'Enduring', summary: '+2 hit points per level, now and on each new level.', implemented: true },
  { id: 'unshakable', name: 'Unshakable', summary: 'Gain a saving throw proficiency. Take again for another.', chooseSave: true, implemented: true },
  { id: 'sharp_eyes', name: 'Sharp Eyes', summary: '+5 to passive Perception and Investigation.', abilityOptions: ['int', 'wis'], implemented: true },
  { id: 'rally', name: 'Rally', summary: 'After each rest, you and your companion gain temp HP (level + Wis or Cha).', abilityOptions: ['wis', 'cha'], implemented: true },
  { id: 'battle_bond', name: 'Battle Bond', summary: 'Your companion gets +1 AC and +1 to hit, and returns on a short rest.', implemented: true },
  // Stage 2.
  { id: 'heavy_hitter', name: 'Heavy Hitter', summary: 'Once a turn, a Heavy weapon hit adds your proficiency bonus. A crit or kill grants a bonus-action attack.', abilityOptions: ['str'], flags: ['heavyHitter'], implemented: true },
  { id: 'long_reach', name: 'Long Reach', summary: 'Spear, staff or polearm: a bonus-action butt strike, and a reaction strike on foes entering your reach.', abilityOptions: ['str'], flags: ['longReach'], implemented: true },
  { id: 'bulwark', name: 'Bulwark', summary: 'With a shield, shove a foe you hit with no action. Dex saves for half damage take none.', abilityOptions: ['str'], flags: ['bulwarkSave'], implemented: true },
  { id: 'warden', name: 'Warden', summary: 'Your opportunity attacks stop foes, Disengage won’t save them, and you strike whoever attacks your allies.', abilityOptions: ['str', 'dex'], flags: ['warden'], implemented: true },
  { id: 'steady_focus', name: 'Steady Focus', summary: 'Advantage to keep concentration. Your opportunity attacks may be attack cantrips.', abilityOptions: ['int', 'wis', 'cha'], flags: ['steadyFocus'], implemented: true },
  { id: 'guarded_mind', name: 'Guarded Mind', summary: 'Once a rest, turn a failed Int, Wis or Cha save into a success. Foes you hit lose focus.', abilityOptions: ['str', 'dex'], flags: ['guardedMind'], implemented: true },
  { id: 'ghost', name: 'Ghost', summary: 'A miss from hiding doesn’t reveal you. Advantage on the hide check ending your turn.', abilityOptions: ['dex'], flags: ['ghost'], implemented: true },
];

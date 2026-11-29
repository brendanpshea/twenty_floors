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
  /** False: in the registry but not offered yet (stage 2). */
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
  // Stage 2 (not offered yet).
  { id: 'heavy_hitter', name: 'Heavy Hitter', summary: 'Heavy weapons hit harder.', abilityOptions: ['str'], implemented: false },
  { id: 'long_reach', name: 'Long Reach', summary: 'Your melee reach grows.', abilityOptions: ['str', 'dex'], implemented: false },
  { id: 'bulwark', name: 'Bulwark', summary: 'Your shield protects you better.', abilityOptions: ['str', 'con'], implemented: false },
  { id: 'warden', name: 'Warden', summary: 'Hold foes in place.', abilityOptions: ['str', 'dex'], implemented: false },
  { id: 'steady_focus', name: 'Steady Focus', summary: 'Your spells are harder to disrupt.', abilityOptions: ['int', 'wis', 'cha'], implemented: false },
  { id: 'guarded_mind', name: 'Guarded Mind', summary: 'Resist mental effects.', abilityOptions: ['int', 'wis', 'cha'], implemented: false },
  { id: 'ghost', name: 'Ghost', summary: 'Move unseen.', abilityOptions: ['dex'], implemented: false },
];

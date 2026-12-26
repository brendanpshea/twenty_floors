import type { Condition, EffectElement, SpellGroundView } from '../core/types';

/**
 * The look of every spell a runed weapon or runed armor casts, as data: how it travels from the caster, what it does on arrival, and the
 * lasting marker (if any) it leaves on the target while the condition or buff lasts. `Effects` (effects.ts, the 'spell' kind) plays one,
 * `StatusMarks` (statusMarks.ts) draws the markers. Pure data, no three.js: a test pins that every rune spell has an entry.
 */

/** How the spell crosses the gap from caster to target. */
export type SpellTravel =
  /** Nothing (armor, or a spell that simply takes hold). */
  | 'none'
  /** A glowing orb on a short arc. */
  | 'orb'
  /** A fast thick bolt. */
  | 'bolt'
  /** An instant straight ray. */
  | 'ray'
  /** A short shard that flies fast. */
  | 'dart'
  /** A cone of particles that drifts out (Poison Spray). */
  | 'spray'
  /** The arm streak and a short jagged touch: the spell is delivered by hand. */
  | 'touch'
  /** A curling vine that lashes out and back. */
  | 'whip'
  /** Three rays fanned slightly apart. */
  | 'volley'
  /** From the sky straight down onto the target. */
  | 'sky'
  /** A jagged bolt from the caster, running on past the target to the far end of its line. */
  | 'line'
  /** Jagged bolts hopping from the target through each of the further targets. */
  | 'chain'
  /** A big orb in a high arc (Fireball). */
  | 'lob';

/** What it does on arrival. */
export type SpellImpact =
  | 'burst'
  | 'sphere'
  | 'column'
  | 'shards'
  | 'ring'
  | 'rise'
  | 'sink'
  | 'flames'
  | 'cloud'
  | 'veil'
  | 'chains'
  /** Vines burst out of every cell of the area, from the middle outward (Entangle). */
  | 'roots'
  /** White strands shoot from the middle to the edges of the area (Web). */
  | 'webbing'
  /** Slow motes of light well up from every cell of the area (Sleep, Hypnotic Pattern, Faerie Fire). */
  | 'motes'
  | 'swirl'
  | 'claw'
  | 'slash'
  | 'zap'
  | 'frost'
  | 'implode'
  | 'dust'
  | 'ward'
  | 'fade';

/** Lasting markers a creature can wear (see STATUS_IDS). */
export type StatusId = 'held' | 'vines' | 'webbed' | 'guardians' | 'blinded' | 'confused' | 'faith' | 'agathys' | 'blur' | 'invisible' | 'ward' | 'outlined' | 'turned';
export const STATUS_IDS: readonly StatusId[] = ['held', 'vines', 'webbed', 'guardians', 'blinded', 'confused', 'faith', 'agathys', 'blur', 'invisible', 'ward', 'outlined', 'turned'];

export interface SpellFx {
  travel: SpellTravel;
  impact: SpellImpact;
  element: EffectElement;
  /** A colour that replaces the element's (r, g, b in 0..1, additive). */
  tint?: readonly [number, number, number];
  /** Random colours on every particle (Chromatic Orb, Confusion). */
  rainbow?: true;
  /** Bigger and slower (very rare and legendary spells, and the area runes). */
  big?: true;
  /** The lasting marker the target (or the wearer) carries while it lasts. */
  mark?: StatusId;
}

const MOON: readonly [number, number, number] = [0.78, 0.88, 1];
const DARK: readonly [number, number, number] = [0.55, 0.25, 0.85];
const ICE: readonly [number, number, number] = [0.55, 0.9, 1];
const GOLD: readonly [number, number, number] = [1, 0.85, 0.35];
const WHITE: readonly [number, number, number] = [0.95, 0.97, 1];

/** Every weapon rune spell and every armor rune buff, by spell id (weapons) or buff id (armor). */
export const SPELL_FX: Readonly<Record<string, SpellFx>> = {
  // ---- cantrips
  fire_bolt: { travel: 'orb', impact: 'burst', element: 'fire' },
  ray_of_frost: { travel: 'ray', impact: 'frost', element: 'cold' },
  shocking_grasp: { travel: 'touch', impact: 'zap', element: 'lightning' },
  chill_touch: { travel: 'touch', impact: 'claw', element: 'necrotic', tint: [0.7, 0.95, 0.95] },
  poison_spray: { travel: 'spray', impact: 'cloud', element: 'poison' },
  sacred_flame: { travel: 'sky', impact: 'column', element: 'radiant' },
  starry_wisp: { travel: 'orb', impact: 'burst', element: 'radiant', tint: [0.85, 0.9, 1] },
  produce_flame: { travel: 'orb', impact: 'flames', element: 'fire' },
  thorn_whip: { travel: 'whip', impact: 'burst', element: 'poison', tint: [0.55, 0.8, 0.25] },
  // ---- level 1
  chromatic_orb: { travel: 'orb', impact: 'sphere', element: 'arcane', rainbow: true },
  ray_of_sickness: { travel: 'ray', impact: 'cloud', element: 'poison', tint: [0.55, 0.85, 0.2] },
  ice_knife: { travel: 'dart', impact: 'shards', element: 'cold' },
  guiding_bolt: { travel: 'bolt', impact: 'ring', element: 'radiant' },
  inflict_wounds: { travel: 'touch', impact: 'claw', element: 'necrotic' },
  command: { travel: 'none', impact: 'rise', element: 'psychic', tint: WHITE },
  // ---- levels 2 and 3
  hold_person: { travel: 'none', impact: 'chains', element: 'psychic', tint: GOLD, mark: 'held' },
  blindness_deafness: { travel: 'none', impact: 'veil', element: 'necrotic', mark: 'blinded' },
  scorching_ray: { travel: 'volley', impact: 'burst', element: 'fire' },
  bestow_curse: { travel: 'none', impact: 'sink', element: 'necrotic', tint: DARK },
  flame_blade: { travel: 'touch', impact: 'slash', element: 'fire' },
  moonbeam: { travel: 'sky', impact: 'column', element: 'radiant', tint: MOON },
  call_lightning: { travel: 'sky', impact: 'zap', element: 'lightning' },
  // ---- levels 4 and 5
  suggestion: { travel: 'none', impact: 'rise', element: 'psychic', tint: WHITE },
  mass_suggestion: { travel: 'none', impact: 'rise', element: 'psychic', tint: WHITE, big: true },
  banishment: { travel: 'none', impact: 'ring', element: 'force', tint: WHITE, big: true },
  dominate_beast: { travel: 'none', impact: 'swirl', element: 'psychic', tint: GOLD },
  dominate_person: { travel: 'none', impact: 'swirl', element: 'psychic', tint: GOLD },
  dominate_monster: { travel: 'none', impact: 'swirl', element: 'psychic', tint: GOLD, big: true },
  hold_monster: { travel: 'none', impact: 'chains', element: 'psychic', tint: GOLD, big: true, mark: 'held' },
  blight: { travel: 'ray', impact: 'implode', element: 'necrotic', big: true },
  confusion: { travel: 'none', impact: 'swirl', element: 'psychic', rainbow: true, mark: 'confused' },
  // ---- bow runes
  fireball: { travel: 'lob', impact: 'sphere', element: 'fire', big: true },
  lightning_bolt: { travel: 'line', impact: 'zap', element: 'lightning', big: true },
  ice_storm: { travel: 'sky', impact: 'shards', element: 'cold', big: true },
  flame_strike: { travel: 'sky', impact: 'column', element: 'fire', big: true },
  chain_lightning: { travel: 'chain', impact: 'zap', element: 'lightning', big: true },
  disintegrate: { travel: 'ray', impact: 'dust', element: 'force', tint: [0.55, 1, 0.45], big: true },
  // ---- armor runes (by buff id): a flash at the start of the fight, and where cheap a marker while it lasts
  blade_ward: { travel: 'none', impact: 'ward', element: 'physical', tint: WHITE },
  shield_of_faith: { travel: 'none', impact: 'ring', element: 'holy', tint: GOLD, mark: 'faith' },
  protection: { travel: 'none', impact: 'rise', element: 'holy', tint: WHITE, mark: 'ward' },
  armor_of_agathys: { travel: 'none', impact: 'frost', element: 'cold', tint: ICE, mark: 'agathys' },
  armor_of_agathys_3: { travel: 'none', impact: 'frost', element: 'cold', tint: ICE, big: true, mark: 'agathys' },
  blur: { travel: 'none', impact: 'fade', element: 'arcane', tint: [0.75, 0.7, 1], mark: 'blur' },
  mirror_image: { travel: 'none', impact: 'swirl', element: 'cold', tint: [0.55, 0.9, 1] },
  aid: { travel: 'none', impact: 'rise', element: 'heal' },
  protection_from_energy: { travel: 'none', impact: 'ward', element: 'arcane', mark: 'ward' },
  greater_invisibility: { travel: 'none', impact: 'fade', element: 'arcane', tint: [0.6, 0.85, 1], big: true, mark: 'invisible' },
  death_ward: { travel: 'none', impact: 'rise', element: 'holy', tint: GOLD, big: true },
  freedom_of_movement: { travel: 'none', impact: 'ring', element: 'heal', tint: [0.6, 1, 0.8] },
  // ---- support and control spells: Faerie Fire outlines, Bless lifts, Bane weighs down, Web and Entangle bind (see BINDS), Sleep lulls
  faerie_fire: { travel: 'none', impact: 'motes', element: 'psychic', tint: [0.85, 0.5, 1], mark: 'outlined' },
  bane: { travel: 'orb', impact: 'sink', element: 'necrotic', tint: [0.6, 0.35, 0.8] },
  bless: { travel: 'none', impact: 'rise', element: 'radiant', tint: GOLD },
  web: { travel: 'lob', impact: 'webbing', element: 'physical', tint: WHITE, mark: 'webbed' },
  entangle: { travel: 'none', impact: 'roots', element: 'poison', tint: [0.45, 0.85, 0.3], big: true, mark: 'vines' },
  binding_glyph: { travel: 'none', impact: 'motes', element: 'fire', tint: [1, 0.6, 0.2], mark: 'held' },
  sleep: { travel: 'none', impact: 'motes', element: 'psychic', tint: [0.5, 0.6, 1] },
  hypnotic_pattern: { travel: 'none', impact: 'motes', element: 'psychic', rainbow: true, big: true },
  // ---- reactions of the armor
  /** Death Ward saves the wearer: a column of light. */
  death_ward_save: { travel: 'none', impact: 'column', element: 'holy', tint: GOLD, big: true },
  /** An attacker who hit Armor of Agathys in melee: a cold burst from the wearer. */
  armor_of_agathys_hit: { travel: 'dart', impact: 'frost', element: 'cold', tint: ICE },
  // ---- Ring of Shooting Stars
  shooting_stars: { travel: 'sky', impact: 'burst', element: 'fire', big: true },
  ball_lightning: { travel: 'lob', impact: 'zap', element: 'lightning', big: true },
};

/** The ids a runed weapon's spells and a runed armor's buffs play (the data modules list them; a test checks each is in SPELL_FX). */
export const spellFxOf = (id: string): SpellFx | undefined => (Object.hasOwn(SPELL_FX, id) ? SPELL_FX[id] : undefined);

/**
 * The marker of a creature that is only TEMPORARILY on the hero's side: a talked group brawling another group (flag `_brawl`, disguise talk) or a creature under
 * Dominate (flag `_dominated`), while its faction is the hero's ('ally'). Null for everyone else (foes, true allies, the companion).
 */
export function turnedMark(c: { faction: string; resources: Record<string, unknown> }): StatusId | null {
  if (c.faction !== 'ally') return null;
  return c.resources['_brawl'] !== undefined || c.resources['_dominated'] !== undefined ? 'turned' : null;
}

/** The lasting marker a condition draws on a creature that has it. */
export const CONDITION_STATUS: Readonly<Partial<Record<Condition, StatusId>>> = {
  paralyzed: 'held',
  restrained: 'held',
  outlined: 'outlined',
  blinded: 'blinded',
  confused: 'confused',
};

/** Monster actions that play a spell look of their own when cast (by action id; the creature's turn shows the cast, then this). */
export const MONSTER_SPELL_FX: ReadonlySet<string> = new Set(['faerie_fire', 'bane', 'bless', 'web', 'entangle', 'binding_glyph', 'sleep', 'hold_person', 'command']);
export const monsterSpellFx = (actionId: string): string | undefined => (MONSTER_SPELL_FX.has(actionId) ? actionId : undefined);

/** Hero and companion spells cast over an area (`spell_<id>`, `itemspell_<item>_<id>`) that play their own look instead of the plain flash over the cells. */
const AREA_CASTS: ReadonlySet<string> = new Set(['entangle', 'web', 'faerie_fire', 'sleep', 'hypnotic_pattern', 'fireball', 'ice_storm', 'flame_strike']);
export function areaSpellFx(actionId: string): string | undefined {
  if (!actionId.startsWith('spell_') && !actionId.startsWith('itemspell_')) return undefined;
  for (const id of AREA_CASTS) if (actionId.endsWith(`_${id}`)) return id;
  return undefined;
}

/** Actions that bind who they catch and leave something on the floor while they do (src/game/bindCovers.ts). */
const BINDS: Readonly<Record<string, SpellGroundView['kind']>> = { entangle: 'vines', web: 'web', binding_glyph: 'glyph' };
export const bindOf = (actionId: string): SpellGroundView['kind'] | undefined => BINDS[areaSpellFx(actionId) ?? actionId];
/** What a creature held by such a spell wears. */
export const BIND_STATUS: Readonly<Record<SpellGroundView['kind'], StatusId>> = { vines: 'vines', web: 'webbed', glyph: 'held' };

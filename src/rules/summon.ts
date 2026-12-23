import type { ActionDef, Condition, Creature, CreatureType, DamageType, GridPos, MonsterAura, MonsterDef, NavGrid, Size, TraitId, VisualSpec } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { chebyshev, flagPool } from './util';
import { instantiateMonster } from './monster';
import { SPIRIT_WEAPON_FLAG, spiritWeaponDef } from './spiritWeapon';

/*
 * Real summoning (see docs/SUMMONS.md). A summon is a creature spawned into the current fight by an action with the effect
 * `summon:<specId>` (an item, a monster feature, later a spell). The combat engine (combat.ts, `castSummon`) places it, rolls it into the
 * initiative right after its summoner and dismisses it when the fight ends, it is slain, the summoner's concentration breaks or the
 * summoner falls. This file is the data and the pure helpers: spirit templates (one creature per cast, scaled by casting level and caster),
 * summon specs, the depth caps and the placement of the new creatures.
 */

/** At most this many summoned creatures stand on one side at once. */
export const SUMMON_CAP = 3;

/** Hidden creature flag on every summoned creature; its pool name is the summoner's id. */
export const SUMMON_FLAG = '_summon';

/**
 * A summon SPELL (`summon:cast:...`) is "Concentration, up to 1 hour" in the SRD; the engine counts an hour as 3 fights (passives.ts, timed
 * effects), so the hero's spirit stays for 3 fights. It keeps its hit points between fights on the floor (no healing from rests) and leaves
 * when it has taken part in 3 fights, falls to 0 hit points, the floor ends, or the hero's concentration breaks (damage, a new concentration
 * spell, falling): the hero concentrates on it again as each fight opens. Pool `_lasts`: fights it may still join, counting the one now on.
 */
export const SUMMON_FIGHTS = 3;
export const LASTS_FLAG = '_lasts';

/** The hero's spirits to keep after a fight (`creatures` as the fight left them): those still standing with a fight left, one fewer each. Returns the new list (undefined when none). */
export function carryOver(creatures: readonly Creature[], heroId = 'player'): Creature[] | undefined {
  const keep: Creature[] = [];
  for (const c of creatures) {
    const lasts = c.resources[LASTS_FLAG];
    if (!lasts || c.dead || c.hp <= 0 || summonerOf(c) !== heroId) continue;
    const left = lasts.current - 1;
    if (left <= 0) continue;
    const copy = JSON.parse(JSON.stringify(c)) as Creature;
    copy.resources[LASTS_FLAG] = { ...lasts, current: left };
    copy.conditions = [];
    copy.tempHp = 0;
    delete copy.downed;
    keep.push(copy);
  }
  return keep.length > 0 ? keep : undefined;
}

/** True for a summoned creature. */
export const isSummon = (c: Pick<Creature, 'resources'>): boolean => c.resources[SUMMON_FLAG] !== undefined;

/** The id of the creature that summoned this one (undefined when it is no summon). */
export const summonerOf = (c: Pick<Creature, 'resources'>): string | undefined => c.resources[SUMMON_FLAG]?.name;

/**
 * Depth cap, scaled mode: a summon's spell level is min(the item's or feature's level, depthLevelCap(depth)). The cap is half the depth,
 * rounded down, between 1 and 9: floors 1-3 level 1, floor 4 level 2, floor 10 level 5, floor 18 and beyond level 9 (measured: the
 * "one more than half" first tried lifted a 25% boss fight to 63% at floor 4). Below a template's own base level the stat formulas simply
 * continue downwards (level 1 minimum).
 */
export function depthLevelCap(depth: number): number {
  return Math.max(1, Math.min(9, Math.floor(Math.max(1, depth) / 2)));
}

/**
 * Depth cap, monsters mode (Bag of Tricks, Horn of Valhalla, Golden Lions): the highest challenge rating a summoned stat block may have
 * is half the depth, rounded down (never below 1/2). A creature above it is swapped for the strongest one of its list that fits (the
 * weakest of the list when none does).
 */
export function summonCrCap(depth: number): number {
  return Math.max(0.5, Math.floor(Math.max(1, depth) / 2));
}

// ----------------------------------------------------------------------------------------------- scaled templates

/*
 * Spirit templates: ONE creature per cast whose numbers come from the casting level L and the caster (the shape of the 2024 "Summon"
 * spells; names and text here are original). For a template at level L, cast by a caster with spell attack A and spell save DC D:
 *   Armor Class     acBase + L
 *   Hit points      hpBase + hpPerLevel x (L - baseLevel)             (never below 10)
 *   Multiattack     floor(L / 2) attacks (one at L 1-3, two at 4-5, three at 6-7, four at 8-9)
 *   To hit          A (the caster's spell attack bonus); every DC the spirit uses is D
 *   Damage per hit  template dice + L
 *   Special         exactly one per template (`special`), built in `scaledDef`
 * A player spell will call `planSummon` with the slot level and the caster's numbers; items use a fixed caster profile.
 */

export type TemplateId =
  | 'wild' | 'grave' | 'glimmer' | 'cinder' | 'clockwork' | 'element_air' | 'element_earth' | 'element_fire' | 'element_water'
  | 'celestial' | 'dragon' | 'thicket' | 'aberrant' | 'shadow' | 'spirit_weapon' | 'shade'
  | 'fiend_demon' | 'fiend_devil' | 'fiend_yugoloth' | 'celestial_avenger' | 'celestial_defender';

/** The one special ability of a template. */
export type SpecialId =
  | 'packTactics' | 'frighteningTouch' | 'feyStep' | 'ironBody' | 'elementAura'
  | 'fiendDemon' | 'fiendDevil' | 'fiendYugoloth' | 'celestialAvenger' | 'celestialDefender'
  | 'dragonBreath' | 'restrainingRoots' | 'psychicRider' | 'darkStep' | 'spiritWeapon' | 'shadeGuard';

export interface Template {
  id: TemplateId;
  /** The creature's name ("Wild Spirit"). */
  name: string;
  /** The template's own spell name for a later player spell ("Call Wild Spirit"). */
  spell: string;
  /** The lowest level it is cast at (hit point scaling starts there). */
  baseLevel: number;
  size: Size;
  type: CreatureType;
  abilities: { str: number; dex: number; con: number; int: number; wis: number; cha: number };
  speedFt: number;
  acBase: number;
  hpBase: number;
  hpPerLevel: number;
  attack: { name: string; text: string; dice: string; type: DamageType };
  special: SpecialId;
  /** The element of an elemental's aura (its damage type). */
  element?: DamageType;
  /** A template that is a CHOICE of forms (Summon Fiend, Summon Celestial): the spirit is built as one of these (the first is the default). */
  forms?: TemplateId[];
  /** SRD 5.2 numbers as written: hit points are not scaled by SUMMON_TUNING.hpScale. */
  srd?: boolean;
  /** Flies (the hidden `flying` flag: no ground hazards, rough ground costs nothing). */
  flies?: boolean;
  /** Magic Resistance: advantage on saves against spells and magical effects. */
  magicResistance?: boolean;
  visual: VisualSpec;
  description: string;
}

export const TEMPLATES: Record<TemplateId, Template> = {
  wild: {
    id: 'wild', name: 'Wild Spirit', spell: 'Call Wild Spirit', baseLevel: 2, size: 'large', type: 'beast', speedFt: 40,
    abilities: { str: 18, dex: 12, con: 16, int: 4, wis: 14, cha: 6 }, acBase: 11, hpBase: 30, hpPerLevel: 5,
    attack: { name: 'Rend', text: 'The spirit tears at a foe.', dice: '1d8', type: 'piercing' },
    special: 'packTactics', visual: { model: 'wolf_dire', scale: 1.1 }, description: 'A spirit of the wild in the shape of a hunting beast. Advantage against a foe one of its friends is next to.',
  },
  grave: {
    id: 'grave', name: 'Grave Spirit', spell: 'Call Grave Spirit', baseLevel: 3, size: 'medium', type: 'undead', speedFt: 30,
    abilities: { str: 12, dex: 16, con: 15, int: 4, wis: 10, cha: 9 }, acBase: 11, hpBase: 30, hpPerLevel: 10,
    attack: { name: 'Grave Touch', text: 'A cold touch that chills the mind.', dice: '1d8', type: 'necrotic' },
    special: 'frighteningTouch', visual: { model: 'skeleton', scale: 1 }, description: 'A restless dead thing. A hit frightens the target until the end of its next turn.',
  },
  // HOUSE RULE (Shade of the Fallen, the Bound Blade Warlock, level 6): a slain foe's shade rises as the Warlock's ally for the rest of the fight. A Guardian that draws the blows.
  shade: {
    id: 'shade', name: 'Shade', spell: 'Shade of the Fallen', baseLevel: 3, size: 'medium', type: 'undead', speedFt: 30,
    abilities: { str: 12, dex: 14, con: 16, int: 4, wis: 10, cha: 6 }, acBase: 11, hpBase: 30, hpPerLevel: 10,
    attack: { name: 'Grave Touch', text: 'A cold touch from beyond.', dice: '1d8', type: 'necrotic' },
    special: 'shadeGuard', visual: { model: 'skeleton', scale: 1 }, description: 'The shade of a slain foe, bound to the Warlock for the fight. Resists necrotic damage. Guardian (HOUSE RULE): foes of low cunning next to it favour it as a target.',
  },
  glimmer: {
    id: 'glimmer', name: 'Glimmer Spirit', spell: 'Call Glimmer Spirit', baseLevel: 3, size: 'small', type: 'fey', speedFt: 40,
    abilities: { str: 13, dex: 17, con: 14, int: 14, wis: 11, cha: 16 }, acBase: 12, hpBase: 30, hpPerLevel: 10,
    attack: { name: 'Glimmer Blade', text: 'A quick cut of bright light.', dice: '1d6', type: 'force' },
    special: 'feyStep', visual: { model: 'goblin_minion', scale: 1 }, description: 'A bright fey sprite. As a bonus action it steps 30 ft to a free cell it can see.',
  },
  // Summon Fiend (SRD 5.2, level 6): a choice of Demon, Devil or Yugoloth form (the parent entry only names the spell and holds the forms).
  cinder: {
    id: 'cinder', name: 'Fiendish Spirit', spell: 'Call Cinder Spirit', baseLevel: 6, size: 'large', type: 'fiend', speedFt: 40,
    abilities: { str: 13, dex: 16, con: 15, int: 10, wis: 10, cha: 16 }, acBase: 12, hpBase: 50, hpPerLevel: 15,
    attack: { name: 'Bite', text: 'The demon tears at a foe.', dice: '1d12+3', type: 'necrotic' }, forms: ['fiend_demon', 'fiend_devil', 'fiend_yugoloth'], srd: true, magicResistance: true,
    special: 'fiendDemon', visual: { model: 'fiend_vrock', scale: 1.3 }, description: 'A fiendish spirit in the form of a demon, devil or yugoloth.',
  },
  fiend_demon: {
    id: 'fiend_demon', name: 'Demon Spirit', spell: 'Call Cinder Spirit', baseLevel: 6, size: 'large', type: 'fiend', speedFt: 40,
    abilities: { str: 13, dex: 16, con: 15, int: 10, wis: 10, cha: 16 }, acBase: 12, hpBase: 50, hpPerLevel: 15,
    attack: { name: 'Bite', text: 'Fangs of a demon.', dice: '1d12+3', type: 'necrotic' }, srd: true, magicResistance: true,
    special: 'fiendDemon', visual: { model: 'fiend_vrock', scale: 1.3 }, description: 'A demon spirit. Magic Resistance. When it drops to 0 hit points it explodes (Death Throes).',
  },
  fiend_devil: {
    id: 'fiend_devil', name: 'Devil Spirit', spell: 'Call Cinder Spirit', baseLevel: 6, size: 'large', type: 'fiend', speedFt: 60,
    abilities: { str: 13, dex: 16, con: 15, int: 10, wis: 10, cha: 16 }, acBase: 12, hpBase: 50, hpPerLevel: 15,
    attack: { name: 'Hurl Flame', text: 'A bolt of hellfire from afar.', dice: '2d6+3', type: 'fire' }, srd: true, flies: true, magicResistance: true,
    special: 'fiendDevil', visual: { model: 'imp', scale: 1.4 }, description: 'A devil spirit. Flies. Magic Resistance. Devil\'s Sight. Hurls flame from 150 ft.',
  },
  fiend_yugoloth: {
    id: 'fiend_yugoloth', name: 'Yugoloth Spirit', spell: 'Call Cinder Spirit', baseLevel: 6, size: 'large', type: 'fiend', speedFt: 40,
    abilities: { str: 13, dex: 16, con: 15, int: 10, wis: 10, cha: 16 }, acBase: 12, hpBase: 50, hpPerLevel: 15,
    attack: { name: 'Claws', text: 'Raking claws, then a step away.', dice: '1d8+3', type: 'slashing' }, srd: true, magicResistance: true,
    special: 'fiendYugoloth', visual: { model: 'fiend_erinyes', scale: 1.2 }, description: 'A yugoloth spirit. Magic Resistance. After each Claws attack it can teleport up to 30 ft.',
  },
  clockwork: {
    id: 'clockwork', name: 'Clockwork Spirit', spell: 'Call Clockwork Spirit', baseLevel: 4, size: 'medium', type: 'construct', speedFt: 30,
    abilities: { str: 18, dex: 10, con: 18, int: 10, wis: 10, cha: 5 }, acBase: 13, hpBase: 40, hpPerLevel: 15,
    attack: { name: 'Iron Fist', text: 'A heavy blow of animated metal.', dice: '1d8', type: 'bludgeoning' },
    special: 'ironBody', visual: { model: 'knight_dark', scale: 1 }, description: 'A spirit bound into metal. It resists bludgeoning, piercing and slashing damage. Guardian (HOUSE RULE): foes of low cunning next to it favour it as a target.',
  },
  element_air: {
    id: 'element_air', name: 'Air Spirit', spell: 'Call Elemental Spirit', baseLevel: 4, size: 'large', type: 'elemental', speedFt: 40,
    abilities: { str: 14, dex: 15, con: 17, int: 4, wis: 10, cha: 16 }, acBase: 11, hpBase: 50, hpPerLevel: 10,
    attack: { name: 'Slam', text: 'A gust of crackling air strikes a foe.', dice: '1d10', type: 'lightning' }, element: 'lightning',
    special: 'elementAura', visual: { model: 'shadow', scale: 1.3 }, description: 'A spirit of storm and wind. Crackling air burns the foes around it.',
  },
  element_earth: {
    id: 'element_earth', name: 'Earth Spirit', spell: 'Call Elemental Spirit', baseLevel: 4, size: 'large', type: 'elemental', speedFt: 40,
    abilities: { str: 18, dex: 8, con: 17, int: 4, wis: 10, cha: 5 }, acBase: 11, hpBase: 50, hpPerLevel: 10,
    attack: { name: 'Slam', text: 'A fist of stone batters a foe.', dice: '1d10', type: 'bludgeoning' }, element: 'bludgeoning',
    special: 'elementAura', visual: { model: 'elemental_earth', scale: 1 }, description: 'A spirit of stone. Shards fly off it and cut the foes around it. Guardian (HOUSE RULE): foes of low cunning next to it favour it as a target.',
  },
  element_fire: {
    id: 'element_fire', name: 'Fire Spirit', spell: 'Call Elemental Spirit', baseLevel: 4, size: 'large', type: 'elemental', speedFt: 40,
    abilities: { str: 10, dex: 17, con: 16, int: 4, wis: 10, cha: 5 }, acBase: 11, hpBase: 50, hpPerLevel: 10,
    attack: { name: 'Slam', text: 'A burning limb scorches a foe.', dice: '1d10', type: 'fire' }, element: 'fire',
    special: 'elementAura', visual: { model: 'mephit_fire', scale: 1.8 }, description: 'A spirit of flame. Heat scorches the foes around it.',
  },
  element_water: {
    id: 'element_water', name: 'Water Spirit', spell: 'Call Elemental Spirit', baseLevel: 4, size: 'large', type: 'elemental', speedFt: 40,
    abilities: { str: 18, dex: 14, con: 18, int: 4, wis: 10, cha: 5 }, acBase: 11, hpBase: 50, hpPerLevel: 10,
    attack: { name: 'Slam', text: 'A crashing wave strikes a foe.', dice: '1d10', type: 'cold' }, element: 'cold',
    special: 'elementAura', visual: { model: 'slime_cyan', scale: 1.1 }, description: 'A spirit of tide and ice. Cold bites the foes around it. Guardian (HOUSE RULE): foes of low cunning next to it favour it as a target.',
  },
  // Summon Celestial (SRD 5.2, level 5): a choice of Avenger or Defender form.
  celestial: {
    id: 'celestial', name: 'Celestial Spirit', spell: 'Call Celestial Spirit', baseLevel: 5, size: 'large', type: 'celestial', speedFt: 40,
    abilities: { str: 16, dex: 14, con: 16, int: 10, wis: 14, cha: 16 }, acBase: 11, hpBase: 40, hpPerLevel: 10,
    attack: { name: 'Radiant Bow', text: 'A shaft of holy light.', dice: '2d6+2', type: 'radiant' }, forms: ['celestial_avenger', 'celestial_defender'], srd: true, flies: true,
    special: 'celestialAvenger', visual: { model: 'knight_gold', scale: 1.1 }, description: 'A winged spirit of light, as an avenger or a defender.',
  },
  celestial_avenger: {
    id: 'celestial_avenger', name: 'Celestial Avenger', spell: 'Call Celestial Spirit', baseLevel: 5, size: 'large', type: 'celestial', speedFt: 40,
    abilities: { str: 16, dex: 14, con: 16, int: 10, wis: 14, cha: 16 }, acBase: 11, hpBase: 40, hpPerLevel: 10,
    attack: { name: 'Radiant Bow', text: 'A shaft of holy light.', dice: '2d6+2', type: 'radiant' }, srd: true, flies: true,
    special: 'celestialAvenger', visual: { model: 'knight_gold', scale: 1.1 }, description: 'A winged archer of light. Flies. Radiant Bow from 150 ft. Healing Touch once.',
  },
  celestial_defender: {
    id: 'celestial_defender', name: 'Celestial Defender', spell: 'Call Celestial Spirit', baseLevel: 5, size: 'large', type: 'celestial', speedFt: 40,
    abilities: { str: 16, dex: 14, con: 16, int: 10, wis: 14, cha: 16 }, acBase: 13, hpBase: 40, hpPerLevel: 10,
    attack: { name: 'Radiant Mace', text: 'A blow of holy light that shields a friend.', dice: '1d10+3', type: 'radiant' }, srd: true, flies: true,
    special: 'celestialDefender', visual: { model: 'knight_gold', scale: 1.25 }, description: 'A winged guardian of light. Flies. +2 Armor Class. Its mace hits give a friend temporary hit points. Healing Touch once. Guardian (HOUSE RULE): foes of low cunning next to it favour it as a target.',
  },
  dragon: {
    id: 'dragon', name: 'Drake Spirit', spell: 'Call Drake Spirit', baseLevel: 5, size: 'large', type: 'dragon', speedFt: 40,
    abilities: { str: 19, dex: 14, con: 17, int: 8, wis: 12, cha: 14 }, acBase: 12, hpBase: 50, hpPerLevel: 10,
    attack: { name: 'Drake Bite', text: 'Fangs and claws of a young drake.', dice: '1d8', type: 'piercing' },
    special: 'dragonBreath', visual: { model: 'wyrmling_red', scale: 1.3 }, description: 'A spirit drake. Its fire breath (a cone) comes back on a 5 or 6 each turn.',
  },
  thicket: {
    id: 'thicket', name: 'Thicket Spirit', spell: 'Call Thicket Spirit', baseLevel: 3, size: 'large', type: 'plant', speedFt: 30,
    abilities: { str: 18, dex: 8, con: 18, int: 4, wis: 12, cha: 6 }, acBase: 11, hpBase: 40, hpPerLevel: 10,
    attack: { name: 'Root Slam', text: 'A heavy lash of root and bark.', dice: '1d8', type: 'bludgeoning' },
    special: 'restrainingRoots', visual: { model: 'mushking_moss', scale: 1 }, description: 'A walking tangle of roots. A hit holds the target in place until the end of its next turn.',
  },
  aberrant: {
    id: 'aberrant', name: 'Aberrant Spirit', spell: 'Call Aberrant Spirit', baseLevel: 4, size: 'medium', type: 'aberration', speedFt: 30,
    abilities: { str: 14, dex: 14, con: 16, int: 14, wis: 12, cha: 16 }, acBase: 11, hpBase: 40, hpPerLevel: 10,
    attack: { name: 'Warped Claw', text: 'A twisted limb that rakes and gnaws at the mind.', dice: '1d8', type: 'slashing' },
    special: 'psychicRider', visual: { model: 'squid_dark', scale: 1 }, description: 'A thing from beyond. Each hit also burns the mind of the target with psychic damage.',
  },
  // Spiritual Weapon (src/rules/spiritWeapon.ts): the numbers are built there; this entry only names it for the summon system.
  spirit_weapon: {
    id: 'spirit_weapon', name: 'Spiritual Weapon', spell: 'Spiritual Weapon', baseLevel: 2, size: 'small', type: 'construct', speedFt: 40,
    abilities: { str: 10, dex: 14, con: 10, int: 1, wis: 10, cha: 1 }, acBase: 20, hpBase: 5, hpPerLevel: 0,
    attack: { name: 'Spectral Strike', text: 'The floating weapon strikes a foe.', dice: '1d8', type: 'force' },
    special: 'spiritWeapon', visual: { model: 'proc_spirit_weapon', scale: 1 }, description: 'A weapon of force that floats and strikes on its own.',
  },
  shadow: {
    id: 'shadow', name: 'Shadow Spirit', spell: 'Call Shadow Spirit', baseLevel: 3, size: 'medium', type: 'undead', speedFt: 40,
    abilities: { str: 8, dex: 18, con: 14, int: 8, wis: 12, cha: 12 }, acBase: 12, hpBase: 30, hpPerLevel: 10,
    attack: { name: 'Shade Touch', text: 'A chill that drinks warmth.', dice: '1d8', type: 'necrotic' },
    special: 'darkStep', visual: { model: 'shadow', scale: 1 }, description: 'A thing of dusk. As a bonus action it steps 30 ft through shadow to a free cell it can see.',
  },
};

/** The caster numbers a summon is built from: spell attack bonus and spell save DC. */
export interface CasterProfile {
  attack: number;
  dc: number;
  /** The caster's best mental modifier (the Spiritual Weapon's damage bonus). */
  mod?: number;
}

/** A creature's own profile: spell attack = proficiency + its best mental modifier (at least +2); DC = 8 + that. Monsters and heroes alike. */
export function casterProfile(c: Pick<Creature, 'abilities' | 'proficiencyBonus'>): CasterProfile {
  const mod = (n: number): number => Math.floor((n - 10) / 2);
  const attack = c.proficiencyBonus + Math.max(2, mod(c.abilities.int), mod(c.abilities.wis), mod(c.abilities.cha));
  return { attack, dc: 8 + attack, mod: attack - c.proficiencyBonus };
}

/**
 * Tuning (the one measured pass, docs/SUMMONS.md): hit points of a scaled spirit are the template's formula times `hpScale`. At 1 the
 * formulas are the plain base + per-level ones and the items lifted a floor-10 boss fight from 15% to 55-90%.
 */
export const SUMMON_TUNING = { hpScale: 0.7 };

/** "1d12+3" plus the spell level folded into one modifier: "1d12+9" (dice notation takes a single modifier). */
function plusLevel(dice: string, lv: number): string {
  const m = /^(\d+d\d+)(?:\+(\d+))?$/.exec(dice);
  return m ? `${m[1]}+${Number(m[2] ?? 0) + lv}` : `${dice}+${lv}`;
}

/** The numbers of a template at a spell level (see the table above). */
export function templateStats(t: Template, level: number): { ac: number; hp: number; attacks: number; damage: string } {
  const lv = Math.max(1, Math.floor(level));
  return {
    ac: t.acBase + lv,
    hp: Math.max(10, Math.round((t.hpBase + t.hpPerLevel * (lv - t.baseLevel)) * (t.srd ? 1 : SUMMON_TUNING.hpScale))),
    attacks: Math.max(1, Math.floor(lv / 2)),
    damage: plusLevel(t.attack.dice, lv),
  };
}

// ----------------------------------------------------------------------------------------------------------- specs

/** One scaled creature: a template at `level` (capped by the depth). Attack bonus and DC come from the caster (or a fixed profile). */
export interface ScaledSpec {
  mode: 'scaled';
  id: string;
  /** Short line for the log: what is called. */
  label: string;
  template: TemplateId;
  /** A fixed caster profile (an item); omitted: the summoner's own. */
  caster?: CasterProfile;
  /** The spell level of the item or feature before the depth cap. */
  level: number;
  /** A name for the summoned creature (default: the template's). */
  name?: string;
  visual?: VisualSpec;
  size?: Size;
  concentration: boolean;
  /** A spell cast with a slot: the level is the slot's, not capped by the depth. */
  uncapped?: boolean;
  /** The template is drawn from this list by the cast's roll (Call Elemental Spirit: the element is chosen for you). */
  pickFrom?: TemplateId[];
  /** The form of a template that has `forms` (Demon, Devil, Yugoloth; Avenger, Defender): the spirit is built as this one (default: the first). */
  form?: TemplateId;
}

/**
 * Real stat blocks from the monster list (an item that calls a pack or a named beast). `slots` are chains, strongest first: each slot
 * summons the first creature of its chain within the depth's challenge cap (the weakest when none is). `random`: ONE slot is drawn from
 * `slots` instead of all of them (Bag of Tricks). `bonusPerExtra`: slots beyond the room under the cap add this many temporary hit points to each
 * creature that does come (Horn of Valhalla).
 */
export interface MonstersSpec {
  mode: 'monsters';
  id: string;
  label: string;
  slots: string[][];
  random?: boolean;
  bonusPerExtra?: number;
  concentration: boolean;
}

export type SummonSpec = ScaledSpec | MonstersSpec;

const scaled = (s: Omit<ScaledSpec, 'mode' | 'concentration'> & { concentration?: boolean }): ScaledSpec => ({ mode: 'scaled', concentration: false, ...s });
const pack = (s: Omit<MonstersSpec, 'mode' | 'concentration'> & { concentration?: boolean }): MonstersSpec => ({ mode: 'monsters', concentration: false, ...s });

/** Fixed caster profiles of the items, by rarity of the item (the same spell attack and DC every hero gets from it). */
export const ITEM_CASTER = {
  uncommon: { attack: 6, dc: 14 },
  rare: { attack: 7, dc: 15 },
  veryRare: { attack: 9, dc: 17 },
} as const satisfies Record<string, CasterProfile>;

/** The SRD Bag of Tricks tables (d8), with the beasts the game has. Gray: small beasts; rust: middling; tan: the big ones. */
export const BAG_TABLES: Record<'gray' | 'rust' | 'tan', string[]> = {
  gray: ['giant_rat', 'giant_frog', 'wolf', 'giant_goat', 'crocodile', 'giant_spider', 'dire_wolf', 'brown_bear'],
  rust: ['giant_rat', 'wolf', 'giant_frog', 'giant_goat', 'giant_boar', 'tiger', 'saber_toothed_tiger', 'brown_bear'],
  tan: ['wolf', 'crocodile', 'brown_bear', 'tiger', 'giant_boar', 'polar_bear', 'saber_toothed_tiger', 'giant_constrictor_snake'],
};

/** Every summon spec the items use (item passives name one). Monster features and tests build their own with `aidSpec`. */
export const SUMMON_SPECS: Record<string, SummonSpec> = {
  // Elemental Gem: an elemental spirit at level 4.
  gem_air: scaled({ id: 'gem_air', label: 'An air spirit answers', template: 'element_air', level: 4, caster: ITEM_CASTER.uncommon }),
  gem_earth: scaled({ id: 'gem_earth', label: 'An earth spirit answers', template: 'element_earth', level: 4, caster: ITEM_CASTER.uncommon }),
  gem_fire: scaled({ id: 'gem_fire', label: 'A fire spirit answers', template: 'element_fire', level: 4, caster: ITEM_CASTER.uncommon }),
  gem_water: scaled({ id: 'gem_water', label: 'A water spirit answers', template: 'element_water', level: 4, caster: ITEM_CASTER.uncommon }),
  // Bag of Tricks: one beast from the colour's table.
  bag_gray: pack({ id: 'bag_gray', label: 'A beast tumbles from the bag', slots: BAG_TABLES.gray.map((m) => [m]), random: true }),
  bag_rust: pack({ id: 'bag_rust', label: 'A beast tumbles from the bag', slots: BAG_TABLES.rust.map((m) => [m]), random: true }),
  bag_tan: pack({ id: 'bag_tan', label: 'A beast tumbles from the bag', slots: BAG_TABLES.tan.map((m) => [m]), random: true }),
  // Figurines of Wondrous Power: one scaled spirit in the animal's own name and look, or a real pair or trio.
  figurine_onyx_dog: scaled({ id: 'figurine_onyx_dog', label: 'The Onyx Dog wakes', template: 'wild', level: 3, name: 'Onyx Dog', visual: { model: 'wolf_hell', scale: 0.9 }, size: 'medium', caster: ITEM_CASTER.rare }),
  figurine_silver_raven: scaled({ id: 'figurine_silver_raven', label: 'The Silver Raven wakes', template: 'wild', level: 2, name: 'Silver Raven', visual: { model: 'birb_grey', scale: 0.8 }, size: 'small', caster: ITEM_CASTER.uncommon }),
  figurine_bronze_griffon: scaled({ id: 'figurine_bronze_griffon', label: 'The Bronze Griffon wakes', template: 'wild', level: 4, name: 'Bronze Griffon', visual: { model: 'proc_griffon', tint: 0xb87a3c, scale: 1 }, caster: ITEM_CASTER.rare }),
  figurine_marble_elephant: scaled({ id: 'figurine_marble_elephant', label: 'The Marble Elephant wakes', template: 'clockwork', level: 5, name: 'Marble Elephant', visual: { model: 'beast_mammoth', scale: 1 }, size: 'huge', caster: ITEM_CASTER.veryRare }),
  figurine_ivory_goats: pack({ id: 'figurine_ivory_goats', label: 'The Ivory Goats wake', slots: [['giant_boar', 'giant_goat'], ['giant_goat'], ['giant_goat']] }),
  figurine_golden_lions: pack({ id: 'figurine_golden_lions', label: 'The Golden Lions wake', slots: [['tiger', 'wolf'], ['tiger', 'wolf']] }),
  // Horn of Valhalla: spirit warriors (2, 3, 4 and 5 called; only three can stand, the rest lend their strength).
  horn_silver: pack({ id: 'horn_silver', label: 'Spirit warriors answer the horn', slots: Array.from({ length: 2 }, () => ['berserker', 'pirate', 'scout', 'bandit']) }),
  horn_brass: pack({ id: 'horn_brass', label: 'Spirit warriors answer the horn', slots: Array.from({ length: 3 }, () => ['berserker', 'pirate', 'scout', 'bandit']) }),
  horn_bronze: pack({ id: 'horn_bronze', label: 'Spirit warriors answer the horn', slots: Array.from({ length: 4 }, () => ['berserker', 'pirate', 'scout', 'bandit']), bonusPerExtra: 5 }),
  horn_iron: pack({ id: 'horn_iron', label: 'Spirit warriors answer the horn', slots: Array.from({ length: 5 }, () => ['berserker', 'pirate', 'scout', 'bandit']), bonusPerExtra: 5 }),
};

/** Template ids a monster feature may name. */
export const isTemplateId = (id: string): id is TemplateId => Object.prototype.hasOwnProperty.call(TEMPLATES, id);

/** The spec of a monster's Summon Aid feature: one scaled ally of `template` at `level` (caster numbers from the monster), tied to its concentration when asked. */
export function aidSpec(template: TemplateId, level: number, concentration: boolean, name?: string): ScaledSpec {
  return { mode: 'scaled', id: `aid:${template}:${level}:${concentration ? 1 : 0}${name ? `:${name}` : ''}`, label: 'An ally answers the call', template, level, concentration, ...(name ? { name } : {}) };
}

/** What the choice of a form looks at (Summon Fiend, Summon Celestial): the foes and the caster's side when the spirit is called. */
export interface FormContext {
  /** Living foes. */
  foes: number;
  /** Cells to the nearest foe. */
  nearest: number;
  /** A friend (the caster too) is under 60% of its hit points. */
  hurt: boolean;
}

/**
 * The form a spirit takes (the bot or a monster picks it; there is no form menu yet). Fiend: far foes - Devil (flies, hurls flame); a crowd -
 * Demon (Death Throes); a pair - Yugoloth (teleports onto the weak); one big foe - Demon (the hardest bite). Celestial: Defender when a friend
 * is hurt or the foes crowd in, else Avenger (the bow).
 */
export function chooseForm(template: TemplateId, ctx: FormContext): TemplateId | undefined {
  if (template === 'cinder') return ctx.nearest >= 4 ? 'fiend_devil' : ctx.foes >= 3 || ctx.foes <= 1 ? 'fiend_demon' : 'fiend_yugoloth';
  if (template === 'celestial') return ctx.hurt || ctx.foes >= 3 ? 'celestial_defender' : 'celestial_avenger';
  return undefined;
}

/** The four elemental spirits a Call Elemental Spirit cast draws from. */
export const ELEMENT_TEMPLATES: TemplateId[] = ['element_air', 'element_earth', 'element_fire', 'element_water'];

/**
 * The spec of a summon SPELL (player or monster): `summon:cast:<template>:<level>`, `<template>` being a template id or `element` (one of
 * the four, by the roll). Held by concentration, level = the slot level (not capped by the depth).
 */
export function castSpec(template: string, level: number): ScaledSpec | undefined {
  const pick = template === 'element';
  if (!pick && !isTemplateId(template)) return undefined;
  const first = (pick ? 'element_air' : template) as TemplateId;
  return {
    mode: 'scaled', id: `cast:${template}:${level}`, label: 'A spirit answers the call', template: first, level, concentration: true, uncapped: true,
    ...(pick ? { pickFrom: ELEMENT_TEMPLATES } : {}),
  };
}

/** The spec an action's `summon:<id>` effect names: a registered one, a spell's `cast:` one, or an inline `aid:` one. */
export function getSummonSpec(id: string): SummonSpec | undefined {
  const known = SUMMON_SPECS[id];
  if (known) return known;
  const c = /^cast:([a-z_]+):(\d+)$/.exec(id);
  if (c) return castSpec(c[1] as string, Number(c[2]));
  const m = /^aid:([a-z_]+):(\d+):([01])(?::(.+))?$/.exec(id);
  if (m && isTemplateId(m[1] as string)) return aidSpec(m[1] as TemplateId, Number(m[2]), m[3] === '1', m[4]);
  return undefined;
}

// ------------------------------------------------------------------------------------------------------- building

/**
 * A scaled summon's stat block as a MonsterDef (so the ordinary creature builder and every engine path work for it), at spell level `level`
 * for a caster with `caster` numbers: Armor Class, hit points, attacks, damage and its one special ability from the template (see the table above).
 */
export function scaledDef(spec: ScaledSpec, level: number, caster: CasterProfile): MonsterDef {
  if (spec.template === 'spirit_weapon') return spiritWeaponDef(level, caster);
  const parent = TEMPLATES[spec.template];
  const t = parent.forms ? TEMPLATES[spec.form && parent.forms.includes(spec.form) ? spec.form : (parent.forms[0] as TemplateId)] : parent;
  const st = templateStats(t, level);
  const lv = Math.max(1, Math.floor(level));
  const half = Math.max(1, Math.floor(lv / 2));
  const atk: ActionDef = {
    id: 'summon_attack', name: t.attack.name, description: t.attack.text, icon: 'melee', cost: 'action',
    targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus: caster.attack }, damage: [{ dice: st.damage, type: t.attack.type }],
  };
  const actions: ActionDef[] = [atk];
  const traits: TraitId[] = [];
  const auras: MonsterAura[] = [];
  const resistances: DamageType[] = [];
  const immunities: DamageType[] = [];
  const conditionImmunities: Condition[] = [];
  let deathBurst: MonsterDef['deathBurst'];
  switch (t.special) {
    case 'packTactics':
      traits.push('packTactics');
      break;
    case 'frighteningTouch':
      atk.applies = { condition: 'frightened', rounds: 1 };
      break;
    case 'feyStep':
      actions.push({
        id: 'blink', name: 'Fey Step', description: 'Bonus action: step to a free cell you can see within 30 ft. The next attack this turn has advantage.', icon: 'dash', cost: 'bonus',
        targeting: { kind: 'point', range: 6, area: { shape: 'sphere', size: 0 } }, effects: ['blink'],
      });
      break;
    // Summon Fiend (SRD 5.2): Magic Resistance (set when it is built), resistance to fire, immunity to poison. Death Throes, Hurl Flame or Claws by form.
    case 'fiendDemon':
      resistances.push('fire');
      immunities.push('poison');
      conditionImmunities.push('poisoned');
      // Death Throes: 10 ft around it, Dexterity save, 2d10 + the spell's level fire (friend and foe alike, as in the SRD).
      deathBurst = { label: 'Death Throes', radius: 2, save: 'dex', dc: caster.dc, damage: `2d10+${lv}`, type: 'fire', after: 'burning' };
      break;
    case 'fiendDevil':
      resistances.push('fire');
      immunities.push('poison');
      conditionImmunities.push('poisoned');
      // Hurl Flame: a ranged spell attack, 150 ft.
      atk.icon = 'spell';
      atk.targeting = { kind: 'creature', melee: false, range: 30 };
      atk.description = 'Ranged spell attack, 150 ft: fire damage. Devil\'s Sight: magical darkness does not stop its sight.';
      break;
    case 'fiendYugoloth':
      resistances.push('fire');
      immunities.push('poison');
      conditionImmunities.push('poisoned');
      // Fiendish Teleportation: right after a Claws attack hits or misses it may teleport up to 30 ft to an open space it can see.
      atk.effects = ['teleportAfter'];
      atk.description = 'Melee attack. Right after it hits or misses, the yugoloth can teleport up to 30 ft to an open space it can see.';
      break;
    // Summon Celestial (SRD 5.2): resistance to radiant, immune to charm and fright, flies, Healing Touch once.
    case 'celestialAvenger':
    case 'celestialDefender':
      resistances.push('radiant');
      conditionImmunities.push('charmed', 'frightened');
      if (t.special === 'celestialAvenger') {
        atk.icon = 'spell';
        atk.targeting = { kind: 'creature', melee: false, range: 30 };
        atk.description = 'Ranged spell attack, 150 ft: radiant damage.';
      } else {
        // Radiant Mace: a hit also gives a friend within 10 ft of the celestial temporary hit points (1d10 + the spell level).
        atk.effects = [`maceWard:1d10+${lv}`];
        traits.push('guardian');
        atk.description = 'Melee attack: radiant damage, and a friend within 10 ft gains temporary hit points.';
      }
      // Healing Touch (once per day): the SRD action, 2d8 + 2 + the spell's level.
      actions.push({
        id: 'healing_touch', name: 'Healing Touch', description: `Heal a friend you touch for 2d8+${2 + lv}. Once.`, icon: 'heal', cost: 'action',
        targeting: { kind: 'creature', melee: true, range: 1, friendly: true }, heal: `2d8+${2 + lv}`, uses: { resource: 'Healing Touch', amount: 1 }, effects: ['spiritHeal'],
      });
      break;
    case 'shadeGuard':
      resistances.push('necrotic');
      immunities.push('poison');
      traits.push('guardian');
      break;
    case 'ironBody':
      resistances.push('bludgeoning', 'piercing', 'slashing');
      traits.push('guardian');
      break;
    case 'dragonBreath':
      actions.push({
        id: 'drake_breath', name: 'Fire Breath', description: 'A cone of flame. Recharge 5-6.', icon: 'breath', cost: 'action',
        targeting: { kind: 'point', range: 0, area: { shape: 'cone', size: 3 } }, recharge: 5,
        save: { ability: 'dex', dc: caster.dc, halfOnSave: true }, damage: [{ dice: `${Math.max(2, lv)}d6`, type: 'fire' }],
      });
      immunities.push('fire');
      break;
    case 'restrainingRoots':
      atk.applies = { condition: 'restrained', rounds: 1 };
      break;
    case 'psychicRider':
      (atk.damage as NonNullable<ActionDef['damage']>).push({ dice: `${half}d6`, type: 'psychic' });
      break;
    case 'darkStep':
      resistances.push('necrotic');
      actions.push({
        id: 'blink', name: 'Dark Step', description: 'Bonus action: step to a free cell you can see within 30 ft. The next attack this turn has advantage.', icon: 'dash', cost: 'bonus',
        targeting: { kind: 'point', range: 6, area: { shape: 'sphere', size: 0 } }, effects: ['blink'],
      });
      break;
    case 'spiritWeapon':
      break;
    case 'elementAura':
      auras.push({
        id: 'element_aura', name: 'Element aura', description: `Foes next to the spirit take ${t.element} damage at the end of its turn (save for half).`, radius: 1, trigger: 'ownerTurnEnd',
        save: { ability: 'con', dc: caster.dc }, damage: [{ dice: `${half}d4`, type: t.element as DamageType }], halfOnSave: true, magical: true,
      });
      if (t.element === 'fire' || t.element === 'cold' || t.element === 'lightning') immunities.push(t.element);
      // HOUSE RULE (Guardian): the stone spirit is the one that draws the blows.
      if (t.id === 'element_earth' || t.id === 'element_water') traits.push('guardian');
      break;
  }
  if (st.attacks > 1) {
    actions.unshift({
      id: 'multiattack', name: 'Multiattack', description: `${st.attacks} attacks.`, icon: 'special', cost: 'action',
      targeting: { kind: 'creature', melee: true, range: 1 }, multiattack: Array.from({ length: st.attacks }, () => 'summon_attack'),
    });
  }
  return {
    id: `summon_${t.id}`, name: spec.name ?? t.name, size: spec.size ?? t.size, type: t.type, cr: Math.max(0.125, lv / 2), xp: 0,
    ac: st.ac, hp: st.hp, hpDice: '1d1', speedFt: t.speedFt, abilities: { ...t.abilities }, proficiencyBonus: Math.max(2, caster.attack - 2),
    saveProficiencies: [], resistances, vulnerabilities: [], immunities, conditionImmunities,
    traits, actions, visual: { ...(spec.visual ?? t.visual) }, themes: [], role: 'standard', description: t.description,
    ...(auras.length > 0 ? { auras } : {}), ...(deathBurst ? { deathBurst } : {}),
  };
}

/** The monster of a chain that fits the depth's challenge cap: the first one at or under it, else the last (weakest). */
export function fitFromChain(chain: string[], depth: number): MonsterDef | undefined {
  const cap = summonCrCap(depth);
  const defs = chain.map((id) => MONSTERS.find((m) => m.id === id)).filter((d): d is MonsterDef => d !== undefined);
  return defs.find((d) => d.cr <= cap) ?? defs[defs.length - 1];
}

/**
 * A random table entry (Bag of Tricks) that fits the cap: the rolled beast, or when it is too strong the strongest of the table that fits
 * (the weakest when none does).
 */
export function fitFromTable(table: string[], roll: number, depth: number): MonsterDef | undefined {
  const cap = summonCrCap(depth);
  const defs = table.map((id) => MONSTERS.find((m) => m.id === id)).filter((d): d is MonsterDef => d !== undefined);
  const rolled = defs[roll % defs.length];
  if (rolled && rolled.cr <= cap) return rolled;
  const fits = defs.filter((d) => d.cr <= cap).sort((a, b) => b.cr - a.cr);
  return fits[0] ?? [...defs].sort((a, b) => a.cr - b.cr)[0];
}

/** What a spec calls at a depth. */
export interface SummonPlan {
  defs: { def: MonsterDef; scaledLevel?: number }[];
  /** Slots that did not fit under the cap on the side (`bonusPerExtra` turns them into hit points). */
  extra: number;
}

/** Plan a summon: `room` is how many more may stand on the side, `roll` picks the table entry of a random spec, `caster` is the summoner's own profile (a spec's fixed one wins). */
export function planSummon(spec: SummonSpec, depth: number, room: number, roll: number, caster: CasterProfile, form?: TemplateId): SummonPlan {
  if (spec.mode === 'scaled') {
    const level = spec.uncapped ? spec.level : Math.min(spec.level, depthLevelCap(depth));
    const picked = spec.pickFrom ? { ...spec, template: spec.pickFrom[roll % spec.pickFrom.length] as TemplateId } : spec;
    const use = form ? { ...picked, form } : picked;
    return { defs: room > 0 ? [{ def: scaledDef(use, level, spec.caster ?? caster), scaledLevel: level }] : [], extra: 0 };
  }
  const chosen = spec.random ? [spec.slots[roll % spec.slots.length] as string[]] : spec.slots;
  const defs: SummonPlan['defs'] = [];
  for (const chain of chosen) {
    const def = spec.random && chain.length === 1 ? fitFromTable(spec.slots.map((s) => s[0] as string), roll, depth) : fitFromChain(chain, depth);
    if (def) defs.push({ def });
  }
  const extra = Math.max(0, defs.length - Math.max(0, room));
  return { defs: defs.slice(0, Math.max(0, room)), extra };
}

/** One summoned creature: the stat block as a creature of the summoner's side, flagged as a summon. */
export function makeSummon(def: MonsterDef, id: string, pos: GridPos, summoner: Pick<Creature, 'id' | 'faction'>): Creature {
  const c = instantiateMonster(def, id, pos);
  c.faction = summoner.faction === 'enemy' ? 'enemy' : 'ally';
  c.resources[SUMMON_FLAG] = { ...flagPool(summoner.id), name: summoner.id };
  if (def.id === 'summon_spirit_weapon') c.resources[SPIRIT_WEAPON_FLAG] = flagPool('spiritWeapon');
  // Summon Fiend and Summon Celestial forms: Magic Resistance, flight (the hidden flags the engine reads).
  const t = TEMPLATES[def.id.replace(/^summon_/, '') as TemplateId];
  if (t?.magicResistance) c.resources['_magicResistance'] = flagPool('magicResistance');
  if (t?.flies) c.resources['_flying'] = flagPool('flying');
  return c;
}

// --------------------------------------------------------------------------------------------------- placement

/**
 * Free cells for `n` new creatures near `near` (the summoner): walkable, no hazard, not occupied, reachable by a walk from `near` of at
 * most 6 steps, nearest first, ties toward the foes (so they appear between the summoner and the fight), then by position (deterministic).
 */
export function summonCells(nav: NavGrid, near: GridPos, n: number, taken: (p: GridPos) => boolean, toward?: GridPos): GridPos[] {
  const out: { p: GridPos; d: number; f: number }[] = [];
  const R = 5;
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const p = { x: near.x + dx, y: near.y + dy };
      if ((dx === 0 && dy === 0) || !nav.inBounds(p) || !nav.isWalkable(p) || nav.hazardAt(p) !== 'none' || taken(p)) continue;
      if (!nav.findPath(near, p, { maxCost: 6 })) continue;
      out.push({ p, d: chebyshev(near, p), f: toward ? chebyshev(toward, p) : 0 });
    }
  }
  out.sort((a, b) => a.d - b.d || a.f - b.f || a.p.y - b.p.y || a.p.x - b.p.x);
  return out.slice(0, n).map((o) => o.p);
}

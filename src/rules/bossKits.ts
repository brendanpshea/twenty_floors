import { Rng, hashSeed } from '../core/rng';
import { MONSTERS } from '../data/monsters';
import type { ActionDef, Creature, DamageType, MonsterDef } from '../core/types';
import { withModifier, averageDice } from './dice';
import { addFeatures } from './monster';
import { getSpell, spellToAction, upcastAction, type Caster } from './spells';
import { abilityMod, flagPool } from './util';

/**
 * Boss kits (HOUSE RULE, original). A floor's boss keeps its stat block and rolls ONE kit from a shared table: a few extra tricks the
 * party can read about, plan for and counter with a single consumable found on the same floor (the kit's "bane").
 *
 * - The kit is rolled once per floor from the floor seed (`kitForFloor`), so it is the same on a resumed floor, a retry, and in the
 *   balance harness. A boss no kit is eligible for has none (golems, dragons and the like are hard enough).
 * - What a kit grants is built from rules the engine already has (resistances, Sneak Attack, Uncanny Dodge, Pack Tactics, Indomitable,
 *   Action Surge, Second Wind, the grapple and fear conditions, the Hold Person, Bane and Spirit Guardians spells). The three small
 *   engine hooks are: `whenBloodied` (an action usable only at half hit points or less), `kitCast` (the monster AI opens with it,
 *   src/rules/ai.ts) and `relentlessRage` (drop to 1 hit point once, src/rules/combat.ts).
 * - The bane is a timed potion or oil that ALREADY exists (src/data/magicItems.ts). `src/gen/caches.ts` hides exactly one of them in a
 *   searchable cache off the boss room, with a note (the hint); the bot and the companion use `banesOf` / `kitOf` to play around it.
 *
 * Monk master, Reckless brute, Duelist and Warded foe use the monster features (`MonsterDef.features`, via `addFeatures` in monster.ts).
 * TODO: Dust of Appearance as an Assassin bane (it reveals the unseen, it does not stop a sneak attack).
 */

/** The spirit template a Summoner calls, from what the boss is (undead: grave, hag or caster: glimmer, fiend: cinder, goblinoid or beast: wild). */
function summonTemplate(boss: Creature): 'wild' | 'grave' | 'glimmer' | 'cinder' {
  const type = MONSTERS.find((m) => m.id === boss.defId)?.type;
  if (boss.defId.includes('hag')) return 'glimmer';
  // Goblinoids are fey in the SRD 5.2 but keep wolves and beasts: a Wild Spirit.
  if (/goblin|bugbear|hobgoblin/.test(boss.defId)) return 'wild';
  if (type === 'undead') return 'grave';
  if (type === 'fiend') return 'cinder';
  if (type === 'fey' || boss.defId === 'mage' || boss.defId === 'archmage') return 'glimmer';
  return 'wild';
}

/** The numbers a re-tune may move (one pass: DCs, damage, recharge, hit points). */
export const KIT_TUNING = {
  /** Added to every kit spell and save DC. */
  dcBonus: 1,
  /** Multiplier on the boss's hit points while it carries a kit (a kit is added strength, so this stays 1 unless a kit needs it). */
  hpScale: 1,
  /** Rage damage by floor depth (SRD barbarian: 2, 3, 4). */
  rageDamage: (depth: number): number => (depth >= 17 ? 4 : depth >= 9 ? 3 : 2),
  /** Sneak Attack dice by floor depth. */
  sneakDice: (depth: number): number => Math.min(8, Math.max(1, Math.floor(depth / 2))),
  /** Hold Person recharge (5 = 5-6). */
  holdRecharge: 5,
  /** Share of floors whose eligible boss rolls a kit (the rest keep the plain boss, so a whole floor stays winnable on a first try). */
  chance: 0.7,
  /** Per-kit hit point multipliers (default 1). */
  kitHp: { 'grappler@otyugh': 0.8, 'grappler@shambling_mound': 0.9, berserker: 0.7, assassin: 1, grappler: 1.3, packalpha: 1.5, warlord: 1.5, darkpriest: 1.5, spiritguard: 1.5, hexer: 1.5, monk: 1.5, brute: 1.5, duelist: 1.5, warded: 1.5, summoner: 1, 'grappler@chuul': 1 } as Record<string, number>,
  /** The most a kit may multiply the boss's hit points by (owner rule: the trick and the bane are the difficulty, not a pile of hit points). */
  hpCap: 1.5,
  /** A kitted boss's hit points times this, by floor (a smoothing nudge below 1 for floors whose kitted boss was too hard). */
  hpEase: { 4: 0.65, 5: 0.6, 6: 0.9, 8: 0.9 } as Record<number, number>,
  /** Per-kit extra flat damage on every weapon attack, on top of `dmgBonus`. Any value; unset means 0. Keys as `kitHp` (per boss, per depth band). */
  kitDmg: { 'assassin@goblin_boss': -2, 'assassin@vampire_spawn': 8, 'berserker@ogre@3-3': -3, 'berserker@ogre@4-9': 6, 'berserker@hill_giant': -4, 'brute@ogre': 8, 'packalpha@ghoul': 6, 'packalpha@werebear': 6, 'packalpha@goblin_boss': 0, 'warlord@pirate_captain': -2, 'warlord@7-9': 8, 'monk@goblin_boss': -2, 'monk@7-9': 4, 'duelist@9-9': 6, 'warded@vampire_spawn': 6, 'warded@night_hag': 6, warded: 2, summoner: 3, 'summoner@ghoul': 6 } as Record<string, number>,
  /** Flat damage added to every weapon attack of a kitted boss: a floor 3 to 6 boss hits too softly for a trick to matter. */
  dmgBonus: (depth: number): number => Math.round(Math.min(depth, 6) * 0.8),
  /** Per-kit extra save DC on top of `dcBonus` (Hold Person, Fear, Charm, Stunning Strike, the howl...). Any value; unset means 0. */
  kitDc: { spiritguard: -3, 'grappler@otyugh': -3, 'grappler@shambling_mound': -2, 'grappler@chuul': -2, packalpha: 3, 'packalpha@ghoul': 6, 'packalpha@werebear': 6, 'packalpha@goblin_boss': 1, 'darkpriest@night_hag': -2, 'hexer@mage': 4, 'monk@goblin_boss': -2, 'monk@7-9': 5, 'duelist@9-9': 6, warded: 3, 'warded@vampire_spawn': 6, 'warded@night_hag': 6 } as Record<string, number>,
  /** Per-kit extra save DC for each floor of depth (the heroes' saves grow with depth, so a flat bonus is too soft deep and too hard early). */
  kitDcPerDepth: { spiritguard: 0.2, hexer: 0.3, warded: 0.5 } as Record<string, number>,
  /** Per-kit extra slot levels above the spell's own level for the kit's damaging spells (Spirit Guardians, Guiding Bolt): more dice. Any value; unset means 0. */
  castLevel: { spiritguard: 3, 'spiritguard@green_hag': 1 } as Record<string, number>,
  /** Summoner: level of the called spirit (the engine caps it at half the floor depth) and when the boss calls it. */
  /** Summoner: how many times a fight the spirit may be called (a second call once the first is gone). */
  summonCalls: 2,
  summonTrigger: 'start' as 'start' | 'bloodied',
  summonLevel: (depth: number): number => Math.min(9, Math.max(2, Math.floor(depth / 2) + 1)),
  /** A kitted boss has at least this many hit points (a floor 3 boss of 22 hit points dies in a round, before any trick matters). */
  hpFloor: (depth: number): number => 12 * depth + 36,
};

/**
 * A tuning table value for a kit, with an optional per-boss override (`kit@bossId`) and per-depth-band override (`kit@bossId@lo-hi`, or `kit@lo-hi`
 * without a boss): the most specific key that matches wins. Lets one kit be harder on the floor 4 hag and softer on the floor 8 oni.
 */
export function tuned<T>(table: Record<string, T>, kitId: string, bossId: string | undefined, depth: number): T | undefined {
  const keys: string[] = [];
  const bands = Object.keys(table).filter((k) => k.startsWith(`${kitId}@`));
  const inBand = (k: string): boolean => {
    const m = /(\d+)-(\d+)$/.exec(k);
    return m !== null && depth >= Number(m[1]) && depth <= Number(m[2]);
  };
  if (bossId) {
    keys.push(...bands.filter((k) => k.startsWith(`${kitId}@${bossId}@`) && inBand(k)));
    keys.push(`${kitId}@${bossId}`);
  }
  keys.push(...bands.filter((k) => /^[a-z]+@\d+-\d+$/.test(k) && inBand(k)));
  keys.push(kitId);
  for (const k of keys) if (k in table) return table[k];
  return undefined;
}

export type KitTrigger = 'start' | 'bloodied' | 'recharge';

export interface BossKit {
  id: string;
  /** Short player-facing name. */
  name: string;
  /** One plain line for the floor clue (a note found with the bane). */
  hint: string;
  /** What the companion says when the hero holds no bane (short). */
  danger: string;
  /** The end of the companion's line when the hero holds a bane: what the bane does (at most 24 characters). */
  nudge: string;
  /** When the main trick kicks in. */
  trigger: KitTrigger;
  /** Boss stat blocks (by monster id) that may roll it, with a weight. A boss not listed here is never given this kit. */
  eligible: Record<string, number>;
  /** Existing consumable item ids, ANY of which counters it. The first is the strongest and the one the measurements use. */
  banes: string[];
  /** A bane-only entry (`creatureKit`): changes nothing about the boss, only names the consumables that help against it as it is. */
  passive?: boolean;
  /** Give the boss its kit. */
  apply(boss: Creature, ctx: KitCtx): void;
}

export interface KitCtx {
  depth: number;
  bossId: string;
}

// --------------------------------------------------------------------------- helpers

const best = (c: Creature, abilities: Array<keyof Creature['abilities']>): number => Math.max(...abilities.map((a) => abilityMod(c.abilities[a])));

/** The boss's spell numbers (a monster has no class: its best mental ability is its casting ability). */
function casterOf(c: Creature): Caster {
  const mod = best(c, ['int', 'wis', 'cha']);
  const pb = c.proficiencyBonus;
  return { ability: 'wis', mod, dexMod: abilityMod(c.abilities.dex), pb, level: Math.max(1, Math.round(c.level)), attack: pb + mod, dc: 8 + pb + mod + KIT_TUNING.dcBonus };
}

const kitDc = (kitId: string, depth: number, bossId?: string): number => (tuned(KIT_TUNING.kitDc, kitId, bossId, depth) ?? 0) + Math.round((tuned(KIT_TUNING.kitDcPerDepth, kitId, bossId, depth) ?? 0) * depth);

const dcOf = (c: Creature, ability: keyof Creature['abilities']): number => 8 + c.proficiencyBonus + abilityMod(c.abilities[ability]) + KIT_TUNING.dcBonus;

/** A spell from src/data/spells.ts as a monster action the AI opens with (the engine's own spell resolution plays it). */
function spellAction(boss: Creature, spellId: string, pool: string, kitId: string, depth: number): ActionDef {
  const spell = getSpell(spellId);
  if (!spell) throw new Error(`Boss kit: unknown spell ${spellId}`);
  const caster = casterOf(boss);
  // Spells with no upcast rule of their own (Spirit Guardians) gain one die per level.
  const a = upcastAction(spellToAction({ ...spell, upcast: spell.upcast ?? { dice: 1 } }, { ...caster, dc: caster.dc + kitDc(kitId, depth, boss.defId) }), tuned(KIT_TUNING.castLevel, kitId, boss.defId, depth) ?? 0);
  // 'spell' would hand the action to the hero's spell policy; 'magic' keeps it magical (Magic Resistance, counters).
  a.effects = [...(a.effects ?? []).filter((e) => e !== 'spell'), 'magic', 'kitCast'];
  a.uses = { resource: pool, amount: 1 };
  // A boss keeps its distance: a single-target spell reaches across the room.
  if (a.targeting.kind === 'creature') a.targeting = { ...a.targeting, range: 12 };
  grantPool(boss, pool, 1);
  return a;
}

function grantPool(c: Creature, key: string, n: number, name = key): void {
  c.resources[key] = { name, current: n, max: n, refresh: 'floor' };
}

function addAction(c: Creature, a: ActionDef): void {
  c.actions = [...c.actions.filter((x) => x.id !== a.id), a];
}

function addTrait(c: Creature, t: Creature['traits'][number]): void {
  if (!c.traits.includes(t)) c.traits = [...c.traits, t];
}

function resist(c: Creature, types: DamageType[]): void {
  for (const t of types) if (!c.resistances.includes(t) && !c.immunities.includes(t)) c.resistances = [...c.resistances, t];
}

/** The boss's strongest single melee attack (its best `atk` action, not a multiattack). */
function bestMelee(c: Creature): ActionDef | undefined {
  const melee = c.actions.filter((a) => a.attack && !a.multiattack && a.cost === 'action' && a.targeting.kind === 'creature' && a.targeting.melee && (a.damage?.length ?? 0) > 0);
  return melee.sort((x, y) => dmg(y) - dmg(x))[0];
}

const dmg = (a: ActionDef): number => (a.damage ?? []).reduce((s, p) => s + averageDice(p.dice), 0);

/** Add a flat bonus to the first damage part of every weapon attack the boss has (rage). */
function addDamage(c: Creature, n: number): void {
  c.actions = c.actions.map((a) => (a.attack && !a.multiattack && a.damage && a.damage.length > 0 && a.cost === 'action' ? { ...a, damage: a.damage.map((p, i) => (i === 0 ? { ...p, dice: withModifier(p.dice, n) } : p)) } : a));
}

function scaleHp(c: Creature, kitId: string, depth: number, bossId: string): void {
  // Difficulty comes from the trick and the bane, not from piles of hit points: the multiplier is capped (`hpCap`).
  const k = KIT_TUNING.hpScale * Math.min(KIT_TUNING.hpCap, tuned(KIT_TUNING.kitHp, kitId, bossId, depth) ?? 1);
  const base = Math.max(c.maxHp, KIT_TUNING.hpFloor(depth));
  if (k === 1 && base === c.maxHp) return;
  c.maxHp = Math.round(base * k);
  c.hp = c.maxHp;
}

function mark(c: Creature, kitId: string): void {
  c.resources['_kit'] = { ...flagPool(kitId) };
}

// --------------------------------------------------------------------------- the kits

export const BOSS_KITS: BossKit[] = [
  {
    id: 'berserker',
    nudge: 'It evens the odds.',
    name: 'Berserker',
    hint: 'Notes warn the boss rages: blades and clubs barely scratch it. Stone-hard skin evens it out.',
    danger: 'It rages. Weapons only half hurt it.',
    trigger: 'start',
    eligible: { ogre: 3, hill_giant: 3, stone_giant: 1, fire_giant: 3, cloud_giant: 2, storm_giant: 2, werebear: 3, gladiator: 1, goblin_boss: 2, pirate_captain: 1, tough_boss: 3, bugbear_stalker: 2 },
    banes: ['potion_of_stoneskin', 'potion_of_invulnerability'],
    apply(boss, ctx) {
      // Rage (SRD barbarian): resistance to bludgeoning, piercing and slashing, and extra melee damage. Turn one, to the end of the fight.
      resist(boss, ['bludgeoning', 'piercing', 'slashing']);
      addDamage(boss, KIT_TUNING.rageDamage(ctx.depth));
      // Frenzy: one more melee attack as a bonus action.
      const hit = bestMelee(boss);
      if (hit) addAction(boss, { ...hit, id: 'kit_frenzy', name: 'Frenzy', description: 'Bonus action: one more blow while raging.', cost: 'bonus', effects: [...(hit.effects ?? []), 'kitCast'] });
      // Relentless Rage: drops to 1 hit point once instead of falling (resources read in combat.ts).
      grantPool(boss, 'relentlessRage', 1, 'Relentless Rage');
    },
  },
  {
    id: 'assassin',
    nudge: 'It spoils its aim.',
    name: 'Assassin',
    hint: 'Notes warn the boss strikes from the blind side. Anything that makes it miss blunts the knife.',
    danger: 'It stabs hard from the blind side.',
    trigger: 'start',
    eligible: { goblin_boss: 2, pirate_captain: 2, tough_boss: 2, cloaker: 3, gladiator: 1, vampire_spawn: 2, mage: 1, bugbear_stalker: 3 },
    banes: ['potion_of_blur', 'potion_of_mirror_image', 'potion_of_greater_invisibility'],
    apply(boss, ctx) {
      // Sneak Attack every turn (the engine's rule; blur's disadvantage switches it off), and Uncanny Dodge.
      boss.resources['_sneakAttack'] = { name: 'Sneak Attack', current: KIT_TUNING.sneakDice(ctx.depth), max: 0, refresh: 'longRest' };
      boss.resources['_sneakAlways'] = flagPool('sneakAlways');
      boss.resources['_uncannyDodge'] = flagPool('uncannyDodge');
    },
  },
  {
    id: 'grappler',
    nudge: 'It frees you.',
    name: 'Grappler',
    hint: 'Notes warn the boss seizes and crushes. Slick oil or a giant\'s strength breaks the hold.',
    danger: 'It grabs you, then hits you hard.',
    trigger: 'start',
    eligible: { ogre: 2, hill_giant: 2, stone_giant: 2, fire_giant: 2, cloud_giant: 1, otyugh: 3, shambling_mound: 3, chuul: 3, treant: 3, gladiator: 1, tough_boss: 1, bugbear_stalker: 2 },
    banes: ['potion_of_freedom_of_movement', 'oil_of_slipperiness', 'potion_of_giant_strength_hill'],
    apply(boss, ctx) {
      // Seize: a bonus-action grapple (Strength save). A grappled hero is also held fast (Restrained), so it is hit with advantage.
      const dc = dcOf(boss, 'str') + kitDc('grappler', ctx.depth, boss.defId);
      addAction(boss, {
        id: 'kit_seize',
        name: 'Seize',
        description: 'Bonus action: grab a creature in reach (Strength save). A held target is restrained and easy to hit.',
        icon: 'special',
        cost: 'bonus',
        targeting: { kind: 'creature', melee: true, range: boss.size === 'huge' ? 2 : 1 },
        save: { ability: 'str', dc, halfOnSave: false },
        applies: { condition: 'grappled', saveEnds: { ability: 'str', dc } },
        alsoApplies: [{ condition: 'restrained', endsWith: true }],
        effects: ['kitCast'],
      });
    },
  },
  {
    id: 'packalpha',
    nudge: 'It stops the howl.',
    name: 'Pack alpha',
    hint: 'Notes warn the boss howls when hurt, and the pack loses its nerve. Courage helps.',
    danger: 'It howls when hurt. Stay brave.',
    trigger: 'bloodied',
    eligible: { goblin_boss: 3, ghoul: 3, werebear: 3, tough_boss: 1, bugbear_stalker: 2 },
    banes: ['potion_of_heroism'],
    apply(boss, ctx) {
      addTrait(boss, 'packTactics');
      // Chilling Howl, once, when bloodied: a Wisdom save or Frightened (disadvantage to hit, cannot close in).
      const dc = dcOf(boss, 'cha') + 3 + kitDc('packalpha', ctx.depth, boss.defId);
      addAction(boss, {
        id: 'kit_howl',
        name: 'Chilling Howl',
        description: 'When bloodied (recharge 5-6): everyone near makes a Wisdom save or is frightened.',
        icon: 'special',
        cost: 'action',
        targeting: { kind: 'point', range: 0, area: { shape: 'sphere', size: 6 } },
        save: { ability: 'wis', dc, halfOnSave: false },
        applies: { condition: 'frightened', rounds: 10, saveEnds: { ability: 'wis', dc } },
        recharge: 5,
        effects: ['whenBloodied', 'kitCast'],
      });
    },
  },
  {
    id: 'warlord',
    nudge: 'It beats its speed.',
    name: 'Warlord',
    hint: 'Notes warn the boss fights on when hurt, swinging twice. Speed beats it.',
    danger: 'When hurt it swings twice.',
    trigger: 'bloodied',
    eligible: { pirate_captain: 3, tough_boss: 3, gladiator: 3, fire_giant: 2, storm_giant: 2, cloud_giant: 2, goblin_boss: 2, mage: 1, archmage: 1, bugbear_stalker: 1 },
    banes: ['potion_of_speed'],
    apply(boss, ctx) {
      // Action Surge when bloodied, Second Wind, Indomitable: the fighter's own features, on a monster.
      addAction(boss, {
        id: 'kit_surge',
        name: 'Action Surge',
        description: 'When bloodied: one extra action this turn.',
        icon: 'surge',
        cost: 'free',
        targeting: { kind: 'self' },
        uses: { resource: 'kit_surge', amount: 1 },
        effects: ['actionSurge', 'whenBloodied', 'kitCast'],
      });
      grantPool(boss, 'kit_surge', 1, 'Action Surge');
      addAction(boss, {
        id: 'kit_second_wind',
        name: 'Second Wind',
        description: 'Bonus action: regain hit points.',
        icon: 'heal',
        cost: 'bonus',
        targeting: { kind: 'self' },
        heal: `1d10+${Math.max(4, Math.round(boss.level * 2))}`,
        uses: { resource: 'kit_second_wind', amount: 1 },
        effects: ['secondWind'],
      });
      grantPool(boss, 'kit_second_wind', 1, 'Second Wind');
      grantPool(boss, 'indomitable', 1, 'Indomitable');
    },
  },
  {
    id: 'darkpriest',
    nudge: 'It stops the hold.',
    name: 'Dark priest',
    hint: 'Notes warn the boss freezes people in place. Slippery limbs cannot be held.',
    danger: 'It can freeze you in place.',
    trigger: 'recharge',
    eligible: { goblin_boss: 1, green_hag: 2, night_hag: 2, ghoul: 2, mage: 2, archmage: 2 },
    banes: ['potion_of_freedom_of_movement', 'oil_of_slipperiness'],
    apply(boss, ctx) {
      // Hold Person on its first turn, then again whenever it recharges on a 5 or 6.
      const dc = casterOf(boss).dc + 2 + kitDc('darkpriest', ctx.depth, boss.defId);
      addAction(boss, {
        id: 'kit_hold',
        name: 'Hold Person',
        description: 'A murmured word locks a victim\'s limbs.',
        icon: 'spell',
        cost: 'action',
        targeting: { kind: 'creature', melee: false, range: 12 },
        save: { ability: 'wis', dc, halfOnSave: false },
        applies: { condition: 'paralyzed', saveEnds: { ability: 'wis', dc } },
        recharge: KIT_TUNING.holdRecharge,
        effects: ['humanoidOnly', 'magic', 'kitCast'],
      });
    },
  },
  {
    id: 'spiritguard',
    nudge: 'It dulls the light.',
    name: 'Spirit guardian',
    hint: 'Notes warn the boss walks in a ring of fierce light. Warding against it, or speed to burst it down, helps.',
    danger: 'Spirits burn all who stand close.',
    trigger: 'start',
    eligible: { night_hag: 2, green_hag: 2, oni: 2, ghoul: 1, mage: 1, archmage: 1, goblin_boss: 1 },
    banes: ['potion_of_speed', 'potion_of_resistance_radiant'],
    apply(boss, ctx) {
      const a = spellAction(boss, 'spirit_guardians', 'kit_spirits', 'spiritguard', ctx.depth);
      addAction(boss, a);
    },
  },
  {
    id: 'hexer',
    nudge: 'It shrugs off the fear.',
    name: 'Hexer',
    hint: 'Notes warn the boss throws fear and curses. Courage, or a ward against evil, turns them aside.',
    danger: 'It spreads fear and curses.',
    trigger: 'start',
    eligible: { green_hag: 3, night_hag: 3, mage: 3, archmage: 3, oni: 2, rakshasa: 3, goblin_boss: 1 },
    banes: ['potion_of_heroism', 'potion_of_protection', 'potion_of_bless'],
    apply(boss, ctx) {
      // Fear (SRD): a Wisdom save or Frightened, in a wide burst around the boss; it recharges. Then Bane on the party and two Curse Bolts.
      const dc = casterOf(boss).dc + 2 + kitDc('hexer', ctx.depth, boss.defId);
      addAction(boss, {
        id: 'kit_fear',
        name: 'Fear',
        description: 'Recharge 5-6: everyone in a cone before it makes a Wisdom save or is frightened.',
        icon: 'spell',
        cost: 'action',
        // SRD Fear is a cone: it is aimed at the party, so a caster that keeps its distance still lands it.
        targeting: { kind: 'point', range: 0, area: { shape: 'cone', size: 8 } },
        save: { ability: 'wis', dc, halfOnSave: false },
        applies: { condition: 'frightened', rounds: 10, saveEnds: { ability: 'wis', dc } },
        recharge: 5,
        effects: ['magic', 'kitCast'],
      });
      addAction(boss, spellAction(boss, 'bane', 'kit_bane', 'hexer', ctx.depth));
      const bolt = spellAction(boss, 'guiding_bolt', 'kit_bolt', 'hexer', ctx.depth);
      grantPool(boss, 'kit_bolt', 2, 'Curse Bolt');
      addAction(boss, { ...bolt, id: 'kit_bolt', name: 'Curse Bolt' });
    },
  },
  {
    id: 'monk',
    nudge: 'It blunts the stun.',
    name: 'Monk master',
    hint: 'Notes warn the boss strikes pressure points and swats arrows. Anything that spoils its aim helps.',
    danger: 'Its blows can stun you.',
    trigger: 'start',
    eligible: { gladiator: 2, goblin_boss: 1, tough_boss: 2, pirate_captain: 0 },
    banes: ['potion_of_blur', 'potion_of_mirror_image', 'potion_of_heroism'],
    apply(boss, ctx) {
      // Stunning Strike (Constitution save or Stunned), Flurry of Blows (a bonus attack) and Deflect Missiles, from the new monster features.
      const dc = 8 + boss.proficiencyBonus + best(boss, ['str', 'dex', 'wis']) + KIT_TUNING.dcBonus + 1 + kitDc('monk', ctx.depth, boss.defId);
      addFeatures(boss, { stunningStrike: { dc, uses: 3 }, deflectMissiles: { reduce: `1d10+${Math.max(3, ctx.depth)}` }, lightFeet: true });
      const hit = bestMelee(boss);
      if (hit) addAction(boss, { ...hit, id: 'kit_flurry', name: 'Flurry of Blows', description: 'Bonus action: one more strike.', cost: 'bonus', effects: [...(hit.effects ?? []), 'kitCast'] });
    },
  },
  {
    id: 'brute',
    nudge: 'It spoils its swings.',
    name: 'Reckless brute',
    hint: 'Notes warn the boss swings wildly and does not guard. Anything that fouls its aim cuts its edge.',
    danger: 'It swings wildly and hits hard.',
    trigger: 'start',
    eligible: { ogre: 3, hill_giant: 3, stone_giant: 2, fire_giant: 3, cloud_giant: 2, storm_giant: 3, werebear: 1, gladiator: 1, goblin_boss: 1, pirate_captain: 1, tough_boss: 2, bugbear_stalker: 2 },
    banes: ['potion_of_blur', 'potion_of_stoneskin'],
    apply(boss, ctx) {
      // Reckless Attack: advantage on its own attacks (and on those against it) while it has half its hit points or more; extra weapon damage.
      addFeatures(boss, { recklessAttack: true, relentless: {} });
      addDamage(boss, Math.max(4, Math.round(ctx.depth * 1.2)));
    },
  },
  {
    id: 'duelist',
    nudge: 'It beats its guard.',
    name: 'Duelist',
    hint: 'Notes warn the boss parries, taunts and barks orders. Speed or nerve beats it.',
    danger: 'It parries and cows its foes.',
    trigger: 'start',
    eligible: { pirate_captain: 3, gladiator: 3, marilith: 3, storm_giant: 1, goblin_boss: 2, tough_boss: 2 },
    banes: ['potion_of_speed', 'potion_of_heroism'],
    apply(boss, ctx) {
      // Cutting Words (a reaction that spoils an attack roll), Menacing Attack (Wisdom save or Frightened) and Commander's Strike, from the battle master features.
      const dc = 8 + boss.proficiencyBonus + best(boss, ['str', 'dex', 'cha']) + KIT_TUNING.dcBonus + kitDc('duelist', ctx.depth, boss.defId);
      addFeatures(boss, {
        cuttingWords: { die: ctx.depth >= 8 ? 'd10' : 'd8', uses: 4 },
        superiority: { dice: 4, die: ctx.depth >= 8 ? 'd10' : 'd8', dc, maneuvers: ['menacing', 'commander'] },
      });
    },
  },
  {
    id: 'warded',
    nudge: 'It turns the spell.',
    name: 'Warded foe',
    hint: 'Notes warn the boss is an unholy thing that frightens and charms. A ward against evil turns it aside.',
    danger: 'It frightens and charms.',
    trigger: 'start',
    eligible: { vampire_spawn: 3, night_hag: 2, green_hag: 2, oni: 3, rakshasa: 3, marilith: 2, erinyes: 3 },
    banes: ['potion_of_protection', 'potion_of_heroism'],
    apply(boss, ctx) {
      // Dread Presence (once, turn one: Wisdom save or Frightened) and Charm (a Wisdom save or Charmed, recharges): both stopped by Protection from Evil and Good.
      const dc = casterOf(boss).dc + 2 + kitDc('warded', ctx.depth, boss.defId);
      addAction(boss, {
        id: 'kit_dread',
        name: 'Dread Presence',
        description: 'Everyone near makes a Wisdom save or is frightened.',
        icon: 'special',
        cost: 'action',
        targeting: { kind: 'point', range: 0, area: { shape: 'sphere', size: 5 } },
        save: { ability: 'wis', dc, halfOnSave: false },
        applies: { condition: 'frightened', rounds: 10, saveEnds: { ability: 'wis', dc } },
        uses: { resource: 'kit_dread', amount: 1 },
        effects: ['magic', 'kitCast'],
      });
      grantPool(boss, 'kit_dread', 1, 'Dread Presence');
      addAction(boss, {
        id: 'kit_charm',
        name: 'Charm',
        description: 'A honeyed word: a Wisdom save or the victim is charmed and cannot harm its master.',
        icon: 'spell',
        cost: 'action',
        targeting: { kind: 'creature', melee: false, range: 12 },
        save: { ability: 'wis', dc, halfOnSave: false },
        applies: { condition: 'charmed', saveEnds: { ability: 'wis', dc } },
        recharge: 5,
        effects: ['humanoidOnly', 'magic', 'kitCast'],
      });
    },
  },
  {
    id: 'summoner',
    nudge: 'It calls its own help.',
    name: 'Summoner',
    hint: 'Notes warn the boss calls a spirit to its side. Speed, or a helper of your own, beats it.',
    danger: 'It calls a spirit ally.',
    trigger: 'start',
    eligible: { ghoul: 2, green_hag: 2, night_hag: 2, mage: 3, archmage: 3, goblin_boss: 2, vampire_spawn: 1, rakshasa: 1, tough_boss: 1, bugbear_stalker: 2 },
    banes: ['potion_of_speed', 'elemental_gem_earth', 'figurine_onyx_dog'],
    apply(boss, ctx) {
      // Summon Aid (monster feature, src/rules/monster.ts addFeatures): one scaled spirit that matches the boss, held by its concentration, so a hit that
      // breaks it sends the spirit away. The spirit is the boss's own kind: undead call a Grave Spirit, hags a Glimmer Spirit (fey), fiends a Cinder Spirit,
      // goblinoids and beasts a Wild Spirit, spellcasters a Glimmer Spirit.
      addFeatures(boss, { summonAid: { trigger: KIT_TUNING.summonTrigger, template: summonTemplate(boss), level: KIT_TUNING.summonLevel(ctx.depth), concentration: true } });
      const pool = boss.resources['summonAid'];
      if (pool) pool.current = pool.max = KIT_TUNING.summonCalls;
    },
  },
];

export const BOSS_KIT_IDS = BOSS_KITS.map((k) => k.id);

export function getKit(id: string): BossKit | undefined {
  if (id.startsWith('foe:')) return creatureKit(id.slice(4));
  return BOSS_KITS.find((k) => k.id === id);
}

/**
 * Bosses that keep their own stat block, with NO kit (dragons, golems, fiends, storm and cloud giants: their signature is the threat). A bane is still
 * hidden on their floor, chosen from what the creature itself does: a breath element (Potion of Resistance of that element), a charm or fear
 * (Protection from Evil and Good), a hold or a snare (Freedom of Movement), a bruiser (Stoneskin, Speed). `creatureKit` wraps it as a passive kit so the
 * cache note, the intro card, the companion nudge and the bot all work as they do for a kit's bane.
 */
export interface CreatureBane {
  banes: string[];
  hint: string;
  danger: string;
  nudge: string;
}

const breath = (el: string, label: string): CreatureBane => ({ banes: [`potion_of_resistance_${el}`], hint: `Notes warn the boss breathes ${label}. A ward against ${label === 'poison' ? 'poison' : el} halves the blast.`, danger: `Its breath is ${label}.`, nudge: `It halves the ${label}.` });
const dragon = (el: string, label: string): CreatureBane => ({ ...breath(el, label), banes: ['potion_of_heroism', 'potion_of_speed', `potion_of_resistance_${el}`], hint: `Notes warn the boss breathes ${label} and its look freezes the brave. Nerve, speed or a ward answers it.`, danger: 'Its breath burns; its look chills.', nudge: 'It steadies you.' });
const bruiser = (): CreatureBane => ({ banes: ['potion_of_stoneskin', 'potion_of_speed'], hint: 'Notes warn the boss hits like a falling wall. Stone-hard skin or sheer speed answers it.', danger: 'It hits like a falling wall.', nudge: 'It softens its blows.' });
const fiendish = (): CreatureBane => ({ banes: ['potion_of_protection', 'potion_of_heroism'], hint: 'Notes warn the boss is an unholy thing that charms and frightens. A ward against evil turns it aside.', danger: 'It charms and frightens.', nudge: 'It turns the spell.' });

export const CREATURE_BANES: Record<string, CreatureBane> = {
  adult_red_dragon: dragon('fire', 'fire'),
  adult_blue_dragon: dragon('lightning', 'lightning'),
  adult_green_dragon: dragon('poison', 'poison'),
  adult_black_dragon: dragon('acid', 'acid'),
  adult_white_dragon: dragon('cold', 'cold'),
  adult_silver_dragon: dragon('cold', 'cold'),
  iron_golem: breath('poison', 'poison'),
  balor: { ...breath('fire', 'fire'), banes: ['potion_of_resistance_fire', 'potion_of_protection'] },
  remorhaz: breath('fire', 'fire'),
  ochre_jelly: breath('acid', 'acid'),
  storm_giant: { ...breath('lightning', 'lightning'), banes: ['potion_of_resistance_lightning', 'potion_of_speed'] },
  aboleth: { ...fiendish(), hint: 'Notes warn the boss bends minds and swallows foes. A ward against evil, or nerve, helps.', danger: 'It bends minds.' },
  erinyes: { banes: ['potion_of_freedom_of_movement', 'potion_of_protection'], hint: 'Notes warn the boss snares its prey with a cord. Free limbs, or a ward against evil, help.', danger: 'It snares you with a cord.', nudge: 'It frees you.' },
  marilith: { banes: ['potion_of_speed', 'potion_of_stoneskin'], hint: 'Notes warn the boss has six blades and parries. Speed or stone skin answers it.', danger: 'Six blades, all at once.', nudge: 'It beats its blades.' },
  stone_golem: { banes: ['potion_of_speed', 'potion_of_stoneskin'], hint: 'Notes warn the boss slows all who stand near it. Speed beats the slowing.', danger: 'It slows you.', nudge: 'It beats the slow.' },
  clay_golem: bruiser(),
  shield_guardian: bruiser(),
  cloud_giant: bruiser(),
  fire_giant: bruiser(),
  rakshasa: fiendish(),
  lich: { banes: ['potion_of_speed', 'potion_of_protection'], hint: 'Notes warn the boss drains life and holds foes in spectral hands. Speed or a ward against the undead helps.', danger: 'It drains life and holds you fast.', nudge: 'It quickens you.' },
  mummy_lord: { banes: ['potion_of_heroism', 'potion_of_resistance_necrotic'], hint: 'Notes warn the boss fills the tomb with dread. Nerve, or a ward against necrotic force, helps.', danger: 'It fills the tomb with dread.', nudge: 'It shrugs off the dread.' },
  vampire: { banes: ['potion_of_protection', 'potion_of_heroism'], hint: 'Notes warn the boss charms and calls shadow and bats. A ward against the undead, or nerve, helps.', danger: 'It charms and binds with shadow.', nudge: 'It turns the charm.' },
  archmage: { banes: ['potion_of_resistance_force', 'potion_of_speed'], hint: 'Notes warn the boss hurls bolts of force and stuns with a word. A ward against force, or speed to reach it, helps.', danger: 'Four bolts of force a turn.', nudge: 'It dulls the bolts.' },
  dread_captain: { banes: ['potion_of_resistance_force', 'potion_of_heroism'], hint: 'Notes warn the boss fires a ghostly broadside and rallies the drowned. A ward against force, or nerve, helps.', danger: 'A broadside of force.', nudge: 'It spares the broadside.' },
};

const CREATURE_KITS = new Map<string, BossKit>();

/** A passive, bane-only kit for a boss with no kit of its own (see `CREATURE_BANES`); undefined when the creature has none. */
export function creatureKit(defId: string): BossKit | undefined {
  const cb = CREATURE_BANES[defId];
  if (!cb) return undefined;
  let k = CREATURE_KITS.get(defId);
  if (!k) {
    k = { id: `foe:${defId}`, name: MONSTERS.find((m) => m.id === defId)?.name ?? defId, hint: cb.hint, danger: cb.danger, nudge: cb.nudge, trigger: 'start', eligible: {}, banes: cb.banes, passive: true, apply: () => undefined };
    CREATURE_KITS.set(defId, k);
  }
  return k;
}

/** The kit (or passive creature bane entry) a floor's boss carries, if any. Never in the 'off' measurement mode. */
export function bossKitFor(floorSeed: number, bossId: string, allowKit = true): BossKit | undefined {
  const kit = allowKit ? kitForFloor(floorSeed, bossId) : undefined;
  if (kit) return kit;
  return KIT_CONTROL.mode === 'natural' || KIT_CONTROL.mode === 'nobane' ? creatureKit(bossId) : undefined;
}

/**
 * Test and measurement control (never touched by the game): 'natural' rolls the kit from the seed, 'off' gives no boss a kit, and a kit id
 * forces that kit on every boss (eligible or not).
 */
export const KIT_CONTROL: { mode: 'natural' | 'off' | string } = { mode: 'natural' };

/** The kit a floor's boss rolls (stable for a floor seed), or undefined when none is eligible. */
export function kitForFloor(floorSeed: number, bossId: string): BossKit | undefined {
  if (KIT_CONTROL.mode === 'off') return undefined;
  if (KIT_CONTROL.mode !== 'natural' && KIT_CONTROL.mode !== 'nobane') return getKit(KIT_CONTROL.mode);
  const pool = BOSS_KITS.filter((k) => (k.eligible[bossId] ?? 0) > 0);
  if (pool.length === 0) return undefined;
  const rng = new Rng(hashSeed(floorSeed, 'bosskit'));
  const kit = rng.weighted(pool, pool.map((k) => k.eligible[bossId] as number));
  return rng.chance(KIT_TUNING.chance) ? kit : undefined;
}

/** Creature types Protection from Evil and Good works against (the potion has no effect on a human or a giant). */
const WARDED_TYPES = ['aberration', 'celestial', 'elemental', 'fey', 'fiend', 'undead'];

/** The kit's banes that work against this boss: Protection from Evil and Good only counts when the boss is of a warded type. */
export function banesFor(kit: BossKit, bossDefId?: string): string[] {
  if (!bossDefId) return kit.banes;
  const type = MONSTERS.find((m) => m.id === bossDefId)?.type;
  return kit.banes.filter((b) => b !== 'potion_of_protection' || (type !== undefined && WARDED_TYPES.includes(type)));
}

/** The bane item of the floor (one of the kit's that works against this boss, rolled from the seed). */
export function baneForFloor(floorSeed: number, kit: BossKit, bossDefId?: string): string {
  const rng = new Rng(hashSeed(floorSeed, 'bosskit:bane'));
  return rng.pick(banesFor(kit, bossDefId));
}

/** Give a boss its kit (stat changes, actions, pools, and the hidden `_kit` mark that names it). */
export function applyBossKit(boss: Creature, kit: BossKit, depth: number): void {
  // A bane-only mark (a creature with no kit of its own, `creatureKit`) changes nothing about the fight.
  if (kit.passive) {
    mark(boss, kit.id);
    return;
  }
  scaleHp(boss, kit.id, depth, boss.defId);
  const ease = KIT_TUNING.hpEase[depth] ?? 1;
  if (ease !== 1) {
    boss.maxHp = Math.round(boss.maxHp * ease);
    boss.hp = boss.maxHp;
  }
  const flat = KIT_TUNING.dmgBonus(depth) + (tuned(KIT_TUNING.kitDmg, kit.id, boss.defId, depth) ?? 0);
  if (flat > 0) addDamage(boss, flat);
  kit.apply(boss, { depth, bossId: boss.defId });
  mark(boss, kit.id);
}

/** The kit a creature in play carries, if any. */
export function kitOf(c: Pick<Creature, 'resources'>): BossKit | undefined {
  const m = c.resources['_kit'];
  return m ? getKit(m.name) : undefined;
}

/** True when the monster def may carry any kit (for tests and tools). */
export function hasEligibleKit(def: Pick<MonsterDef, 'id'>): boolean {
  return BOSS_KITS.some((k) => (k.eligible[def.id] ?? 0) > 0);
}

/** For the bot and the companion: the first of the hero's inventory item ids that counters the kit. */
export function heldBane(kit: BossKit, itemIds: readonly string[], bossDefId?: string): string | undefined {
  return banesFor(kit, bossDefId).find((b) => itemIds.includes(b));
}

/**
 * HOUSE RULE (gently rising curve, docs/BOSS_KITS.md): from floor 10 the boss grows with depth, kit or not (the late bosses were won about 100%).
 * Hit points, flat damage on weapon attacks, attack bonus and save DCs, all as a function of floors past 9. Not the lair (floor 20 has its own staging)
 * and never in the 'off' measurement mode (that mode is the pre-kit reference). Numbers in LATE_BOSS.
 */
export const LATE_BOSS = {
  from: 10,
  to: 19,
  /** Extra hit point share per floor past 9. */
  hp: 0.1,
  /** Flat weapon damage per floor past 9. */
  dmg: 1.2,
  /** Save DC per floor past 9. */
  dc: 0.4,
  /** Attack bonus per floor past 9. */
  hit: 0.3,
  /**
   * Per-boss multiplier on the whole bump (default 1; a key `id@depth` beats `id`). The bosses with lair actions (src/data/monsters/lairActions.ts) take a
   * fraction: their difficulty comes from the lair, not from raw numbers. The depth keys are there because the steps below were tuned on the golem floors.
   */
  perBoss: {
    adult_white_dragon: 0.5, 'adult_white_dragon@12': 0.25, 'adult_white_dragon@13': 0.3, 'adult_white_dragon@16': 0.6,
    adult_silver_dragon: 0.9,
    adult_green_dragon: 0.8,
    aboleth: 0.7,
    vampire: 0.5,
    mummy_lord: 0.15, 'mummy_lord@14': 0, 'mummy_lord@15': 0, 'mummy_lord@16': 0.1,
    lich: 0.6,
  } as Record<string, number>,
  /** Effective floors past 9 by depth (the bump is linear in this; the golem floors 10-13 need more than one a floor). 10, 11, 13, 16 and 19 lowered on 27 December 2026, for heroes who pay for their gear. */
  steps: { 10: 6, 11: 8.5, 12: 18, 13: 12, 14: 6, 15: 8.5, 16: 9, 17: 8.5, 18: 7.5, 19: 7 } as Record<number, number>,
};

export function toughenLateBoss(boss: Creature, depth: number): void {
  if (KIT_CONTROL.mode === 'off' || depth < LATE_BOSS.from || depth > LATE_BOSS.to) return;
  const k = LATE_BOSS.perBoss[`${boss.defId}@${depth}`] ?? LATE_BOSS.perBoss[boss.defId] ?? 1;
  const over = (LATE_BOSS.steps[depth] ?? depth - 9) * k;
  boss.maxHp = Math.round(boss.maxHp * (1 + LATE_BOSS.hp * over));
  boss.hp = boss.maxHp;
  addDamage(boss, Math.round(LATE_BOSS.dmg * over));
  const dc = Math.round(LATE_BOSS.dc * over);
  const hit = Math.round(LATE_BOSS.hit * over);
  boss.actions = boss.actions.map((a) => ({
    ...a,
    ...(a.save && dc > 0 ? { save: { ...a.save, dc: a.save.dc + dc } } : {}),
    ...(a.attack && hit > 0 ? { attack: { ...a.attack, bonus: a.attack.bonus + hit } } : {}),
  }));
}

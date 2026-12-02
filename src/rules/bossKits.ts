import { Rng, hashSeed } from '../core/rng';
import type { ActionDef, Creature, DamageType, MonsterDef } from '../core/types';
import { withModifier, averageDice } from './dice';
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
 * TODO (kits that wait on items another change is adding): Stunning Strike (Monk), Reckless Attack (Barbarian), Menacing Attack and
 * Commander's Strike (Battle Master), Dust of Appearance as an Assassin bane (it reveals the unseen, it does not stop a sneak attack), Warding Draught
 * from Evil and Good (a second bane for the Dark priest and the undead kits).
 */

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
  chance: 0.4,
  /** Per-kit hit point multipliers (default 1). */
  kitHp: { berserker: 0.7, assassin: 1, grappler: 1.3, packalpha: 2.4, warlord: 2, darkpriest: 1.5, spiritguard: 2.4, hexer: 2 } as Record<string, number>,
  /** Flat damage added to every weapon attack of a kitted boss: a floor 3 to 6 boss hits too softly for a trick to matter. */
  dmgBonus: (depth: number): number => Math.round(Math.min(depth, 6) * 0.8),
  /** Spirit Guardians is cast with a higher slot (more dice). */
  spiritUpcast: 3,
  /** A kitted boss has at least this many hit points (a floor 3 boss of 22 hit points dies in a round, before any trick matters). */
  hpFloor: (depth: number): number => 12 * depth + 36,
};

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
  /** Give the boss its kit. */
  apply(boss: Creature, ctx: KitCtx): void;
}

export interface KitCtx {
  depth: number;
}

// --------------------------------------------------------------------------- helpers

const best = (c: Creature, abilities: Array<keyof Creature['abilities']>): number => Math.max(...abilities.map((a) => abilityMod(c.abilities[a])));

/** The boss's spell numbers (a monster has no class: its best mental ability is its casting ability). */
function casterOf(c: Creature): Caster {
  const mod = best(c, ['int', 'wis', 'cha']);
  const pb = c.proficiencyBonus;
  return { ability: 'wis', mod, dexMod: abilityMod(c.abilities.dex), pb, level: Math.max(1, Math.round(c.level)), attack: pb + mod, dc: 8 + pb + mod + KIT_TUNING.dcBonus };
}

const dcOf = (c: Creature, ability: keyof Creature['abilities']): number => 8 + c.proficiencyBonus + abilityMod(c.abilities[ability]) + KIT_TUNING.dcBonus;

/** A spell from src/data/spells.ts as a monster action the AI opens with (the engine's own spell resolution plays it). */
function spellAction(boss: Creature, spellId: string, pool: string): ActionDef {
  const spell = getSpell(spellId);
  if (!spell) throw new Error(`Boss kit: unknown spell ${spellId}`);
  const a = spellToAction(spell, casterOf(boss));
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

function scaleHp(c: Creature, kitId: string, depth: number): void {
  const k = KIT_TUNING.hpScale * (KIT_TUNING.kitHp[kitId] ?? 1);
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
    eligible: { ogre: 3, hill_giant: 3, werebear: 2, gladiator: 2, goblin_boss: 2, pirate_captain: 1, tough_boss: 2, stone_giant: 1 },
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
    eligible: { goblin_boss: 2, pirate_captain: 2, tough_boss: 2, cloaker: 3, gladiator: 1, vampire_spawn: 1 },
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
    eligible: { ogre: 2, hill_giant: 2, stone_giant: 2, otyugh: 3, shambling_mound: 3, chuul: 2, treant: 2, werebear: 2 },
    banes: ['potion_of_freedom_of_movement', 'oil_of_slipperiness', 'potion_of_giant_strength_hill'],
    apply(boss) {
      // Seize: a bonus-action grapple (Strength save). A grappled hero is also held fast (Restrained), so it is hit with advantage.
      const dc = dcOf(boss, 'str');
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
    eligible: { goblin_boss: 3, ghoul: 3, werebear: 2, hill_giant: 1 },
    banes: ['potion_of_heroism'],
    apply(boss) {
      addTrait(boss, 'packTactics');
      // Chilling Howl, once, when bloodied: a Wisdom save or Frightened (disadvantage to hit, cannot close in).
      const dc = dcOf(boss, 'cha') + 3;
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
    eligible: { pirate_captain: 3, tough_boss: 3, gladiator: 3, goblin_boss: 1 },
    banes: ['potion_of_speed'],
    apply(boss) {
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
    eligible: { goblin_boss: 2, green_hag: 2, night_hag: 2, vampire_spawn: 2, oni: 2, ghoul: 1 },
    banes: ['potion_of_freedom_of_movement', 'oil_of_slipperiness'],
    apply(boss) {
      // Hold Person on its first turn, then again whenever it recharges on a 5 or 6.
      const dc = casterOf(boss).dc + 2;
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
    hint: 'Notes warn the boss walks in a ring of fierce light. Warding against it helps a lot.',
    danger: 'Spirits burn all who stand close.',
    trigger: 'start',
    eligible: { vampire_spawn: 2, ghoul: 2, night_hag: 2, green_hag: 2, oni: 1 },
    banes: ['potion_of_resistance_radiant'],
    apply(boss) {
      const a = spellAction(boss, 'spirit_guardians', 'kit_spirits');
      addAction(boss, KIT_TUNING.spiritUpcast > 0 ? upcastAction(a, KIT_TUNING.spiritUpcast) : a);
    },
  },
  {
    id: 'hexer',
    nudge: 'It cancels the curse.',
    name: 'Hexer',
    hint: 'Notes warn the boss curses its foes, so they fail more. A blessing cancels it.',
    danger: 'It curses you. You hit and save worse.',
    trigger: 'start',
    eligible: { green_hag: 3, night_hag: 3, mage: 2, oni: 2, rakshasa: 2, archmage: 2, goblin_boss: 1 },
    banes: ['potion_of_bless', 'potion_of_heroism'],
    apply(boss) {
      addAction(boss, spellAction(boss, 'bane', 'kit_bane'));
      // A curse bolt too: the next blow on its target has advantage.
      const bolt = spellAction(boss, 'guiding_bolt', 'kit_bolt');
      grantPool(boss, 'kit_bolt', 2, 'Curse Bolt');
      addAction(boss, { ...bolt, id: 'kit_bolt', name: 'Curse Bolt' });
    },
  },
];

export const BOSS_KIT_IDS = BOSS_KITS.map((k) => k.id);

export function getKit(id: string): BossKit | undefined {
  return BOSS_KITS.find((k) => k.id === id);
}

/**
 * Test and measurement control (never touched by the game): 'natural' rolls the kit from the seed, 'off' gives no boss a kit, and a kit id
 * forces that kit on every boss (eligible or not).
 */
export const KIT_CONTROL: { mode: 'natural' | 'off' | string } = { mode: 'natural' };

/** The kit a floor's boss rolls (stable for a floor seed), or undefined when none is eligible. */
export function kitForFloor(floorSeed: number, bossId: string): BossKit | undefined {
  if (KIT_CONTROL.mode === 'off') return undefined;
  if (KIT_CONTROL.mode !== 'natural') return getKit(KIT_CONTROL.mode);
  const pool = BOSS_KITS.filter((k) => (k.eligible[bossId] ?? 0) > 0);
  if (pool.length === 0) return undefined;
  const rng = new Rng(hashSeed(floorSeed, 'bosskit'));
  const kit = rng.weighted(pool, pool.map((k) => k.eligible[bossId] as number));
  return rng.chance(KIT_TUNING.chance) ? kit : undefined;
}

/** The bane item of the floor (one of the kit's, rolled from the seed). */
export function baneForFloor(floorSeed: number, kit: BossKit): string {
  const rng = new Rng(hashSeed(floorSeed, 'bosskit:bane'));
  return rng.pick(kit.banes);
}

/** Give a boss its kit (stat changes, actions, pools, and the hidden `_kit` mark that names it). */
export function applyBossKit(boss: Creature, kit: BossKit, depth: number): void {
  scaleHp(boss, kit.id, depth);
  const flat = KIT_TUNING.dmgBonus(depth);
  if (flat > 0) addDamage(boss, flat);
  kit.apply(boss, { depth });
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
export function heldBane(kit: BossKit, itemIds: readonly string[]): string | undefined {
  return kit.banes.find((b) => itemIds.includes(b));
}

import type { ActionDef, CombatApi, Command, Creature, GridPos } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { averageDice } from './dice';
import { concentratingOn } from './spells';
import { lowestSlot } from './slots';
import { chebyshev, isAlive } from './util';
import { isHumanoid } from './monster';

/**
 * Control spells for the scripted casters (the Warlock and the Cleric): open a worthwhile fight by taking the most dangerous foe (or foes) out of it
 * for a while instead of trading blows, when that is worth more than the turn's damage. Command (a lost turn), Hold Person and Hold Monster
 * (paralysed, the save repeated each turn), Blindness/Deafness, Hypnotic Pattern and Fear (a group), Bane. Every option is scored as
 * "damage the foes would have dealt": the foe's damage per turn x the chance its save fails (the spell's DC against its save bonus,
 * `combat.hitChance`) x the turns it is out. A spell that needs concentration never replaces a summon, Spirit Guardians or the like; the
 * Warlock's Hex may be given up for a clear gain. The top slot the caster has is spent (a Warlock's Pact slot, the lowest that fits for the Cleric), and
 * the slot's extra levels reach more creatures (Command, Hold Person, Blindness/Deafness, Bane: one more per level).
 */

export const CONTROL_TUNING = {
  /** Only in the first rounds of a fight. */
  maxRound: 3,
  /** Control spells cast per fight. */
  perFight: 2,
  /** The gain a spell must have (damage it denies) to be cast at all. */
  minGain: 9,
  /** ... and its ratio to what the action would otherwise deal. */
  ratio: 1.0,
  /** Extra gain asked for when the spell replaces the Warlock's Hex. */
  hexMargin: 1.4,
  /**
   * The Cleric's bot casts control only when this is on. Measured off by default (src/balance/warlockFit.test.ts, 40 runs on floors 3-8, same seeds): the
   * Cleric's turn is worth more as Spirit Guardians, Guiding Bolt or its weapon (68% clears without control, 58-65% with Command, Hold Person or
   * Blindness/Deafness in any mix), so the spells stay on its list for a human player.
   */
  cleric: false,
  /** A save-based condition lasts at most this many of the foe's turns in the estimate. */
  maxTurns: 3.5,
};

const roleOf = (h: Creature): string | undefined => MONSTERS.find((m) => m.id === h.defId)?.role;
const typeOf = (h: Creature): string | undefined => MONSTERS.find((m) => m.id === h.defId)?.type;

/** Damage a foe deals in a turn if nothing stops it (its best attack routine). */
export function threatOf(h: Creature): number {
  const best = Math.max(0, ...h.actions.filter((a) => a.cost === 'action' && ((a.damage?.length ?? 0) > 0 || a.multiattack !== undefined)).map((a) => {
    if (a.multiattack) return a.multiattack.reduce((t, id) => t + (h.actions.find((x) => x.id === id)?.damage ?? []).reduce((s, p) => s + averageDice(p.dice), 0), 0);
    return (a.damage ?? []).reduce((s, p) => s + averageDice(p.dice), 0);
  }));
  return best * (roleOf(h) === 'boss' ? 1.15 : 1);
}

const NEW_HOLDS: ReadonlySet<string> = new Set(['suggestion', 'mass_suggestion', 'banishment', 'dominate_beast', 'dominate_person', 'dominate_monster']);

const casts = new WeakMap<CombatApi, number>();

const OUT: ReadonlySet<string> = new Set(['paralyzed', 'incapacitated', 'stunned', 'unconscious', 'petrified']);

/** Chance the foe fails the spell's save, lowered when it has Legendary Resistance left (it will simply choose to pass). */
function failChance(combat: CombatApi, a: ActionDef, h: Creature): number {
  let p = combat.hitChance(a.id, h.id) ?? 0.5;
  if ((h.resources['legendaryResistance']?.current ?? 0) > 0) p *= 0.3;
  return p;
}

/** Expected turns a condition keeps a foe out if it fails the save now and repeats the save at the end of each of its turns (`again`: fail chance of that repeat). */
const turnsOut = (again: number): number => Math.min(CONTROL_TUNING.maxTurns, 1 / Math.max(0.15, 1 - again));

interface Option {
  a: ActionDef;
  gain: number;
  targetId?: string;
  point?: GridPos;
  /** Gives up the caster's concentration (it may replace a Hex). */
  concentrates: boolean;
}

const slotLevelOf = (c: Creature, a: ActionDef): number | null => (a.slot ? lowestSlot(c.resources, a.slot.level) : null);

/** Creatures one cast of a single-target control spell reaches (the first, plus one per slot level above the spell's own when it scales). */
function reach(c: Creature, a: ActionDef): number {
  const lvl = slotLevelOf(c, a);
  const extra = lvl !== null && a.slot && a.upcast?.targets ? (lvl - a.slot.level) * a.upcast.targets : 0;
  return 1 + Math.max(0, extra) + (a.effects?.includes('bane') ? 2 : 0);
}

/** The best control option now, or null. `ownDamage`: what the caster's action would deal otherwise (the cantrip or the weapon). */
export function bestControl(combat: CombatApi, c: Creature, hostiles: Creature[], ownDamage: number, opts: { hexIsHeld?: boolean; allowed?: readonly string[] } = {}): Option | null {
  if (combat.ambushTurn || combat.round > CONTROL_TUNING.maxRound || combat.turn.actionUsed) return null;
  if ((casts.get(combat) ?? 0) >= CONTROL_TUNING.perFight) return null;
  const held = concentratingOn(c);
  // Another concentration spell is never given up for control (a summon, Spirit Guardians, Bless); the Hex only for a clear gain.
  const hexHeld = held !== null && opts.hexIsHeld === true && /hex/i.test(held);
  const free = held === null;
  const live = hostiles.filter((h) => isAlive(h));
  if (live.length === 0) return null;
  let best: Option | null = null;
  const consider = (o: Option): void => {
    const need = Math.max(CONTROL_TUNING.minGain, ownDamage * CONTROL_TUNING.ratio) * (o.concentrates && hexHeld ? CONTROL_TUNING.hexMargin : 1);
    if (o.gain < need) return;
    if (!best || o.gain > best.gain) best = o;
  };
  const allowed = (id: string): ActionDef | undefined => {
    if (opts.allowed && !opts.allowed.includes(id)) return undefined;
    // WL_NOHOLD=1 (measuring only): the removal spells are left out, as before they existed.
    if (NEW_HOLDS.has(id) && (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['WL_NOHOLD']) return undefined;
    const a = c.actions.find((x) => x.id === `spell_${id}`);
    return a && combat.canUse(a.id).ok ? a : undefined;
  };
  const open = (h: Creature): boolean => !h.conditions.some((x) => OUT.has(x.condition)) && h.resources['_suggested'] === undefined && h.resources['_dominated'] === undefined;

  /** Single-target spells: the best creatures in reach, by the damage denied. */
  const single = (id: string, value: (h: Creature, p: number) => number, keep: (h: Creature) => boolean = () => true): void => {
    const a = allowed(id);
    if (!a || a.targeting.kind !== 'creature') return;
    const concentrates = a.effects?.some((e) => e.startsWith('concentration:')) === true;
    if (concentrates && !free && !hexHeld) return;
    const ids = combat.validTargets(a.id);
    const ranked = live
      .filter((h) => ids.includes(h.id) && open(h) && keep(h))
      .map((h) => ({ h, v: value(h, failChance(combat, a, h)) }))
      .sort((x, y) => y.v - x.v);
    if (ranked.length === 0) return;
    const n = reach(c, a);
    const picked = ranked.slice(0, n);
    consider({ a, gain: picked.reduce((s, x) => s + x.v, 0), targetId: (picked[0] as { h: Creature }).h.id, concentrates });
  };

  single('command', (h, p) => threatOf(h) * p, (h) => typeOf(h) !== 'undead');
  single('hold_person', (h, p) => threatOf(h) * p * turnsOut(p) * 1.15, (h) => isHumanoid(h));
  single('hold_monster', (h, p) => threatOf(h) * p * turnsOut(p) * 1.15);
  single('blindness_deafness', (h, p) => threatOf(h) * 0.45 * p * turnsOut(p));
  // Taking a foe out of the fight (HOUSE RULE, src/rules/combat.ts castHold): the damage it would deal over the turns it is gone. Never on a foe the caster's own
  // action can finish this turn. Banishment lasts the concentration; a suggestion ends when the party hurts it; a dominated foe also fights for the caster.
  const unkillable = (h: Creature): boolean => h.hp > ownDamage;
  const mind = (h: Creature): boolean => !h.conditionImmunities.includes('charmed');
  const keepDays = CONTROL_TUNING.maxTurns;
  single('banishment', (h, p) => (unkillable(h) ? threatOf(h) * p * keepDays : 0));
  single('suggestion', (h, p) => (unkillable(h) && mind(h) ? threatOf(h) * p * 2 : 0));
  // Dominate: the save has advantage (the foe is being fought), and repeats whenever it takes damage; it loses some of its turns that way.
  const dom = (h: Creature, p: number): number => (unkillable(h) && mind(h) ? threatOf(h) * (1 + 0.9) * p * p * keepDays * 0.7 : 0);
  single('dominate_beast', dom, (h) => typeOf(h) === 'beast');
  single('dominate_person', dom, (h) => isHumanoid(h));
  single('dominate_monster', dom);
  single('bane', (h, p) => threatOf(h) * 0.2 * p * 3);

  /** Area spells: the center (a foe's cell, or the cone aimed at it) that catches the most. */
  const area = (id: string, value: (h: Creature, p: number) => number, concentrates = true): void => {
    const a = allowed(id);
    if (!a || a.targeting.kind !== 'point') return;
    if (concentrates && !free && !hexHeld) return;
    for (const t of live) {
      const p: GridPos = t.pos;
      if (a.targeting.range > 0 && chebyshev(c.pos, p) > a.targeting.range) continue;
      const cells = combat.areaCells(a.id, p);
      const inside = live.filter((h) => open(h) && cells.some((q) => q.x === h.pos.x && q.y === h.pos.y));
      if (inside.length < 2) continue;
      if (concentrates && cells.some((q) => q.x === c.pos.x && q.y === c.pos.y)) continue;
      const gain = inside.reduce((s, h) => s + value(h, failChance(combat, a, h)), 0);
      consider({ a, gain, point: p, concentrates });
    }
  };
  area('hypnotic_pattern', (h, p) => threatOf(h) * p * 2.5 * (h.conditionImmunities.includes('charmed') ? 0 : 1));
  // Mass Suggestion: no concentration, up to twelve foes, each sent for the way out (it ends on a foe the party hurts, so it is worth about two turns).
  area('mass_suggestion', (h, p) => (h.hp > ownDamage && !h.conditionImmunities.includes('charmed') ? threatOf(h) * p * 2 : 0), false);
  area('fear', (h, p) => threatOf(h) * 0.5 * p * turnsOut(p) * (h.conditionImmunities.includes('frightened') ? 0 : 1));

  return best;
}

/** The command for a control option (and the count of control casts of this fight). */
export function controlCommand(combat: CombatApi, c: Creature, hostiles: Creature[], ownDamage: number, opts: { hexIsHeld?: boolean; allowed?: readonly string[] } = {}): Command | null {
  const o = bestControl(combat, c, hostiles, ownDamage, opts);
  if (!o) return null;
  casts.set(combat, (casts.get(combat) ?? 0) + 1);
  const cmd: Command = { type: 'action', actionId: o.a.id };
  if (o.targetId !== undefined) cmd.targetId = o.targetId;
  if (o.point !== undefined) cmd.point = o.point;
  return cmd;
}

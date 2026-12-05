import type { CombatBeginOptions, Creature, PlayerCharacter, ResourcePool } from '../core/types';
import { isArcher } from './archer';
import { toCreature } from './character';
import { classFor, hasClassFeature, preparedAt } from './classes';
import { MONSTERS } from '../data/monsters';
import { slotReserve } from './partyHeal';
import { FORM_SPELL_IDS, formsOff } from '../data/shapeForms';
import { isBigTarget, isHardFight, conjurePoint } from './spellPolicy';
import { summonSpellOrder } from './castPolicy';
import { FLIGHT, meleeDominant } from './flight';
import { highestSlot, lowestSlot, slotsLeft, spendSlot } from './slots';
import { getSpell } from './spells';
import { areHostile, clone, isAlive } from './util';

/**
 * HOUSE RULE "Prepared Hunter" (the `precast` class feature: the Ranger's Prepared Hunter, the Paladin's Vigil): a hero that sees its
 * prey coming casts its conjure spells and buffs BEFORE the fight, out of combat. Which spells it may prepare is class data
 * (`PreparedSpell.prep`). The cast spends its slot at once; the spell is PREPARED (a `PrepEntry`, kept in the floor
 * state) and takes effect as the next fight starts, at no action cost (CombatBeginOptions.precast, played by the engine). A rest, or
 * leaving the floor, drops it with no refund. Only one concentration spell can be prepared at a time.
 *
 * The explore buttons, the bot and the balance harness all prepare through `prepareSpell`; the bot and the harness choose what with
 * `smartPrep`.
 */

/** One prepared spell: which, and the slot level it was cast with (a higher slot scales it). */
export interface PrepEntry {
  spellId: string;
  slotLevel: number;
}

/** The explore action id prefix of a prepare button (after the cast prefix). */
export const PREP_PREFIX = 'prep:';
export const prepId = (spellId: string): string => `${PREP_PREFIX}${spellId}`;
export const parsePrepId = (id: string): string | null => (id.startsWith(PREP_PREFIX) && getSpell(id.slice(PREP_PREFIX.length)) ? id.slice(PREP_PREFIX.length) : null);

/** Whether the hero's class has the precast feature (Prepared Hunter, Vigil) at its level. */
export function canPrepare(pc: PlayerCharacter): boolean {
  const cls = classFor(pc.build);
  // A hero already wearing a Shapechange form (it lasts 3 fights) casts no spells.
  return !!cls && hasClassFeature(cls, pc.level, 'precast') && !wearsForm(pc);
}

/** True while a Shapechange form carries over from an earlier fight. */
export const wearsForm = (pc: PlayerCharacter): boolean => (pc.timed ?? []).some((t) => FORM_SPELL_IDS.has(t.id));

/** The pool of the class's Mystic Arcanum that casts this spell (no slot), if it is one. */
function arcanumPool(pc: PlayerCharacter, spellId: string): string | undefined {
  const cls = classFor(pc.build);
  return cls ? preparedAt(cls, pc.level).find((p) => p.spellId === spellId)?.arcanum : undefined;
}

const isConcentration = (spellId: string): boolean => getSpell(spellId)?.concentration === true;
const nameOf = (spellId: string): string => getSpell(spellId)?.name ?? spellId;

/**
 * The class's `prep` spells the hero has at its level, in the order the buttons show them: concentration spells first, then the rest,
 * each by spell level (highest first), then in the class's own order.
 */
function known(pc: PlayerCharacter): string[] {
  const cls = classFor(pc.build);
  const ids = cls ? preparedAt(cls, pc.level).filter((p) => p.prep).map((p) => p.spellId) : [];
  const level = (id: string): number => getSpell(id)?.level ?? 0;
  return ids.sort((a, b) => Number(isConcentration(b)) - Number(isConcentration(a)) || level(b) - level(a));
}

export interface PrepOption {
  spellId: string;
  /** `prep:<spell>` (the explore action id after the cast prefix). */
  id: string;
  name: string;
  description: string;
  concentration: boolean;
  /** "level 3 slot" or "no slot left". */
  cost: string;
  enabled: boolean;
  reason?: string;
  prepared: boolean;
}

/** The prepare buttons the hero has now, with what each would cost. */
export function prepOptions(pc: PlayerCharacter, prepared: readonly PrepEntry[]): PrepOption[] {
  if (!canPrepare(pc)) return [];
  return known(pc).map((spellId) => {
    const spell = getSpell(spellId);
    const pool = arcanumPool(pc, spellId);
    const level = pool ? ((pc.resources[pool]?.current ?? 0) > 0 ? (spell?.level ?? 9) : null) : lowestSlot(pc.resources, spell?.level ?? 1);
    const already = prepared.some((p) => p.spellId === spellId);
    const out: PrepOption = {
      spellId,
      id: prepId(spellId),
      name: nameOf(spellId),
      description: `${spell?.description ?? nameOf(spellId)} Cast now, it takes effect when the next fight starts. A rest drops it.`,
      concentration: isConcentration(spellId),
      cost: level === null ? (pool ? 'Arcanum used' : 'no slot left') : pool ? 'Mystic Arcanum' : `level ${level} slot`,
      enabled: level !== null && !already,
      prepared: already,
    };
    if (already) out.reason = 'Already prepared';
    else if (level === null) out.reason = pool ? 'Already used since the last long rest' : 'No spell slots left';
    return out;
  });
}

export type PrepareResult = { pc: PlayerCharacter; prepared: PrepEntry[]; log: string; replaced?: string } | { error: string } | { confirm: string };

/**
 * Prepare a spell: its slot is spent now and it takes effect as the next fight starts. A second concentration spell replaces the first
 * (its slot is lost); that comes back as `{ confirm: <name of the one lost> }` until `replace` is passed. Pure.
 */
export function prepareSpell(pc: PlayerCharacter, prepared: readonly PrepEntry[], spellId: string, opts: { replace?: boolean } = {}): PrepareResult {
  if (!canPrepare(pc)) return { error: 'You cannot prepare spells' };
  if (!known(pc).includes(spellId)) return { error: 'You do not have that spell' };
  if (prepared.some((p) => p.spellId === spellId)) return { error: 'Already prepared' };
  const spell = getSpell(spellId);
  if (!spell) return { error: 'Unknown spell' };
  const pool = arcanumPool(pc, spellId);
  const level = pool ? ((pc.resources[pool]?.current ?? 0) > 0 ? spell.level : null) : lowestSlot(pc.resources, spell.level);
  if (level === null) return { error: pool ? 'Already used since the last long rest' : 'No spell slots left' };
  const other = isConcentration(spellId) ? prepared.find((p) => isConcentration(p.spellId)) : undefined;
  if (other && !opts.replace) return { confirm: nameOf(other.spellId) };
  const next = clone(pc);
  if (pool) (next.resources[pool] as ResourcePool).current -= 1;
  else spendSlot(next.resources, level);
  const list = prepared.filter((p) => p !== other);
  list.push({ spellId, slotLevel: level });
  return {
    pc: next,
    prepared: list,
    log: `${pc.build.name} prepares ${spell.name}.${other ? ` ${nameOf(other.spellId)} is lost.` : ''}`,
    ...(other ? { replaced: nameOf(other.spellId) } : {}),
  };
}

/** "Conjure Animals, Barkskin" (the chip: "Prepared: ..."). */
export function preparedNames(prepared: readonly PrepEntry[]): string {
  return prepared.map((p) => nameOf(p.spellId)).join(', ');
}

/**
 * The engine's precast callback for a list of prepared spells: the concentration spell first, then the buffs. A pack or spirit goes
 * where `conjurePoint` puts it (the nearest enemy cluster in range and line of sight of the hero's starting cell, else as far forward
 * as the spell reaches); a buff goes on the hero (Aid reaches the companion too). A spell with no legal place is skipped.
 */
export function preparedPlanner(prepared: readonly PrepEntry[]): NonNullable<CombatBeginOptions['precast']> {
  // A Shapechange form goes last: in the form the hero has no spell actions left for the others.
  const queue = [...prepared].sort((a, b) => Number(FORM_SPELL_IDS.has(a.spellId)) - Number(FORM_SPELL_IDS.has(b.spellId)) || Number(isConcentration(b.spellId)) - Number(isConcentration(a.spellId)));
  return (combat, nav) => {
    const hero = combat.creature('player');
    if (!hero) return null;
    while (queue.length > 0) {
      const e = queue.shift() as PrepEntry;
      const a = hero.actions.find((x) => x.id === `spell_${e.spellId}`);
      if (!a) continue;
      const base = { type: 'action' as const, actionId: a.id, slotLevel: e.slotLevel };
      if (a.targeting.kind === 'point') {
        if (a.targeting.range === 0) return base;
        const hostiles = combat.creatures().filter((o) => isAlive(o) && areHostile(hero, o));
        const point = conjurePoint(combat, hero, a, hostiles, nav);
        if (point) return { ...base, point };
        continue;
      }
      if (a.targeting.kind === 'creature') return { ...base, targetId: hero.id };
      return base;
    }
    return null;
  };
}

const isBoss = (c: Creature): boolean => c.resources['_boss'] !== undefined;

/**
 * What a sensible player prepares for a group (the bot and the balance harness; the group is treated as scouted). Nothing unless the
 * fight is hard (a boss, an elite, a leveled monster or three or more enemies). Then ONE concentration spell by the Ranger's order
 * (Conjure Elemental against a boss, elite or single big enemy; Conjure Woodland Beings for a close fighter; Conjure Animals for a
 * bow hero) and the buffs worth a slot: Barkskin when AC is under 17, Aid with a slot to spare, Longstrider with two to spare. One slot
 * of the highest level stays in reserve unless it is the boss fight. Hunter's Mark needs no preparing: it is cast with the first attack.
 */
export function smartPrep(pc: PlayerCharacter, foes: readonly Creature[]): string[] {
  if (!canPrepare(pc)) return [];
  if (pc.build.classId === 'paladin') return smartPrepPaladin(pc, foes);
  if (pc.build.classId === 'cleric') return smartPrepCleric(pc, foes);
  if (pc.build.classId === 'warlock') return smartPrepWarlock(pc, foes);
  const living = foes.filter((f) => isAlive(f));
  const boss = living.some(isBoss);
  if (!isHardFight([...living]) && !boss) return [];
  const hero = toCreature(pc, { x: 0, y: 0 });
  const have = new Set(known(pc));
  const res: Record<string, ResourcePool> = clone(pc.resources);
  const top = highestSlot(res) ?? 0;
  const out: string[] = [];
  const cast = (id: string): boolean => {
    if (!have.has(id)) return false;
    const lvl = lowestSlot(res, getSpell(id)?.level ?? 1);
    if (lvl === null) return false;
    // One slot of the highest level stays unspent, except against the boss.
    if (!boss && lvl === top && (res[`slot${top}`]?.current ?? 0) <= 1) return false;
    spendSlot(res, lvl);
    out.push(id);
    return true;
  };
  const order: string[] = [];
  if (isBigTarget([...living]) || boss) order.push('conjure_elemental');
  if (!isArcher(hero)) order.push('conjure_woodland_beings');
  order.push('conjure_animals');
  // The summon spells (Call ... Spirit) follow: highest level first.
  order.push(...summonIds(hero));
  for (const id of order) if (cast(id)) break;
  if (hero.ac < 17) cast('barkskin');
  if (slotsLeft(res) >= 2) cast('aid');
  if (slotsLeft(res) >= 3) cast('longstrider');
  return out;
}

/** The ids of the hero's summon spells, best first (spell level, then the preference of summonSpellOrder). */
const summonIds = (hero: Creature): string[] => summonSpellOrder(hero.actions).map((a) => a.id.slice('spell_'.length));

/** The six creature types Protection from Evil and Good guards against. */
const PROTECTED_TYPES: readonly string[] = ['aberration', 'celestial', 'elemental', 'fey', 'fiend', 'undead'];

/**
 * The Paladin's choice (hard fights only: a boss, an elite, a leveled monster or three or more enemies): ONE concentration spell,
 * Protection from Evil and Good when most of the fight's enemies (by XP) are of its six types, else Bless; then Aid with two or more
 * slots left, and Death Ward before a boss when a 4th-level slot is free. The Smite reserve (`slotReserve`: 1 slot, 2 from level 9)
 * stays unspent, except against the boss.
 */
function smartPrepPaladin(pc: PlayerCharacter, foes: readonly Creature[]): string[] {
  const living = foes.filter((f) => isAlive(f));
  const boss = living.some(isBoss);
  if (!isHardFight([...living]) && !boss) return [];
  const have = new Set(known(pc));
  const res: Record<string, ResourcePool> = clone(pc.resources);
  const reserve = boss ? 0 : slotReserve(pc);
  const out: string[] = [];
  const cast = (id: string): boolean => {
    if (!have.has(id)) return false;
    const lvl = lowestSlot(res, getSpell(id)?.level ?? 1);
    if (lvl === null || slotsLeft(res) - 1 < reserve) return false;
    spendSlot(res, lvl);
    out.push(id);
    return true;
  };
  let xp = 0;
  let unholy = 0;
  for (const f of living) {
    const def = MONSTERS.find((m) => m.id === f.defId);
    const w = Math.max(1, def?.xp ?? 1);
    xp += w;
    if (def && PROTECTED_TYPES.includes(def.type)) unholy += w;
  }
  if (cast('call_celestial_spirit')) {
    // done: the spirit holds the one concentration
  } else if (unholy * 2 > xp && cast('protection_from_evil_and_good')) {
    // done: the one concentration spell
  } else cast('bless');
  if (slotsLeft(res) >= 2) cast('aid');
  if (boss && (res['slot4']?.current ?? 0) > 0) cast('death_ward');
  return out;
}

/**
 * The Cleric's pre-fight casting (its own slots): in a hard fight, a boss, or from level 9 any fight with two or more foes, ONE
 * concentration spell (Spirit Guardians against a group from level 5, else Bless), then Aid (level 3+, with two slots to spare),
 * Death Ward before a boss (7+) and Freedom of Movement (7+, against a boss or a hard group: webs, grapples and holds are what kill a cleric).
 * The healing reserve (`slotReserve`) stays unspent, except against the boss where one slot stays.
 */
export function smartPrepCleric(pc: PlayerCharacter, foes: readonly Creature[]): string[] {
  const living = foes.filter((f) => isAlive(f));
  const boss = living.some(isBoss);
  const hard = isHardFight([...living]) || boss;
  // Below level 5 the few slots are worth more as Guiding Bolt and Healing Word: only a boss draws a precast.
  if (pc.level < 5 ? !boss : !hard && !(pc.level >= 9 && living.length >= 2)) return [];
  const have = new Set(known(pc));
  const res: Record<string, ResourcePool> = clone(pc.resources);
  const reserve = boss ? 1 : slotReserve(pc);
  const out: string[] = [];
  const cast = (id: string): boolean => {
    if (!have.has(id)) return false;
    const lvl = lowestSlot(res, getSpell(id)?.level ?? 1);
    if (lvl === null || slotsLeft(res) - 1 < reserve) return false;
    spendSlot(res, lvl);
    out.push(id);
    return true;
  };
  // HOUSE RULE: at level 17 a boss or hard fight opens with the dragon form (concentration, so no Spirit Guardians or Bless: the form ends spells anyway).
  const formed = !formsOff() && (boss || hard) && cast('dawn_wyrm_form');
  if (!formed && !(living.length >= 2 && cast('spirit_guardians'))) cast('bless');
  if (slotsLeft(res) >= 2) cast('aid');
  if (boss) cast('death_ward');
  if (hard && pc.level >= 7) cast('freedom_of_movement');
  return out;
}

/**
 * The Warlock's precast: a spirit when none stands (see below), then in hard fights Armor of Agathys and Mirror Image, each only with a Pact slot left over for the Hex
 * (`slotReserve`; the boss fight spends everything).
 */
function smartPrepWarlock(pc: PlayerCharacter, foes: readonly Creature[]): string[] {
  const living = foes.filter((f) => isAlive(f));
  const boss = living.some(isBoss);
  const have = new Set(known(pc));
  const res: Record<string, ResourcePool> = clone(pc.resources);
  const reserve = slotReserve(pc);
  const out: string[] = [];
  // A summon spell lasts up to 3 fights but needs concentration, which the Hex needs too: before a hard fight, with no spirit standing and a slot to spare, the best spirit is called
  // first (no Hex while it holds the concentration); otherwise the Hex goes on with the first blast. (WL_SPIRIT=0 turns the spirits off, for measuring.)
  const standing = (pc.summons ?? []).some((s) => !s.dead && s.hp > 0);
  // The Bound Blade (HOUSE RULE patron) fights in melee and keeps its Pact slots for the Hex and Eldritch Smite: no spirit and no flight (concentration), only the wards, with slots to spare.
  const blade = pc.build.choices['subclass'] === 'bound_blade';
  const callSpirit = !blade && !standing && (isHardFight([...living]) || boss) && (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['WL_SPIRIT'] !== '0';
  // HOUSE RULE (Mystic Arcanum, level 17): a hard or boss fight opens with the best Shapechange form that is on offer. In the form no spells are cast, so the Pact slots go
  // into the wards first (Armor of Agathys, Mirror Image) and no spirit is called (it needs the concentration the form uses).
  const form = !formsOff() && (isHardFight([...living]) || boss) && (pc.resources['arcanum9']?.current ?? 0) > 0 ? [...have].find((id) => FORM_SPELL_IDS.has(id)) : undefined;
  if (form) {
    for (const id of ['armor_of_agathys', 'mirror_image']) {
      if (!have.has(id)) continue;
      const lvl = lowestSlot(res, getSpell(id)?.level ?? 1);
      if (lvl === null) continue;
      spendSlot(res, lvl);
      out.push(id);
    }
    out.push(form);
    return out;
  }
  // HOUSE RULE (flight): against mostly melee-only foes the Fly spell takes the place of the spirit (the same concentration); the hero rises when the fight starts.
  const flyFirst = !blade && FLIGHT.enabled && FLIGHT.bot && FLIGHT.castFly && have.has('fly') && meleeDominant(living) && !standing;
  if (flyFirst) {
    const lvl = lowestSlot(res, 3);
    if (lvl !== null && slotsLeft(res) - 1 >= reserve) {
      spendSlot(res, lvl);
      out.push('fly');
    }
  }
  const spirits = callSpirit && !out.includes('fly') ? summonIds(toCreature(pc, { x: 0, y: 0 })).filter((id) => have.has(id)) : [];
  for (const id of [...spirits.slice(0, 1), ...(isHardFight([...living]) || boss ? ['armor_of_agathys', 'mirror_image'] : [])]) {
    if (!have.has(id)) continue;
    const lvl = lowestSlot(res, getSpell(id)?.level ?? 1);
    if (lvl === null || slotsLeft(res) - 1 < reserve) continue;
    spendSlot(res, lvl);
    out.push(id);
  }
  return out;
}

/** Prepare everything `smartPrep` picks, in order (the harness; the bot goes through the explore buttons). */
export function autoPrepare(pc: PlayerCharacter, prepared: readonly PrepEntry[], foes: readonly Creature[]): { pc: PlayerCharacter; prepared: PrepEntry[] } {
  let cur = pc;
  let list = [...prepared];
  for (const id of smartPrep(pc, foes)) {
    const r = prepareSpell(cur, list, id);
    if ('error' in r || 'confirm' in r) continue;
    cur = r.pc;
    list = r.prepared;
  }
  return { pc: cur, prepared: list };
}

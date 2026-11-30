import type { Rng } from '../core/rng';
import type {
  Ability,
  AbilityScores,
  ActionDef,
  CompanionDef,
  CompanionFeature,
  CompanionInfo,
  CompanionRole,
  CompanionState,
  Creature,
  DamageType,
  GridPos,
  PlayerCharacter,
  ResourcePool,
} from '../core/types';
import { CELL_FEET, COMPANION_NAME_MAX } from '../core/types';
import { COMPANIONS } from '../data/companions';
import { parseCollarId } from '../data/magicItems';
import { aggressiveAction, rouseAction, standardActions } from './actions';
import { casterFor, getSpell, spellPoolKey, spellToAction, type Caster } from './spells';
import { classFor, getClass, recallAt } from './classes';
import { lowestSlot, spendSlot } from './slots';
import { rollDice, withModifier } from './dice';
import { abilityMod, clone, flagPool } from './util';

/**
 * Companions: the hero's AI-played travelling partner (docs/DESIGN.md, "Companions").
 *
 * OUR OWN PROGRESSION. The creature's SRD stat block is what it is at companion level 1. The table below (one
 * for all three companions, shaped by role) raises it as the hero levels; nothing here is the tabletop
 * "sidekick" rules, which are not in the SRD. Companion level = hero level - 2 (minimum 1); the hero first
 * brings one at level 4, so the first companion is level 2 and the last (hero 20) level 18.
 *
 *   level   proficiency   AC bonus   flat damage   extra die      saving throw proficiencies
 *   1-2     +2            +0         +0            0              none
 *   3-4     +2            +0         +0..+1        0              first
 *   5-8     +3            +1         +1..+2        1 (level 5)    first
 *   9-12    +4            +2         +2..+3        2 (level 9)    first, second (from 9)
 *   13-16   +5            +3         +4..+5        3 (level 13)   first, second
 *   17-18   +6            +4         +5            4 (level 17)   first, second, third (from 15)
 *
 * - Flat damage: +1 per three levels on the first damage part of an attack roll. Extra dice: one more die of the
 *   scaling attack's own type every four levels (the Sphinx's radiant claws, the Pseudodragon's poison sting).
 * - Hit points: the stat block's, plus (role die + Constitution modifier) for every level above 1. Healer 6,
 *   blaster 5, skirmisher 7.
 * - Ability bumps (+2, maximum 20) at levels 4, 6, 8, 10, 12, 14 and 16, into the role's casting or attack ability,
 *   Dexterity (the natural attacks) and Constitution.
 * - Spell uses per long rest: a kit entry's `uses` at the level it unlocks, +1 for every six levels after.
 * - Spell attack and save DC: from the casting ability (healer Intelligence, others Wisdom) and the proficiency bonus.
 * - HOUSE RULE: the flying companions (Sphinx 40 ft, Pseudodragon 60 ft) use their fly speed as walking speed
 *   and pay 1 for shallow water. They still cannot cross chasms: the navigation grid treats them as impassable
 *   for everyone, hero included.
 */

export interface CompanionRow {
  level: number;
  proficiencyBonus: number;
  acBonus: number;
  flatDamage: number;
  extraDice: number;
}

/** The shared progression row for a companion level (1..18). */
export function companionProgression(level: number): CompanionRow {
  const l = Math.max(1, Math.floor(level));
  return {
    level: l,
    proficiencyBonus: 2 + Math.floor((l - 1) / 4),
    acBonus: Math.floor((l - 1) / 4),
    flatDamage: Math.floor((l - 1) / 3),
    extraDice: Math.floor((l - 1) / 4),
  };
}

interface RoleRule {
  hpPerLevel: number;
  hitDie: number;
  casting: Ability;
  /** [companion level, ability, amount] */
  bumps: [number, Ability, number][];
  saves: Ability[];
}

const ROLE_RULES: Record<CompanionRole, RoleRule> = {
  healer: {
    hpPerLevel: 6,
    hitDie: 6,
    casting: 'int',
    bumps: [[4, 'int', 2], [6, 'dex', 2], [8, 'int', 2], [10, 'dex', 2], [12, 'int', 2], [14, 'con', 2], [16, 'wis', 2]],
    saves: ['wis', 'con', 'dex'],
  },
  blaster: {
    hpPerLevel: 5,
    hitDie: 6,
    casting: 'wis',
    bumps: [[4, 'wis', 2], [6, 'dex', 2], [8, 'wis', 2], [10, 'dex', 2], [12, 'wis', 2], [14, 'con', 2], [16, 'wis', 2]],
    saves: ['con', 'dex', 'wis'],
  },
  skirmisher: {
    hpPerLevel: 7,
    hitDie: 8,
    casting: 'wis',
    bumps: [[4, 'dex', 2], [6, 'con', 2], [8, 'dex', 2], [10, 'con', 2], [12, 'dex', 2], [14, 'con', 2], [16, 'dex', 2]],
    saves: ['dex', 'con', 'wis'],
  },
};

/** Fly speeds in feet (the SRD stat blocks; the data's `speedFt` is walking only). */
const FLY_FT: Record<string, number> = { sphinx_of_wonder: 40, pseudodragon: 60 };

/** Natural attacks that grow an extra die every four levels: [action id, damage part index]. */
const EXTRA_DICE: Record<string, [string, number][]> = {
  sphinx_of_wonder: [['rend', 1]],
  pseudodragon: [['sting', 0]],
};

export function getCompanion(id: string): CompanionDef | undefined {
  return COMPANIONS.find((c) => c.id === id);
}

export function requireCompanion(id: string): CompanionDef {
  const c = getCompanion(id);
  if (!c) throw new Error(`Unknown companion: ${id}`);
  return c;
}

/**
 * A companion gains a level for every this many levels of the hero. It joins at hero level 2 as level 1 and reaches
 * level 10 beside a level 20 hero, so the hero stays the party's strength and the companion its help.
 */
export const COMPANION_LEVEL_PACE = 2;

/** Companion level alongside a hero of this level: half the hero's, rounded down, at least 1. */
export function companionLevel(heroLevel: number): number {
  return Math.max(1, Math.floor(Math.floor(heroLevel) / COMPANION_LEVEL_PACE));
}

/**
 * HOUSE RULE "Beast Bond" (a Ranger class feature at level 11, `ClassFeature.companionBond`): from the level that has it, the
 * companion gains a level with each of the hero's instead of every other one. Up to hero level 10 it is half as for everyone;
 * at 11..20 it is hero level - 5 (11 -> 6, 15 -> 10, 20 -> 15). Done as an EFFECTIVE hero level (10 + 2 per level above 10), so
 * every companion function keeps taking a hero level and halving it. Companion level is derived, never saved.
 */
export function bondLevelAt(build: { classId: string; choices?: Record<string, string> }, level: number): number {
  const bonded = classFor(build)?.features.some((f) => f.companionBond && f.level <= level) ?? false;
  return bonded && level > 10 ? 10 + 2 * (level - 10) : level;
}

/** The hero level to hand the companion functions: the hero's own level, or the Beast Bond's effective one. */
export function bondHeroLevel(pc: Pick<PlayerCharacter, 'level' | 'build'>): number {
  return bondLevelAt(pc.build, pc.level);
}

/** Ability scores at a companion level: the stat block's plus the role's bumps, at most 20 (a higher base stays). */
export function companionAbilities(def: CompanionDef, level: number): AbilityScores {
  const out: AbilityScores = { ...def.base.abilities };
  for (const [at, ability, amount] of ROLE_RULES[def.role].bumps) {
    if (level >= at) out[ability] = Math.max(out[ability], Math.min(20, out[ability] + amount));
  }
  return out;
}

/**
 * Companion durability knobs (re-tune: companions were downed 2 to 4 times per floor attempt; hpPerLevelBonus 7 -> 11 when
 * companions began to disperse at 0 HP until the next long rest: floors 4-20 had dropped from 70% to 62% average clears, back to 67.5%).
 * Back to 7 once Collars of Protection (+AC and saves) were in the gear schedule: 11 -> 72.6%, 9 -> 72.6%, 7 -> 69.5%.
 * Mutable for the balance harness.
 */
export const COMPANION_TUNING = { hpPerLevelBonus: 7, acBonus: 3 };

export function companionMaxHp(def: CompanionDef, level: number): number {
  const conMod = abilityMod(companionAbilities(def, level).con);
  return def.base.hp + (Math.max(1, level) - 1) * Math.max(1, ROLE_RULES[def.role].hpPerLevel + conMod + COMPANION_TUNING.hpPerLevelBonus);
}

/** The casting ability's caster numbers at a companion level (cantrips scale at levels 5, 11, 17). */
export function companionCaster(def: CompanionDef, level: number): Caster {
  const rule = ROLE_RULES[def.role];
  return casterFor(rule.casting, companionAbilities(def, level), level);
}

/** Kit entries unlocked at a level. */
export function kitAt(def: CompanionDef, level: number): CompanionFeature[] {
  return def.kit.filter((f) => f.level <= level);
}

/** Uses per long rest of a kit entry at a companion level. */
export function usesAt(feature: CompanionFeature, level: number): number {
  return (feature.uses ?? 1) + Math.floor(Math.max(0, level - feature.level) / 6);
}

/** Spells of the kit that are cast in combat (the Prayer of Healing is for between fights). */
const OUT_OF_COMBAT_ONLY = new Set(['prayer_of_healing']);

function scaleNatural(def: CompanionDef, a: ActionDef, row: CompanionRow, abilities: AbilityScores): ActionDef {
  const base = def.base.abilities;
  const dexDelta = abilityMod(abilities.dex) - abilityMod(base.dex);
  const out: ActionDef = clone(a);
  if (out.attack) out.attack.bonus += row.proficiencyBonus - 2 + dexDelta;
  if (out.save) out.save.dc += row.proficiencyBonus - 2 + (abilityMod(abilities.con) - abilityMod(base.con));
  const parts = out.damage;
  if (parts && parts.length > 0) {
    if (out.attack) parts[0] = { ...parts[0]!, dice: withModifier(parts[0]!.dice, row.flatDamage + dexDelta) };
    for (const [id, index] of EXTRA_DICE[def.id] ?? []) {
      const part = parts[index];
      if (id === a.id && part && row.extraDice > 0) {
        const m = /^(\d+)d(\d+)(.*)$/.exec(part.dice);
        if (m) parts[index] = { ...part, dice: `${Number(m[1]) + row.extraDice}d${m[2]}${m[3] ?? ''}` };
      }
    }
  }
  return out;
}

function describeAttack(a: ActionDef): string {
  const parts: string[] = [];
  if (a.attack) parts.push(`${a.attack.bonus >= 0 ? '+' : ''}${a.attack.bonus} to hit`);
  if (a.save) parts.push(`${a.save.ability.toUpperCase()} save DC ${a.save.dc}`);
  if (a.damage) parts.push(a.damage.map((d) => `${d.dice} ${d.type}`).join(' + '));
  return parts.length > 0 ? `${parts.join(', ')}. ${a.description}` : a.description;
}

/** Pools the companion has at a level, at full: spell uses, Burst of Ingenuity and its hidden Hit Dice. */
export function companionResources(def: CompanionDef, level: number): Record<string, ResourcePool> {
  const out: Record<string, ResourcePool> = {};
  for (const f of kitAt(def, level)) {
    const n = usesAt(f, level);
    if (f.spellId) {
      const spell = getSpell(f.spellId);
      if (spell && spell.level >= 1) out[spellPoolKey(f.spellId)] = { name: spell.name, current: n, max: n, refresh: 'longRest' };
    }
    if (f.effect === 'burstOfIngenuity') out['burstOfIngenuity'] = { name: 'Burst of Ingenuity', current: n, max: n, refresh: 'longRest' };
  }
  // Hit Dice for short rests (hidden: the key starts with an underscore).
  out['_hitDice'] = { name: 'Hit Dice', current: level, max: level, refresh: 'longRest' };
  return out;
}

/**
 * A player-typed companion name made safe: control characters and angle brackets removed, whitespace collapsed,
 * trimmed, at most COMPANION_NAME_MAX characters. Undefined when nothing is left (it goes by its species name).
 */
export function sanitizeCompanionName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  // eslint-disable-next-line no-control-regex
  const cleaned = raw.replace(/[\u0000-\u001f\u007f-\u009f<>]/g, ' ').replace(/\s+/g, ' ').trim();
  const cut = [...cleaned].slice(0, COMPANION_NAME_MAX).join('').trim();
  return cut.length > 0 ? cut : undefined;
}

/** What the companion is called: its given name, else its species name. */
export function companionDisplayName(def: CompanionDef, state?: CompanionState): string {
  return sanitizeCompanionName(state?.name) ?? def.name;
}

/** HP and pools of a freshly met (or fully rested) companion at a hero level. */
export function newCompanionState(id: string, heroLevel: number = 4): CompanionState {
  const def = requireCompanion(id);
  const level = companionLevel(heroLevel);
  return { id, hp: companionMaxHp(def, level), resources: companionResources(def, level), stance: 'close' };
}

/**
 * The combat creature for a companion beside a hero of `heroLevel`: id 'companion', faction 'ally', the stat
 * block's actions scaled to its level plus its kit. `state` (hit points, spent uses) is applied when given.
 * `pos` is where it stands (the game places it next to the hero).
 */
export function createCompanion(def: CompanionDef, heroLevel: number, state?: CompanionState, pos: GridPos = { x: 0, y: 0 }, battleBond = false): Creature {
  const level = companionLevel(heroLevel);
  const row = companionProgression(level);
  const rule = ROLE_RULES[def.role];
  const abilities = companionAbilities(def, level);
  const caster = companionCaster(def, level);
  const kit = kitAt(def, level);
  const effects = new Set(kit.map((f) => f.effect).filter((e): e is string => e !== undefined));
  const baseDex = abilityMod(def.base.abilities.dex);

  const actions: ActionDef[] = def.base.actions.map((a) => {
    const s = scaleNatural(def, a, row, abilities);
    return { ...s, description: describeAttack(s) };
  });
  if (effects.has('doubleBite')) {
    actions.push({
      id: 'double_bite',
      name: 'Double Bite',
      description: 'Two bites in one action. Sneak Attack still applies once per turn.',
      icon: 'bite',
      cost: 'action',
      targeting: { kind: 'creature', melee: true, range: 1 },
      multiattack: ['bite', 'bite'],
    });
  }
  if (effects.has('blink')) {
    const range = effects.has('farBlink') ? 12 : 8;
    const recharge = effects.has('blinkEver') ? 2 : effects.has('blinkSteady') ? 3 : 4;
    actions.push({
      id: 'blink',
      name: 'Teleport',
      description: `Bonus action: blink up to ${range * CELL_FEET} ft to an open space you can see (recharge ${recharge}-6). The attack right after is made from hiding: advantage.`,
      icon: 'special',
      cost: 'bonus',
      targeting: { kind: 'point', range, area: { shape: 'sphere', size: 0 } },
      recharge,
      effects: ['blink'],
    });
  }
  if (effects.has('cunningAction')) {
    actions.push(
      { id: 'cunning_dash', name: 'Cunning Action: Dash', description: 'Bonus action: gain extra movement equal to your speed.', icon: 'dash', cost: 'bonus', targeting: { kind: 'self' }, effects: ['dash'] },
      {
        id: 'cunning_disengage',
        name: 'Cunning Action: Disengage',
        description: 'Bonus action: your movement provokes no opportunity attacks this turn.',
        icon: 'disengage',
        cost: 'bonus',
        targeting: { kind: 'self' },
        effects: ['disengage'],
      },
    );
  }

  const resources: Record<string, ResourcePool> = companionResources(def, level);
  for (const f of kit) {
    if (!f.spellId || OUT_OF_COMBAT_ONLY.has(f.spellId)) continue;
    const spell = getSpell(f.spellId);
    if (!spell) continue;
    const a = spellToAction(spell, caster);
    const n = usesAt(f, level);
    if (spell.level >= 1) a.description = a.description.replace(' Once per long rest.', ` ${n} per long rest.`);
    actions.push(a);
  }
  actions.push(...standardActions(), rouseAction());
  if (def.base.traits.includes('aggressive')) actions.push(aggressiveAction());
  // Battle Bond (the hero's feat): +1 to the companion's attack rolls (and +1 AC below).
  if (battleBond) {
    for (const a of actions) {
      if (!a.attack) continue;
      a.attack = { ...a.attack, bonus: a.attack.bonus + 1 };
      if (def.base.actions.some((n) => n.id === a.id)) a.description = describeAttack(a);
    }
  }

  // Hidden engine flags for the kit's passive features.
  const flags: Record<string, string> = {
    magicResistance: 'magicResistance',
    burstGreater: 'burstGreater',
    uncannyDodge: 'uncannyDodge',
    evasion: 'evasion',
    elusive: 'elusive',
  };
  for (const [effect, flag] of Object.entries(flags)) if (effects.has(effect)) resources['_' + flag] = flagPool(flag);
  if (effects.has('sneakAttack')) resources['_sneakAttack'] = { name: 'Sneak Attack', current: 1 + Math.floor((level - 1) / 2), max: 0, refresh: 'longRest' };
  const fly = FLY_FT[def.id];
  if (fly !== undefined) resources['_flying'] = flagPool('flying');

  const maxHp = companionMaxHp(def, level);
  const dexNow = abilityMod(abilities.dex);
  const saves = rule.saves.slice(0, level >= 15 ? 3 : level >= 9 ? 2 : level >= 3 ? 1 : 0);
  const visual = [...def.visualTiers].reverse().find((t) => t.fromLevel <= level)?.visual ?? def.visualTiers[0]?.visual ?? def.base.visual;
  // A dispersed companion is not placed on the board; built anyway (the HUD shows it), it stands at 0 HP.
  const hp = state ? (isDispersed(state) ? 0 : Math.max(1, Math.min(maxHp, state.hp))) : maxHp;
  if (state) {
    for (const [key, pool] of Object.entries(resources)) {
      const saved = state.resources[key];
      if (saved) pool.current = Math.max(0, Math.min(pool.max, saved.current));
    }
  }
  const collar = collarBonus(state?.collar);
  if (collar.bonus > 0) resources['_saveBonus'] = { name: 'Save bonus', current: collar.bonus, max: 0, refresh: 'longRest' };
  const speedFt = Math.max(def.base.speedFt, fly ?? 0) + (effects.has('fleet') ? 10 : 0);
  return {
    id: 'companion',
    defId: def.id,
    name: companionDisplayName(def, state),
    faction: 'ally',
    pos: { x: pos.x, y: pos.y },
    size: def.base.size,
    level,
    abilities,
    proficiencyBonus: row.proficiencyBonus,
    saveProficiencies: saves,
    // The flat bonus from the joining level (companion level 1, hero level 2).
    ac: def.base.ac + (dexNow - baseDex) + row.acBonus + COMPANION_TUNING.acBonus + collar.bonus + (battleBond ? 1 : 0),
    maxHp,
    hp,
    tempHp: state && !isDispersed(state) ? Math.max(0, state.tempHp ?? 0) : 0,
    speed: Math.round(speedFt / CELL_FEET),
    resistances: [...new Set<DamageType>([...def.base.resistances, ...(effects.has('fireResistance') ? (['fire'] as const) : []), ...(collar.resistance ? [collar.resistance] : [])])],
    vulnerabilities: [...def.base.vulnerabilities],
    immunities: [...def.base.immunities],
    conditionImmunities: [...def.base.conditionImmunities],
    conditions: [],
    traits: [...def.base.traits],
    actions,
    resources,
    visual: { ...visual },
    dead: isDispersed(state),
  };
}

/** What a Collar of Protection gives its wearer; none for an unknown or non-collar id. */
export function collarBonus(id: string | undefined): { bonus: number; resistance?: DamageType } {
  const c = id ? parseCollarId(id) : null;
  if (!c) return { bonus: 0 };
  return c.resistance ? { bonus: c.tier, resistance: c.resistance } : { bonus: c.tier };
}

/** The pack with one more of an item. */
function withItem(pc: PlayerCharacter, itemId: string): PlayerCharacter {
  const next = clone(pc);
  const stack = next.inventory.find((s) => s.itemId === itemId);
  if (stack) stack.quantity += 1;
  else next.inventory.push({ itemId, quantity: 1 });
  return next;
}

/** The hero gives the companion a collar from the pack; a collar it already wore goes back into the pack. Throws when it is not a collar the hero owns. */
export function equipCollar(pc: PlayerCharacter, state: CompanionState, itemId: string): { pc: PlayerCharacter; companion: CompanionState } {
  if (!parseCollarId(itemId)) throw new Error('That is not a collar');
  const stack = pc.inventory.find((s) => s.itemId === itemId && s.quantity > 0);
  if (!stack) throw new Error('You do not carry that collar');
  let next = clone(pc);
  const s = next.inventory.find((x) => x.itemId === itemId)!;
  s.quantity -= 1;
  next.inventory = next.inventory.filter((x) => x.quantity > 0);
  if (state.collar) next = withItem(next, state.collar);
  return { pc: next, companion: { ...clone(state), collar: itemId } };
}

/** The companion's collar comes off and goes into the hero's pack. */
export function removeCollar(pc: PlayerCharacter, state: CompanionState): { pc: PlayerCharacter; companion: CompanionState } {
  const next = clone(state);
  if (!state.collar) return { pc, companion: next };
  delete next.collar;
  return { pc: withItem(pc, state.collar), companion: next };
}

/** What the hub's picker shows for a companion at a level (`heroLevel`: the hero's level on the next floor). */
export function companionInfo(def: CompanionDef, heroLevel: number): CompanionInfo {
  const level = companionLevel(heroLevel);
  const c = createCompanion(def, heroLevel);
  const unlocked = kitAt(def, level);
  const next = def.kit.find((f) => f.level > level);
  const summaries = [
    ...c.actions
      .filter((a) => def.base.actions.some((b) => b.id === a.id) && a.cost === 'action' && a.id !== 'multiattack')
      .map((a) => `${a.name}: ${describeAttack(a)}`),
    ...unlocked.map((f) => `${f.name}: ${f.summary}`),
  ];
  const info: CompanionInfo = {
    id: def.id,
    name: def.name,
    role: def.role,
    description: def.description,
    signature: def.card.signature,
    blurb: def.card.blurb,
    level,
    maxHp: c.maxHp,
    ac: c.ac,
    summaries,
    visual: { ...c.visual },
  };
  if (next) info.nextUnlock = { level: next.level, summary: `${next.name}: ${next.summary}` };
  return info;
}

/** All companions as the hub offers them, for a hero who will be `heroLevelNextFloor` on the next floor. */
export function companionOptions(heroLevelNextFloor: number): CompanionInfo[] {
  return COMPANIONS.map((def) => companionInfo(def, heroLevelNextFloor));
}

/**
 * The state to store after a fight: hit points carry over as they are (there is no healing after a fight) and spent
 * uses stay spent. A companion that dropped to 0 HP is DISPERSED: it keeps 0 HP and stays away until a long rest.
 */
export function syncCompanion(state: CompanionState, creature: Creature): CompanionState {
  const next = clone(state);
  const aided = creature.resources['_aid']?.current ?? 0;
  const cap = creature.maxHp - aided;
  const gone = creature.dead || creature.hp <= 0;
  next.hp = gone ? 0 : Math.max(1, Math.min(cap, creature.hp));
  if (gone) next.dispersed = true;
  else delete next.dispersed;
  // Temporary hit points (Rally) carry over until the next long rest.
  if (!gone && creature.tempHp > 0) next.tempHp = creature.tempHp;
  else delete next.tempHp;
  for (const [key, pool] of Object.entries(next.resources)) {
    const c = creature.resources[key];
    if (c) pool.current = Math.max(0, Math.min(pool.max, c.current));
  }
  return next;
}

/** Whether the companion is away (dispersed at 0 HP) until the next long rest. */
export function isDispersed(state: CompanionState | undefined | null): boolean {
  return state?.dispersed === true;
}

/**
 * A short rest for the companion: a present companion is healed to full hit points (its uses come back only on a long
 * rest). A dispersed one is not brought back by a short rest.
 */
export function companionShortRest(state: CompanionState, def: CompanionDef, heroLevel: number, feats?: HeroCompanionFeats): { state: CompanionState; healed: number } {
  const next = clone(state);
  const max = companionMaxHp(def, companionLevel(heroLevel));
  if (isDispersed(next)) {
    // Battle Bond (the hero's feat): a dispersed companion also returns on a short rest, at half its hit points.
    if (!feats?.battleBond) return { state: next, healed: 0 };
    delete next.dispersed;
    next.hp = Math.max(1, Math.ceil(max / 2));
    if ((feats.rallyTemp ?? 0) > 0) next.tempHp = Math.max(next.tempHp ?? 0, feats.rallyTemp ?? 0);
    return { state: next, healed: next.hp };
  }
  const healed = Math.max(0, max - next.hp);
  next.hp = Math.max(next.hp, max);
  // Rally (the hero's feat): temporary hit points after a rest; they do not stack.
  if ((feats?.rallyTemp ?? 0) > 0) next.tempHp = Math.max(next.tempHp ?? 0, feats?.rallyTemp ?? 0);
  return { state: next, healed };
}

/** What the hero's feats do for the companion at a rest (see `companionFeats` in character.ts). */
export interface HeroCompanionFeats {
  battleBond?: boolean;
  rallyTemp?: number;
}

/**
 * A long rest (a rest site's, and every hub visit): full hit points, every use and Hit Die, sized for the hero's level
 * (the hub rests after leveling). It brings a dispersed companion back.
 */
export function companionLongRest(state: CompanionState, def: CompanionDef, heroLevel: number, feats?: HeroCompanionFeats): CompanionState {
  const level = companionLevel(heroLevel);
  const next: CompanionState = { ...clone(state), hp: companionMaxHp(def, level), resources: companionResources(def, level) };
  delete next.dispersed;
  // Temporary hit points end with the long rest; Rally gives new ones.
  delete next.tempHp;
  if ((feats?.rallyTemp ?? 0) > 0) next.tempHp = feats?.rallyTemp ?? 0;
  return next;
}

/**
 * Calling a dispersed companion back before a long rest. A class feature declares it
 * (`ClassFeature.recall: { slotLevel?, usesPool? }`, src/rules/classes.ts): the recall costs one use of `usesPool` while
 * it has one, else (or when there is no pool) the lowest spell slot of at least `slotLevel`. No class grants it yet.
 */
export function recallFeature(pc: PlayerCharacter): { slotLevel?: number; usesPool?: string } | undefined {
  const cls = getClass(pc.build.classId);
  return cls ? recallAt(cls, pc.level) : undefined;
}

/** Why the hero cannot recall now (no feature, nothing left to pay with), or null when it could. */
export function recallBlock(pc: PlayerCharacter): string | null {
  const f = recallFeature(pc);
  if (!f) return 'You cannot call your companion back';
  const pool = f.usesPool ? pc.resources[f.usesPool] : undefined;
  if (pool && pool.current > 0) return null;
  if (f.slotLevel !== undefined && lowestSlot(pc.resources, f.slotLevel) !== null) return null;
  return f.slotLevel !== undefined ? 'No spell slot left' : 'No uses left: they return on a rest';
}

/** True when the hero has a recall feature and something to pay for it. */
export function canRecall(pc: PlayerCharacter): boolean {
  return recallBlock(pc) === null;
}

/** What the recall costs right now, in words ("a level 1 spell slot"), for the button's hint. */
export function recallCostText(pc: PlayerCharacter): string {
  const f = recallFeature(pc);
  if (!f) return '';
  const pool = f.usesPool ? pc.resources[f.usesPool] : undefined;
  if (pool && pool.current > 0) return `one use of ${pool.name}`;
  const level = f.slotLevel !== undefined ? (lowestSlot(pc.resources, f.slotLevel) ?? f.slotLevel) : 1;
  return `a level ${level} spell slot`;
}

/**
 * Recall a dispersed companion between fights: it returns at full hit points (its spent uses stay spent) and the hero pays
 * the cost. Mutates nothing; the caller places the companion beside the hero.
 */
export function recallCompanion(
  pc: PlayerCharacter,
  state: CompanionState,
  def: CompanionDef,
  heroLevel: number,
): { pc: PlayerCharacter; state: CompanionState; log: string } | { error: string } {
  const name = companionDisplayName(def, state);
  if (!isDispersed(state)) return { error: `${name} is already with you` };
  const block = recallBlock(pc);
  if (block) return { error: block };
  const f = recallFeature(pc) as { slotLevel?: number; usesPool?: string };
  const cost = recallCostText(pc);
  const next = clone(pc);
  const pool = f.usesPool ? next.resources[f.usesPool] : undefined;
  if (pool && pool.current > 0) pool.current -= 1;
  else {
    const level = lowestSlot(next.resources, f.slotLevel ?? 1) as number;
    spendSlot(next.resources, level);
  }
  const back: CompanionState = { ...clone(state), hp: companionMaxHp(def, companionLevel(heroLevel)) };
  delete back.dispersed;
  return { pc: next, state: back, log: `${pc.build.name} calls ${name} back, spending ${cost}.` };
}

/** Would a rest do anything for the companion? */
export function companionNeedsRest(state: CompanionState, def: CompanionDef, heroLevel: number): boolean {
  if (isDispersed(state)) return true;
  const level = companionLevel(heroLevel);
  const full = companionResources(def, level);
  return state.hp < companionMaxHp(def, level) || Object.entries(full).some(([k, p]) => (state.resources[k]?.current ?? 0) < p.max);
}

/**
 * Prayer of Healing, cast between fights (a Sphinx of Wonder from companion level 8): restores 2d8 plus its casting
 * modifier to the hero and to itself, and uses one of its daily casts.
 */
export function companionPrayer(
  pc: PlayerCharacter,
  state: CompanionState,
  def: CompanionDef,
  heroLevel: number,
  rng: Rng,
): { pc: PlayerCharacter; state: CompanionState; healed: number } | { error: string } {
  const level = companionLevel(heroLevel);
  if (isDispersed(state)) return { error: `${companionDisplayName(def, state)} is dispersed: it returns on a long rest` };
  if (!kitAt(def, level).some((f) => f.spellId === 'prayer_of_healing')) return { error: `${def.name} does not know Prayer of Healing yet` };
  const key = spellPoolKey('prayer_of_healing');
  const pool = state.resources[key];
  if (!pool || pool.current < 1) return { error: 'Already prayed: it returns on a long rest' };
  const max = companionMaxHp(def, level);
  if (pc.hp >= pc.maxHp && state.hp >= max) return { error: 'Nobody needs healing' };
  const caster = companionCaster(def, level);
  const dice = withModifier('2d8', caster.mod);
  const nextState = clone(state);
  (nextState.resources[key] as ResourcePool).current -= 1;
  const heroGain = Math.min(rollDice(rng, dice).total, pc.maxHp - pc.hp);
  const selfGain = Math.min(rollDice(rng, dice).total, max - nextState.hp);
  nextState.hp += selfGain;
  return { pc: { ...pc, hp: pc.hp + heroGain }, state: nextState, healed: heroGain + selfGain };
}

/** The role's hit die and casting ability, for the AI and tests. */
export function companionRole(def: CompanionDef): { hitDie: number; casting: Ability; hpPerLevel: number } {
  const r = ROLE_RULES[def.role];
  return { hitDie: r.hitDie, casting: r.casting, hpPerLevel: r.hpPerLevel };
}

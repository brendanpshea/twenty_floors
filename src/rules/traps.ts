import type { Rng } from '../core/rng';
import type { Ability, Condition, Creature, DamageType, GameEvent, GridPos, NavGrid, PlayerCharacter, ThemeId } from '../core/types';
import { TRAP_LINGER, trapDef, trapTierIndex, trapVariant, type TrapDef, type TrapId, type TrapLinger, type TrapTier } from '../data/traps';
import { effectiveAbilities } from './character';
import { autoFailsSave, saveMode } from './conditions';
import type { RollMode } from './conditions';
import { averageDice, rollDice } from './dice';
import { skillProficiency } from './expertise';
import { classFor } from './classes';
import { abilityMod, proficiencyForLevel } from './util';

/**
 * Trap rules (data in src/data/traps.ts). A trap is a plain object that lives on the floor: hidden until the hero's passive
 * Perception spots it, set off by any hero or companion that steps on it (monsters never do: they know their lair, except when
 * something forces them onto it), disarmed with a Sleight of Hand check.
 */

export type { TrapId } from '../data/traps';

/** How close (cells, with line of sight) a hidden trap must be before the hero gets to notice it. */
export const DETECT_RANGE = 4;

export interface TrapInstance {
  id: string;
  kind: TrapId;
  /** Shown name (themed: a frost-casting statue on the ice floors). */
  name: string;
  pos: GridPos;
  /** The floor depth it was made for (its SRD tier). */
  depth: number;
  damageType: DamageType;
  /** The hero knows it is there (marker shown, pathing avoids it). */
  spotted: boolean;
  /** The one detection roll has been made. */
  checked: boolean;
  /** Activations left (the darts three, the statue endless). */
  charges: number;
  /** Used up: it will not go off again. Stays on the floor as a sprung marker. */
  spent: boolean;
  /** It has gone off at least once (open lid, scorch). */
  sprung: boolean;
}

export function createTrap(id: string, kind: TrapId, pos: GridPos, depth: number, theme: ThemeId): TrapInstance {
  const def = trapDef(kind);
  const v = trapVariant(kind, theme);
  return { id, kind, name: v.name, pos: { x: pos.x, y: pos.y }, depth, damageType: v.damageType, spotted: false, checked: false, charges: def.charges, spent: false, sprung: false };
}

export function trapTier(t: TrapInstance): TrapTier {
  const tier = trapDef(t.kind).tiers[trapTierIndex(t.depth)];
  if (!tier) throw new Error(`${t.kind} has no tier for floor ${t.depth}`);
  return tier;
}

export function trapDefOf(t: TrapInstance): TrapDef {
  return trapDef(t.kind);
}

/** The trap on a cell that can still go off. */
export function liveTrapAt(traps: readonly TrapInstance[] | undefined, p: GridPos): TrapInstance | undefined {
  if (!traps) return undefined;
  return traps.find((t) => !t.spent && t.pos.x === p.x && t.pos.y === p.y);
}

const lower = (s: string): string => s.toLowerCase();
const withArticle = (s: string): string => `${/^[aeiou]/i.test(s) ? 'an' : 'a'} ${lower(s)}`;

/** The ability a trap's save uses. */
export const trapAbility = (kind: TrapId): Ability => trapDef(kind).ability ?? 'dex';
const SAVE_NAMES: Partial<Record<Ability, string>> = { dex: 'Dex', wis: 'Wis', int: 'Int', cha: 'Cha' };

/** The effect in a few words (hover text, the walk-over question). */
export function trapEffectText(t: TrapInstance): string {
  const def = trapDef(t.kind);
  const tier = trapTier(t);
  switch (t.kind) {
    case 'fallingNet':
      return `Dex DC ${tier.dc} or ${tier.outDice} damage (Restrained in a fight)`;
    case 'hiddenPit':
      return `${tier.dice} fall damage`;
    case 'spikedPit':
      return `${tier.dice} fall and ${tier.spikes} ${t.damageType === 'bludgeoning' ? 'piercing' : t.damageType} damage`;
    case 'poisonedDarts':
      return `Dex DC ${tier.dc} or 1d3 darts, ${tier.dice} ${t.damageType} each`;
    case 'rollingStone':
      return `Dex DC ${tier.dc} or ${tier.dice} damage and Prone`;
    default:
      return `${SAVE_NAMES[trapAbility(t.kind)]} DC ${tier.dc}, ${tier.dice} ${t.damageType}${def.halfOnSave ? ', half on a save' : ''}`;
  }
}

/** One line for a spotted trap: name, effect, how to disarm it. */
export function trapSummary(t: TrapInstance): string {
  const def = trapDef(t.kind);
  if (t.spent) return `${t.name} (sprung).`;
  return `${t.name}: ${trapEffectText(t)}. Disarm DC ${def.disarmDc}.`;
}

/** The average damage one activation does to a creature that fails (or has no) save; for the balance model. */
export function trapAverageDamage(t: TrapInstance): number {
  const tier = trapTier(t);
  switch (t.kind) {
    case 'fallingNet':
      return averageDice(tier.outDice ?? '0');
    case 'poisonedDarts':
      return 2 * averageDice(tier.dice);
    case 'spikedPit':
      return averageDice(tier.dice) + averageDice(tier.spikes ?? '0');
    default:
      return averageDice(tier.dice);
  }
}

/** Chance (0..1) that a creature with this save bonus (of trapAbility) fails the trap's save (1 when there is none). */
export function trapFailChance(t: TrapInstance, saveBonus: number): number {
  const def = trapDef(t.kind);
  if (!def.save) return 1;
  const dc = trapTier(t).dc;
  const pass = Math.min(0.95, Math.max(0.05, (21 - (dc - saveBonus)) / 20));
  return 1 - pass;
}

// ---------------------------------------------------------------- detection

export interface DetectResult {
  spotted: boolean;
  passive: number;
  dc: number;
  /** The log line when it was spotted. */
  line?: string;
}

/**
 * The hero's one chance to notice a hidden trap: passive Perception against its detect DC (the SRD's Wisdom (Perception) DC),
 * made once, when the trap comes within DETECT_RANGE in line of sight. No roll: the passive score is the check.
 */
export function detectTrap(t: TrapInstance, passivePerception: number, skill: 'Perception' | 'Investigation' = 'Perception'): DetectResult {
  const dc = trapDef(t.kind).detectDc;
  t.checked = true;
  if (passivePerception >= dc) {
    t.spotted = true;
    return { spotted: true, passive: passivePerception, dc, line: `You spot ${withArticle(t.name)} (${skill} ${passivePerception} vs DC ${dc}).` };
  }
  return { spotted: false, passive: passivePerception, dc };
}

// ------------------------------------------------------------------ disarm

export interface DisarmResult {
  d20: number;
  bonus: number;
  total: number;
  dc: number;
  /** The skill used. */
  skill: string;
  /** 'success': the trap is removed. 'trigger': any failure sets it off on the hero (HOUSE RULE). */
  outcome: 'success' | 'trigger';
}

/** The hero's Dexterity (Sleight of Hand) bonus: Dex modifier, plus proficiency when trained (double with expertise). */
export function disarmBonus(pc: PlayerCharacter): number {
  return abilityMod(effectiveAbilities(pc).dex) + skillProficiency(pc, 'sleightOfHand');
}

/**
 * The hero's best way to disarm this trap: Sleight of Hand, or on a magic glyph Arcana or Religion (Intelligence) or the hero's own
 * spellcasting (casting ability plus proficiency), whichever is highest (HOUSE RULE).
 */
export function disarmSkill(t: Pick<TrapInstance, 'kind'>, pc: PlayerCharacter): { bonus: number; skill: string } {
  const ways = [{ bonus: disarmBonus(pc), skill: 'Sleight of Hand' }];
  if (trapDef(t.kind).glyph) {
    const ab = effectiveAbilities(pc);
    ways.push({ bonus: abilityMod(ab.int) + skillProficiency(pc, 'arcana'), skill: 'Arcana' }, { bonus: abilityMod(ab.int) + skillProficiency(pc, 'religion'), skill: 'Religion' });
    const casting = classFor(pc.build)?.castingAbility;
    if (casting) ways.push({ bonus: abilityMod(ab[casting]) + proficiencyForLevel(pc.level), skill: 'Spellcasting' });
  }
  return ways.reduce((b, w) => (w.bonus > b.bonus ? w : b));
}

/** One disarm attempt (house rule, see src/data/traps.ts): the best skill for it (disarmSkill) against the trap's DC. Mutates nothing. */
export function rollDisarm(t: TrapInstance, pc: PlayerCharacter, rng: Rng): DisarmResult {
  const dc = trapDef(t.kind).disarmDc;
  const { bonus, skill } = disarmSkill(t, pc);
  const d20 = rng.die(20);
  const total = d20 + bonus;
  return { d20, bonus, total, dc, skill, outcome: total >= dc ? 'success' : 'trigger' };
}

// ------------------------------------------------------------------ setting it off

/** What the rules need from whoever resolves a trap: the fight (src/rules/combat.ts) or the exploring game. */
export interface TrapIO {
  nav: NavGrid;
  /** True inside a fight: conditions hold (a net restrains). Out of a fight traps only deal damage, plus a rare lingering effect. */
  inCombat: boolean;
  /** Out of a fight: leave a lingering condition on the victim (TRAP_LINGER). */
  linger?(c: Creature, effect: TrapLinger): void;
  /** Roll dice. */
  roll(dice: string): number;
  /** Living creatures standing on any of these cells. */
  creaturesIn(cells: GridPos[]): Creature[];
  /** The cells of a cone or line of `size` cells from `origin` toward `toward`. */
  areaCells(shape: 'cone' | 'line', origin: GridPos, toward: GridPos, size: number): GridPos[];
  /** A saving throw (emits the save roll); true when it succeeds. */
  save(c: Creature, ability: Ability, dc: number, origin: GridPos): boolean;
  /** The damage a save-based effect does (Evasion and the like live here). Default: full on a fail, half or none on a success. */
  areaDamage?(c: Creature, amount: number, saved: boolean, half: boolean): number;
  damage(c: Creature, amount: number, type: DamageType): void;
  condition(c: Creature, condition: Condition, escapeDc?: number): void;
  isAlive(c: Creature): boolean;
  /** A log line. */
  note(text: string): void;
  emit(e: GameEvent): void;
}

export interface TrapOutcome {
  /** The cells its effect covered. */
  cells: GridPos[];
  /** A pit: the creature climbs out and its move is over. */
  endsMove: boolean;
}

/** Cells of a burst of `radius` around `at` (walkable only). */
function burstCells(nav: NavGrid, at: GridPos, radius: number): GridPos[] {
  const out: GridPos[] = [];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const p = { x: at.x + dx, y: at.y + dy };
      if (nav.inBounds(p) && nav.isWalkable(p)) out.push(p);
    }
  }
  return out;
}

const sameCell = (a: GridPos, b: GridPos): boolean => a.x === b.x && a.y === b.y;

/**
 * A creature set the trap off. `heading` is the way it was going (cell it stepped to minus cell it came from) and aims the
 * statue's cone and the stone's line. Marks the trap sprung (spent once its charges are gone) and resolves it through `io`.
 */
export function springTrap(t: TrapInstance, victim: Creature, io: TrapIO, heading: GridPos): TrapOutcome {
  const def = trapDef(t.kind);
  const tier = trapTier(t);
  t.spotted = true;
  t.checked = true;
  t.sprung = true;
  t.charges -= 1;
  if (t.charges <= 0) t.spent = true;
  const dir = heading.x === 0 && heading.y === 0 ? { x: 1, y: 0 } : heading;
  const toward = { x: t.pos.x + Math.sign(dir.x) * 8, y: t.pos.y + Math.sign(dir.y) * 8 };

  let cells: GridPos[] = [{ x: t.pos.x, y: t.pos.y }];
  if (def.shape === 'burst') cells = burstCells(io.nav, t.pos, tier.cells ?? 1);
  else if (def.shape === 'cone' || def.shape === 'line') cells = [...cells, ...io.areaCells(def.shape, t.pos, toward, tier.cells ?? 3)];
  io.emit({ type: 'trap', trapId: t.id, name: t.name, creatureId: victim.id, at: { x: t.pos.x, y: t.pos.y }, cells, damageType: t.damageType, spent: t.spent });

  const victims = def.shape === 'self' || def.pit ? [victim] : [victim, ...io.creaturesIn(cells).filter((c) => c !== victim)];
  let endsMove = false;
  /** HOUSE RULE: out of a fight, a hurt hero rarely carries a condition into the next one (TRAP_LINGER). */
  const lingers = (c: Creature): void => {
    const L = TRAP_LINGER[t.kind];
    if (io.inCombat || !io.linger || !L || c.id !== 'player' || !io.isAlive(c)) return;
    if (io.roll('1d100') <= Math.round(L.chance * 100)) io.linger(c, L);
  };

  switch (t.kind) {
    case 'hiddenPit':
    case 'spikedPit': {
      endsMove = true;
      io.note(`${victim.name} falls ${tier.feet} ft!`);
      io.damage(victim, io.roll(tier.dice), 'bludgeoning');
      if (tier.spikes && io.isAlive(victim)) {
        io.note('Spikes!');
        io.damage(victim, io.roll(tier.spikes), 'piercing');
      }
      break;
    }
    case 'fallingNet': {
      io.note('A net drops!');
      const big = victim.size === 'huge';
      const saved = big || io.save(victim, 'dex', tier.dc, t.pos);
      if (saved) io.note(`${victim.name} dodges the net.`);
      else if (io.inCombat) io.condition(victim, 'restrained', tier.dc);
      else {
        io.damage(victim, io.roll(tier.outDice ?? '0'), 'bludgeoning');
        lingers(victim);
      }
      break;
    }
    case 'poisonedDarts': {
      io.note('Darts fly!');
      if (io.save(victim, 'dex', tier.dc, t.pos)) break;
      const n = io.roll('1d3');
      let total = 0;
      for (let i = 0; i < n; i++) total += io.roll(tier.dice);
      io.note(`${n} dart${n === 1 ? '' : 's'} hit ${victim.name}.`);
      io.damage(victim, total, t.damageType);
      lingers(victim);
      break;
    }
    case 'dreadGlyph':
    case 'mazeGlyph':
    case 'soulGlyph': {
      io.note(`The ${lower(t.name)} flares!`);
      // The mind, not the body: Evasion and the like (`areaDamage`) do not help.
      const amount = io.roll(tier.dice);
      const saved = io.save(victim, trapAbility(t.kind), tier.dc, t.pos);
      io.damage(victim, saved ? Math.floor(amount / 2) : amount, t.damageType);
      if (!saved) lingers(victim);
      break;
    }
    default: {
      io.note(t.kind === 'collapsingRoof' ? 'The roof collapses!' : t.kind === 'rollingStone' ? 'A boulder rolls out!' : `The statue unleashes ${t.damageType}!`);
      const amount = io.roll(tier.dice);
      for (const v of victims) {
        if (!io.isAlive(v)) continue;
        const saved = io.save(v, 'dex', tier.dc, t.pos);
        const half = def.halfOnSave;
        const dmg = io.areaDamage ? io.areaDamage(v, amount, saved, half) : saved ? (half ? Math.floor(amount / 2) : 0) : amount;
        if (dmg > 0) io.damage(v, dmg, t.damageType);
        if (!saved && def.condition && io.inCombat && io.isAlive(v)) io.condition(v, def.condition);
      }
      break;
    }
  }
  return { cells, endsMove };
}

/** A save bonus without an engine: ability modifier, proficiency, item bonuses. */
export function plainSaveBonus(c: Creature, ability: Ability): number {
  return abilityMod(c.abilities[ability]) + (c.saveProficiencies.includes(ability) ? c.proficiencyBonus : 0) + (c.resources['_saveBonus']?.current ?? 0);
}

/** A plain d20 save (no engine): conditions' advantage and automatic failures apply. Returns the roll for the log. */
export function plainSave(rng: Rng, c: Creature, ability: Ability, dc: number): { d20: number; bonus: number; total: number; success: boolean } {
  const bonus = plainSaveBonus(c, ability);
  if (autoFailsSave(c, ability)) return { d20: 0, bonus, total: 0, success: false };
  const mode: RollMode = saveMode(c, ability);
  const a = rng.die(20);
  const d20 = mode === 'normal' ? a : mode === 'advantage' ? Math.max(a, rng.die(20)) : Math.min(a, rng.die(20));
  return { d20, bonus, total: d20 + bonus, success: d20 + bonus >= dc };
}

/** Roll dice with an rng (a convenience for IO implementations). */
export function rollTrapDice(rng: Rng, dice: string): number {
  return dice === '0' ? 0 : rollDice(rng, dice).total;
}

// --------------------------------------------------------------- avoidance

/**
 * A view of the nav grid in which `avoid` cells cannot be entered: steps into them cost Infinity, and paths and reach searches go
 * around them. Used for monsters (they never step on a trap) and for a companion (it never steps on a spotted one).
 */
export function avoidingNav(nav: NavGrid, avoid: (p: GridPos) => boolean): NavGrid {
  return {
    ...nav,
    stepCost: (from, to) => (avoid(to) ? Number.POSITIVE_INFINITY : nav.stepCost(from, to)),
    findPath: (from, to, opts) => nav.findPath(from, to, { ...opts, blocked: (p) => avoid(p) || (opts?.blocked ? opts.blocked(p) : false) }),
    reachable: (from, budget, opts) => nav.reachable(from, budget, { ...opts, blocked: (p) => avoid(p) || (opts?.blocked ? opts.blocked(p) : false) }),
  };
}

/**
 * Whether this creature will not step onto the trap's cell on its own: monsters never do (they know their lair), and an
 * ally avoids a trap it can see. The hero chooses for itself.
 */
export function avoidsTrap(c: Creature, t: TrapInstance): boolean {
  if (t.spent) return false;
  if (c.faction === 'enemy') return true;
  return c.id !== 'player' && t.spotted;
}

export function sameTrapCell(a: GridPos, b: GridPos): boolean {
  return sameCell(a, b);
}

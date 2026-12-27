import { Rng } from '../core/rng';
import type { Command, CombatApi, Creature, GameEvent, MonsterDef, NavGrid, PlayerCharacter } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { chooseCommand, damageAgainst, runAiTurn, runTurnWith } from './ai';
import { spellCommand } from './spellPolicy';
import { clericCommand } from './clericPolicy';
import { slotsLeft } from './slots';
import { averageDice, maxDice } from './dice';
import { toCreature, perksOf } from './character';
import { attacksLeft, createCombat } from './combat';
import { objectCommand } from './objectPolicy';
import { banesFor, kitOf } from './bossKits';
import { instantiateMonster } from './monster';
import { flagPool, hasFlag, isAlive } from './util';
import { createOpenRoomNav } from './testing/openRoomNav';

export type PolicyFn = (combat: CombatApi, nav: NavGrid) => Command;

export interface SimOptions {
  /** Number of seeded fights to run. Default 200. */
  fights?: number;
  /** Base seed; fight i uses seed + i. Default 1. */
  seed?: number;
  /** Arena. Default: an open 16x12 room. */
  nav?: NavGrid;
  /** Starting distance between hero and monsters, in cells. Default 6. */
  startDistance?: number;
  /** Fights lasting longer than this many rounds count as lost. Default 50. */
  maxRounds?: number;
  /** The floor depth of the fight (summon caps, hazard damage). Default 1. */
  depth?: number;
  /** Replace the scripted player policy. */
  policy?: (combat: CombatApi, nav: NavGrid) => Command;
}

export interface SimResult {
  fights: number;
  wins: number;
  winRate: number;
  avgRounds: number;
  /** Mean hit points left at the end, counting losses as 0. */
  avgHpRemaining: number;
  /** Mean fraction of max HP left at the end, counting losses as 0. */
  avgHpFraction: number;
  /** Mean HP fraction left over won fights only (0 if none won). */
  avgHpFractionOnWin: number;
  timeouts: number;
}

export interface SingleFight {
  won: boolean;
  rounds: number;
  hpLeft: number;
  maxHp: number;
  timedOut: boolean;
  events: GameEvent[];
}

/**
 * Scripted hero: Second Wind below half HP, a potion when low, Action Surge
 * when it lets another attack land, otherwise attack the best target or close in.
 */
export function playerPolicy(combat: CombatApi, nav: NavGrid): Command {
  const c = combat.creature(combat.activeId) as Creature;
  // The naive hero keeps the old automation of Tactical Master (Graze becomes Sap); the smart choice is for the expert and for humans.
  if (!hasFlag(c, 'tacticalAuto')) c.resources['_tacticalAuto'] = flagPool('tacticalAuto');
  const upkeep = heroUpkeep(combat, c);
  if (upkeep) return upkeep;
  const onObject = objectCommand(combat, nav);
  if (onObject) return onObject;
  const cast = spellCommand(combat, c, nav);
  if (cast) return cast;
  const kite = archerRetreat(combat, nav, c);
  if (kite) return kite;
  return chooseCommand(combat, nav);
}

/**
 * What every scripted hero does before thinking about the enemy (shared by the naive and the expert policy): heal when
 * the next enemy round could kill, break free, the off-hand attack of two-weapon fighting, Action Surge, Cure Wounds.
 */
export function heroUpkeep(combat: CombatApi, c: Creature): Command | null {
  const threat = incomingMax(combat, c);
  const missing = c.maxHp - c.hp;
  // Heal when the next enemy round could plausibly kill us (or we are below half), and it is worth a bonus action.
  const needsHeal = missing >= 5 && (c.hp <= c.maxHp * 0.5 || c.hp <= threat * 0.85);
  const paladin = paladinUpkeep(combat, c, needsHeal);
  if (paladin) return paladin;
  if (needsHeal && combat.canUse('second_wind').ok) return { type: 'action', actionId: 'second_wind' };
  // Both are bonus actions: a potion that heals more goes first, the Word when the potions are gone.
  const word = c.actions.find((a) => a.id === 'spell_healing_word');
  const wordAvg = word?.heal ? averageDice(word.heal) : 0;
  const potion = c.actions.some((a) => a.id.startsWith('drink_') && a.heal && averageDice(a.heal) > wordAvg * 1.5 && missing >= averageDice(a.heal) * 0.6 && combat.canUse(a.id).ok);
  if (needsHeal && !potion && combat.canUse('spell_healing_word').ok && !(c.resources['_cleric'] && c.hp > c.maxHp * 0.3 && slotsLeft(c.resources) <= 1)) return { type: 'action', actionId: 'spell_healing_word', targetId: c.id };
  const cleric = clericCommand(combat, c);
  if (cleric) return cleric;
  // A healing potion (a bonus action): below half health or when the next round could kill. The potion that fills the gap best is
  // drunk (the strongest one when the gap is wide, the weakest that covers it when it is narrow), so a hero does not die with
  // good potions unused nor waste a strong one on a scratch.
  if (needsHeal && (c.hp <= c.maxHp * 0.5 || c.hp <= threat * 0.85)) {
    const drinks = c.actions
      .filter((a) => a.id.startsWith('drink_') && a.heal && combat.canUse(a.id).ok)
      .map((a) => ({ a, avg: averageDice(a.heal as string) }))
      .sort((x, y) => Math.min(y.avg, missing) - Math.min(x.avg, missing) || x.avg - y.avg);
    const pick = drinks[0];
    if (pick && missing >= pick.avg * 0.6) return { type: 'action', actionId: pick.a.id };
  }
  // Threat potions (Freedom, Protection, Dust of Appearance): used when the foe they answer is in the fight.
  const answer = threatUse(combat, c);
  if (answer) return answer;
  const call = summonUse(combat, c);
  if (call) return call;
  // Timed consumables (a potion of heroism, of flying...) are used for a boss fight: once, in its first rounds, as a bonus action.
  if (!combat.turn.bonusUsed && combat.round <= 2 && combat.creatures().some((o) => isAlive(o) && o.faction === 'enemy' && (MONSTERS.find((m) => m.id === o.defId)?.role === 'boss' || kitOf(o) !== undefined))) {
    // The boss's kit has a bane (src/rules/bossKits.ts): that potion first, whatever else the hero carries.
    const kitBoss = combat.creatures().find((o) => isAlive(o) && o.faction === 'enemy' && kitOf(o) !== undefined);
    const kit = kitBoss ? kitOf(kitBoss) : undefined;
    const banes = kit ? banesFor(kit, kitBoss?.defId) : [];
    const ready = (a: { id: string }): boolean => a.id.startsWith('use_') && !c.resources[`_used_${a.id.slice(4)}`] && combat.canUse(a.id).ok;
    const plain = (a: { id: string }): boolean => ready(a) && !THREAT_ITEMS.has(a.id.slice(4));
    const bane = kit ? c.actions.find((a) => ready(a) && banes.includes(a.id.slice(4))) : undefined;
    const use = bane ?? c.actions.find(plain);
    if (use) return { type: 'action', actionId: use.id };
  }
  // A restrained Cleric (weak Strength) keeps casting: a save cantrip is not hampered by the web, an escape attempt is mostly wasted.
  // A Warlock keeps blasting while restrained (disadvantage on the attack rolls) instead of spending its action on a Strength check it cannot win.
  const castsFree =
    (c.resources['_cleric'] !== undefined && combat.canUse('spell_sacred_flame').ok && combat.validTargets('spell_sacred_flame').length > 0) ||
    (c.defId === 'warlock' && combat.canUse('spell_eldritch_blast').ok && combat.validTargets('spell_eldritch_blast').length > 0);
  // A hero with more than one attack swings from inside the grip when it still hits often enough: an escape costs the whole action, and a Marilith grabs again.
  const swings = (c.resources['_attacks']?.current ?? 1) >= 2 && c.actions.some((a) => a.attack && a.cost === 'action' && a.id.startsWith('atk_') && combat.canUse(a.id).ok && combat.validTargets(a.id).some((id) => (combat.hitChance(a.id, id) ?? 0) >= 0.3));
  if (!castsFree && !swings && combat.canUse('break_free').ok) return { type: 'action', actionId: 'break_free' };
  // Two-weapon fighting: the off-hand attack follows a main-hand Light attack (a free action with Nick, else the bonus action).
  // The Scimitar of Speed's own Bonus Action attack (no main-hand attack needed) is made the same way.
  for (const off of c.actions.filter((a) => a.effects?.includes('offhand') || a.effects?.includes('bonusAttack'))) {
    if (!combat.canUse(off.id).ok) continue;
    const t = combat
      .validTargets(off.id)
      .map((id) => combat.creature(id) as Creature)
      .sort((x, y) => x.hp - y.hp)[0];
    if (t) return { type: 'action', actionId: off.id, targetId: t.id };
  }
  if (attacksLeft(combat) === 0 && combat.canUse('action_surge').ok) {
    const canHit = c.actions.some((a) => a.attack && combat.validTargets(a.id).length > 0);
    if (canHit && shouldSurge(combat, c)) return { type: 'action', actionId: 'action_surge' };
  }
  if (c.hp <= c.maxHp * 0.35 && combat.canUse('spell_cure_wounds').ok && !combat.turn.actionUsed && !c.actions.some((a) => a.id.startsWith('drink_') && combat.canUse(a.id).ok)) {
    return { type: 'action', actionId: 'spell_cure_wounds', targetId: c.id };
  }
  return null;
}

/** Potions that answer one kind of foe; the bot drinks them for that foe (threatUse), not in every boss fight. */
const FREEDOM_ITEMS = ['potion_of_freedom_of_movement', 'oil_of_slipperiness'];
const WARDING_ITEMS = ['potion_of_protection'];
const DUST_ITEMS = ['dust_of_appearance'];
const THREAT_ITEMS = new Set([...FREEDOM_ITEMS, ...WARDING_ITEMS, ...DUST_ITEMS]);
const WARDED_TYPES = ['aberration', 'celestial', 'elemental', 'fey', 'fiend', 'undead'];
const BINDING = ['paralyzed', 'restrained', 'grappled', 'slowed'];
const MIND = ['charmed', 'frightened'];

const appliesAny = (h: Creature, conditions: string[]): boolean =>
  h.actions.some((a) => (a.applies !== undefined && conditions.includes(a.applies.condition)) || (a.alsoApplies ?? []).some((e) => conditions.includes(e.condition)));

/**
 * Threat potions, a bonus action (the dust, an action) while the matching foe is in the fight: Freedom (Potion of Freedom of Movement, Oil of
 * Slipperiness) against a foe that paralyzes, restrains, grapples or slows; Protection (Potion of Protection from Evil and Good) against aberrations,
 * celestials, elementals, fey, fiends and undead that charm or frighten (or a boss of those types, or two of them); the Dust of
 * Appearance thrown at an invisible foe within 20 ft. Each is used once.
 */
export function threatUse(combat: CombatApi, c: Creature): Command | null {
  const foes = combat.creatures().filter((o) => isAlive(o) && o.faction === 'enemy');
  if (foes.length === 0) return null;
  const ready = (ids: string[]): string | undefined => ids.find((id) => c.actions.some((a) => a.id === `use_${id}`) && !c.resources[`_used_${id}`] && combat.canUse(`use_${id}`).ok);
  const typeOf = (o: Creature): string | undefined => MONSTERS.find((m) => m.id === o.defId)?.type;
  const free = ready(FREEDOM_ITEMS);
  if (free && !hasFlag(c, 'freedom') && foes.some((h) => appliesAny(h, BINDING))) return { type: 'action', actionId: `use_${free}` };
  const ward = ready(WARDING_ITEMS);
  if (ward && !WARDED_TYPES.some((t) => hasFlag(c, `ward_${t}`))) {
    const warded = foes.filter((h) => WARDED_TYPES.includes(typeOf(h) ?? ''));
    if (warded.some((h) => appliesAny(h, MIND) || MONSTERS.find((m) => m.id === h.defId)?.role === 'boss') || warded.length >= 2) return { type: 'action', actionId: `use_${ward}` };
  }
  const dust = ready(DUST_ITEMS);
  if (dust) {
    const hidden = foes.find((h) => (h.conditions.some((x) => x.condition === 'invisible') || hasFlag(h, 'unseen')) && Math.max(Math.abs(h.pos.x - c.pos.x), Math.abs(h.pos.y - c.pos.y)) <= 4);
    if (hidden) return { type: 'action', actionId: `use_${dust}`, point: { x: hidden.pos.x, y: hidden.pos.y } };
  }
  return null;
}

/**
 * Summon items (the Elemental Gem, Bag of Tricks, Figurines, Horn of Valhalla): used in a hard fight, in its first rounds, as the hero's action
 * (one a fight): a boss or elite (or a boss-kit foe) in it, or the hero outnumbered by three foes or more. The strongest ready one first.
 */
export function summonUse(combat: CombatApi, c: Creature): Command | null {
  if (combat.turn.actionUsed) return null;
  const foes = combat.creatures().filter((o) => isAlive(o) && o.faction === 'enemy');
  const allies = combat.creatures().filter((o) => isAlive(o) && o.faction !== 'enemy' && !hasFlag(o, 'summon'));
  const big = foes.some((o) => ['boss', 'elite'].includes(MONSTERS.find((m) => m.id === o.defId)?.role ?? '') || kitOf(o) !== undefined || o.resources['_boss'] !== undefined);
  // A fight going badly (the hero at half hit points or less against two foes or more, or a boss) is a reason at any round: a spirit that
  // takes the blows is worth more then than at the start.
  const losing = c.hp <= c.maxHp * 0.5 && (foes.length >= 2 || big);
  if (combat.round > 3 && !losing) return null;
  if (!big && !losing && foes.length < Math.max(3, allies.length + 2)) return null;
  const ready = c.actions.filter((a) => a.id.startsWith('summon_') && a.effects?.includes('summonItem') && combat.canUse(a.id).ok);
  // The once-a-floor items first (they come back); a gem or horn (used up) only when none is left.
  const pick = ready.find((a) => a.description.startsWith('Once a floor')) ?? ready[0];
  return pick ? { type: 'action', actionId: pick.id } : null;
}

/**
 * Paladin: Lay on Hands when hurt (the companion too when it is close to falling), Sacred Weapon and Holy Nimbus at the start of a
 * fight, Turn the Unholy against undead and fiends, Abjure Foes against a crowd. Null when the hero has none of it.
 */
function paladinUpkeep(combat: CombatApi, c: Creature, needsHeal: boolean): Command | null {
  if (!c.resources['layOnHands']) return null;
  const hostiles = combat.creatures().filter((o) => isAlive(o) && o.faction === 'enemy');
  if (hostiles.length === 0) return null;
  if (needsHeal && combat.canUse('lay_on_hands').ok) return { type: 'action', actionId: 'lay_on_hands' };
  const ally = combat.creatures().find((o) => o !== c && isAlive(o) && o.faction === 'player' && o.hp <= o.maxHp * 0.4);
  if (ally && combat.canUse('lay_on_hands_ally').ok && combat.validTargets('lay_on_hands_ally').includes(ally.id)) return { type: 'action', actionId: 'lay_on_hands_ally', targetId: ally.id };
  const boss = hostiles.some((h) => h.level >= 1 || MONSTERS.find((m) => m.id === h.defId)?.role === 'boss');
  // Turn the Unholy (HOUSE RULE): on the first turn against two or more undead or fiends in range (one is enough if it is an elite or a boss),
  // in preference to Sacred Weapon: the Channel Divinity use that is left is kept for it.
  const unholy = hostiles.filter((h) => ['undead', 'fiend'].includes(MONSTERS.find((m) => m.id === h.defId)?.type ?? '') && Math.max(Math.abs(h.pos.x - c.pos.x), Math.abs(h.pos.y - c.pos.y)) <= 6);
  const bigUnholy = unholy.some((h) => ['elite', 'boss'].includes(MONSTERS.find((m) => m.id === h.defId)?.role ?? ''));
  const unholyFight = unholy.length >= 2 || bigUnholy;
  if (combat.round <= 2 && unholyFight && !combat.turn.actionUsed && unholy.some((h) => !h.conditions.some((x) => x.condition === 'frightened' && x.sourceId === c.id) && (combat.hitChance('turn_the_unholy', h.id) ?? 0.5) >= 0.45) && combat.canUse('turn_the_unholy').ok) {
    return { type: 'action', actionId: 'turn_the_unholy' };
  }
  const sacredSpare = !unholyFight || (c.resources['channelDivinity']?.current ?? 0) >= 2;
  if (sacredSpare && combat.round <= 2 && (boss || hostiles.length >= 2) && !c.resources['_sacredWeapon'] && combat.canUse('sacred_weapon').ok) return { type: 'action', actionId: 'sacred_weapon' };
  if (combat.round <= 2 && (boss || hostiles.length >= 3) && combat.canUse('holy_nimbus').ok) return { type: 'action', actionId: 'holy_nimbus' };
  const crowd = hostiles.filter((h) => Math.max(Math.abs(h.pos.x - c.pos.x), Math.abs(h.pos.y - c.pos.y)) <= 12).length;
  if (crowd >= 3 && !combat.turn.actionUsed && (c.resources['channelDivinity']?.current ?? 0) >= 2 && combat.canUse('abjure_foes').ok) return { type: 'action', actionId: 'abjure_foes' };
  return null;
}

/**
 * Action Surge is kept for when it matters (HOUSE RULE for the scripted hero; a hero with a single attack per
 * action surges as soon as it can, as it always did): against a boss, in a crowd of three or more, when it can
 * finish an enemy, or when the hero is hurt.
 */
function shouldSurge(combat: CombatApi, c: Creature): boolean {
  const attacks = c.resources['_attacks']?.current ?? 1;
  if (attacks <= 1) return true;
  const hostiles = combat.creatures().filter((o) => !o.dead && o.hp > 0 && o.faction === 'enemy');
  if (hostiles.length === 0) return false;
  let perAttack = 0;
  for (const a of c.actions) {
    if (!a.attack || !(a.id.startsWith('atk_') || a.id.startsWith('throw_'))) continue;
    for (const id of combat.validTargets(a.id)) {
      const t = combat.creature(id) as Creature;
      perAttack = Math.max(perAttack, damageAgainst(a, t) * (combat.hitChance(a.id, id) ?? 0.5));
    }
  }
  const round = attacks * perAttack;
  const boss = hostiles.some((h) => MONSTERS.find((m) => m.id === h.defId)?.role === 'boss');
  const finish = hostiles.some((h) => h.hp <= round * 1.15);
  return boss || finish || hostiles.length >= 3 || c.hp <= c.maxHp * 0.5;
}

/**
 * A bonus (0 or 15) for standing where a living ally (the companion) lies between the cell and the nearest enemy and is
 * within 3 cells of it: the hero behind a companion that guards the gap.
 */
export function companionShield(combat: CombatApi, c: Creature, cell: { x: number; y: number }): number {
  const d = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const foes = combat.creatures().filter((o) => !o.dead && o.hp > 0 && o.faction === 'enemy');
  if (foes.length === 0) return 0;
  const foe = foes.reduce((b, o) => (d(o.pos, cell) < d(b.pos, cell) ? o : b), foes[0] as Creature);
  const ok = combat.creatures().some((o) => o !== c && !o.dead && o.hp > 0 && o.faction === 'ally' && d(o.pos, cell) <= 3 && d(o.pos, foe.pos) < d(cell, foe.pos));
  return ok ? 15 : 0;
}

/**
 * Archers shoot, then use the rest of their movement to back away from
 * enemies that are not yet adjacent (so no opportunity attack is provoked).
 */
export function archerRetreat(combat: CombatApi, nav: NavGrid, c: Creature): Command | null {
  if ((globalThis as { __NOKITE?: boolean }).__NOKITE) return null;
  const turn = combat.turn;
  if (!turn.actionUsed || turn.movementLeft <= 0 || attacksLeft(combat) > 0) return null;
  // A Warlock kites with Eldritch Blast as a bow hero does with its bow.
  const main = c.actions.find((a) => a.id.startsWith('atk_') && a.targeting.kind === 'creature' && !a.targeting.melee) ?? (c.defId === 'warlock' ? c.actions.find((a) => a.id === 'spell_eldritch_blast') : undefined);
  if (!main) return null;
  const hostiles = combat.creatures().filter((o) => !o.dead && o.hp > 0 && o.faction === 'enemy');
  if (hostiles.length === 0) return null;
  const minDist = (p: { x: number; y: number }): number => Math.min(...hostiles.map((h) => Math.max(Math.abs(p.x - h.pos.x), Math.abs(p.y - h.pos.y))));
  const here = minDist(c.pos);
  if (here <= 1) return null;
  let best: { pos: { x: number; y: number }; score: number } | undefined;
  for (const cell of combat.reachable()) {
    const d = minDist(cell.pos);
    if (d <= here) continue;
    const los = hostiles.some((h) => nav.hasLineOfSight(cell.pos, h.pos)) ? 100 : 0;
    const score = los + d * 10 - cell.cost + companionShield(combat, c, cell.pos);
    if (!best || score > best.score) best = { pos: cell.pos, score };
  }
  if (!best) return null;
  const occupied = (p: { x: number; y: number }): boolean => combat.creatures().some((o) => !o.dead && o.hp > 0 && o !== c && o.pos.x === p.x && o.pos.y === p.y);
  const path = nav.findPath(c.pos, best.pos, { blocked: occupied, maxCost: turn.movementLeft });
  return path && path.length > 0 ? { type: 'move', path } : null;
}

export function defaultArena(): NavGrid {
  return createOpenRoomNav(16, 12);
}

/** Run one fight to the end and return the outcome with its full event list. */
export function simulateOne(pc: PlayerCharacter, monsterDefs: MonsterDef[], seed: number, opts: SimOptions = {}): SingleFight {
  const nav = opts.nav ?? defaultArena();
  const rng = new Rng(seed);
  const dist = opts.startDistance ?? 6;
  const maxRounds = opts.maxRounds ?? 50;
  const policy = opts.policy ?? playerPolicy;
  const midY = Math.floor(nav.height / 2);
  const hero = toCreature(pc, { x: 2, y: midY });
  const foes = monsterDefs.map((d, i) => {
    const row = midY + (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2);
    return instantiateMonster(d, `m_${i}`, { x: Math.min(nav.width - 2, 2 + dist), y: row });
  });
  const combat = createCombat([hero, ...foes], nav, rng, { intimidationDc: perksOf(pc).intimidationDc, ...(opts.depth !== undefined ? { depth: opts.depth } : {}) });
  const events: GameEvent[] = [...combat.begin()];
  let timedOut = false;
  while (!combat.isOver) {
    if (combat.round > maxRounds) {
      timedOut = true;
      break;
    }
    const active = combat.creature(combat.activeId) as Creature;
    if (active.id === 'player') events.push(...runTurnWith(combat, (cb) => policy(cb, nav)));
    else events.push(...runAiTurn(combat, nav));
  }
  const won = combat.winner === 'player' && !timedOut;
  return { won, rounds: combat.round, hpLeft: won ? hero.hp : 0, maxHp: hero.maxHp, timedOut, events };
}

/** Run many seeded fights of `pc` against `monsterDefs` (one instance of each entry) and summarize. */
export function simulateFight(pc: PlayerCharacter, monsterDefs: MonsterDef[], opts: SimOptions = {}): SimResult {
  const n = opts.fights ?? 200;
  const seed = opts.seed ?? 1;
  let wins = 0;
  let rounds = 0;
  let hp = 0;
  let frac = 0;
  let fracWin = 0;
  let timeouts = 0;
  for (let i = 0; i < n; i++) {
    const r = simulateOne(pc, monsterDefs, seed + i, opts);
    rounds += r.rounds;
    hp += r.hpLeft;
    frac += r.hpLeft / r.maxHp;
    if (r.won) {
      wins++;
      fracWin += r.hpLeft / r.maxHp;
    }
    if (r.timedOut) timeouts++;
  }
  return {
    fights: n,
    wins,
    winRate: wins / n,
    avgRounds: rounds / n,
    avgHpRemaining: hp / n,
    avgHpFraction: frac / n,
    avgHpFractionOnWin: wins > 0 ? fracWin / wins : 0,
    timeouts,
  };
}

/** Worst-case damage the nearby enemies could deal to `c` on their next turns (no crits doubled). */
function incomingMax(combat: CombatApi, c: Creature): number {
  let total = 0;
  for (const h of combat.creatures()) {
    if (h.dead || h.hp <= 0 || h.faction !== 'enemy') continue;
    const d = Math.max(Math.abs(h.pos.x - c.pos.x), Math.abs(h.pos.y - c.pos.y));
    let best = 0;
    for (const a of h.actions) {
      if (a.cost !== 'action' || !a.damage) {
        if (!a.multiattack) continue;
      }
      let dmg = (a.damage ?? []).reduce((s, p) => s + maxDice(p.dice), 0);
      if (a.multiattack) dmg = a.multiattack.reduce((s, id) => s + (h.actions.find((x) => x.id === id)?.damage ?? []).reduce((t, p) => t + maxDice(p.dice), 0), 0);
      const t = a.targeting;
      const reach = t.kind === 'creature' ? (t.melee ? t.range : (t.longRange ?? t.range)) : t.kind === 'point' ? t.range : 0;
      if (d <= h.speed + reach) best = Math.max(best, dmg);
    }
    total += best;
  }
  return total;
}

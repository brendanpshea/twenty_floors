import type { ActionDef, CombatApi, Command, Creature, GridPos, NavGrid } from '../core/types';
import { isArcher } from './archer';
import { MONSTERS } from '../data/monsters';
import { damageAgainst } from './ai';
import { averageDice } from './dice';
import { concentratingOn, fxVal, isSpellAction } from './spells';
import { powerWordCommand, summonSpellCommand } from './castPolicy';
import { warlockCommand } from './warlockPolicy';
import { slotsLeft } from './slots';
import { areAllies, areHostile, chebyshev, hasFlag, isAlive } from './util';

/**
 * The scripted hero's use of spells (Magic Initiate): ranged cantrips while closing or when they beat the
 * weapon, True Strike when it beats the normal attack, and the once-per-long-rest level 1 spell where it
 * matters (a boss or a group, a wounded enemy, a hurt hero). Returns null to let the weapon logic act.
 * Used by `playerPolicy` (sim.ts); the generic AI never casts.
 */

const BUFF_ROUND_LIMIT = 2;

function avg(a: ActionDef): number {
  return (a.damage ?? []).reduce((s, p) => s + averageDice(p.dice), 0);
}

/** Expected damage of an action on a target: attacks by hit chance, saves by fail chance (plus half on a success). */
function expected(combat: CombatApi, a: ActionDef, t: Creature): number {
  const id = a.id;
  if (a.effects?.includes('magicMissile')) return 3 * damageAgainst(a, t);
  const chance = combat.hitChance(id, t.id);
  let v = damageAgainst(a, t);
  if (a.effects?.includes('chromaticOrbChoice')) v = 13.5;
  if (a.attack) v *= chance ?? 0.5;
  else if (a.save) v *= (chance ?? 0.5) + (a.save.halfOnSave ? (1 - (chance ?? 0.5)) * 0.5 : 0);
  if (a.effects?.includes('iceKnifeBurst')) v += 7 * 0.5;
  if (a.effects?.includes('guidingBoltAdvantage')) v += 3;
  if (a.applies) v += 2 * (chance ?? 1);
  return v;
}

function cmd(a: ActionDef, extra: { targetId?: string; point?: GridPos } = {}): Command {
  const c: Command = { type: 'action', actionId: a.id };
  if (extra.targetId !== undefined) c.targetId = extra.targetId;
  if (extra.point !== undefined) c.point = extra.point;
  return c;
}

const isWeapon = (a: ActionDef): boolean => !!a.attack && !isSpellAction(a) && a.cost === 'action' && !a.effects?.includes('offhand');

/** True when a friendly creature other than the caster (the companion) stands in the area. */
function friendInside(combat: CombatApi, caster: Creature, cells: GridPos[]): boolean {
  return combat.creatures().some((o) => o !== caster && isAlive(o) && areAllies(caster, o) && cells.some((q) => q.x === o.pos.x && q.y === o.pos.y));
}

/**
 * Spells granted by items (wands, staffs): charges are spent more freely than once-per-rest spells. Area spells when two or more
 * enemies are caught and no ally is; single-target attack spells when they beat the weapon (a one-charge item is kept for a boss, a
 * group or a hurt hero); a healing staff like a potion when hurt; control (web, hold) on the boss. Null lets the weapon logic act.
 */
function itemSpellCommand(combat: CombatApi, c: Creature): Command | null {
  const spells = c.actions.filter((a) => a.id.startsWith('itemspell_') && a.cost === 'action' && combat.canUse(a.id).ok);
  if (spells.length === 0 || combat.turn.actionUsed) return null;
  const hostiles = combat.creatures().filter((o) => isAlive(o) && areHostile(c, o));
  if (hostiles.length === 0) return null;
  // The chanter of a ritual and the runner of an alarm (src/rules/objectives.ts) are worth a control spell like a boss.
  const priority = combat.objective?.priorityIds ?? [];
  const bosses = hostiles.filter((h) => h.level >= 1 || MONSTERS.find((m) => m.id === h.defId)?.role === 'boss' || priority.includes(h.id));
  const important = hostiles.length >= 2 || bosses.length > 0;
  const hurt = c.hp <= c.maxHp * 0.5;
  // Weapon baseline: the best attack available this turn.
  let baseline = 0;
  for (const w of c.actions.filter(isWeapon)) {
    if (!combat.canUse(w.id).ok) continue;
    for (const id of combat.validTargets(w.id)) baseline = Math.max(baseline, expected(combat, w, combat.creature(id) as Creature));
  }
  // A caster's cantrip is its weapon (every beam of an Eldritch Blast): a wand must beat that too.
  for (const w of c.actions) {
    if (!isSpellAction(w) || w.uses || w.slot || w.cost !== 'action' || w.id.startsWith('itemspell_') || !(w.attack || w.save) || w.targeting.kind !== 'creature' || !combat.canUse(w.id).ok) continue;
    const beams = parseInt(fxVal(w, 'beams') ?? '1', 10);
    for (const id of combat.validTargets(w.id)) baseline = Math.max(baseline, beams * expected(combat, w, combat.creature(id) as Creature));
  }
  // An item's control spell never replaces a concentration worth keeping (a called spirit, a conjuration).
  const held = concentratingOn(c);
  const holding = held !== null && !/mark|hex/i.test(held);
  type Pick = { a: ActionDef; t?: Creature; point?: GridPos; score: number };
  let best: Pick | undefined;
  const consider = (p: Pick): void => {
    if (!best || p.score > best.score) best = p;
  };
  for (const a of spells) {
    const left = c.resources[a.uses?.resource ?? '']?.current ?? 0;
    // A wand's upcast (extra charges for a level, `..._x1`): only against a boss or when hurt, and only with the charges to spare.
    if (/_x\d$/.test(a.id) && !(bosses.length > 0 || hurt)) continue;
    const plenty = left >= 2;
    const fx = a.effects ?? [];
    if (a.heal) {
      const missing = c.maxHp - c.hp;
      if (hurt && missing >= averageDice(a.heal) * 0.7 && (a.targeting.kind === 'self' || a.targeting.kind === 'point' || a.targeting.kind === 'creature')) {
        consider({ a, ...(a.targeting.kind === 'creature' ? { t: c } : {}), score: 1000 + missing });
      }
      continue;
    }
    const control = a.applies !== undefined || fx.includes('web') || a.id.endsWith('_web') || a.id.endsWith('_hold_person') || a.id.endsWith('_wall_of_fire');
    if (control && !a.damage && holding) continue;
    if (a.targeting.kind === 'point') {
      const range0 = a.targeting.range === 0;
      const centers: GridPos[] = range0 && a.targeting.area.shape === 'sphere' ? [c.pos] : hostiles.map((h) => h.pos);
      for (const p of centers) {
        if (!range0 && chebyshev(c.pos, p) > a.targeting.range) continue;
        const cells = combat.areaCells(a.id, p);
        if (friendInside(combat, c, cells) || cells.some((q) => q.x === c.pos.x && q.y === c.pos.y)) continue;
        const inside = hostiles.filter((h) => cells.some((q) => q.x === h.pos.x && q.y === h.pos.y));
        if (control && !a.damage) {
          const hasBoss = inside.some((h) => bosses.includes(h));
          if (hasBoss && combat.round <= 3) consider({ a, point: p, score: 50 + inside.length });
          continue;
        }
        if (inside.length < 2 && !(bosses.length > 0 && inside.length === 1 && (plenty || hurt))) continue;
        const score = inside.reduce((s, h) => s + expected(combat, a, h), 0);
        if (score > baseline * 1.1) consider({ a, point: p, score });
      }
    } else if (a.targeting.kind === 'creature' && !a.targeting.friendly) {
      for (const id of combat.validTargets(a.id)) {
        const t = combat.creature(id) as Creature;
        if (control && !a.damage) {
          if (bosses.includes(t) && combat.round <= 3 && (combat.hitChance(a.id, id) ?? 0) >= 0.4) consider({ a, t, score: 50 });
          continue;
        }
        if (!a.attack && !a.save && !fx.includes('magicMissile')) continue;
        const score = expected(combat, a, t) + (bosses.includes(t) ? 3 : 0);
        if (!plenty && !(important || hurt)) continue;
        if (score > baseline * 1.1) consider({ a, t, score });
      }
    }
  }
  if (!best) return null;
  const pick = best as Pick;
  if (pick.t) return cmd(pick.a, { targetId: pick.t.id });
  if (pick.point) return cmd(pick.a, { point: pick.point });
  return cmd(pick.a);
}

const roleOfDef = (h: Creature): string | undefined => MONSTERS.find((m) => m.id === h.defId)?.role;

/** Hard fight: a boss or elite, a leveled monster, or three or more enemies. */
export function isHardFight(hostiles: Creature[]): boolean {
  return hostiles.length >= 3 || hostiles.some((h) => h.level >= 1 || roleOfDef(h) === 'boss' || roleOfDef(h) === 'elite');
}

/** A fight worth a big concentration spell: two or more enemies, or a boss or elite. */
export function isWorthConjuring(hostiles: Creature[]): boolean {
  return hostiles.length >= 2 || hostiles.some((h) => h.level >= 1 || roleOfDef(h) === 'boss' || roleOfDef(h) === 'elite');
}

/** A boss, an elite or a leveled monster, or a lone enemy with a lot of hit points: one creature worth locking down. */
export function isBigTarget(hostiles: Creature[]): boolean {
  return hostiles.some((h) => h.level >= 1 || roleOfDef(h) === 'boss' || roleOfDef(h) === 'elite') || (hostiles.length === 1 && (hostiles[0] as Creature).maxHp >= 80);
}

/**
 * Where a conjured pack or spirit goes (shared by the bot's in-fight cast and the precast of src/rules/prepare.ts): an open cell in
 * range and in line of sight of the caster, as close to the enemy as the spell reaches (an enemy beyond the range: the farthest cell
 * toward it). Conjure Elemental: next to the most dangerous enemy (boss, elite, level, then hit points). Conjure Animals: the cell
 * with the most enemies within 2 cells, then the nearest to the caster. Undefined for any other spell or when nothing is legal.
 */
export function conjurePoint(combat: CombatApi, c: Creature, a: ActionDef, hostiles: Creature[], nav?: NavGrid): GridPos | undefined {
  const occupied = (p: GridPos): boolean => combat.creatures().some((o) => isAlive(o) && o.pos.x === p.x && o.pos.y === p.y);
  const open = (p: GridPos): boolean => !occupied(p) && (nav ? nav.inBounds(p) && nav.isWalkable(p) : true);
  const range = a.targeting.kind === 'point' ? a.targeting.range : 12;
  const beside = (f: Creature): GridPos | undefined => {
    let best: GridPos | undefined;
    for (let dx = -range; dx <= range; dx++) {
      for (let dy = -range; dy <= range; dy++) {
        const p = { x: c.pos.x + dx, y: c.pos.y + dy };
        if (!open(p) || (nav && Math.max(Math.abs(dx), Math.abs(dy)) > 1 && !nav.hasLineOfSight(c.pos, p))) continue;
        if (!best || chebyshev(p, f.pos) < chebyshev(best, f.pos) || (chebyshev(p, f.pos) === chebyshev(best, f.pos) && chebyshev(p, c.pos) < chebyshev(best, c.pos))) best = p;
      }
    }
    return best;
  };
  if (a.effects?.includes('conjureElemental')) {
    const rank = (h: Creature): number => (roleOfDef(h) === 'boss' ? 1000 : roleOfDef(h) === 'elite' ? 400 : 0) + h.level * 100 + h.maxHp / 10;
    for (const f of [...hostiles].sort((x, y) => rank(y) - rank(x))) {
      const p = beside(f);
      if (p) return p;
    }
    return undefined;
  }
  if (!a.effects?.includes('conjureAnimals')) return undefined;
  let best: { p: GridPos; n: number; d: number } | undefined;
  for (const f of hostiles) {
    const p = beside(f);
    if (!p) continue;
    const n = hostiles.filter((o) => chebyshev(o.pos, p) <= 2).length;
    const d = chebyshev(c.pos, p);
    if (!best || n > best.n || (n === best.n && d < best.d)) best = { p, n, d };
  }
  return best?.p;
}

/**
 * The Ranger's conjurations (the user: "upper level rangers should basically always cast this"): on its first normal turn of a fight
 * that is not trivial (never the free Ambush turn, which is for shooting), one concentration spell before attacking:
 *  1. Conjure Elemental (5th-level slot) against a boss, an elite or one big enemy: it locks that creature down.
 *  2. Conjure Woodland Beings (4th) against a group when the Ranger fights close (a bow Ranger never casts it: the ring is round the caster).
 *  3. Conjure Animals (3rd), placed on the largest group of enemies.
 * Never over another concentration; Hunter's Mark follows from the rider's own policy, which stands aside while one of these is up and
 * is used as before when no slot is left for them.
 */
function rangerConjureCommand(combat: CombatApi, c: Creature, hostiles: Creature[], nav?: NavGrid): Command | null {
  // A Hunter's Mark cast on the ambush turn's first hit does not stand in the way: the conjuration replaces it.
  const held = concentratingOn(c);
  if (combat.ambushTurn || combat.round > 2 || combat.turn.actionUsed || (held !== null && !/mark/i.test(held)) || !isWorthConjuring(hostiles)) return null;
  const get = (id: string): ActionDef | undefined => {
    const a = c.actions.find((x) => x.id === `spell_${id}`);
    return a && combat.canUse(a.id).ok ? a : undefined;
  };
  const elemental = get('conjure_elemental');
  if (elemental && isBigTarget(hostiles)) {
    const p = conjurePoint(combat, c, elemental, hostiles, nav);
    if (p) return cmd(elemental, { point: p });
  }
  const beings = get('conjure_woodland_beings');
  const bowHero = isArcher(c);
  if (beings && !bowHero) return cmd(beings);
  const pack = get('conjure_animals');
  if (!pack) return null;
  const spot = conjurePoint(combat, c, pack, hostiles, nav);
  return spot ? cmd(pack, { point: spot }) : null;
}

/**
 * Buffs at the start of a hard fight (rounds 1 and 2, before the enemy is on top of the hero): the best concentration buff the hero has
 * (Haste, Greater Invisibility or Stoneskin; Aura of Life only against necrotic damage) when it is not concentrating on anything, and
 * the ones that need none (Barkskin, Mirror Image, Fire Shield, Aid). A concentration is never replaced. Null when nothing applies.
 */
function preBuffCommand(combat: CombatApi, c: Creature, hostiles: Creature[], nav?: NavGrid): Command | null {
  const rangerSpell = rangerConjureCommand(combat, c, hostiles, nav);
  if (rangerSpell) return rangerSpell;
  const word = powerWordCommand(combat, c, hostiles);
  if (word) return word;
  if (combat.round > 2 || !isHardFight(hostiles)) return null;
  const turn = combat.turn;
  const concentrating = concentratingOn(c) !== null;
  const get = (id: string): ActionDef | undefined => {
    const a = c.actions.find((x) => x.id === `spell_${id}`);
    if (!a || !combat.canUse(a.id).ok) return undefined;
    if (a.cost === 'action' && turn.actionUsed) return undefined;
    if (a.cost === 'bonus' && turn.bonusUsed) return undefined;
    return a;
  };
  const self = (a: ActionDef): Command => cmd(a, a.targeting.kind === 'creature' ? { targetId: c.id } : {});
  const necrotic = hostiles.some((h) => h.actions.some((x) => (x.damage ?? []).some((d) => d.type === 'necrotic')));
  if (!concentrating) {
    // Haste, Greater Invisibility and Stoneskin first; the summon spells (Call ... Spirit) when none of them can be cast (measured: a Wizard Knight
    // that gives its whole Attack action to a spirit before Haste loses 18 points of win rate, docs/SUMMON_SPELLS.md).
    for (const id of ['haste', 'greater_invisibility', 'stoneskin']) {
      const a = get(id);
      if (a) return self(a);
    }
    const life = necrotic ? get('aura_of_life') : undefined;
    if (life) return self(life);
    const spirit = summonSpellCommand(combat, c, hostiles);
    if (spirit) return spirit;
  }
  const barkskin = c.ac < 17 ? get('barkskin') : undefined;
  if (barkskin) return self(barkskin);
  const mirror = (c.resources['_mirror']?.current ?? 0) <= 0 ? get('mirror_image') : undefined;
  if (mirror) return self(mirror);
  const shield = c.resources['_retaliate'] === undefined ? get('fire_shield') : undefined;
  if (shield) return self(shield);
  // Aid raises hit points for the fight; only with a slot to spare.
  const aid = c.resources['_aid'] === undefined && slotsLeft(c.resources) >= 2 ? get('aid') : undefined;
  if (aid) return self(aid);
  return null;
}

/**
 * The Ranger's bonus actions in a hard fight: Nature's Veil (Invisible) when a foe can strike it, else Tireless while it has no temporary hit
 * points. The first round's bonus action is Hunter's Mark's.
 */
function rangerBonusCommand(combat: CombatApi, c: Creature): Command | null {
  if (c.defId !== 'ranger' || combat.ambushTurn || combat.round < 2 || combat.turn.bonusUsed) return null;
  if (!isHardFight(combat.creatures().filter((o) => isAlive(o) && areHostile(c, o)))) return null;
  if (!hasFlag(c, 'unseen') && combat.canUse('nature_veil').ok) return { type: 'action', actionId: 'nature_veil' };
  if (c.tempHp <= 0 && c.hp < c.maxHp * 0.85 && combat.canUse('tireless').ok) return { type: 'action', actionId: 'tireless' };
  return null;
}

export function spellCommand(combat: CombatApi, c: Creature, nav?: NavGrid): Command | null {
  const stalk = rangerBonusCommand(combat, c);
  if (stalk) return stalk;
  const viaItem = itemSpellCommand(combat, c);
  if (viaItem) return viaItem;
  // The Warlock has its own few Pact slots to plan (src/rules/warlockPolicy.ts).
  if (c.defId === 'warlock') return warlockCommand(combat, c, nav);
  const spells = c.actions.filter((a) => isSpellAction(a) && !a.id.startsWith('itemspell_'));
  if (spells.length === 0) return null;
  const turn = combat.turn;
  const hostiles = combat.creatures().filter((o) => isAlive(o) && areHostile(c, o));
  if (hostiles.length === 0) return null;
  const adjacent = hostiles.some((h) => chebyshev(c.pos, h.pos) <= 1);
  const nearest = Math.min(...hostiles.map((h) => chebyshev(c.pos, h.pos)));
  const important = hostiles.length >= 2 || hostiles.some((h) => h.level >= 1);
  const concentrating = concentratingOn(c) !== null;
  const usable = (a: ActionDef): boolean => combat.canUse(a.id).ok;
  const find = (id: string): ActionDef | undefined => {
    const a = spells.find((x) => x.id === `spell_${id}`);
    return a && usable(a) ? a : undefined;
  };
  const hurt = c.hp <= c.maxHp * 0.5;
  const knight = c.resources['_battleMagic'] !== undefined;
  // The free Ambush turn is for shooting: no buffs or conjurations then (they are cast on the first normal turn).
  const ambush = combat.ambushTurn;
  const pre = ambush ? null : preBuffCommand(combat, c, hostiles, nav);
  if (pre) return pre;
  // Lesser Restoration (bonus action) on a condition it ends.
  const restore = find('lesser_restoration');
  if (restore && !turn.bonusUsed && c.conditions.some((x) => ['blinded', 'paralyzed', 'poisoned'].includes(x.condition))) return cmd(restore, { targetId: c.id });
  const attackCount = c.resources['_attacks']?.current ?? 1;

  // Bonus-action spells ride along with the action.
  if (!ambush && !turn.bonusUsed && !concentrating && important && combat.round <= BUFF_ROUND_LIMIT) {
    const sof = find('shield_of_faith');
    if (sof) return cmd(sof, { targetId: c.id });
  }
  if (turn.actionUsed) return null;

  // Weapon baseline: the best weapon attack this turn (including the off-hand attack that follows a Light main-hand attack).
  const weapons = c.actions.filter(isWeapon);
  const offhand = c.actions.find((a) => a.effects?.includes('offhand'));
  let baseline = 0;
  let weaponNow = false;
  for (const w of weapons) {
    if (!usable(w)) continue;
    for (const id of combat.validTargets(w.id)) {
      const t = combat.creature(id);
      if (!t) continue;
      weaponNow = true;
      let v = expected(combat, w, t);
      if (offhand && w.effects?.includes('lightAttack')) v += expected(combat, offhand, t);
      baseline = Math.max(baseline, v);
    }
  }
  const melee = weapons.find((w) => w.targeting.kind === 'creature' && w.targeting.melee);
  const meleeAvg = melee ? avg(melee) + (offhand ? avg(offhand) : 0) : 0;
  const canClose = !!melee && nearest - 1 <= turn.movementLeft;
  if (!weaponNow) baseline = canClose ? meleeAvg * 0.6 : 0;

  // Free-action opening: a turn spent walking anyway.
  const freeTurn = !weaponNow && !canClose;

  type Pick = { a: ActionDef; t?: Creature; point?: GridPos; score: number };
  let best: Pick | undefined;
  const consider = (p: Pick): void => {
    if (!best || p.score > best.score) best = p;
  };

  for (const a of spells) {
    if (!usable(a) || a.cost !== 'action') continue;
    const id = a.id.slice('spell_'.length);
    const lvl1 = a.uses !== undefined || a.slot !== undefined;
    // Wizard Knight: a Battle Magic spell takes the place of one or two attacks, any other spell of the whole Attack action.
    const lost = knight ? (a.effects?.includes('battleMagic') ? 1 : a.effects?.includes('battleMagic2') ? Math.min(2, attackCount) : attackCount) : 1;
    const fx = a.effects ?? [];
    // The conjurations are cast by rangerConjureCommand only (never as a plain damage spell: that would break the concentration it holds).
    if (fx.some((e) => e.startsWith('conjure'))) continue;
    if (a.targeting.kind === 'creature' && !a.targeting.friendly && (a.attack || a.save || fx.includes('magicMissile'))) {
      const targets = combat.validTargets(a.id).map((x) => combat.creature(x) as Creature);
      for (const t of targets) {
        if (fx.includes('bane') || fx.includes('command')) continue;
        let score = expected(combat, a, t);
        if (!lvl1) {
          // At-will cantrip or True Strike: use it when it beats the weapon, or while closing.
          if (freeTurn || score > baseline * lost * 1.1) consider({ a, t, score: score + (score >= t.hp ? 5 : 0) });
          continue;
        }
        // Once per long rest: keep it for a boss, a group, or a hurt hero.
        if (!(important || hurt)) continue;
        if (fx.includes('magicMissile')) {
          const finishing = t.hp <= 10.5;
          const armored = t.ac >= 17;
          if (!(finishing || armored || freeTurn)) continue;
          score += finishing ? 6 : 2;
        } else {
          if (combat.round > 3 && !hurt) continue;
          score += t.level >= 1 ? 4 : 0;
        }
        if (score > baseline * lost * 1.15) consider({ a, t, score });
      }
    } else if (a.targeting.kind === 'point' && a.damage && lvl1) {
      if (!important) continue;
      const area = a.targeting.area;
      const range0 = a.targeting.range === 0;
      const centers: GridPos[] = range0 && area.shape === 'sphere' ? [c.pos] : hostiles.map((h) => h.pos);
      for (const p of centers) {
        if (!range0 && chebyshev(c.pos, p) > a.targeting.range) continue;
        const cells = combat.areaCells(a.id, p);
        if (friendInside(combat, c, cells)) continue;
        const inside = hostiles.filter((h) => cells.some((q) => q.x === h.pos.x && q.y === h.pos.y));
        // A level 3 or higher slot goes on a group of three or more (two when a boss is among them).
        // A Cleric with slots to spare burns a lone big foe too: nothing else it has uses them.
        const lone = c.resources['_cleric'] !== undefined && slotsLeft(c.resources) >= 5 && inside.some((h) => h.resources['_boss'] !== undefined || roleOfDef(h) === 'elite');
        const need = lone ? 1 : a.slot && a.slot.level >= 3 && !inside.some((h) => h.level >= 1) ? 3 : 2;
        if (inside.length < need) continue;
        const score = inside.reduce((s, h) => s + expected(combat, a, h), 0);
        if (score > baseline * lost * 1.1) consider({ a, point: p, score });
      }
    } else if (id === 'sleep') {
      if (!important || concentrating) continue;
      const area = a.targeting.kind === 'point' ? a.targeting : undefined;
      if (!area) continue;
      for (const h of hostiles) {
        if (chebyshev(c.pos, h.pos) > area.range) continue;
        const cells = combat.areaCells(a.id, h.pos);
        if (cells.some((q) => q.x === c.pos.x && q.y === c.pos.y) || friendInside(combat, c, cells)) continue;
        const inside = hostiles.filter((o) => cells.some((q) => q.x === o.pos.x && q.y === o.pos.y));
        if (inside.length < 2) continue;
        const score = inside.reduce((s, o) => s + (combat.hitChance(a.id, o.id) ?? 0.5) * 8, 0);
        if (score > baseline) consider({ a, point: h.pos, score });
      }
    } else if (id === 'bless') {
      if (important && !concentrating && combat.round <= BUFF_ROUND_LIMIT && (freeTurn || !adjacent)) consider({ a, t: c, score: Infinity });
    } else if (id === 'bane') {
      const strongest = [...hostiles].sort((x, y) => y.level - x.level || y.hp - x.hp)[0];
      if (!important || concentrating || !strongest || combat.round > BUFF_ROUND_LIMIT) continue;
      if (combat.validTargets(a.id).includes(strongest.id) && (combat.hitChance(a.id, strongest.id) ?? 0) >= 0.4 && (freeTurn || !adjacent)) {
        consider({ a, t: strongest, score: Infinity });
      }
    } else if (id === 'command') {
      const boss = [...hostiles].filter((h) => h.level >= 1 && chebyshev(c.pos, h.pos) <= 1).sort((x, y) => y.level - x.level)[0];
      if (boss && combat.validTargets(a.id).includes(boss.id) && (combat.hitChance(a.id, boss.id) ?? 0) >= 0.5) consider({ a, t: boss, score: Infinity });
    } else if (id === 'false_life') {
      if (important && freeTurn && combat.round <= BUFF_ROUND_LIMIT) consider({ a, t: c, score: Infinity });
    }
  }
  if (!best) return null;
  const pick = best as Pick;
  if (pick.t) return cmd(pick.a, { targetId: pick.t.id });
  if (pick.point) return cmd(pick.a, { point: pick.point });
  return cmd(pick.a);
}

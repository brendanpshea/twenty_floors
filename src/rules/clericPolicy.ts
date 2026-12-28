import type { ActionDef, CombatApi, Command, Creature, GridPos } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { concentratingOn } from './spells';
import { isHardFight } from './spellPolicy';
import { slotsLeft } from './slots';
import { isSummon } from './summon';
import { formOpener } from './formPolicy';
import { CONTROL_TUNING, controlCommand } from './controlPolicy';
import { areAllies, areHostile, chebyshev, hasFlag, isAlive } from './util';

/**
 * The scripted Cleric (src/data/cleric.ts), called from `heroUpkeep` (sim.ts) so the naive and the expert bot both play it. It handles what
 * is peculiar to the class and leaves damage spells and the weapon to the shared spell logic (spellPolicy.ts):
 *  - Healing Word (a bonus action) on the companion when it is low;
 *  - Spirit Guardians when two or more foes are near and a third-level slot is left, else Spiritual Weapon (a bonus action, cast once;
 *    the weapon then fights on its own) in a fight worth a concentration spell;
 *  - Dawnfire Burst (the domain's Channel Divinity) on a group, Turn Undead on undead and fiends;
 *  - Divine Spark on a wounded ally when no Healing Word can be cast, or on a boss when the spell slots are gone.
 * Null lets the rest of the policy act.
 */

const roleOf = (h: Creature): string | undefined => MONSTERS.find((m) => m.id === h.defId)?.role;
const typeOf = (h: Creature): string | undefined => MONSTERS.find((m) => m.id === h.defId)?.type;
const cmd = (a: ActionDef, extra: { targetId?: string; point?: GridPos } = {}): Command => ({ type: 'action', actionId: a.id, ...(extra.targetId !== undefined ? { targetId: extra.targetId } : {}), ...(extra.point !== undefined ? { point: extra.point } : {}) });

export function clericCommand(combat: CombatApi, c: Creature): Command | null {
  if (!hasFlag(c, 'cleric')) return null;
  const hostiles = combat.creatures().filter((o) => isAlive(o) && areHostile(c, o));
  if (hostiles.length === 0) return null;
  const turn = combat.turn;
  const get = (id: string): ActionDef | undefined => {
    const a = c.actions.find((x) => x.id === id);
    if (!a || !combat.canUse(id).ok) return undefined;
    if (a.cost === 'action' && turn.actionUsed) return undefined;
    if (a.cost === 'bonus' && turn.bonusUsed) return undefined;
    return a;
  };
  const near = (r: number): Creature[] => hostiles.filter((h) => chebyshev(c.pos, h.pos) <= r);
  const big = hostiles.some((h) => h.level >= 1 || roleOf(h) === 'boss' || roleOf(h) === 'elite' || h.maxHp >= 40);
  const worth = hostiles.length >= 2 || big;
  const held = concentratingOn(c);
  const channel = c.resources['channelDivinity']?.current ?? 0;

  // HOUSE RULE (level 17): a boss or hard fight opens with the dragon form when it was not prepared before the fight.
  const form = formOpener(combat, c);
  if (form) return form;

  // Healing Word on a hurt companion (60 ft, bonus action).
  const mate = combat.creatures().find((o) => o !== c && isAlive(o) && areAllies(c, o) && !isSummon(o) && o.hp <= o.maxHp * 0.4);
  const word = get('spell_healing_word');
  if (mate && word && combat.validTargets(word.id).includes(mate.id)) return cmd(word, { targetId: mate.id });

  // Control (src/rules/controlPolicy.ts; off by default, see CONTROL_TUNING.cleric): Command and Blindness/Deafness take the most dangerous foe out of the fight without a concentration; Hold Person
  // does when it is one foe (or two) that matters, a crowd being Spirit Guardians' work.
  if (CONTROL_TUNING.cleric && !turn.actionUsed && worth) {
    const crowd = near(7).length >= 3;
    const ctl = controlCommand(combat, c, hostiles, 7, { allowed: crowd ? ['command', 'blindness_deafness'] : ['command', 'blindness_deafness', 'hold_person'] });
    if (ctl) return ctl;
  }

  // Concentration: Spirit Guardians against a crowd, else Spiritual Weapon.
  if (held === null && worth && combat.round <= 4 && !combat.ambushTurn) {
    const guardians = get('spell_spirit_guardians');
    if (guardians && near(7).length >= 2) return cmd(guardians);
    const weapon = get('spell_spiritual_weapon');
    // A lone weak foe is not worth the slot; the weapon is cast before the action so it strikes this very round.
    if (weapon && (near(12).length >= 1 || big)) return cmd(weapon);
  }

  // Guiding Bolt (4d6 radiant) opens a worthwhile fight: it is the cleric's best use of a first-level slot, and a slot kept for
  // Healing Word on itself is worth less than the damage that ends the fight sooner.
  if (worth && combat.round <= 2 && !turn.actionUsed && !near(1).length) {
    const bolt = get('spell_guiding_bolt');
    if (bolt) {
      const t = combat.validTargets(bolt.id).map((id) => combat.creature(id) as Creature).sort((x, y) => y.level - x.level || y.hp - x.hp)[0];
      if (t) return cmd(bolt, { targetId: t.id });
    }
  }

  // Divine Intervention: a free Flame Strike on a group, or on the foe that matters most, clear of friends.
  const strike = !turn.actionUsed && worth ? get('intervene_flame_strike') : undefined;
  if (strike && strike.targeting.kind === 'point') {
    const range = strike.targeting.range;
    const hits = hostiles
      .filter((h) => chebyshev(c.pos, h.pos) <= range)
      .map((h) => ({ at: h.pos, cells: combat.areaCells(strike.id, h.pos) }))
      .filter(({ cells }) => !combat.creatures().some((o) => isAlive(o) && (o === c || areAllies(c, o)) && cells.some((q) => q.x === o.pos.x && q.y === o.pos.y)))
      .map(({ at, cells }) => ({ at, n: hostiles.filter((h) => cells.some((q) => q.x === h.pos.x && q.y === h.pos.y)).length }))
      .sort((a, b) => b.n - a.n);
    if (hits[0] && (hits[0].n >= 2 || isHardFight(hostiles))) return cmd(strike, { point: hits[0].at });
  }

  // Channel Divinity.
  if (channel >= 1 && !turn.actionUsed) {
    const burst = get('dawn_burst');
    if (burst) {
      const cells = combat.areaCells(burst.id, c.pos);
      const inside = hostiles.filter((h) => cells.some((q) => q.x === h.pos.x && q.y === h.pos.y));
      const friends = combat.creatures().some((o) => o !== c && isAlive(o) && areAllies(c, o) && !isSummon(o) && cells.some((q) => q.x === o.pos.x && q.y === o.pos.y));
      if (inside.length >= 2 && !friends && (channel >= 2 || inside.length >= 3 || big)) return cmd(burst);
    }
    const turnable = near(6).filter((h) => ['undead', 'fiend'].includes(typeOf(h) ?? ''));
    const turn1 = get('turn_undead');
    // Not on foes that will shrug it off (a Marilith's Magic Resistance), nor in place of the dragon's breath and claws.
    const cowed = (h: Creature): boolean => (combat.hitChance('turn_undead', h.id) ?? 0.5) >= 0.45;
    if (turn1 && !c.resources['_polymorph'] && turnable.some(cowed) && combat.round <= 3 && (turnable.length >= 2 || turnable.some((h) => roleOf(h) === 'boss' || roleOf(h) === 'elite')) && turnable.some((h) => !h.conditions.some((x) => x.condition === 'frightened'))) return cmd(turn1);
    // A wounded companion with no Healing Word at hand, or a boss when the slots are gone: Divine Spark.
    const spark = get('divine_spark_heal');
    const hurt = combat.creatures().find((o) => o !== c && isAlive(o) && areAllies(c, o) && !isSummon(o) && o.hp <= o.maxHp * 0.35);
    if (spark && hurt && channel >= 2 && combat.validTargets(spark.id).includes(hurt.id) && !word) return cmd(spark, { targetId: hurt.id });
    const burn = get('divine_spark_harm');
    if (burn && channel >= 2 && slotsLeft(c.resources) === 0 && isHardFight(hostiles)) {
      const t = combat.validTargets(burn.id).map((id) => combat.creature(id) as Creature).sort((x, y) => y.maxHp - x.maxHp)[0];
      if (t) return cmd(burn, { targetId: t.id });
    }
  }
  return null;
}

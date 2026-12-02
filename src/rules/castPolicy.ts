import type { ActionDef, CombatApi, Command, Creature } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { concentratingOn } from './spells';
import { isSummon, summonerOf } from './summon';
import { areHostile, isAlive } from './util';

/**
 * When a caster (the scripted hero, or a monster that was given the spell) uses a summon spell (Call ... Spirit) or a Power Word spell.
 * Pure choices over the `CombatApi`; the hero's bot calls them from `spellPolicy.ts`, the monster AI from `ai.ts`.
 * Docs: docs/SUMMON_SPELLS.md.
 */

const cmd = (a: ActionDef, targetId?: string): Command => (targetId !== undefined ? { type: 'action', actionId: a.id, targetId } : { type: 'action', actionId: a.id });

const roleOf = (h: Creature): string | undefined => MONSTERS.find((m) => m.id === h.defId)?.role;
const isBigFoe = (h: Creature): boolean => h.level >= 1 || h.resources['_boss'] !== undefined || roleOf(h) === 'boss' || roleOf(h) === 'elite';

/** Measurement switch (src/balance/summonSpells.test.ts): false makes every caster behave as if it had no summon spell. */
export const CAST_POLICY = { summons: true };

/** The order a caster prefers its summon spells in when the slot levels are equal (the better special first). */
const SUMMON_PREFERENCE = ['celestial', 'dragon', 'cinder', 'aberrant', 'clockwork', 'element', 'glimmer', 'thicket', 'shadow', 'grave', 'wild'];
const summonKind = (a: ActionDef): string => /^summon:cast:([a-z_]+):/.exec(a.effects?.find((e) => e.startsWith('summon:cast:')) ?? '')?.[1] ?? '';

/** True for an action that casts a summon spell (`summon:cast:<template>:<level>`). */
export const isSummonSpell = (a: ActionDef): boolean => a.effects?.some((e) => e.startsWith('summon:cast:')) === true;

/** The summon spell actions in the order a caster tries them: highest spell level first, then the preference above. */
export function summonSpellOrder(actions: readonly ActionDef[]): ActionDef[] {
  const rank = (a: ActionDef): number => SUMMON_PREFERENCE.indexOf(summonKind(a));
  if (!CAST_POLICY.summons) return [];
  return actions.filter(isSummonSpell).sort((x, y) => (y.slot?.level ?? 0) - (x.slot?.level ?? 0) || rank(x) - rank(y));
}

/**
 * Cast a summon spell: in the first rounds of a fight worth a big spell (two or more enemies, or a boss, an elite or a leveled foe), as the
 * action, when no other concentration is held (a Hunter's Mark does not count) and none of the caster's own spirits stands. The highest
 * level it has the slot (or the uses) for. A monster may cast it a round later (it often starts by closing in).
 */
export function summonSpellCommand(combat: CombatApi, c: Creature, hostiles: Creature[]): Command | null {
  const lastRound = c.faction === 'enemy' ? 4 : 2;
  if (combat.ambushTurn || combat.round > lastRound || combat.turn.actionUsed) return null;
  if (!(hostiles.length >= 2 || hostiles.some(isBigFoe))) return null;
  const held = concentratingOn(c);
  if (held !== null && !/mark/i.test(held)) return null;
  if (combat.creatures().some((o) => isAlive(o) && isSummon(o) && summonerOf(o) === c.id)) return null;
  const pick = summonSpellOrder(c.actions.filter((x) => x.cost === 'action')).find((x) => combat.canUse(x.id).ok);
  return pick ? cmd(pick) : null;
}

/**
 * Power Word Kill and Power Word Stun, only on a target under the spell's threshold (a word spent on something above it would do less):
 *  - Kill (100 hit points or fewer): the foe with the most hit points under the line, a big foe first; never a foe with under 30 hit
 *    points that is not big (it is a top-level spell).
 *  - Stun (150 or fewer): a big foe first, else the one with the most hit points under the line; never one already stunned or paralyzed.
 * A Kill that ends a big foe comes before a Stun.
 */
export function powerWordCommand(combat: CombatApi, c: Creature, hostiles: Creature[]): Command | null {
  if (combat.turn.actionUsed) return null;
  const words = c.actions.filter((a) => a.cost === 'action' && (a.effects?.includes('powerWordKill') || a.effects?.includes('powerWordStun')) && combat.canUse(a.id).ok);
  if (words.length === 0) return null;
  let best: { a: ActionDef; t: Creature; score: number } | undefined;
  for (const a of words) {
    const kill = a.effects?.includes('powerWordKill') === true;
    const line = kill ? 100 : 150;
    const valid = combat.validTargets(a.id);
    for (const t of hostiles) {
      if (!isAlive(t) || t.hp > line || !valid.includes(t.id) || !areHostile(c, t)) continue;
      if (kill ? !(isBigFoe(t) || t.hp >= 30) : t.conditions.some((x) => x.condition === 'stunned' || x.condition === 'paralyzed')) continue;
      const score = (isBigFoe(t) ? 1000 : 0) + t.hp + (kill ? 500 : 0);
      if (!best || score > best.score) best = { a, t, score };
    }
  }
  return best ? cmd(best.a, best.t.id) : null;
}

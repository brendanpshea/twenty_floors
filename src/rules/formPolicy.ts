import type { CombatApi, Command, Creature } from '../core/types';
import { FORM_SPELL_IDS, formsOff } from '../data/shapeForms';
import { MONSTERS } from '../data/monsters';
import { isHardFight } from './spellPolicy';
import { areHostile, isAlive } from './util';

/**
 * The scripted hero's Shapechange (src/data/shapeForms.ts): when the fight was not prepared for (no pre-fight cast, see prepare.ts), a boss
 * or hard fight is opened with the best form on offer, in its first two rounds, as the turn's action. Does nothing in the form (it has no
 * spell actions), with no form spell, or with its slot / Arcanum used. The Warlock's Arcanum and the Cleric's 9th-level slot are otherwise unused
 * in a fight, so this is the best use of the action in such a fight.
 */
export function formOpener(combat: CombatApi, c: Creature): Command | null {
  if (formsOff() || c.resources['_polymorph'] || combat.round > 2 || combat.ambushTurn || combat.turn.actionUsed) return null;
  const spell = c.actions.find((a) => a.id.startsWith('spell_') && FORM_SPELL_IDS.has(a.id.slice('spell_'.length)) && combat.canUse(a.id).ok);
  if (!spell) return null;
  const hostiles = combat.creatures().filter((o) => isAlive(o) && areHostile(c, o));
  if (hostiles.length === 0) return null;
  const boss = hostiles.some((h) => h.resources['_boss'] !== undefined || MONSTERS.find((m) => m.id === h.defId)?.role === 'boss');
  if (!boss && !isHardFight(hostiles)) return null;
  return { type: 'action', actionId: spell.id };
}

import type { ActionDef, Creature } from '../core/types';
import { averageDice } from './dice';

/** The main ranged weapon attack (the longbow of an Archer kit), if the hero has one equipped. */
export function rangedWeapon(c: Creature): ActionDef | undefined {
  return c.actions.find((a) => a.id.startsWith('atk_') && a.targeting.kind === 'creature' && !a.targeting.melee);
}

const avgDamage = (a: ActionDef): number => (a.damage ?? []).reduce((s, p) => s + averageDice(p.dice), 0);

/**
 * A bow hero: it has its ranged weapon equipped and shoots at least as well as it fights in melee (the Dexterity of an Archer, or a
 * bow that deals as much as the best melee weapon: a Ranger with Strength 21 and Dexterity 20 still plays from range).
 */
export function isArcher(c: Creature): boolean {
  const bow = rangedWeapon(c);
  if (!bow) return false;
  if (c.abilities.dex >= c.abilities.str) return true;
  const melee = Math.max(0, ...c.actions.filter((a) => a.id.startsWith('atk_') && a.targeting.kind === 'creature' && a.targeting.melee).map(avgDamage));
  return avgDamage(bow) >= melee;
}

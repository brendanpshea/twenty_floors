import { projectileSpecFor, volleyCount, type ProjectileShape } from '../core/projectileShape';
import type { DamageType, EffectElement } from '../core/types';
import { parseRuneFx, runeElement } from '../rules/runed';

/** What a weapon shot looks like: the shape and volley, the element of a non-weapon shot, a runed weapon's trail and the weapon's +N. */
export interface ShotLook {
  shape: ProjectileShape;
  count: number;
  element: EffectElement;
  trail?: EffectElement;
  plus?: number;
}

/** The look of a damage type as an effect element (physical for weapon damage). */
export function damageElement(type: DamageType | undefined): EffectElement {
  switch (type) {
    case 'fire':
    case 'cold':
    case 'lightning':
    case 'force':
    case 'acid':
    case 'radiant':
    case 'necrotic':
    case 'poison':
    case 'thunder':
    case 'psychic':
      return type;
    default:
      return 'physical';
  }
}

/** A weapon's +N from its name ("Longbow +2", "+1 Runed Longbow of Fire Bolt"), 0..3. */
export function plusOf(name: string): number {
  const m = /\+([1-3])\b/.exec(name);
  return m ? Number(m[1]) : 0;
}

/**
 * Decide the look of a ranged weapon attack from its action name, the shooter's definition id, the damage type of its first part
 * and its effects (a runed weapon's `rune:` effect gives the trail). `d20` picks the size of a volley, so a replayed fight repeats.
 */
export function shotLook(action: { name: string; effects?: readonly string[]; damageType?: DamageType }, shooterDef: string, d20: number): ShotLook {
  const element = damageElement(action.damageType);
  const spec = projectileSpecFor(action.name, shooterDef, element);
  const rune = parseRuneFx(action.effects as string[] | undefined);
  const plus = plusOf(action.name);
  return {
    shape: spec.shape,
    count: volleyCount(spec, d20),
    element,
    ...(rune ? { trail: runeElement(rune.spellId) } : {}),
    ...(plus > 0 ? { plus } : {}),
  };
}

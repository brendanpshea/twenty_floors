import type { ItemDef } from '../core/types';
import { getItem } from './items';

/**
 * Plain gear: a mundane weapon, armor or shield, or its plain +1, +2 or +3 version (id `<base>_plus<n>`, no effects of its own).
 * Everything else with a bonus (runed weapons and armor, Flame Tongue, Dragon Scale Mail, Elven Chain, the Shield of the Cavalier...)
 * has its own magic. The smith changes plain gear only (rules/smith.ts); chests favour the rest (rules/lootFit.ts).
 */
export interface PlainGear {
  /** The mundane item (longsword, plate, shield). */
  base: ItemDef;
  /** 0 for the mundane item itself, 1 to 3 for its +N version. */
  bonus: 0 | 1 | 2 | 3;
}

export function plainGearOf(item: ItemDef | undefined): PlainGear | undefined {
  if (!item || (item.kind !== 'weapon' && item.kind !== 'armor' && item.kind !== 'shield')) return undefined;
  if ((item.passives?.length ?? 0) > 0 || item.slayingArrow || item.companionOnly) return undefined;
  if (item.magicBonus !== undefined) {
    const base = item.baseId ? getItem(item.baseId) : undefined;
    if (!base || base.magicBonus !== undefined || item.id !== `${base.id}_plus${item.magicBonus}`) return undefined;
    return { base, bonus: item.magicBonus as 1 | 2 | 3 };
  }
  if (item.baseId !== undefined || item.rarity !== 'common') return undefined;
  // A mundane item that has +N versions (a weapon, armor or shield of the SRD tables).
  const plus = getItem(`${item.id}_plus1`);
  return plus && plus.baseId === item.id ? { base: item, bonus: 0 } : undefined;
}

/** Whether an item is a plain +1, +2 or +3 version (not the mundane base, not a magic item of its own). */
export function isPlainBonus(item: ItemDef | undefined): boolean {
  const p = plainGearOf(item);
  return !!p && p.bonus > 0;
}

/** The id of the plain `bonus` version of a mundane base (bonus 0: the base itself), when the catalog has it. */
export function plainGearId(base: ItemDef, bonus: number): string | undefined {
  const id = bonus === 0 ? base.id : `${base.id}_plus${bonus}`;
  return getItem(id) ? id : undefined;
}

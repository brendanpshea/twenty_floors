import type { ResourcePool } from '../core/types';

/**
 * Spell slots. A hero's slots are ordinary resource pools `slot1`, `slot2`, ... (name "Level 1 slots", long rest), filled
 * from `ClassDef.spellSlots` (src/rules/classes.ts). These helpers work on any `Record<string, ResourcePool>`, so they
 * serve the saved hero and the creature in a fight alike.
 */

export const MAX_SLOT_LEVEL = 9;
export const slotKey = (level: number): string => `slot${level}`;
export const isSlotKey = (key: string): boolean => /^slot[1-9]$/.test(key);

export interface SlotCount {
  level: number;
  current: number;
  max: number;
}

/** The slots a table row gives, as long-rest pools. */
export function slotPools(row: readonly number[] | undefined): Record<string, ResourcePool> {
  const out: Record<string, ResourcePool> = {};
  (row ?? []).forEach((n, i) => {
    if (n > 0) out[slotKey(i + 1)] = { name: `Level ${i + 1} slots`, current: n, max: n, refresh: 'longRest' };
  });
  return out;
}

/** Every slot level the pools have, lowest first. */
export function slotCounts(resources: Record<string, ResourcePool>): SlotCount[] {
  const out: SlotCount[] = [];
  for (let level = 1; level <= MAX_SLOT_LEVEL; level++) {
    const p = resources[slotKey(level)];
    if (p && p.max > 0) out.push({ level, current: p.current, max: p.max });
  }
  return out;
}

/** Unspent slots in total, optionally only those of at least `min` level. */
export function slotsLeft(resources: Record<string, ResourcePool>, min = 1): number {
  return slotCounts(resources).reduce((n, s) => (s.level >= min ? n + s.current : n), 0);
}

/** The level of the lowest unspent slot that is at least `min`, or null. */
export function lowestSlot(resources: Record<string, ResourcePool>, min = 1): number | null {
  return slotCounts(resources).find((s) => s.level >= min && s.current > 0)?.level ?? null;
}

/** The level of the highest unspent slot that is at least `min`, or null. */
export function highestSlot(resources: Record<string, ResourcePool>, min = 1): number | null {
  const found = slotCounts(resources).filter((s) => s.level >= min && s.current > 0);
  return found.length > 0 ? (found[found.length - 1] as SlotCount).level : null;
}

/** Spend one slot of exactly this level. False (and nothing spent) when there is none. */
export function spendSlot(resources: Record<string, ResourcePool>, level: number): boolean {
  const p = resources[slotKey(level)];
  if (!p || p.current < 1) return false;
  p.current -= 1;
  return true;
}

/** "I ●●○ II ●": one group per slot level, a filled dot for each unspent slot. */
export function slotPips(slots: readonly SlotCount[]): string {
  const roman = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
  return slots.map((s) => `${roman[s.level] ?? s.level} ${'●'.repeat(Math.max(0, s.current))}${'○'.repeat(Math.max(0, s.max - s.current))}`).join('  ');
}

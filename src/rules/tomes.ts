import type { Ability } from '../core/types';
import { TOME_DEFS } from '../data/tomes';

/**
 * HOUSE RULE (stat tomes): a boss chest from floor 6 holds a stat book now and then. The odds are pseudo-random with a pity
 * counter kept in the run: `base` on the first boss chest, `step` more for every boss chest opened since the last book
 * (reset when one drops), at most one per chest. The lock grade scales it like the boss chest's other magic (see CHEST_GRADES).
 * Over the 15 boss chests of floors 6-20 at silver that is about 2.9 books per run (see tomes.test.ts).
 *
 * (The first proposal, 15% and +10%, gives about 4.3 per run; 8% and +5% meets the target of 2 to 3.5.)
 */
export const TOME_RULE = { minDepth: 6, base: 0.08, step: 0.05, maxScore: 20, perTome: 2 };

/** The tome item for an ability, and the ability of a tome item (undefined for any other item). */
export function tomeItemId(ability: Ability): string {
  return (TOME_DEFS.find((t) => t.ability === ability) as { id: string }).id;
}
export function tomeAbilityOf(itemId: string): Ability | undefined {
  return TOME_DEFS.find((t) => t.id === itemId)?.ability;
}
export function abilityLabel(ability: Ability): string {
  return (TOME_DEFS.find((t) => t.ability === ability) as { label: string }).label;
}

/** Chance that a boss chest holds a tome: `pity` boss chests opened since the last one, at a lock grade's magic multiplier (gold 1.5, bronze 0.5, forced 0). */
export function tomeChance(depth: number, pity: number, gradeMagic = 1): number {
  if (depth < TOME_RULE.minDepth) return 0;
  return Math.min(1, (TOME_RULE.base + TOME_RULE.step * Math.max(0, pity)) * gradeMagic);
}

/** Expected number of tomes after the boss chests of floors minDepth..depth, opened at silver (exact, from the pity process). */
export function expectedTomesThrough(depth: number): number {
  let dist = new Map<string, { pity: number; count: number; p: number }>([['0,0', { pity: 0, count: 0, p: 1 }]]);
  for (let d = TOME_RULE.minDepth; d <= depth; d++) {
    const next = new Map<string, { pity: number; count: number; p: number }>();
    const add = (pity: number, count: number, p: number): void => {
      const k = `${pity},${count}`;
      const e = next.get(k);
      if (e) e.p += p;
      else next.set(k, { pity, count, p });
    };
    for (const s of dist.values()) {
      const q = tomeChance(d, s.pity);
      add(0, s.count + 1, s.p * q);
      add(s.pity + 1, s.count, s.p * (1 - q));
    }
    dist = next;
  }
  let e = 0;
  for (const s of dist.values()) e += s.p * s.count;
  return e;
}

/**
 * Tomes the harness hero carries when it ARRIVES on `depth` (the boss chests of the floors before it are open): the expected
 * count rounded: 0 up to floor 9, 1 from floor 10, 2 from floor 15, 3 on floor 20.
 */
export function expectedTomesAt(depth: number): number {
  return Math.round(expectedTomesThrough(depth - 1));
}

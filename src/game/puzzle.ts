import type { PuzzleGrade, PuzzleRequest } from '../core/types';
import type { Rng } from '../core/rng';
import type { ItemDef } from '../core/types';
import { chestLoot, getItem } from '../rules';
import type { Ability } from '../core/types';
import { buildPreview } from '../puzzles/prize';

type Loot = ReturnType<typeof chestLoot>;

/** What the boss chest needs to decide on a stat tome: the run's pity counter and the ability the hero's tome would raise. */
export type TomeRoll = { pity: number; ability: Ability };

/** "120 gp, 2 potions of healing, Blowgun +1". */
export function describeLoot(loot: Loot): string {
  const parts = [`${loot.gold} gp`];
  for (const it of loot.items) {
    const name = getItem(it.itemId)?.name ?? it.itemId;
    parts.push(it.quantity > 1 ? `${it.quantity} x ${name}` : name);
  }
  return parts.join(', ');
}

/** The loot a chest would pay at a grade, from a fresh fork of the chest's own stream: exactly what opening it then gives. */
export function lootFor(depth: number, rng: () => Rng, grade: PuzzleGrade, boss: boolean, chestsOnFloor: number, fit?: (item: ItemDef) => number, tome?: TomeRoll, cache?: { cacheShare?: number; noConsumable?: boolean }): Loot {
  return chestLoot(depth, rng(), { grade, chestsOnFloor, ...(cache ?? {}), ...(boss ? { boss: true } : {}), ...(fit ? { fit } : {}), ...(boss && tome ? { tome } : {}) });
}

/** The words of the lock puzzle's rewards: each grade's real payout, worked out the same way the payout is. */
export function rewardWords(depth: number, rng: () => Rng, boss: boolean, chestsOnFloor: number, fit?: (item: ItemDef) => number, tome?: TomeRoll, cache?: { cacheShare?: number; noConsumable?: boolean }): PuzzleRequest['rewards'] {
  const say = (g: PuzzleGrade): string => describeLoot(lootFor(depth, rng, g, boss, chestsOnFloor, fit, tome, cache));
  return { gold: say('gold'), silver: say('silver'), bronze: say('bronze'), skip: say('none') };
}

/** The silhouette of the chest's main reward and its gold-grade extra, from the same loot rolls the payout uses (so it always matches what is paid). */
export function rewardPreview(depth: number, rng: () => Rng, boss: boolean, chestsOnFloor: number, fit?: (item: ItemDef) => number, tome?: TomeRoll, cache?: { cacheShare?: number; noConsumable?: boolean }): PuzzleRequest['preview'] {
  const at = (g: PuzzleGrade): Loot => lootFor(depth, rng, g, boss, chestsOnFloor, fit, tome, cache);
  return buildPreview({ gold: at('gold'), silver: at('silver'), bronze: at('bronze'), none: at('none') }, getItem);
}

/** What the banner says after the lock is dealt with. */
export function gradeWords(grade: PuzzleGrade): string {
  return grade === 'gold' ? 'Gold!' : grade === 'silver' ? 'Silver!' : grade === 'bronze' ? 'Bronze.' : 'Forced open.';
}

/**
 * The words under a chest's silhouette: a plain noun worked out from the item's base type, never its name ("Something
 * sword-shaped", "A potion"). Pure data, no DOM.
 */
import type { ItemDef, PuzzleGrade, PuzzlePreview, PuzzlePrize } from '../core/types';

const SWORDS = /^(longsword|greatsword|shortsword|scimitar|rapier)$/;
const AXES = /^(handaxe|battleaxe|greataxe)$/;
const HAMMERS = /^(warhammer|maul|light_hammer|war_pick)$/;
const BLUNT = /^(club|greatclub|mace|flail|morningstar)$/;
const POLES = /^(spear|pike|lance|glaive|halberd|trident)$/;
const THROWN = /^(javelin|dart|sling|blowgun)$/;
const BOWS = /^(shortbow|longbow)$/;
const CROSSBOWS = /_crossbow$/;
const FIREARMS = /^(musket|pistol)$/;

const WORN: Record<string, string> = {
  ring: 'A ring',
  neck: 'An amulet',
  cloak: 'A cloak',
  belt: 'A belt',
  wrists: 'A pair of bracers',
  hands: 'A pair of gloves',
  feet: 'A pair of boots',
  head: 'Something for the head',
};

/** The caption for an item, from its base type. */
export function prizeNoun(item: Pick<ItemDef, 'id' | 'kind'> & Partial<Pick<ItemDef, 'baseId' | 'slot'>>): string {
  const base = item.baseId ?? item.id;
  switch (item.kind) {
    case 'weapon':
      if (item.id.startsWith('arrow_of_slaying')) return 'An arrow';
      if (SWORDS.test(base)) return 'Something sword-shaped';
      if (AXES.test(base)) return 'Something axe-shaped';
      if (HAMMERS.test(base)) return 'Something hammer-shaped';
      if (BLUNT.test(base)) return 'Something blunt';
      if (POLES.test(base)) return 'Something long-hafted';
      if (BOWS.test(base)) return 'A bow';
      if (CROSSBOWS.test(base)) return 'A crossbow';
      if (THROWN.test(base)) return 'Something to throw';
      if (FIREARMS.test(base)) return 'A firearm';
      if (base === 'dagger') return 'A blade';
      if (base === 'whip') return 'A whip';
      if (base === 'quarterstaff') return 'A staff';
      return 'A weapon';
    case 'armor':
      return 'A suit of armour';
    case 'shield':
      return 'A shield';
    case 'consumable':
      if (item.id.startsWith('tome_')) return 'A tome';
      if (item.id.startsWith('manual_')) return 'A manual';
      if (item.id.startsWith('oil_of_')) return 'A flask of oil';
      return 'A potion';
    case 'wondrous':
      if (item.id.startsWith('collar_')) return 'A collar';
      if (item.id.startsWith('wand_')) return 'A wand';
      if (item.id.startsWith('staff_')) return 'A staff';
      if (item.id.startsWith('ioun_stone') || item.id === 'stone_of_good_luck') return 'A stone';
      return (item.slot ? WORN[item.slot] : undefined) ?? 'Something magical';
  }
}

/** Gold's prize. */
export const GOLD_PRIZE: PuzzlePrize = { noun: 'Gold' };

/** Higher means more worth showing as the chest's main reward: gear and tomes over potions, potions over gold. */
function worth(item: ItemDef): number {
  if (item.kind === 'consumable') return item.id.startsWith('tome_') ? 3 : 1;
  return 4;
}

interface LootLike {
  gold: number;
  items: { itemId: string; quantity: number }[];
}

/**
 * The preview of a chest from the loot each grade would pay (the very rolls the payout uses, see lootFor in game/puzzle.ts).
 * Main: the most valuable item of the gold grade's loot, else the gold. Bonus: something the gold grade pays that silver does
 * not (another potion, a tome).
 */
export function buildPreview(loot: Record<PuzzleGrade, LootLike>, getItem: (id: string) => ItemDef | undefined): PuzzlePreview {
  const items = (g: PuzzleGrade): ItemDef[] => loot[g].items.map((i) => getItem(i.itemId)).filter((i): i is ItemDef => i !== undefined);
  const qty = (g: PuzzleGrade, id: string): number => loot[g].items.find((i) => i.itemId === id)?.quantity ?? 0;
  const goldItems = items('gold');
  const best = [...goldItems].sort((a, b) => worth(b) - worth(a))[0];
  const main: PuzzlePrize = best ? { item: best, noun: prizeNoun(best) } : GOLD_PRIZE;
  // The bonus is a gold-only reward: an item, or one more of an item, that the gold grade pays and silver does not. An item that is
  // already the main reward and that silver does not pay at all is not a surprise: the main silhouette already says it.
  let bonus: PuzzlePrize | undefined;
  for (const it of goldItems) {
    const extra = qty('gold', it.id) - qty('silver', it.id);
    if (extra <= 0 || (best && it.id === best.id && qty('silver', it.id) === 0 && qty('gold', it.id) === 1)) continue;
    bonus = { item: it, noun: prizeNoun(it) };
    break;
  }
  const grants = {} as PuzzlePreview['grants'];
  for (const g of ['gold', 'silver', 'bronze', 'none'] as const) {
    const mainPaid = main.item ? qty(g, main.item.id) > 0 : loot[g].gold > 0;
    grants[g] = { main: mainPaid, bonus: g === 'gold' && bonus !== undefined };
  }
  const out: PuzzlePreview = { main, gold: loot.gold.gold, grants };
  if (bonus) out.bonus = bonus;
  return out;
}

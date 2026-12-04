import type { PlayerCharacter } from '../core/types';
import { CHEST_RULE, STARTING_GOLD, bestPotion, floorReward, shopCost, shopStock, smithAutoBuy } from '../rules';

/**
 * The smith economy in numbers (see SMITH in rules/smith.ts for the price table).
 *
 * GOLD A HERO HAS. Each floor cleared pays the hub's `floorReward(f)` = 250 + 125 f and about one chest at silver
 * (CHEST_RULE: (50+100)/2 + (34+68)/2 f = 75 + 51 f), so floor f pays 325 + 176 f, and the hub before floor N has had the floors 1..N-1:
 *   G(N) = sum_{f<N} (325 + 176 f) = 325 (N-1) + 88 (N-1) N      G(4)=2031  G(5)=3060  G(9)=8936  G(10)=10845  G(13)=17628  G(16)=25995
 * Two healing potions a floor (the best the apothecary sells) come out of it first (`potionSpend`).
 *
 * WHAT THE SCHEDULE COSTS (heavy armor, sword and shield; prices in SMITH):
 *   armor   splint 125 + plate 1300 (list differences)  +1 1900  +2 5000  +3 10000     = 18325 by level 16
 *   weapon  +1 1100  +2 3800  +3 8800                                                  = 13700 by level 15
 *   shield  +1 700  +2 2200                                                            =  2900 by level 13
 * Everything: 35725 against 25995 minus potions (~19500 spendable, about 1.8x): spending all gold buys about two of the three slots at their gates, the
 * hero a step behind on the third (the shield, bought last), and chest finds (a found +1 shield, runed gear...) cover the rest.
 */

/** Gold a floor pays: its hub reward and about one silver chest (the economy test's model). */
export function floorGold(depth: number): number {
  return floorReward(depth) + (CHEST_RULE.goldMin + CHEST_RULE.goldMax) / 2 + ((CHEST_RULE.goldPerDepthMin + CHEST_RULE.goldPerDepthMax) / 2) * depth;
}

/** What a hero spends on potions at the hub before `depth`: two of the best healing potion on sale there. */
export function potionSpend(depth: number): number {
  const potion = bestPotion(shopStock(depth));
  return potion ? shopCost(potion) : 0;
}

/** The hero after the hubs before floors 2..depth: all the gold it would have, spent greedily at the smith (armor, weapon, shield), potions first. */
export function withSmithGear(pc: PlayerCharacter, depth: number): PlayerCharacter {
  let cur: PlayerCharacter = { ...pc, gold: STARTING_GOLD, equipped: { ...pc.equipped }, inventory: pc.inventory.map((s) => ({ ...s })) };
  for (let hub = 1; hub < depth; hub++) {
    cur = { ...cur, level: hub + 1, gold: Math.round((cur.gold + floorGold(hub) - potionSpend(hub + 1)) * 100) / 100 };
    cur = smithAutoBuy(cur).pc;
  }
  return { ...cur, level: pc.level, gold: 0 };
}

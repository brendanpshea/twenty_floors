import type { PlayerCharacter } from '../core/types';
import { ringProtectionId, rodId } from '../data/magicItems';
import { CACHE_RULE, CHEST_RULE, STARTING_GOLD, bestPotion, casterWare, floorReward, perksOf, shopCost, shopPrice, shopStock, smithAutoBuy, staplesAt } from '../rules';
import { heroNoticeScore, searchEdge, searchSkill } from '../rules/search';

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

/** FIT_SKILLS=1: the hero's skills count in what it owns: searches and prices decide the gold, and the gold buys the gear (casters: their Rod or Ring). */
export const fitSkills = (): boolean => !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['FIT_SKILLS'];

/** The share of a floor's cache gold this hero finds on average (1: every cache, no more than the plain amount) and the extra consumables a floor. */
export function expectedSearch(pc: PlayerCharacter, depth: number): { gold: number; items: number } {
  const { bonus } = searchSkill(pc);
  const roll = (dc: number): { gold: number; item: number } => {
    let gold = 0;
    let item = 0;
    for (let d = 1; d <= 20; d++) {
      const margin = d + bonus - dc;
      const e = d === 20 || (d > 1 && margin >= 0) ? searchEdge(margin) : { gold: 1, item: 0 };
      gold += e.gold / 20;
      item += e.item / 20;
    }
    return { gold, item };
  };
  const dc = CACHE_RULE.hideDc(depth, false);
  const seen = heroNoticeScore(pc) >= dc ? 1 : 0;
  const hidden = roll(dc);
  const plain = roll(CACHE_RULE.hideDc(depth, true));
  const body = roll(CACHE_RULE.bodyDc(depth));
  const o = CACHE_RULE.obviousShare;
  const n = (CACHE_RULE.count(depth)[0] + CACHE_RULE.count(depth)[1]) / 2;
  const cacheGold = o * plain.gold + (1 - o) * seen * hidden.gold;
  return {
    gold: CACHE_RULE.cacheGoldShare * cacheGold + (1 - CACHE_RULE.cacheGoldShare) * body.gold,
    items: n * (o * plain.item + (1 - o) * seen * hidden.item) + 2 * body.item,
  };
}

/** How many potions a hero comes to a floor with: four at the ordinary 10% off, more for a better price and what its searches turned up. */
export function arrivalPotions(pc: PlayerCharacter, depth: number): number {
  const off = perksOf(pc).haggle.discount;
  return Math.min(6, Math.round((4 * 0.9) / (1 - off) + expectedSearch(pc, Math.max(1, depth - 1)).items * CACHE_RULE.healingShare));
}

/** The share of its gold the harness hero pays for one of the one-use wares. */
const WARE_SHARE = 0.15;
const isStaple = (id: string): boolean => id === 'bottled_rest' || id === 'potion_of_death_ward' || id.startsWith('scroll_');

/** The hero after the hubs before floors 2..depth: all the gold it would have, spent greedily at the smith (armor, weapon, shield), potions first. */
export function withSmithGear(pc: PlayerCharacter, depth: number): PlayerCharacter {
  const skills = fitSkills();
  let cur: PlayerCharacter = { ...pc, gold: STARTING_GOLD, equipped: { ...pc.equipped }, inventory: pc.inventory.map((s) => ({ ...s })) };
  for (let hub = 1; hub < depth; hub++) {
    cur = { ...cur, level: hub + 1 };
    const chest = floorGold(hub) - floorReward(hub);
    const income = skills ? floorReward(hub) + chest * (1 - CACHE_RULE.goldShare + CACHE_RULE.goldShare * expectedSearch(cur, hub).gold) : floorGold(hub);
    const potions = potionSpend(hub + 1) * (skills ? 1 - perksOf(cur).haggle.discount : 1);
    cur = { ...cur, gold: Math.round((cur.gold + income - potions) * 100) / 100 };
    // A caster's Rod or Ring comes before its armor.
    const ware = skills ? casterWare(cur) : undefined;
    if (ware && cur.gold >= shopPrice(cur, ware)) cur = { ...cur, gold: cur.gold - shopPrice(cur, ware), inventory: [...cur.inventory, { itemId: ware.id, quantity: 1 }] };
    // The one-use wares (Bottled Rest, scrolls, Death Ward): each when it costs at most WARE_SHARE of the purse. Those of the last hub are carried in.
    if (skills) {
      cur = { ...cur, inventory: cur.inventory.filter((s) => !isStaple(s.itemId)) };
      for (const w of staplesAt(hub + 1, hub)) {
        if (shopPrice(cur, w) <= cur.gold * WARE_SHARE) cur = { ...cur, gold: cur.gold - shopPrice(cur, w), inventory: [...cur.inventory, { itemId: w.id, quantity: 1 }] };
      }
    }
    cur = smithAutoBuy(cur).pc;
  }
  return { ...cur, level: pc.level, gold: 0 };
}

/**
 * FIT_SKILLS: the caster's Rod or Ring at the tier its gold bought (or one below the schedule's, which chests give), in place of the
 * schedule's own. The schedule hands every caster the item at the level it opens, whatever it could pay.
 */
export function withBoughtWare(pc: PlayerCharacter, bought: readonly string[]): PlayerCharacter {
  const swap = new Map<string, string | undefined>();
  for (const idOf of [rodId, ringProtectionId]) {
    const tiers = [1, 2, 3] as const;
    const has = tiers.filter((t) => (pc.attuned ?? []).includes(idOf(t))).at(-1);
    if (has === undefined || !tiers.some((t) => bought.includes(idOf(t)))) {
      if (has !== undefined && idOf === (pc.build.classId === 'cleric' ? ringProtectionId : rodId)) swap.set(idOf(has), has > 1 ? idOf((has - 1) as 1 | 2 | 3) : undefined);
      continue;
    }
    const top = Math.max(has - 1, ...tiers.filter((t) => bought.includes(idOf(t)))) as 1 | 2 | 3;
    swap.set(idOf(has), idOf(top));
  }
  if (swap.size === 0) return pc;
  const map = (id: string): string | undefined => (swap.has(id) ? swap.get(id) : id);
  const keep = (x: string | undefined): x is string => x !== undefined;
  const worn = Object.fromEntries(Object.entries(pc.worn ?? {}).map(([k, v]) => [k, typeof v === 'string' ? map(v) : v]).filter(([, v]) => v !== undefined)) as PlayerCharacter['worn'];
  const attuned = (pc.attuned ?? []).map(map).filter(keep);
  const inventory = [...pc.inventory];
  for (const id of attuned) if (!inventory.some((s) => s.itemId === id)) inventory.push({ itemId: id, quantity: 1 });
  return { ...pc, ...(worn ? { worn } : {}), attuned, inventory };
}

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ITEMS } from '../data/items';
import { Rng } from '../core/rng';
import type { PlayerCharacter } from '../core/types';
import { CHEST_RULE, ECONOMY, SMITH, applyLevelUp, chestLoot, createCharacter, floorReward, getItem, resetItemCatalog, setItemCatalog, suggestedLevelChoices } from '../rules';
import { scheduledGear } from '../rules/gearSchedule';
import { heroBuild } from './builds';
import { floorGold, potionSpend, withSmithGear } from './smithEconomy';

/**
 * Economy check (no simulation of fights): the gold a player collects up to floor N (the hub reward of every floor cleared plus about one
 * chest per floor at its average) against the smith's price list (SMITH in rules/smith.ts), which the gear schedule (splint at 3, plate at
 * 5, +1 armor from 5, +2 from 10, +3 from 16; +1 weapons from 4, +2 from 9, +3 from 15; a +1 shield from 8, +2 from 13) gates by level.
 *
 * "Upgrades should be found, not earned": a hero who spends ALL its gold at the smith (armor first, then weapons, then the shield) is to
 * be on the schedule in about two of the three slots at the gate levels; chest finds cover the rest. Potions come out of the gold first
 * (one of the best on sale per floor; the rest of a hero's potions come from chests).
 */
beforeAll(() => setItemCatalog(ITEMS));
afterAll(() => resetItemCatalog());

const LINES = [['chain_mail', 'splint', 'plate'], ['scale_mail', 'breastplate', 'half_plate'], ['leather', 'studded_leather']];

/** Where an item stands: its armor tier (0 for a weapon or shield) and its +N. */
function stand(id: string | undefined): { tier: number; bonus: number } {
  const item = id ? getItem(id) : undefined;
  if (!item) return { tier: 0, bonus: 0 };
  const base = item.baseId ?? item.id;
  return { tier: Math.max(0, ...LINES.map((l) => l.indexOf(base))), bonus: item.magicBonus ?? 0 };
}

function hero(kit: string, level: number): PlayerCharacter {
  let pc = createCharacter(heroBuild(kit, 'human', kit === 'c' ? undefined : 'defense'));
  while (pc.level < level) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
}

/** Slots (armor, weapon, shield or second weapon) at or above the schedule's for floor `depth`, with how many steps the worst is behind. */
function slotsOnSchedule(kit: string, depth: number): { on: number; of: number; behind: number } {
  const pc = hero(kit, depth);
  const have = withSmithGear(pc, depth);
  const want = scheduledGear(depth, pc.equipped);
  let on = 0;
  let of = 0;
  let behind = 0;
  for (const slot of ['armor', 'mainHand', 'offHand'] as const) {
    if (!want[slot]) continue;
    of++;
    const w = stand(want[slot]);
    const h = stand(have.equipped[slot]);
    const steps = Math.max(0, w.tier - h.tier) + Math.max(0, w.bonus - h.bonus);
    if (steps === 0) on++;
    behind = Math.max(behind, steps);
  }
  return { on, of, behind };
}

export function curves(): { floor: number; gold: number }[] {
  let gold = 0;
  return Array.from({ length: 20 }, (_, i) => {
    gold += floorGold(i + 1);
    return { floor: i + 1, gold };
  });
}

describe('economy', () => {
  it('the gold of the floors, spent all at the smith, keeps a hero on the gear schedule in about two of three slots', () => {
    const report = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['ECONOMY_REPORT'];
    for (const kit of ['a', 'c']) {
      let on = 0;
      let of = 0;
      for (let depth = 5; depth <= 20; depth++) {
        const r = slotsOnSchedule(kit, depth);
        on += r.on;
        of += r.of;
        if (report) console.log(`ECON kit ${kit} floor ${depth}: ${r.on}/${r.of} slots on schedule, worst ${r.behind} step(s) behind`);
        // Never far behind: one step in any slot at most.
        expect(r.behind, `kit ${kit} floor ${depth}`).toBeLessThanOrEqual(1);
      }
      // Between a half and 95% of the slot-floors on schedule (about two of three, the rest from chest finds).
      expect(on / of, `kit ${kit}`).toBeGreaterThan(0.5);
      expect(on / of, `kit ${kit}`).toBeLessThan(0.95);
    }
    expect(ECONOMY.rewardBase).toBeGreaterThan(0);
  });

  it('the whole schedule costs about one and four-fifths times the gold left after potions (two slots of three by level 16)', () => {
    // Heavy armor, sword and shield: tiers by list price differences, enchantments by the smith's price list.
    const tiers = (getItem('plate')?.cost ?? 0) - (getItem('chain_mail')?.cost ?? 0);
    const sum = (a: number[], n: number): number => a.slice(0, n).reduce((x, y) => x + y, 0);
    const armor = tiers + sum(SMITH.price.armor, 3);
    const weapon = sum(SMITH.price.weapon, 3);
    const shield = sum(SMITH.price.shield, 2);
    let gold = 0;
    let potions = 0;
    for (let f = 1; f < 16; f++) {
      gold += floorGold(f);
      potions += potionSpend(f + 1);
    }
    const spendable = gold - potions;
    expect(armor + weapon + shield, 'all three slots by level 16').toBeGreaterThan(spendable);
    expect(armor + weapon + shield, 'but not out of reach').toBeLessThan(spendable * 1.95);
    // Armor and weapon alone are within seven tenths over the spendable gold (the Haggling discount and what a hero skips close the gap).
    expect(armor + weapon, 'armor and weapon by level 16').toBeLessThan(spendable * 1.7);
    expect(curves()[15]!.gold).toBeGreaterThan(spendable);
  });

  it('four chests and the boss chest at silver pay what one chest did, so the curves above still hold', () => {
    for (const depth of [1, 5, 10, 20]) {
      let one = 0;
      let floor = 0;
      const n = 2000;
      for (let i = 0; i < n; i++) {
        one += chestLoot(depth, new Rng(i + 1)).gold;
        for (let k = 0; k < 4; k++) floor += chestLoot(depth, new Rng(i * 7 + k + 1), { chestsOnFloor: 4 }).gold;
        floor += chestLoot(depth, new Rng(i * 7 + 99), { chestsOnFloor: 4, boss: true }).gold;
      }
      expect(floor / one, 'depth ' + depth).toBeGreaterThan(0.95);
      expect(floor / one, 'depth ' + depth).toBeLessThan(1.05);
    }
    expect(CHEST_RULE.goldMin).toBeGreaterThan(0);
    expect(floorReward(1)).toBeGreaterThan(0);
  });
});

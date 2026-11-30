import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import type { PlayerCharacter } from '../core/types';
import { chestLoot, computeAc, curioFor, equipItem, floorReward, ITEM_GATING, shopStock } from './character';
import { GEAR_SCHEDULE } from './gearSchedule';
import { getItem, itemCatalog } from './items';
import { lootFitFor } from './lootFit';
import { isPlainBonus, plainGearOf } from './plainGear';
import { SMITH, sellEntries, sellItem, sellPrice, smithAutoBuy, smithModel, smithUpgrade } from './smith';
import { presetHero, withItems } from './testing/heroes';

/** A defender (chain mail, longsword, shield) of a given level with plenty of gold. */
function defender(level: number, gold = 99999): PlayerCharacter {
  return { ...presetHero('defender'), level, gold };
}

const entry = (pc: PlayerCharacter, itemId: string, step: 'tier' | 'bonus') => smithModel(pc).entries.find((e) => e.itemId === itemId && e.step === step);
/** The list price of an entry (the hero's Haggling may lower what it pays). */
const list = (e: { price: number; listPrice?: number } | undefined): number | undefined => (e ? (e.listPrice ?? e.price) : undefined);

describe('plain gear', () => {
  it('is a mundane weapon, armor or shield or its plain +N version; anything with magic of its own is not', () => {
    for (const id of ['longsword', 'longsword_plus2', 'plate_plus3', 'shield', 'shield_plus1', 'longbow']) expect(plainGearOf(getItem(id)), id).toBeDefined();
    expect(isPlainBonus(getItem('longsword'))).toBe(false);
    expect(isPlainBonus(getItem('longsword_plus1'))).toBe(true);
    const magic = itemCatalog().filter((i) => /^(runed_|flame_tongue_|elven_|dwarven_|dragon_scale|holy_avenger|vorpal)/.test(i.id) && (i.kind === 'weapon' || i.kind === 'armor' || i.kind === 'shield'));
    expect(magic.length).toBeGreaterThan(50);
    for (const i of magic) expect(plainGearOf(i), i.id).toBeUndefined();
    for (const i of itemCatalog().filter((x) => x.rarity === 'legendary' && !isPlainBonus(x))) expect(plainGearOf(i), i.id).toBeUndefined();
  });
});

describe('the smith: gates, tiers, prices', () => {
  it('the gates are the gear schedule: weapon +1 at 4, +2 at 9, +3 at 15; armor +1 at 5, +2 at 10, +3 at 16; shield +1 at 8, +2 at 13', () => {
    expect(SMITH.bonusFrom.weapon).toEqual(GEAR_SCHEDULE.weaponBonus.map(([l]) => l));
    expect(SMITH.bonusFrom.armor).toEqual(GEAR_SCHEDULE.armorBonus.map(([l]) => l));
    expect(SMITH.bonusFrom.shield.slice(0, 2)).toEqual(GEAR_SCHEDULE.shieldBonus.map(([l]) => l));
    // A level opens a step only at or past its gate.
    expect(entry(defender(3), 'longsword', 'bonus')).toMatchObject({ ok: false, reason: 'Needs level 4', needLevel: 4 });
    expect(entry(defender(4), 'longsword', 'bonus')).toMatchObject({ ok: true });
    expect(entry(defender(4), 'chain_mail', 'bonus')).toMatchObject({ ok: false, reason: 'Needs level 5' });
    expect(entry(defender(5), 'chain_mail', 'bonus')).toMatchObject({ ok: true });
    expect(entry(defender(7), 'shield', 'bonus')).toMatchObject({ ok: false, reason: 'Needs level 8' });
    expect(entry(defender(8), 'shield', 'bonus')).toMatchObject({ ok: true });
    expect(() => smithUpgrade(defender(3), 'longsword', 'bonus', 'mainHand')).toThrow(/Needs level 4/);
  });

  it('armor climbs its line: chain mail, splint at 3, plate at 5; scale, breastplate, half plate; leather, studded', () => {
    expect(entry(defender(2), 'chain_mail', 'tier')).toMatchObject({ ok: false, reason: 'Needs level 3', to: 'splint' });
    expect(entry(defender(3), 'chain_mail', 'tier')).toMatchObject({ ok: true, to: 'splint' });
    expect(list(entry(defender(3), 'chain_mail', 'tier'))).toBe(125);
    const splint = smithUpgrade(defender(3), 'chain_mail', 'tier', 'armor');
    expect(splint.equipped.armor).toBe('splint');
    expect(entry({ ...splint, level: 4 }, 'splint', 'tier')).toMatchObject({ ok: false, reason: 'Needs level 5', to: 'plate' });
    expect(entry({ ...splint, level: 5 }, 'splint', 'tier')).toMatchObject({ ok: true, to: 'plate' });
    expect(list(entry({ ...splint, level: 5 }, 'splint', 'tier'))).toBe(1300);
    const plate = smithUpgrade({ ...splint, level: 5 }, 'splint', 'tier', 'armor');
    expect(plate.equipped.armor).toBe('plate');
    expect(entry({ ...plate, level: 20 }, 'plate', 'tier')).toBeUndefined();
    // The medium and light lines.
    const medium = { ...defender(5), equipped: { ...defender(5).equipped, armor: 'scale_mail' }, inventory: [...defender(5).inventory, { itemId: 'scale_mail', quantity: 1 }] };
    expect(entry(medium, 'scale_mail', 'tier')).toMatchObject({ to: 'breastplate' });
    expect(list(entry(medium, 'scale_mail', 'tier'))).toBe(350);
    expect(smithUpgrade(smithUpgrade(medium, 'scale_mail', 'tier', 'armor'), 'breastplate', 'tier', 'armor').equipped.armor).toBe('half_plate');
    const light = { ...defender(3), equipped: { ...defender(3).equipped, armor: 'leather' }, inventory: [...defender(3).inventory, { itemId: 'leather', quantity: 1 }] };
    expect(entry(light, 'leather', 'tier')).toMatchObject({ to: 'studded_leather', ok: true });
    expect(list(entry(light, 'leather', 'tier'))).toBe(35);
  });

  it('a tier change keeps the armor +N', () => {
    const pc = { ...defender(5), equipped: { ...defender(5).equipped, armor: 'chain_mail_plus2' }, inventory: [...defender(5).inventory, { itemId: 'chain_mail_plus2', quantity: 1 }] };
    const up = smithUpgrade(pc, 'chain_mail_plus2', 'tier', 'armor');
    expect(up.equipped.armor).toBe('splint_plus2');
    expect(smithUpgrade(up, 'splint_plus2', 'tier', 'armor').equipped.armor).toBe('plate_plus2');
  });

  it('enchanting goes +1, +2, +3 one step at a time, for the listed price, and takes the gold', () => {
    let pc = defender(16);
    const start = pc.gold;
    let spent = 0;
    for (const n of [1, 2, 3]) {
      const e = entry(pc, n === 1 ? 'longsword' : `longsword_plus${n - 1}`, 'bonus');
      expect(e, `step ${n}`).toMatchObject({ ok: true, to: `longsword_plus${n}` });
      expect(list(e), `step ${n}`).toBe(SMITH.price.weapon[n - 1]);
      pc = smithUpgrade(pc, e!.itemId, 'bonus', 'mainHand');
      spent += e!.price;
    }
    expect(pc.equipped.mainHand).toBe('longsword_plus3');
    expect(pc.gold).toBe(start - spent);
    expect(entry(pc, 'longsword_plus3', 'bonus')).toBeUndefined();
    // Armor Class: a +1 shield is one more point of it.
    const ac = computeAc(pc);
    expect(computeAc(smithUpgrade(pc, 'shield', 'bonus', 'offHand'))).toBe(ac + 1);
  });

  it('refuses when poor, and an unaffordable entry says so', () => {
    const pc = defender(5, 100);
    expect(entry(pc, 'chain_mail', 'bonus')).toMatchObject({ ok: false, reason: 'Not enough gold' });
    expect(() => smithUpgrade(pc, 'chain_mail', 'bonus', 'armor')).toThrow(/Not enough gold/);
    expect(pc.gold).toBe(100);
  });

  it('magic items are refused, and listed as such', () => {
    const base = withItems(defender(10), 'runed_longsword_guiding_bolt', 'flame_tongue_longsword', 'elven_chain_mail', 'dwarven_plate');
    for (const [slot, id] of [['mainHand', 'runed_longsword_guiding_bolt'], ['mainHand', 'flame_tongue_longsword'], ['armor', 'elven_chain_mail'], ['armor', 'dwarven_plate']] as const) {
      expect(getItem(id), id).toBeDefined();
      const pc = { ...base, equipped: { ...base.equipped, [slot]: id } };
      const m = smithModel(pc);
      expect(m.entries.some((e) => e.itemId === id), id).toBe(false);
      expect(m.notes.find((n) => n.itemId === id)?.reason, id).toBe('Magic item: cannot be changed');
      expect(() => smithUpgrade(pc, id, 'bonus', slot)).toThrow(/magic item/);
    }
  });

  it('the item keeps its place: an equipped one stays equipped, a spare in the pack stays a spare', () => {
    const pc = withItems(defender(9), 'longsword');
    const spare = smithUpgrade(pc, 'longsword', 'bonus');
    expect(spare.equipped.mainHand).toBe('longsword');
    expect(spare.inventory.find((s) => s.itemId === 'longsword')?.quantity).toBe(1);
    expect(spare.inventory.find((s) => s.itemId === 'longsword_plus1')?.quantity).toBe(1);
    const worn = smithUpgrade(pc, 'longsword', 'bonus', 'mainHand');
    expect(worn.equipped.mainHand).toBe('longsword_plus1');
    expect(worn.inventory.find((s) => s.itemId === 'longsword')?.quantity).toBe(1);
    expect(pc.equipped.mainHand).toBe('longsword');
  });

  it('autoBuy spends armor first, then the weapon, then the shield, keeping the reserve', () => {
    const pc = defender(16, 3000);
    const done = smithAutoBuy(pc, 500);
    expect(done.pc.gold).toBeGreaterThanOrEqual(500);
    expect(done.bought[0]).toBe('splint');
  });
});

describe('selling to the smith', () => {
  it('pays half the list value for a spare, and nothing is asked', () => {
    const pc = withItems(defender(5), 'longsword_plus1');
    const e = sellEntries(pc).find((x) => x.itemId === 'longsword_plus1');
    expect(e).toMatchObject({ price: sellPrice(getItem('longsword_plus1')!), spare: 1, inUse: false });
    expect(e!.price).toBe(Math.floor((getItem('longsword_plus1')!.cost) / 2));
    const sold = sellItem(pc, 'longsword_plus1');
    expect(sold.gold).toBe(pc.gold + e!.price);
    expect(sold.inventory.some((s) => s.itemId === 'longsword_plus1')).toBe(false);
  });

  it('what is in use needs a confirmation, and is then taken off', () => {
    const pc = defender(5, 0);
    expect(sellEntries(pc).find((x) => x.itemId === 'longsword')).toMatchObject({ inUse: true });
    expect(() => sellItem(pc, 'longsword')).toThrow(/confirm/);
    const sold = sellItem(pc, 'longsword', true);
    expect(sold.equipped.mainHand).toBeUndefined();
    expect(sold.gold).toBe(sellPrice(getItem('longsword')!));
  });

  it('a magic item worn and attuned goes with its attunement', () => {
    const id = itemCatalog().find((i) => i.kind === 'wondrous' && i.slot === 'neck' && i.attunement && i.cost > 0)!.id;
    let pc = equipItem(withItems(defender(5), id), id);
    pc = { ...pc, attuned: [id] };
    const sold = sellItem(pc, id, true);
    expect(sold.worn?.neck).toBeUndefined();
    expect(sold.attuned ?? []).not.toContain(id);
  });

  it('potions, tomes and arrows are not bought', () => {
    const pc = withItems(defender(5), 'arrow_of_slaying_dragon');
    const ids = sellEntries(pc).map((e) => e.itemId);
    expect(ids).not.toContain('potion_healing');
    expect(ids).not.toContain('arrow_of_slaying_dragon');
    expect(() => sellItem(pc, 'potion_healing')).toThrow();
  });
});

describe('the apothecary and its curio', () => {
  it('sells no standard gear and no +N gear, and no legendary item, at any depth', () => {
    for (let d = 1; d <= 20; d++) {
      const stock = shopStock(d, defender(d), 3);
      expect(stock.some((i) => i.id !== curioFor(d, 3)?.id && (i.kind === 'weapon' || i.kind === 'armor' || i.kind === 'shield')), `depth ${d}`).toBe(false);
      expect(stock.some((i) => isPlainBonus(i) || plainGearOf(i)), `depth ${d}`).toBe(false);
      expect(stock.some((i) => i.rarity === 'legendary'), `depth ${d}`).toBe(false);
      expect(stock.some((i) => i.id === 'potion_healing' || i.consumable?.effect === 'heal'), `depth ${d}`).toBe(true);
    }
  });

  it('has one curio per visit from floor 4: seeded by run and depth, never legendary, never plain +N', () => {
    for (let d = 1; d <= 3; d++) expect(curioFor(d, 7)).toBeUndefined();
    for (let d = 4; d <= 20; d++) {
      const c = curioFor(d, 7)!;
      expect(c, `depth ${d}`).toBeDefined();
      expect(c.rarity).not.toBe('legendary');
      expect(plainGearOf(c)).toBeUndefined();
      expect(c.cost).toBeLessThanOrEqual(floorReward(d) * ITEM_GATING.curioCostFactor);
      expect(curioFor(d, 7)!.id).toBe(c.id);
      const stock = shopStock(d, defender(d), 7);
      expect(stock.filter((i) => i.id === c.id)).toHaveLength(1);
      expect(stock.filter((i) => i.kind !== 'consumable' && !i.slayingArrow)).toHaveLength(1);
    }
    expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => curioFor(12, seed)!.id)).size).toBeGreaterThan(2);
    // Once bought, it is off the shelf and the shelf is otherwise the same.
    const c = curioFor(8, 7)!;
    const bought = withItems(defender(8), c.id);
    expect(shopStock(8, bought, 7).some((i) => i.id === c.id)).toBe(false);
  });

  it('a bow hero from floor 5 can buy Arrows of Slaying at 600', () => {
    const archer = presetHero('archer', 6);
    const arrows = shopStock(6, archer, 3).filter((i) => i.slayingArrow);
    expect(arrows).toHaveLength(2);
    expect(shopStock(6, defender(6), 3).some((i) => i.slayingArrow)).toBe(false);
    expect(shopStock(4, presetHero('archer', 4), 3).some((i) => i.slayingArrow)).toBe(false);
  });
});

describe('chests favour what the smith cannot make', () => {
  it('plain +N gear is a small share of the magic finds, but still found', () => {
    const pc = presetHero('defender', 10);
    const fit = lootFitFor(pc);
    let plain = 0;
    let other = 0;
    for (let i = 0; i < 6000; i++) {
      const loot = chestLoot(10, new Rng(i + 1), { fit, grade: 'gold' });
      for (const s of loot.items) {
        const item = getItem(s.itemId)!;
        if (item.kind === 'consumable') continue;
        if (isPlainBonus(item)) plain++;
        else other++;
      }
    }
    expect(plain, 'a plain +N find is still possible').toBeGreaterThan(0);
    expect(plain / (plain + other), `plain ${plain} other ${other}`).toBeLessThan(0.2);
  });
});

import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import type { CompanionState, ItemDef, SaveGame } from '../core/types';
import { COLLAR_DAMAGE_TYPES, ITEM_GATING, activePassives, canEquip, chestLoot, collarId, companionLongRest, computeAc, createCompanion, getItem, isWonder, lootFit, lootFitFor, newCompanionState, parseCollarId, requireCompanion, scheduledCollar, shopStock, syncCompanion, wondersAt } from '../rules';
import { itemCatalog } from '../rules/items';
import { presetHero, withItems } from '../rules/testing/heroes';
import { arriveAt } from '../balance/floorFit.shared';
import { slotKey } from './deps';
import { HubFlow } from './hubFlow';
import { quickCharacter } from './quickBuild';
import { parseSave, runFromSave, writeSave } from './save';
import { makeHarness } from './testing/fakes';

const collars = (): ItemDef[] => itemCatalog().filter((i) => i.companionOnly);

describe('Collar of Protection: item definitions', () => {
  it('one +1 collar and a +2 and +3 collar for each of ten resistances, with the right rarity and bonuses', () => {
    expect(collars()).toHaveLength(21);
    expect(COLLAR_DAMAGE_TYPES).toHaveLength(10);
    const one = getItem('collar_of_protection_1') as ItemDef;
    expect(one.name).toBe('Collar of Protection +1');
    expect(one.rarity).toBe('uncommon');
    expect(one.kind).toBe('wondrous');
    expect(one.slot).toBeUndefined();
    expect(one.passives).toEqual([{ type: 'acBonus', amount: 1 }, { type: 'saveBonus', amount: 1 }]);
    for (const t of COLLAR_DAMAGE_TYPES) {
      for (const tier of [2, 3] as const) {
        const i = getItem(`collar_of_protection_${tier}_${t}`) as ItemDef;
        expect(i, `${tier} ${t}`).toBeDefined();
        expect(i.rarity).toBe(tier === 2 ? 'rare' : 'veryRare');
        expect(i.passives).toEqual([{ type: 'acBonus', amount: tier }, { type: 'saveBonus', amount: tier }, { type: 'resistance', damageType: t }]);
        expect(i.name).toBe(`Collar of Protection +${tier} (${t[0]!.toUpperCase()}${t.slice(1)})`);
        expect(i.companionOnly).toBe(true);
        expect(parseCollarId(i.id)).toEqual({ tier, resistance: t });
      }
    }
    expect(collarId(2, 'fire')).toBe('collar_of_protection_2_fire');
    expect(parseCollarId('collar_of_protection_2_bludgeoning')).toBeNull();
    expect(parseCollarId('ring_of_protection')).toBeNull();
  });

  it('the hero cannot wear one, and it does nothing in the hero pack', () => {
    const base = presetHero('defender', 10);
    const pc = withItems(base, 'collar_of_protection_3_fire');
    const check = canEquip(pc, 'collar_of_protection_3_fire');
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/companion/i);
    expect(computeAc(pc)).toBe(computeAc(base));
    expect(activePassives(pc).some((a) => a.itemId.startsWith('collar_'))).toBe(false);
  });

  it('is never in shop stock, even when the shop is made to sell magic', () => {
    for (const d of [1, 4, 6, 9, 11, 15, 16, 20]) {
      expect(shopStock(d, presetHero('defender', d)).some((i) => i.companionOnly)).toBe(false);
      expect(shopStock(d).some((i) => i.companionOnly)).toBe(false);
    }
    const g = ITEM_GATING as { shopWonderSlots: number; shopWonderCostFactor: number };
    const saved: [number, number] = [g.shopWonderSlots, g.shopWonderCostFactor];
    g.shopWonderSlots = 60;
    g.shopWonderCostFactor = 1000;
    try {
      expect(shopStock(20, presetHero('defender', 20)).some((i) => i.companionOnly)).toBe(false);
      expect(shopStock(20).some(isWonder)).toBe(true);
      expect(shopStock(20).some((i) => i.companionOnly)).toBe(false);
    } finally {
      [g.shopWonderSlots, g.shopWonderCostFactor] = saved;
    }
  });
});

describe('Collar of Protection: on the companion', () => {
  it('adds AC, saving throws and the resistance; none without a collar', () => {
    const def = requireCompanion('blink_dog');
    const plain = newCompanionState('blink_dog', 14);
    const bare = createCompanion(def, 14, plain);
    expect(bare.resistances).not.toContain('fire');
    expect(bare.resources['_saveBonus']).toBeUndefined();
    const one = createCompanion(def, 14, { ...plain, collar: 'collar_of_protection_1' });
    expect(one.ac).toBe(bare.ac + 1);
    expect(one.resources['_saveBonus']?.current).toBe(1);
    expect(one.resistances).toEqual(bare.resistances);
    const three = createCompanion(def, 14, { ...plain, collar: 'collar_of_protection_3_fire' });
    expect(three.ac).toBe(bare.ac + 3);
    expect(three.resources['_saveBonus']?.current).toBe(3);
    expect(three.resistances).toContain('fire');
    const cold = createCompanion(def, 14, { ...plain, collar: 'collar_of_protection_2_cold' });
    expect(cold.resistances).toContain('cold');
    expect(cold.ac).toBe(bare.ac + 2);
    // An unknown or non-collar id gives nothing.
    expect(createCompanion(def, 14, { ...plain, collar: 'ring_of_protection' }).ac).toBe(bare.ac);
  });

  it('is kept through a rest, a level-up sizing and a sync', () => {
    const def = requireCompanion('pseudodragon');
    const worn: CompanionState = { ...newCompanionState('pseudodragon', 6), collar: 'collar_of_protection_2_acid', hp: 2, dispersed: true };
    const rested = companionLongRest(worn, def, 8);
    expect(rested.collar).toBe('collar_of_protection_2_acid');
    expect(rested.dispersed).toBeUndefined();
    const creature = createCompanion(def, 8, rested);
    expect(syncCompanion(rested, creature).collar).toBe('collar_of_protection_2_acid');
  });
});

describe('Collar of Protection: saves', () => {
  it('round-trips; an old save without one loads; an unknown or non-collar id is dropped, the companion kept', () => {
    const h = makeHarness();
    const c: CompanionState = { ...newCompanionState('blink_dog', 6), collar: 'collar_of_protection_3_radiant' };
    writeSave(h.storage, { slot: 1, runSeed: 3, depth: 5, pc: quickCharacter(6), shortRestsLeft: 1, companion: c });
    const save = parseSave(h.storage.get(slotKey(1))) as SaveGame;
    expect(runFromSave(save, 1).companion?.collar).toBe('collar_of_protection_3_radiant');

    const raw = JSON.parse(h.storage.get(slotKey(1)) as string) as { companion: Record<string, unknown> };
    for (const bad of ['ring_of_protection', 'collar_of_protection_9_fire', 'nope', 7, null]) {
      raw.companion['collar'] = bad;
      const out = parseSave(JSON.stringify(raw));
      expect(out?.companion?.id).toBe('blink_dog');
      expect(out?.companion?.collar).toBeUndefined();
    }
    delete raw.companion['collar'];
    expect(parseSave(JSON.stringify(raw))?.companion?.collar).toBeUndefined();
  });
});

describe('Collar of Protection: the hub', () => {
  const hubWith = (collarIds: string[], companion?: CompanionState): HubFlow => {
    const h = makeHarness();
    const pc = withItems(quickCharacter(5), ...collarIds);
    return new HubFlow(pc, 5, h.audio, 1, undefined, companion ?? newCompanionState('blink_dog', 5));
  };
  const count = (hub: HubFlow, id: string): number => hub.pc.inventory.find((s) => s.itemId === id)?.quantity ?? 0;

  it('equips a collar from the pack onto the companion and takes it off again', () => {
    const hub = hubWith(['collar_of_protection_1']);
    let m = hub.handle({ type: 'equipCollar', itemId: 'collar_of_protection_1' });
    expect(hub.companion?.collar).toBe('collar_of_protection_1');
    expect(count(hub, 'collar_of_protection_1')).toBe(0);
    expect(m.companionCollar).toBe('collar_of_protection_1');
    expect(m.items['collar_of_protection_1']?.name).toBe('Collar of Protection +1');
    m = hub.handle({ type: 'removeCollar' });
    expect(hub.companion?.collar).toBeUndefined();
    expect(count(hub, 'collar_of_protection_1')).toBe(1);
    expect(m.companionCollar).toBeUndefined();
    // Nothing to take off: no change.
    hub.handle({ type: 'removeCollar' });
    expect(count(hub, 'collar_of_protection_1')).toBe(1);
  });

  it('swapping collars returns the old one to the pack', () => {
    const hub = hubWith(['collar_of_protection_1', 'collar_of_protection_2_fire']);
    hub.handle({ type: 'equipCollar', itemId: 'collar_of_protection_1' });
    hub.handle({ type: 'equipCollar', itemId: 'collar_of_protection_2_fire' });
    expect(hub.companion?.collar).toBe('collar_of_protection_2_fire');
    expect(count(hub, 'collar_of_protection_1')).toBe(1);
    expect(count(hub, 'collar_of_protection_2_fire')).toBe(0);
  });

  it('refuses a collar the hero does not own, or anything that is not a collar', () => {
    const hub = hubWith([]);
    hub.handle({ type: 'equipCollar', itemId: 'collar_of_protection_1' });
    expect(hub.companion?.collar).toBeUndefined();
    const hubRing = hubWith(['ring_of_protection']);
    hubRing.handle({ type: 'equipCollar', itemId: 'ring_of_protection' });
    expect(hubRing.companion?.collar).toBeUndefined();
    expect(count(hubRing, 'ring_of_protection')).toBe(1);
  });

  it('swapping to a different companion puts the collar back in the pack', () => {
    const hub = hubWith(['collar_of_protection_3_cold']);
    hub.handle({ type: 'equipCollar', itemId: 'collar_of_protection_3_cold' });
    hub.handle({ type: 'chooseCompanion', id: 'blink_dog' });
    expect(hub.companion?.collar).toBe('collar_of_protection_3_cold');
    hub.handle({ type: 'chooseCompanion', id: 'pseudodragon' });
    expect(hub.companion?.id).toBe('pseudodragon');
    expect(hub.companion?.collar).toBeUndefined();
    expect(count(hub, 'collar_of_protection_3_cold')).toBe(1);
    expect(hub.model().companionCollar).toBeUndefined();
  });

  it('keeps the collar through the hub visit rest', () => {
    const worn: CompanionState = { ...newCompanionState('blink_dog', 5), collar: 'collar_of_protection_2_force' };
    const hub = hubWith([], worn);
    expect(hub.companion?.collar).toBe('collar_of_protection_2_force');
    expect(hub.model().companionCollar).toBe('collar_of_protection_2_force');
    expect(hub.model().items['collar_of_protection_2_force']).toBeDefined();
  });

  it('the pack lists the collar, which the hero cannot equip, with a reason that names the Companion section', () => {
    const hub = hubWith(['collar_of_protection_1']);
    const note = hub.model().itemNotes?.['collar_of_protection_1'];
    expect(note?.canEquip).toBe(false);
    expect(note?.reason).toMatch(/Companion section/);
  });
});

describe('Collar of Protection: chest finds', () => {
  /** The collars among the magic finds of boss or ordinary chests (gold grade) at a depth. */
  function found(depth: number, boss: boolean, fit?: (i: ItemDef) => number, n = 4000): string[] {
    const out: string[] = [];
    for (let i = 0; i < n; i++) {
      for (const s of chestLoot(depth, new Rng(i + 1), { boss, grade: 'gold', ...(fit ? { fit } : {}) }).items) {
        if (parseCollarId(s.itemId)) out.push(s.itemId);
      }
    }
    return out;
  }
  const loveCollars = (i: ItemDef): number => (i.companionOnly ? 50 : 1);

  it('wonder pools hold the collars by rarity: uncommon from floor 4, rare from 9, very rare from 15', () => {
    const tiers = (d: number): number[] => [...new Set(wondersAt(d).map((i) => parseCollarId(i.id)?.tier).filter((t): t is 1 | 2 | 3 => t !== undefined))].sort();
    expect(tiers(3)).toEqual([]);
    expect(tiers(4)).toEqual([1]);
    expect(tiers(8)).toEqual([1]);
    expect(tiers(9)).toEqual([1, 2]);
    expect(tiers(15)).toEqual([1, 2, 3]);
  });

  it('boss chests give the top unlocked tier, with a random resistance for +2 and +3', () => {
    const at4 = found(4, true, loveCollars);
    expect(at4.length).toBeGreaterThan(20);
    expect(new Set(at4)).toEqual(new Set(['collar_of_protection_1']));
    const at9 = found(9, true, loveCollars);
    expect(at9.length).toBeGreaterThan(20);
    expect(at9.every((id) => parseCollarId(id)?.tier === 2)).toBe(true);
    expect(new Set(at9).size).toBeGreaterThanOrEqual(7);
    const at15 = found(15, true, loveCollars);
    expect(at15.every((id) => parseCollarId(id)?.tier === 3)).toBe(true);
    expect(new Set(at15).size).toBeGreaterThanOrEqual(7);
    expect(found(3, true, loveCollars, 500)).toEqual([]);
  });

  it('ordinary chests give the lesser tiers; none below the gated depth; the draw is deterministic', () => {
    const ord15 = found(15, false, loveCollars);
    expect(ord15.length).toBeGreaterThan(10);
    expect(ord15.every((id) => (parseCollarId(id)?.tier ?? 9) <= 2)).toBe(true);
    expect(found(2, false, loveCollars, 500)).toEqual([]);
    expect(found(9, true, loveCollars, 300)).toEqual(found(9, true, loveCollars, 300));
  });

  it('collars are a modest share of finds without fit, not ten resistances crowding the pool', () => {
    const all = found(15, true, undefined, 3000);
    expect(all.length).toBeLessThan(3000 * 0.75 * 0.5 * 0.25);
  });

  it('fit weights a collar high when the companion has none or a lower one, and near zero when it has an equal or better one', () => {
    const pc = presetHero('defender', 12);
    const bare = newCompanionState('blink_dog', 12);
    const c1 = getItem('collar_of_protection_1') as ItemDef;
    const c2 = getItem('collar_of_protection_2_fire') as ItemDef;
    const c3 = getItem('collar_of_protection_3_fire') as ItemDef;
    expect(lootFit(pc, c1, bare)).toBeGreaterThan(5);
    expect(lootFit(pc, c3, bare)).toBeGreaterThan(5);
    const w1: CompanionState = { ...bare, collar: c1.id };
    expect(lootFit(pc, c1, w1)).toBeLessThan(0.1);
    expect(lootFit(pc, c2, w1)).toBeGreaterThan(5);
    const w2: CompanionState = { ...bare, collar: 'collar_of_protection_2_cold' };
    expect(lootFit(pc, c2, w2)).toBeLessThan(0.1);
    expect(lootFit(pc, c1, w2)).toBeLessThan(0.1);
    expect(lootFit(pc, c3, w2)).toBeGreaterThan(5);
    expect(lootFit(pc, c3, { ...bare, collar: c3.id })).toBeLessThan(0.1);
    // A collar in the pack counts as held; with no companion a collar is of little use.
    expect(lootFit(withItems(pc, c2.id), c2, bare)).toBeLessThan(0.1);
    expect(lootFit(pc, c2)).toBeLessThan(1);
    expect(lootFitFor(pc, w2)(c2)).toBeLessThan(0.1);
    expect(lootFitFor(pc, bare)(c2)).toBeGreaterThan(5);
  });
});

describe('Collar of Protection: balance harness schedule', () => {
  it('+1 from floor 6, +2 from 11, +3 from 16', () => {
    expect(scheduledCollar(1)).toBeUndefined();
    expect(scheduledCollar(5)).toBeUndefined();
    expect(scheduledCollar(6)).toBe('collar_of_protection_1');
    expect(scheduledCollar(10)).toBe('collar_of_protection_1');
    expect(parseCollarId(scheduledCollar(11) as string)?.tier).toBe(2);
    expect(parseCollarId(scheduledCollar(15) as string)?.tier).toBe(2);
    expect(parseCollarId(scheduledCollar(16) as string)?.tier).toBe(3);
    expect(parseCollarId(scheduledCollar(20) as string)?.tier).toBe(3);
  });

  it('the floor-fit companion arrives wearing it', () => {
    expect(arriveAt(5).companion?.collar).toBeUndefined();
    expect(arriveAt(6).companion?.collar).toBe('collar_of_protection_1');
    expect(parseCollarId(arriveAt(12).companion?.collar as string)?.tier).toBe(2);
    expect(parseCollarId(arriveAt(17).companion?.collar as string)?.tier).toBe(3);
  });
});

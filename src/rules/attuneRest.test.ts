import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ATTUNEMENT_LIMIT, type ItemDef, type PlayerCharacter } from '../core/types';
import { applyGearIntent } from '../game/gear';
import { attuneItem, createCharacter, equipItem, removeWorn, unattuneItem } from './character';
import { resetItemCatalog, setItemCatalog } from './items';
import { FIXTURE_ITEMS, makeBuild } from './testing/fixtures';

const slots = ['cloak', 'belt', 'head', 'neck'] as const;
const ITEMS: ItemDef[] = slots.map((slot) => ({
  id: `${slot}_x`,
  name: `${slot}_x`,
  kind: 'wondrous',
  description: slot,
  cost: 100,
  slot,
  attunement: true,
  passives: [{ type: 'acBonus', amount: 1 }],
}));

beforeAll(() => setItemCatalog([...FIXTURE_ITEMS, ...ITEMS]));
afterAll(() => resetItemCatalog());

const owner = (): PlayerCharacter => {
  const pc = createCharacter(makeBuild());
  return { ...pc, inventory: [...pc.inventory, ...ITEMS.map((i) => ({ itemId: i.id, quantity: 1 }))] };
};
const REST = { resting: true };

describe('attunement only during a rest', () => {
  it('is refused outside a rest, allowed during one', () => {
    expect(() => attuneItem(owner(), 'cloak_x')).toThrow('Attune during a rest.');
    expect(() => attuneItem(owner(), 'cloak_x', { resting: false })).toThrow();
    expect(attuneItem(owner(), 'cloak_x', REST).attuned).toEqual(['cloak_x']);
    const done = attuneItem(owner(), 'cloak_x', REST);
    expect(() => unattuneItem(done, 'cloak_x')).toThrow('Attune during a rest.');
    expect(unattuneItem(done, 'cloak_x', REST).attuned).toEqual([]);
  });

  it('still holds the limit of three during a rest', () => {
    let pc = owner();
    for (const i of ITEMS.slice(0, ATTUNEMENT_LIMIT)) pc = attuneItem(pc, i.id, REST);
    expect(() => attuneItem(pc, 'neck_x', REST)).toThrow();
  });

  it('equipping outside a rest does not attune; at a rest it does', () => {
    expect(equipItem(owner(), 'cloak_x').attuned ?? []).toEqual([]);
    expect(equipItem(owner(), 'cloak_x', REST).attuned).toEqual(['cloak_x']);
  });

  it('taking off an attuned item keeps it attuned', () => {
    const pc = removeWorn(equipItem(owner(), 'cloak_x', REST), 'cloak_x');
    expect(pc.attuned).toEqual(['cloak_x']);
  });

  it('gear intents: refused outside a rest, fine in the hub or a rest; equip says to attune later', () => {
    const pc = owner();
    expect(() => applyGearIntent(pc, undefined, { type: 'attune', itemId: 'cloak_x' })).toThrow('Attune during a rest.');
    expect(applyGearIntent(pc, undefined, { type: 'attune', itemId: 'cloak_x' }, REST).pc.attuned).toEqual(['cloak_x']);
    const eq = applyGearIntent(pc, undefined, { type: 'equip', itemId: 'cloak_x' });
    expect(eq.notice).toBe('Attune it at your next rest.');
    expect(eq.pc.attuned ?? []).toEqual([]);
  });
});

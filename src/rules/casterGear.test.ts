import { describe, expect, it } from 'vitest';
import { ATTUNEMENT_LIMIT, type PlayerCharacter } from '../core/types';
import { MAGIC_ITEMS, ringProtectionId, rodId } from '../data/magicItems';
import { clericBuild, warlockBuild } from '../balance/builds';
import { applyLevelUp, computeAc, createCharacter, previewLevelUp, suggestedLevelChoices, toCreature } from './character';
import { scheduledWornFor } from './gearBuild';
import { getItem } from './items';
import { lootFit } from './lootFit';

const levelTo = (pc: PlayerCharacter, level: number): PlayerCharacter => {
  let p = pc;
  while (p.level < level && previewLevelUp(p)) p = applyLevelUp(p, suggestedLevelChoices(p));
  return p;
};
const warlock = createCharacter(warlockBuild('a'));
const cleric = createCharacter(clericBuild('a'));
const worn = (pc: PlayerCharacter, level: number): string[] => scheduledWornFor({ ...pc, level });

describe('caster gear schedule: Rings of Protection and the Amulet of Health', () => {
  it('defines the +2 and +3 rings (HOUSE RULE) with matching AC and save bonuses', () => {
    expect(MAGIC_ITEMS.filter((i) => i.id.startsWith('ring_of_protection')).map((i) => i.id)).toEqual([1, 2, 3].map((t) => ringProtectionId(t as 1 | 2 | 3)));
    for (const t of [1, 2, 3] as const) {
      const it = getItem(ringProtectionId(t))!;
      expect(it.passives).toEqual([{ type: 'acBonus', amount: t }, { type: 'saveBonus', amount: t }]);
      expect(it.attunement).toBe(true);
      if (t > 1) expect(it.description).toContain('HOUSE RULE');
    }
    expect(getItem(ringProtectionId(2))!.rarity).toBe('rare');
    expect(getItem(ringProtectionId(3))!.rarity).toBe('veryRare');
  });

  it('the warlock: ring from 4 with the rod, +2 at 9, +3 at 15, amulet from 8; never over the attunement limit', () => {
    expect(worn(warlock, 3)).toEqual([]);
    expect(worn(warlock, 4)).toEqual([ringProtectionId(1), rodId(1)]);
    expect(worn(warlock, 5)).toEqual(['cloak_of_protection', ringProtectionId(1), rodId(1)]);
    expect(worn(warlock, 8)).toEqual([ringProtectionId(1), 'amulet_of_health', rodId(1)]);
    expect(worn(warlock, 9)).toEqual([ringProtectionId(2), 'amulet_of_health', rodId(2)]);
    expect(worn(warlock, 15)).toEqual(['amulet_of_health', rodId(3), 'staff_of_power']); // the Staff takes the Ring's place from 11 (casterVeryRare.test.ts)
    for (let l = 1; l <= 20; l++) expect(worn(warlock, l).filter((id) => getItem(id)?.attunement).length).toBeLessThanOrEqual(ATTUNEMENT_LIMIT);
  });

  it('the cleric: ring from 4, cloak from 5, amulet from 8 (Luckstone dropped), no belts', () => {
    expect(worn(cleric, 4)).toEqual([ringProtectionId(1)]);
    expect(worn(cleric, 7)).toEqual(['cloak_of_protection', 'stone_of_good_luck', ringProtectionId(1)]);
    expect(worn(cleric, 8)).toEqual(['cloak_of_protection', ringProtectionId(1), 'amulet_of_health']);
    expect(worn(cleric, 9)).toContain(ringProtectionId(2));
    expect(worn(cleric, 15)).toContain(ringProtectionId(3));
    for (let l = 1; l <= 20; l++) expect(worn(cleric, l).filter((id) => getItem(id)?.attunement).length).toBeLessThanOrEqual(ATTUNEMENT_LIMIT);
  });

  it('martial schedules are unchanged (the +1 ring only from 10)', () => {
    const fighter = createCharacter(clericBuild('a'));
    fighter.build = { ...fighter.build, classId: 'fighter' };
    expect(scheduledWornFor({ ...fighter, level: 4 })).not.toContain(ringProtectionId(1));
  });

  it('a worn ring adds its bonus to AC and to saves', () => {
    const base = levelTo(cleric, 4);
    const ac0 = computeAc(base);
    for (const t of [1, 2, 3] as const) {
      const pc: PlayerCharacter = { ...base, inventory: [...base.inventory, { itemId: ringProtectionId(t), quantity: 1 }], worn: { ring: ringProtectionId(t) }, attuned: [ringProtectionId(t)] };
      expect(computeAc(pc)).toBe(ac0 + t);
      expect(toCreature(pc, { x: 0, y: 0 }).resources['_saveBonus']?.current).toBe(t);
    }
  });

  it('the amulet sets Constitution to 19 and raises hit points', () => {
    const base = levelTo(warlock, 8);
    const plain = toCreature(base, { x: 0, y: 0 });
    const pc: PlayerCharacter = { ...base, worn: { neck: 'amulet_of_health' }, attuned: ['amulet_of_health'] };
    const c = toCreature(pc, { x: 0, y: 0 });
    expect(plain.abilities.con).toBeLessThan(19);
    expect(c.abilities.con).toBe(19);
    expect(c.maxHp - plain.maxHp).toBe((4 - Math.floor((plain.abilities.con - 10) / 2)) * base.level);
  });

  it('loot favours the higher rings for casters', () => {
    const ring3 = getItem(ringProtectionId(3))!;
    expect(lootFit(levelTo(cleric, 9), ring3)).toBeGreaterThan(lootFit({ ...levelTo(cleric, 9), build: { ...cleric.build, classId: 'fighter' } }, ring3));
  });
});

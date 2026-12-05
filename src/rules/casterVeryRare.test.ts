import { describe, expect, it } from 'vitest';
import { ATTUNEMENT_LIMIT, type PlayerCharacter } from '../core/types';
import { ringProtectionId, rodId, warMageId } from '../data/magicItems';
import { clericBuild, warlockBuild, wizardKnightBuild, heroBuild } from '../balance/builds';
import { applyLevelUp, computeAc, createCharacter, previewLevelUp, suggestedLevelChoices, toCreature } from './character';
import { scheduledWornFor } from './gearBuild';
import { getItem } from './items';
import { lootFit } from './lootFit';
import { canAttuneTo } from './passives';
import { itemIconFor } from '../ui/itemIcons';

const levelTo = (pc: PlayerCharacter, level: number): PlayerCharacter => {
  let p = pc;
  while (p.level < level && previewLevelUp(p)) p = applyLevelUp(p, suggestedLevelChoices(p));
  return p;
};
const warlock = createCharacter(warlockBuild('a'));
const cleric = createCharacter(clericBuild('a'));
const knight = createCharacter(wizardKnightBuild('a'));
const fighter = createCharacter(heroBuild('a'));
const worn = (pc: PlayerCharacter, level: number): string[] => scheduledWornFor({ ...pc, level });
const wear = (pc: PlayerCharacter, ids: string[]): PlayerCharacter => {
  const w: Record<string, string> = {};
  const inv = [...pc.inventory];
  for (const id of ids) {
    inv.push({ itemId: id, quantity: 1 });
    const slot = getItem(id)?.slot;
    if (slot) w[slot] = id;
  }
  return { ...pc, inventory: inv, worn: w, attuned: ids };
};
const zero = { x: 0, y: 0 };

describe('very rare and legendary caster items', () => {
  it('have the SRD rarities and attunement by a spellcaster (HOUSE RULE)', () => {
    const want: [string, string][] = [
      ['staff_of_power', 'veryRare'], ['staff_of_the_magi', 'legendary'], ['robe_of_the_archmagi', 'legendary'], ['ring_of_spell_turning', 'legendary'],
      ['mantle_of_spell_resistance', 'rare'], ['ioun_stone_regeneration', 'legendary'], [warMageId(1), 'uncommon'], [warMageId(2), 'rare'], [warMageId(3), 'veryRare'],
    ];
    for (const [id, rarity] of want) {
      const it = getItem(id)!;
      expect(it, id).toBeDefined();
      expect(it.rarity, id).toBe(rarity);
      expect(it.attunement, id).toBe(true);
    }
    for (const id of ['staff_of_power', 'staff_of_the_magi', 'robe_of_the_archmagi', warMageId(3)]) {
      expect(getItem(id)!.description).toContain('HOUSE RULE');
      expect(canAttuneTo(cleric, getItem(id)!)).toBe(true);
      expect(canAttuneTo(warlock, getItem(id)!)).toBe(true);
      expect(canAttuneTo(knight, getItem(id)!)).toBe(true);
      expect(canAttuneTo(fighter, getItem(id)!)).toBe(false);
    }
  });

  it('all resolve to an icon', () => {
    for (const id of ['staff_of_power', 'staff_of_the_magi', 'robe_of_the_archmagi', 'ring_of_spell_turning', 'mantle_of_spell_resistance', 'ioun_stone_regeneration', warMageId(2)]) {
      expect(itemIconFor(getItem(id)!), id).toBeDefined();
    }
  });

  it('the Staff of Power gives +2 AC and saves and casts four spells', () => {
    const base = levelTo(cleric, 11);
    const pc = wear(base, ['staff_of_power']);
    expect(computeAc(pc)).toBe(computeAc(base) + 2);
    const c = toCreature(pc, zero);
    expect(c.resources['_saveBonus']?.current).toBe(2);
    expect(c.actions.filter((a) => a.id.startsWith('itemspell_staff_of_power_')).length).toBe(4);
  });

  it('spell attack bonuses raise the spell attack but not the DC; the Rod and the Robe raise both', () => {
    const base = levelTo(warlock, 11);
    const atk = (pc: PlayerCharacter): number => toCreature(pc, zero).actions.find((a) => a.id === 'spell_eldritch_blast')?.attack?.bonus ?? -99;
    const a0 = atk(base);
    expect(a0).toBeGreaterThan(-99);
    expect(atk(wear(base, ['staff_of_power']))).toBe(a0 + 2);
    expect(atk(wear(base, [warMageId(3)]))).toBe(a0 + 3);
    expect(atk(wear(base, [rodId(2)]))).toBe(a0 + 2);
  });

  it('the Robe of the Archmagi: +2 spell attack, advantage on saves against spells, AC 15 + Dex', () => {
    const base = levelTo(warlock, 17);
    const pc = wear(base, ['robe_of_the_archmagi']);
    const c = toCreature(pc, zero);
    expect(c.resources['_magicResistance']).toBeDefined();
    const dex = Math.floor((toCreature(base, zero).abilities.dex - 10) / 2);
    expect(computeAc(pc)).toBeGreaterThanOrEqual(15 + dex);
    expect(computeAc(pc)).toBeGreaterThan(computeAc(base));
    const atk = (cr: typeof c): number => cr.actions.find((a) => a.id === 'spell_eldritch_blast')?.attack?.bonus ?? -99;
    expect(atk(c) - atk(toCreature(base, zero))).toBe(2);
  });

  it('Ring of Spell Turning, Mantle and Staff of the Magi give advantage on saves against spells', () => {
    const base = levelTo(cleric, 12);
    for (const id of ['ring_of_spell_turning', 'mantle_of_spell_resistance', 'staff_of_the_magi']) {
      const c = toCreature(wear(base, [id]), zero);
      expect(c.resources['_magicResistance'], id).toBeDefined();
      expect(c.resources['_spellWard'], id).toBeUndefined();
    }
    expect(toCreature(base, zero).resources['_magicResistance']).toBeUndefined();
  });

  it('Wand of the War Mage and Ioun Stone of Regeneration have their effects', () => {
    expect(getItem(warMageId(3))!.passives).toEqual([{ type: 'spellAttackBonus', amount: 3 }]);
    expect(getItem('ioun_stone_regeneration')!.passives).toEqual([{ type: 'regeneration', amount: 2 }]);
  });

  it('schedule: cleric gets the Staff of Power from 11 and the Robe from 17 (Amulet given up)', () => {
    expect(worn(cleric, 10)).not.toContain('staff_of_power');
    expect(worn(cleric, 11)).toEqual([ringProtectionId(2), 'amulet_of_health', 'staff_of_power']);
    expect(worn(cleric, 16)).toEqual([ringProtectionId(3), 'amulet_of_health', 'staff_of_power']);
    expect(worn(cleric, 17)).toEqual([ringProtectionId(3), 'staff_of_power', 'robe_of_the_archmagi']);
    expect(worn(cleric, 20)).toEqual([ringProtectionId(3), 'staff_of_power', 'robe_of_the_archmagi']);
  });

  it("schedule: warlock keeps the Rod, takes the Staff in the Ring's place from 11, the Robe in the Amulet's from 17", () => {
    expect(worn(warlock, 10)).toEqual([ringProtectionId(2), 'amulet_of_health', rodId(2)]);
    expect(worn(warlock, 11)).toEqual(['amulet_of_health', rodId(2), 'staff_of_power']);
    expect(worn(warlock, 16)).toEqual(['amulet_of_health', rodId(3), 'staff_of_power']);
    expect(worn(warlock, 17)).toEqual([rodId(3), 'staff_of_power', 'robe_of_the_archmagi']);
  });

  it('never more than three attunements, and every id exists', () => {
    for (const pc of [cleric, warlock]) {
      for (let l = 1; l <= 20; l++) {
        const ids = worn(pc, l);
        for (const id of ids) expect(getItem(id), id).toBeDefined();
        expect(ids.filter((id) => getItem(id)?.attunement).length).toBeLessThanOrEqual(ATTUNEMENT_LIMIT);
      }
    }
  });

  it('martial schedules do not change', () => {
    for (let l = 1; l <= 20; l++) expect(scheduledWornFor({ ...fighter, level: l })).not.toContain('staff_of_power');
  });

  it('loot: casters can draw the caster items; a fighter cannot attune and never draws them', () => {
    const c = levelTo(cleric, 14);
    const w = levelTo(warlock, 14);
    const k = levelTo(knight, 14);
    const f = levelTo(fighter, 14);
    for (const id of ['staff_of_power', 'robe_of_the_archmagi']) {
      const it = getItem(id)!;
      expect(lootFit(f, it), id).toBe(0);
      for (const pc of [c, w, k]) expect(lootFit(pc, it), id).toBeGreaterThan(0.1);
    }
    expect(lootFit(c, getItem(warMageId(2))!)).toBeGreaterThan(lootFit(f, getItem(warMageId(2))!));
  });
});

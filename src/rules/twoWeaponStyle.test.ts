import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { computeAc, createCharacter, stepUpDie, toCreature } from './character';
import { resetItemCatalog, setItemCatalog } from './items';
import { FIXTURE_ITEMS, makeBuild } from './testing/fixtures';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

const hero = (style: string) => createCharacter(makeBuild({ choices: { fightingStyle: style, startingKit: 'd' } }));

describe('Two-Weapon Fighting house rules', () => {
  it('steps dice up one size', () => {
    expect(stepUpDie('1d4')).toBe('1d6');
    expect(stepUpDie('1d6')).toBe('1d8');
    expect(stepUpDie('1d8')).toBe('1d10');
    expect(stepUpDie('1d12')).toBe('1d12');
  });

  it('gives +1 AC only with the style and a weapon in each hand', () => {
    const twf = hero('twoWeaponFighting');
    const oneHand = { ...twf, equipped: { ...twf.equipped, offHand: undefined } };
    const otherStyle = hero('archery');
    expect(computeAc(twf)).toBe(computeAc(oneHand) + 1);
    expect(computeAc(twf)).toBe(computeAc(otherStyle) + 1);
  });

  it('enlarges only the off-hand die', () => {
    const c = toCreature(hero('twoWeaponFighting'), { x: 1, y: 1 });
    expect(c.actions.find((a) => a.id === 'atk_shortsword')?.description).toContain('1d6');
    expect(c.actions.find((a) => a.id === 'offhand_scimitar')?.description).toContain('1d8');
    expect(toCreature(hero('archery'), { x: 1, y: 1 }).actions.find((a) => a.id === 'offhand_scimitar')?.description).toContain('1d6');
  });
});

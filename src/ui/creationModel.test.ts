import { describe, expect, it } from 'vitest';
import type { ClassInfo } from '../core/types';
import { getCreationOptions } from '../rules';
import { classCards, kitIdsForStyle, kitsOf, planFor, skinChoiceFor, stylesOf } from './creationModel';

const fighter = (): ClassInfo => getCreationOptions().classes.find((c) => c.id === 'fighter') as ClassInfo;

const twoSubclasses = (): ClassInfo => ({
  ...structuredClone(fighter()),
  subclasses: [
    { id: 'champion', name: 'Champion', summary: 'Critical hits.' },
    { id: 'wizard_knight', name: 'Wizard Knight', summary: 'Spells in armor.', castingAbility: 'int' },
  ],
});
const paladin = (): ClassInfo => ({
  ...structuredClone(fighter()),
  id: 'paladin',
  name: 'Paladin',
  castingAbility: 'cha',
  subclasses: [{ id: 'devotion', name: 'Devotion', summary: 'Light.' }],
});

describe('class cards', () => {
  it('the real data: the seven class cards', () => {
    const cards = classCards(getCreationOptions().classes);
    expect(cards.map((c) => c.title)).toEqual(['Fighter · Champion', 'Fighter · Wizard Knight', 'Paladin', 'Ranger', 'Cleric', 'Warlock · Fiend Patron', 'Warlock · The Bound Blade']);
    expect(cards.map((c) => c.subclassId).slice(0, 4)).toEqual(['champion', 'wizard_knight', 'devotion', 'hunter']);
  });

  it('a class with two subclasses gets one card per pair, titled "Class · Subclass"', () => {
    const cards = classCards([twoSubclasses()]);
    expect(cards.map((c) => c.title)).toEqual(['Fighter · Champion', 'Fighter · Wizard Knight']);
    expect(cards.map((c) => c.subclassId)).toEqual(['champion', 'wizard_knight']);
    expect(new Set(cards.map((c) => c.key)).size).toBe(2);
    expect(cards.every((c) => c.classId === 'fighter')).toBe(true);
  });

  it('a second class with one subclass shows just its name, subtitle = subclass name', () => {
    const cards = classCards([twoSubclasses(), paladin()]);
    expect(cards.map((c) => c.title)).toEqual(['Fighter · Champion', 'Fighter · Wizard Knight', 'Paladin']);
    expect(cards[2]).toMatchObject({ classId: 'paladin', subclassId: 'devotion', subtitle: 'Devotion' });
  });

  it('a class without subclasses is a plain card', () => {
    const plain = { ...fighter(), id: 'x', name: 'Plain' };
    delete plain.subclasses;
    expect(classCards([plain])).toEqual([{ key: 'class-x', classId: 'x', title: 'Plain' }]);
  });
});

describe('style and kit model', () => {
  it('styles come from the class and each maps to its kit', () => {
    const f = fighter();
    expect(stylesOf(f).map((s) => s.id)).toContain('twoWeaponFighting');
    expect(kitIdsForStyle(f, 'defense')[0]).toBe('a');
    expect(kitIdsForStyle(f, 'dueling')[0]).toBe('a');
    expect(kitIdsForStyle(f, 'greatWeaponFighting')[0]).toBe('b');
    expect(kitIdsForStyle(f, 'archery')[0]).toBe('c');
    expect(kitIdsForStyle(f, 'twoWeaponFighting')[0]).toBe('d');
    expect(kitsOf(f).map((k) => k.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('falls back to every kit for an unmapped style or a class without styles', () => {
    const f = fighter();
    expect(kitIdsForStyle(f, 'bogus')).toEqual(['a', 'b', 'c', 'd']);
    expect(kitIdsForStyle(f, undefined)).toEqual(['a', 'b', 'c', 'd']);
    expect(kitIdsForStyle({ ...f, styles: [], styleKits: {} }, undefined)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('the default plan follows the style and the casting ability of the card', () => {
    const wk = twoSubclasses();
    expect(planFor(wk, 'champion', 'defense').abilities).toMatchObject({ str: 15, con: 14, dex: 13 });
    expect(planFor(wk, 'wizard_knight', 'defense').abilities).toMatchObject({ str: 15, con: 14, int: 13 });
    expect(planFor(paladin(), 'devotion', 'greatWeaponFighting').abilities).toMatchObject({ cha: 13 });
    expect(planFor(fighter(), 'champion', 'archery').increases).toEqual({ dex: 1, con: 2 });
    expect(planFor(fighter(), 'champion', 'twoWeaponFighting').increases).toEqual({ dex: 1, con: 2 });
  });
});

describe('skin choice in creation', () => {
  it('follows the face until the player picks a tone, then keeps their pick', () => {
    expect(skinChoiceFor('human', 'hero_human_2', undefined, false)).toBe('pale');
    expect(skinChoiceFor('human', 'hero_human_10', 'pale', false)).toBe('brown');
    expect(skinChoiceFor('human', 'hero_human_10', 'olive', true)).toBe('olive');
  });
  it('drops a picked tone that does not belong to the species, and has none for the fur folk', () => {
    expect(skinChoiceFor('orc', 'hero_orc_1', 'olive', true)).toBe('olive');
    expect(skinChoiceFor('orc', 'hero_orc_1', 'tan', true)).toBe('grass');
    expect(skinChoiceFor('whiskerfolk', 'hero_whiskerfolk_1', 'tan', true)).toBeUndefined();
    expect(skinChoiceFor('human', 'unknown', undefined, false)).toBe('fair');
  });
});

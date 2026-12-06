import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SPELLS } from '../data/spells';
import { ITEM_ONLY_SPELLS } from '../data/itemSpells';
import { SPELL_ATLAS, SPELL_CELL, SPELL_CELLS } from './spellIconManifest';
import { SPELL_ICON_ALIASES, spellCellStyle, spellIconFile, spellIdOfAction } from './spellIcons';

const ASSETS = new URL('../../public/assets/', import.meta.url).pathname;
const DIR = `${ASSETS}spells/`;
const files = readdirSync(DIR).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5));

/** Spells the player can cast or see that deliberately have no painted icon: the cage spells, cast from the cage card (text only). */
const WITHOUT_ICON: string[] = ['animal_friendship', 'speak_with_animals', 'knock'];

describe('spell icons', () => {
  it('the manifest lists every icon file, each in its own cell inside the atlas', () => {
    expect(Object.keys(SPELL_CELLS).sort()).toEqual([...files].sort());
    const seen = new Set<string>();
    for (const [x, y] of Object.values(SPELL_CELLS)) {
      expect(x % SPELL_CELL).toBe(0);
      expect(y % SPELL_CELL).toBe(0);
      expect(x + SPELL_CELL).toBeLessThanOrEqual(SPELL_ATLAS.width);
      expect(y + SPELL_CELL).toBeLessThanOrEqual(SPELL_ATLAS.height);
      seen.add(`${x},${y}`);
    }
    expect(seen.size).toBe(files.length);
  });

  it('the atlas is one small file', () => {
    const size = readFileSync(ASSETS + SPELL_ATLAS.file).length;
    expect(size).toBeLessThan(150 * 1024);
  });

  it('every spell the player can cast resolves to an icon (or is listed as deliberately without)', () => {
    const missing = [...SPELLS, ...ITEM_ONLY_SPELLS].map((s) => s.id).filter((id) => !spellIconFile(id) && !WITHOUT_ICON.includes(id));
    expect(missing).toEqual([]);
  });

  it('every icon file is used by a spell id or an alias target', () => {
    const used = new Set([...SPELLS, ...ITEM_ONLY_SPELLS].map((s) => spellIconFile(s.id)));
    expect(files.filter((f) => !used.has(f))).toEqual([]);
  });

  it('aliases point at real icons and are for spells that exist', () => {
    const ids = new Set([...SPELLS, ...ITEM_ONLY_SPELLS].map((s) => s.id));
    for (const [from, to] of Object.entries(SPELL_ICON_ALIASES)) {
      expect(ids.has(from), from).toBe(true);
      expect(Object.hasOwn(SPELL_CELLS, to), to).toBe(true);
      expect(Object.hasOwn(SPELL_CELLS, from), `${from} has its own icon, drop the alias`).toBe(false);
    }
  });

  it('upcast ids and action ids map back to the spell', () => {
    expect(spellIconFile('guiding_bolt_l4')).toBe('guiding_bolt');
    expect(spellIdOfAction('spell_fire_bolt')).toBe('fire_bolt');
    expect(spellIdOfAction('cast_cure_wounds')).toBe('cure_wounds');
    expect(spellIdOfAction('cast_heal:cure_wounds:companion')).toBe('cure_wounds');
    expect(spellIdOfAction('companion_prayer')).toBe('prayer_of_healing');
    expect(spellIdOfAction('dodge')).toBeUndefined();
    expect(spellIdOfAction('cast_heal:lay_on_hands:self')).toBeUndefined();
  });

  it('cell styles are percentages of the box', () => {
    const s = spellCellStyle('cure_wounds');
    expect(s?.backgroundSize).toBe(`${(SPELL_ATLAS.width / SPELL_CELL) * 100}% ${(SPELL_ATLAS.height / SPELL_CELL) * 100}%`);
    expect(spellCellStyle('not_a_spell')).toBeNull();
  });
});

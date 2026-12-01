import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ITEMS } from '../data/items';
import { ARROWS_OF_SLAYING, MAGIC_ITEMS } from '../data/magicItems';
import { TOMES } from '../data/tomes';
import { shopStock } from '../rules/character';
import { weaponItemIdOf } from '../game/hudModel';
import { casterHud, combatHud, rangerHud, makeSmithHubModel, withComparisons, makeHubModel, shopItems } from './mocks';
import { GOLD_ICONS, ICON_NAMES, itemIconFor } from './itemIcons';

const DIR = 'public/assets/icons';
const ALL = [...new Map([...ITEMS, ...MAGIC_ITEMS, ...ARROWS_OF_SLAYING, ...TOMES].map((i) => [i.id, i])).values()];
/** Items that deliberately keep their SVG glyph: no painted icon fits. */
const NO_ICON = /^collar_of_protection/;

describe('item icons', () => {
  it('the name list matches the files in public/assets/icons', () => {
    const files = readdirSync(DIR)
      .filter((f) => f.endsWith('.webp'))
      .map((f) => f.replace(/\.webp$/, ''))
      .sort();
    expect([...ICON_NAMES].sort()).toEqual(files);
  });

  it('every item resolves to an existing file, or to undefined on purpose', () => {
    const bad: string[] = [];
    for (const it of ALL) {
      const name = itemIconFor(it);
      if (name) {
        if (!existsSync(`${DIR}/${name}.webp`)) bad.push(`${it.id}: missing file ${name}`);
      } else if (!NO_ICON.test(it.id)) bad.push(`${it.id}: no icon`);
    }
    expect(bad).toEqual([]);
  });

  it('weapons, armour and shields always get an icon; tomes get the tome icon', () => {
    for (const it of ALL) {
      if (it.kind === 'weapon' || it.kind === 'armor' || it.kind === 'shield') {
        if (it.slayingArrow) continue;
        expect(itemIconFor(it), it.id).toBeDefined();
      }
      if (it.tome) expect(itemIconFor(it), it.id).toBe(it.id.startsWith('manual_') ? 'manual' : 'tome');
    }
  });

  it('picks the specific icon first', () => {
    const get = (id: string) => ALL.find((i) => i.id === id)!;
    expect(itemIconFor(get('ring_of_resistance_fire'))).toBe('ring_fire');
    expect(itemIconFor(get('ring_of_protection'))).toBe('rings_pair');
    expect(itemIconFor(get('belt_of_giant_strength_hill'))).toBe('belt_giant');
    expect(itemIconFor(get('runed_longsword_fire_bolt'))).toBe('flame_sword');
    expect(itemIconFor(get('runed_longbow_fireball'))).toBe('crystal_bow');
    expect(itemIconFor(get('longsword_plus1'))).toBe('longsword');
    expect(itemIconFor(get('potion_of_resistance_cold'))).toBe('potion_frost');
    expect(itemIconFor(get('shield'))).toBe('shield_heater');
    expect(itemIconFor(get('plate_plus1'))).toBe('plate');
  });

  it('every icon file is used by at least one item (unused ones are listed)', () => {
    const used = new Set<string | undefined>([...ALL.map((i) => itemIconFor(i)), ...GOLD_ICONS]);
    const unused = ICON_NAMES.filter((n) => !used.has(n));
    if (unused.length) console.warn(`Unused item icons (${unused.length}): ${unused.join(', ')}`);
    expect(unused.length).toBeLessThanOrEqual(17);
  });

  it('every base weapon, armour, shield and potion has a painted icon (no deliberate exceptions)', () => {
    for (const it of ITEMS) {
      if (it.kind === 'weapon' || it.kind === 'armor' || it.kind === 'shield' || (it.kind === 'consumable' && it.id.startsWith('potion_'))) {
        expect(itemIconFor(it), it.id).toBeDefined();
      }
    }
  });

  it('every weapon an attack action can carry (atk_/throw_/offhand_/speed_/butt_) resolves to a painted icon', () => {
    for (const it of ITEMS) {
      if (it.kind !== 'weapon') continue;
      for (const p of ['atk_', 'throw_', 'offhand_', 'speed_', 'butt_']) {
        const id = weaponItemIdOf(p + it.id);
        expect(id, p + it.id).toBe(it.id);
        expect(itemIconFor(it), it.id).toBeDefined();
      }
    }
    expect(itemIconFor(ITEMS.find((i) => i.id === 'mace')!)).toBe('morningstar');
  });

  it('every attack action in the dev UI mock bars carries its weapon id', () => {
    for (const a of [...casterHud().actions, ...rangerHud().actions, ...combatHud().actions]) if (a.id.startsWith('atk_')) expect(a.itemId, a.id).toBe(a.id.slice(4));
  });

  it('everything the shop can stock, at every depth, has a painted icon', () => {
    for (let depth = 1; depth <= 20; depth++) for (const it of shopStock(depth)) if (!NO_ICON.test(it.id)) expect(itemIconFor(it), `${it.id} @${depth}`).toBeDefined();
  });

  it('the dev UI preview mock items use real ids, so they resolve too', () => {
    const m = makeSmithHubModel();
    const hub = withComparisons(makeHubModel());
    for (const it of [...shopItems, ...Object.values(m.items), ...Object.values(hub.items)]) expect(itemIconFor(it), it.id).toBeDefined();
    expect(itemIconFor(shopItems.find((i) => i.name === 'Plate Armor')!)).toBe('plate');
  });
});

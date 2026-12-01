import { describe, expect, it } from 'vitest';
import { getItem } from '../rules';
import { itemIconFor } from '../ui/itemIcons';
import { weaponItemIdOf } from './hudModel';

describe('attack action icons', () => {
  it('resolves a weapon attack to the painted icon of that weapon', () => {
    const id = weaponItemIdOf('atk_shortsword');
    expect(id).toBe('shortsword');
    expect(itemIconFor(getItem(id as string) as never)).toBe('shortsword');
    expect(itemIconFor(getItem(weaponItemIdOf('atk_longbow') as string) as never)).toBe('longbow');
  });
  it('covers throw and off-hand attacks', () => {
    expect(weaponItemIdOf('throw_javelin')).toBe('javelin');
    expect(weaponItemIdOf('offhand_dagger')).toBe('dagger');
  });
  it('falls back to the glyph for unarmed, spells and unknown weapons', () => {
    expect(weaponItemIdOf('unarmed')).toBeUndefined();
    expect(weaponItemIdOf('atk_nonexistent')).toBeUndefined();
    expect(weaponItemIdOf('cast_fire_bolt')).toBeUndefined();
    expect(weaponItemIdOf('dodge')).toBeUndefined();
  });
});

import { describe, expect, it } from 'vitest';
import { themeForDepth } from '../core/themes';
import type { SaveSlotView } from '../core/types';
import { THEME_COLOUR, TITLE_COMPANIONS, TITLE_HEROES, backdropMode, continueSlot, floorBands, furthestFloor, newRunSlot } from './titleModel';
import { hasPortrait } from './portraits';

const empty = (slot: 1 | 2 | 3): SaveSlotView => ({ slot, state: 'empty' });
const filled = (slot: 1 | 2 | 3, depth: number, savedAt?: string): SaveSlotView => ({ slot, state: 'filled', hero: `H${slot}`, depth, ...(savedAt ? { savedAt } : {}) });

describe('title model', () => {
  it('has twenty floor bands, each in its theme colour', () => {
    const bands = floorBands();
    expect(bands).toHaveLength(20);
    expect(bands[0]!.floor).toBe(1);
    expect(bands[19]!.theme).toBe('lair');
    for (const b of bands) {
      expect(b.theme).toBe(themeForDepth(b.floor));
      expect(b.colour).toBe(THEME_COLOUR[b.theme]);
      expect(b.colour).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('finds the furthest floor over all saves', () => {
    expect(furthestFloor([empty(1), empty(2), empty(3)])).toBe(0);
    expect(furthestFloor([filled(1, 4), empty(2), filled(3, 11)])).toBe(11);
    expect(furthestFloor([{ slot: 1, state: 'damaged' }, filled(2, 99)])).toBe(20);
  });

  it('continues the newest save and starts new runs in a free slot', () => {
    expect(continueSlot([empty(1), empty(2), empty(3)])).toBeNull();
    expect(continueSlot([filled(1, 2, '2026-01-01T00:00:00Z'), filled(2, 5, '2026-03-01T00:00:00Z'), filled(3, 1)])?.slot).toBe(2);
    expect(newRunSlot([filled(1, 2), empty(2), empty(3)])?.slot).toBe(2);
    expect(newRunSlot([filled(1, 2), filled(2, 2), { slot: 3, state: 'damaged' }])?.slot).toBe(3);
    expect(newRunSlot([filled(1, 2), filled(2, 2), filled(3, 2)])).toBeNull();
  });

  it('shows only painted faces, including a whiskerfolk, a hopling and the three companions', () => {
    for (const id of [...TITLE_HEROES, ...TITLE_COMPANIONS.map((c) => c.id)]) expect(hasPortrait(id), id).toBe(true);
    expect(TITLE_HEROES.some((id) => id.startsWith('hero_whiskerfolk_'))).toBe(true);
    expect(TITLE_HEROES.some((id) => id.startsWith('hero_hopling_'))).toBe(true);
    expect(TITLE_COMPANIONS.map((c) => c.id).sort()).toEqual(['blink_dog', 'pseudodragon', 'sphinx']);
  });

  it('drifts only on medium and high, without reduced motion, when the renderer can', () => {
    expect(backdropMode({ tier: 'low', reducedMotion: false, canDrift: true })).toBe('static');
    expect(backdropMode({ tier: 'medium', reducedMotion: true, canDrift: true })).toBe('static');
    expect(backdropMode({ tier: 'high', reducedMotion: false, canDrift: false })).toBe('static');
    expect(backdropMode({ tier: 'medium', reducedMotion: false, canDrift: true })).toBe('drift');
    expect(backdropMode({ tier: 'high', reducedMotion: false, canDrift: true })).toBe('drift');
  });
});

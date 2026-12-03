import { describe, expect, it } from 'vitest';
import { FLOOR_OBJECTS, resetObjectStats, simulateFloor } from './floor';
import { arriveAt } from './floorFit.shared';
import { expertPolicy } from '../rules';

describe('floor harness objects knob', () => {
  const play = (): Record<string, number> => {
    resetObjectStats();
    const { pc } = arriveAt(6);
    for (let i = 0; i < 3; i++) simulateFloor(pc, { runSeed: 900 + i, depth: 6, policy: expertPolicy });
    return FLOOR_OBJECTS.stats;
  };
  it('places objects by default and none when disabled', () => {
    expect(FLOOR_OBJECTS.enabled).toBe(true);
    const on = play();
    expect(Object.keys(on).some((k) => k.startsWith('placed:'))).toBe(true);
    FLOOR_OBJECTS.enabled = false;
    try {
      const off = play();
      expect(Object.keys(off).some((k) => k.startsWith('placed:'))).toBe(false);
    } finally {
      FLOOR_OBJECTS.enabled = true;
    }
  }, 120_000);
});

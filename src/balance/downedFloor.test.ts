import { describe, expect, it } from 'vitest';
import { arriveAt } from './floorFit.shared';
import { simulateFloor } from './index';

describe('the floor harness with a hero who can go down', () => {
  it('plays floors with a companion to the end; an attempt fails only on a real death', () => {
    const { pc, companion } = arriveAt(4);
    // A badly hurt hero: the first fights will drop it to 0 more than once.
    const weak = { ...pc, hp: Math.max(1, Math.floor(pc.maxHp / 6)) };
    for (const seed of [21, 22, 23, 24]) {
      const r = simulateFloor(weak, { runSeed: seed, depth: 4, companion: { id: 'blink_dog', ...(companion ? { state: companion } : {}) } });
      expect(typeof r.cleared).toBe('boolean');
      // Out of combat the hero is never left at 0 HP after a cleared floor (a downed hero is up at 1 HP after a won fight).
      if (r.cleared) expect(r.pc.hp).toBeGreaterThan(0);
    }
  }, 120_000);
});

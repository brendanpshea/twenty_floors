import { describe, expect, it } from 'vitest';
import type { PlayerCharacter } from '../core/types';
import { presetHero } from '../rules/testing/heroes';
import { arriveAt } from './floorFit.shared';
import { simulateFloor } from './index';

/** A hero with this Wisdom (Perception: passive 10 + modifier, plus proficiency when trained). */
function withWis(pc: PlayerCharacter, wis: number): PlayerCharacter {
  const next = JSON.parse(JSON.stringify(pc)) as PlayerCharacter;
  next.build.baseAbilities.wis = wis;
  return next;
}

describe('the balance harness models traps cheaply', () => {
  const seeds = Array.from({ length: 24 }, (_, i) => 500 + i);

  it('a hero who notices nothing pays the expected trap damage on the route, and is never taken to 0 by it', () => {
    const pc = withWis(presetHero('defender', 1), 1);
    let hit = 0;
    let damage = 0;
    for (const runSeed of seeds) {
      const r = simulateFloor(pc, { runSeed, depth: 1 });
      hit += r.trapsHit ?? 0;
      damage += r.trapDamage ?? 0;
      expect(r.trapDamage ?? 0).toBeLessThan(pc.maxHp);
    }
    expect(hit).toBeGreaterThan(0);
    expect(damage).toBeGreaterThan(0);
  });

  it('a hero with a keen eye spots them all (passive 25 beats every DC): no trap costs anything', () => {
    const pc = withWis(presetHero('defender', 1), 30);
    for (const runSeed of seeds) {
      const r = simulateFloor(pc, { runSeed, depth: 1 });
      expect(r.trapsHit ?? 0).toBe(0);
      expect(r.trapDamage ?? 0).toBe(0);
    }
  });

  it('is deterministic for a given attempt, and a new attempt re-rolls the traps', () => {
    const pc = withWis(arriveAt(5).pc, 1);
    const a = simulateFloor(pc, { runSeed: 510, depth: 5, attempt: 0 });
    const b = simulateFloor(pc, { runSeed: 510, depth: 5, attempt: 0 });
    expect([a.trapsHit, a.trapDamage]).toEqual([b.trapsHit, b.trapDamage]);
    const per = Array.from({ length: 12 }, (_, attempt) => simulateFloor(pc, { runSeed: 510, depth: 5, attempt }).trapDamage ?? 0);
    expect(new Set(per).size).toBeGreaterThan(1);
  });

  it('costs more on deeper floors (bigger tiers)', () => {
    const total = (depth: number): number => {
      const pc = withWis(arriveAt(depth).pc, 1);
      return seeds.reduce((n, runSeed) => n + (simulateFloor(pc, { runSeed, depth }).trapDamage ?? 0), 0);
    };
    expect(total(12)).toBeGreaterThan(total(1));
  });
});

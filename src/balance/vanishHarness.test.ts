import { describe, expect, it, vi } from 'vitest';
import type { Creature, NavGrid } from '../core/types';
import type { Rng } from '../core/rng';
import type { CombatOptions } from '../rules/combat';
import { presetHero } from '../rules/testing/heroes';
import { heroVanishStealth } from '../rules/stealth';
import { measureRooms } from './rooms';
import { simulateFloor } from './index';

const seen = vi.hoisted(() => [] as (CombatOptions | undefined)[]);

vi.mock('../rules/combat', async (orig) => {
  const m = await orig<typeof import('../rules/combat')>();
  return {
    ...m,
    createCombat: (c: Creature[], nav: NavGrid, rng: Rng, o?: CombatOptions) => {
      seen.push(o);
      return m.createCombat(c, nav, rng, o);
    },
  };
});

describe('Vanish: the balance harness', () => {
  const pc = presetHero('archer', 3);
  const want = heroVanishStealth(pc);

  it('simulateFloor passes the hero stealth numbers to every combat', () => {
    seen.length = 0;
    simulateFloor(pc, { runSeed: 3, depth: 1 });
    expect(seen.length).toBeGreaterThan(0);
    for (const o of seen) expect(o?.heroStealth).toEqual(want);
  });

  it('the room harness does too', () => {
    seen.length = 0;
    measureRooms('warrens', 1, { floors: 1 });
    expect(seen.length).toBeGreaterThan(0);
    for (const o of seen) expect(o?.heroStealth).toBeDefined();
  });
});

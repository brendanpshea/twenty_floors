import { describe, expect, it } from 'vitest';
import { FIXED_THEME_FLOORS, THEME_RANGE, TOTAL_FLOORS, forkThemes, planRunThemes } from './themes';
import type { ThemeId } from './types';

const SEEDS = Array.from({ length: 60 }, (_, i) => i * 7919 + 1);

/** Every floor's theme fits its depth, and no theme comes back after it is left. */
function checkRoute(route: ThemeId[], from: number): void {
  expect(route).toHaveLength(TOTAL_FLOORS);
  expect(route[TOTAL_FLOORS - 1]).toBe('lair');
  for (let d = from; d < TOTAL_FLOORS; d++) {
    const id = route[d - 1] as ThemeId;
    expect(THEME_RANGE[id][0]).toBeLessThanOrEqual(d);
    expect(THEME_RANGE[id][1]).toBeGreaterThanOrEqual(d);
  }
  const runs = route.filter((t, i) => i === 0 || route[i - 1] !== t);
  expect(new Set(runs).size).toBe(runs.length);
}

describe('forkThemes', () => {
  it('offers one way down on the fixed floors and to the lair', () => {
    for (let d = 1; d <= FIXED_THEME_FLOORS; d++) expect(forkThemes(5, planRunThemes(5), d)).toBeNull();
    expect(forkThemes(5, planRunThemes(5), TOTAL_FLOORS)).toBeNull();
  });

  it('keeps the past, changes the next floor, and leaves a whole valid run', () => {
    let offered = 0;
    let asked = 0;
    for (const seed of SEEDS) {
      const route = planRunThemes(seed);
      for (let d = FIXED_THEME_FLOORS + 1; d < TOTAL_FLOORS; d++) {
        asked++;
        const fork = forkThemes(seed, route, d);
        if (!fork) continue;
        offered++;
        expect(fork.slice(0, d - 1)).toEqual(route.slice(0, d - 1));
        expect(fork[d - 1]).not.toBe(route[d - 1]);
        checkRoute(fork, FIXED_THEME_FLOORS + 1);
        expect(forkThemes(seed, route, d)).toEqual(fork);
      }
    }
    console.log(`a second way down on ${((offered / asked) * 100).toFixed(0)}% of floors`);
    expect(offered / asked).toBeGreaterThan(0.7);
  });

  it('stays valid when every fork is taken', () => {
    for (const seed of SEEDS) {
      let route = planRunThemes(seed);
      for (let d = FIXED_THEME_FLOORS + 1; d < TOTAL_FLOORS; d++) route = forkThemes(seed, route, d) ?? route;
      checkRoute(route, FIXED_THEME_FLOORS + 1);
    }
  });
});

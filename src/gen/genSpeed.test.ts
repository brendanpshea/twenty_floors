import { describe, expect, it } from 'vitest';
import { THEMES } from './gen.shared';
import { createNavGrid, generateFloor } from './index';

/** Wall-clock checks: only with `npm run test:speed` (a busy machine fails them with nothing wrong). */
describe.runIf(import.meta.env.MODE === 'speed')('speed: performance', () => {
  it('generates a floor in well under 100 ms on average', () => {
    for (const theme of THEMES) {
      generateFloor({ seed: 0, depth: 2, theme }); // warm up the JIT
      const t0 = performance.now();
      const N = 40;
      for (let seed = 1; seed <= N; seed++) generateFloor({ seed, depth: 1 + (seed % 3), theme });
      const avg = (performance.now() - t0) / N;
      expect(avg).toBeLessThan(100);
    }
  });

  it('findPath across the floor takes well under 5 ms', () => {
    for (const theme of THEMES) {
      const plan = generateFloor({ seed: 21, depth: 3, theme });
      const nav = createNavGrid(plan);
      nav.findPath(plan.entrance, plan.exit);
      const t0 = performance.now();
      const N = 50;
      for (let i = 0; i < N; i++) {
        expect(nav.findPath(plan.entrance, plan.exit)).not.toBeNull();
        nav.reachable(plan.entrance, 6);
      }
      expect((performance.now() - t0) / N).toBeLessThan(5);
    }
  });
});

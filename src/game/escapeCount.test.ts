import { it } from 'vitest';
import { newCompanionState } from '../rules';
import { FloorSession } from './floorSession';
import { quickCharacter } from './quickBuild';
import { makeHarness } from './testing/fakes';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/** Opt-in (ESCAPECOUNT=1): how many floors from depth 5 up plan an escaper (a planning count, no fights). */
it.skipIf(!env['ESCAPECOUNT'])('REPORT escapes planned per floor', async () => {
  const tot = { floors: 0, lock: 0, carrier: 0, keyholder: 0, vampire: 0 };
  for (let seed = 1; seed <= 12; seed++) {
    for (let depth = 5; depth <= 19; depth++) {
      const h = makeHarness({ reveal: true, peace: true, depth, seed });
      const run = { slot: 1 as const, runSeed: seed, depth, pc: quickCharacter(Math.max(4, depth)), shortRestsLeft: 1, companion: newCompanionState('sphinx_of_wonder', 4) };
      const s = new FloorSession(h.deps, run, 1);
      await s.enter();
      tot.floors++;
      if (s.state.lock) tot.lock++;
      if (s.state.lock?.carrierId) tot.carrier++;
      if (s.state.escape?.plan.kind === 'keyholder') tot.keyholder++;
      if (s.state.escape?.plan.kind === 'vampire') tot.vampire++;
    }
  }
  console.log('COUNT', JSON.stringify(tot));
}, 600000);

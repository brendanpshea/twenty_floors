import { describe, it } from 'vitest';
import { measureFloor } from './floorFit.shared';
import { FLIGHT } from '../rules/flight';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/** Diagnostic (opt-in FLY_KILLERS=1): who kills the Warlock with and without flight. FLY_FLOORS=5,6 FLY_RUNS=40 FIT_FLY=boots. */
describe('flight killers', () => {
  it.skipIf(!env['FLY_KILLERS'])('REPORT killers', () => {
    env['FIT_CLASS'] = 'warlock';
    for (const d of (env['FLY_FLOORS'] ?? '5').split(',').map(Number)) {
      const r = measureFloor(d, 1, Number(env['FLY_RUNS'] ?? 40), 30000, 'expert', 'a');
      const top = Object.entries(r.killers).sort((a, b) => b[1] - a[1]).slice(0, 8);
      console.log(`floor ${d} FIT_FLY=${env['FIT_FLY']} clears ${r.clears}/${r.runs} boss ${r.bossDeaths} room ${r.roomDeaths} killers ${JSON.stringify(top)} flight ${JSON.stringify({ ...FLIGHT.stats, aloftBy: Object.entries(FLIGHT.stats.aloftBy).sort((a, b) => b[1] - a[1]).slice(0, 6), groundBy: Object.entries(FLIGHT.stats.groundBy).sort((a, b) => b[1] - a[1]).slice(0, 10) })}`);
    }
  }, 3_000_000);
});

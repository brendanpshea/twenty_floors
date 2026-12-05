import { describe, it } from 'vitest';
import { ENCOUNTER_TUNING } from '../rules';
import { measureFloor } from './floorFit.shared';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/**
 * The Warlock against the live classes on whole floors (opt-in: WARLOCKFIT=1): first-attempt clear rate at each floor's tuned budget, same seeds
 * for every class. WF_DEPTHS (default 1..8), WF_RUNS (24), WF_SEED (30000), WF_POLICY (expert), WF_CLASSES (comma list of class[:kit], default
 * fighter:a,paladin:a,ranger:a,warlock:a,warlock:b). Prints one line per class: clear % per floor, boss deaths / room deaths.
 *
 *   WARLOCKFIT=1 npx vitest run src/balance/warlockFit.test.ts --disableConsoleIntercept
 */
describe('warlock floor fit', () => {
  it.skipIf(!env['WARLOCKFIT'])('REPORT floors', () => {
    const depths = (env['WF_DEPTHS'] ?? '1,2,3,4,5,6,7,8').split(',').map(Number);
    const runs = Number(env['WF_RUNS'] ?? 24);
    const seed = Number(env['WF_SEED'] ?? 30000);
    const classes = (env['WF_CLASSES'] ?? 'fighter:a,paladin:a,ranger:a,warlock:a,warlock:b').split(',');
    const proc = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process;
    const t0 = Date.now();
    for (const spec of classes) {
      const [cls, kit = 'a'] = spec.split(':');
      if (cls === 'fighter') delete proc.env['FIT_CLASS'];
      else proc.env['FIT_CLASS'] = cls;
      const cells: string[] = [];
      let total = 0;
      let n = 0;
      for (const d of depths) {
        proc.env['FIT_KIT'] = kit;
        const r = measureFloor(d, (ENCOUNTER_TUNING.depthScale[d - 1] ?? 1) * Number(env['WF_SCALE'] ?? 1), runs, seed + d * 100, env['WF_POLICY'] ?? 'expert', kit);
        total += r.clears;
        n += r.runs;
        cells.push(`${d}:${Math.round((100 * r.clears) / r.runs)}%(${r.bossDeaths}b/${r.roomDeaths}r)`);
        if (env['WF_KILLERS'] && !r.clears) console.log(`  ${spec} floor ${d} killers`, JSON.stringify(r.killers));
      }
      console.log(`${spec.padEnd(10)} ${cells.join(' ')}  | all ${Math.round((100 * total) / n)}%  (${Math.round((Date.now() - t0) / 1000)}s)`);
    }
    delete proc.env['FIT_CLASS'];
  }, 3_000_000);
});

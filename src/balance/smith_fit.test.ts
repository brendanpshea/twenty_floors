import { describe, it } from 'vitest';
import { ENCOUNTER_TUNING } from '../rules';
import { measureFloor } from './floorFit.shared';
import * as nodeFs from 'node:fs';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/**
 * Schedule gear against smith-bought gear (opt-in: SMITH_FIT=1): the first-attempt clear rate of floors SMITH_FLOORS with the floor's own
 * tuned depthScale, 12 runs each, FIT_CLASS and FIT_KIT as in floorFit; FIT_SMITH=1 makes the hero buy its plain gear at the smith.
 * One JSON row per floor is appended to SMITH_OUT.
 */
describe('smith fit', () => {
  it.skipIf(!env['SMITH_FIT'])('REPORT', () => {
    const floors = (env['SMITH_FLOORS'] ?? '4,6,9,12,16,19').split(',').map(Number);
    const runs = Number(env['SMITH_RUNS'] ?? 12);
    for (const d of floors) {
      const mult = ENCOUNTER_TUNING.depthScale[d - 1] as number;
      const row = measureFloor(d, mult, runs, 8000 + d * 100, 'expert', env['FIT_KIT'] ?? 'a');
      (nodeFs as unknown as { appendFileSync(f: string, d: string): void }).appendFileSync(env['SMITH_OUT'] ?? 'smith_fit.jsonl', JSON.stringify({ cls: env['FIT_CLASS'] ?? 'fighter', smith: !!env['FIT_SMITH'], d, clears: row.clears, runs: row.runs }) + '\n');
    }
  }, 3_000_000);
});

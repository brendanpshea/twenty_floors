import { afterAll, describe, expect, it } from 'vitest';
import { ENCOUNTER_TUNING } from '../rules';
import { measureFloor } from './floorFit.shared';

const proc = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process;

/**
 * No stalled fights: monsters that lost a hiding archer search for it (fan out, close in on a ledge they cannot walk to) and the noise
 * of a long hunt gives it away, so the Ranger (the hero that hides) rarely runs into the harness's 40-round cap. Before the search AI
 * it timed out 4-5 times in 24 floor runs on floors 12 and 14; the cap is generous here, the point is that it stays rare.
 */
describe('Hidden archer: fights do not stall', () => {
  const before = proc.env['FIT_CLASS'];
  afterAll(() => {
    if (before === undefined) delete proc.env['FIT_CLASS'];
    else proc.env['FIT_CLASS'] = before;
  });

  it('a Ranger floor run times out in at most one of eight fights on floors 6, 12 and 14', () => {
    proc.env['FIT_CLASS'] = 'ranger';
    let timeouts = 0;
    let runs = 0;
    for (const depth of [6, 12, 14]) {
      const row = measureFloor(depth, ENCOUNTER_TUNING.depthScale[depth - 1] as number, 8, 9000 + depth * 100);
      runs += row.runs;
      for (const [k, v] of Object.entries(row.killers)) if (k.startsWith('timeout')) timeouts += v;
    }
    expect(runs).toBe(24);
    expect(timeouts).toBeLessThanOrEqual(3);
  }, 300_000);
});

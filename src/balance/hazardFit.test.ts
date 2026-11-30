import { describe, it } from 'vitest';
import * as nodeFs from 'node:fs';
import { HAZARD_TUNING } from '../core/hazards';
import { ENCOUNTER_TUNING } from '../rules';
import { HAZARD_STATS } from './floor';
import { measureFloor } from './floorFit.shared';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/**
 * Floor hazards on vs off (opt-in: HAZFIT=1). FIT_CLASS=fighter|paladin|ranger|wizard_knight FIT_KIT=a as for the floor fit;
 * HAZFIT_FLOORS (default 11,13,15,17,19), FIT_RUNS (default 12), FIT_SEED0 (default 8000 + depth * 100), HAZFIT_OUT (a jsonl file).
 * Prints one row per floor and mode: clears out of runs, and what the hazards did (eruptions that hit, collapses, ice breaks, shoves).
 */
describe('floor hazards fit', () => {
  it.skipIf(!env['HAZFIT'])('REPORT hazards on vs off', () => {
    const floors = (env['HAZFIT_FLOORS'] ?? '11,13,15,17,19').split(',').map(Number);
    const runs = Number(env['FIT_RUNS'] ?? 12);
    const out = env['HAZFIT_OUT'];
    for (const d of floors) {
      for (const on of [false, true]) {
        HAZARD_TUNING.enabled = on;
        for (const k of Object.keys(HAZARD_STATS) as (keyof typeof HAZARD_STATS)[]) HAZARD_STATS[k] = 0;
        const row = measureFloor(d, ENCOUNTER_TUNING.depthScale[d - 1] as number, runs, Number(env['FIT_SEED0'] ?? 8000 + d * 100), 'expert', env['FIT_KIT'] ?? 'a');
        const line = JSON.stringify({ depth: d, hazards: on, class: env['FIT_CLASS'] ?? 'fighter', runs, clears: row.clears, bossDeaths: row.bossDeaths, roomDeaths: row.roomDeaths, killers: row.killers, stats: { ...HAZARD_STATS } });
        if (out) (nodeFs as unknown as { appendFileSync(f: string, d: string): void }).appendFileSync(out, line + '\n');
      }
    }
    HAZARD_TUNING.enabled = true;
  }, 3_000_000);
});

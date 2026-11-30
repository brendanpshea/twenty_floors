import { describe, it } from 'vitest';
import * as nodeFs from 'node:fs';
import { floorSeed } from '../core/rng';
import { generateFloor } from '../gen';
import { ENCOUNTER_TUNING, expertPolicy, expertStance } from '../rules';
import { arriveAt } from './floorFit.shared';
import { simulateFloor } from './index';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/**
 * Opt-in (LAIRFIT=1): first-attempt clears of floor 20 per dragon colour with the real engine. LAIRFIT_RUNS runs from LAIRFIT_SEED0
 * (build: FIT_CLASS / FIT_KIT as for the floor fit); one JSON line per run to LAIRFIT_OUT. Floors 15-19: LAIRFIT_DEPTH.
 */
describe('lair fit', () => {
  it.skipIf(!env['LAIRFIT'])('REPORT lair', () => {
    // LAIRFIT_BASE=1: the floors as before the bosses-as-elites rule and the escort filler rule (for the floors 15-19 comparison).
    if (env['LAIRFIT_BASE']) {
      ENCOUNTER_TUNING.bossElites = {};
      ENCOUNTER_TUNING.escortExtraStrongFrom = 99;
    }
    for (const depthText of (env['LAIRFIT_DEPTH'] ?? '20').split(',')) run(Number(depthText));
  }, 3_000_000);

  function run(depth: number): void {
    const runs = Number(env['LAIRFIT_RUNS'] ?? 16);
    const seed0 = Number(env['LAIRFIT_SEED0'] ?? 1000);
    const out = env['LAIRFIT_OUT'] ?? '/tmp/lairfit.jsonl';
    if (env['LAIRFIT_MULT']) {
      const scale = ENCOUNTER_TUNING.depthScale.slice();
      scale[depth - 1] = Number(env['LAIRFIT_MULT']);
      ENCOUNTER_TUNING.depthScale = scale;
    }
    const companionId = 'blink_dog';
    const { pc, companion } = arriveAt(depth, 'a', companionId);
    const stance = expertStance(companionId, pc);
    for (let i = 0; i < runs; i++) {
      const runSeed = seed0 + i;
      const lair = depth === 20 ? generateFloor({ seed: floorSeed(runSeed, depth), depth, theme: 'lair' }).lair : undefined;
      const colour = lair?.colour;
      const r = simulateFloor(pc, { runSeed, depth, policy: expertPolicy, ...(companion ? { companion: { id: companionId, stance, state: companion } } : {}) });
      const where = r.cleared || !r.death ? undefined : lair && r.death.roomId === lair.bossRoom ? 'dragon' : lair && r.death.roomId === lair.antechamber ? 'ante' : 'approach';
      const row = { depth, where, runSeed, colour, cleared: r.cleared, killer: r.death?.killer, role: r.death?.role, last: r.cleared ? undefined : [...new Set(r.log[r.log.length - 1]?.monsters ?? [])].join('+'), fights: r.fightsWon, boss: r.log.some((l) => l.role === 'boss') };
      (nodeFs as unknown as { appendFileSync(f: string, d: string): void }).appendFileSync(out, JSON.stringify(row) + '\n');
    }
  }
});

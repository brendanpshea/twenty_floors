import { describe, it } from 'vitest';
import { floorSeed } from '../core/rng';
import { themeForDepth } from '../core/themes';
import { KIT_CONTROL, KIT_TUNING } from '../rules/bossKits';
import { PARLEY_CONTROL, PARLEY_TUNING } from '../rules/parley';
import { generateFloor } from '../gen';
import { simulateFloor } from './floor';
import { arriveAt } from './floorFit.shared';
import { expertPolicy, expertStance } from '../rules';

const out = (line: string): void => console.log(line);
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/**
 * Parley floors against the same floors with a boss bane (opt-in: PARLEYFLOORS=1). Runs seeds whose floor is a parley floor (a foe-carried key) in three arms:
 * parley (the talker's game, the bot wins by its puzzle rating, the talker joins), bane (the boss-kit bane instead) and plain (neither).
 * PF_DEPTHS (default 3..18), PF_RUNS (default 12), PF_LEAVES (PARLEY_TUNING.allyLeavesAt), PF_SEED.
 */
describe('parley floor clears', () => {
  it.skipIf(!env['PARLEYFLOORS'])('REPORT parley vs bane', () => {
    if (env['PF_ALLYHP']) PARLEY_TUNING.allyHp = Number(env['PF_ALLYHP']);
    if (env['PF_LEAVES']) PARLEY_TUNING.allyLeavesAt = Number(env['PF_LEAVES']);
    const depths = (env['PF_DEPTHS'] ?? '3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18').split(',').map(Number);
    const runs = Number(env['PF_RUNS'] ?? 12);
    const totals = { parley: 0, bane: 0, plain: 0, n: 0, won: 0 };
    for (const depth of depths) {
      const { pc, companion } = arriveAt(depth, 'a', 'blink_dog');
      const stance = expertStance('blink_dog', pc);
      const seeds: number[] = [];
      PARLEY_CONTROL.mode = 'on';
      const base = Number(env['PF_SEED'] ?? 6000) + depth * 1000;
      for (let s = base; seeds.length < runs && s < base + 600; s++) {
        if (generateFloor({ seed: floorSeed(s, depth), depth, theme: themeForDepth(depth) }).parley) seeds.push(s);
      }
      const arm = (mode: 'on' | 'off', kit: string, chance: number): { clears: number; won: number } => {
        PARLEY_CONTROL.mode = mode;
        KIT_CONTROL.mode = kit;
        KIT_TUNING.chance = chance;
        let clears = 0;
        let won = 0;
        for (const s of seeds) {
          const r = simulateFloor(pc, { runSeed: s, depth, policy: expertPolicy, ...(companion ? { companion: { id: 'blink_dog', stance, state: companion } } : {}) });
          if (r.cleared) clears++;
          if (r.parley === 'won') won++;
        }
        return { clears, won };
      };
      const p = arm('on', 'off', 0);
      const b = arm('off', 'natural', 1);
      const n = arm('off', 'off', 0);
      PARLEY_CONTROL.mode = 'auto';
      KIT_CONTROL.mode = 'natural';
      totals.parley += p.clears; totals.bane += b.clears; totals.plain += n.clears; totals.n += seeds.length; totals.won += p.won;
      const pct = (x: number): string => `${Math.round((100 * x) / Math.max(1, seeds.length))}%`;
      out(`floor ${String(depth).padStart(2)} (${seeds.length} parley floors): parley ${pct(p.clears)} (game won ${pct(p.won)})   bane ${pct(b.clears)}   plain ${pct(n.clears)}`);
    }
    const pc100 = (x: number): string => `${((100 * x) / Math.max(1, totals.n)).toFixed(1)}%`;
    out(`ALL ${totals.n} floors: parley ${pc100(totals.parley)}  bane ${pc100(totals.bane)}  plain ${pc100(totals.plain)}  (game won ${pc100(totals.won)}) allyLeavesAt=${PARLEY_TUNING.allyLeavesAt} allyHp=${PARLEY_TUNING.allyHp}`);
  }, 3_000_000);
});

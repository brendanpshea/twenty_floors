import { describe, it } from 'vitest';
import type { ThemeId } from '../core/types';
import { ENCOUNTER_TUNING } from '../rules';
import { KIT_CONTROL, KIT_TUNING } from '../rules/bossKits';
import { OBJECTIVES } from '../rules/objectives';
import { FLOOR_OBJECTS, resetObjectStats } from './floor';
import { measureFloor } from './floorFit.shared';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/**
 * Whole-floor first-try clear rates with boss kits off and on (opt-in: KITFLOORS=1). KF_DEPTHS (default 3,6,9,12,15,18), KF_RUNS (default 20),
 * KF_THEME (a theme to play the floors on instead of the fixed run's, e.g. necropolis), KF_CHANCE (kit chance, default 1), KF_MODES (default off,natural), KF_KITHP / KF_KITDC / KF_DMG (JSON or number overrides of KIT_TUNING), KF_KIT (hero kit, default a), KF_OBJ (off: no fight objectives, the reference; default on), KF_OBJCHANCE (their chance, default OBJECTIVES.chance), KF_OBJECTS (off: no attackable objects on the floors; default on; KF_OBJSTATS=1 prints what they placed and did).
 */
describe('boss kit floor clears', () => {
  it.skipIf(!env['KITFLOORS'])('REPORT floors', () => {
    KIT_TUNING.chance = Number(env['KF_CHANCE'] ?? 1);
    if (env['KF_OBJ'] === 'off') OBJECTIVES.mode = 'off';
    if (env['KF_OBJCHANCE']) OBJECTIVES.chance = Number(env['KF_OBJCHANCE']);
    if (env['KF_KITHP']) Object.assign(KIT_TUNING.kitHp, JSON.parse(env['KF_KITHP']));
    if (env['KF_KITDMG']) Object.assign(KIT_TUNING.kitDmg, JSON.parse(env['KF_KITDMG']));
    if (env['KF_KITDC']) Object.assign(KIT_TUNING.kitDc, JSON.parse(env['KF_KITDC']));
    if (env['KF_OBJECTS'] === 'off') FLOOR_OBJECTS.enabled = false;
    const depths = (env['KF_DEPTHS'] ?? '3,6,9,12,15,18').split(',').map(Number);
    const modes = (env['KF_MODES'] ?? 'off,natural').split(',');
    const runs = Number(env['KF_RUNS'] ?? 20);
    for (const d of depths) {
      const row: string[] = [];
      for (const m of modes) {
        KIT_CONTROL.mode = m;
        resetObjectStats();
        const r = measureFloor(d, env['KF_MULT'] ? Number(env['KF_MULT']) : (ENCOUNTER_TUNING.depthScale[d - 1] ?? 1), runs, Number(env['KF_SEED'] ?? 4000) + d, 'expert', env['KF_KIT'] ?? 'a', 'blink_dog', env['KF_THEME'] as ThemeId | undefined);
        if (env['KF_KILLERS']) console.log(m, JSON.stringify(r.killers));
        if (env['KF_OBJSTATS']) console.log(`floor ${d} objects`, JSON.stringify(Object.fromEntries(Object.entries(FLOOR_OBJECTS.stats).map(([k, v]) => [k, k.startsWith('burst') ? Math.round(v / runs) : +(v / runs).toFixed(2)]))));
        row.push(`${m} ${Math.round((100 * r.clears) / r.runs)}% (boss deaths ${r.bossDeaths}, room ${r.roomDeaths})`);
      }
      KIT_CONTROL.mode = 'natural';
      console.log(`floor ${String(d).padStart(2)}: ${row.join('   ')}`);
    }
  }, 3_000_000);
});

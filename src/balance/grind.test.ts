import { it } from 'vitest';
import type { GameEvent } from '../core/types';
import { ENCOUNTER_TUNING, TERRAIN_TUNING } from '../rules';
import { MORALE, PACE } from '../rules/morale';
import { setDebugEvents } from './floor';
import { measureFloor } from './floorFit.shared';
type Ev = GameEvent & { text?: string };
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/**
 * How long and how samey fights are (opt-in: GRIND=1): rounds a fight, fights of 6 rounds or more, rounds after the hero was last hurt, fights that end in a
 * rout, hero turns a floor, and the share of weapon attacks. GR_D floors, GR_RUNS (12), GR_POL (expert,naive), GR_OLD=1 (without the pace, morale, flanking
 * and bonus-action push rules), GR_PACE (JSON over PACE), FIT_CLASS.
 */
it.skipIf(!env['GRIND'])('REPORT grind', () => {
  const RUNS = Number(env['GR_RUNS'] ?? 12);
  if (env['GR_OLD']) { PACE.enabled = false; MORALE.enabled = false; TERRAIN_TUNING.flankBonus = 0; TERRAIN_TUNING.shoveBonusAction = false; }
  if (env['GR_PACE']) Object.assign(PACE, JSON.parse(env['GR_PACE']));
  for (const pol of (env['GR_POL'] ?? 'expert,naive').split(',')) for (const d of (env['GR_D'] ?? '3,6,9').split(',').map(Number)) {
    const all: GameEvent[] = [];
    setDebugEvents(all, true);
    const r = measureFloor(d, ENCOUNTER_TUNING.depthScale[d - 1] ?? 1, RUNS, 7000 + d, pol, env['GR_KIT'] ?? 'a');
    setDebugEvents(undefined);
    const fights: Ev[][] = [];
    for (const e of all as Ev[]) { if (e.type === 'log' && e.text.startsWith('--- fight')) fights.push([]); else fights[fights.length - 1]?.push(e); }
    let rounds = 0, turns = 0, mop = 0, long = 0, rout = 0, acts = 0, atk = 0, push = 0, n = 0;
    for (const f of fights) {
      if (!f.some((e) => e.type === 'turnStart' && e.creatureId === 'player')) continue;
      n++;
      let R = 1, last = 0;
      for (const e of f) {
        if (e.type === 'roundStart') R = e.round;
        if (e.type === 'turnStart' && e.creatureId === 'player') turns++;
        if (e.type === 'actionUsed' && e.creatureId === 'player') { acts++; if (e.actionId.startsWith('atk_')) atk++; if (e.actionId.startsWith('shove')) push++; }
        if (e.type === 'damage' && e.targetId === 'player' && e.amount > 0) last = R;
      }
      if (f.some((e) => e.type === 'escape' && (e.kind === 'flee' || e.kind === 'crumble'))) rout++;
      rounds += R; mop += R - last; if (R >= 6) long++;
    }
    const p = (x: number, y: number) => Math.round((100 * x) / y) + '%';
    console.log(`${env['FIT_CLASS'] || 'fighter'} ${env['GR_OLD'] ? 'old' : env['GR_PACE'] ?? 'new'} ${pol} f${d}: clear ${r.clears}/${r.runs} (boss ${r.bossDeaths} room ${r.roomDeaths}); rounds ${(rounds / n).toFixed(1)}; 6+ ${p(long, n)}; after last hurt ${(mop / n).toFixed(1)}; routs ${p(rout, n)}; turns/floor ${(turns / RUNS).toFixed(0)}; atk ${p(atk, acts)} shove ${p(push, acts)}`);
  }
}, 600000);

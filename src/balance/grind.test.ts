import { it } from 'vitest';
import type { GameEvent } from '../core/types';
import { ENCOUNTER_TUNING, TERRAIN_TUNING } from '../rules';
import { CASTER_SCREEN } from '../rules/casterScreen';
import { MORALE, PACE } from '../rules/morale';
import { LATE_BOSS } from '../rules/bossKits';
import { LOOKOUTS } from '../rules/lookouts';
import { SWARM_TUNING } from '../rules/swarm';
import { SKILL_STATS, TALK_STATS, setDebugEvents } from './floor';
import { measureFloor } from './floorFit.shared';
type Ev = GameEvent & { text?: string };
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/**
 * How long and how samey fights are (opt-in: GRIND=1): rounds a fight, fights of 6 rounds or more, rounds after the hero was last hurt, fights that end in a
 * rout, hero turns a floor, and the share of weapon attacks. GR_D floors, GR_RUNS (12), GR_POL (expert,naive), GR_OLD=1 (without the pace, morale, flanking
 * and bonus-action push rules), GR_PACE (JSON over PACE), FIT_CLASS, GR_TUNE (JSON over
 * ENCOUNTER_TUNING), GR_NOCROWD=1 (no swarms or caster screens), GR_MULT (room budget), GR_STEPS (JSON over the late-boss steps), GR_LOOK (JSON over LOOKOUTS), GR_NAME (label).
 */
it.skipIf(!env['GRIND'])('REPORT grind', () => {
  const RUNS = Number(env['GR_RUNS'] ?? 12);
  if (env['GR_OLD']) { PACE.enabled = false; MORALE.enabled = false; TERRAIN_TUNING.flankBonus = 0; TERRAIN_TUNING.shoveBonusAction = false; }
  if (env['GR_PACE']) Object.assign(PACE, JSON.parse(env['GR_PACE']));
  // Encounter shapes under test: JSON over ENCOUNTER_TUNING, crowds (swarms and caster screens) off, a budget multiplier.
  if (env['GR_TUNE']) Object.assign(ENCOUNTER_TUNING, JSON.parse(env['GR_TUNE']));
  if (env['GR_NOCROWD']) { SWARM_TUNING.enabled = false; CASTER_SCREEN.enabled = false; }
  if (env['GR_LOOK']) Object.assign(LOOKOUTS, JSON.parse(env['GR_LOOK']));
  if (env['GR_STEPS']) Object.assign(LATE_BOSS.steps, JSON.parse(env['GR_STEPS']));
  const MULT = Number(env['GR_MULT'] ?? 1);
  for (const pol of (env['GR_POL'] ?? 'expert,naive').split(',')) for (const d of (env['GR_D'] ?? '3,6,9').split(',').map(Number)) {
    const all: GameEvent[] = [];
    setDebugEvents(all, true);
    for (const t of [SKILL_STATS, TALK_STATS]) for (const k of Object.keys(t)) delete t[k];
    const r = measureFloor(d, (ENCOUNTER_TUNING.depthScale[d - 1] ?? 1) * MULT, RUNS, 7000 + d, pol, env['GR_KIT'] ?? 'a');
    setDebugEvents(undefined);
    const fights: Ev[][] = [];
    const heads: number[] = [];
    const boss: boolean[] = [];
    for (const e of all as Ev[]) { if (e.type === 'log' && e.text.startsWith('--- fight')) { fights.push([]); heads.push(e.text.split(', ').length); boss.push(e.text.includes('(boss)')); } else fights[fights.length - 1]?.push(e); }
    let rounds = 0, turns = 0, mop = 0, long = 0, rout = 0, acts = 0, atk = 0, push = 0, n = 0, foes = 0, posts = 0, came = 0, hurt = 0, bossRounds = 0, bosses = 0;
    for (const [i, f] of fights.entries()) {
      if (!f.some((e) => e.type === 'turnStart' && e.creatureId === 'player')) continue;
      if (!boss[i]) n++;
      if (!boss[i]) foes += heads[i]! + f.filter((e) => e.type === 'join').length;
      const run = f.find((e) => e.type === 'objective' && e.kind === 'alarm' && e.fx === 'start' && e.text.startsWith('Lookouts'));
      if (run) { posts++; if (f.some((e) => e.type === 'join')) came++; }
      for (const e of f) if (e.type === 'damage' && e.targetId === 'player') { if (!boss[i]) hurt += e.amount; }
      let R = 1, last = 0;
      for (const e of f) {
        if (e.type === 'roundStart') R = e.round;
        if (e.type === 'turnStart' && e.creatureId === 'player') turns++;
        if (e.type === 'actionUsed' && e.creatureId === 'player') { acts++; if (e.actionId.startsWith('atk_')) atk++; if (e.actionId.startsWith('shove')) push++; }
        if (e.type === 'damage' && e.targetId === 'player' && e.amount > 0) last = R;
      }
      if (f.some((e) => e.type === 'escape' && (e.kind === 'flee' || e.kind === 'crumble'))) rout++;
      if (boss[i]) { bosses++; bossRounds += R; continue; }
      rounds += R; mop += R - last; if (R >= 6) long++;
    }
    const p = (x: number, y: number) => Math.round((100 * x) / y) + '%';
    console.log(`${env['FIT_CLASS'] || 'fighter'} ${env['GR_NAME'] ?? (env['GR_OLD'] ? 'old' : env['GR_PACE'] ?? 'new')} ${pol} f${d}: clear ${r.clears}/${r.runs} (boss ${r.bossDeaths} room ${r.roomDeaths}); foes ${(foes / n).toFixed(1)}; hurt/fight ${(hurt / n).toFixed(0)}; lookouts ${posts} help came ${came}; rounds ${(rounds / n).toFixed(1)}; boss ${(bossRounds / Math.max(1, bosses)).toFixed(1)}; 6+ ${p(long, n)}; after last hurt ${(mop / n).toFixed(1)}; routs ${p(rout, n)}; turns/floor ${(turns / RUNS).toFixed(0)}; atk ${p(atk, acts)} shove ${p(push, acts)}; skills ${JSON.stringify({ ...SKILL_STATS, ...TALK_STATS })}`);
  }
}, 600000);

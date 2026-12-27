import { it } from 'vitest';
import { applyRally, enterFloor, createCharacter, expertPolicy } from '../rules';
import { toCreature } from '../rules/character';
import { clericBuild, heroBuild } from './builds';
import { simulateFloor } from './index';
import { setDebugEvents } from './floor';
import { arriveAt } from './floorFit.shared';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
it.skipIf(!env['CLERIC_TRACE'])('trace', () => {
  env['FIT_CLASS'] = env['TRACE_CLASS'] ?? 'cleric';
  const depth = Number(env['TRACE_DEPTH'] ?? 1);
  const { pc, companion } = arriveAt(depth, 'a');
  const c = toCreature(pc, { x: 0, y: 0 });
  console.log('hero', pc.level, pc.maxHp, 'AC', c.ac, 'equipped', JSON.stringify(pc.equipped), 'slots', JSON.stringify(Object.entries(pc.resources).filter(([k]) => k.startsWith('slot')).map(([k, v]) => k + v.current)));
  const seed0 = Number(env['TRACE_SEED0'] ?? 30000);
  for (let seed = seed0; seed < seed0 + Number(env['TRACE_RUNS'] ?? 4); seed++) {
    const evs: unknown[] = [];
    setDebugEvents(evs as never, true);
    const r = simulateFloor(pc, { runSeed: seed, depth, policy: expertPolicy, ...(companion ? { companion: { id: 'blink_dog', stance: 'close', state: companion } } : {}) });
    console.log('seed', seed, 'cleared', r.cleared, 'death', JSON.stringify(r.death));
    const counts: Record<string, number> = {};
    for (const e of evs as never[]) {
      const x = e as unknown as { type: string; creatureId?: string; actionId?: string };
      if (x.type === 'actionUsed' && x.creatureId === 'player') counts[x.actionId as string] = (counts[x.actionId as string] ?? 0) + 1;
    }
    console.log(JSON.stringify(counts));
    if (env['TRACE_FULL']) for (const e of evs as { type: string; text?: string; creatureId?: string; actionId?: string; targetId?: string; amount?: number; damageType?: string; hpAfter?: number }[]) { if (e.type === 'log') console.log(e.text); else if (e.type === 'actionUsed') console.log('  ', e.creatureId, e.actionId, e.targetId ?? ''); else if (e.type === 'damage') console.log('     dmg', e.targetId, e.amount, e.hpAfter); else if (e.type === 'heal') console.log('     heal', e.targetId, e.amount); }
  }
  void applyRally; void enterFloor; void createCharacter; void clericBuild; void heroBuild;
}, 600000);

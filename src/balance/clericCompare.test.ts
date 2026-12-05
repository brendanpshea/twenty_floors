import { describe, it } from 'vitest';
import { measureFloor } from './floorFit.shared';
import { TALK_STATS } from './floor';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/**
 * Cleric against Fighter, Paladin and Ranger on the same seeds (opt-in: CLERIC_CMP=1). First-attempt clear rate of independent floors
 * (the floor fit harness, expert policy, design gear schedule, companion from floor 4), per floor.
 *   CLERIC_CMP=1 [CMP_FLOORS=1,2,3,4,5,6,7,8,12,16] [CMP_RUNS=20] [CMP_CLASSES=fighter,paladin,ranger,cleric] [CMP_SEED0=30000]
 *   npx vitest run src/balance/clericCompare.test.ts --disableConsoleIntercept
 * Warlock disguise talk: FIT_WL_MASK=1 gives the hero Mask of Many Faces (in the place of Eldritch Mind); FIT_NO_DISGUISE=1 turns the talk off (the control).
 */
describe('cleric comparison', () => {
  it.skipIf(!env['CLERIC_CMP'])('REPORT clear rates by class', () => {
    const floors = (env['CMP_FLOORS'] ?? '1,2,3,4,5,6,7,8,12,16').split(',').map(Number);
    const runs = Number(env['CMP_RUNS'] ?? 20);
    const classes = (env['CMP_CLASSES'] ?? 'fighter,paladin,ranger,cleric').split(',');
    const seed0 = Number(env['CMP_SEED0'] ?? 30000);
    const kit = env['CMP_KIT'] ?? 'a';
    const lines: string[] = [];
    for (const cls of classes) {
      env['FIT_CLASS'] = cls === 'fighter' ? '' : cls;
      if (cls === 'cleric' && env['CMP_KIT']) env['FIT_KIT'] = kit;
      else delete env['FIT_KIT'];
      const cells = floors.map((d) => {
        const r = measureFloor(d, 1, runs, seed0, 'expert', kit);
        return `${String(Math.round((r.clears / r.runs) * 100)).padStart(3)}%(b${r.bossDeaths}/r${r.roomDeaths})`;
      });
      lines.push(`${cls.padEnd(9)} ${cells.join(' ')}`);
    }
    delete env['FIT_CLASS'];
    delete env['FIT_KIT'];
    if (env['FIT_WL_MASK']) lines.push(`disguise talk (FIT_WL_MASK=1${env['FIT_NO_DISGUISE'] ? ', talk off' : ''}): ${JSON.stringify(TALK_STATS)}`);
    console.log(`floors  ${floors.map((f) => String(f).padStart(3) + '          ').join(' ')}\n${lines.join('\n')}`);
  }, 3_000_000);
});

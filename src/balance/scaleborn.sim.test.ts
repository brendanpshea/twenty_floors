import { describe, expect, it } from 'vitest';
import { MONSTERS } from '../data/monsters';
import { applyLevelUp, createCharacter, previewLevelUp, suggestedLevelChoices } from '../rules/character';
import { DEATH_BURST } from '../rules/combat';
import { simulateFight } from '../rules/sim';
import type { MonsterDef, PlayerCharacter } from '../core/types';
import { heroBuild } from './builds';
import { scheduleGear } from './run';

/**
 * CR sanity check of the Scaleborn (docs/SCALEBORN.md). Off by default (it takes a couple of minutes):
 *   SCALEBORN_SIM=1 npx vitest run src/balance/scaleborn.sim.test.ts
 * A fixed Fighter of a fitting level, alone in the open arena, fights each Scaleborn and an SRD monster of the same CR, with and
 * without the Death Throe; win rate, mean rounds and the hit points left are printed as a table.
 */
const ON = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['SCALEBORN_SIM'];
const FIGHTS = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['SCALEBORN_FIGHTS'] ?? 50);

const OFFSET = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['SCALEBORN_OFFSET'] ?? 0);
const mon = (id: string): MonsterDef => MONSTERS.find((m) => m.id === id) as MonsterDef;

function hero(level: number): PlayerCharacter {
  let pc = createCharacter(heroBuild('a'));
  while (pc.level < level && previewLevelUp(pc)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return scheduleGear(pc);
}

/** [Scaleborn, hero level, comparison monster]. */
const CELLS: [string, number, string][] = [
  ['rimescale_stalker', 3, 'warrior_veteran'],
  ['venomscale_whisperer', 4, 'chuul'],
  ['cinderscale_ravager', 5, 'troll'],
  ['cinderscale_ravager', 5, 'gladiator'],
  ['stormscale_windfist', 6, 'wyvern'],
  ['mirescale_bloodcaller', 7, 'stone_giant'],
];

describe.skipIf(!ON)('Scaleborn CR sanity', () => {
  it('prints win rate and rounds against a same-CR SRD monster', () => {
    const rows: string[] = ['monster | hero | vs | win% | rounds | hp left | no throe: win% | rounds | hp left | comparison: win% | rounds | hp left'];
    for (const [id, level, other] of CELLS) {
      const pc = hero(level + OFFSET);
      const run = (m: MonsterDef) => simulateFight(pc, [m], { fights: FIGHTS, seed: 100 });
      DEATH_BURST.enabled = true;
      const a = run(mon(id));
      DEATH_BURST.enabled = false;
      const b = run(mon(id));
      DEATH_BURST.enabled = true;
      const c = run(mon(other));
      rows.push(
        `${id} | L${level + OFFSET} | ${other} | ${(a.winRate * 100).toFixed(0)} | ${a.avgRounds.toFixed(1)} | ${(a.avgHpFractionOnWin * 100).toFixed(0)}% | ${(b.winRate * 100).toFixed(0)} | ${b.avgRounds.toFixed(1)} | ${(b.avgHpFractionOnWin * 100).toFixed(0)}% | ${(c.winRate * 100).toFixed(0)} | ${c.avgRounds.toFixed(1)} | ${(c.avgHpFractionOnWin * 100).toFixed(0)}%`,
      );
    }
    console.log(`\n${rows.join('\n')}\n`);
    expect(rows.length).toBe(CELLS.length + 1);
  }, 600000);
});

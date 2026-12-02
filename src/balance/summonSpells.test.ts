import { describe, it } from 'vitest';
import type { MonsterDef, PlayerCharacter } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { applyLevelUp, createCharacter, migrateEquipment, previewLevelUp, suggestedLevelChoices } from '../rules/character';
import { paladinBuild, rangerBuild, wizardKnightBuild } from './builds';
import { CAST_POLICY } from '../rules/castPolicy';
import { simulateFight } from '../rules/sim';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/**
 * Summon spell measurement (opt-in: SUMMON_SPELLS=1; docs/SUMMON_SPELLS.md has the table). A standard room fight (a group of standard
 * monsters from a challenge band, the scripted hero from the middle of a distance of 6) with the summon spells played by the bot and with
 * them switched off (`CAST_POLICY.summons`: the slots go to the other spells). SPELL_N sets the fights per group (default 40).
 */
type ClassSpec = { classId: 'ranger' | 'paladin' | 'knight'; kit: string; level: number; label: string; cr: [number, number]; n: number };

const SPECS: ClassSpec[] = [
  { classId: 'ranger', kit: 'a', level: 5, label: 'ranger 5 archer (Call Wild Spirit)', cr: [1, 2], n: 3 },
  { classId: 'ranger', kit: 'b', level: 5, label: 'ranger 5 blades (Call Wild Spirit)', cr: [1, 2], n: 3 },
  { classId: 'ranger', kit: 'b', level: 9, label: 'ranger 9 blades (Wild, Glimmer, Thicket)', cr: [2, 4], n: 3 },
  { classId: 'ranger', kit: 'a', level: 13, label: 'ranger 13 archer (+ Elemental)', cr: [3, 6], n: 3 },
  { classId: 'paladin', kit: 'a', level: 9, label: 'paladin 9 (no summon spell yet: control)', cr: [2, 4], n: 3 },
  { classId: 'paladin', kit: 'a', level: 17, label: 'paladin 17 (Call Celestial Spirit)', cr: [4, 8], n: 3 },
  { classId: 'knight', kit: 'a', level: 19, label: 'wizard knight 19 (Elemental, Aberrant, Clockwork)', cr: [8, 13], n: 4 },
];

function hero(s: ClassSpec): PlayerCharacter {
  const build = s.classId === 'ranger' ? rangerBuild(s.kit) : s.classId === 'paladin' ? paladinBuild(s.kit) : wizardKnightBuild(s.kit);
  let pc = migrateEquipment(createCharacter(build));
  while (pc.level < s.level && previewLevelUp(pc)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
}

/** Groups of `n` standard monsters with challenge in the band: a deterministic spread of the pool. */
function groups(cr: [number, number], n: number, count: number): MonsterDef[][] {
  const pool = MONSTERS.filter((m) => m.role === 'standard' && m.cr >= cr[0] && m.cr <= cr[1] && !m.id.startsWith('summon_')).sort((a, b) => a.id.localeCompare(b.id));
  const out: MonsterDef[][] = [];
  for (let g = 0; g < count; g++) {
    const base = (g * 7) % Math.max(1, pool.length);
    out.push(Array.from({ length: n }, (_, i) => pool[(base + i * 3) % pool.length] as MonsterDef));
  }
  return out;
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;

describe('summon spell measurement', () => {
  for (const s of SPECS) {
    it.skipIf(!env['SUMMON_SPELLS'])(`REPORT ${s.label}`, () => {
      const per = Number(env['SPELL_N'] ?? 40);
      const gs = groups(s.cr, s.n, 6);
      const pc = hero(s);
      const run = (on: boolean): { win: number; rounds: number } => {
        CAST_POLICY.summons = on;
        let w = 0;
        let r = 0;
        for (const [i, g] of gs.entries()) {
          const res = simulateFight(pc, g, { fights: per, seed: 100 + i * 1000, depth: Math.max(1, Math.round(s.level)), startDistance: 6 });
          w += res.winRate;
          r += res.avgRounds;
        }
        CAST_POLICY.summons = true;
        return { win: w / gs.length, rounds: r / gs.length };
      };
      const off = run(false);
      const on = run(true);
      console.log(`${s.label.padEnd(54)} without ${pct(off.win).padStart(4)} ${off.rounds.toFixed(1)}r   with ${pct(on.win).padStart(4)} ${on.rounds.toFixed(1)}r   delta ${Math.round((on.win - off.win) * 100)}`);
    }, 1_200_000);
  }
});

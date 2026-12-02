import { describe, it } from 'vitest';
import type { ThemeId } from '../core/types';
import { LATE_BOSS, creatureKit } from '../rules/bossKits';
import { LAIR_ACTIONS } from '../rules/lairActions';
import { measureRooms } from './rooms';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/**
 * Boss-room measurement of the lair-action bosses (opt-in: LAIRACTIONS=1; docs/BOSS_KITS.md, "Lair actions"). The boss room only, from a fresh, rested
 * standard bot hero (kit a) with a Blink Dog, same seeds in every column: lair actions off, on with no bane in the pack, on with the boss's first creature
 * bane (the creature bane the floor hides in a cache). LAIR_N fights a cell (default 40), LAIR_ONLY a comma list of boss ids, LAIR_CELLS 'theme:depth,...'
 * to measure other floors, LAIR_DC and LAIR_DMG to tune on the fly.
 */
export const LAIR_FLOORS: Array<{ theme: ThemeId; depth: number; boss: string }> = [
  { theme: 'ice', depth: 12, boss: 'adult_white_dragon' },
  { theme: 'ice', depth: 16, boss: 'adult_white_dragon' },
  { theme: 'ice', depth: 17, boss: 'adult_silver_dragon' },
  { theme: 'ruin', depth: 15, boss: 'adult_green_dragon' },
  { theme: 'ruin', depth: 17, boss: 'adult_green_dragon' },
  { theme: 'marsh', depth: 10, boss: 'aboleth' },
  { theme: 'drowned', depth: 11, boss: 'aboleth' },
  { theme: 'drowned', depth: 13, boss: 'aboleth' },
  { theme: 'ruin', depth: 13, boss: 'vampire' },
  { theme: 'necropolis', depth: 14, boss: 'mummy_lord' },
  { theme: 'necropolis', depth: 16, boss: 'mummy_lord' },
  { theme: 'necropolis', depth: 18, boss: 'lich' },
  { theme: 'necropolis', depth: 17, boss: 'lich' },
];

function winRate(theme: ThemeId, depth: number, n: number, lair: boolean, bane?: string): number {
  LAIR_ACTIONS.mode = lair ? 'on' : 'off';
  try {
    const r = measureRooms(theme, depth, { floors: n, seed0: 700, only: 'boss', ...(bane ? { bane } : {}) });
    const boss = r.outcomes.filter((o) => o.role === 'boss');
    return boss.length === 0 ? NaN : boss.filter((o) => !o.heroDied).length / boss.length;
  } finally {
    LAIR_ACTIONS.mode = 'on';
  }
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;

describe('lair action boss rooms', () => {
  if (env['LAIR_DC']) LAIR_ACTIONS.dcBonus = Number(env['LAIR_DC']);
  if (env['LAIR_DMG']) LAIR_ACTIONS.damageFactor = Number(env['LAIR_DMG']);
  if (env['LAIR_RAMP']) Object.assign(LATE_BOSS.perBoss, JSON.parse(env['LAIR_RAMP']));
  const only = (env['LAIR_ONLY'] ?? '').split(',').filter(Boolean);
  const cells = env['LAIR_CELLS']
    ? env['LAIR_CELLS'].split(',').map((c) => ({ theme: c.split(':')[0] as ThemeId, depth: Number(c.split(':')[1]), boss: c.split(':')[2] ?? '' }))
    : LAIR_FLOORS;
  it.skipIf(!env['LAIRACTIONS'])('REPORT boss rooms', () => {
    const n = Number(env['LAIR_N'] ?? 40);
    for (const f of cells) {
      if (only.length > 0 && !only.includes(f.boss)) continue;
      const bane = creatureKit(f.boss)?.banes[Number(env['LAIR_BANE'] ?? 0)];
      const off = winRate(f.theme, f.depth, n, false);
      const noBane = winRate(f.theme, f.depth, n, true);
      const withBane = winRate(f.theme, f.depth, n, true, bane);
      console.log(`${f.boss.padEnd(20)} ${f.theme.padEnd(7)} d${String(f.depth).padEnd(3)} lair off ${pct(off).padStart(4)}  lair no bane ${pct(noBane).padStart(4)}  with bane ${pct(withBane).padStart(4)} (${bane ?? 'none'})`);
    }
  }, 1_800_000);
});

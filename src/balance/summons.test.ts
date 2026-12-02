import { describe, it } from 'vitest';
import type { ThemeId } from '../core/types';
import { MONSTERS } from '../data/monsters';
import type { MonsterDef } from '../core/types';
import { simulateFight } from '../rules/sim';
import { presetHero, withItems } from '../rules/testing/heroes';
import { measureRooms } from './rooms';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/**
 * Summon item measurement (opt-in: SUMMONS=1; docs/SUMMONS.md has the table). A boss room of a few floors per depth band is fought from a fresh,
 * rested party (the room harness, expert bot hero, Blink Dog) without the item and with it in the pack (the bot calls it in a hard fight:
 * sim.ts `summonUse`). SUMMON_N sets the floors per cell (default 25), SUMMON_ONLY a comma list of item ids.
 */
const BANDS: Array<{ theme: ThemeId; depth: number; items: string[] }> = [
  { theme: 'warrens', depth: 4, items: ['bag_of_tricks_gray', 'elemental_gem_fire', 'figurine_silver_raven'] },
  { theme: 'crypt', depth: 7, items: ['bag_of_tricks_rust', 'elemental_gem_earth', 'figurine_onyx_dog', 'figurine_ivory_goats'] },
  { theme: 'depths', depth: 10, items: ['elemental_gem_water', 'figurine_bronze_griffon', 'figurine_golden_lions', 'horn_of_valhalla_silver', 'bag_of_tricks_tan'] },
  { theme: 'hell', depth: 16, items: ['elemental_gem_air', 'figurine_marble_elephant', 'horn_of_valhalla_bronze', 'horn_of_valhalla_iron'] },
];

function winRate(theme: ThemeId, depth: number, n: number, item?: string): number {
  const r = measureRooms(theme, depth, { floors: n, seed0: 900, only: 'boss', ...(item ? { bane: item } : {}) });
  const boss = r.outcomes.filter((o) => o.role === 'boss');
  return boss.length === 0 ? NaN : boss.filter((o) => !o.heroDied).length / boss.length;
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;
const only = (env['SUMMON_ONLY'] ?? '').split(',').filter(Boolean);

describe('summon item measurement', () => {
  for (const b of BANDS) {
    it.skipIf(!env['SUMMONS'])(`REPORT ${b.theme} d${b.depth}`, () => {
      const n = Number(env['SUMMON_N'] ?? 25);
      const base = winRate(b.theme, b.depth, n);
      console.log(`${b.theme} d${b.depth}  baseline ${pct(base)}  (n=${n})`);
      for (const item of b.items.filter((i) => only.length === 0 || only.includes(i))) {
        const w = winRate(b.theme, b.depth, n, item);
        console.log(`  ${item.padEnd(28)} ${pct(w).padStart(4)}  delta ${Math.round((w - base) * 100)}`);
      }
    }, 1_200_000);
  }
});

/**
 * Deep bands: the room harness hero is strong enough that boss rooms from floor 10 on are won 100% of the time without any item, so the
 * numbers there show only that an item does no harm. These duels (the plain scripted Fighter of the depth's level, no companion, a boss
 * from an open arena, `simulateFight`) sit nearer 50% without the item.
 */
const DUELS: Array<{ depth: number; level: number; boss: string; items: string[] }> = [
  { depth: 6, level: 6, boss: 'hill_giant', items: ['elemental_gem_fire', 'figurine_onyx_dog', 'bag_of_tricks_rust'] },
  { depth: 10, level: 10, boss: 'stone_golem', items: ['elemental_gem_earth', 'figurine_bronze_griffon', 'figurine_golden_lions', 'horn_of_valhalla_silver'] },
  { depth: 14, level: 14, boss: 'storm_giant', items: ['elemental_gem_air', 'horn_of_valhalla_bronze', 'figurine_marble_elephant'] },
  { depth: 18, level: 18, boss: 'adult_red_dragon', items: ['elemental_gem_fire', 'horn_of_valhalla_iron', 'figurine_marble_elephant'] },
];

describe('summon item duels', () => {
  for (const d of DUELS) {
    it.skipIf(!env['SUMMONS'])(`DUEL d${d.depth} vs ${d.boss}`, () => {
      const n = Number(env['SUMMON_DUEL_N'] ?? 60);
      const boss = MONSTERS.find((m) => m.id === d.boss) as MonsterDef;
      const base = presetHero('great_weapon', d.level);
      const rate = (items: string[]): number => simulateFight(withItems(base, ...items), [boss], { fights: n, seed: 40, depth: d.depth, startDistance: 8 }).winRate;
      const b = rate([]);
      console.log(`d${d.depth} L${d.level} vs ${d.boss}  baseline ${pct(b)}  (n=${n})`);
      for (const item of d.items.filter((i) => only.length === 0 || only.includes(i))) {
        const w = rate([item]);
        console.log(`  ${item.padEnd(28)} ${pct(w).padStart(4)}  delta ${Math.round((w - b) * 100)}`);
      }
    }, 1_200_000);
  }
});

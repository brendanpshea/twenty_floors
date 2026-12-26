/**
 * Generator, not a test: with GEN_MONSTER_FLOORS=1 it writes tools/assets/monster-floors.json (monster id -> the floors it can appear
 * on, worked out from the encounter tables the way buildEncounters filters its cast, without the random sampling, so slightly generous).
 * tools/assets/build-portraits.py reads that file to split the monster portraits into depth-band atlases.
 */
import { writeFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { MONSTERS } from '../data/monsters';
import { ENCOUNTER_TUNING, borrowedBosses, fewFactorAt, levelBudgetAt } from '../rules/encounters';
import { LAIR_TUNING } from '../core/lair';
import type { ThemeId } from '../core/types';

const OUT = new URL('../../tools/assets/monster-floors.json', import.meta.url);

describe.runIf(process.env['GEN_MONSTER_FLOORS'])('monster floors', () => {
  it('writes monster-floors.json', () => {
    const t = ENCOUNTER_TUNING;
    const pairs = new Set<string>();
    for (const [theme, byDepth] of Object.entries(t.themeTuning)) for (const d of Object.keys(byDepth ?? {})) pairs.add(`${theme}:${d}`);
    for (const theme of ['warrens', 'forest', 'crypt', 'depths', 'sewers', 'marsh']) for (const d of [1, 2, 3]) pairs.add(`${theme}:${d}`);
    const floors = new Map<string, Set<number>>();
    const add = (id: string, d: number): void => {
      if (!floors.has(id)) floors.set(id, new Set());
      floors.get(id)!.add(d);
    };
    for (const key of pairs) {
      const [theme, ds] = key.split(':') as [ThemeId, string];
      const depth = Number(ds);
      const themed = MONSTERS.filter((m) => m.themes.includes(theme));
      const forcedId = t.themeTuning[theme]?.[depth]?.boss ?? t.bossByDepth[depth];
      const forced = forcedId ? themed.find((m) => m.id === forcedId) : undefined;
      if (forced) add(forced.id, depth);
      const isBoss = (m: { id: string; role: string }): boolean => (forced ? m.id === forced.id : m.role === 'boss');
      if (!forced) {
        let bosses = themed.filter(isBoss);
        if (bosses.length > 1) {
          const lo = depth * t.bossCrBand[0];
          const hi = depth * t.bossCrBand[1];
          const miss = (m: { cr: number }): number => (m.cr < lo ? lo - m.cr : m.cr > hi ? m.cr - hi : 0);
          const best = Math.min(...bosses.map(miss));
          bosses = bosses.filter((m) => miss(m) === best);
        }
        bosses.forEach((m) => add(m.id, depth));
      }
      const eliteCr = depth >= t.eliteBossFromDepth && forced ? Math.min(depth * t.eliteBossCr, forced.cr - 1) : -1;
      const borrowedAll = borrowedBosses(MONSTERS, depth, theme, forced?.id);
      const borrowedIds = new Set(borrowedAll.map((m) => m.id));
      const eligible = [...themed, ...borrowedAll.filter((m) => !themed.some((x) => x.id === m.id))].filter(
        (m) =>
          !isBoss(m) &&
          (m.role !== 'boss' || m.cr <= eliteCr || borrowedIds.has(m.id)) &&
          depth >= (t.monsterMinDepth[m.id] ?? 1) &&
          depth <= (t.monsterMaxDepth[m.id] ?? Infinity),
      );
      if (eligible.length === 0) continue;
      const budget = levelBudgetAt(depth, theme);
      const affordable = eligible.filter((m) => m.xp <= budget * fewFactorAt(depth) * t.soloFactor * t.castBudgetFactor);
      const cheapest = Math.min(...eligible.map((m) => m.xp));
      const inReach = affordable.length > 0 ? affordable : eligible.filter((m) => m.xp === cheapest);
      const minCr = Math.floor(depth * t.minCrPerDepth);
      const worth = budget * fewFactorAt(depth) * t.soloFactor * t.castFloorFactor;
      const strong = inReach.filter((m) => m.cr >= minCr && m.xp >= worth);
      const fallback = inReach.filter((m) => m.cr >= minCr);
      const regular = strong.length > 0 ? strong : fallback.length > 0 ? fallback : inReach;
      regular.forEach((m) => add(m.id, depth));
      // Boss-room escorts and the weak kinds a boss or a swarm room may bring.
      for (const id of t.escortExtras[theme] ?? []) add(id, depth);
      // Minions a boss brings along, and borrowed elite bosses.
      eligible.filter((m) => m.role === 'minion' && m.cr >= minCr / 2).forEach((m) => add(m.id, depth));
    }
    // The lair floor: every colour's dragons and mini-bosses, and the kobolds.
    for (const c of Object.values(LAIR_TUNING.colours)) for (const id of [c.adult, c.young, ...c.miniBosses]) add(id, 20);
    for (const m of MONSTERS) if (m.themes.includes('lair')) add(m.id, 20);
    const out: Record<string, number[]> = {};
    for (const id of [...floors.keys()].sort()) out[id] = [...floors.get(id)!].sort((a, b) => a - b);
    const all = MONSTERS.map((m) => ({ id: m.id, name: m.name })).sort((a, b) => a.id.localeCompare(b.id));
    writeFileSync(OUT.pathname, JSON.stringify({ floors: out, monsters: all }, null, 1) + '\n');
  });
});

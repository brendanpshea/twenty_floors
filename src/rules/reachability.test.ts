import { describe, expect, it } from 'vitest';
import { Rng, floorSeed } from '../core/rng';
import { generateFloor } from '../gen';
import { planRunThemes } from '../core/themes';
import type { FloorPlan, SpawnSlot, ThemeId } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { ELITE_MONSTERS } from '../data/monsters/elites';
import { ENCOUNTER_TUNING, buildEncounters } from './encounters';
import { makePlan } from './testing/fixtures';

/**
 * Every monster of the bestiary can turn up in a run: as a room monster, a boss, or a boss-room escort (ENCOUNTER_TUNING.escortExtras).
 * The test plays buildEncounters on a stand-in floor for every (theme, depth) pairing a run can produce (both the default run, whose
 * first three floors are fixed, and a fully randomized one) and records which monster ids came out.
 */

/** Monsters that never turn up, each with the reason and the way out. A design decision, not a bug: do not force them in. */
const NEVER_APPEARS: Record<string, string> = {
  imp: 'CR 1 hell escort filler: hell is floors 15-19 only, and from floor 15 escort extras must be CR 3+ (ENCOUNTER_TUNING.escortExtraStrongFrom). Option: a summoned familiar of a hell caster.',
  kobold_warrior: 'CR 1/8: the strength floor of floor 20 (src/rules/lairEncounters.ts) and the no-weak-filler rule for escorts from floor 15 (ENCOUNTER_TUNING.escortExtraStrongFrom) leave no place for it; the final floor fields the house kobolds instead.',
  lich: 'CR 21 boss; the library floors (7-15) have tuned bosses of CR 6-12. Option: a lair-depth floor boss, or a final-floor variant.',
  pit_fiend: 'CR 20 boss; hell floors (15-19) end on a balor (CR 19). Option: a floor 20 alternative to the lair, or replace the balor on floor 19.',
  ancient_white_dragon: 'CR 20 boss; ice floors end by 18. Option: lair floor variant.',
  ancient_red_dragon: 'CR 24 boss; the lair (floor 20) boss is the adult red dragon (CR 17) by balance. Option: a harder lair variant after a win.',
};

const slot = (roomId: number, x: number, y: number, role: SpawnSlot['role'] = 'monster'): SpawnSlot => ({ roomId, role, pos: { x, y } });

function standInFloor(depth: number, theme: ThemeId): FloorPlan {
  const roles = ['entrance', 'combat', 'combat', 'combat', 'treasure', 'passage', 'combat', 'boss'] as const;
  const spawns: SpawnSlot[] = [];
  for (let r = 1; r < roles.length - 1; r++) for (let i = 0; i < 6; i++) spawns.push(slot(r, r * 10 + i, i));
  spawns.push(slot(7, 70, 1, 'boss'));
  for (let i = 0; i < 6; i++) spawns.push(slot(7, 71 + i, 3));
  return makePlan(depth, theme, roles.map((role, i) => ({ role, distanceFromEntrance: i })), spawns);
}

/** The staged final floor (src/rules/lairEncounters.ts) needs a real plan: its rooms and the dragon's colour come from the generator. */
function lairIds(into: Map<string, string>): void {
  for (let s = 1; s <= 60; s++) {
    const plan = generateFloor({ seed: floorSeed(s, 20), depth: 20, theme: 'lair' });
    for (const p of buildEncounters(plan, MONSTERS, new Rng(s).fork('encounters'))) if (!into.has(p.creature.defId)) into.set(p.creature.defId, `lair(${plan.lair?.colour})@20`);
  }
}

describe('bestiary reachability', () => {
  const pairs = new Set<string>();
  for (const fixedFloors of [3, 0]) for (let s = 1; s <= 300; s++) planRunThemes(s, { fixedFloors }).forEach((t, i) => pairs.add(`${t}:${i + 1}`));
  const seen = new Map<string, string>();
  for (const key of pairs) {
    const [theme, d] = key.split(':') as [ThemeId, string];
    const depth = Number(d);
    for (let s = 1; s <= 150; s++) {
      for (const p of buildEncounters(standInFloor(depth, theme), MONSTERS, new Rng(s * 7919 + depth))) {
        if (!seen.has(p.creature.defId)) seen.set(p.creature.defId, `${theme}@${depth}`);
      }
    }
  }

  lairIds(seen);

  it('every monster has a theme and every escort extra is a monster of its theme', () => {
    for (const m of MONSTERS) expect(m.themes.length, m.id).toBeGreaterThan(0);
    for (const [theme, ids] of Object.entries(ENCOUNTER_TUNING.escortExtras)) {
      for (const id of ids ?? []) {
        const m = MONSTERS.find((x) => x.id === id);
        expect(m, `${id} exists`).toBeDefined();
        expect(m!.themes, `${id} has theme ${theme}`).toContain(theme);
      }
    }
  });

  it('every monster appears somewhere, except the declared exceptions', () => {
    const missing = MONSTERS.filter((m) => !seen.has(m.id) && !(m.id in NEVER_APPEARS)).map((m) => m.id);
    expect(missing).toEqual([]);
  });

  it('the high-tier humanoids and undead (HOUSE RULE) all turn up, on the late floors they were made for', () => {
    for (const m of ELITE_MONSTERS) {
      expect(seen.has(m.id), `${m.id} never appears`).toBe(true);
      const depth = Number((seen.get(m.id) as string).split('@')[1]);
      expect(depth, `${m.id} first seen at floor ${depth}`).toBeGreaterThanOrEqual(Math.max(1, Math.floor(m.cr * 0.6)));
    }
  });

  it('the exception list holds only monsters that really never appear', () => {
    for (const id of Object.keys(NEVER_APPEARS)) {
      expect(MONSTERS.some((m) => m.id === id), `${id} exists`).toBe(true);
      expect(seen.has(id), `${id} now appears (${seen.get(id)}): remove it from NEVER_APPEARS`).toBe(false);
    }
  });
});

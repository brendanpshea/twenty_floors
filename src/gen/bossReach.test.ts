import { describe, expect, it } from 'vitest';
import { ALL_THEMES } from './auditSweep';
import { BOSS_FAR, bossFarNeeds, bossFarProblems, bossLineNeed, bossReach } from './bossReach';
import { generateFloorReport } from './generate';
import { validateFloor } from './index';

describe('the boss room keeps its distance from the entrance', () => {
  it('holds over a range of seeds, depths and themes (walk, rooms, fights, straight line, out of sight)', () => {
    let floors = 0;
    for (const theme of ALL_THEMES) {
      for (const depth of [1, 3, 9, 20]) {
        for (let seed = 1; seed <= 8; seed++) {
          const rep = generateFloorReport({ seed, depth, theme });
          const plan = rep.plan;
          if (rep.fallback) continue; // the fixed six-room layout is exempt (it is validated on its own in gen.test.ts)
          floors++;
          const r = bossReach(plan);
          const tag = `${theme} d${depth} s${seed}`;
          expect(r, tag).not.toBeNull();
          if (!r) continue;
          const need = bossFarNeeds(plan);
          expect(bossFarProblems(plan), tag).toEqual([]);
          expect(r.seen, `${tag} boss in view`).toBe(false);
          expect(r.line, `${tag} straight line`).toBeGreaterThanOrEqual(bossLineNeed(plan.width, plan.height));
          expect(r.rooms, `${tag} rooms`).toBeGreaterThanOrEqual(need.rooms);
          expect(r.combat, `${tag} fights`).toBeGreaterThanOrEqual(need.combat);
          expect(r.walk, `${tag} walk`).toBeGreaterThanOrEqual(need.walk);
        }
      }
    }
    expect(floors).toBeGreaterThan(500);
  });

  it('is part of the floor validator', () => {
    const plan = generateFloorReport({ seed: 5, depth: 3, theme: 'crypt' }).plan;
    expect(validateFloor(plan)).toEqual([]);
    // Pretend the hero starts right at the boss door: the validator must object.
    const boss = plan.rooms.find((x) => x.role === 'boss');
    expect(boss).toBeDefined();
    const moved = { ...plan, entrance: { ...(boss as { center: { x: number; y: number } }).center } };
    expect(bossFarProblems(moved).length).toBeGreaterThan(0);
  });

  it('thresholds are tunable and scale down on small grids', () => {
    expect(bossLineNeed(64, 64)).toBe(BOSS_FAR.line);
    expect(bossLineNeed(20, 20)).toBeLessThan(BOSS_FAR.line);
    expect(bossLineNeed(8, 8)).toBeGreaterThanOrEqual(6);
  });
});

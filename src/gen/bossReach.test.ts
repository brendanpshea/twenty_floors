import { describe, expect, it } from 'vitest';
import { ALL_THEMES } from './auditSweep';
import { BOSS_FAR, bossFarNeeds, bossFarProblems, bossReach } from './bossReach';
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

  it('most of the floor lies on the way to the boss, with a chest near it', () => {
    for (const theme of ALL_THEMES) {
      for (const depth of [2, 7, 14]) {
        for (let seed = 1; seed <= 6; seed++) {
          const rep = generateFloorReport({ seed, depth, theme });
          if (rep.fallback) continue;
          const r = bossReach(rep.plan);
          const tag = `${theme} d${depth} s${seed}`;
          const slots = rep.plan.spawns.filter((s) => s.role === 'monster' && rep.plan.rooms[s.roomId]?.role === 'combat');
          const on = slots.filter((s) => r?.path.includes(s.roomId)).length;
          expect(on, `${tag} monsters on the way`).toBeGreaterThanOrEqual(BOSS_FAR.share * slots.length);
          const w = rep.plan.width;
          const chests = rep.plan.spawns.filter((s) => s.role === 'chest' && (r?.path.includes(s.roomId) || r?.cells.some((i) => Math.max(Math.abs((i % w) - s.pos.x), Math.abs(((i / w) | 0) - s.pos.y)) <= BOSS_FAR.chestReach)));
          expect(chests.length, `${tag} chests near the way`).toBeGreaterThanOrEqual(BOSS_FAR.chests);
        }
      }
    }
  });
});

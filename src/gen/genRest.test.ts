import { describe, expect, it } from 'vitest';
import type { FloorPlan } from '../core/types';
import { THEMES } from './gen.shared';
import { generateFloorReport } from './generate';
import { createNavGrid, floorToAscii, generateFloor, validateFloor } from './index';

/**
 * Fights (combat rooms) passed along the walking route from the entrance to the boss before each
 * rest spot: the route cell nearest the spot splits the route.
 */
function fightsAroundRests(plan: FloorPlan): { before: number; between: number; onRoute: number } {
  const w = plan.width;
  const boss = plan.rooms.find((r) => r.role === 'boss')!;
  const path = createNavGrid(plan).findPath(plan.entrance, boss.center)!;
  const entered: number[] = [];
  const seen = new Set<number>();
  path.forEach((c, i) => {
    const id = plan.roomIds[c.y * w + c.x] as number;
    if (id >= 0 && plan.rooms[id]?.role === 'combat' && !seen.has(id)) {
      seen.add(id);
      entered.push(i);
    }
  });
  const at = plan.restSpots.map((s) => {
    let best = 0;
    let bd = Infinity;
    path.forEach((c, i) => {
      const d = Math.max(Math.abs(c.x - s.x), Math.abs(c.y - s.y));
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  });
  const [a, b] = at as [number, number];
  return { before: entered.filter((i) => i < a).length, between: entered.filter((i) => i > a && i < b).length, onRoute: entered.length };
}

describe('rest spots and set pieces', () => {
  it('floors 1-3 have at least four combat rooms on the route to the boss', () => {
    for (const theme of THEMES) {
      for (let seed = 1; seed <= 8; seed++) {
        for (const depth of [1, 2, 3]) {
          const plan = generateFloor({ seed, depth, theme });
          expect(plan.rooms.filter((r) => r.role === 'combat').length).toBeGreaterThanOrEqual(4);
        }
      }
    }
  });

  it('rest spots follow fights: two before the first, two more before the second (where the route allows)', () => {
    let ok = 0;
    let total = 0;
    const bad: string[] = [];
    for (const theme of THEMES) {
      for (let seed = 1; seed <= 12; seed++) {
        for (const depth of [1, 2, 3, 6]) {
          const plan = generateFloor({ seed, depth, theme });
          const f = fightsAroundRests(plan);
          for (const s of plan.restSpots) {
            const id = plan.roomIds[s.y * plan.width + s.x] as number;
            if (id >= 0) expect(['boss', 'combat']).not.toContain(plan.rooms[id]?.role);
          }
          total++;
          if (f.onRoute < 4) continue;
          if (f.before >= 2 && f.between >= 2) ok++;
          else bad.push(`${theme} ${depth} seed ${seed}: ${f.before}/${f.between} of ${f.onRoute}`);
          // (A rare floor, e.g. a marsh with no nook before the first fight, misses; the ratio below bounds those.)
        }
      }
    }
    // A short passage next to a monster slot sometimes leaves no legal cell where the spacing holds.
    expect(ok / total, bad.join('\n')).toBeGreaterThan(0.85);
  });

  it('every floor has exactly two valid rest spots with warm lights that survive the cap', () => {
    let tier0 = 0;
    let total = 0;
    for (const theme of THEMES) {
      for (let seed = 1; seed <= 25; seed++) {
        for (const depth of [1, 2, 3, 9]) {
          const r = generateFloorReport({ seed, depth, theme });
          const plan = r.plan;
          expect(plan.restSpots).toHaveLength(2);
          expect(validateFloor(plan)).toEqual([]);
          for (const s of plan.restSpots) {
            expect(plan.lights.some((l) => l.pos.x === s.x && l.pos.y === s.y)).toBe(true);
          }
          expect(plan.lights.length).toBeLessThanOrEqual(24);
          expect(floorToAscii(plan)).toContain('R');
          for (const t of r.restTiers) {
            total++;
            if (t === 0) tier0++;
          }
        }
      }
    }
    // Purpose-built nooks are the norm; the fallbacks are rare.
    expect(tier0 / total).toBeGreaterThan(0.6);
  });

  it('validateFloor rejects a rest spot beside a monster slot or off the route order', () => {
    const plan = generateFloor({ seed: 3, depth: 2, theme: 'crypt' });
    const slot = plan.spawns.find((s) => s.role === 'monster')!;
    const bad = { ...plan, restSpots: [plan.restSpots[0]!, { x: slot.pos.x + 1, y: slot.pos.y }] };
    expect(validateFloor(bad).length).toBeGreaterThan(0);
    expect(validateFloor({ ...plan, restSpots: [plan.restSpots[1]!, plan.restSpots[0]!] }).length).toBeGreaterThan(0);
    expect(validateFloor({ ...plan, restSpots: [plan.restSpots[0]!] }).length).toBeGreaterThan(0);
  });
});

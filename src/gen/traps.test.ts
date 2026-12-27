import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { CellKind, type FloorPlan, type GridPos, type ThemeId } from '../core/types';
import { trapsForDepth } from '../data/traps';
import { generateFloor } from './generate';
import { placeTraps, trapCandidates, trapCountRange } from './traps';

const THEMES: ThemeId[] = ['warrens', 'crypt', 'depths', 'sewers', 'fungal', 'hold', 'library', 'foundry', 'ice', 'ruin', 'hell', 'lair', 'forest', 'marsh', 'peaks'];
const DEPTHS = [1, 2, 4, 8, 9, 12, 20];
const cheb = (a: GridPos, b: GridPos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const rngFor = (seed: number, attempt: number): Rng => new Rng(seed).fork(`traps:${attempt}:place`);

function floors(): { plan: FloorPlan; theme: ThemeId; depth: number }[] {
  const out: { plan: FloorPlan; theme: ThemeId; depth: number }[] = [];
  for (const theme of THEMES) for (const depth of DEPTHS) out.push({ plan: generateFloor({ seed: 7 + depth, depth, theme }), theme, depth });
  return out;
}
const all = floors();

describe('trap counts', () => {
  it('floor 1: one; floors 2-4: one or two; to 8: two or three; deeper: three or four', () => {
    expect([1, 2, 8, 9, 20].map(trapCountRange)).toEqual([[1, 1], [1, 2], [2, 3], [3, 4], [3, 4]]);
    for (const { plan, depth } of all) {
      const [lo, hi] = trapCountRange(depth);
      for (let attempt = 0; attempt < 4; attempt++) {
        const n = placeTraps(plan, rngFor(depth, attempt)).length;
        expect(n).toBeLessThanOrEqual(hi);
        // A tiny floor may not have room for every trap, but the great majority hold the full count.
        expect(n).toBeGreaterThanOrEqual(Math.min(lo, 1));
      }
    }
    const full = all.filter(({ plan, depth }) => placeTraps(plan, rngFor(1, 0)).length >= trapCountRange(depth)[0]);
    expect(full.length / all.length).toBeGreaterThan(0.95);
  });
});

describe('trap placement rules', () => {
  it('never on the stairs, the entrance or boss rooms, near the start, rest sites, chests, monster posts or props, and only on plain floor', () => {
    for (const { plan, theme, depth } of all) {
      const roleOf = new Map(plan.rooms.map((r) => [r.id, r.role]));
      const blocked = new Set(plan.props.map((p) => p.pos.y * plan.width + p.pos.x));
      for (let attempt = 0; attempt < 5; attempt++) {
        for (const t of placeTraps(plan, rngFor(depth * 3, attempt))) {
          const where = `${theme} floor ${depth} attempt ${attempt} at ${t.pos.x},${t.pos.y}`;
          const i = t.pos.y * plan.width + t.pos.x;
          expect([CellKind.Floor, CellKind.Door], where).toContain(plan.kinds[i]);
          expect(cheb(t.pos, plan.exit), where).toBeGreaterThan(1);
          expect(cheb(t.pos, plan.entrance), `${where} (start)`).toBeGreaterThan(1);
          const role = roleOf.get(plan.roomIds[i] as number);
          expect(role, where).not.toBe('entrance');
          expect(role, where).not.toBe('boss');
          for (const r of plan.restSpots) expect(cheb(t.pos, r), `${where} (rest)`).toBeGreaterThan(1);
          for (const s of plan.spawns) {
            expect(`${s.pos.x},${s.pos.y}`, `${where} (spawn)`).not.toBe(`${t.pos.x},${t.pos.y}`);
            if (s.role === 'chest') expect(cheb(t.pos, s.pos), `${where} (chest)`).toBeGreaterThan(1);
          }
          expect(blocked.has(i), `${where} (prop)`).toBe(false);
        }
      }
    }
  });

  it('keeps traps apart, and picks only traps that exist at the floor depth', () => {
    for (const { plan, depth } of all) {
      const legal = new Set(trapsForDepth(depth).map((d) => d.id));
      const spots = placeTraps(plan, rngFor(depth, 1));
      for (const a of spots) {
        expect(legal.has(a.kind)).toBe(true);
        for (const b of spots) if (a !== b) expect(cheb(a.pos, b.pos)).toBeGreaterThanOrEqual(4);
      }
    }
    expect(placeTraps(generateFloor({ seed: 3, depth: 3, theme: 'crypt' }), rngFor(3, 0)).every((t) => t.kind !== 'rollingStone')).toBe(true);
  });

  it('sits mostly in passages and doorways, with some inside rooms', () => {
    let passage = 0;
    let room = 0;
    for (const { plan, depth } of all) {
      const pool = trapCandidates(plan);
      const inPassage = new Set(pool.passage.map((p) => `${p.x},${p.y}`));
      for (let attempt = 0; attempt < 6; attempt++) {
        for (const t of placeTraps(plan, rngFor(depth, attempt))) {
          if (inPassage.has(`${t.pos.x},${t.pos.y}`)) passage++;
          else room++;
        }
      }
    }
    expect(passage / (passage + room)).toBeGreaterThan(0.55);
    expect(room).toBeGreaterThan(0);
  });
});

describe('traps are rolled per attempt', () => {
  it('the same attempt gives the same traps; another attempt re-rolls them; the floor itself is untouched', () => {
    let differing = 0;
    let total = 0;
    for (const { plan, depth } of all) {
      const before = Array.from(plan.kinds).join('');
      const a0 = placeTraps(plan, rngFor(depth, 0));
      expect(placeTraps(plan, rngFor(depth, 0))).toEqual(a0);
      const a1 = placeTraps(plan, rngFor(depth, 1));
      total++;
      if (JSON.stringify(a0) !== JSON.stringify(a1)) differing++;
      expect(Array.from(plan.kinds).join('')).toBe(before);
    }
    expect(differing / total).toBeGreaterThan(0.9);
  });
});

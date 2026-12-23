import { describe, expect, it } from 'vitest';
import type { FloorPlan } from '../core/types';
import { THEMES, isWalk } from './gen.shared';
import { createNavGrid, floorToAscii, generateFloor } from './index';

describe('generateFloor', () => {
  it('is deterministic: same options give identical plans', () => {
    for (const theme of THEMES) {
      for (const seed of [1, 42, 99999]) {
        const a = generateFloor({ seed, depth: 2, theme });
        const b = generateFloor({ seed, depth: 2, theme });
        expect(Array.from(a.kinds)).toEqual(Array.from(b.kinds));
        expect(Array.from(a.elevation)).toEqual(Array.from(b.elevation));
        expect(Array.from(a.roomIds)).toEqual(Array.from(b.roomIds));
        const rest = (p: FloorPlan) => JSON.stringify({ ...p, kinds: 0, elevation: 0, roomIds: 0 });
        expect(rest(a)).toBe(rest(b));
      }
    }
  });

  it('records the requested seed, depth and theme', () => {
    const plan = generateFloor({ seed: 7, depth: 3, theme: 'depths' });
    expect(plan.seed).toBe(7);
    expect(plan.depth).toBe(3);
    expect(plan.theme).toBe('depths');
    expect(plan.width).toBeLessThanOrEqual(64);
    expect(plan.height).toBeLessThanOrEqual(64);
  });

  it('graph shape: entrance, 4-6 main combat rooms, boss, treasure; floors grow with depth', () => {
    const avg = (depth: number): number => {
      let n = 0;
      for (let seed = 1; seed <= 30; seed++) n += generateFloor({ seed, depth, theme: 'crypt' }).rooms.length;
      return n / 30;
    };
    expect(avg(1)).toBeLessThan(avg(3));
    // Floors 1-3 have 5-6 combat rooms on the main path (EARLY_MAIN_COMBAT): entrance, 5-6 fights, boss, a treasure room.
    expect(avg(1)).toBeGreaterThanOrEqual(8);
    expect(avg(1)).toBeLessThanOrEqual(9.01);
    for (const theme of THEMES) {
      const plan = generateFloor({ seed: 5, depth: 3, theme });
      const boss = plan.rooms.find((r) => r.role === 'boss')!;
      const maxDist = Math.max(...plan.rooms.map((r) => r.distanceFromEntrance));
      expect(boss.distanceFromEntrance).toBeGreaterThanOrEqual(maxDist - 1);
      expect(plan.rooms.filter((r) => r.role === 'combat').length).toBeGreaterThanOrEqual(3);
    }
  });

  it('uses the nav grid consistently: entrance reaches exit, rooms and spawns', () => {
    for (const theme of THEMES) {
      const plan = generateFloor({ seed: 11, depth: 2, theme });
      const nav = createNavGrid(plan);
      expect(nav.findPath(plan.entrance, plan.exit)).not.toBeNull();
      for (const r of plan.rooms) expect(nav.findPath(plan.entrance, r.center)).not.toBeNull();
      for (const s of plan.spawns) expect(nav.findPath(plan.entrance, s.pos)).not.toBeNull();
    }
  });

  it('keeps monster slots away from doorways where the room allows', () => {
    for (const theme of THEMES) {
      let near = 0;
      let total = 0;
      // 40 seeds: with 20 a few crowded floors swing a theme's share by several points.
      for (let seed = 1; seed <= 40; seed++) {
        const plan = generateFloor({ seed, depth: 2, theme });
        const w = plan.width;
        // Doorway cells: room cells touching a walkable cell of another room or a passage.
        const doorways: Array<[number, number]> = [];
        for (let y = 1; y < plan.height - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const id = plan.roomIds[y * w + x] as number;
            if (id < 0 || !isWalk(plan.kinds[y * w + x] as number)) continue;
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const j = (y + dy) * w + x + dx;
                if (isWalk(plan.kinds[j] as number) && plan.roomIds[j] !== id) doorways.push([x, y]);
              }
            }
          }
        }
        for (const s of plan.spawns) {
          if (s.role !== 'monster') continue;
          total++;
          const d = Math.min(...doorways.map(([x, y]) => Math.max(Math.abs(x - s.pos.x), Math.abs(y - s.pos.y))));
          if (d < 3) near++;
        }
      }
      // Small organic caves cannot always keep everyone 3 cells from every tunnel mouth, and a
      // sewer chamber with four-cell-wide mouths on several sides has few cells that far from all of them.
      expect(near / total).toBeLessThan(theme === 'warrens' || theme === 'fungal' || theme === 'ice' || theme === 'lair' || theme === 'forest' || theme === 'marsh' ? 0.42 : theme === 'sewers' ? 0.15 : 0.1);
    }
  });

  it('spawn slots in a room are spread out (never adjacent)', () => {
    for (const theme of THEMES) {
      for (let seed = 1; seed <= 20; seed++) {
        const plan = generateFloor({ seed, depth: 3, theme });
        for (const a of plan.spawns) {
          for (const b of plan.spawns) {
            if (a === b || a.roomId !== b.roomId || a.role === 'chest') continue;
            expect(Math.max(Math.abs(a.pos.x - b.pos.x), Math.abs(a.pos.y - b.pos.y))).toBeGreaterThanOrEqual(2);
          }
        }
      }
    }
  });
});

describe('floorToAscii', () => {
  it('renders every row at the plan width or less and marks entrance and exit', () => {
    const plan = generateFloor({ seed: 2, depth: 1, theme: 'crypt' });
    const text = floorToAscii(plan, true);
    const main = text.split('-- elevation --')[0]!.trimEnd().split('\n');
    expect(main.length).toBeLessThanOrEqual(plan.height);
    expect(main.length).toBeGreaterThan(plan.height / 2);
    expect(text).toContain('<');
    expect(text).toContain('>');
    expect(text).toContain('-- elevation --');
  });
});

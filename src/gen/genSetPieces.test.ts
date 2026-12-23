import { describe, expect, it } from 'vitest';
import { CellKind } from '../core/types';
import { THEMES } from './gen.shared';
import { generateFloorReport } from './generate';
import { generateFloor } from './index';

describe('rest spots and set pieces', () => {
  it('every floor records a set piece, and each theme shows variety', () => {
    for (const theme of THEMES) {
      const seen = new Set<string>();
      for (let seed = 1; seed <= 40; seed++) {
        const r = generateFloorReport({ seed, depth: 1 + (seed % 3), theme });
        expect(r.setPiece).toBeTruthy();
        seen.add(r.setPiece as string);
      }
      // The marsh has two set pieces of its own; the crack is only the fallback (see the next test).
      expect(seen.size).toBeGreaterThanOrEqual(theme === 'marsh' ? 2 : 3);
    }
  });

  it('every set piece turns up, and the newer ones leave their mark on the plan', () => {
    const want: Record<string, string[]> = {
      warrens: ['lake', 'tiers', 'crack', 'columns', 'stream'],
      crypt: ['ambulatory', 'grandNave', 'collapsed', 'moat', 'pitHall'],
      depths: ['amphitheatre', 'twinBridge', 'landing', 'well', 'mesa'],
      sewers: ['sluice', 'floodedHall', 'grandCistern'],
      fungal: ['grove', 'lake', 'stream', 'columns', 'crack'],
      hold: ['trainingYard', 'greatHall', 'stockade'],
      library: ['rotunda', 'grandStacks', 'drownedWing'],
      foundry: ['amphitheatre', 'twinBridge', 'landing', 'well', 'mesa'],
      ice: ['lake', 'tiers', 'crack', 'columns', 'stream'],
      ruin: ['sunkenGarden', 'grove', 'brokenHall'],
      hell: ['chainPit', 'trench', 'summoning'],
      lair: ['crack', 'tiers', 'columns', 'lake'],
      forest: ['lake', 'stream', 'tiers', 'columns', 'grove', 'crack'],
      // The crack is the marsh's fallback; floors 1-3 have full-size islands, where lake and stream fit (deeper below).
      marsh: ['lake', 'stream', 'crack'],
      peaks: ['amphitheatre', 'twinBridge', 'landing', 'well', 'mesa'],
      drowned: ['tideHall', 'sunkenCourt', 'colonnade'],
    };
    for (const theme of THEMES) {
      const seen = new Set<string>();
      for (let seed = 1; seed <= 60; seed++) {
        const r = generateFloorReport({ seed, depth: 1 + (seed % 3), theme });
        const plan = r.plan;
        const { width: w, height: h, kinds } = plan;
        seen.add(r.setPiece as string);
        const count = (pred: (i: number) => boolean): number => {
          let n = 0;
          for (let i = 0; i < w * h; i++) if (pred(i)) n++;
          return n;
        };
        const water = count((i) => kinds[i] === CellKind.Water);
        if (theme === 'crypt') {
          // The moat is the crypt's only water: a ring of 20 cells in one combat room.
          expect(water).toBe(r.setPiece === 'moat' ? 20 : 0);
          if (r.setPiece === 'moat') {
            const rooms = new Set<number>();
            for (let i = 0; i < w * h; i++) if (kinds[i] === CellKind.Water) rooms.add(plan.roomIds[i] as number);
            expect(rooms.size).toBe(1);
            expect(plan.rooms[[...rooms][0] as number]?.role).toBe('combat');
          }
        }
        if (theme === 'crypt' && r.setPiece === 'pitHall') {
          // Four 2x2 pits, all in one combat room.
          const rooms = new Set<number>();
          for (let i = 0; i < w * h; i++) if (kinds[i] === CellKind.Chasm) rooms.add(plan.roomIds[i] as number);
          // The set piece's 16 cells in one combat room; the terrain pass may add a small collapsed patch to a bare room.
          const perRoom = new Map<number, number>();
          for (let i = 0; i < w * h; i++) if (kinds[i] === CellKind.Chasm) perRoom.set(plan.roomIds[i] as number, (perRoom.get(plan.roomIds[i] as number) ?? 0) + 1);
          expect([...perRoom.values()].filter((n) => n === 16)).toHaveLength(1);
          for (const id of rooms) expect(['combat', 'boss']).toContain(plan.rooms[id]?.role);
        }
        if (theme === 'warrens' && r.setPiece === 'stream') expect(water).toBeGreaterThanOrEqual(8);
        if (theme === 'depths' && r.setPiece === 'mesa') {
          // Some combat platform has a summit two steps above its own floor.
          const lo = new Map<number, number>();
          const hi = new Map<number, number>();
          for (let i = 0; i < w * h; i++) {
            const id = plan.roomIds[i] as number;
            if (id < 0 || kinds[i] !== CellKind.Floor) continue;
            const e = plan.elevation[i] as number;
            lo.set(id, Math.min(lo.get(id) ?? e, e));
            hi.set(id, Math.max(hi.get(id) ?? e, e));
          }
          expect(plan.rooms.some((room) => room.role === 'combat' && (hi.get(room.id) as number) - (lo.get(room.id) as number) === 2)).toBe(true);
        }
        if (theme === 'depths') {
          // Only the well puts chasm inside a room: nine cells in a combat platform.
          const inRoom = count((i) => kinds[i] === CellKind.Chasm && (plan.roomIds[i] as number) >= 0);
          expect(inRoom).toBe(r.setPiece === 'well' ? 9 : 0);
          if (r.setPiece === 'well') {
            const i = kinds.findIndex((k, j) => k === CellKind.Chasm && (plan.roomIds[j] as number) >= 0);
            expect(plan.rooms[plan.roomIds[i] as number]?.role).toBe('combat');
          }
        }
        if (theme === 'warrens' && r.setPiece === 'columns') {
          // At least three free-standing stumps: small wall groups with walkable cells all round.
          const seenWall = new Uint8Array(w * h);
          let stumps = 0;
          for (let s = 0; s < w * h; s++) {
            if (kinds[s] !== CellKind.Wall || seenWall[s]) continue;
            const group = [s];
            seenWall[s] = 1;
            for (let q = 0; q < group.length; q++) {
              const c = group[q] as number;
              for (const d of [-1, 1, -w, w]) {
                const j = c + d;
                if (j >= 0 && j < w * h && kinds[j] === CellKind.Wall && !seenWall[j]) {
                  seenWall[j] = 1;
                  group.push(j);
                }
              }
            }
            if (group.length > 4) continue;
            const ringed = group.every((c) =>
              [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1].every((d) => {
                const k = kinds[c + d];
                return k === CellKind.Wall ? group.includes(c + d) : k === CellKind.Floor || k === CellKind.Water;
              }),
            );
            if (ringed) stumps++;
          }
          expect(stumps).toBeGreaterThanOrEqual(3);
        }
      }
      expect([...seen].sort()).toEqual((want[theme] as string[]).slice().sort());
    }
    // The marsh's fallback still turns up where its islands are smaller.
    const deep = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) deep.add(generateFloorReport({ seed, depth: 4 + (seed % 3), theme: 'marsh' }).setPiece as string);
    expect(deep.has('crack')).toBe(true);
  });

  it('floors keep a sensible size at depths 4-20', () => {
    for (const theme of THEMES) {
      for (let depth = 4; depth <= 20; depth += 4) {
        for (const seed of [1, 2, 3]) {
          const plan = generateFloor({ seed, depth, theme });
          expect(plan.width).toBeLessThanOrEqual(64);
          expect(plan.height).toBeLessThanOrEqual(64);
          expect(plan.rooms.length).toBeLessThanOrEqual(14);
        }
      }
    }
  });
});

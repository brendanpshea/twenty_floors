/** Shared by the generator tests, which are split over several files (gen*.test.ts) so that test workers can run them side by side. */
import { describe, expect, it } from 'vitest';
import type { FloorPlan, ThemeId } from '../core/types';
import { CellKind } from '../core/types';
import { fallbackPlan, generateFloorReport } from './generate';
import { generateFloor, validateFloor } from './index';

export const isWalk = (k: number): boolean => k === CellKind.Floor || k === CellKind.Water || k === CellKind.Door;

export const THEMES: ThemeId[] = ['warrens', 'crypt', 'depths', 'sewers', 'fungal', 'hold', 'library', 'foundry', 'ice', 'ruin', 'hell', 'lair', 'forest', 'marsh', 'peaks', 'drowned'];

export function fingerprint(plan: FloorPlan): string {
  let h = 2166136261;
  const mix = (v: number): void => {
    h = Math.imul(h ^ v, 16777619) >>> 0;
  };
  for (const k of plan.kinds) mix(k);
  for (const e of plan.elevation) mix(e & 0xff);
  return `${plan.width}x${plan.height}:${h}`;
}

export function stats(plan: FloorPlan): { chasm: number; walk: number; elevRange: number } {
  // chasm is reported as a share of (chasm + walkable) cells
  let chasm = 0;
  let walk = 0;
  let lo = 999;
  let hi = -999;
  for (let i = 0; i < plan.kinds.length; i++) {
    const k = plan.kinds[i];
    if (k === CellKind.Chasm) chasm++;
    if (k === CellKind.Floor || k === CellKind.Water || k === CellKind.Door) {
      walk++;
      lo = Math.min(lo, plan.elevation[i] as number);
      hi = Math.max(hi, plan.elevation[i] as number);
    }
  }
  return { chasm: chasm / Math.max(1, chasm + walk), walk, elevRange: hi - lo };
}

/** Mean fill ratio (cells / bounding box area) over rooms: rectangles score high, blobs low. */
export function roomFill(plan: FloorPlan): number {
  let sum = 0;
  for (const r of plan.rooms) {
    let cells = 0;
    for (let y = r.bounds.y0; y <= r.bounds.y1; y++) {
      for (let x = r.bounds.x0; x <= r.bounds.x1; x++) if (plan.roomIds[y * plan.width + x] === r.id && plan.kinds[y * plan.width + x] !== CellKind.Chasm) cells++;
    }
    sum += cells / ((r.bounds.x1 - r.bounds.x0 + 1) * (r.bounds.y1 - r.bounds.y0 + 1));
  }
  return sum / plan.rooms.length;
}

/** Share of room cells whose left-right mirror image (about the room's bounding box) is also in the room. */
export function roomSymmetry(plan: FloorPlan): number {
  let hit = 0;
  let all = 0;
  for (const r of plan.rooms) {
    for (let y = r.bounds.y0; y <= r.bounds.y1; y++) {
      for (let x = r.bounds.x0; x <= r.bounds.x1; x++) {
        if (plan.roomIds[y * plan.width + x] !== r.id) continue;
        all++;
        if (plan.roomIds[y * plan.width + (r.bounds.x0 + r.bounds.x1 - x)] === r.id) hit++;
      }
    }
  }
  return hit / all;
}

/** Every seed and depth of these themes gives a valid floor. */
export function themeValidity(themes: readonly ThemeId[]): void {
  describe('generateFloor', () => {
    for (const theme of themes) {
      it(`produces valid ${theme} floors for 100 seeds x depths 1..3`, () => {
        const bad: string[] = [];
        let fallbacks = 0;
        let attempts = 0;
        for (let seed = 1; seed <= 100; seed++) {
          for (let depth = 1; depth <= 3; depth++) {
            const r = generateFloorReport({ seed, depth, theme });
            attempts += r.attempts;
            if (r.fallback) fallbacks++;
            const errs = validateFloor(r.plan);
            if (errs.length) bad.push(`seed ${seed} depth ${depth}: ${errs[0]}`);
          }
        }
        expect(bad).toEqual([]);
        // The fallback is a safety net, not a crutch.
        expect(fallbacks).toBe(0);
        expect(attempts / 300).toBeLessThan(2.8);
      });

      it(`survives ${theme} floors up to depth 20`, () => {
        for (let depth = 1; depth <= 20; depth++) {
          for (const seed of [3, 17, 256]) {
            const plan = generateFloor({ seed, depth, theme });
            expect(validateFloor(plan)).toEqual([]);
          }
        }
      });

      it(`the fallback layout is valid for ${theme}`, () => {
        for (let seed = 1; seed <= 20; seed++) {
          const plan = fallbackPlan({ seed, depth: 1 + (seed % 20), theme });
          expect(validateFloor(plan)).toEqual([]);
        }
      });
    }
  });
}

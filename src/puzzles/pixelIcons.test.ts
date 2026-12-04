import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { generatePuzzle } from './engine';
import { cluesOfMask, countSolutions } from './nonogram';
import { PIXEL_DENSITY, PICTURE_SIDES, pictureCrossPar, pictureMask, pictureSide } from './picturecross';
import { PIXEL_ICONS, isPixelKey, pixelIcon, pixelIconUrl, pixelIconsOfSide } from './pixelIcons';
import { newSkill, nextDifficulty, updateSkill } from './skill';
import type { PuzzleResult } from './types';

describe('hand-drawn pixel icons', () => {
  it('there are about 50 at 5 x 5 and 40 at 6 x 6, with unique keys and names', () => {
    expect(pixelIconsOfSide(5).length).toBe(50);
    expect(pixelIconsOfSide(6).length).toBe(40);
    expect(new Set(PIXEL_ICONS.map((i) => i.key)).size).toBe(PIXEL_ICONS.length);
    for (const i of PIXEL_ICONS) {
      expect(isPixelKey(i.key)).toBe(true);
      expect(i.name, i.key).toMatch(/^[a-z][a-z ]+$/);
      expect(i.themes.length, i.key).toBeGreaterThan(0);
    }
  });

  it('every icon is a square grid, in the density window, and uniquely solvable as drawn', () => {
    for (const i of PIXEL_ICONS) {
      expect(i.rows.length, i.key).toBe(i.side);
      for (const r of i.rows) expect(r, i.key).toMatch(new RegExp(`^[.#]{${i.side}}$`));
      const n = i.mask.filter(Boolean).length / (i.side * i.side);
      expect(n, `${i.key} density`).toBeGreaterThanOrEqual(PIXEL_DENSITY.min);
      expect(n, `${i.key} density`).toBeLessThanOrEqual(PIXEL_DENSITY.max);
      const { rows, cols } = cluesOfMask(i.mask, i.side, i.side);
      const cs = countSolutions({ w: i.side, h: i.side, rows, cols });
      expect(cs.count, `${i.key} unique`).toBe(1);
      expect(cs.capped).toBe(false);
      expect(pictureMask(i.key, i.side), i.key).toEqual([...i.mask]);
      expect(pictureMask(i.key, i.side === 5 ? 6 : 5), i.key).toBeNull();
      expect(pixelIconUrl(i.key)).toMatch(/^data:image\/svg\+xml,/);
    }
  });

  it('no icon is named as a forbidden symbol', () => {
    for (const i of PIXEL_ICONS) expect(i.name).not.toMatch(/cross|star|letter|crescent|flag/);
  });

  it('boards of 5 and 6 are exactly the drawn icon, whatever the seed', () => {
    for (const d of [1, 2]) {
      for (let seed = 1; seed <= 40; seed++) {
        const inst = generatePuzzle({ kind: 'picturecross', seed, difficulty: d, theme: 'crypt' });
        if (inst.kind !== 'picturecross') throw new Error('kind');
        const key = inst.data.picture as string;
        expect(inst.data.w).toBe(d === 1 ? 5 : 6);
        // a hand-drawn icon, or one of the procedural abstract compositions (abstractGen.test.ts checks those)
        if (key.startsWith('ab/')) continue;
        expect(isPixelKey(key), `d${d} s${seed} ${key}`).toBe(true);
        expect(pixelIcon(key)?.side).toBe(inst.data.w);
        expect(inst.solution).toEqual([...(pixelIcon(key)?.mask as boolean[])]);
      }
    }
  });

  it('only 5 x 5 and 6 x 6 boards use them', () => {
    for (const d of [3, 4, 5, 6, 7, 8, 9, 10]) {
      const inst = generatePuzzle({ kind: 'picturecross', seed: 5, difficulty: d });
      if (inst.kind !== 'picturecross') throw new Error('kind');
      expect(isPixelKey(inst.data.picture ?? '')).toBe(false);
    }
  });
});

describe('the board size curve', () => {
  it('5 x 5 at difficulty 1, 6 x 6 at 2, then 7 to 10 at 3 to 6, then 12, 12, 13, 15', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((d) => pictureSide(d))).toEqual([5, 6, 7, 8, 9, 10, 12, 12, 13, 15]);
    // phone caps still apply
    expect(pictureSide(10, 9)).toBe(9);
    expect(pictureSide(7, 8)).toBe(8);
    expect(pictureSide(2, 5)).toBe(5);
  });

  it('par times follow the existing formula for every side', () => {
    for (const side of PICTURE_SIDES) {
      const base = 90 + (side * side - 25) * 0.7;
      for (const level of [1, 2, 3]) expect(pictureCrossPar(side, level)).toBe(Math.round(Math.max(90, Math.min(240, base * (1 + 0.06 * (level - 1))))));
    }
    const inst = generatePuzzle({ kind: 'picturecross', seed: 2, difficulty: 1 });
    expect(inst.parSeconds).toBeGreaterThanOrEqual(90);
  });

  it('a player who does well is on 7 x 7 to 10 x 10 boards within a few locks', () => {
    const gold = (d: number): PuzzleResult => ({ kind: 'picturecross', difficulty: d, grade: 'gold', paceGrade: 'gold', seconds: 60, mistakes: 0, hintsUsed: 0 }) as unknown as PuzzleResult;
    let skill = newSkill();
    const sides: number[] = [];
    for (let n = 0; n < 6; n++) {
      const d = nextDifficulty(skill, 'picturecross', 1);
      sides.push(pictureSide(d));
      skill = updateSkill(skill, 'picturecross', d, gold(d));
    }
    expect(sides[0]).toBeLessThanOrEqual(6);
    expect(sides[3]).toBeGreaterThanOrEqual(7);
    expect(sides[5]).toBeGreaterThanOrEqual(8);
    // a middling player (silver) settles on 7 to 10 too, not back on the tiny boards
    let mid = newSkill();
    const silver = (d: number): PuzzleResult => ({ ...gold(d), grade: 'silver', paceGrade: 'silver' }) as PuzzleResult;
    let last = 0;
    for (let n = 0; n < 8; n++) {
      const d = nextDifficulty(mid, 'picturecross', 1);
      last = pictureSide(d);
      mid = updateSkill(mid, 'picturecross', d, silver(d));
    }
    expect(last).toBeGreaterThanOrEqual(7);
    void Rng;
  });
});

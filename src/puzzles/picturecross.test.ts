import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { apply, generatePuzzle, hint, isSolved, mistakes, solve, start } from './engine';
import { gradeResult } from './grading';
import { F, U, X, cluesOfMask, countSolutions, l1Line, l2Line, rate, runsOf } from './nonogram';
import type { Clues } from './nonogram';
import { DENSITY, PIXEL_DENSITY, PICTURE_NAMES, PICTURE_SIDES, READY_MAX_DIFFICULTY, clueWords, lineDone, lineDoneColor, nextDeduction, pictureColorMap, pictureCrossPar, pictureMask, pictureSide, readyLines, tilesLeft } from './picturecross';
import { PICTURE_COLORS, PICTURE_COLOR_SIZES, PICTURE_MASKS, PICTURE_SIZES } from './pictureMasks';
import { countColorSolutions } from './colornonogram';
import type { CClues, CRun } from './colornonogram';
import { pictureAssetPath } from './picturePool';
import { SCENE_DENSITY, isSceneKey } from './scenes';
import { newSkill, pickKind, updateSkill } from './skill';
import { TUTORIALS } from './tutorials';
import { PUZZLE_KINDS } from './types';
import { pcFillValue } from './types';
import type { PictureCrossInstance, PictureCrossState, PuzzleKind } from './types';

const DIFFS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

function gen(seed: number, difficulty: number, extra: { picture?: string; maxSide?: number } = {}): PictureCrossInstance {
  const inst = generatePuzzle({ kind: 'picturecross', seed, difficulty, ...extra });
  if (inst.kind !== 'picturecross') throw new Error('wrong kind');
  return inst;
}
const clues = (inst: PictureCrossInstance): Clues => ({ w: inst.data.w, h: inst.data.h, rows: inst.data.rowClues, cols: inst.data.colClues });
const density = (inst: PictureCrossInstance): number => inst.solution.filter(Boolean).length / inst.solution.length;
const colourClues = (inst: PictureCrossInstance): CClues => {
  const mk = (lens: number[][], cols: number[][]): CRun[][] => lens.map((l, i) => l.map((n, j) => ({ n, c: (cols[i] as number[])[j] as number })));
  return { w: inst.data.w, h: inst.data.h, rows: mk(inst.data.rowClues, inst.data.rowColors as number[][]), cols: mk(inst.data.colClues, inst.data.colColors as number[][]) };
};
/** Solutions of a board (up to two), whichever mode it is in, and whether the first is the stored one. */
function solutions(inst: PictureCrossInstance): { count: number; capped: boolean; first: boolean } {
  if (inst.colors) {
    const cs = countColorSolutions(colourClues(inst), inst.data.palette?.length ?? 0, undefined, 100000);
    return { count: cs.count, capped: cs.capped, first: JSON.stringify(cs.found[0]) === JSON.stringify(inst.colors) };
  }
  const cs = countSolutions(clues(inst));
  return { count: cs.count, capped: cs.capped, first: JSON.stringify(cs.found[0]?.map((v) => v === F)) === JSON.stringify(inst.solution) };
}
/** The tile truth as a mark value: what a correct player puts there. */
const truthMark = (inst: PictureCrossInstance, i: number): number => (inst.colors ? (inst.colors[i] ? pcFillValue(inst.colors[i] as number) : 2) : inst.solution[i] ? 1 : 2);
/** Pictures with a stored one-colour mask at a side. */
const keysAt = (side: number): string[] => PICTURE_NAMES.filter((k) => pictureMask(k, side) !== null);

describe('nonogram solver', () => {
  it('reads run lengths', () => {
    expect(runsOf([true, true, false, true])).toEqual([2, 1]);
    expect(runsOf([false, false])).toEqual([]);
    expect(runsOf([true, true, true])).toEqual([3]);
  });

  it('level 1: overlaps, spaces and finished lines', () => {
    expect(l1Line([4], [U, U, U, U, U, U])).toEqual([U, U, F, F, U, U]); // 4 in 6: the middle two
    expect(l1Line([3, 1], [U, U, U, U, U])).toEqual([F, F, F, X, F]); // packed
    expect(l1Line([], [U, U, U])).toEqual([X, X, X]);
    expect(l1Line([2], [U, F, F, U, U])).toEqual([X, F, F, X, X]); // finished
    expect(l1Line([2], [X, U, U, U])).toEqual([X, U, F, U]); // a cross shifts the span
    expect(l1Line([3], [F, X, F, U])).toBeNull(); // contradiction
  });

  it('level 2: exact enumeration finds what overlaps miss', () => {
    // 1 1 in 4 with the first tile filled: the second run is in column 3 or 4.
    const r = l2Line([1, 1], [F, U, U, U]);
    expect(r?.line).toEqual([F, X, U, U]);
    expect(r?.count).toBe(2);
    // A filled last tile is the 1: the 2 sits in the first three tiles, so the second is always covered.
    expect(l2Line([2, 1], [U, U, U, U, F])?.line).toEqual([U, F, U, X, F]);
    expect(l2Line([3], [F, U, X, U])).toBeNull();
    // a tile no layout fills is crossed, one every layout fills is filled
    expect(l2Line([2], [U, U, F, U, U])?.line).toEqual([X, U, F, U, X]);
  });

  it('every level-1 deduction is also a level-2 deduction and is true of a solution', () => {
    const rng = new Rng(5);
    for (let t = 0; t < 400; t++) {
      const n = rng.int(4, 9);
      const bits = Array.from({ length: n }, () => rng.chance(0.5));
      const clue = runsOf(bits);
      // reveal a random subset of the truth
      const line = bits.map((b, i) => (rng.chance(0.3) ? (b ? F : X) : U));
      const a = l1Line(clue, line);
      const b = l2Line(clue, line)?.line;
      expect(a, `${clue} ${line}`).not.toBeNull();
      expect(b).toBeDefined();
      for (let i = 0; i < n; i++) {
        if (a?.[i] !== U) expect(a?.[i], `l1 sound at ${i}`).toBe(bits[i] ? F : X);
        if (a?.[i] !== U && line[i] === U) expect(b?.[i], `l2 implies l1 at ${i}`).toBe(a?.[i]);
        if (b?.[i] !== U) expect(b?.[i], `l2 sound at ${i}`).toBe(bits[i] ? F : X);
      }
    }
  });

  it('counts solutions: unique, ambiguous and impossible boards', () => {
    // The tutorial heart is unique.
    const heart = TUTORIALS.picturecross.instance as PictureCrossInstance;
    expect(countSolutions(clues(heart)).count).toBe(1);
    expect(rate(clues(heart)).level).toBe(1);
    // A 2x2 with one tile per line has two diagonals.
    const amb: Clues = { w: 2, h: 2, rows: [[1], [1]], cols: [[1], [1]] };
    expect(countSolutions(amb).count).toBe(2);
    expect(rate(amb).solved).toBe(false);
    // Clues that no picture satisfies.
    expect(countSolutions({ w: 2, h: 2, rows: [[2], [2]], cols: [[1], [1]] }).count).toBe(0);
  });

  it('a board that needs a what-if is rated 3, and one that needs only enumeration is rated 2', () => {
    // 4x4 where overlaps alone stall but enumeration finishes (found by search below, then pinned by property).
    let saw2 = false;
    let saw3 = false;
    const rng = new Rng(11);
    for (let t = 0; t < 400 && !(saw2 && saw3); t++) {
      const n = 6;
      const mask = Array.from({ length: n * n }, () => rng.chance(0.55));
      const { rows, cols } = cluesOfMask(mask, n, n);
      const cl: Clues = { w: n, h: n, rows, cols };
      const r = rate(cl);
      if (r.solved) {
        expect(countSolutions(cl).count).toBe(1);
        expect(r.cells.map((v) => v === F)).toEqual(mask);
        if (r.level === 2) saw2 = true;
        if (r.level === 3) saw3 = true;
      }
    }
    expect(saw2).toBe(true);
    expect(saw3).toBe(true);
  });
});

describe('mask table', () => {
  it('only names pictures whose painting exists, and every kind of source is in the pool', () => {
    expect(PICTURE_NAMES.length).toBeGreaterThan(100);
    for (const name of [...PICTURE_NAMES, ...Object.keys(PICTURE_COLORS)]) expect(existsSync(`public/assets/${pictureAssetPath(name)}.webp`), name).toBe(true);
    const groups = new Set(PICTURE_NAMES.map((n) => (n.includes('/') ? n.split('/')[0] : 'icons')));
    for (const g of ['icons', 'monsters', 'decals', 'spells', 'silhouettes']) expect(groups.has(g), g).toBe(true);
  });

  it('holds one entry per size, an empty one where the quality filter rejected the picture, else a mask in the density window', () => {
    for (const name of PICTURE_NAMES) {
      expect(PICTURE_MASKS[name]?.length, name).toBe(PICTURE_SIZES.length);
      let kept = 0;
      for (const side of PICTURE_SIZES) {
        const m = pictureMask(name, side);
        if (m === null) continue;
        kept++;
        expect(m.length).toBe(side * side);
        const on = m.filter(Boolean).length;
        expect(on / (side * side), `${name} ${side} density`).toBeGreaterThanOrEqual(DENSITY.min - 0.02);
        expect(on / (side * side), `${name} ${side} density`).toBeLessThanOrEqual(DENSITY.max);
      }
      expect(kept, name).toBeGreaterThan(0);
    }
    // the filter keeps small sizes selective: far fewer pictures at 5 than at 15
    expect(keysAt(5).length).toBeGreaterThan(15);
    expect(keysAt(5).length).toBeLessThan(keysAt(15).length * 0.5);
  });

  it('colour maps: a palette of 2 or 3 distinct colours, tiles within it, in the density window', () => {
    let n = 0;
    for (const [name, row] of Object.entries(PICTURE_COLORS)) {
      expect(row.palette.length, name).toBeGreaterThanOrEqual(2);
      expect(row.palette.length, name).toBeLessThanOrEqual(3);
      expect(new Set(row.palette).size).toBe(row.palette.length);
      expect(row.maps.length).toBe(PICTURE_COLOR_SIZES.length);
      for (const side of PICTURE_COLOR_SIZES) {
        const cm = pictureColorMap(name, side);
        if (!cm) continue;
        n++;
        expect(cm.colors.length).toBe(side * side);
        expect(Math.max(...cm.colors)).toBeLessThanOrEqual(cm.palette.length);
        expect(new Set(cm.colors.filter((c) => c > 0)).size, `${name} ${side} uses 2+ colours`).toBeGreaterThanOrEqual(2);
        const on = cm.colors.filter((c) => c > 0).length / (side * side);
        expect(on, `${name} ${side}`).toBeGreaterThanOrEqual(DENSITY.min - 0.02);
        expect(on, `${name} ${side}`).toBeLessThanOrEqual(DENSITY.max);
      }
    }
    expect(n).toBeGreaterThan(400);
    // the colour mode admits portraits the one-colour filter rejects
    const rejected = Object.keys(PICTURE_COLORS).filter((k) => k.startsWith('monsters/') && pictureMask(k, 15) === null);
    expect(rejected.length).toBeGreaterThan(40);
  });

  it('every difficulty has a size in the table', () => {
    for (const d of DIFFS) expect(PICTURE_SIZES as readonly number[]).toContain(PICTURE_SIDES[d - 1]);
    expect(PICTURE_SIDES[0]).toBe(5);
    expect(PICTURE_SIDES[9]).toBe(15);
    // the curve: 5 x 5 only at difficulty 1, 6 x 6 at 2, then 7, 8, 9, 10 at 3 to 6, and 12, 12, 13, 15 above
    expect([...PICTURE_SIDES]).toEqual([5, 6, 7, 8, 9, 10, 12, 12, 13, 15]);
    expect(PICTURE_SIDES.filter((s) => s === 5).length).toBe(1);
    expect(pictureSide(10, 10)).toBe(10);
    expect(pictureSide(10, 11)).toBe(10);
    expect(pictureSide(1, 3)).toBe(5);
  });
});

describe('generation', () => {
  it('every difficulty over many seeds: unique, in the density window, par in range', () => {
    for (const d of DIFFS) {
      for (let seed = 1; seed <= 8; seed++) {
        const inst = gen(seed, d);
        const where = `d${d} s${seed}`;
        expect(inst.data.w, where).toBe(PICTURE_SIDES[d - 1]);
        const cs = solutions(inst);
        expect(cs.count, `${where} unique`).toBe(1);
        expect(cs.capped).toBe(false);
        expect(cs.first, where).toBe(true);
        if (!inst.colors) {
          expect(cluesOfMask(inst.solution, inst.data.w, inst.data.h), where).toEqual({ rows: inst.data.rowClues, cols: inst.data.colClues });
          expect(rate(clues(inst)).level === 0 ? 3 : rate(clues(inst)).level, `${where} level`).toBeLessThanOrEqual(inst.data.level);
        }
        const dn = density(inst);
        const win = inst.data.w <= 6 ? PIXEL_DENSITY : isSceneKey(inst.data.picture ?? '') ? SCENE_DENSITY : DENSITY;
        expect(dn, `${where} density ${dn}`).toBeGreaterThanOrEqual(Math.ceil(inst.solution.length * win.min) / inst.solution.length);
        expect(dn, `${where} density ${dn}`).toBeLessThanOrEqual(Math.floor(inst.solution.length * win.max) / inst.solution.length);
        expect(inst.parSeconds, where).toBeGreaterThanOrEqual(90);
        expect(inst.parSeconds, where).toBeLessThanOrEqual(300);
      }
    }
  });

  it('difficulty 8 and up on a board of 10 or more is the colour mode, below that one colour', () => {
    for (let seed = 1; seed <= 6; seed++) {
      for (const d of DIFFS) {
        const inst = gen(seed, d);
        expect(inst.colors !== undefined, `d${d} s${seed}`).toBe(d >= 8);
        if (inst.colors) {
          expect(inst.data.palette?.length).toBeGreaterThanOrEqual(2);
          expect(inst.data.rowColors?.length).toBe(inst.data.h);
        } else expect(inst.data.palette).toBeUndefined();
      }
      // a phone that shows 9 or 10 gets the colours on a 10 x 10 board, one that shows less does not
      for (const cap of [9, 10]) {
        const phone = gen(seed, 9, { maxSide: cap });
        expect(phone.colors).toBeDefined();
        expect(phone.data.w).toBe(10);
      }
      expect(gen(seed, 9, { maxSide: 8 }).colors).toBeUndefined();
      expect(gen(seed, 9, { maxSide: 8 }).data.w).toBe(8);
    }
  });

  it('every picture at every difficulty gives a unique board of that picture where the table has it', () => {
    let abstract = 0;
    let boards = 0;
    for (const [i, name] of PICTURE_NAMES.entries()) {
      for (const d of DIFFS) {
        const side = pictureSide(d);
        const has = pictureMask(name, side) !== null || (d >= 8 && pictureColorMap(name, side) !== null);
        if (!has) continue;
        // spread the seeds so different repairs are exercised
        const inst = gen(1 + ((i * 7 + d) % 50), d, { picture: name });
        boards++;
        const cs = solutions(inst);
        expect(cs.count, `${name} d${d}`).toBe(1);
        expect(cs.capped, `${name} d${d}`).toBe(false);
        const dn = density(inst);
        expect(dn).toBeGreaterThanOrEqual(Math.ceil(inst.solution.length * DENSITY.min) / inst.solution.length);
        expect(dn).toBeLessThanOrEqual(Math.floor(inst.solution.length * DENSITY.max) / inst.solution.length);
        if (inst.data.picture === null) abstract++;
        else expect(inst.data.picture).toBe(name);
      }
    }
    expect(boards).toBeGreaterThan(600);
    // The picture is the point: almost every board keeps its silhouette.
    expect(abstract / boards).toBeLessThan(0.02);
  }, 240_000);

  it('a picture board stays close to its silhouette (a handful of toggled tiles at most)', () => {
    for (const d of [3, 6, 10]) {
      let total = 0;
      let n = 0;
      for (const name of PICTURE_NAMES) {
        const side = pictureSide(d);
        const cm = d >= 8 ? pictureColorMap(name, side) : null;
        if (pictureMask(name, side) === null && !cm) continue;
        const inst = gen(3, d, { picture: name });
        if (!inst.data.picture) continue;
        const base = cm ? cm.colors.map((c) => c > 0) : (pictureMask(name, inst.data.w) ?? []);
        total += inst.solution.filter((v, k) => v !== base[k]).length / inst.solution.length;
        n++;
      }
      expect(n).toBeGreaterThan(20);
      expect(total / n, `d${d} mean change`).toBeLessThan(0.1);
    }
  }, 120_000);

  it('is deterministic by seed and spec', () => {
    for (const d of DIFFS) {
      expect(gen(4, d)).toEqual(gen(4, d));
      const key = keysAt(pictureSide(d))[3] as string;
      expect(gen(4, d, { picture: key })).toEqual(gen(4, d, { picture: key }));
      const themed = { theme: 'crypt' as const, floor: 4 };
      expect(generatePuzzle({ kind: 'picturecross', seed: 4, difficulty: d, ...themed })).toEqual(generatePuzzle({ kind: 'picturecross', seed: 4, difficulty: d, ...themed }));
    }
    expect(gen(1, 6).solution).not.toEqual(gen(2, 6).solution);
    const key = keysAt(8)[2] as string;
    expect(gen(4, 5, { picture: key }).data.picture).toBe(key);
  });

  it('maxSide caps the board for a small screen without breaking uniqueness', () => {
    for (const d of [8, 9, 10]) {
      const inst = gen(5, d, { maxSide: 10 });
      expect(inst.data.w).toBe(10);
      expect(solutions(inst).count).toBe(1);
    }
    expect(gen(5, 10, { maxSide: 8 }).data.w).toBe(8);
    expect(gen(5, 1, { maxSide: 3 }).data.w).toBe(5);
  });

  it('without a picture it picks one from the seed; an unknown icon falls back to an abstract pattern', () => {
    expect(PICTURE_NAMES).toContain(gen(9, 5).data.picture);
    expect(gen(9, 5)).not.toEqual(gen(10, 5));
    const odd = gen(9, 5, { picture: 'no_such_icon' });
    expect(odd.data.picture).toBeNull();
    expect(countSolutions(clues(odd)).count).toBe(1);
  });

  it('size, par and logic depth grow with difficulty', () => {
    const sizes = DIFFS.map((d) => gen(2, d).data.w);
    for (let i = 1; i < sizes.length; i++) expect(sizes[i] as number).toBeGreaterThanOrEqual(sizes[i - 1] as number);
    expect(pictureCrossPar(5, 1)).toBeGreaterThanOrEqual(90);
    expect(pictureCrossPar(15, 3)).toBe(240);
    expect(pictureCrossPar(10, 2)).toBeGreaterThan(pictureCrossPar(6, 2));
  });
});

describe('play', () => {
  const inst = gen(6, 4);
  const hidden = inst.solution.findIndex((v) => !v);
  const filled = inst.solution.findIndex((v) => v);

  it('a wrong fill is a mistake and shows a cross that cannot be changed; a wrong cross shows the fill', () => {
    let s = start(inst);
    s = apply(s, { type: 'mark', cell: hidden, value: 1 });
    if (s.kind !== 'picturecross') throw new Error();
    expect(mistakes(s)).toBe(1);
    expect(s.cells[hidden]).toBe(2);
    expect(s.fixed[hidden]).toBe(true);
    const same = apply(s, { type: 'mark', cell: hidden, value: 0 });
    expect(same).toBe(s);
    s = apply(s, { type: 'mark', cell: filled, value: 2 });
    if (s.kind !== 'picturecross') throw new Error();
    expect(mistakes(s)).toBe(2);
    expect(s.cells[filled]).toBe(1);
    expect(apply(s, { type: 'mark', cell: filled, value: 0 })).toBe(s);
  });

  it('right marks are free and can be cleared; a repeated mark changes nothing', () => {
    let s = start(inst);
    s = apply(s, { type: 'mark', cell: filled, value: 1 });
    expect(mistakes(s)).toBe(0);
    expect(apply(s, { type: 'mark', cell: filled, value: 1 })).toBe(s);
    s = apply(s, { type: 'mark', cell: filled, value: 0 });
    if (s.kind !== 'picturecross') throw new Error();
    expect(s.cells[filled]).toBe(0);
    s = apply(s, { type: 'mark', cell: hidden, value: 2 });
    expect(mistakes(s)).toBe(0);
    expect(apply(s, { type: 'mark', cell: -1, value: 1 })).toBe(s);
    expect(apply(s, { type: 'mark', cell: 9999, value: 1 })).toBe(s);
  });

  it('solves when every picture tile is filled, crosses or not; solve() plays it out', () => {
    let s = start(inst);
    expect(isSolved(s)).toBe(false);
    for (const m of solve(inst)) s = apply(s, m);
    expect(isSolved(s)).toBe(true);
    expect(mistakes(s)).toBe(0);
    // a finished board takes no more marks
    expect(apply(s, { type: 'mark', cell: hidden, value: 2 })).toBe(s);
    // fill by hand with the empties untouched
    let t = start(inst);
    inst.solution.forEach((on, i) => {
      if (on) t = apply(t, { type: 'mark', cell: i, value: 1 });
    });
    expect(isSolved(t)).toBe(true);
  });

  it('tilesLeft counts the fills still to place; lineDone lights a finished clue', () => {
    let s = start(inst) as PictureCrossState;
    const total = inst.solution.filter(Boolean).length;
    expect(tilesLeft(s)).toBe(total);
    s = apply(s, { type: 'mark', cell: filled, value: 1 }) as PictureCrossState;
    expect(tilesLeft(s)).toBe(total - 1);
    expect(lineDone([2, 1], [1, 1, 2, 1, 2])).toBe(true);
    expect(lineDone([2, 1], [1, 1, 2, 2, 2])).toBe(false);
    expect(lineDone([], [2, 2])).toBe(true);
  });
});

describe('hints', () => {
  it('always name a tile the numbers force, with a reason, from any reachable position', () => {
    const rng = new Rng(77);
    for (const d of [1, 3, 5, 7, 9, 10]) {
      for (let seed = 1; seed <= 4; seed++) {
        const inst = gen(seed, d);
        let s = start(inst);
        // a random partial position made of correct marks
        for (let i = 0; i < inst.solution.length; i++) {
          if (rng.chance(0.25)) s = apply(s, { type: 'mark', cell: i, value: truthMark(inst, i) as 0 | 1 | 2 | 3 | 4 });
        }
        let guard = 0;
        while (!isSolved(s) && guard++ < 500) {
          const m = hint(s);
          expect(m, `d${d} s${seed}`).not.toBeNull();
          if (!m || m.type !== 'mark') throw new Error('no hint');
          expect(s.kind === 'picturecross' && s.cells[m.cell]).toBe(0);
          expect(m.value, `d${d} s${seed} hint is the truth`).toBe(truthMark(inst, m.cell));
          const next = apply(s, m);
          expect(next).not.toBe(s);
          expect(mistakes(next)).toBe(mistakes(s));
          s = next;
        }
        expect(isSolved(s)).toBe(true);
      }
    }
  });

  it('the words say where, and why', async () => {
    const { describeHint } = await import('./hintText');
    const inst = TUTORIALS.picturecross.instance as PictureCrossInstance;
    const s = start(inst);
    const m = hint(s);
    expect(m).not.toBeNull();
    const words = describeHint(s, m as NonNullable<typeof m>, () => '');
    expect(words).toMatch(/^Row \d, column \d must be (filled|crossed out)\./);
    expect(words.length).toBeGreaterThan(40);
    // the heart opens with the two 5s: a fixed layout
    expect(words).toMatch(/Row 2|Row 3|Column/);
    const d = nextDeduction(s as PictureCrossState);
    expect(d?.level).toBe(1);
    // a long run in a short line names its start range
    const long = nextDeduction(start(gen(1, 10)) as PictureCrossState) ?? undefined;
    expect(long?.why.length).toBeGreaterThan(10);
    const spans = ['can only start in', 'Several lines', 'take all', 'no number', 'only sit in', 'already has all', 'fit only one way', 'ways', 'Try', 'force'];
    expect(spans.some((p) => long?.why.includes(p))).toBe(true);
  });

  it('prefers the cheapest technique: level 1 first, and a stuck line logic falls through to level 2 or 3', () => {
    let l2 = 0;
    let l3 = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const inst = gen(seed, 10);
      let s = start(inst);
      for (let g = 0; g < 400 && !isSolved(s); g++) {
        const d = nextDeduction(s as PictureCrossState);
        if (!d) break;
        if (d.level === 2) l2++;
        if (d.level === 3) l3++;
        s = apply(s, { type: 'mark', cell: d.cell, value: d.value });
      }
    }
    expect(l2).toBeGreaterThan(0);
    expect(l2 + l3).toBeGreaterThan(0);
  });
});

describe('grading, skill and the kind mix', () => {
  const inst = gen(3, 5);

  it('grades gold, silver and bronze by time, mistakes and hints like the other kinds', () => {
    const base = { outcome: 'solved' as const, moves: 0 };
    expect(gradeResult(inst, { ...base, seconds: inst.parSeconds, mistakes: 0, hintsUsed: 0 }).grade).toBe('gold');
    expect(gradeResult(inst, { ...base, seconds: inst.parSeconds, mistakes: 1, hintsUsed: 0 }).grade).toBe('gold');
    expect(gradeResult(inst, { ...base, seconds: inst.parSeconds, mistakes: 2, hintsUsed: 0 }).grade).toBe('silver');
    expect(gradeResult(inst, { ...base, seconds: inst.parSeconds, mistakes: 0, hintsUsed: 1 }).grade).toBe('silver');
    expect(gradeResult(inst, { ...base, seconds: inst.parSeconds * 3, mistakes: 0, hintsUsed: 0 }).grade).toBe('silver');
    expect(gradeResult(inst, { ...base, seconds: inst.parSeconds * 9, mistakes: 0, hintsUsed: 0 }).grade).toBe('bronze');
    expect(gradeResult(inst, { ...base, outcome: 'skipped', seconds: 5, mistakes: 0, hintsUsed: 0 }).grade).toBe('none');
  });

  it('rates the player per kind and moves the rating with results', () => {
    let skill = newSkill();
    const win = gradeResult(inst, { outcome: 'solved', seconds: inst.parSeconds / 2, mistakes: 0, hintsUsed: 0, moves: 0 });
    skill = updateSkill(skill, 'picturecross', 5, win);
    expect(skill.byKind.picturecross).toBeGreaterThan(2);
    expect(skill.playedByKind.picturecross).toBe(1);
    expect(skill.byKind.runes).toBeUndefined();
    const lose = gradeResult(inst, { outcome: 'skipped', seconds: 1, mistakes: 0, hintsUsed: 0, moves: 0 });
    const after = updateSkill(skill, 'picturecross', 5, lose);
    expect((after.byKind.picturecross as number) < (skill.byKind.picturecross as number)).toBe(true);
  });

  it('is one of the kinds a chest can pick, about as often as each of the others', () => {
    expect(PUZZLE_KINDS).toContain('picturecross');
    const rng = new Rng(2024);
    const counts: Record<string, number> = {};
    let skill = newSkill();
    const recent: PuzzleKind[] = [];
    for (let i = 0; i < 2000; i++) {
      const k = pickKind(rng, skill, recent);
      recent.push(k);
      counts[k] = (counts[k] ?? 0) + 1;
      // played kinds weigh less, so a fair mix needs the played counts to follow
      skill = { ...skill, played: skill.played + 1, playedByKind: { ...skill.playedByKind, [k]: (skill.playedByKind[k] ?? 0) + 1 } };
      if (recent.length > 4) recent.shift();
    }
    for (const k of PUZZLE_KINDS) {
      expect(counts[k] ?? 0, k).toBeGreaterThan(2000 / PUZZLE_KINDS.length / 1.5);
      expect(counts[k] ?? 0, k).toBeLessThan((2000 / PUZZLE_KINDS.length) * 1.5);
    }
  });
});

describe('difficulty mapping', () => {
  const share = (d: number, pick: (level: number) => boolean): number => {
    let hit = 0;
    let n = 0;
    for (const [i, name] of keysAt(pictureSide(d)).entries()) {
      if (i % 3) continue;
      n++;
      if (pick(gen(7 + i, d, { picture: name }).data.level)) hit++;
    }
    return hit / n;
  };

  it('easy boards read off the overlaps; hard ones mostly need exact lines or what-ifs', () => {
    for (const d of [1, 2, 3]) expect(share(d, (l) => l === 1), `d${d}`).toBeGreaterThan(0.75);
    for (const d of [4, 6, 8, 10]) expect(share(d, (l) => l >= 2), `d${d}`).toBeGreaterThan(0.6);
  });

  it('the stored level is what the solver measures', () => {
    for (const d of [2, 5, 7]) {
      const inst = gen(3, d, { picture: keysAt(pictureSide(d))[5] as string });
      if (inst.colors) continue;
      const r = rate(clues(inst));
      expect(r.level === 0 ? 3 : r.level).toBe(inst.data.level);
    }
  });
});

describe('help for a newcomer', () => {
  const linesOk = (s: PictureCrossState): void => {
    const { w, h } = s.inst.data;
    const check = (at: number[], clue: number[], colors?: number[]): void => {
      const line = at.map((i) => s.cells[i] as number);
      const done = s.inst.colors ? lineDoneColor(clue.map((n, j) => ({ n, c: colors?.[j] ?? 1 })), line) : lineDone(clue, line);
      if (done) expect(line).not.toContain(U);
    };
    for (let r = 0; r < h; r++) check(Array.from({ length: w }, (_, c) => r * w + c), s.inst.data.rowClues[r] as number[], s.inst.data.rowColors?.[r]);
    for (let c = 0; c < w; c++) check(Array.from({ length: h }, (_, r) => r * w + c), s.inst.data.colClues[c] as number[], s.inst.data.colColors?.[c]);
  };

  it('crosses out the rest of a line as it is finished (and a line with no number from the start), never a picture tile', () => {
    for (const d of [1, 3, 5, 8, 10]) {
      for (let seed = 1; seed <= 4; seed++) {
        const inst = gen(seed, d);
        let s = start(inst) as PictureCrossState;
        linesOk(s);
        for (const m of solve(inst)) {
          s = apply(s, m) as PictureCrossState;
          linesOk(s);
          s.cells.forEach((v, i) => v === X && expect(inst.solution[i]).toBe(false));
        }
        expect(s.solved).toBe(true);
        expect(mistakes(s)).toBe(0);
      }
    }
  });

  it('marks lines that hold a tile to work out, always at least one until an easy board is done, and none on hard boards', () => {
    const inst = gen(3, 3);
    let s = start(inst) as PictureCrossState;
    const ready = readyLines(s)!;
    ready.rows.forEach((on, r) => {
      const line = s.cells.slice(r * inst.data.w, (r + 1) * inst.data.w);
      const next = l2Line(inst.data.rowClues[r] as number[], line)!.line;
      if (on) expect(next.some((v, i) => v !== U && line[i] === U)).toBe(true);
    });
    let lit = 0;
    let steps = 0;
    for (const m of solve(inst)) {
      const now = readyLines(s)!;
      steps++;
      if ([...now.rows, ...now.cols].some(Boolean)) lit++;
      s = apply(s, m) as PictureCrossState;
    }
    expect(lit).toBe(steps);
    expect(readyLines(s)).toBeNull();
    expect(readyLines(start(gen(3, READY_MAX_DIFFICULTY + 1)) as PictureCrossState)).toBeNull();
  });

  it('puts a clue in plain words', () => {
    expect(clueWords([])).toBe('all empty');
    expect(clueWords([1])).toBe('1');
    expect(clueWords([3, 1])).toBe('3 side by side, a gap, then 1');
    expect(clueWords([2, 4], ['red', 'blue'])).toBe('2 red side by side, then 4 blue');
    expect(clueWords([2, 4], ['red', 'red'])).toBe('2 red side by side, a gap, then 4 red');
  });
});

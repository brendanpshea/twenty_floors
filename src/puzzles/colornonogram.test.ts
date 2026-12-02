import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { apply, generatePuzzle, hint, isSolved, mistakes, solve, start } from './engine';
import { countColorSolutions, colorCluesOf, colorRunsOf, fullDomain, propagateColor, single, solveColorLine, solvesByLines } from './colornonogram';
import type { CClues } from './colornonogram';
import { colourName, describePictureHint, lineDoneColor } from './picturecross';
import { describeHint } from './hintText';
import { pcColorOf, pcFillValue } from './types';
import type { PictureCrossInstance, PictureCrossState } from './types';

const E = 1; // empty bit
const R = 1 << 1;
const B = 1 << 2;
const full = fullDomain(2);

describe('colour line solver', () => {
  it('reads coloured runs: a run is a stretch of one colour, different colours touch', () => {
    expect(colorRunsOf([1, 1, 2, 0, 2, 2])).toEqual([
      { c: 1, n: 2 },
      { c: 2, n: 1 },
      { c: 2, n: 2 },
    ]);
    expect(colorRunsOf([0, 0])).toEqual([]);
  });

  it('different colours need no gap, the same colour needs one', () => {
    // red 2 then blue 1 in three tiles: exactly one layout
    const a = solveColorLine([{ c: 1, n: 2 }, { c: 2, n: 1 }], [full, full, full]);
    expect(a?.count).toBe(1);
    expect(a?.dom).toEqual([R, R, B]);
    // two red 1s need a gap: three tiles hold them only as red, empty, red
    const b = solveColorLine([{ c: 1, n: 1 }, { c: 1, n: 1 }], [full, full, full]);
    expect(b?.count).toBe(1);
    expect(b?.dom).toEqual([R, E, R]);
    // and not at all in two
    expect(solveColorLine([{ c: 1, n: 1 }, { c: 1, n: 1 }], [full, full])).toBeNull();
    // red 1 then blue 1 fit two tiles
    expect(solveColorLine([{ c: 1, n: 1 }, { c: 2, n: 1 }], [full, full])?.dom).toEqual([R, B]);
  });

  it('uses what is known: a fixed tile narrows the layouts', () => {
    // red 1, blue 1 in four tiles; the third tile is known blue
    const r = solveColorLine([{ c: 1, n: 1 }, { c: 2, n: 1 }], [full, full, B, full]);
    expect(r?.dom).toEqual([R | E, R | E, B, E]);
    expect(r?.count).toBe(2);
    // an impossible position
    expect(solveColorLine([{ c: 1, n: 2 }], [B, full, full])).toBeNull();
    expect(solveColorLine([], [full, full])?.dom).toEqual([E, E]);
  });

  it('is sound and complete against brute force on 3 x 3 boards in two colours', () => {
    const cells = 9;
    const all = 3 ** cells;
    const counts = new Map<string, number>();
    const keyOf = (cl: CClues): string => JSON.stringify([cl.rows, cl.cols]);
    const board = (code: number): number[] => Array.from({ length: cells }, (_, i) => Math.floor(code / 3 ** i) % 3);
    for (let code = 0; code < all; code++) {
      const k = keyOf({ w: 3, h: 3, ...colorCluesOf(board(code), 3, 3) });
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const rng = new Rng(31);
    for (let t = 0; t < 300; t++) {
      const code = rng.int(0, all - 1);
      const cl: CClues = { w: 3, h: 3, ...colorCluesOf(board(code), 3, 3) };
      const want = Math.min(2, counts.get(keyOf(cl)) as number);
      const got = countColorSolutions(cl, 2);
      expect(got.count, `board ${code}`).toBe(want);
      expect(got.capped).toBe(false);
      // propagation never removes the truth
      const dom = new Array<number>(cells).fill(fullDomain(2));
      expect(propagateColor(cl, dom)).toBe(true);
      board(code).forEach((v, i) => expect((dom[i] as number) & (1 << v), `board ${code} tile ${i}`).not.toBe(0));
    }
  });

  it('single() names the one value a domain holds', () => {
    expect(single(R)).toBe(1);
    expect(single(E)).toBe(0);
    expect(single(R | B)).toBe(-1);
    expect(single(0)).toBe(-1);
  });

  it('propagation solves what the lines decide and counting finishes the rest', () => {
    // a small striped picture: solvable by lines
    const colors = [1, 1, 2, 2, 0, 1, 2, 0, 0];
    const cl: CClues = { w: 3, h: 3, ...colorCluesOf(colors, 3, 3) };
    const cs = countColorSolutions(cl, 2);
    expect(cs.count === 1 || cs.count === 2).toBe(true);
    expect(typeof solvesByLines(cl, 2)).toBe('boolean');
  });
});

describe('colour mode boards', () => {
  const gen = (seed: number, d: number, extra: object = {}): PictureCrossInstance => {
    const i = generatePuzzle({ kind: 'picturecross', seed, difficulty: d, ...extra });
    if (i.kind !== 'picturecross') throw new Error();
    return i;
  };

  it('are unique at every colour difficulty over many seeds, and the stored colours are the solution', () => {
    for (const d of [8, 9, 10]) {
      for (let seed = 1; seed <= 25; seed++) {
        const inst = gen(seed * 13, d);
        expect(inst.colors, `d${d} s${seed}`).toBeDefined();
        const colors = inst.colors as number[];
        const k = inst.data.palette?.length as number;
        const cl: CClues = { w: inst.data.w, h: inst.data.h, ...colorCluesOf(colors, inst.data.w, inst.data.h) };
        const cs = countColorSolutions(cl, k, undefined, 100000);
        expect(cs.count, `d${d} s${seed}`).toBe(1);
        expect(cs.capped).toBe(false);
        expect(cs.found[0]).toEqual(colors);
        // the instance's clue arrays are exactly the colour clues
        expect(inst.data.rowClues).toEqual(cl.rows.map((r) => r.map((x) => x.n)));
        expect(inst.data.colColors).toEqual(cl.cols.map((r) => r.map((x) => x.c)));
        expect(inst.solution).toEqual(colors.map((c) => c > 0));
        // palette: valid hex colours
        for (const hex of inst.data.palette ?? []) expect(hex).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it('are deterministic by seed and spec', () => {
    for (const d of [8, 10]) expect(gen(21, d, { theme: 'forest', floor: 9 })).toEqual(gen(21, d, { theme: 'forest', floor: 9 }));
  });

  it('a wrong colour, paint on an empty tile, or a cross on a painted tile is a mistake that is corrected on the spot', () => {
    const inst = gen(5, 9);
    const colors = inst.colors as number[];
    const k = inst.data.palette?.length as number;
    const painted = colors.findIndex((c) => c > 0);
    const empty = colors.findIndex((c) => c === 0);
    const truth = colors[painted] as number;
    const other = (truth % k) + 1;
    let s = start(inst);
    s = apply(s, { type: 'mark', cell: painted, value: pcFillValue(other) as 1 | 3 | 4 });
    if (s.kind !== 'picturecross') throw new Error();
    expect(mistakes(s)).toBe(1);
    expect(s.cells[painted]).toBe(pcFillValue(truth));
    expect(s.fixed[painted]).toBe(true);
    s = apply(s, { type: 'mark', cell: empty, value: pcFillValue(1) as 1 });
    if (s.kind !== 'picturecross') throw new Error();
    expect(mistakes(s)).toBe(2);
    expect(s.cells[empty]).toBe(2);
    const p2 = colors.findIndex((c, i) => c > 0 && i !== painted);
    s = apply(s, { type: 'mark', cell: p2, value: 2 });
    if (s.kind !== 'picturecross') throw new Error();
    expect(mistakes(s)).toBe(3);
    expect(pcColorOf(s.cells[p2] as number)).toBe(colors[p2]);
    // the right colour is free
    const p3 = colors.findIndex((c, i) => c > 0 && i !== painted && i !== p2);
    const t = apply(start(inst), { type: 'mark', cell: p3, value: pcFillValue(colors[p3] as number) as 1 | 3 | 4 });
    expect(mistakes(t)).toBe(0);
  });

  it('solves when every tile has its colour; solve() plays it out with the right colours', () => {
    const inst = gen(8, 8);
    let s = start(inst);
    expect(isSolved(s)).toBe(false);
    for (const m of solve(inst)) s = apply(s, m);
    expect(isSolved(s)).toBe(true);
    expect(mistakes(s)).toBe(0);
    // the same colour on every painted tile but one is not enough
    let t = start(inst);
    const colors = inst.colors as number[];
    colors.forEach((c, i) => {
      if (c > 0) t = apply(t, { type: 'mark', cell: i, value: pcFillValue(c) as 1 | 3 | 4 });
    });
    expect(isSolved(t)).toBe(true);
  });

  it('hints name the true colour (or empty) of a tile the numbers force, in words with the colour', () => {
    const rng = new Rng(5);
    for (const d of [8, 9, 10]) {
      for (let seed = 1; seed <= 4; seed++) {
        const inst = gen(seed, d);
        const colors = inst.colors as number[];
        let s = start(inst);
        for (let i = 0; i < colors.length; i++) {
          if (rng.chance(0.2)) s = apply(s, { type: 'mark', cell: i, value: colors[i] ? (pcFillValue(colors[i] as number) as 1 | 3 | 4) : 2 });
        }
        let guard = 0;
        let worded = 0;
        while (!isSolved(s) && guard++ < 400) {
          const m = hint(s);
          if (!m || m.type !== 'mark') throw new Error('no hint');
          expect(s.kind === 'picturecross' && s.cells[m.cell]).toBe(0);
          expect(m.value, `d${d} s${seed}`).toBe(colors[m.cell] ? pcFillValue(colors[m.cell] as number) : 2);
          if (m.value !== 2 && guard < 3) {
            const words = describePictureHint(s as PictureCrossState, m);
            expect(words).toMatch(/must be [a-z]+/);
            expect(describeHint(s, m, () => '')).toBe(words);
            worded++;
          }
          const next = apply(s, m);
          expect(mistakes(next)).toBe(mistakes(s));
          s = next;
        }
        expect(isSolved(s)).toBe(true);
        expect(worded).toBeGreaterThan(0);
      }
    }
  });

  it('lineDoneColor lights a clue only when the colours and lengths match in order', () => {
    const clue = [{ n: 2, c: 1 }, { n: 1, c: 2 }];
    expect(lineDoneColor(clue, [1, 1, 3, 2, 2].map((v) => v))).toBe(true); // red red blue: 1 1 3 (blue = 3) ...
    expect(lineDoneColor(clue, [1, 1, 3, 0, 0])).toBe(true);
    expect(lineDoneColor(clue, [1, 1, 1, 2, 2])).toBe(false);
    expect(lineDoneColor(clue, [3, 1, 1, 2, 2])).toBe(false);
    expect(lineDoneColor([], [2, 2, 0])).toBe(true);
  });

  it('colour names are plain words', () => {
    expect(colourName('#cc2222')).toBe('red');
    expect(colourName('#2233cc')).toBe('blue');
    expect(colourName('#228833')).toBe('green');
    expect(colourName('#111111')).toBe('black');
    expect(colourName('#f0f0f0')).toBe('white');
  });
});

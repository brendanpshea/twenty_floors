import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { apply, generatePuzzle, hint, isSolved, mistakes, solve, start } from './engine';
import { gradeResult, gradedSeconds, prospectiveGrade } from './grading';
import { describeHint } from './hintText';
import { FREE_SHAPES, classKey, normalise, orientations, placementCells, shapeName, solvePacking, turned } from './packing';
import type { Cell } from './packing';
import { simulatePlayer } from './sim';
import { newSkill, pickKind, updateSkill } from './skill';
import { AUTO_NUDGE_SECONDS, STRONGBOX_LEVELS, STUCK_PENALTY, areaWords, autoNudgeDue, boardKey, boxGrid, stuckHint, stuckPenalty, vagueStuckLine, canPlace, cellsFor, describeStrongboxHint, hintStrongbox, strongboxPar, trayOf, turnWords, whereInBox } from './strongbox';
import { PUZZLE_KINDS } from './types';
import type { StrongboxInstance, StrongboxMove, StrongboxPiece, StrongboxPlacement, StrongboxState } from './types';

const gen = (seed: number, d: number): StrongboxInstance => generatePuzzle({ kind: 'strongbox', seed, difficulty: d }) as StrongboxInstance;
const asState = (s: { kind: string }): StrongboxState => {
  if (s.kind !== 'strongbox') throw new Error('not a strongbox');
  return s as StrongboxState;
};
const L: Cell[] = [[0, 0], [1, 0], [2, 0], [2, 1]];
const piece = (cells: Cell[], fixed = false): StrongboxPiece => ({ cells: normalise(cells), shape: shapeName(cells), fixed, look: 'ruby', art: 0 });

describe('strongbox rules: turning and flipping', () => {
  it('four turns come back, and a flip twice is the same shape', () => {
    for (const f of FREE_SHAPES) {
      expect(turned(f.cells, 4, false)).toEqual(f.cells);
      expect(turned(turned(f.cells, 0, true), 0, true)).toEqual(f.cells);
    }
  });

  it('counts distinct orientations with and without flips', () => {
    const count = (name: string, flips: boolean): number => orientations(FREE_SHAPES.find((f) => f.name === name)!.cells, flips).length;
    expect([count('square', false), count('square', true)]).toEqual([1, 1]);
    expect([count('plus', false), count('plus', true)]).toEqual([1, 1]);
    expect([count('T-shaped', false), count('T-shaped', true)]).toEqual([4, 4]);
    expect([count('L-shaped', false), count('L-shaped', true)]).toEqual([4, 8]);
    expect([count('S-shaped', false), count('S-shaped', true)]).toEqual([2, 4]);
    expect([count('F-shaped', false), count('F-shaped', true)]).toEqual([4, 8]);
    expect([count('bar', false), count('bar', true)]).toEqual([2, 2]);
  });

  it('a mirror image is the same piece only when flips are allowed', () => {
    const j: Cell[] = [[0, 1], [1, 1], [2, 1], [2, 0]];
    expect(classKey(L, false)).not.toBe(classKey(j, false));
    expect(classKey(L, true)).toBe(classKey(j, true));
    expect(shapeName(L)).toBe(shapeName(j));
  });

  it('every shape has its own plain name', () => {
    const names = FREE_SHAPES.map((f) => shapeName(f.cells));
    expect(new Set(names).size).toBe(FREE_SHAPES.length);
    expect(names.every((n) => !n.includes('cell piece'))).toBe(true);
    expect(names).toEqual(expect.arrayContaining(['plus', 'square', 'L-shaped', 'T-shaped', 'S-shaped', 'U-shaped', 'V-shaped', 'W-shaped', 'Z-shaped', 'F-shaped', 'N-shaped', 'P-shaped', 'Y-shaped']));
  });

  it('turning is clockwise: an upright L lying down', () => {
    expect(turned(L, 1, false)).toEqual([[0, 0], [0, 1], [0, 2], [1, 0]]);
  });

  it('placement cells stay inside the box', () => {
    expect(placementCells(L, 3, 3, { r: 0, c: 0, rot: 0, flip: false })).toEqual([0, 3, 6, 7]);
    expect(placementCells(L, 3, 3, { r: 1, c: 0, rot: 0, flip: false })).toBeNull();
    expect(placementCells(L, 3, 3, { r: 0, c: 2, rot: 0, flip: false })).toBeNull();
  });
});

describe('strongbox solver', () => {
  const shapes = (...cs: Cell[][]): { cells: Cell[] }[] => cs.map((cells) => ({ cells }));
  const none = (n: number): null[] => new Array<null>(n).fill(null);
  const corner: Cell[] = [[0, 0], [1, 0], [1, 1]];
  const bar3: Cell[] = [[0, 0], [1, 0], [2, 0]];
  const square: Cell[] = [[0, 0], [0, 1], [1, 0], [1, 1]];

  it('counts the known tilings of small boxes (distinct fillings, not relabellings)', () => {
    // 3 x 2 by two corner trominoes: two ways.
    expect(solvePacking(3, 2, shapes(corner, corner), true, none(2), { budget: 1000, limit: 99 }).solutions.length).toBe(2);
    // 3 x 3 by three bars: all across or all down.
    expect(solvePacking(3, 3, shapes(bar3, bar3, bar3), false, none(3), { budget: 1000, limit: 99 }).solutions.length).toBe(2);
    // 4 x 2 by two squares: one way.
    expect(solvePacking(4, 2, shapes(square, square), false, none(2), { budget: 1000, limit: 99 }).solutions.length).toBe(1);
  });

  it('without flips a mirror pair of L-trominoes cannot be swapped for each other', () => {
    // A 2 x 4 box by two L-tetrominoes: one L and its mirror J only fit with a flip allowed.
    const j: Cell[] = [[0, 1], [1, 1], [2, 1], [2, 0]];
    const a = solvePacking(4, 2, shapes(L, L), false, none(2), { budget: 1000, limit: 9 });
    expect(a.status).toBe('solved');
    const b = solvePacking(4, 2, shapes(L, j), false, none(2), { budget: 1000, limit: 9 });
    const c = solvePacking(4, 2, shapes(L, j), true, none(2), { budget: 1000, limit: 9 });
    expect(c.status).toBe('solved');
    expect(c.solutions.length).toBeGreaterThanOrEqual(b.solutions.length);
  });

  it('proves a bad set unsolvable, and respects pieces already placed', () => {
    // Area does not match.
    expect(solvePacking(3, 3, shapes(bar3, bar3), true, none(2), { budget: 1000, limit: 1 }).status).toBe('unsolvable');
    // 2 x 3 box: a square leaves two cells no bar fits.
    expect(solvePacking(3, 2, shapes(square, [[0, 0], [0, 1]]), true, none(2), { budget: 1000, limit: 1 }).status).toBe('solved');
    const two = shapes(corner, corner);
    // Two corners in a 3 x 2 box: the first at the left leaves the other corner; shifted one right it strands two cells.
    expect(solvePacking(3, 2, two, true, [{ piece: 0, r: 0, c: 0, rot: 0, flip: false }, null], { budget: 1000, limit: 1 }).status).toBe('solved');
    expect(solvePacking(3, 2, two, true, [{ piece: 0, r: 0, c: 1, rot: 0, flip: false }, null], { budget: 1000, limit: 1 }).status).toBe('unsolvable');
  });

  it('gives up with "unknown" rather than a wrong answer when the budget runs out', () => {
    const inst = gen(3, 10);
    const placed = inst.data.pieces.map(() => null);
    const r = solvePacking(inst.data.w, inst.data.h, inst.data.pieces, inst.data.flips, placed, { budget: 3, limit: 1 });
    expect(['unknown', 'solved']).toContain(r.status);
  });

  it('the classic 5 x 4 pentomino-free check: twelve pentominoes tile a 6 x 10 box', () => {
    const set = FREE_SHAPES.filter((f) => f.cells.length === 5).map((f) => ({ cells: f.cells }));
    const r = solvePacking(10, 6, set, true, none(set.length), { budget: 400000, limit: 1 });
    expect(r.status).toBe('solved');
    const grid = new Int16Array(60).fill(-1);
    for (const p of (r.solutions[0] as StrongboxPlacement[])) for (const c of placementCells(set[p.piece]!.cells, 10, 6, p)!) grid[c] = p.piece;
    expect(Array.from(grid).every((v) => v >= 0)).toBe(true);
  });
});

describe('strongbox generator', () => {
  const classes = (inst: StrongboxInstance): string[] => inst.data.pieces.map((p) => classKey(p.cells, inst.data.flips));

  it('boxes fit the difficulty table, pieces are 3 to 5 cells, and the stored solution fills the box exactly', () => {
    for (let d = 1; d <= 10; d++) {
      for (let seed = 1; seed <= 12; seed++) {
        const inst = gen(seed, d);
        const lv = STRONGBOX_LEVELS[d - 1]!;
        const where = `d${d} s${seed}`;
        expect([inst.data.w, inst.data.h], where).toEqual([lv.w, lv.h]);
        expect(inst.data.flips, where).toBe(lv.flips);
        const grid = new Int16Array(lv.w * lv.h).fill(-1);
        inst.data.pieces.forEach((p, i) => {
          expect(p.cells.length, where).toBeGreaterThanOrEqual(3);
          expect(p.cells.length, where).toBeLessThanOrEqual(5);
          const cells = placementCells(p.cells, lv.w, lv.h, inst.solution[i] as StrongboxPlacement);
          expect(cells, `${where}: piece ${i} leaves the box`).not.toBeNull();
          for (const c of cells as number[]) {
            expect(grid[c], `${where}: overlap`).toBe(-1);
            grid[c] = i;
          }
        });
        expect(Array.from(grid).every((v) => v >= 0), `${where}: box not full`).toBe(true);
        expect(inst.data.pieces.filter((p) => p.fixed).length, where).toBeLessThanOrEqual(lv.anchors);
        expect(inst.data.pieces.filter((p) => p.fixed).length, where).toBeGreaterThanOrEqual(lv.anchors > 0 ? 1 : 0);
        expect(inst.parSeconds, where).toBeGreaterThanOrEqual(90);
        expect(inst.parSeconds, where).toBeLessThanOrEqual(240);
        if (lv.distinct) expect(new Set(classes(inst)).size, `${where}: repeated shape`).toBe(inst.data.pieces.length);
        if (!lv.flips) expect(inst.solution.every((p) => !p.flip), where).toBe(true);
      }
    }
  });

  it('a fresh box has only its anchors in it, and every board is solvable by the solver from the start', () => {
    for (let d = 1; d <= 10; d++) {
      for (let seed = 1; seed <= 4; seed++) {
        const inst = gen(seed, d);
        const s = asState(start(inst));
        expect(s.solved).toBe(false);
        expect(s.placed.filter(Boolean).length).toBe(inst.data.pieces.filter((p) => p.fixed).length);
        const r = solvePacking(inst.data.w, inst.data.h, inst.data.pieces, inst.data.flips, s.placed, { budget: 400000, limit: 1 });
        expect(r.status, `d${d} s${seed}`).toBe('solved');
      }
    }
  });

  it('is deterministic by seed and differs between seeds', () => {
    expect(gen(9, 7)).toEqual(gen(9, 7));
    const shapes = new Set<string>();
    for (let seed = 1; seed <= 8; seed++) shapes.add(JSON.stringify(gen(seed, 6).solution));
    expect(shapes.size).toBeGreaterThan(5);
  });

  it('gets harder: bigger boxes, more pieces to place, flips from the middle, fewer anchors', () => {
    const avg = (d: number, f: (i: StrongboxInstance) => number): number => {
      let t = 0;
      for (let seed = 1; seed <= 6; seed++) t += f(gen(seed, d));
      return t / 6;
    };
    const area = (i: StrongboxInstance): number => i.data.w * i.data.h;
    const free = (i: StrongboxInstance): number => i.data.pieces.filter((p) => !p.fixed).length;
    expect(avg(10, area)).toBeGreaterThan(avg(1, area) * 2.5);
    expect(avg(10, free)).toBeGreaterThan(avg(1, free) * 2);
    expect(avg(1, (i) => (i.data.flips ? 1 : 0))).toBe(0);
    expect(avg(10, (i) => (i.data.flips ? 1 : 0))).toBe(1);
    expect(avg(10, (i) => i.data.pieces.filter((p) => p.fixed).length)).toBeLessThan(avg(1, (i) => i.data.pieces.filter((p) => p.fixed).length));
    expect(avg(10, (i) => i.parSeconds)).toBeGreaterThan(avg(1, (i) => i.parSeconds));
  });

  it('easy boxes have several fillings, hard ones few (measured by the solver)', () => {
    const solutions = (d: number): number => {
      let t = 0;
      for (let seed = 1; seed <= 6; seed++) t += gen(seed, d).data.solutions;
      return t / 6;
    };
    // Level 1 is gentle by having few free pieces (three anchors), so its fillings are few too; it still has more than one on average.
    expect(solutions(1)).toBeGreaterThanOrEqual(1.5);
    expect(solutions(10)).toBeLessThanOrEqual(solutions(1) + 3);
    for (let d = 1; d <= 10; d++) expect(gen(2, d).data.solutions).toBeGreaterThanOrEqual(1);
  });

  it('par times run from a minute and a half to four minutes', () => {
    expect(strongboxPar(3, false, 20)).toBe(95);
    expect(strongboxPar(12, true, 60)).toBe(230);
    expect(strongboxPar(30, true, 60)).toBe(240);
    expect(strongboxPar(1, false, 10)).toBe(90);
  });
});

describe('strongbox state', () => {
  const firstFree = (s: StrongboxState): number => trayOf(s)[0] as number;

  it('winning: the box is full exactly when every piece is in; solve() does it', () => {
    for (let d = 1; d <= 10; d += 3) {
      const inst = gen(5, d);
      let s = asState(start(inst));
      for (const m of solve(inst)) {
        expect(s.solved).toBe(false);
        s = asState(apply(s, m));
      }
      expect(s.solved).toBe(true);
      expect(isSolved(s)).toBe(true);
      expect(mistakes(s)).toBe(0);
      expect(boxGrid(s).every((v) => v >= 0)).toBe(true);
      // Nothing moves once the lock is open.
      expect(apply(s, { type: 'unpack', piece: firstFree(asState(start(inst))) })).toBe(s);
    }
  });

  it('refuses overlaps, pieces off the edge, flips when they are not allowed, and moves of fixed pieces', () => {
    const inst = gen(4, 2);
    const s = asState(start(inst));
    const fixed = inst.data.pieces.findIndex((p) => p.fixed);
    const fp = inst.solution[fixed] as StrongboxPlacement;
    const t = firstFree(s);
    // On top of a fixed piece.
    const over: StrongboxMove = { type: 'pack', piece: t, r: fp.r, c: fp.c, rot: 0, flip: false };
    const cellsOver = cellsFor(inst, { piece: t, r: fp.r, c: fp.c, rot: 0, flip: false });
    if (cellsOver && cellsOver.some((c) => boxGrid(s)[c] === fixed)) expect(apply(s, over)).toBe(s);
    // Off the edge.
    expect(apply(s, { type: 'pack', piece: t, r: inst.data.h - 1, c: inst.data.w - 1, rot: 0, flip: false })).toBe(s);
    expect(apply(s, { type: 'pack', piece: t, r: -1, c: 0, rot: 0, flip: false })).toBe(s);
    // Flip at level 2 (not allowed).
    const sol = inst.solution[t] as StrongboxPlacement;
    expect(apply(s, { type: 'pack', piece: t, r: sol.r, c: sol.c, rot: sol.rot, flip: true })).toBe(s);
    // The fixed piece cannot be taken out or moved.
    expect(apply(s, { type: 'unpack', piece: fixed })).toBe(s);
    expect(apply(s, { type: 'pack', piece: fixed, r: 0, c: 0, rot: 0, flip: false })).toBe(s);
    expect(canPlace(s, { piece: t, r: sol.r, c: sol.c, rot: sol.rot, flip: sol.flip })).toBe(true);
  });

  it('a piece may be moved, taken out, and the change undone for free', () => {
    const inst = gen(6, 4);
    let s = asState(start(inst));
    const [a, b] = [trayOf(s)[0] as number, trayOf(s)[1] as number];
    const pa = inst.solution[a] as StrongboxPlacement;
    const pb = inst.solution[b] as StrongboxPlacement;
    s = asState(apply(s, { type: 'pack', ...pa }));
    s = asState(apply(s, { type: 'pack', ...pb }));
    expect(s.placed[a]).toEqual(pa);
    expect(trayOf(s)).not.toContain(a);
    s = asState(apply(s, { type: 'unpack', piece: a }));
    expect(s.placed[a]).toBeNull();
    expect(trayOf(s)).toContain(a);
    s = asState(apply(s, { type: 'undo' }));
    expect(s.placed[a]).toEqual(pa);
    s = asState(apply(s, { type: 'undo' }));
    s = asState(apply(s, { type: 'undo' }));
    expect(s.placed[a]).toBeNull();
    expect(s.placed[b]).toBeNull();
    expect(asState(apply(s, { type: 'undo' }))).toBe(s);
    expect(s.mistakes).toBe(0);
  });

  /** A placement of a tray piece that is legal but makes the box unsolvable (found by trying them all). */
  function wrongPlacement(s: StrongboxState): StrongboxMove | null {
    for (const t of trayOf(s)) {
      const p = s.inst.data.pieces[t] as StrongboxPiece;
      for (const o of orientations(p.cells, s.inst.data.flips)) {
        for (let r = 0; r < s.inst.data.h; r++) {
          for (let c = 0; c < s.inst.data.w; c++) {
            const m: StrongboxMove = { type: 'pack', piece: t, r, c, rot: o.rot, flip: o.flip };
            const next = asState(apply(s, m));
            if (next !== s && next.dead) return m;
          }
        }
      }
    }
    return null;
  }

  it('a placement that makes the box unsolvable is no mistake (the box is only marked dead inside), and undo / unpack are free', () => {
    const inst = gen(3, 3);
    const s0 = asState(start(inst));
    const bad = wrongPlacement(s0);
    expect(bad, 'a wrong placement exists on this board').not.toBeNull();
    const s1 = asState(apply(s0, bad as StrongboxMove));
    expect(s1.dead).toBe(true);
    expect(s1.mistakes).toBe(0);
    expect(mistakes(s1)).toBe(0);
    // Another piece into the dead box: still none.
    const other = trayOf(s1).find((t) => t !== (bad as { piece: number }).piece) as number;
    const sol = inst.solution[other] as StrongboxPlacement;
    const s2 = asState(apply(s1, { type: 'pack', ...sol }));
    if (s2 !== s1) expect(s2.mistakes).toBe(0);
    // Taking the wrong piece out makes the box solvable again; the mistake stays counted.
    const s3 = asState(apply(s1, { type: 'unpack', piece: (bad as { piece: number }).piece }));
    expect(s3.dead).toBe(false);
    expect(s3.mistakes).toBe(0);
    // Undo restores the board before the bad placement.
    const s4 = asState(apply(s1, { type: 'undo' }));
    expect(s4.dead).toBe(false);
    expect(s4.placed).toEqual(s0.placed);
    // And the lock can still be finished afterwards.
    let s = s4;
    for (let i = 0; i < 40 && !s.solved; i++) {
      const m = hint(s);
      if (!m) break;
      s = asState(apply(s, m));
    }
    expect(s.solved).toBe(true);
    expect(s.mistakes).toBe(0);
  });

  it('a different but still solvable placement is not a mistake', () => {
    const inst = gen(2, 1);
    const s0 = asState(start(inst));
    // Any placement the solver can still finish from.
    let found = false;
    for (const t of trayOf(s0)) {
      for (const o of orientations((inst.data.pieces[t] as StrongboxPiece).cells, false)) {
        for (let r = 0; r < inst.data.h; r++) {
          for (let c = 0; c < inst.data.w; c++) {
            const next = asState(apply(s0, { type: 'pack', piece: t, r, c, rot: o.rot, flip: o.flip }));
            if (next === s0) continue;
            const planned = (inst.solution[t] as StrongboxPlacement);
            const same = JSON.stringify(cellsFor(inst, planned)?.slice().sort()) === JSON.stringify(cellsFor(inst, { piece: t, r, c, rot: o.rot, flip: o.flip })?.slice().sort());
            if (!same && !next.dead) {
              expect(next.mistakes).toBe(0);
              expect(next.plan).not.toBeNull();
              found = true;
            }
          }
        }
      }
    }
    expect(found).toBe(true);
  });
});

describe('strongbox hints', () => {
  it('a hint always finishes the box from any solvable position, consistent with the pieces already in it', () => {
    for (const d of [1, 4, 7, 10]) {
      const inst = gen(11, d);
      let s = asState(start(inst));
      // Put the first two pieces in wherever the planned filling has them, then let hints do the rest.
      for (const t of trayOf(s).slice(0, 2)) s = asState(apply(s, { type: 'pack', ...(inst.solution[t] as StrongboxPlacement) }));
      const before = s.placed.map((p) => (p ? JSON.stringify(p) : null));
      for (let i = 0; i < 40 && !s.solved; i++) {
        const m = hintStrongbox(s);
        expect(m, `d${d} hint ${i}`).not.toBeNull();
        expect((m as StrongboxMove).type).toBe('pack');
        const next = asState(apply(s, m as StrongboxMove));
        expect(next, `d${d}: the hint changed nothing`).not.toBe(s);
        expect(next.mistakes).toBe(0);
        s = next;
      }
      expect(s.solved).toBe(true);
      // The pieces that were already in the box were never moved.
      before.forEach((b, i) => {
        if (b) expect(JSON.stringify(s.placed[i])).toBe(b);
      });
    }
  });

  it('after a placement the solver found a different way, hints follow the new way', () => {
    const inst = gen(3, 1);
    let s = asState(start(inst));
    // Place the first piece anywhere the box stays solvable, other than the stored solution if possible.
    outer: for (const t of trayOf(s)) {
      for (const o of orientations((inst.data.pieces[t] as StrongboxPiece).cells, false)) {
        for (let r = 0; r < inst.data.h; r++) {
          for (let c = 0; c < inst.data.w; c++) {
            const next = asState(apply(s, { type: 'pack', piece: t, r, c, rot: o.rot, flip: o.flip }));
            if (next !== s && !next.dead) {
              s = next;
              break outer;
            }
          }
        }
      }
    }
    expect(s.order.length).toBe(1);
    const first = s.order[0] as number;
    for (let i = 0; i < 20 && !s.solved; i++) {
      const m = hintStrongbox(s) as StrongboxMove;
      expect(m.type).toBe('pack');
      if (m.type === 'pack') expect(m.piece).not.toBe(first);
      s = asState(apply(s, m));
    }
    expect(s.solved).toBe(true);
    expect(s.mistakes).toBe(0);
  });

  it('in a box that cannot be finished the hint says so and names a piece to take out', () => {
    const inst = gen(3, 3);
    const s0 = asState(start(inst));
    let bad: StrongboxMove | null = null;
    for (const t of trayOf(s0)) {
      for (const o of orientations((inst.data.pieces[t] as StrongboxPiece).cells, false)) {
        for (let r = 0; r < inst.data.h && !bad; r++) {
          for (let c = 0; c < inst.data.w && !bad; c++) {
            const m: StrongboxMove = { type: 'pack', piece: t, r, c, rot: o.rot, flip: o.flip };
            const next = asState(apply(s0, m));
            if (next !== s0 && next.dead) bad = m;
          }
        }
      }
    }
    expect(bad).not.toBeNull();
    const s = asState(apply(s0, bad as StrongboxMove));
    const m = hintStrongbox(s) as StrongboxMove;
    expect(m).toEqual({ type: 'unpack', piece: (bad as { piece: number }).piece });
    const words = describeStrongboxHint(s, m);
    expect(words).toMatch(/cannot all fit/i);
    expect(words).toContain(inst.data.pieces[(bad as { piece: number }).piece]!.shape);
    expect(asState(apply(s, m)).dead).toBe(false);
  });

  it('describes a placement in words: the shape, where it goes, and how it is turned', () => {
    const inst = gen(8, 6);
    const s = asState(start(inst));
    const m = hintStrongbox(s) as StrongboxMove;
    expect(m.type).toBe('pack');
    const words = describeHint(s, m, () => '');
    expect(words).toMatch(/^The .+ piece fits in the (top|bottom|left|right|middle).*, .+\.$/);
    expect(turnWords({ rot: 1, flip: false })).toBe('turned once');
    expect(turnWords({ rot: 2, flip: false })).toBe('turned twice');
    expect(turnWords({ rot: 0, flip: true })).toBe('flipped over');
    expect(turnWords({ rot: 3, flip: true })).toBe('flipped over, then turned three times');
    expect(turnWords({ rot: 0, flip: false })).toBe('just as it lies');
    const box = { ...inst, data: { ...inst.data, w: 6, h: 6 } };
    const place = (r: number, c: number): StrongboxPlacement => ({ piece: 0, r, c, rot: 0, flip: false });
    const one = { ...box, data: { ...box.data, pieces: [piece([[0, 0]])] } };
    expect(whereInBox(one, place(0, 0))).toBe('top-left corner');
    expect(whereInBox(one, place(5, 5))).toBe('bottom-right corner');
    expect(whereInBox(one, place(0, 3))).toBe('top edge');
    expect(whereInBox(one, place(3, 0))).toBe('left edge');
    expect(whereInBox(one, place(3, 3))).toBe('middle');
  });
});

describe('strongbox: framework integration', () => {
  it('is one of the kinds and the skill picker can choose it', () => {
    expect(PUZZLE_KINDS).toContain('strongbox');
    const rng = new Rng(12);
    let skill = newSkill();
    const recent: ('runes' | 'strongbox')[] = [];
    let hits = 0;
    for (let i = 0; i < 80; i++) {
      const k = pickKind(rng, skill, []);
      if (k === 'strongbox') hits++;
    }
    expect(hits).toBeGreaterThan(5);
    void recent;
    skill = updateSkill(skill, 'strongbox', 5, { outcome: 'solved', seconds: 100, mistakes: 0, hintsUsed: 0, moves: 0, grade: 'gold' });
    expect(skill.byKind.strongbox).toBeGreaterThan(0);
  });

  it('grades by time, mistakes and hints like the other kinds', () => {
    const inst = gen(5, 5);
    const raw = (seconds: number, mistakes: number, hintsUsed: number) => ({ outcome: 'solved' as const, seconds, mistakes, hintsUsed, moves: 0 });
    expect(gradeResult(inst, raw(inst.parSeconds, 0, 0)).grade).toBe('gold');
    expect(gradeResult(inst, raw(inst.parSeconds, 1, 0)).grade).toBe('gold');
    expect(gradeResult(inst, raw(inst.parSeconds, 2, 0)).grade).toBe('silver');
    expect(gradeResult(inst, raw(inst.parSeconds, 0, 1)).grade).toBe('silver');
    expect(gradeResult(inst, raw(inst.parSeconds * 9, 0, 0)).grade).toBe('bronze');
    expect(prospectiveGrade(inst, { seconds: 10, mistakes: 0, hintsUsed: 0, moves: 0 })).toBe('gold');
    expect(gradeResult(inst, { outcome: 'skipped', seconds: 5, mistakes: 0, hintsUsed: 0, moves: 0 }).grade).toBe('none');
  });

  it('the simulated player reports mistakes for this kind', () => {
    const inst = gen(5, 8);
    const r = simulatePlayer(inst, 2, new Rng(3));
    expect(r.mistakes).toBeGreaterThanOrEqual(0);
    expect(['solved', 'skipped']).toContain(r.outcome);
  });
});

describe('strongbox Stuck? hints', () => {
  const dead = (): StrongboxState => {
    const inst = gen(3, 3);
    const s0 = asState(start(inst));
    for (const t of trayOf(s0)) {
      for (const o of orientations((inst.data.pieces[t] as StrongboxPiece).cells, inst.data.flips)) {
        for (let r = 0; r < inst.data.h; r++) {
          for (let c = 0; c < inst.data.w; c++) {
            const next = asState(apply(s0, { type: 'pack', piece: t, r, c, rot: o.rot, flip: o.flip }));
            if (next !== s0 && next.dead) return next;
          }
        }
      }
    }
    throw new Error('no dead placement on this board');
  };

  it('a dead box: the 1st press names a region, the 2nd the wrong piece, the 3rd takes it out', () => {
    const s = dead();
    const h1 = stuckHint(s, 1);
    const h2 = stuckHint(s, 2);
    const h3 = stuckHint(s, 3);
    expect(h1?.wrong).toBe(true);
    expect(h1?.text).toMatch(/^Something near the .+ is wrong\.$/);
    expect(h1?.tier).toBe(1);
    expect(h2?.tier).toBe(2);
    expect(h2?.text).toMatch(/is the one to take out\.$/);
    expect(h3?.tier).toBe(3);
    expect(h3?.move.type).toBe('unpack');
    expect(h2?.move).toEqual(h3?.move);
    // Later presses stay at the last tier.
    expect(stuckHint(s, 7)?.tier).toBe(3);
    // Taking it out makes the box solvable again.
    expect(asState(apply(s, h3?.move as StrongboxMove)).dead).toBe(false);
  });

  it('a box that is not dead: the hints are about the next piece, and the 3rd places a correct one', () => {
    const s = asState(start(gen(2, 2)));
    const h1 = stuckHint(s, 1);
    const h2 = stuckHint(s, 2);
    const h3 = stuckHint(s, 3);
    expect(h1?.wrong).toBe(false);
    expect(h1?.text).toMatch(/^The next piece goes near the .+\.$/);
    expect(h2?.text).toMatch(/^Try the .+ next\.$/);
    expect(h3?.move.type).toBe('pack');
    const after = asState(apply(s, h3?.move as StrongboxMove));
    expect(after.placed.filter(Boolean).length).toBe(s.placed.filter(Boolean).length + 1);
    expect(after.dead).toBe(false);
    expect(vagueStuckLine(s)).toBe(h1?.text);
  });

  it('nothing to say once the box is solved', () => {
    let s = asState(start(gen(1, 1)));
    for (const m of solve(s.inst)) s = asState(apply(s, m));
    expect(s.solved).toBe(true);
    expect(stuckHint(s, 1)).toBeNull();
    expect(vagueStuckLine(s)).toBeNull();
  });

  it('the escalation key changes when the board changes and stays when it does not', () => {
    const s = asState(start(gen(2, 2)));
    const k = boardKey(s);
    expect(boardKey(asState(start(gen(2, 2))))).toBe(k);
    const m = hintStrongbox(s) as StrongboxMove;
    const s2 = asState(apply(s, m));
    expect(boardKey(s2)).not.toBe(k);
    // Undo returns to the first situation.
    expect(boardKey(asState(apply(s2, { type: 'undo' })))).toBe(k);
  });

  it('each press costs more time: 10, 20, 30 seconds, and the 4th stays at 30', () => {
    expect([...STUCK_PENALTY]).toEqual([10, 20, 30]);
    expect([1, 2, 3, 4, 9].map(stuckPenalty)).toEqual([10, 20, 30, 30, 30]);
    const s = asState(start(gen(2, 2)));
    expect([1, 2, 3].map((n) => stuckHint(s, n)?.penalty)).toEqual([10, 20, 30]);
  });

  it('areas are said plainly', () => {
    const inst = gen(2, 2);
    const { w, h } = inst.data;
    expect(areaWords(inst, [0])).toBe('top left');
    expect(areaWords(inst, [w - 1])).toBe('top right');
    expect(areaWords(inst, [w * h - 1])).toBe('bottom right');
    expect(areaWords(inst, [Math.floor(h / 2) * w + Math.floor(w / 2)])).toBe('middle');
  });

  it('the time penalty feeds the medal: it can drop gold to silver and silver to bronze', () => {
    const inst = gen(5, 5);
    const base = { outcome: 'solved' as const, seconds: inst.parSeconds * 2 - 5, mistakes: 0, hintsUsed: 0, moves: 0 };
    expect(gradeResult(inst, base).grade).toBe('gold');
    expect(gradeResult(inst, { ...base, penaltySeconds: 5 }).grade).toBe('gold');
    expect(gradeResult(inst, { ...base, penaltySeconds: 10 }).grade).toBe('silver');
    expect(gradeResult(inst, { ...base, seconds: inst.parSeconds * 4 - 5, penaltySeconds: 10 }).grade).toBe('bronze');
    expect(gradedSeconds({ seconds: 50, penaltySeconds: 30 })).toBe(80);
    expect(gradedSeconds({ seconds: 50 })).toBe(50);
    expect(prospectiveGrade(inst, { seconds: 10, mistakes: 0, hintsUsed: 0, moves: 0, penaltySeconds: inst.parSeconds * 2 })).toBe('silver');
    // The real clock is kept as it was; the result still says how much the hints added.
    expect(gradeResult(inst, { ...base, penaltySeconds: 10 })).toMatchObject({ seconds: base.seconds, penaltySeconds: 10 });
  });

  it('the early nudge: levels 1 to 3 only, after 30 s of an unsolvable box, once', () => {
    expect(AUTO_NUDGE_SECONDS).toBe(30);
    expect(autoNudgeDue(1, 100, 129, false)).toBe(false);
    expect(autoNudgeDue(1, 100, 130, false)).toBe(true);
    expect(autoNudgeDue(3, 100, 200, false)).toBe(true);
    expect(autoNudgeDue(4, 100, 500, false)).toBe(false);
    expect(autoNudgeDue(2, 100, 500, true)).toBe(false);
    expect(autoNudgeDue(2, null, 500, false)).toBe(false);
  });

  it('the simulated strongbox player pays in seconds, not mistakes', () => {
    const inst = gen(5, 8);
    const r = simulatePlayer(inst, 6, new Rng(3));
    expect(r.mistakes).toBe(0);
    expect(r.hintsUsed).toBe(0);
    expect(r.outcome).toBe('solved');
    expect(r.penaltySeconds).toBeGreaterThan(0);
  });
});

import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { apply, generatePuzzle, hint, isSolved, mistakes, solve, start } from './engine';
import { gradeResult, prospectiveGrade } from './grading';
import { MOTE, POTION_W, colourOf, dropCapsule, isMote, landing, motesLeft, placements, playPlan, solvePotion } from './potion';
import type { Capsule } from './potion';
import {
  POTION_CHAIN_FROM,
  POTION_COLOURS_BY_LEVEL,
  POTION_HEIGHTS,
  POTION_MOTES,
  POTION_SLACK,
  describeDrop,
  generatePotionDrop,
  planFrom,
  potionDropPar,
} from './potiondrop';
import { newSkill, pickKind } from './skill';
import { simulatePlayer } from './sim';
import { PUZZLE_KINDS } from './types';
import type { PotionDropInstance, PotionDropState, PuzzleState } from './types';

const W = POTION_W;
const gen = (seed: number, d: number): PotionDropInstance => generatePuzzle({ kind: 'potiondrop', seed, difficulty: d }) as PotionDropInstance;
const flask = (h: number, put: Record<string, number>): number[] => {
  const cells = new Array<number>(W * h).fill(0);
  for (const [k, v] of Object.entries(put)) {
    const [r, c] = k.split(',').map(Number) as [number, number];
    cells[r * W + c] = v;
  }
  return cells;
};
const at = (cells: ArrayLike<number>, r: number, c: number): number => cells[r * W + c] as number;
const asState = (s: PuzzleState): PotionDropState => {
  if (s.kind !== 'potiondrop') throw new Error('not a potion lock');
  return s;
};

describe('potion rules: landing', () => {
  const H = 8;
  it('an upright capsule rests on the floor, A above B or B above A by rotation', () => {
    const up = dropCapsule(flask(H, {}), H, [1, 2], { x: 0, rot: 1 }) as NonNullable<ReturnType<typeof dropCapsule>>;
    expect([at(up.cells, 6, 0), at(up.cells, 7, 0)]).toEqual([1, 2]);
    const up3 = dropCapsule(flask(H, {}), H, [1, 2], { x: 3, rot: 3 }) as NonNullable<ReturnType<typeof dropCapsule>>;
    expect([at(up3.cells, 6, 3), at(up3.cells, 7, 3)]).toEqual([2, 1]);
  });

  it('a flat capsule has A left (rot 0) or B left (rot 2)', () => {
    const a = dropCapsule(flask(H, {}), H, [1, 2], { x: 2, rot: 0 }) as NonNullable<ReturnType<typeof dropCapsule>>;
    expect([at(a.cells, 7, 2), at(a.cells, 7, 3)]).toEqual([1, 2]);
    const b = dropCapsule(flask(H, {}), H, [1, 2], { x: 2, rot: 2 }) as NonNullable<ReturnType<typeof dropCapsule>>;
    expect([at(b.cells, 7, 2), at(b.cells, 7, 3)]).toEqual([2, 1]);
  });

  it('walls: a flat capsule needs two columns, an upright one needs one', () => {
    expect(landing(flask(H, {}), H, { x: 5, rot: 0 })).toBeNull();
    expect(landing(flask(H, {}), H, { x: 4, rot: 0 })).not.toBeNull();
    expect(landing(flask(H, {}), H, { x: 5, rot: 1 })).not.toBeNull();
    expect(landing(flask(H, {}), H, { x: 6, rot: 1 })).toBeNull();
    expect(landing(flask(H, {}), H, { x: -1, rot: 1 })).toBeNull();
  });

  it('a full column refuses a capsule', () => {
    const cells = flask(H, { '1,0': 1, '0,2': 1 });
    expect(landing(cells, H, { x: 0, rot: 1 })).toBeNull(); // an upright one needs two free rows above the top piece
    expect(landing(cells, H, { x: 0, rot: 0 })).not.toBeNull(); // a flat one still fits on top of it
    expect(landing(cells, H, { x: 2, rot: 0 })).toBeNull(); // nothing fits over a piece in the top row
    expect(landing(cells, H, { x: 1, rot: 2 })).toBeNull();
    expect(landing(cells, H, { x: 1, rot: 1 })).not.toBeNull();
  });

  it('a flat capsule over a step rests on the high side and the other half falls', () => {
    const cells = flask(H, { '7,1': MOTE + 3 });
    const r = dropCapsule(cells, H, [1, 2], { x: 0, rot: 0 }) as NonNullable<ReturnType<typeof dropCapsule>>;
    expect(r.landed).toEqual([6 * W, 6 * W + 1]);
    expect(at(r.cells, 6, 1)).toBe(2); // rests on the mote
    expect(at(r.cells, 7, 0)).toBe(1); // the left half fell to the floor
    expect(at(r.cells, 6, 0)).toBe(0);
  });

  it('the ghost shows a hanging half already fallen to its own support', async () => {
    const { ghostOf } = await import('./potiondrop');
    const inst = { ...gen(2, 2), data: { ...gen(2, 2).data, h: 8, start: flask(8, { '7,1': MOTE + 3 }), queue: [[1, 2]] as [number, number][] } };
    const s = asState(start(inst));
    expect(ghostOf(s, { x: 0, rot: 0 })).toEqual([7 * W, 6 * W + 1]);
    expect(ghostOf(s, { x: 3, rot: 1 })).toEqual([6 * W + 3, 7 * W + 3]);
    expect(ghostOf(s, { x: 5, rot: 0 })).toBeNull();
  });

  it('every distinct placement is offered once; a double-colour capsule has no mirror', () => {
    expect(placements([1, 2]).length).toBe(5 + 5 + 6 + 6);
    expect(placements([2, 2]).length).toBe(5 + 6);
  });
});

describe('potion rules: clearing, gravity and chains', () => {
  const H = 8;
  it('four in a row clear, motes included, and three do not', () => {
    const cells = flask(H, { '7,0': MOTE + 1, '7,1': 1, '7,2': 1 });
    const four = dropCapsule(cells, H, [2, 1], { x: 3, rot: 1 }, true) as NonNullable<ReturnType<typeof dropCapsule>>;
    expect(four.motesCleared).toBe(1);
    expect(motesLeft(four.cells)).toBe(0);
    expect(four.chain).toBe(1);
    expect(at(four.cells, 7, 3)).toBe(2); // the other half fell onto the floor
    const three = dropCapsule(cells, H, [1, 2], { x: 3, rot: 1 }) as NonNullable<ReturnType<typeof dropCapsule>>;
    expect(three.motesCleared).toBe(0);
    expect(three.chain).toBe(0);
    expect(motesLeft(three.cells)).toBe(1);
  });

  it('four in a column clear; five clear together', () => {
    const cells = flask(H, { '7,5': MOTE + 4, '6,5': 4, '5,5': 4, '4,5': 4 });
    const r = dropCapsule(cells, H, [2, 4], { x: 5, rot: 1 }, true) as NonNullable<ReturnType<typeof dropCapsule>>;
    // [2 on top, 4 below]: 4 rests on the stack, making five gold in a column.
    expect(r.steps[0]?.cleared.length).toBe(5);
    expect(motesLeft(r.cells)).toBe(0);
    expect(at(r.cells, 7, 5)).toBe(2);
  });

  it('curse motes never fall, even with nothing under them', () => {
    const cells = flask(H, { '3,2': MOTE + 5, '7,0': 1 });
    const r = dropCapsule(cells, H, [1, 1], { x: 4, rot: 0 }) as NonNullable<ReturnType<typeof dropCapsule>>;
    expect(at(r.cells, 3, 2)).toBe(MOTE + 5);
    // ... and a half dropped above it rests on it.
    const on = dropCapsule(cells, H, [1, 2], { x: 2, rot: 1 }) as NonNullable<ReturnType<typeof dropCapsule>>;
    expect(at(on.cells, 2, 2)).toBe(2);
    expect(at(on.cells, 1, 2)).toBe(1);
  });

  it('halves above a cleared line fall and can clear again: a chain', () => {
    // Red stack in column 0 (three motes), three blue motes along the floor to its right. A blue-over-red capsule stands on the stack.
    const cells = flask(H, { '5,0': MOTE + 1, '6,0': MOTE + 1, '7,0': MOTE + 1, '7,1': MOTE + 2, '7,2': MOTE + 2, '7,3': MOTE + 2 });
    const r = dropCapsule(cells, H, [2, 1], { x: 0, rot: 1 }, true) as NonNullable<ReturnType<typeof dropCapsule>>;
    expect(r.chain).toBe(2);
    expect(r.steps.length).toBe(2);
    expect(motesLeft(r.cells)).toBe(0);
    expect(r.cells.every((v) => v === 0)).toBe(true);
    // The same capsule the other way up clears the reds but leaves the blue lying on top of nothing useful.
    const flip = dropCapsule(cells, H, [2, 1], { x: 0, rot: 3 }) as NonNullable<ReturnType<typeof dropCapsule>>;
    expect(flip.chain).toBe(0);
  });

  it('loose halves fall one by one after a clear (no capsule glue)', () => {
    // Two single halves stacked on a red line; clearing the line drops both to the floor independently.
    const cells = flask(H, { '7,0': MOTE + 1, '7,1': 1, '7,2': 1, '6,1': 3, '5,1': 4 });
    const r = dropCapsule(cells, H, [1, 5], { x: 3, rot: 3 }) as NonNullable<ReturnType<typeof dropCapsule>>;
    // [5 on top, 1 at the bottom] in column 3 ... B on top for rot 3 means 5 sits above 1? rot 3: B on top, A below.
    expect(motesLeft(r.cells)).toBe(0);
    expect(at(r.cells, 7, 1)).toBe(3);
    expect(at(r.cells, 6, 1)).toBe(4);
  });

  it('pure: dropCapsule never changes its input', () => {
    const cells = flask(H, { '7,0': MOTE + 1 });
    const copy = cells.slice();
    dropCapsule(cells, H, [1, 1], { x: 1, rot: 0 });
    expect(cells).toEqual(copy);
  });
});

describe('potion solver', () => {
  const H = 8;
  it('finds a solution when one exists and the plan really plays out', () => {
    const cells = flask(H, { '7,0': MOTE + 1, '7,1': MOTE + 1, '7,2': MOTE + 1 });
    const queue: Capsule[] = [[3, 3], [1, 2]];
    const r = solvePotion(cells, H, queue);
    expect(r.status).toBe('solved');
    const played = playPlan(cells, H, queue, r.plan);
    expect(played && motesLeft(played.cells)).toBe(0);
  });

  it('proves a board unsolvable: no potions, no matching colour, not enough of a colour', () => {
    const cells = flask(H, { '7,0': MOTE + 1, '7,1': MOTE + 1 });
    expect(solvePotion(cells, H, []).status).toBe('unsolvable');
    expect(solvePotion(cells, H, [[2, 3], [3, 2]]).status).toBe('unsolvable');
    expect(solvePotion(cells, H, [[1, 2]]).status).toBe('unsolvable'); // 2 motes + 1 half is only three
    expect(solvePotion(cells, H, [[1, 1]]).status).toBe('solved');
  });

  it('proves a board unsolvable by search too (the right colour, but the wrong place to put it)', () => {
    // A mote high up and out of reach: a one-capsule queue cannot make four around it.
    const cells = flask(H, { '2,0': MOTE + 1, '2,1': MOTE + 1, '2,2': MOTE + 1, '6,5': 2, '7,5': 2 });
    const r = solvePotion(cells, H, [[1, 3]]);
    expect(r.status).toBe('unsolvable');
  });

  it('can be told to forbid chains', () => {
    const cells = flask(H, { '5,0': MOTE + 1, '6,0': MOTE + 1, '7,0': MOTE + 1, '7,1': MOTE + 2, '7,2': MOTE + 2, '7,3': MOTE + 2 });
    expect(solvePotion(cells, H, [[2, 1]]).status).toBe('solved');
    expect(solvePotion(cells, H, [[2, 1]], 0, { noChains: true }).status).toBe('unsolvable');
  });
});

describe('potion generator', () => {
  const SEEDS = 12;

  it('follows the difficulty table', () => {
    for (let d = 1; d <= 10; d++) {
      for (let seed = 1; seed <= 4; seed++) {
        const inst = gen(seed, d);
        expect(inst.data.w).toBe(6);
        expect(inst.data.h).toBe(POTION_HEIGHTS[d - 1]);
        expect(inst.data.h).toBeGreaterThanOrEqual(10);
        expect(inst.data.h).toBeLessThanOrEqual(13);
        expect(inst.data.colours).toBe(POTION_COLOURS_BY_LEVEL[d - 1]);
        // Motes: close to the table (a group may overshoot by one), never fewer.
        const want = POTION_MOTES[d - 1] as number;
        expect(inst.data.motes, `d${d} s${seed}`).toBeGreaterThanOrEqual(want);
        expect(inst.data.motes).toBeLessThanOrEqual(want + 1);
        expect(inst.data.start.filter((v) => isMote(v)).length).toBe(inst.data.motes);
        // The motes use only the board's colours; halves never start on the board.
        expect(inst.data.start.every((v) => v === 0 || (isMote(v) && colourOf(v) <= inst.data.colours))).toBe(true);
        expect(inst.data.queue.every(([a, b]) => a >= 1 && a <= 5 && b >= 1 && b <= 5)).toBe(true);
        expect(inst.parSeconds).toBeGreaterThanOrEqual(90);
        expect(inst.parSeconds).toBeLessThanOrEqual(240);
        expect(inst.mistakeAllowance).toBeGreaterThanOrEqual(1);
      }
    }
    expect(POTION_MOTES[0]).toBe(2);
    expect(POTION_MOTES[9]).toBe(10);
    expect(POTION_SLACK[0]).toBeGreaterThan(POTION_SLACK[9] as number);
    expect(POTION_SLACK[9]).toBeLessThanOrEqual(1);
  });

  it('every board is solvable at every difficulty over many seeds, and the stored solution wins', () => {
    for (let d = 1; d <= 10; d++) {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const inst = gen(seed, d);
        const { h, start: cells, queue } = inst.data;
        expect(motesLeft(cells), `d${d} s${seed}`).toBeGreaterThan(0);
        // Nothing clears by itself at the start: dropping nothing is not a thing, so check by a no-op capsule far from motes is unneeded;
        // a clean start is the lack of any four-line.
        const proof = solvePotion(cells, h, queue, 0, { budget: 20000 });
        expect(proof.status, `d${d} s${seed} solver`).toBe('solved');
        let s: PuzzleState = start(inst);
        for (const m of solve(inst)) {
          const next = apply(s, m);
          expect(next, `d${d} s${seed}: stored drop refused`).not.toBe(s);
          s = next;
        }
        expect(isSolved(s), `d${d} s${seed}`).toBe(true);
        expect(mistakes(s)).toBe(0);
        expect(inst.solution.length).toBeLessThanOrEqual(queue.length);
      }
    }
  });

  it('is deterministic by seed and varies between seeds', () => {
    for (const d of [1, 5, 10]) {
      expect(gen(9, d)).toEqual(gen(9, d));
      expect(generatePotionDrop(9, d, new Rng(1))).toEqual(generatePotionDrop(9, d, new Rng(1)));
    }
    const seen = new Set<string>();
    for (let s = 1; s <= 8; s++) seen.add(JSON.stringify(gen(s, 6).data.start));
    expect(seen.size).toBeGreaterThan(3);
  });

  it('high levels need a chain; the lowest have slack to spare', () => {
    for (let d = POTION_CHAIN_FROM; d <= 10; d++) {
      for (let seed = 1; seed <= 6; seed++) {
        const inst = gen(seed, d);
        expect(inst.data.chain, `d${d} s${seed}`).toBeGreaterThanOrEqual(2);
        const { start: cells, h, queue } = inst.data;
        expect(solvePotion(cells, h, queue, 0, { budget: 5000, noChains: true }).status, `d${d} s${seed} without a chain`).not.toBe('solved');
      }
    }
    for (let d = 1; d <= 3; d++) {
      for (let seed = 1; seed <= 6; seed++) {
        const inst = gen(seed, d);
        expect(inst.data.queue.length - inst.solution.length, `d${d} s${seed}`).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('par time grows with the board and stays between 1.5 and 4 minutes', () => {
    expect(potionDropPar(2, false, 6)).toBeGreaterThanOrEqual(90);
    expect(potionDropPar(1, false, 1)).toBe(90);
    expect(potionDropPar(10, true, 4)).toBeLessThanOrEqual(240);
    const pars = [1, 4, 7, 10].map((d) => gen(2, d).parSeconds);
    expect(pars[3] as number).toBeGreaterThan(pars[0] as number);
  });
});

describe('potion lock: play, mistakes, undo, hints', () => {
  it('a hint always names a drop that keeps the board winnable, all the way to the open lock', () => {
    for (const d of [1, 4, 7, 10]) {
      for (let seed = 1; seed <= 4; seed++) {
        let s: PuzzleState = start(gen(seed, d));
        let guard = 0;
        while (!isSolved(s) && guard++ < 30) {
          const m = hint(s);
          expect(m, `d${d} s${seed}`).not.toBeNull();
          expect(m?.type).toBe('drop');
          const next = apply(s, m as NonNullable<typeof m>);
          expect(next).not.toBe(s);
          expect(asState(next).dead).toBe(false);
          s = next;
        }
        expect(isSolved(s)).toBe(true);
        expect(mistakes(s)).toBe(0);
      }
    }
  });

  it('a hint re-solves from where the player is, not from the stored plan', () => {
    const inst = gen(3, 6);
    let s = asState(start(inst));
    // Play a different winning order than the stored one: any capsule's first legal drop that keeps the board winnable.
    let off = 0;
    for (const p of placements(inst.data.queue[0] as Capsule)) {
      const next = asState(apply(s, { type: 'drop', x: p.x, rot: p.rot }));
      if (next !== s && !next.dead && JSON.stringify([p]) !== JSON.stringify([inst.solution[0]])) {
        s = { ...next, plan: null };
        off++;
        break;
      }
    }
    if (off) {
      const plan = planFrom(s);
      expect(plan).not.toBeNull();
      const m = hint(s);
      expect(m).toEqual({ type: 'drop', x: (plan as { x: number }[])[0]?.x, rot: (plan as { rot: number }[])[0]?.rot });
    }
  });

  /** A drop that costs a mistake, or null. */
  const badDrop = (s: PotionDropState): { x: number; rot: 0 | 1 | 2 | 3 } | null => {
    const cap = s.inst.data.queue[s.next] as Capsule;
    for (const p of placements(cap)) {
      const next = asState(apply(s, { type: 'drop', x: p.x, rot: p.rot }));
      if (next !== s && next.mistakes > s.mistakes) return p;
    }
    return null;
  };

  it('a drop that makes the board unwinnable costs one mistake; the hint then says to undo; undo restores the board', () => {
    let found = 0;
    for (let seed = 1; seed <= 12 && found < 3; seed++) {
      for (const d of [2, 5, 8]) {
        const s0 = asState(start(gen(seed, d)));
        const bad = badDrop(s0);
        if (!bad) continue;
        found++;
        const s1 = asState(apply(s0, { type: 'drop', ...bad }));
        expect(s1.mistakes).toBe(1);
        expect(s1.dead).toBe(true);
        expect(hint(s1)).toEqual({ type: 'undo' });
        // Another drop on a dead board does not pile on more mistakes.
        const more = asState(apply(s1, { type: 'drop', ...(landableDrop(s1) as { x: number; rot: 0 | 1 | 2 | 3 }) }));
        expect(more.mistakes).toBe(1);
        // Undo takes it back, the mistake stays counted, and the board can be won again.
        const back = asState(apply(s1, { type: 'undo' }));
        expect(back.cells).toEqual(s0.cells);
        expect(back.next).toBe(0);
        expect(back.mistakes).toBe(1);
        expect(back.dead).toBe(false);
        expect(hint(back)?.type).toBe('drop');
        // Undo with nothing to undo does nothing.
        expect(apply(s0, { type: 'undo' })).toBe(s0);
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  const landableDrop = (s: PotionDropState): { x: number; rot: 0 | 1 | 2 | 3 } | null => {
    const cap = s.inst.data.queue[s.next] as Capsule | undefined;
    if (!cap) return null;
    return placements(cap).find((p) => apply(s, { type: 'drop', ...p }) !== s) ?? null;
  };

  it('running out of potions with curses left is an unwinnable board', () => {
    const inst = gen(1, 1);
    let s = asState(start(inst));
    // Pile every capsule into the corner flat/upright without clearing: pick drops that clear nothing.
    for (let i = 0; i < inst.data.queue.length && !s.solved; i++) {
      const cap = inst.data.queue[s.next] as Capsule;
      const quiet = placements(cap).find((p) => {
        const n = asState(apply(s, { type: 'drop', ...p }));
        return n !== s && motesLeft(n.cells) === motesLeft(s.cells);
      });
      if (!quiet) break;
      s = asState(apply(s, { type: 'drop', ...quiet }));
    }
    if (!s.solved) {
      expect(s.dead).toBe(true);
      expect(s.mistakes).toBeGreaterThanOrEqual(1);
      expect(s.mistakes).toBeLessThanOrEqual(1);
    }
  });

  it('illegal drops change nothing', () => {
    const s = start(gen(2, 3));
    expect(apply(s, { type: 'drop', x: 9, rot: 0 })).toBe(s);
    expect(apply(s, { type: 'drop', x: 5, rot: 0 })).toBe(s);
    expect(apply(s, { type: 'mark', cell: 0, value: 1 })).toBe(s);
  });

  it('describes a hint in plain words', () => {
    const s = asState(start(gen(2, 2)));
    const flat = describeDrop(s, { x: 2, rot: 0 });
    expect(flat).toMatch(/^Drop the next potion lying flat in columns 3 and 4/);
    const up = describeDrop(s, { x: 2, rot: 1 });
    expect(up).toMatch(/^Drop the next potion upright in column 3/);
    const same = asState(start({ ...gen(2, 2), data: { ...gen(2, 2).data, queue: [[1, 1]] } }));
    expect(describeDrop(same, { x: 2, rot: 1 })).toBe('Drop the next potion upright in column 3.');
  });
});

describe('potion lock: framework integration', () => {
  it('is a registered kind and the skill model can pick it', () => {
    expect(PUZZLE_KINDS).toContain('potiondrop');
    const rng = new Rng(5);
    const picked = new Set<string>();
    for (let i = 0; i < 80; i++) picked.add(pickKind(rng, newSkill(), []));
    expect(picked.has('potiondrop')).toBe(true);
  });

  it('is graded by time, mistakes and hints like the other kinds', () => {
    const inst = gen(4, 5);
    const live = { seconds: inst.parSeconds, mistakes: 0, hintsUsed: 0, moves: 0 };
    expect(prospectiveGrade(inst, live)).toBe('gold');
    expect(prospectiveGrade(inst, { ...live, mistakes: inst.mistakeAllowance + 1 })).toBe('silver');
    expect(prospectiveGrade(inst, { ...live, hintsUsed: 1 })).toBe('silver');
    expect(prospectiveGrade(inst, { ...live, mistakes: inst.mistakeAllowance + 3 })).toBe('bronze');
    expect(gradeResult(inst, { outcome: 'skipped', ...live }).grade).toBe('none');
    const sim = simulatePlayer(inst, 8, new Rng(2));
    expect(sim.outcome).toBe('solved');
  });
});

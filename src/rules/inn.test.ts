import { describe, expect, it } from 'vitest';
import { PUZZLE_KINDS } from '../puzzles/types';
import { generatePuzzle } from '../puzzles/engine';
import { newSkill, updateSkill } from '../puzzles/skill';
import { CHESS_SETS } from '../puzzles/chess/sets';
import { INN_GAMES, INN_STEP_MAX, innModel, levelOf, pictureLevel, planGame, playLevel, stepOffset, themeForSet } from './inn';
import type { PuzzleResult } from '../core/types';

const gold: PuzzleResult = { outcome: 'solved', grade: 'gold', seconds: 20, mistakes: 0, hintsUsed: 0, moves: 0, paceGrade: 'gold', pace: 0.5 };

describe('the inn board', () => {
  it('lists the seven chest puzzles then knights and chess, each with a level 1..10', () => {
    const m = innModel(null);
    expect(m.games.map((g) => g.id)).toEqual([...PUZZLE_KINDS, 'knights', 'chess']);
    for (const g of m.games) {
      expect(g.level).toBeGreaterThanOrEqual(1);
      expect(g.level).toBeLessThanOrEqual(10);
      expect(g.blurb.length).toBeGreaterThan(10);
    }
    expect(m.name).toBeTruthy();
    expect(m.line).toBeTruthy();
  });

  it('shows the rating of the profile, rounded', () => {
    let s = newSkill();
    for (let i = 0; i < 6; i++) s = updateSkill(s, 'runes', levelOf(s, 'runes'), gold);
    expect(levelOf(s, 'runes')).toBeGreaterThan(levelOf(null, 'runes'));
    expect(innModel(s).games.find((g) => g.id === 'runes')!.level).toBe(levelOf(s, 'runes'));
  });
});

describe('the stepper', () => {
  it('moves one step and clamps at two each way', () => {
    let o = 0;
    for (let i = 0; i < 6; i++) o = stepOffset(o, 1);
    expect(o).toBe(INN_STEP_MAX);
    for (let i = 0; i < 9; i++) o = stepOffset(o, -1);
    expect(o).toBe(-INN_STEP_MAX);
  });

  it('keeps the played level on 1..10', () => {
    expect(playLevel(1, -2)).toBe(1);
    expect(playLevel(10, 2)).toBe(10);
    expect(playLevel(9, 2)).toBe(10);
    expect(playLevel(4, 2)).toBe(6);
    expect(playLevel(4, -2)).toBe(2);
    expect(playLevel(4, 99)).toBe(6);
  });

  it('Picture Lock: colour is the top step, black and white stays under it', () => {
    expect(pictureLevel(3, 'colour')).toBe(8);
    expect(pictureLevel(9, 'bw')).toBe(7);
    expect(pictureLevel(5, 'auto')).toBe(5);
  });
});

describe('planGame', () => {
  it.each(PUZZLE_KINDS)('opens a %s chest puzzle with no rewards', (kind) => {
    const plan = planGame(kind, { level: 4, offset: 0, seed: 11 });
    expect('puzzle' in plan.request).toBe(true);
    if (!('puzzle' in plan.request)) return;
    const req = plan.request.puzzle;
    expect(req.inn).toBe(true);
    expect(req.spec.kind).toBe(kind);
    expect(req.spec.difficulty).toBe(4);
    expect(req.rewards).toEqual({ gold: '', silver: '', bronze: '', skip: '' });
    expect(req.preview).toBeUndefined();
    expect(req.companion).toBeTruthy();
    // The spec really builds.
    expect(generatePuzzle(req.spec).kind).toBe(kind);
  });

  it('is deterministic and the offset moves the level', () => {
    const a = planGame('runes', { level: 5, offset: 2, seed: 3 });
    const b = planGame('runes', { level: 5, offset: 2, seed: 3 });
    expect(a).toEqual(b);
    expect(a.difficulty).toBe(7);
    expect(planGame('runes', { level: 1, offset: -2, seed: 3 }).difficulty).toBe(1);
  });

  it('Picture Lock in colour asks for the colour level', () => {
    const plan = planGame('picturecross', { level: 3, offset: 0, seed: 5, pictures: 'colour' });
    expect(plan.difficulty).toBe(8);
  });

  it('knights and knaves: an inn game with a puzzle of the level and a host', () => {
    const plan = planGame('knights', { level: 5, offset: 0, seed: 9 });
    expect('parley' in plan.request).toBe(true);
    if (!('parley' in plan.request)) return;
    const req = plan.request.parley;
    expect(req.inn).toBe(true);
    expect(req.game).toBeUndefined();
    expect(req.difficulty).toBe(5);
    expect('data' in req && req.data.names.length).toBeGreaterThan(1);
  });

  it('chess: a chosen piece set rides the theme; random picks one', () => {
    for (const set of CHESS_SETS) {
      const plan = planGame('chess', { level: 3, offset: 0, seed: 2, chessSet: set });
      if (!('parley' in plan.request) || plan.request.parley.game !== 'chess') throw new Error('not chess');
      expect(plan.request.parley.inn).toBe(true);
      expect(plan.request.parley.theme).toBe(themeForSet(set));
    }
    const rand = planGame('chess', { level: 3, offset: 0, seed: 2 });
    expect('parley' in rand.request).toBe(true);
  });

  it('every game in the board can be planned', () => {
    for (const g of INN_GAMES) expect(planGame(g.id, { level: 6, offset: 0, seed: 1 }).game).toBe(g.id);
  });
});

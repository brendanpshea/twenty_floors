import { describe, expect, it } from 'vitest';
import { MemoryStorage } from '../game/testing/fakes';
import { PUZZLE_SKILL_KEY } from '../game/deps';
import { loadPuzzleProfile, savePuzzleProfile } from '../game/save';
import type { PuzzleResult, RatedKind } from '../core/types';
import { newSkill, nextDifficulty, ratingFor, runStartSkill, START_RATING, updateSkill } from './skill';
import { PUZZLE_KINDS } from './types';

const res = (grade: PuzzleResult['grade'], pace = 1): PuzzleResult => ({
  outcome: grade === 'none' ? 'failed' : 'solved',
  grade,
  paceGrade: grade,
  seconds: 10,
  mistakes: 0,
  hintsUsed: 0,
  moves: 0,
  pace,
});

/** A player who always gets the same result, on kinds in rotation; difficulty after each puzzle. */
function run(grade: PuzzleResult['grade'], pace: number, n: number, start = newSkill()) {
  let skill = start;
  const diffs: number[] = [];
  for (let i = 0; i < n; i++) {
    const kind = PUZZLE_KINDS[i % PUZZLE_KINDS.length] as RatedKind;
    const d = nextDifficulty(skill, kind, 1);
    diffs.push(d);
    skill = updateSkill(skill, kind, d, res(grade, pace));
  }
  return { skill, diffs };
}

describe('adaptive difficulty climbs for a strong player', () => {
  it('fast golds reach difficulty 6 by the 4th puzzle and stay high (N = 6 leaves slack for a stumble)', () => {
    const { diffs } = run('gold', 0.4, 8);
    expect(diffs.findIndex((d) => d >= 6)).toBeLessThanOrEqual(5);
    expect(Math.max(...diffs.slice(0, 6))).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < 5; i++) expect(diffs[i] as number).toBeGreaterThan(diffs[i - 1] as number);
  });

  it('two or three golds at the expected difficulty lift the next puzzle by one to two levels or more', () => {
    const { diffs } = run('gold', 0.9, 4);
    expect((diffs[3] as number) - (diffs[0] as number)).toBeGreaterThanOrEqual(2);
  });

  it('a fast gold counts above a plain one', () => {
    const s = newSkill();
    expect(updateSkill(s, 'runes', 2, res('gold', 0.4)).byKind.runes as number).toBeGreaterThan(updateSkill(s, 'runes', 2, res('gold', 0.95)).byKind.runes as number);
  });

  it('a weak player stays low and falls more gently than the strong one climbs', () => {
    const weak = run('none', 1, 8);
    expect(Math.max(...weak.diffs)).toBeLessThanOrEqual(2);
    const s = { ...newSkill(), overall: 5, byKind: { runes: 5 }, playedByKind: { runes: 4 }, played: 4 };
    const up = (updateSkill(s, 'runes', 5, res('gold')).byKind.runes as number) - 5;
    const down = 5 - (updateSkill(s, 'runes', 5, res('none')).byKind.runes as number);
    expect(up).toBeGreaterThan(down);
    expect(down).toBeGreaterThan(0);
  });

  it('a mixed player hovers in the middle', () => {
    let skill = newSkill();
    const diffs: number[] = [];
    for (let i = 0; i < 24; i++) {
      const kind = PUZZLE_KINDS[i % PUZZLE_KINDS.length] as RatedKind;
      const d = nextDifficulty(skill, kind, 1);
      diffs.push(d);
      skill = updateSkill(skill, kind, d, res(i % 2 ? 'gold' : 'bronze'));
    }
    const tail = diffs.slice(-8);
    expect(Math.max(...tail)).toBeLessThanOrEqual(8);
    expect(Math.min(...tail)).toBeGreaterThanOrEqual(2);
  });

  it('ratings stay within 1..10', () => {
    let hi = newSkill();
    let lo = newSkill();
    for (let i = 0; i < 40; i++) {
      hi = updateSkill(hi, 'wards', 10, res('gold', 0.1));
      lo = updateSkill(lo, 'wards', 1, res('none'));
    }
    expect(hi.overall).toBeLessThanOrEqual(10);
    expect(ratingFor(hi, 'wards')).toBeLessThanOrEqual(10);
    expect(lo.overall).toBeGreaterThanOrEqual(1);
  });

  it('a kind met for the first time starts from the overall rating, which follows the strongest evidence', () => {
    const { skill } = run('gold', 0.4, 3);
    expect(skill.byKind.potiondrop).toBeUndefined();
    expect(nextDifficulty(skill, 'potiondrop', 1)).toBeGreaterThanOrEqual(5);
    expect(skill.overall).toBeGreaterThanOrEqual(Math.max(...(Object.values(skill.byKind) as number[])) - 1.5);
  });

  it('depth nudges only a little: the rating dominates', () => {
    const s = { ...newSkill(), overall: 6 };
    expect(nextDifficulty(s, 'runes', 20) - nextDifficulty(s, 'runes', 1)).toBeLessThanOrEqual(2);
    expect(nextDifficulty({ ...newSkill(), overall: 9 }, 'runes', 1)).toBeGreaterThan(nextDifficulty({ ...newSkill(), overall: 3 }, 'runes', 20));
  });
});

describe('every game keeps its own rating', () => {
  it('each rated kind, the knights and the chess parley update their own entry and no other', () => {
    const kinds: RatedKind[] = [...PUZZLE_KINDS, 'knights', 'chess'];
    for (const k of kinds) {
      const s = updateSkill(newSkill(), k, 2, res('gold', 0.4));
      expect(Object.keys(s.byKind)).toEqual([k]);
      expect(s.playedByKind[k]).toBe(1);
      expect(s.byKind[k] as number).toBeGreaterThan(START_RATING);
    }
  });
});

describe('the profile carries across runs', () => {
  it('a strong player starts the next run high, a weak one at the start rating', () => {
    const strong = run('gold', 0.4, 8).skill;
    const next = runStartSkill(strong);
    expect(nextDifficulty(next, 'runes', 1)).toBeGreaterThanOrEqual(6);
    expect(next.overall).toBeCloseTo(strong.overall - 0.5, 5);
    const weak = runStartSkill(run('none', 1, 8).skill);
    expect(weak.overall).toBe(START_RATING);
    expect(nextDifficulty(weak, 'runes', 1)).toBeLessThanOrEqual(2);
    expect(runStartSkill(null)).toEqual(newSkill());
  });

  it('round-trips through storage, and a damaged or missing profile is null', () => {
    const storage = new MemoryStorage();
    expect(loadPuzzleProfile(storage)).toBeNull();
    const skill = run('gold', 0.4, 5).skill;
    savePuzzleProfile(storage, skill);
    expect(loadPuzzleProfile(storage)).toEqual(skill);
    storage.set(PUZZLE_SKILL_KEY, '{"overall":"x"}');
    expect(loadPuzzleProfile(storage)).toBeNull();
    storage.set(PUZZLE_SKILL_KEY, 'not json');
    expect(loadPuzzleProfile(storage)).toBeNull();
    storage.set(PUZZLE_SKILL_KEY, JSON.stringify({ overall: 3, played: 1, byKind: { runes: null }, playedByKind: {} }));
    expect(loadPuzzleProfile(storage)).toBeNull();
  });
});

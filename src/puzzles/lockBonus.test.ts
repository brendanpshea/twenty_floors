import { describe, expect, it } from 'vitest';
import { generatePuzzle } from './engine';
import { gradeResult, timeThresholds, withLockBonus } from './grading';
import type { RawResult } from './types';

describe('lock bonus (Int)', () => {
  const runes = generatePuzzle({ kind: 'runes', seed: 1, difficulty: 3 });
  const tumblers = generatePuzzle({ kind: 'tumblers', seed: 1, difficulty: 3 });
  const par = runes.parSeconds;
  const base: RawResult = { outcome: 'solved', seconds: 10, mistakes: 0, hintsUsed: 0, moves: 0 };

  it('stretches the gold and silver windows by the multiplier, not the pace grade', () => {
    const inst = withLockBonus(runes, { timeMult: 1.3, extraAttempts: 1 });
    expect(timeThresholds(inst)).toEqual({ gold: par * 2 * 1.3, silver: par * 4 * 1.3 });
    expect(gradeResult(inst, { ...base, seconds: par * 2.6 }).grade).toBe('gold');
    expect(gradeResult(runes, { ...base, seconds: par * 2.6 }).grade).toBe('silver');
    expect(gradeResult(inst, { ...base, seconds: par * 2.6 }).paceGrade).toBe('bronze');
    expect(gradeResult(inst, { ...base, seconds: par }).paceGrade).toBe('gold');
  });

  it('allows extra mistakes for gold and silver, and extra guesses on tumblers', () => {
    const inst = withLockBonus(runes, { timeMult: 1, extraAttempts: 2 });
    const ok = runes.mistakeAllowance + 2;
    expect(gradeResult(inst, { ...base, mistakes: ok }).grade).toBe('gold');
    expect(gradeResult(runes, { ...base, mistakes: ok }).grade).toBe('silver');
    const t = withLockBonus(tumblers, { timeMult: 1, extraAttempts: 2 });
    if (t.kind !== 'tumblers' || tumblers.kind !== 'tumblers') throw new Error('kind');
    expect(t.data.maxGuesses).toBe(tumblers.data.maxGuesses + 2);
  });

  it('is the same instance when there is no bonus (negative Int costs nothing)', () => {
    expect(withLockBonus(runes, { timeMult: 1, extraAttempts: 0 })).toBe(runes);
  });
});

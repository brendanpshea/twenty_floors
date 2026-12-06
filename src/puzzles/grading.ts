import type { Grade, PuzzleInstance, PuzzleResult, RawResult } from './types';

/**
 * Grade a finished (or abandoned) puzzle. The timer never ends a puzzle; it only moves the grade.
 *
 * gold:   solved within GRADE_TIME.gold x par time, at most the kind's mistake allowance, no hints, within par moves.
 * silver: solved within GRADE_TIME.silver x par time, at most one hint, at most allowance + 2 mistakes, within 1.5x par moves.
 * bronze: solved at all.
 * none:   skipped or failed.
 */
/**
 * How many times the par time (`parSeconds`, what a good player needs) each grade allows. Doubled from 1 and 2 on the
 * owner's request (27 November 2026): the locks are a break between fights, not a race. `parSeconds` itself is unchanged,
 * so the puzzle generators and the player-skill model keep their meaning.
 */
export const GRADE_TIME = { gold: 2, silver: 4 };

/** The time the grade sees: the clock plus what hints cost (Strongbox Stuck? presses). */
export const gradedSeconds = (raw: { seconds: number; penaltySeconds?: number }): number => raw.seconds + (raw.penaltySeconds ?? 0);

export function gradeResult(inst: PuzzleInstance, raw: RawResult): PuzzleResult {
  return { ...raw, grade: gradeFor(inst, raw), paceGrade: gradeFor(inst, raw, true), ...(inst.parSeconds > 0 ? { pace: gradedSeconds(raw) / inst.parSeconds } : {}) };
}

/** The pace the player-skill model measures against: par for gold, twice par for silver (unchanged by GRADE_TIME). */
const PACE = { gold: 1, silver: 2 };

/**
 * Give a lock the hero's Intelligence bonus (src/rules/perks.ts lockBonus): the gold and silver windows stretch by
 * `timeMult`, gold and silver tolerate `extraAttempts` more mistakes, and a lock with a hard limit on tries (tumblers)
 * allows that many more. Same instance otherwise (same solution, same par), so the skill model is unaffected.
 */
export function withLockBonus(inst: PuzzleInstance, bonus: { timeMult: number; extraAttempts: number }): PuzzleInstance {
  if (bonus.timeMult <= 1 && bonus.extraAttempts <= 0) return inst;
  const next = { ...inst, lockBonus: { timeMult: Math.max(1, bonus.timeMult), extraAttempts: Math.max(0, bonus.extraAttempts) } } as PuzzleInstance;
  if (next.kind === 'tumblers') next.data = { ...next.data, maxGuesses: next.data.maxGuesses + next.lockBonus!.extraAttempts };
  return next;
}

function gradeFor(inst: PuzzleInstance, raw: RawResult, pace = false): Grade {
  if (raw.outcome !== 'solved') return 'none';
  const base = pace ? PACE : GRADE_TIME;
  const mult = pace ? 1 : (inst.lockBonus?.timeMult ?? 1);
  const time = { gold: base.gold * mult, silver: base.silver * mult };
  const extra = pace ? 0 : (inst.lockBonus?.extraAttempts ?? 0);

  const seconds = gradedSeconds(raw);
  const parMoves = inst.parMoves;
  const goldMoves = parMoves === undefined || raw.moves <= parMoves;
  const silverMoves = parMoves === undefined || raw.moves <= Math.ceil(parMoves * 1.5);
  if (seconds <= inst.parSeconds * time.gold && raw.mistakes <= inst.mistakeAllowance + extra && raw.hintsUsed === 0 && goldMoves) {
    return 'gold';
  }
  if (
    seconds <= inst.parSeconds * time.silver &&
    raw.hintsUsed <= 1 &&
    raw.mistakes <= inst.mistakeAllowance + extra + 2 &&
    silverMoves
  ) {
    return 'silver';
  }
  return 'bronze';
}

/** The best grade still reachable, given what has happened so far (for the live "prospective grade" display). */
export function prospectiveGrade(
  inst: PuzzleInstance,
  live: { seconds: number; mistakes: number; hintsUsed: number; moves: number; penaltySeconds?: number },
): Grade {
  return gradeFor(inst, { outcome: 'solved', ...live });
}

/** Seconds at which the prospective grade drops (see GRADE_TIME). */
export function timeThresholds(inst: PuzzleInstance): { gold: number; silver: number } {
  const mult = inst.lockBonus?.timeMult ?? 1;
  return { gold: inst.parSeconds * GRADE_TIME.gold * mult, silver: inst.parSeconds * GRADE_TIME.silver * mult };
}

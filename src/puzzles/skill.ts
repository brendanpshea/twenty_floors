import type { Rng } from '../core/rng';
import { PUZZLE_KINDS } from './types';
import type { Grade, PlayerSkill, PuzzleKind, PuzzleResult } from './types';
import type { RatedKind } from '../core/types';

/** New players start gentle. */
export const START_RATING = 2;
const MIN_RATING = 1;
const MAX_RATING = 10;

export function newSkill(): PlayerSkill {
  return { overall: START_RATING, byKind: {}, played: 0, playedByKind: {} };
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/**
 * The rating used for a kind: the overall one before the kind is met, then its own, which takes over from the overall
 * rating as games accumulate (full trust after four games), so a kind met once is not left far behind the
 * player's general level.
 */
export function ratingFor(skill: PlayerSkill, kind: RatedKind): number {
  const own = skill.byKind[kind];
  if (own === undefined) return skill.overall;
  const trust = Math.min(1, (skill.playedByKind[kind] ?? 0) / 4);
  return own * trust + skill.overall * (1 - trust);
}

/** Kinds the player has met at least once (for first-time explainers). */
export function seenKinds(skill: PlayerSkill): PuzzleKind[] {
  return PUZZLE_KINDS.filter((k) => (skill.playedByKind[k] ?? 0) > 0);
}

/**
 * Difficulty 1..10 from the player's rating for this kind, nudged up by up to
 * ~1.5 levels from depth 1 to depth 20 so deeper chests are a little harder.
 */
export function nextDifficulty(skill: PlayerSkill, kind: RatedKind, depth: number): number {
  const d = Math.max(1, Math.min(20, depth));
  const nudge = (1.5 * (d - 1)) / 19;
  return clamp(Math.round(ratingFor(skill, kind) + nudge), 1, 10);
}

const SCORE: Record<Grade, number> = { gold: 1, silver: 0.65, bronze: 0.3, none: 0 };

/** A gold solved in under this share of the par time counts a little above a plain gold. */
const FAST_PACE = 0.6;
const FAST_GOLD_SCORE = 1.2;

function expected(rating: number, difficulty: number): number {
  return 1 / (1 + Math.exp(-(rating - difficulty) * 0.7));
}

/**
 * Elo-like update. Climbing is quicker than falling: while a kind is new its K is large and a win counts for more than a
 * loss of the same size (falls move 0.7 as far), so two or three fast golds at the expected difficulty lift the next puzzle
 * by one to two levels, and a strong player reaches difficulty 6 within a handful of chests. K shrinks as games accumulate.
 *
 * A kind's first result starts from the overall rating (ratingFor). The overall rating follows every game, and is also
 * pulled halfway to the best kind rating, so strong evidence in one kind raises the first puzzle of a kind not yet met.
 */
export function updateSkill(skill: PlayerSkill, kind: RatedKind, difficulty: number, result: PuzzleResult): PlayerSkill {
  const playedKind = skill.playedByKind[kind] ?? 0;
  // Measured at the original pace, so easier reward thresholds do not make the model think the player is stronger.
  const pace = result.paceGrade ?? result.grade;
  const score = pace === 'gold' && result.pace !== undefined && result.pace <= FAST_PACE ? FAST_GOLD_SCORE : SCORE[pace];
  const kindRating = ratingFor(skill, kind);
  const kKind = Math.max(0.9, 2.1 - 0.4 * playedKind);
  const kAll = Math.max(0.8, 1.9 - 0.15 * skill.played);
  const step = (rating: number, k: number): number => {
    const delta = score - expected(rating, difficulty);
    return clamp(rating + (delta > 0 ? k : k * 0.7) * delta, MIN_RATING, MAX_RATING);
  };
  const nextKind = step(kindRating, kKind);
  const byKind = { ...skill.byKind, [kind]: nextKind };
  let nextAll = step(skill.overall, kAll);
  const best = Math.max(...Object.values(byKind).filter((v): v is number => typeof v === 'number'));
  if (best > nextAll) nextAll = (nextAll + best) / 2;
  return {
    overall: clamp(nextAll, MIN_RATING, MAX_RATING),
    byKind,
    played: skill.played + 1,
    playedByKind: { ...skill.playedByKind, [kind]: playedKind + 1 },
  };
}

/** How far a stored rating slips between runs (rust), and how many games' worth of K a new run keeps (so it can still move fast). */
const RUST = 0.5;
const KEEP_PLAYED_KIND = 2;
const KEEP_PLAYED = 4;

/**
 * The rating a new run starts from: the stored profile minus a small rust margin, never below the starting rating, with
 * the game counts capped so the first results of the run still move it quickly. No profile: a new player's rating.
 */
export function runStartSkill(profile: PlayerSkill | null): PlayerSkill {
  if (!profile) return newSkill();
  const down = (v: number): number => clamp(Math.max(START_RATING, v - RUST), MIN_RATING, MAX_RATING);
  const byKind: PlayerSkill['byKind'] = {};
  const playedByKind: PlayerSkill['playedByKind'] = {};
  for (const [k, v] of Object.entries(profile.byKind)) {
    if (typeof v === 'number') byKind[k as RatedKind] = down(v);
  }
  for (const [k, v] of Object.entries(profile.playedByKind)) {
    if (typeof v === 'number') playedByKind[k as RatedKind] = Math.min(KEEP_PLAYED_KIND, v);
  }
  return { overall: down(profile.overall), byKind, played: Math.min(KEEP_PLAYED, profile.played), playedByKind };
}

/** Whether a parsed value is a usable rating record (finite numbers); a damaged one is rejected. */
export function validSkill(v: unknown): v is PlayerSkill {
  const rec = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
  if (!rec(v) || !Number.isFinite(v['overall']) || !Number.isFinite(v['played']) || !rec(v['byKind']) || !rec(v['playedByKind'])) return false;
  const ok = (m: Record<string, unknown>): boolean => Object.values(m).every((n) => typeof n === 'number' && Number.isFinite(n));
  return ok(v['byKind'] as Record<string, unknown>) && ok(v['playedByKind'] as Record<string, unknown>);
}

/** Variety: never repeat the last kind; favour kinds the player has met least. */
export function pickKind(
  rng: Rng,
  skill: PlayerSkill,
  recentKinds: readonly PuzzleKind[],
  kinds: readonly PuzzleKind[] = PUZZLE_KINDS,
): PuzzleKind {
  const last = recentKinds[recentKinds.length - 1];
  const prev = recentKinds[recentKinds.length - 2];
  let pool = kinds.filter((k) => k !== last);
  if (pool.length === 0) pool = kinds.slice();
  const weights = pool.map((k) => {
    let w = 1 / (1 + (skill.playedByKind[k] ?? 0)) + 0.25;
    if (k === prev) w *= 0.6;
    return w;
  });
  return rng.weighted(pool, weights);
}

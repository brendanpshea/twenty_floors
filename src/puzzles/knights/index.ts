/**
 * Knights and knaves for the parley (HOUSE RULE, docs/DESIGN.md "Parley"). The logic, the wrong-answer explanations and the puzzle pack
 * come from the owner's puzzle repo (see ./logic.ts, ./explain.ts, ./pack.ts); this file picks a puzzle for the player's 1..10 rating
 * and dresses it for the dungeon: the islanders are the sub-boss and its guards under made-up names, the sentences are written again
 * from the claim trees with those names, and the "is there gold?" questions are about the dungeon.
 */
import { Rng, hashSeed } from '../../core/rng';
import { PACK, type KnightsType, type PackRow } from './pack';
import { renderTexts, solve, type Answer, type Fact, type KnightsData, type Statement } from './logic';

export { UNKNOWN, ROLES, worlds, solve, analyse, type Answer, type KnightsData, type Statement } from './logic';
export { explainWrong, nextHint, rowReason, look } from './explain';

/** The island questions, re-skinned for the dungeon (the pack's gold, well, bridge and dragon are not used). */
export const FACTS: Record<string, Fact> = {
  chest: { label: 'Key in the iron chest', yes: 'the key is in the iron chest', no: 'the key is not in the iron chest', ask: 'Is the key in the iron chest?' },
  ward: { label: 'Stair door warded', yes: 'the stair door is warded', no: 'the stair door is not warded', ask: 'Is the stair door warded?' },
  hall: { label: 'Lower hall trapped', yes: 'the lower hall is trapped', no: 'the lower hall is not trapped', ask: 'Is the lower hall trapped?' },
  sleeper: { label: 'Sleeper in the cellar', yes: 'something sleeps in the cellar', no: 'nothing sleeps in the cellar', ask: 'Does something sleep in the cellar?' },
};

/** The pack's own rating (Elo-like, 470 to 2400) that a 1..10 game rating asks for. */
export function targetElo(difficulty: number): number {
  return 450 + (Math.max(1, Math.min(10, difficulty)) - 1) * 215;
}

/** The game rating (1..10) of a pack rating: the inverse of targetElo. */
export function levelOf(elo: number): number {
  return Math.max(1, Math.min(10, 1 + (elo - 450) / 215));
}

export interface KnightsPuzzle {
  type: KnightsType;
  /** The pack rating of the puzzle chosen. */
  elo: number;
  data: KnightsData;
  /** Which islander is the sub-boss. */
  bossIndex: number;
  /** The true answer per islander, then per island question. */
  answer: Answer[];
}

/** How many islanders the pack's puzzles have at most. */
export const MAX_ISLANDERS = Math.max(...PACK.map((p) => p.n));

/**
 * The puzzle for a seed and a 1..10 difficulty: the pack puzzle nearest the rating asked for (a little jitter, so the same rating does not
 * always give the same few puzzles). `bossName` is the sub-boss; `others` are names for the rest of the islanders in order (at least
 * MAX_ISLANDERS - 1 of them). Deterministic.
 */
export function makeKnights(seed: number, difficulty: number, bossName: string, others: readonly string[], pack: readonly PackRow[] = PACK): KnightsPuzzle {
  const rng = new Rng(hashSeed(seed, `knights:${difficulty}`));
  const want = targetElo(difficulty);
  const scored = pack.map((row, i) => ({ row, i, score: Math.abs(row.r - want) + rng.next() * 140 })).sort((a, b) => a.score - b.score || a.i - b.i);
  const row = (scored[0] as { row: PackRow }).row;
  const bossIndex = rng.int(0, row.n - 1);
  const names: string[] = [];
  let next = 0;
  for (let i = 0; i < row.n; i++) names.push(i === bossIndex ? bossName : (others[next++] as string));
  return dress(row, names, bossIndex);
}

/** A pack row with the given islander names, its sentences written from the claim trees. */
export function dress(row: PackRow, names: string[], bossIndex: number): KnightsPuzzle {
  const facts = row.f?.map((k) => FACTS[k] as Fact);
  const setup = { ...(row.roles ? { roles: row.roles } : {}), ...(row.distinct ? { distinct: true } : {}), ...(facts ? { facts } : {}) };
  const raw: Statement[] = row.st.map((s) => ({ by: s.by, ...(s.says ? { says: s.says } : {}), ...(s.ask ? { ask: s.ask } : {}), text: '' }));
  const data: KnightsData = { names, statements: renderTexts(names, raw, setup), ...setup };
  const answer = solve(names.length, data.statements, data) as Answer[];
  return { type: row.t, elo: row.r, data, bossIndex, answer };
}

/** A short line that says what the puzzle is about, for the card. */
export function promptFor(p: KnightsPuzzle): string {
  if (p.data.roles?.includes('spy')) return 'One is a knight, one a knave and one a spy, who may lie or tell the truth. Who is who?';
  const facts = p.data.facts;
  if (facts && facts.length > 0) return 'Knights always tell the truth. Knaves always lie. What is each one, and what of the dungeon?';
  if (p.type === 'meta') return 'Knights always tell the truth. Knaves always lie. You are not told what the visitor heard. What is each one?';
  return 'Knights always tell the truth. Knaves always lie. What is each one?';
}

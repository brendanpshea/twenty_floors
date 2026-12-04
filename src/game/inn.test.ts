import { describe, expect, it } from 'vitest';
import type { GameUi, InnAfter, InnChoice, InnModel, InnResultView, ParleyRequest, ParleyResult, PuzzleRequest, PuzzleResult } from '../core/types';
import { MemoryStorage } from './testing/fakes';
import { loadPuzzleProfile, savePuzzleProfile } from './save';
import { newSkill, ratingFor } from '../puzzles/skill';
import { levelOf } from '../rules/inn';
import { PUZZLE_KINDS } from '../puzzles/types';
import { playInnGame, visitInn } from './inn';

const solved = (grade: PuzzleResult['grade'] = 'gold'): PuzzleResult => ({ outcome: 'solved', grade, seconds: 30, mistakes: 0, hintsUsed: 0, moves: 0, paceGrade: grade, pace: 0.5 });

interface Script {
  choices: InnChoice[];
  after?: InnAfter[];
  puzzle?: PuzzleResult[];
  parley?: ParleyResult[];
}
function setup(script: Script) {
  const storage = new MemoryStorage();
  const boards: InnModel[] = [];
  const results: InnResultView[] = [];
  const puzzles: PuzzleRequest[] = [];
  const parleys: ParleyRequest[] = [];
  const ui = {
    showInn: async (m: InnModel) => {
      boards.push(m);
      return script.choices.shift() ?? ({ action: 'title' } as InnChoice);
    },
    showInnResult: async (v: InnResultView) => {
      results.push(v);
      return script.after?.shift() ?? 'inn';
    },
    playPuzzle: async (r: PuzzleRequest) => {
      puzzles.push(r);
      return script.puzzle?.shift() ?? solved();
    },
    playParley: async (r: ParleyRequest) => {
      parleys.push(r);
      return script.parley?.shift() ?? { solved: true, hintsUsed: 0, seconds: 40, backedOut: false };
    },
  } as unknown as GameUi;
  let seed = 100;
  return { storage, ui, boards, results, puzzles, parleys, deps: { ui, storage, newSeed: () => seed++ } };
}

describe('visiting the inn', () => {
  it.each(PUZZLE_KINDS)('launches %s as a chest puzzle with no rewards, then shows the result', async (kind) => {
    const t = setup({ choices: [{ action: 'play', game: kind, offset: 0 }], after: ['inn'] });
    await visitInn(t.deps);
    expect(t.puzzles).toHaveLength(1);
    expect(t.puzzles[0]!.spec.kind).toBe(kind);
    expect(t.puzzles[0]!.inn).toBe(true);
    expect(t.puzzles[0]!.rewards.gold).toBe('');
    expect(t.results).toHaveLength(1);
    expect(t.results[0]!.won).toBe(true);
    expect(t.boards).toHaveLength(2); // the board, then the board again (the script then goes back to the title)
  });

  it('launches knights and knaves and chess as parley games', async () => {
    const t = setup({ choices: [{ action: 'play', game: 'knights', offset: 0 }, { action: 'play', game: 'chess', offset: 1, chessSet: 'lava' }] });
    await visitInn(t.deps);
    expect(t.parleys).toHaveLength(2);
    expect(t.parleys[0]!.inn).toBe(true);
    expect(t.parleys[0]!.game).toBeUndefined();
    expect(t.parleys[1]!.game).toBe('chess');
    expect(t.parleys[1]!.inn).toBe(true);
    expect(t.puzzles).toHaveLength(0);
  });

  it('Another plays again with the same choice; Back to title ends the visit', async () => {
    const t = setup({ choices: [{ action: 'play', game: 'runes', offset: 0 }], after: ['again', 'again', 'title'] });
    await visitInn(t.deps);
    expect(t.puzzles).toHaveLength(3);
    expect(new Set(t.puzzles.map((p) => p.spec.seed)).size).toBe(3);
    expect(t.boards).toHaveLength(1);
  });

  it('leaving a game early changes nothing and goes back to the board', async () => {
    const t = setup({
      choices: [{ action: 'play', game: 'tumblers', offset: 0 }, { action: 'play', game: 'knights', offset: 0 }],
      puzzle: [{ outcome: 'skipped', grade: 'none', seconds: 3, mistakes: 0, hintsUsed: 0, moves: 0 }],
      parley: [{ solved: false, hintsUsed: 0, seconds: 2, backedOut: true }],
    });
    await visitInn(t.deps);
    expect(t.results).toHaveLength(0);
    expect(t.boards).toHaveLength(3);
    expect(loadPuzzleProfile(t.storage)).toBeNull();
  });

  it('stops when told to', async () => {
    const t = setup({ choices: [{ action: 'play', game: 'runes', offset: 0 }], after: ['again', 'again', 'again', 'again'] });
    let n = 0;
    await visitInn(t.deps, () => n++ > 3);
    expect(t.puzzles.length).toBeLessThan(4);
  });

  it('a UI without an inn returns at once', async () => {
    const t = setup({ choices: [] });
    await visitInn({ ...t.deps, ui: {} as unknown as GameUi });
    expect(t.boards).toHaveLength(0);
  });
});

describe('ratings from inn play', () => {
  it('golds raise the level and persist to the device profile', async () => {
    const t = setup({ choices: [], puzzle: [solved(), solved(), solved(), solved(), solved()] });
    const before = levelOf(null, 'runes');
    let view: InnResultView | null = null;
    for (let i = 0; i < 5; i++) view = await playInnGame(t.deps, { action: 'play', game: 'runes', offset: 0 });
    const saved = loadPuzzleProfile(t.storage);
    expect(saved).not.toBeNull();
    expect(saved!.playedByKind['runes']).toBe(5);
    expect(levelOf(saved, 'runes')).toBeGreaterThan(before);
    expect(view!.levelAfter).toBe(levelOf(saved, 'runes'));
    expect(view!.levelBefore).toBeLessThanOrEqual(view!.levelAfter);
  });

  it('adapts: the next game is played at the new level', async () => {
    const t = setup({ choices: [], puzzle: Array.from({ length: 6 }, () => solved()) });
    for (let i = 0; i < 6; i++) await playInnGame(t.deps, { action: 'play', game: 'wards', offset: 0 });
    const diffs = t.puzzles.map((p) => p.spec.difficulty);
    expect(diffs[5]!).toBeGreaterThan(diffs[0]!);
  });

  it('an easier setting plays below the adaptive level; the result still updates the rating', async () => {
    const t = setup({ choices: [] });
    savePuzzleProfile(t.storage, { ...newSkill(), overall: 6, byKind: { conduits: 6 }, played: 8, playedByKind: { conduits: 8 } });
    const view = await playInnGame(t.deps, { action: 'play', game: 'conduits', offset: -2 });
    expect(t.puzzles[0]!.spec.difficulty).toBe(4);
    expect(view!.played).toBe(4);
    expect(loadPuzzleProfile(t.storage)!.playedByKind['conduits']).toBe(9);
  });

  it('parley games train the same profile: a loss lowers knights, a win is recorded for chess', async () => {
    const t = setup({ choices: [], parley: [{ solved: false, hintsUsed: 0, seconds: 60, backedOut: false }, { solved: true, hintsUsed: 1, seconds: 60, backedOut: false }] });
    savePuzzleProfile(t.storage, { ...newSkill(), overall: 5, byKind: { knights: 5, chess: 5 }, played: 8, playedByKind: { knights: 8, chess: 8 } });
    const lost = await playInnGame(t.deps, { action: 'play', game: 'knights', offset: 0 });
    expect(lost!.won).toBe(false);
    expect(lost!.headline).toBe('Not this time');
    expect(ratingFor(loadPuzzleProfile(t.storage)!, 'knights')).toBeLessThan(5);
    const won = await playInnGame(t.deps, { action: 'play', game: 'chess', offset: 0 });
    expect(won!.won).toBe(true);
    expect(loadPuzzleProfile(t.storage)!.playedByKind['chess']).toBe(9);
  });
});

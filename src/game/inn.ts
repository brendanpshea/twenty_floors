import type { GameUi, InnAfter, InnChoice, InnResultView, PuzzleGrade, PuzzleResult } from '../core/types';
import { gameName, innModel, levelOf, planGame } from '../rules/inn';
import { newSkill, updateSkill } from '../puzzles/skill';
import { loadPuzzleProfile, savePuzzleProfile } from './save';
import type { StorageLike } from './deps';

/**
 * THE INN (flow): from the title, "Visit the inn" shows the board of games (src/ui/inn.ts); a game is played on its own over the same
 * puzzle and parley screens a run uses, with no rewards, no key and no fight. The player's rating is the device-wide puzzle profile, so
 * play here trains the same level the runs read, and results played off-level still move it (the rating is Elo-like).
 * Leaving a game early changes nothing.
 */

export interface InnDeps {
  ui: GameUi;
  storage: StorageLike;
  /** The only non-seeded randomness: a seed for a game. */
  newSeed(): number;
}

const clock = (seconds: number): string => {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Play one game at the inn and update the profile. Null when the player left before the end (no result, no change).
 * `choice` carries the stepper and the game's own options; a game the UI cannot show (a headless fake) is null too.
 */
export async function playInnGame(deps: InnDeps, choice: Extract<InnChoice, { action: 'play' }>): Promise<InnResultView | null> {
  const { ui, storage } = deps;
  const skill = loadPuzzleProfile(storage) ?? newSkill();
  const levelBefore = levelOf(skill, choice.game);
  const plan = planGame(choice.game, {
    level: levelBefore,
    offset: choice.offset,
    seed: deps.newSeed(),
    ...(choice.pictures ? { pictures: choice.pictures } : {}),
    ...(choice.chessSet ? { chessSet: choice.chessSet } : {}),
  });
  let result: PuzzleResult;
  let detail: string;
  let won: boolean;
  if ('puzzle' in plan.request) {
    const r = await ui.playPuzzle(plan.request.puzzle);
    if (r.outcome === 'skipped') return null;
    result = r;
    won = r.outcome === 'solved';
    detail = [clock(r.seconds), r.mistakes > 0 ? plural(r.mistakes, 'mistake') : '', r.hintsUsed > 0 ? plural(r.hintsUsed, 'hint') : ''].filter(Boolean).join(', ');
  } else {
    if (!ui.playParley) return null;
    const r = await ui.playParley(plan.request.parley);
    if (r.backedOut) return null;
    won = r.solved;
    const grade: PuzzleGrade = r.solved ? (r.hintsUsed === 0 ? 'gold' : 'silver') : 'none';
    // The same reading of a parley the runs use (src/game/parley.ts).
    result = { outcome: r.solved ? 'solved' : 'failed', grade, seconds: r.seconds, mistakes: r.solved ? 0 : 1, hintsUsed: r.hintsUsed, moves: 0, paceGrade: grade };
    detail = [clock(r.seconds), r.hintsUsed > 0 ? plural(r.hintsUsed, 'hint') : ''].filter(Boolean).join(', ');
  }
  const next = updateSkill(skill, choice.game, plan.difficulty, result);
  savePuzzleProfile(storage, next);
  return {
    game: gameName(choice.game),
    headline: won ? 'Solved' : 'Not this time',
    won,
    detail,
    levelBefore,
    levelAfter: levelOf(next, choice.game),
    played: plan.difficulty,
  };
}

/** The inn visit: the board, games one after another, back out to the title. Resolves when the player goes back to the title. */
export async function visitInn(deps: InnDeps, stopped: () => boolean = () => false): Promise<void> {
  const { ui, storage } = deps;
  if (!ui.showInn) return;
  while (!stopped()) {
    const choice = await ui.showInn(innModel(loadPuzzleProfile(storage)));
    if (choice.action === 'title' || stopped()) return;
    let after: InnAfter = 'again';
    while (after === 'again' && !stopped()) {
      const view = await playInnGame(deps, choice);
      if (!view) {
        after = 'inn'; // left the game: back to the board
        break;
      }
      after = (await ui.showInnResult?.(view)) ?? 'inn';
    }
    if (after === 'title') return;
  }
}

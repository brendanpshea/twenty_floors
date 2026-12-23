import { THEMES, TOTAL_FLOORS, forkThemes, planRunThemes, themeForDepth } from '../core/themes';
import type { ThemeId } from '../core/types';
import type { GameOptions } from './deps';

/** The plans already computed, by run seed. A plan is a pure function of the seed, so this is only a cache. */
const plans = new Map<number, readonly ThemeId[]>();

/** The twenty themes of a run (index 0 is floor 1). Derived from the run seed; never saved. */
export function runThemes(runSeed: number): readonly ThemeId[] {
  let plan = plans.get(runSeed);
  if (!plan) {
    plan = planRunThemes(runSeed);
    if (plans.size > 16) plans.clear();
    plans.set(runSeed, plan);
  }
  return plan;
}

/** The run's themes once the hero leaves the hub before floor `depth` by the main stairs, or by the other ones (`fork`). */
export function routeAfter(runSeed: number, depth: number, route: readonly ThemeId[] | undefined, fork: boolean): readonly ThemeId[] | undefined {
  if (!fork) return route;
  return forkThemes(runSeed, route ?? runThemes(runSeed), depth) ?? route;
}

/** A saved route: one known theme per floor. Anything else is damaged. */
export function validRoute(x: unknown): x is ThemeId[] {
  return Array.isArray(x) && x.length === TOTAL_FLOORS && x.every((t) => typeof t === 'string' && Object.hasOwn(THEMES, t));
}

/** Whether the dev shortcuts (?depth=, ?theme=, ?autoplay=) start the run. */
export function isDevStart(options: GameOptions): boolean {
  return options.depth !== undefined || options.theme !== undefined || options.level !== undefined || options.companion !== undefined || options.autoplay === true;
}

/** The floor a dev start begins on. */
export function devStartDepth(options: GameOptions): number {
  return Math.max(1, Math.min(TOTAL_FLOORS, Math.floor(options.depth ?? 1) || 1));
}

/**
 * The theme of floor `depth` of the run: the planned one, except that a dev `?theme=` forces it on the
 * floor the dev start began on.
 */
export function floorTheme(runSeed: number, depth: number, options: GameOptions = {}, route?: readonly ThemeId[]): ThemeId {
  if (options.theme !== undefined && Object.hasOwn(THEMES, options.theme) && depth === devStartDepth(options)) return options.theme;
  const d = Math.max(1, Math.min(TOTAL_FLOORS, Math.floor(depth) || 1));
  return (route ?? runThemes(runSeed))[d - 1] ?? themeForDepth(d);
}

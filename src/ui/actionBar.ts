import type { HudAction } from '../core/types';
import { keyLabel } from '../input/keymap';

/**
 * Generic actions that are rarely the right pick: they live in the "More" menu at the end of the action bar rather
 * than on it. Dash and Disengage are also reached by clicking a far cell and by the leave-reach prompt.
 */
export const MORE_ACTION_IDS: ReadonlySet<string> = new Set([
  'dodge',
  'dash',
  'disengage',
  'help',
  'ready',
  'hide',
  'search',
  'cunning_dash',
  'adrenaline_rush',
  'pounce',
  'cunning_disengage',
]);

/** Keyboard shortcut for Dodge (the bar's numbers only count the buttons on the bar itself). */
export const DODGE_KEY = keyLabel('dodge');
/** Keyboard shortcut that opens or closes the More menu. */
export const MORE_KEY = keyLabel('more');

export function splitBarActions(actions: readonly HudAction[]): { bar: HudAction[]; more: HudAction[] } {
  const bar: HudAction[] = [];
  const more: HudAction[] = [];
  for (const a of actions) (MORE_ACTION_IDS.has(a.id) || a.menu === 'more' ? more : bar).push(a);
  return { bar, more };
}

/** The End Turn tooltip when the action is unused with an enemy adjacent; null otherwise. */
export function dodgeHintText(dodgeHint: boolean | undefined, more: readonly HudAction[]): string | null {
  if (!dodgeHint || !more.some((a) => a.id === 'dodge' && a.enabled)) return null;
  return `Action unused. Dodge: ⋯ More or ${DODGE_KEY}`;
}

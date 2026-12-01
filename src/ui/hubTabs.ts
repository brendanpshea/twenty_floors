import type { HubModel } from '../core/types';

/** The hub's sections. `levelup` only exists while the hero has a level to take. */
export type HubTabId = 'levelup' | 'apothecary' | 'smith' | 'gear' | 'companion';

export const HUB_TAB_LABEL: Record<HubTabId, string> = {
  levelup: 'Level up',
  apothecary: 'Apothecary',
  smith: 'Smith',
  gear: 'Gear',
  companion: 'Companion',
};

const STORE_KEY = 'tf-hub-tab';

/** The tabs this model shows, in order. */
export function hubTabs(m: HubModel): HubTabId[] {
  const t: HubTabId[] = [];
  if (m.levelUp) t.push('levelup');
  t.push('apothecary', 'smith', 'gear');
  if (m.companions) t.push('companion');
  return t;
}

/** The tab to open on: a waiting level up first, else the remembered tab if it still exists, else the apothecary. */
export function initialHubTab(m: HubModel, stored: string | null): HubTabId {
  if (m.levelUp) return 'levelup';
  return hubTabs(m).find((t) => t === stored) ?? 'apothecary';
}

/** A tab that no longer exists (the level up was taken) falls back to the apothecary. */
export function validHubTab(m: HubModel, tab: HubTabId): HubTabId {
  return hubTabs(m).includes(tab) ? tab : 'apothecary';
}

export function loadHubTab(): string | null {
  try {
    return globalThis.localStorage?.getItem(STORE_KEY) ?? null;
  } catch {
    return null;
  }
}

export function saveHubTab(tab: HubTabId): void {
  if (tab === 'levelup') return;
  try {
    globalThis.localStorage?.setItem(STORE_KEY, tab);
  } catch {
    /* private mode or blocked storage: the tab is just not remembered */
  }
}

/** Items in the pack that the player has not looked at yet in the Gear tab. */
export function unseenGear(m: HubModel, seen: ReadonlySet<string>): string[] {
  return m.character.inventory.filter((s) => !seen.has(s.itemId)).map((s) => s.itemId);
}

/** Which tabs carry a "something new here" dot. */
export function hubDots(m: HubModel, seenGear: ReadonlySet<string>, current: HubTabId): Set<HubTabId> {
  const d = new Set<HubTabId>();
  if (current !== 'gear' && unseenGear(m, seenGear).length > 0) d.add('gear');
  if (m.companions && m.companions.chosenId === null && current !== 'companion') d.add('companion');
  return d;
}

/** The tab a key moves to: arrows and Home/End step along the bar (wrapping), 1 to 9 pick by position. */
export function hubTabForKey(tabs: readonly HubTabId[], current: HubTabId, key: string): HubTabId | null {
  const i = tabs.indexOf(current);
  if (i < 0 || tabs.length === 0) return null;
  const n = tabs.length;
  if (key === 'ArrowRight') return tabs[(i + 1) % n] ?? null;
  if (key === 'ArrowLeft') return tabs[(i - 1 + n) % n] ?? null;
  if (key === 'Home') return tabs[0] ?? null;
  if (key === 'End') return tabs[n - 1] ?? null;
  if (/^[1-9]$/.test(key)) return tabs[Number(key) - 1] ?? null;
  return null;
}

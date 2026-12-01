/**
 * The painted chest in a lock puzzle's header. One 512 px atlas of 128 px cells (tools/assets/build-chest-icons.py): columns are
 * the states (closed, open, forced, empty), rows the types (wood, iron, boss, vault). The box has a fixed size and a neutral
 * placeholder until the atlas has loaded, so nothing shifts. The type and state functions are pure.
 */
import { CHEST_ATLAS, CHEST_CELL, CHEST_STATES, CHEST_TYPES } from './chestManifest';
import { whenIdle } from '../portraits';

export type ChestType = (typeof CHEST_TYPES)[number];
export type ChestState = (typeof CHEST_STATES)[number];

/** Chest names (src/game/explore.ts CHEST_NAMES, "Ironbound Chest") that read as metal-bound; every other ordinary chest is wooden. */
const IRON_NAME = /iron|rust|strongbox|forge|brimstone|reliquary|steel/i;

/** Which painting a chest gets: the locked-room vault, a boss hoard, an iron-bound or a plain wooden chest (from its displayed name). */
export function chestTypeFor(o: { title?: string; boss?: boolean; vault?: boolean }): ChestType {
  if (o.vault) return 'vault';
  if (o.boss) return 'boss';
  return IRON_NAME.test(o.title ?? 'Ironbound Chest') ? 'iron' : 'wood';
}

/** The picture for how the lock ended: solved or opened shows the lid up, forced the splintered one; `emptied` wins over both. */
export function chestStateFor(o: { outcome?: 'solved' | 'skipped' | 'failed' | 'open' | null; emptied?: boolean }): ChestState {
  if (o.emptied) return 'empty';
  if (o.outcome === 'solved' || o.outcome === 'open') return 'open';
  if (o.outcome === 'skipped' || o.outcome === 'failed') return 'forced';
  return 'closed';
}

/** CSS for a cell (pure): percentages, so one set of values fits any box size. */
export function chestCellStyle(type: ChestType, state: ChestState): { backgroundSize: string; backgroundPosition: string } {
  const c = CHEST_STATES.indexOf(state);
  const r = CHEST_TYPES.indexOf(type);
  const cols = CHEST_ATLAS.width / CHEST_CELL;
  const rows = CHEST_ATLAS.height / CHEST_CELL;
  return { backgroundSize: `${cols * 100}% ${rows * 100}%`, backgroundPosition: `${(c / (cols - 1)) * 100}% ${(r / (rows - 1)) * 100}%` };
}

function applyCell(el: HTMLElement, type: ChestType, state: ChestState): void {
  const s = chestCellStyle(type, state);
  el.style.setProperty('--tf-csize', s.backgroundSize);
  el.style.setProperty('--tf-cpos', s.backgroundPosition);
  el.dataset['chestState'] = state;
}

/** The header picture: closed at first. `show(state)` switches the cell; `pop` plays the lid-pop (skipped for reduced motion by the caller). */
export function chestEl(type: ChestType): { el: HTMLElement; show(state: ChestState, pop?: boolean): void } {
  requestChestAtlas();
  const el = document.createElement('div');
  el.className = 'tf-pz-chest';
  el.dataset['chest'] = type;
  el.setAttribute('aria-hidden', 'true');
  applyCell(el, type, 'closed');
  return {
    el,
    show(state, pop = false) {
      applyCell(el, type, state);
      if (pop) {
        el.classList.remove('is-pop');
        void el.offsetWidth;
        el.classList.add('is-pop');
      }
    },
  };
}

let started: Promise<void> | null = null;

function baseUrl(): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  return typeof document === 'undefined' ? base : new URL(base, document.baseURI).href;
}

/** Fetch and decode the atlas once; never rejects (the neutral box stays on failure). */
export function loadChestAtlas(low = false): Promise<void> {
  if (started) return started;
  if (typeof document === 'undefined' || typeof Image === 'undefined') return Promise.resolve();
  const root = document.documentElement;
  const url = `${baseUrl()}assets/${CHEST_ATLAS.file}`;
  started = new Promise<void>((resolve) => {
    const img = new Image();
    (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = low ? 'low' : 'auto';
    img.decoding = 'async';
    const ready = (): void => {
      root.style.setProperty('--tf-atlas-chests', `url("${url}")`);
      root.classList.add('tf-atlas-chests');
      resolve();
    };
    img.onload = () => {
      if (typeof img.decode === 'function') img.decode().then(ready, ready);
      else ready();
    };
    img.onerror = () => {
      started = null;
      resolve();
    };
    img.src = url;
  });
  return started;
}

export function requestChestAtlas(): void {
  void loadChestAtlas(false);
}

/** When a floor starts: the atlas at low priority, when idle. */
export function warmChestArt(): void {
  if (typeof window === 'undefined') return;
  whenIdle(() => void loadChestAtlas(true));
}

/**
 * What the title screen shows, as plain data: the twenty floors of the descent with each band's colour, which backdrop to use
 * (a slow 3D drift or the painted still), and which faces peek in. Pure, so the layout rules are testable without a browser.
 */
import { TOTAL_FLOORS, themeForDepth } from '../core/themes';
import type { QualityLevel, SaveSlotView, ThemeId } from '../core/types';

/** The colour of each theme's band on the depth ruler and the slot cards (a gloss of its torchlight, bright enough on near-black). */
export const THEME_COLOUR: Record<ThemeId, string> = {
  warrens: '#c98a3c',
  forest: '#6fb35a',
  crypt: '#a99ad8',
  depths: '#5f8fd6',
  sewers: '#58b08a',
  marsh: '#8fae4a',
  drowned: '#4fc8c0',
  fungal: '#b37ad8',
  hold: '#c7704a',
  peaks: '#9dbcd8',
  library: '#d6b45a',
  foundry: '#ee8a34',
  ice: '#8fd4f2',
  ruin: '#c2a888',
  hell: '#e5503e',
  lair: '#f2c14a',
  necropolis: '#d9a441',
};

export interface FloorBand {
  floor: number;
  theme: ThemeId;
  colour: string;
}

/** The ruler: floor 1 to 20, each with its default theme and colour. */
export function floorBands(): FloorBand[] {
  const out: FloorBand[] = [];
  for (let floor = 1; floor <= TOTAL_FLOORS; floor++) {
    const theme = themeForDepth(floor);
    out.push({ floor, theme, colour: THEME_COLOUR[theme] });
  }
  return out;
}

/** The furthest floor any saved hero has reached, or 0 with no saves. */
export function furthestFloor(slots: readonly SaveSlotView[]): number {
  let best = 0;
  for (const s of slots) if (s.state === 'filled' && typeof s.depth === 'number' && s.depth > best) best = s.depth;
  return Math.min(TOTAL_FLOORS, best);
}

export type BackdropMode = 'static' | 'drift';

/**
 * The live 3D drift costs a second renderer pass behind the menu, so it is only for the medium and high tiers, never with
 * reduced motion, and only when the renderer can do it. Everything else keeps the painted still.
 */
export function backdropMode(o: { tier: QualityLevel; reducedMotion: boolean; canDrift: boolean }): BackdropMode {
  if (o.tier === 'low' || o.reducedMotion || !o.canDrift) return 'static';
  return 'drift';
}

/** Is the player asking for less motion? Safe without a window (tests, workers). */
export function prefersReducedMotion(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** The company that peeks in along the bottom: a whiskerfolk and a hopling among the heroes, with the three companions beside them. */
export const TITLE_HEROES: readonly string[] = ['hero_dwarf_6', 'hero_elf_1', 'hero_whiskerfolk_1', 'hero_hopling_2'];
export const TITLE_COMPANIONS: readonly { id: string; label: string }[] = [
  { id: 'sphinx', label: 'Sphinx of Wonder' },
  { id: 'pseudodragon', label: 'Pseudodragon' },
  { id: 'blink_dog', label: 'Blink Dog' },
];

/** The slot the big button continues: the most recently saved hero (the first, when none says when). */
export function continueSlot(slots: readonly SaveSlotView[]): SaveSlotView | null {
  let best: SaveSlotView | null = null;
  for (const s of slots) {
    if (s.state !== 'filled') continue;
    if (!best || (s.savedAt ?? '') > (best.savedAt ?? '')) best = s;
  }
  return best;
}

/** The slot the big button starts a run in when nothing can be continued: the first empty one (else the first damaged one). */
export function newRunSlot(slots: readonly SaveSlotView[]): SaveSlotView | null {
  return slots.find((s) => s.state === 'empty') ?? slots.find((s) => s.state === 'damaged') ?? null;
}

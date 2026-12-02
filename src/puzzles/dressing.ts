/**
 * How a lock puzzle is dressed like its floor: the rug the board lies on, the style set of the wall hangings that frame it,
 * the spell icons of its runes and the decal of its wards. Everything is a pure function of the floor's theme and a per-floor
 * seed (plus the rugs and hangings the floor really has), so one floor always looks the same. No DOM.
 */
import type { PuzzleDressing, ThemeId } from '../core/types';
import { Rng } from '../core/rng';
import { HANGINGS, hangingById, hangingsFor } from '../core/hangings';
import type { HangingDef, HangingSet } from '../core/hangings';
import { RUGS, rugById } from '../core/rugs';
import type { RugDef } from '../core/rugs';
import { RUNE_ICON_ORDERS } from './runeIcons';
import { SPELLS } from '../data/spells';

// ---------------------------------------------------------------------------
// Style sets
// ---------------------------------------------------------------------------

/** The colours of a hanging style: frame (dark), trim (bright), glow (the accent light), cloth (the mid tone of the band). */
export interface SetPalette {
  name: string;
  frame: string;
  cloth: string;
  trim: string;
  glow: string;
  /** A pattern for the header band: 'diamonds', 'stripes', 'waves', 'weave', 'gears', 'fringe'. */
  pattern: 'diamonds' | 'stripes' | 'waves' | 'weave' | 'gears' | 'fringe' | 'stars' | 'runes' | 'knots';
}

export const SET_PALETTES: Record<HangingSet, SetPalette> = {
  heraldic: { name: 'Heraldic', frame: '#2c0f16', cloth: '#7a1f2c', trim: '#e2bd5a', glow: '#f0d27a', pattern: 'diamonds' },
  eastern: { name: 'Eastern', frame: '#0f1f20', cloth: '#b3342b', trim: '#e8d6a0', glow: '#ff8a5c', pattern: 'waves' },
  machine: { name: 'Machine', frame: '#1b1e22', cloth: '#4a5058', trim: '#d09a48', glow: '#ffb25a', pattern: 'gears' },
  mourning: { name: 'Mourning', frame: '#15131c', cloth: '#3a3548', trim: '#a69cc4', glow: '#c6bde6', pattern: 'fringe' },
  scholar: { name: 'Scholar', frame: '#0e1830', cloth: '#1f3560', trim: '#e6cf86', glow: '#9fc4ff', pattern: 'stars' },
  eldritch: { name: 'Eldritch', frame: '#0d1a1c', cloth: '#2c4a52', trim: '#7fe0c0', glow: '#b48cf0', pattern: 'runes' },
  woven: { name: 'Woven', frame: '#2a1c10', cloth: '#7a5632', trim: '#d6a85c', glow: '#f0c878', pattern: 'weave' },
  northern: { name: 'Northern', frame: '#121c28', cloth: '#3a566e', trim: '#b6d6ec', glow: '#d6ecff', pattern: 'knots' },
  tidal: { name: 'Tidal', frame: '#0c1c1e', cloth: '#2f6a68', trim: '#c8a868', glow: '#8ff0e0', pattern: 'waves' },
  ancient: { name: 'Ancient', frame: '#2a1a14', cloth: '#9a5a3a', trim: '#e0b080', glow: '#ffcf9a', pattern: 'stripes' },
};

/** The set a theme uses when it has no hangings of its own (depths, sewers, caves ...): the nearest in spirit. */
const FALLBACK_SET: Partial<Record<ThemeId, HangingSet>> = {
  depths: 'eldritch',
  sewers: 'woven',
  fungal: 'woven',
  forest: 'woven',
  marsh: 'woven',
  drowned: 'eldritch',
  warrens: 'woven',
  lair: 'ancient',
  peaks: 'northern',
  ice: 'northern',
};

const SET_ORDER: readonly HangingSet[] = ['heraldic', 'eastern', 'machine', 'mourning', 'scholar', 'eldritch', 'woven', 'northern', 'ancient', 'tidal'];

export interface Dressed {
  set: HangingSet;
  palette: SetPalette;
  /** The side banners (never empty: every set has hangings of some theme). */
  hangings: HangingDef[];
  rug: RugDef | null;
}

/** The style set of a floor: that of its placed hangings when it has some (the most common one), else a seeded pick among its theme's sets. */
export function dressingSet(d: PuzzleDressing): HangingSet {
  const placed = (d.hangingIds ?? []).map((id) => hangingById(id)).filter((x): x is HangingDef => x !== undefined);
  if (placed.length > 0) {
    const count = new Map<HangingSet, number>();
    for (const p of placed) count.set(p.set, (count.get(p.set) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1] || SET_ORDER.indexOf(a[0]) - SET_ORDER.indexOf(b[0]))[0]?.[0] ?? 'woven';
  }
  const all = hangingsFor(d.theme);
  const sets = [...new Set(all.map((h) => h.set))].sort();
  if (sets.length > 0) return new Rng(d.seed).fork('set').pick(sets);
  return FALLBACK_SET[d.theme] ?? 'woven';
}

/** Hangings of a set that suit the board's sides: banners and scrolls first (tall and slim), then the rest. */
export function setHangings(set: HangingSet, theme: ThemeId): HangingDef[] {
  const mine = HANGINGS.filter((h) => h.set === set);
  const onTheme = mine.filter((h) => h.themes.includes(theme));
  return onTheme.length > 0 ? onTheme : mine;
}

/** The two banners flanking the board (can be the same hanging twice) and a wider one for the phone's header band. */
export function pickBanners(d: PuzzleDressing, set: HangingSet): { side: HangingDef; band: HangingDef } {
  const pool = setHangings(set, d.theme);
  const tall = pool.filter((h) => h.kind === 'banner' || h.w / h.h <= 0.95);
  const rng = new Rng(d.seed).fork('banner');
  const side = rng.pick(tall.length > 0 ? tall : pool);
  const rest = pool.filter((h) => h.id !== side.id);
  const band = rng.pick(rest.length > 0 ? rest : pool);
  return { side, band };
}

// ---------------------------------------------------------------------------
// Rug
// ---------------------------------------------------------------------------

/** Rugs that look right under a puzzle board: roughly square or a little wide, not a runner. */
function matShaped(r: RugDef): boolean {
  const a = r.w / r.h;
  return a >= 0.85 && a <= 1.7;
}

/** The mat under the board: a rug that appears on the theme, chosen by the seed (among the floor's own rugs when it has any). */
export function pickRug(d: PuzzleDressing): RugDef | null {
  const own = (d.rugIds ?? []).map((id) => rugById(id)).filter((r): r is RugDef => r !== undefined && matShaped(r));
  let pool: RugDef[] = own;
  if (pool.length === 0) pool = RUGS.filter((r) => r.themes.includes(d.theme) && matShaped(r));
  if (pool.length === 0) pool = RUGS.filter((r) => matShaped(r));
  if (pool.length === 0) return null;
  // Sorted by id: the table's order never matters.
  pool = [...pool].sort((a, b) => a.id.localeCompare(b.id));
  return new Rng(d.seed).fork('rug').pick(pool);
}

export function dress(d: PuzzleDressing): Dressed {
  const set = dressingSet(d);
  return { set, palette: SET_PALETTES[set], hangings: setHangings(set, d.theme), rug: pickRug(d) };
}

// ---------------------------------------------------------------------------
// Rune icons
// ---------------------------------------------------------------------------

/** The N spell icons (file names, see spellIconManifest.ts) of a floor's rune grid, or null if the theme has fewer than N. */
export function runeIconSet(theme: ThemeId, seed: number, n: number): string[] | null {
  const orders = RUNE_ICON_ORDERS[theme];
  if (!orders || orders.length === 0) return null;
  const order = orders[new Rng(seed).fork('runes').int(0, orders.length - 1)] as readonly string[];
  return order.length >= n ? order.slice(0, n) : null;
}

/** "wall_of_fire" -> "Wall of Fire": the spell's real display name from the data, else a small-words-aware title case. */
export function spellRuneName(file: string): string {
  const real = SPELLS.find((s) => s.id === file)?.name;
  if (real) return real;
  return file
    .split('_')
    .map((w, i) => (w.length > 0 && (i === 0 || !['of', 'the', 'and'].includes(w)) ? w[0]?.toUpperCase() + w.slice(1) : w))
    .join(' ');
}

// ---------------------------------------------------------------------------
// Ward decals
// ---------------------------------------------------------------------------

/** public/assets/decals/<name>.webp: the trap art by theme (fire floors scorch, wet floors etch, cold floors frost, the rest an arcane circle). */
const WARD_DECAL: Partial<Record<ThemeId, string>> = {
  hell: 'scorch_blast',
  foundry: 'ember_burn',
  lair: 'ember_burn',
  sewers: 'acid_pool',
  fungal: 'poison_mist',
  marsh: 'poison_mist',
  drowned: 'acid_pool',
  ice: 'frost_patch',
  peaks: 'ice_puddle',
  depths: 'lightning_burn',
};

export const WARD_DECALS: readonly string[] = ['scorch_blast', 'ember_burn', 'acid_pool', 'frost_patch', 'ice_puddle', 'poison_mist', 'lightning_burn', 'arcane_circle'];

export function wardDecal(theme: ThemeId): string {
  return WARD_DECAL[theme] ?? 'arcane_circle';
}

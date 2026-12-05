/**
 * Painted spell icons. One 640x512 atlas of 64 px cells (tools/assets/build-spell-icons.py) serves every spell button, list row
 * and header; a box cuts its cell out with percentage background properties, so it works at any size the CSS gives it. Until the
 * atlas has loaded the box shows a neutral colour of its own size, so nothing shifts. A spell with no painting keeps the SVG glyph.
 */
import { SPELL_ATLAS, SPELL_CELL, SPELL_CELLS } from './spellIconManifest';
import { whenIdle } from './portraits';

/**
 * Spells that borrow another spell's painting: a mass or greater version, and the protection spells that have no icon of their own.
 * (Blindness/Deafness has its own icon, `blindness_deafness`.)
 */
export const SPELL_ICON_ALIASES: Readonly<Record<string, string>> = {
  mass_healing_word: 'healing_word',
  eldritch_blast: 'chill_touch',
  hold_monster: 'hold_person',
  fear: 'bane',
  suggestion: 'command',
  mass_suggestion: 'command',
  banishment: 'misty_step',
  dominate_beast: 'hypnotic_pattern',
  dominate_person: 'hypnotic_pattern',
  dominate_monster: 'hypnotic_pattern',
  resistance: 'protection_from_energy',
  blade_ward: 'shield',
  protection_from_evil_and_good: 'shield_of_faith',
  freedom_of_movement: 'longstrider',
  fly: 'longstrider',
  false_life: 'armor_of_agathys',
  // Summon spells and Power Words borrow a painting until they get their own.
  call_wild_spirit: 'conjure_animals',
  call_glimmer_spirit: 'conjure_woodland_beings',
  call_grave_spirit: 'inflict_wounds',
  call_shadow_spirit: 'bane',
  call_thicket_spirit: 'entangle',
  call_elemental_spirit: 'conjure_elemental',
  call_aberrant_spirit: 'hypnotic_pattern',
  call_clockwork_spirit: 'shatter',
  call_celestial_spirit: 'guardian_of_faith',
  call_drake_spirit: 'flame_strike',
  call_cinder_spirit: 'wall_of_fire',
  power_word_kill: 'disintegrate',
  power_word_stun: 'hold_person',
  power_word_heal: 'mass_cure_wounds',
  // Shapechange forms (HOUSE RULE).
  shapechange_death_knight: 'inflict_wounds',
  shapechange_balor: 'wall_of_fire',
  shapechange_pit_fiend: 'blight',
  dawn_wyrm_form: 'fire_shield',
};

/** The icon file (without extension) a spell id uses, or undefined when it has none. Upcast ids (guiding_bolt_l4) use the base spell's. */
export function spellIconFile(spellId: string | undefined): string | undefined {
  if (!spellId) return undefined;
  const id = spellId.replace(/_l\d$/, '');
  const file = SPELL_ICON_ALIASES[id] ?? id;
  return Object.hasOwn(SPELL_CELLS, file) ? file : undefined;
}

export function hasSpellIcon(spellId: string | undefined): boolean {
  return spellIconFile(spellId) !== undefined;
}

/** The spell an action id casts: spell_<id> (combat), cast_<id> (explore), heal:<spell>:<target>, the Sphinx's prayer. */
export function spellIdOfAction(actionId: string): string | undefined {
  let id = actionId;
  if (id === 'companion_prayer') return 'prayer_of_healing';
  if (id.startsWith('cast_')) id = id.slice(5);
  else if (id.startsWith('spell_')) id = id.slice(6);
  if (id.startsWith('heal:')) id = id.slice(5).split(':')[0] ?? '';
  return hasSpellIcon(id) ? id : undefined;
}

/** A choice slot whose every option is a spell with a painting (Magic Initiate cantrips, a Wizard's spells): its options get icons. */
export function isSpellChoice(slot: { options: readonly { id: string }[] }): boolean {
  return slot.options.length > 0 && slot.options.every((o) => hasSpellIcon(o.id));
}

/** CSS for a cell (pure): percentages, so the same values fit a 24 px box and a 56 px one. */
export function spellCellStyle(spellId: string): { backgroundSize: string; backgroundPosition: string } | null {
  const file = spellIconFile(spellId);
  const cell = file ? SPELL_CELLS[file] : undefined;
  if (!cell) return null;
  const pct = (n: number): string => `${Math.round(n * 1000) / 1000}%`;
  const [x, y] = cell;
  return {
    backgroundSize: `${pct((SPELL_ATLAS.width / SPELL_CELL) * 100)} ${pct((SPELL_ATLAS.height / SPELL_CELL) * 100)}`,
    backgroundPosition: `${pct((x / (SPELL_ATLAS.width - SPELL_CELL)) * 100)} ${pct((y / (SPELL_ATLAS.height - SPELL_CELL)) * 100)}`,
  };
}

/** A painted icon box for a spell, or null when the spell has none (keep the SVG glyph). Its size comes from CSS (`.tf-spell-icon`). */
export function spellIconEl(spellId: string | undefined, cls = ''): HTMLElement | null {
  const style = spellId ? spellCellStyle(spellId) : null;
  if (!spellId || !style) return null;
  requestSpellAtlas();
  const el = document.createElement('span');
  el.className = `tf-spell-icon${cls ? ` ${cls}` : ''}`;
  el.dataset['spell'] = spellId;
  el.style.setProperty('--tf-ssize', style.backgroundSize);
  el.style.setProperty('--tf-spos', style.backgroundPosition);
  el.setAttribute('aria-hidden', 'true');
  return el;
}

/** Put the spell's painted icon into `holder`, else (no painting) the line-drawn glyph made by `fallback`. Only touches what changed. */
export function setSpellIcon(holder: HTMLElement, spellId: string | undefined, fallback: () => void): void {
  const file = spellIconFile(spellId);
  if (!file || !spellId) {
    delete holder.dataset['spellIcon'];
    fallback();
    return;
  }
  if (holder.dataset['spellIcon'] === spellId && holder.firstElementChild?.classList.contains('tf-spell-icon')) return;
  const el = spellIconEl(spellId);
  if (!el) {
    delete holder.dataset['spellIcon'];
    fallback();
    return;
  }
  holder.dataset['spellIcon'] = spellId;
  holder.replaceChildren(el);
}

// ---------------------------------------------------------------------------
// Atlas loading (same scheme as the portraits: root class + CSS variable once decoded)
// ---------------------------------------------------------------------------
let started: Promise<void> | null = null;

function baseUrl(): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  return typeof document === 'undefined' ? base : new URL(base, document.baseURI).href;
}

export function spellAtlasUrl(): string {
  return `${baseUrl()}assets/${SPELL_ATLAS.file}`;
}

/** Fetch and decode the atlas once. Never rejects: if it fails the neutral boxes stay. `low`: background warm-up priority. */
export function loadSpellAtlas(low = false): Promise<void> {
  if (started) return started;
  if (typeof document === 'undefined' || typeof Image === 'undefined') return Promise.resolve();
  const root = document.documentElement;
  const url = spellAtlasUrl();
  started = new Promise<void>((resolve) => {
    const img = new Image();
    (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = low ? 'low' : 'auto';
    img.decoding = 'async';
    const ready = (): void => {
      root.style.setProperty('--tf-atlas-spells', `url("${url}")`);
      root.classList.add('tf-atlas-spells');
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

/** A spell UI is opening (or a spell box was just built): fetch the atlas now, at normal priority. A no-op once started. */
export function requestSpellAtlas(): void {
  void loadSpellAtlas(false);
}

/** After the first paint, when idle: the atlas at low priority. */
export function warmSpellIcons(): void {
  if (typeof window === 'undefined') return;
  const go = (): void => whenIdle(() => void loadSpellAtlas(true));
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(go));
  else window.setTimeout(go, 0);
}

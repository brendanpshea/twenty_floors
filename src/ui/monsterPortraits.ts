/**
 * Woodcut monster portraits. Like the hero portraits (portraits.ts) a small view cuts a 96 px cell out of an atlas with CSS
 * background properties, but there are three atlases, one per depth band (tools/assets/build-monster-portraits.py), and a floor
 * only fetches its own: idle and low priority when the floor starts, at normal priority if a fight begins first. Until the atlas
 * has decoded each box is a fixed-size dark square, so nothing shifts and nothing is broken. A monster with no portrait shows
 * nothing here (the caller keeps its old look). One portrait per enemy instance, chosen from the creature's id, so a fight and a
 * resumed floor show the same face.
 */
import { MONSTER_ATLASES, MONSTER_BANDS, MONSTER_CELL, MONSTER_CELLS } from './monsterPortraitManifest';
import { portraitEl, whenIdle } from './portraits';

export interface MonsterCell {
  atlas: number;
  x: number;
  y: number;
  file: string;
}

/** The atlas (band) a floor belongs to. Past the last band stays in the last. */
export function monsterAtlasFor(depth: number): number {
  const i = MONSTER_BANDS.findIndex(([lo, hi]) => depth >= lo && depth <= hi);
  if (i >= 0) return i;
  return depth < 1 ? 0 : MONSTER_BANDS.length - 1;
}

export function hasMonsterPortrait(defId: string): boolean {
  return Object.hasOwn(MONSTER_CELLS, defId);
}

/** FNV-1a of a string: a stable small integer. */
export function hashKey(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * The portrait of one enemy instance: among the monster's variants available in the floor's atlas, the one `key` (the creature's
 * id) hashes to. Null for a monster with no portrait.
 */
export function pickMonsterCell(defId: string, key: string, depth: number): MonsterCell | null {
  const all = Object.hasOwn(MONSTER_CELLS, defId) ? MONSTER_CELLS[defId] : undefined;
  if (!all || all.length === 0) return null;
  const band = monsterAtlasFor(depth);
  const here = all.filter((c) => c.atlas === band);
  const pool = here.length > 0 ? here : all;
  return pool[hashKey(`${defId}:${key}`) % pool.length] as MonsterCell;
}

function baseUrl(): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  return typeof document === 'undefined' ? base : new URL(base, document.baseURI).href;
}

export function monsterAtlasUrl(atlas: number): string {
  return `${baseUrl()}assets/monsters/${MONSTER_ATLASES[atlas]?.file ?? ''}`;
}

/** The 256 px original of a portrait file, for a large view (bestiary) that loads it on demand. */
export function monsterLargeUrl(file: string): string {
  return `${baseUrl()}assets/monsters/${file}.webp`;
}

/** What a box needs to show a cell: the atlas size and the cell's column and row, in cells (the box's own size is CSS's). Pure. */
export function monsterCellVars(cell: MonsterCell): { cols: number; rows: number; cx: number; cy: number } {
  const a = MONSTER_ATLASES[cell.atlas];
  return { cols: (a?.width ?? MONSTER_CELL) / MONSTER_CELL, rows: (a?.height ?? MONSTER_CELL) / MONSTER_CELL, cx: cell.x / MONSTER_CELL, cy: cell.y / MONSTER_CELL };
}

const started = new Map<number, Promise<void>>();

/** Fetch and decode one atlas once; the root gets `tf-matlas-<n>` when it is ready. Never rejects: on failure the dark squares stay. */
export function loadMonsterAtlas(atlas: number, low = false): Promise<void> {
  const existing = started.get(atlas);
  if (existing) return existing;
  if (typeof document === 'undefined' || typeof Image === 'undefined' || !MONSTER_ATLASES[atlas]) return Promise.resolve();
  const root = document.documentElement;
  const url = monsterAtlasUrl(atlas);
  const p = new Promise<void>((resolve) => {
    const img = new Image();
    (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = low ? 'low' : 'auto';
    img.decoding = 'async';
    const ready = (): void => {
      root.style.setProperty(`--tf-matlas-${atlas}`, `url("${url}")`);
      root.classList.add(`tf-matlas-${atlas}`);
      resolve();
    };
    img.onload = () => {
      if (typeof img.decode === 'function') img.decode().then(ready, ready);
      else ready();
    };
    img.onerror = () => {
      started.delete(atlas);
      resolve();
    };
    img.src = url;
  });
  started.set(atlas, p);
  return p;
}

export function monsterAtlasStarted(atlas: number): boolean {
  return started.has(atlas);
}

/** A floor has started: load its band's atlas when the browser is idle, at low priority. Never blocks play. */
export function warmMonsterAtlas(depth: number): void {
  const atlas = monsterAtlasFor(depth);
  if (started.has(atlas)) return;
  whenIdle(() => void loadMonsterAtlas(atlas, true));
}

/** A fight has begun on this floor: make sure its atlas is loading (normal priority if idle warm-up has not got there yet). */
export function ensureMonsterAtlas(depth: number): void {
  void loadMonsterAtlas(monsterAtlasFor(depth));
}

/**
 * Point an existing box at an enemy's portrait; `kind` picks its size in CSS (the target card's, or an initiative tile's).
 * Returns false (and hides the box) when the monster has none. The box keeps one fixed size either way.
 */
export function setMonsterPortrait(el: HTMLElement, defId: string | undefined, key: string, depth: number, kind: 'target' | 'tile'): boolean {
  // A character with a hero's face (src/data/characters) fights under it: the painted portrait fills the same box.
  const hero = defId?.startsWith('hero_') ? defId : undefined;
  if (el.dataset['mhero'] !== hero) {
    if (hero) {
      el.dataset['mhero'] = hero;
      delete el.dataset['mkey'];
      delete el.dataset['matlas'];
      el.className = `tf-mport tf-mport--${kind}`;
      el.setAttribute('aria-hidden', 'true');
      el.replaceChildren(portraitEl(hero, kind === 'tile' ? 28 : 76));
    } else {
      delete el.dataset['mhero'];
      el.replaceChildren();
    }
  }
  if (hero) {
    el.hidden = false;
    return true;
  }
  const cell = defId ? pickMonsterCell(defId, key, depth) : null;
  if (!cell) {
    el.hidden = true;
    delete el.dataset['mkey'];
    return false;
  }
  el.hidden = false;
  const stamp = `${kind}:${cell.atlas}:${cell.x},${cell.y}`;
  if (el.dataset['mkey'] === stamp) return true;
  el.dataset['mkey'] = stamp;
  el.className = `tf-mport tf-mport--${kind}`;
  el.dataset['matlas'] = String(cell.atlas);
  el.dataset['mfile'] = cell.file;
  const v = monsterCellVars(cell);
  el.style.setProperty('--mcols', String(v.cols));
  el.style.setProperty('--mrows', String(v.rows));
  el.style.setProperty('--mcx', String(v.cx));
  el.style.setProperty('--mcy', String(v.cy));
  el.setAttribute('aria-hidden', 'true');
  return true;
}

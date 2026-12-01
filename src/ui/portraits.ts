/**
 * Painted portraits. Small views (HUD, pickers, headers) cut a 96 px cell out of one of two atlases with CSS background
 * properties, so one request and one decode serve every portrait of an atlas (tools/assets/build-portraits.py). The 256 px
 * originals are only fetched by the few large views. Until an atlas has loaded, each box shows a coloured gradient of its
 * own size, so nothing shifts or flashes.
 */
import { ATLASES, CELL, CELLS, type AtlasName } from './portraitManifest';

const SPECIES_IDS = ['human', 'dwarf', 'elf', 'halfling', 'orc', 'dragonborn', 'tiefling'] as const;

/** Gradient colours under each portrait: [from, to]. */
const TINTS: Record<string, [string, string]> = {
  human: ['#7a5a3a', '#2a2018'],
  dwarf: ['#8a4a2a', '#2a1a14'],
  elf: ['#3f7a52', '#14261c'],
  halfling: ['#8a7a34', '#262212'],
  orc: ['#4a6a34', '#1a2412'],
  dragonborn: ['#8a3a2e', '#2a1412'],
  tiefling: ['#7a3a74', '#241228'],
  hopling: ['#8a6a4a', '#2a2018'],
  whiskerfolk: ['#b8742a', '#2a1a10'],
  sphinx: ['#a07a30', '#2a2010'],
  pseudodragon: ['#3a8a7a', '#122624'],
  blink_dog: ['#4a6aa0', '#141c2c'],
  smith: ['#8a5a30', '#2a1c10'],
  apothecary: ['#3a7a5a', '#12261c'],
  dragon: ['#6a4a34', '#1c1410'],
};

/** Which run-dragon colour tints the dragon portrait on the victory screen. */
const DRAGON_COLOURS: Record<string, { color: string; filter?: string }> = {
  red: { color: '#d83a2a' },
  blue: { color: '#2f6fe0' },
  green: { color: '#3fae48' },
  black: { color: '#2a2a36', filter: 'brightness(0.6)' },
  white: { color: '#cfe6f2', filter: 'brightness(1.35) saturate(0.5)' },
};

const COMPANION_PORTRAITS: Record<string, string> = {
  sphinx_of_wonder: 'sphinx',
  pseudodragon: 'pseudodragon',
  blink_dog: 'blink_dog',
};

export function hasPortrait(id: string): boolean {
  return Object.hasOwn(CELLS, id);
}

/** Ids of the hero faces of a species, in order (hero_elf_1, hero_elf_2, ...). */
export function heroFaces(speciesId: string): string[] {
  const prefix = `hero_${speciesId}_`;
  return Object.keys(CELLS)
    .filter((id) => id.startsWith(prefix))
    .sort((a, b) => Number(a.slice(prefix.length)) - Number(b.slice(prefix.length)));
}

/** The species' sample portrait ("elf"), or the human one for a species with no painting. */
export function speciesSample(speciesId: string): string {
  if ((SPECIES_IDS as readonly string[]).includes(speciesId) && hasPortrait(speciesId)) return speciesId;
  // Species painted only as faces (Hoplings, Whiskerfolk) show their first face.
  return heroFaces(speciesId)[0] ?? 'human';
}

/** The portrait a hero uses: the face chosen at creation, else (older saves, damaged data) the species sample. */
export function heroPortraitId(build: { speciesId: string; portrait?: unknown }): string {
  const p = build.portrait;
  if (typeof p === 'string' && p.startsWith('hero_') && hasPortrait(p)) return p;
  return speciesSample(build.speciesId);
}

/** The first face of a species: the creation default. */
export function defaultFace(speciesId: string): string {
  return heroFaces(speciesId)[0] ?? speciesSample(speciesId);
}

/** A companion's portrait; the alarmed painting while it is awake and below half its hit points. Null for a companion with none. */
export function companionPortraitId(companionId: string, hp: number, maxHp: number, away = false): string | null {
  const base = COMPANION_PORTRAITS[companionId];
  if (!base) return null;
  const alarmed = !away && maxHp > 0 && hp * 2 < maxHp && hasPortrait(`${base}_alarmed`);
  return alarmed ? `${base}_alarmed` : base;
}

/** The companion's calm portrait (for pickers). */
export function companionPortraitBase(companionId: string): string | null {
  return COMPANION_PORTRAITS[companionId] ?? null;
}

function baseUrl(): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  // Absolute: a url() inside a CSS variable would otherwise resolve against the stylesheet's folder, not the page.
  return typeof document === 'undefined' ? base : new URL(base, document.baseURI).href;
}

export function largeUrl(id: string): string {
  return `${baseUrl()}assets/portraits/${id}.webp`;
}

export function dragonTint(name: string | undefined): { color: string; filter?: string } | undefined {
  return name ? DRAGON_COLOURS[name.toLowerCase()] : undefined;
}

/** The CSS a box of `size` px needs to show a portrait's cell (pure; the atlas image itself arrives via the root class). */
export function cellStyle(id: string, size: number): { atlas: AtlasName; backgroundSize: string; backgroundPosition: string } | null {
  const cell = CELLS[id];
  if (!cell) return null;
  const a = ATLASES[cell.atlas];
  const k = size / CELL;
  const px = (n: number): string => `${Math.round(n * k * 100) / 100}px`;
  return { atlas: cell.atlas, backgroundSize: `${px(a.width)} ${px(a.height)}`, backgroundPosition: `-${px(cell.x)} -${px(cell.y)}` };
}

function gradientOf(id: string): string {
  const key = id.startsWith('hero_') ? (id.split('_')[1] ?? 'human') : id.replace(/_alarmed$/, '');
  const [a, b] = TINTS[key] ?? TINTS['human']!;
  return `radial-gradient(circle at 50% 38%, ${a}, ${b})`;
}

/**
 * A portrait box. `size` is its width and height in px; `round` crops it to a circle. Decorative by default (aria-hidden);
 * pass `label` to make it an image with that name.
 */
export function portraitEl(id: string, size: number, opts: { round?: boolean; label?: string } = {}): HTMLElement {
  const el = document.createElement('span');
  setPortrait(el, id, size, opts);
  return el;
}

/** (Re)point an existing box at a portrait, only touching what changed. */
export function setPortrait(el: HTMLElement, id: string, size: number, opts: { round?: boolean; label?: string } = {}): void {
  const cls = `tf-portrait${opts.round ? ' tf-portrait--round' : ''}`;
  if (el.className !== cls) el.className = cls;
  if (el.dataset['pid'] === id && el.dataset['psize'] === String(size)) return;
  el.dataset['pid'] = id;
  el.dataset['psize'] = String(size);
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.style.setProperty('--tf-pgrad', gradientOf(id));
  const cs = cellStyle(id, size);
  if (cs) {
    el.dataset['atlas'] = cs.atlas;
    el.style.setProperty('--tf-psize', cs.backgroundSize);
    el.style.setProperty('--tf-ppos', cs.backgroundPosition);
  } else {
    delete el.dataset['atlas'];
  }
  if (opts.label) {
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', opts.label);
    el.removeAttribute('aria-hidden');
  } else {
    el.setAttribute('aria-hidden', 'true');
    el.removeAttribute('role');
    el.removeAttribute('aria-label');
  }
}

/** A large (256 px original) portrait, fetched only when this is built; decoded off the main path. */
export function largePortraitEl(id: string, size: number, label: string): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = 'tf-portrait tf-portrait--large';
  wrap.style.width = `${size}px`;
  wrap.style.height = `${size}px`;
  wrap.style.setProperty('--tf-pgrad', gradientOf(id));
  const img = document.createElement('img');
  img.decoding = 'async';
  img.alt = label;
  img.width = size;
  img.height = size;
  img.src = largeUrl(id);
  wrap.append(img);
  return wrap;
}

// ---------------------------------------------------------------------------
// Atlas loading
// ---------------------------------------------------------------------------
const started = new Map<AtlasName, Promise<void>>();

export function atlasUrl(name: AtlasName): string {
  return `${baseUrl()}assets/portraits/${ATLASES[name].file}`;
}

/**
 * Fetch and decode an atlas once. When it is ready the root element gets `tf-atlas-<name>` and every box of that atlas shows
 * its cell. `low` asks the browser for low priority (background warm-up); a fetch a screen needs now uses normal priority.
 * Never rejects: if the image fails, the gradients stay.
 */
export function loadAtlas(name: AtlasName, low = false): Promise<void> {
  const existing = started.get(name);
  if (existing) return existing;
  if (typeof document === 'undefined' || typeof Image === 'undefined') return Promise.resolve();
  const root = document.documentElement;
  const url = atlasUrl(name);
  const p = new Promise<void>((resolve) => {
    const img = new Image();
    (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = low ? 'low' : 'auto';
    img.decoding = 'async';
    const ready = (): void => {
      root.style.setProperty(`--tf-atlas-${name}`, `url("${url}")`);
      root.classList.add(`tf-atlas-${name}`);
      resolve();
    };
    img.onload = () => {
      // decode() warms the decoded bitmap so the first paint of the thumbs does not stall.
      if (typeof img.decode === 'function') img.decode().then(ready, ready);
      else ready();
    };
    img.onerror = () => {
      started.delete(name);
      resolve();
    };
    img.src = url;
  });
  started.set(name, p);
  return p;
}

type IdleWindow = { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };

/** Run `fn` when the browser is idle (setTimeout where there is no requestIdleCallback). */
export function whenIdle(fn: () => void, timeout = 4000): void {
  if (typeof window === 'undefined') return;
  const w = window as unknown as IdleWindow;
  if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(fn, { timeout });
  else window.setTimeout(fn, 1200);
}

/** After the first paint: the core atlas at low priority, then (still idle) the hero atlas for character creation. */
export function warmPortraits(): void {
  if (typeof window === 'undefined') return;
  const go = (): void => {
    whenIdle(() => {
      void loadAtlas('core', true).then(() => whenIdle(() => void loadAtlas('heroes', true)));
    });
  };
  // Two frames: the first screen has painted.
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(go));
  else window.setTimeout(go, 0);
}

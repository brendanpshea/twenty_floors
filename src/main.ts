import { Game } from './game';
import type { GameOptions, StorageLike } from './game';
import { createAudio } from './audio';
import { createRenderer } from './render';
import { THEMES } from './core/themes';
import type { ThemeId } from './core/types';
import { createUi } from './ui';
import { OffscreenMarks } from './ui/offscreenMarks';
import { QualityController } from './game/quality';
import { readDeviceHints } from './render/deviceHints';
import { installInputDetection } from './input/device';
import { isTypingTarget } from './input/keymap';
import { warmPortraits } from './ui/portraits';
import { warmSpellIcons } from './ui/spellIcons';
import { warmChestArt } from './ui/puzzles/chestArt';
import { registerServiceWorker } from './sw';
import { showAllClasses } from './rules/classes';

function parseOptions(search: string): GameOptions {
  const q = new URLSearchParams(search);
  const opts: GameOptions = {};
  const num = (key: string): number | undefined => {
    const v = q.get(key);
    if (v === null || v === '') return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };
  const seed = num('seed');
  if (seed !== undefined) opts.seed = seed >>> 0;
  const depth = num('depth');
  if (depth !== undefined) opts.depth = depth;
  const fightAt = num('fightat');
  if (fightAt !== undefined) opts.fightAt = Math.max(2, Math.min(40, Math.round(fightAt)));
  const quality = q.get('quality');
  if (quality === 'low' || quality === 'medium' || quality === 'high') opts.quality = quality;
  if (q.get('autoplay') === '1') {
    opts.autoplay = true;
    opts.headless = true;
  }
  if (q.get('reveal') === '1') opts.reveal = true;
  if (q.get('peace') === '1') opts.peace = true;
  if (q.get('expert') === '1') opts.expert = true;
  // ?classes=all: the creation screen also offers the classes that are not live yet (the Warlock).
  if (q.get('classes') === 'all') showAllClasses(true);
  const puzzle = q.get('puzzle');
  if (puzzle === 'runes' || puzzle === 'tumblers' || puzzle === 'conduits' || puzzle === 'wards' || puzzle === 'picturecross' || puzzle === 'potiondrop' || puzzle === 'strongbox') opts.puzzle = puzzle;
  const puzzleLevel = num('puzzlelevel');
  if (puzzleLevel !== undefined) opts.puzzleLevel = Math.max(1, Math.min(10, Math.round(puzzleLevel)));
  const help = q.get('help');
  if (help === 'guided' || help === 'standard') opts.help = help;
  const speed = q.get('speed');
  if (speed === 'normal' || speed === 'fast' || speed === 'skip') opts.speed = speed;
  const level = num('level');
  if (level !== undefined) opts.level = level;
  const floors = num('floors');
  if (floors !== undefined) opts.floors = floors;
  const companion = q.get('companion');
  if (companion) opts.companion = companion;
  const stance = q.get('stance');
  if (stance === 'close' || stance === 'back' || stance === 'focus' || stance === 'guard') opts.stance = stance;
  const preset = q.get('preset');
  if (preset) opts.preset = preset;
  const background = q.get('background');
  if (background) opts.background = background;
  const subclass = q.get('subclass');
  if (subclass) opts.subclass = subclass;
  const cls = q.get('cls');
  if (cls) opts.cls = cls;
  const style = q.get('style');
  if (style) opts.style = style;
  const species = q.get('species');
  if (species) opts.species = species;
  const fur = q.get('fur');
  if (fur) opts.fur = fur;
  const skin = q.get('skin');
  if (skin) opts.skin = skin;
  const face = q.get('face');
  if (face) opts.face = face;
  const form = q.get('form');
  if (form) opts.form = form;
  const spell = q.get('spell');
  if (spell) opts.spell = spell;
  const npc = /^([a-z_]+):([1-9])$/.exec(q.get('npc') ?? '');
  if (npc) opts.npc = { id: npc[1] as string, meeting: Number(npc[2]) };
  const theme = q.get('theme');
  if (theme !== null && Object.hasOwn(THEMES, theme)) opts.theme = theme as ThemeId;
  return opts;
}

function browserStorage(): StorageLike {
  const memory = new Map<string, string>();
  return {
    get: (k) => {
      // A value that did not fit in localStorage is newer than what is there.
      const kept = memory.get(k);
      if (kept !== undefined) return kept;
      try {
        return window.localStorage.getItem(k);
      } catch {
        return null;
      }
    },
    set: (k, v) => {
      try {
        window.localStorage.setItem(k, v);
        memory.delete(k);
      } catch {
        memory.set(k, v);
      }
    },
    remove: (k) => {
      memory.delete(k);
      try {
        window.localStorage.removeItem(k);
      } catch {
        /* nothing stored there */
      }
    },
  };
}

function newSeed(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] ?? 1;
}

function start(): void {
  const canvas = document.getElementById('game-canvas');
  const root = document.getElementById('ui-root');
  if (!(canvas instanceof HTMLCanvasElement) || !root) throw new Error('Missing #game-canvas or #ui-root');
  const options = parseOptions(window.location.search);
  const storage = browserStorage();
  const quality = new QualityController({ storage, hints: readDeviceHints(), ...(options.quality ? { url: options.quality } : {}) });
  const renderer = createRenderer(canvas, { quality: quality.level });
  quality.attach(renderer);
  const ui = createUi(root);
  renderer.attachMarks(new OffscreenMarks(root));
  const audio = createAudio({ storage, tier: () => quality.level });
  audio.onNowPlaying((t, toast) => {
    if (t && toast) ui.nowPlaying?.(t);
  });
  const unlock = (): void => audio.unlock();
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  const game = new Game({
    renderer,
    ui,
    audio,
    storage,
    delay: (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)),
    newSeed,
    options,
    quality,
  });
  installInputDetection();
  // The HUD and the screens see a key first (they preventDefault what they use); what is left goes to the floor.
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || isTypingTarget(e.target) || e.ctrlKey || e.altKey || e.metaKey) return;
    // A key pressed inside a menu belongs to the menu (its Enter must press its focused item).
    if (e.target instanceof Element && e.target.closest('[role="menu"], [role="dialog"], [role="alertdialog"]')) return;
    if (game.handleKeyDown(e)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => game.handleKeyUp(e));
  window.addEventListener('blur', () => game.releaseKeys());
  // Android discards a backgrounded tab and reloads it on return: being hidden (or unloaded) is the last reliable moment to
  // write the mid-floor snapshot, so the floor resumes where it was (src/game/resume.ts).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') game.saveNow();
  });
  window.addEventListener('pagehide', () => game.saveNow());
  if (import.meta.env.DEV) (window as unknown as { __tf: unknown }).__tf = { game, renderer, ui, audio };
  game.boot().catch((err) => {
    console.error('Game crashed', err);
  });
}

start();
// After the first screen: portraits at low priority, and (production only) the asset cache.
warmPortraits();
warmSpellIcons();
warmChestArt();
registerServiceWorker();

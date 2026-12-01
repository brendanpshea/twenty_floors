import type { QualityLevel, ThemeId } from '../core/types';
import { Ambience } from './ambience';
import { CAL } from './calibration';
import { scheduleSfx } from './engine';
import {
  canRetrigger,
  loadPrefs,
  recipeDuration,
  savePref,
  VoiceTracker,
  volumeToGain,
  clamp,
  finiteOr,
  type KeyValueStorage,
} from './helpers';
import type { MusicEngine } from './music/engine';
import { MusicController, type MusicPanelApi, type TrackInfo } from './music/controller';
import type { Moment } from './music/director';
import { duckSpec, MIX } from './mix';
import { probe } from './probe';
import { RECIPES } from './recipes';
import { groupOf, SampleBank } from './samples';
import { buildGraph, createNoiseBuffer, type Graph } from './synth';
import type { PlayOptions, SfxId } from './types';

export type { SfxId } from './types';
export { SFX_IDS } from './types';

export interface GameAudio {
  /** Must be called from a user gesture at least once; safe to call repeatedly. */
  unlock(): void;
  play(id: SfxId, opts?: PlayOptions): void;
  /** Looping ambience bed per theme; null stops it. Crossfades over ~2 s. */
  setAmbience(theme: ThemeId | null): void;
  /** Slightly raises tension in the ambience during fights. */
  setCombat(active: boolean): void;
  /**
   * Music moment hook: 'boss' and 'finale' switch to their own piece, 'victory' and 'defeat' play a short sting,
   * 'explore' returns to the theme's playlist. Themes and fights are driven by setAmbience / setCombat.
   */
  setMoment(moment: Moment): void;
  /** The music settings panel's data and callbacks; null before the first user gesture or when audio is unavailable. */
  musicPanel(): MusicPanelApi | null;
  /** A new piece started (title, composer). `toast` is false during fights or with track names off. Returns an unsubscribe. */
  onNowPlaying(fn: (t: TrackInfo | null, toast: boolean) => void): () => void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  /** 0..1 master volume. */
  setVolume(volume: number): void;
  dispose(): void;
}

const CROSSFADE = 2;

type CtxCtor = new () => AudioContext;

function contextCtor(): CtxCtor | null {
  const g = globalThis as unknown as { AudioContext?: CtxCtor; webkitAudioContext?: CtxCtor };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

export interface AudioOptions {
  storage?: KeyValueStorage;
  /** Current graphics tier; picks music memory budget, voice cap and the music default (off on low). */
  tier?: () => QualityLevel;
  /** URL of public/assets/music/ (trailing slash). */
  musicBase?: string;
}

export function createAudio(opts: AudioOptions = {}): GameAudio {
  const storage = opts.storage;
  const prefs = loadPrefs(storage);
  let muted = prefs.muted;
  let volume = prefs.volume;

  let ctx: AudioContext | null = null;
  let graph: Graph | null = null;
  let noise: AudioBuffer | null = null;
  let ambience: Ambience | null = null;
  let music: MusicController | null = null;
  let bank: SampleBank | null = null;
  let bankTimer: ReturnType<typeof setTimeout> | null = null;
  const trackFns = new Set<(t: TrackInfo | null, toast: boolean) => void>();
  let wantTheme: ThemeId | null = null;
  let wantMoment: Moment = 'explore';
  let combat = false;
  let disposed = false;
  let failed = false;
  const voices = new VoiceTracker(12, 16);
  const lastPlayed = new Map<SfxId, number>();
  const rng = Math.random;

  const masterGain = () => (muted ? 0 : volumeToGain(volume));
  const applyMaster = () => {
    if (!ctx || !graph) return;
    try {
      graph.master.gain.setTargetAtTime(masterGain(), ctx.currentTime, 0.03);
    } catch {
      /* ignore */
    }
  };

  const onVisibility = () => {
    if (!ctx || disposed) return;
    try {
      if (document.hidden) void ctx.suspend().catch(() => undefined);
      else void ctx.resume().catch(() => undefined);
    } catch {
      /* ignore */
    }
  };

  const syncAmbience = () => {
    if (!ctx || !graph || !noise) return;
    try {
      if (ambience && ambience.theme === wantTheme) return;
      if (ambience) {
        ambience.fadeOutAndDispose(CROSSFADE);
        ambience = null;
      }
      if (wantTheme) {
        ambience = new Ambience(ctx, graph, noise, wantTheme, rng, CROSSFADE);
        ambience.setCombat(combat);
        ambience.start();
      }
    } catch {
      /* never throw into the game */
    }
  };

  const startMusic = () => {
    if (!ctx || !graph || music) return;
    const c = ctx;
    const g = graph;
    try {
      const base = opts.musicBase ?? `${(import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './'}assets/music/`;
      music = new MusicController({
        now: () => c.currentTime,
        tier: () => opts.tier?.() ?? 'medium',
        ...(storage ? { storage } : {}),
        makeEngine: async ({ tier, volume, pianoSet }) => {
          const { MusicEngine: Engine } = await import('./music/engine');
          const e: MusicEngine = new Engine({ ctx: c, out: g.music, tier, baseUrl: base, volume, pianoSet });
          return e;
        },
        onTrack: (t, toast) => {
          for (const f of trackFns) f(t, toast);
        },
        ambienceDuck: (on) => {
          try {
            g.amb.gain.setTargetAtTime(on ? MIX.ambienceUnderMusic : MIX.ambienceAlone, c.currentTime, 1.5);
          } catch {
            /* ignore */
          }
        },
        sfxVolume: (v) => {
          try {
            g.sfx.gain.setTargetAtTime(volumeToGain(v), c.currentTime, 0.03);
          } catch {
            /* ignore */
          }
        },
      });
      music.setTheme(wantTheme);
      music.setCombat(combat);
      if (wantMoment !== 'explore') music.setMoment(wantMoment);
      music.start();
    } catch {
      music = null; // music is optional: the game carries on with ambience only
    }
  };

  const api: GameAudio = {
    unlock() {
      if (disposed || failed) return;
      try {
        if (!ctx) {
          const Ctor = contextCtor();
          if (!Ctor) {
            failed = true;
            return;
          }
          ctx = new Ctor();
          graph = buildGraph(ctx, ctx.destination);
          noise = createNoiseBuffer(ctx);
          try {
            const sb = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
            bank = new SampleBank(ctx, `${sb}assets/sfx/`);
            const b = bank;
            bankTimer = setTimeout(() => void b.load('ui').then(() => b.load('world')), 1200);
          } catch {
            bank = null;
          }
          graph.master.gain.value = masterGain();
          if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
          syncAmbience();
          startMusic();
        }
        if (ctx.state !== 'running' && !(typeof document !== 'undefined' && document.hidden)) {
          void ctx.resume().catch(() => undefined);
        }
      } catch {
        failed = true;
        ctx = null;
        graph = null;
      }
    },

    play(id, o = {}) {
      if (!ctx || !graph || !noise || muted || disposed) return;
      try {
        const recipe = RECIPES[id];
        if (!recipe) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        const t0 = ctx.currentTime + 0.005 + Math.max(0, finiteOr(o.delay, 0));
        if (!canRetrigger(lastPlayed.get(id), t0, recipe.minInterval)) return;
        const dur = recipeDuration(recipe) + recipe.timeJitter + 0.05;
        if (!voices.tryAcquire(t0, t0 + dur, recipe.prio)) return;
        lastPlayed.set(id, t0);
        probe('sfx', { id, gain: (CAL[id] ?? 1) * clamp(finiteOr(o.volume, 1), 0, 2), prio: recipe.prio });
        const duck = duckSpec(id);
        if (duck) music?.duckForSfx(duck);
        let procMul = 1;
        if (bank) {
          const gr = groupOf(id);
          if (gr && !bank.has(gr)) void bank.load(gr);
          procMul = bank.play(id, ctx, graph.sfx, t0, rng, { gain: clamp(finiteOr(o.volume, 1), 0, 2), pan: clamp(finiteOr(o.pan, 0), -1, 1), pitch: clamp(finiteOr(o.pitch, 1), 0.25, 4) });
        }
        scheduleSfx(ctx, graph, noise, id, t0, rng, {
          volume: clamp(finiteOr(o.volume, 1), 0, 2) * procMul,
          pan: o.pan,
          pitch: o.pitch,
        });
      } catch {
        /* never throw into the game */
      }
    },

    setAmbience(theme) {
      wantTheme = theme;
      syncAmbience();
      music?.setTheme(theme);
    },

    setCombat(active) {
      combat = active;
      if (active) void bank?.load('combat');
      ambience?.setCombat(active);
      music?.setCombat(active);
    },

    setMoment(m) {
      wantMoment = m;
      music?.setMoment(m);
    },

    musicPanel: () => music?.panel() ?? null,
    onNowPlaying: (fn) => {
      trackFns.add(fn);
      return () => void trackFns.delete(fn);
    },

    setMuted(m) {
      muted = !!m;
      savePref(storage, 'muted', muted);
      applyMaster();
    },
    isMuted: () => muted,

    setVolume(v) {
      volume = clamp(finiteOr(v, volume), 0, 1);
      savePref(storage, 'volume', volume);
      applyMaster();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      try {
        ambience?.dispose();
        if (bankTimer) clearTimeout(bankTimer);
        bank?.dispose();
        bank = null;
        music?.dispose();
        music = null;
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
        void ctx?.close().catch(() => undefined);
      } catch {
        /* ignore */
      }
      ambience = null;
      ctx = null;
      graph = null;
    },
  };
  return api;
}

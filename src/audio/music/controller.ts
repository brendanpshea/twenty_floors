/**
 * Glue between the game, the director, the settings and the lazily loaded engine. Always bundled, small.
 * Every failure (network, decode, storage) ends in silence: the ambience carries on.
 */
import type { ThemeId } from '../../core/types';
import type { KeyValueStorage, Rng } from '../helpers';
import { MusicDirector, type DirectorBackend, type DirectorConfig, type Moment } from './director';
import type { Layer, MusicEngine, PieceSource } from './engine';
import { PIECES, PLACEHOLDER_SLOTS, SLOTS, pieceById, type Slot } from './pieces';
import {
  idbStore,
  importCustom,
  loadSettings,
  musicEnabled,
  resolvePlaylist,
  saveSettings,
  type CustomMeta,
  type CustomStore,
  type ImportResult,
  type MusicSettings,
} from './settings';
import type { QualityTier } from './types';
import { combatRoot, estimateKey, MIX } from '../mix';
import type { DuckSpec } from '../mix';
import { probe } from '../probe';

export type EngineLike = Pick<MusicEngine, 'startPiece' | 'startCombat' | 'startSting' | 'setVolume' | 'setReverb' | 'setPianoSet' | 'duckForSfx' | 'preload' | 'stats' | 'dispose'>;

export interface ControllerDeps {
  now: () => number;
  tier: () => QualityTier;
  storage?: KeyValueStorage;
  store?: CustomStore;
  rng?: Rng;
  director?: Partial<DirectorConfig>;
  /** Creates the engine (dynamic import in the game, a fake in tests). */
  makeEngine: (o: { tier: QualityTier; volume: number; pianoSet: 'piano' | 'pianoFluid' }) => Promise<EngineLike>;
  /** Called with true while music plays so the ambience can sit lower. */
  ambienceDuck?: (on: boolean) => void;
  sfxVolume?: (v: number) => void;
  /** The piece changed (null = nothing playing). `toast` is false while a fight is on or track names are off. */
  onTrack?: (t: TrackInfo | null, toast: boolean) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
}

export interface TrackInfo {
  id: string;
  title: string;
  composer: string;
  credit?: string;
}

/** What the settings panel needs; plain data and callbacks so the UI stays free of audio code. */
export interface MusicPanelApi {
  state(): MusicPanelState;
  setEnabled(on: boolean): void;
  setVolume(v: number): void;
  setSfxVolume(v: number): void;
  setHumanize(on: boolean): void;
  setShowTrackNames(on: boolean): void;
  /** Skip to the next piece of this place's playlist. */
  next(): void;
  assign(slot: Slot, value: string): void;
  setShuffle(id: string, on: boolean): void;
  addFile(name: string, bytes: ArrayBuffer): Promise<ImportResult>;
  removeCustom(id: string): Promise<void>;
  subscribe(fn: () => void): () => void;
}

export interface MusicPanelState {
  enabled: boolean;
  tier: QualityTier;
  volume: number;
  sfxVolume: number;
  humanize: boolean;
  showTrackNames: boolean;
  /** The piece playing now; null = ambience only. */
  nowPlaying: TrackInfo | null;
  slots: { slot: Slot; value: string; gap: boolean; placeholder: boolean }[];
  pieces: { id: string; title: string; composer: string; custom: boolean; shuffle: boolean }[];
  maxKB: number;
}

const hashSeed = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

export class MusicController {
  readonly settings: MusicSettings;
  customs: CustomMeta[] = [];
  readonly director: MusicDirector;
  private engine: EngineLike | null = null;
  private enginePromise: Promise<EngineLike | null> | null = null;
  private failed = false;
  private pieceTok = 0;
  private combatTok = 0;
  private piece: Layer | null = null;
  private combat: Layer | null = null;
  private sting: Layer | null = null;
  private duck = 1;
  private pieceKey: { tonic: number; minor: boolean } | null = null;
  private timer: unknown = null;
  private preloadTimer: unknown = null;
  private listeners = new Set<() => void>();
  private readonly store: CustomStore;
  private readonly rng: Rng;
  private theme: ThemeId | null = null;

  constructor(private readonly d: ControllerDeps) {
    this.settings = loadSettings(d.storage);
    this.store = d.store ?? idbStore();
    this.rng = d.rng ?? Math.random;
    this.director = new MusicDirector(this.backend(), (slot) => resolvePlaylist(slot, this.settings, this.customs), this.rng, { ...DEFAULTS, ...d.director });
    this.director.onChange((c) => {
      const t = this.trackInfo(c?.id);
      this.d.onTrack?.(t, !!t && this.settings.showTrackNames && !this.director.isCombat);
      this.emit();
    });
    this.apply();
    void this.store.list().then(
      (l) => {
        this.customs = l;
        this.emit();
      },
      () => undefined,
    );
  }

  /** Title, composer and credit for a piece id; null for none (custom files show their file name). */
  trackInfo(id: string | undefined | null): TrackInfo | null {
    if (!id) return null;
    const def = pieceById(id);
    if (def) return { id, title: def.title, composer: def.composer, ...(def.credit ? { credit: def.credit } : {}) };
    const c = this.customs.find((x) => x.id === id);
    return c ? { id, title: c.name, composer: 'Your file' } : null;
  }

  get enabled(): boolean {
    return musicEnabled(this.settings, this.d.tier());
  }

  /** Start the update timer; call after the audio context exists (the first user gesture). */
  start(): void {
    if (this.timer !== null) return;
    this.director.setEnabled(this.enabled, this.d.now());
    const set = this.d.setTimer ?? ((fn, ms) => globalThis.setInterval(fn, ms));
    this.timer = set(() => this.director.update(this.d.now()), 500);
    this.schedulePreload();
  }

  private schedulePreload(): void {
    if (!this.enabled || this.preloadTimer !== null || this.failed) return;
    const set = this.d.setTimer ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
    this.preloadTimer = set(() => {
      void this.getEngine().then((e) => e?.preload(['piano', 'timpani', 'drums', 'strings']).catch(() => undefined));
    }, 2500);
  }

  private async getEngine(): Promise<EngineLike | null> {
    if (this.engine) return this.engine;
    if (this.failed) return null;
    this.enginePromise ??= this.d
      .makeEngine({ tier: this.d.tier(), volume: this.settings.volume, pianoSet: this.settings.pianoSet })
      .then((e) => {
        this.engine = e;
        return e;
      })
      .catch(() => {
        this.failed = true;
        return null;
      });
    return this.enginePromise;
  }

  // ---- game hooks
  setTheme(theme: ThemeId | null): void {
    this.theme = theme;
    this.director.setTheme(theme, this.d.now());
    this.schedulePreload();
  }
  setCombat(on: boolean): void {
    this.director.setCombat(on, this.d.now());
  }
  setMoment(m: Moment): void {
    this.director.setMoment(m, this.d.now());
  }
  /** A loud effect played: dip the music for a moment. */
  duckForSfx(spec?: DuckSpec): void {
    this.engine?.duckForSfx(spec);
  }

  private ambience(): void {
    this.d.ambienceDuck?.(this.piece !== null || this.sting !== null);
  }

  private backend(): DirectorBackend {
    const now = () => this.d.now();
    return {
      startPiece: (id, fade) => {
        const tok = ++this.pieceTok;
        probe('piece', { id, fade });
        void (async () => {
          try {
            const engine = await this.getEngine();
            if (!engine || tok !== this.pieceTok) throw new Error('no engine');
            const src = await this.source(id);
            if (!src || tok !== this.pieceTok) throw new Error('no source');
            const def = pieceById(id);
            const layer = await engine.startPiece(src, {
              humanize: this.settings.humanize && (def?.humanize ?? true),
              seed: hashSeed(id),
              fade,
              gain: def?.gain ?? 1,
              onEnd: () => {
                if (tok === this.pieceTok) {
                  this.piece = null;
                  this.ambience();
                  this.director.pieceEnded(now());
                }
              },
            });
            if (!layer) throw new Error('no layer');
            if (tok !== this.pieceTok) {
              layer.stop(0.3);
              return;
            }
            this.piece = layer;
            this.pieceKey = estimateKey(layer.score?.notes ?? []);
            if (this.duck < 1) layer.duck(this.duck, 0.3);
            this.ambience();
          } catch {
            if (tok === this.pieceTok) {
              this.piece = null;
              this.director.pieceEnded(now());
            }
          }
        })();
      },
      stopPiece: (fade) => {
        probe('stopPiece', { fade });
        this.pieceTok++;
        this.piece?.stop(fade);
        this.piece = null;
        this.duck = 1;
        this.ambience();
      },
      duckPiece: (gain, seconds) => {
        probe('duckPiece', { gain, seconds });
        this.duck = gain;
        this.piece?.duck(gain, seconds);
      },
      startCombat: (fade) => {
        probe('combatOn', { fade });
        const tok = ++this.combatTok;
        void (async () => {
          const engine = await this.getEngine();
          if (!engine || tok !== this.combatTok) return;
          const layer = await engine.startCombat(hashSeed(String(this.theme)), fade, combatRoot(this.pieceKey)).catch(() => null);
          if (!layer) return;
          if (tok !== this.combatTok) layer.stop(0.5);
          else this.combat = layer;
        })();
      },
      stopCombat: (fade) => {
        probe('combatOff', { fade });
        this.combatTok++;
        this.combat?.stop(fade);
        this.combat = null;
      },
      sting: (kind) => {
        probe('sting', { kind });
        void (async () => {
          try {
            const engine = await this.getEngine();
            if (!engine) throw new Error('no engine');
            const layer = await engine.startSting(kind, () => {
              this.sting = null;
              this.ambience();
              this.director.stingEnded(now());
            });
            if (!layer) throw new Error('no layer');
            this.sting = layer;
            this.ambience();
          } catch {
            this.director.stingEnded(now());
          }
        })();
      },
    };
  }

  private async source(id: string): Promise<PieceSource | null> {
    if (id.startsWith('custom:')) {
      const bytes = await this.store.get(id).catch(() => null);
      return bytes ? { kind: 'bytes', bytes } : null;
    }
    return pieceById(id) ? { kind: 'url', file: `midi/${id}.mid` } : null;
  }

  // ---- settings
  private apply(): void {
    this.d.sfxVolume?.(this.settings.sfxVolume);
  }
  private commit(): void {
    saveSettings(this.d.storage, this.settings);
    this.emit();
  }
  private emit(): void {
    for (const l of this.listeners) l();
  }

  panel(): MusicPanelApi {
    return {
      state: () => this.panelState(),
      setEnabled: (on) => {
        this.settings.enabled = on;
        this.director.setEnabled(on, this.d.now());
        if (on) this.schedulePreload();
        this.commit();
      },
      setVolume: (v) => {
        this.settings.volume = Math.min(1, Math.max(0, v));
        this.engine?.setVolume(this.settings.volume);
        this.commit();
      },
      setSfxVolume: (v) => {
        this.settings.sfxVolume = Math.min(1, Math.max(0, v));
        this.d.sfxVolume?.(this.settings.sfxVolume);
        this.commit();
      },
      setHumanize: (on) => {
        this.settings.humanize = on;
        this.commit();
      },
      setShowTrackNames: (on) => {
        this.settings.showTrackNames = on;
        this.commit();
      },
      next: () => this.director.next(this.d.now()),
      assign: (slot, value) => {
        if (value === 'auto') delete this.settings.assign[slot];
        else this.settings.assign[slot] = value;
        this.commit();
      },
      setShuffle: (id, on) => {
        const s = new Set(this.settings.shuffleCustom);
        if (on) s.add(id);
        else s.delete(id);
        this.settings.shuffleCustom = [...s];
        this.commit();
      },
      addFile: async (name, bytes) => {
        const r = await importCustom(this.store, name, bytes, async (b) => (await import('./midi')).parseMidi(b), this.customs);
        if (r.ok && r.meta) {
          this.customs = [...this.customs, r.meta];
          this.settings.shuffleCustom = [...this.settings.shuffleCustom, r.meta.id];
          this.commit();
        }
        return r;
      },
      removeCustom: async (id) => {
        await this.store.remove(id).catch(() => undefined);
        this.customs = this.customs.filter((c) => c.id !== id);
        this.settings.shuffleCustom = this.settings.shuffleCustom.filter((x) => x !== id);
        for (const slot of SLOTS) if (this.settings.assign[slot] === id) delete this.settings.assign[slot];
        this.commit();
      },
      subscribe: (fn) => {
        this.listeners.add(fn);
        return () => void this.listeners.delete(fn);
      },
    };
  }

  panelState(): MusicPanelState {
    return {
      enabled: this.enabled,
      tier: this.d.tier(),
      volume: this.settings.volume,
      sfxVolume: this.settings.sfxVolume,
      humanize: this.settings.humanize,
      showTrackNames: this.settings.showTrackNames,
      nowPlaying: this.trackInfo(this.director.current?.id),
      slots: SLOTS.map((slot) => ({
        slot,
        value: this.settings.assign[slot] ?? 'auto',
        gap: resolvePlaylist(slot, this.settings, this.customs).length === 0,
        placeholder: PLACEHOLDER_SLOTS.includes(slot),
      })),
      pieces: [
        ...PIECES.map((p) => ({ id: p.id, title: p.title, composer: p.composer, custom: false, shuffle: false })),
        ...this.customs.map((c) => ({ id: c.id, title: c.name, composer: 'Your file', custom: true, shuffle: this.settings.shuffleCustom.includes(c.id) })),
      ],
      maxKB: 512,
    };
  }

  stats(): ReturnType<EngineLike['stats']> | null {
    return this.engine?.stats() ?? null;
  }

  dispose(): void {
    const clear = this.d.clearTimer ?? ((h: unknown) => globalThis.clearInterval(h as number));
    if (this.timer !== null) clear(this.timer);
    if (this.preloadTimer !== null) clear(this.preloadTimer);
    this.timer = this.preloadTimer = null;
    this.pieceTok++;
    this.combatTok++;
    this.engine?.dispose();
    this.engine = null;
  }
}

const DEFAULTS: DirectorConfig = { gapMin: 60, gapMax: 120, firstDelay: [6, 16], afterCombat: [14, 26], duck: MIX.pieceUnderCombat };

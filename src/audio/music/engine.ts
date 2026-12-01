/**
 * The heavy half of the music system, loaded lazily (dynamic import) after the floor is playable: manifest and sample
 * loading with a decoded-memory budget, the shared reverb, buses and ducking, piece/combat/sting layers.
 * Native Web Audio nodes only; no per-sample JS.
 */
import { createImpulse } from '../synth';
import { clamp } from '../helpers';
import { duckEnvelope, type DuckSpec } from '../mix';
import { probe } from '../probe';
import { combatLayer, defeatSting, victorySting } from './generated';
import { prepareScore } from './humanize';
import { decodedBytes, programToInstrument, selectSamples } from './instruments';
import { parseMidi } from './midi';
import { ScorePlayer, type Timer } from './player';
import { Sampler, type Bank } from './sampler';
import type { InstrumentId, MusicManifest, QualityTier, Score } from './types';

/** Defeat sting: the opening of Chopin's Funeral March, relative to the music base URL. */
export const DEFEAT_STING_FILE = 'midi/chopin_funeral_march_sting.mid';

export const TIER_LIMITS: Record<QualityTier, { budgetMB: number; voices: number; reverb: 'convolver' | 'off'; reverbSeconds: number; releaseSamples: boolean; softFilter: boolean; fetchConcurrency: number }> = {
  low: { budgetMB: 6, voices: 24, reverb: 'off', reverbSeconds: 0, releaseSamples: false, softFilter: false, fetchConcurrency: 2 },
  medium: { budgetMB: 21, voices: 40, reverb: 'convolver', reverbSeconds: 1.5, releaseSamples: true, softFilter: true, fetchConcurrency: 4 },
  high: { budgetMB: 21, voices: 48, reverb: 'convolver', reverbSeconds: 2.2, releaseSamples: true, softFilter: true, fetchConcurrency: 6 },
};

export interface EngineEnv {
  ctx: AudioContext;
  /** Where the music bus plugs in (the game's music input before the limiter). */
  out: AudioNode;
  tier: QualityTier;
  /** Absolute or relative URL of public/assets/music/ with trailing slash. */
  baseUrl: string;
  fetchFn?: typeof fetch;
  timer?: Timer;
  pianoSet?: 'piano' | 'pianoFluid';
  reverb?: boolean;
  volume?: number;
}

export type PieceSource = { kind: 'url'; file: string } | { kind: 'bytes'; bytes: ArrayBuffer };

export interface Layer {
  readonly score: Score;
  player: ScorePlayer;
  bus: GainNode;
  /** Fade out over `fade` seconds, then stop everything. */
  stop(fade: number): void;
  duck(gain: number, seconds: number): void;
}

export interface EngineStats {
  tier: QualityTier;
  loadedMB: number;
  budgetMB: number;
  loaded: Record<string, number>;
  voices: number;
  scheduled: number;
  stolen: number;
  missed: number;
  tickMsAvg: number;
  tickMsWorst: number;
  reverb: boolean;
}

export class MusicEngine {
  readonly ctx: AudioContext;
  private env: EngineEnv;
  private manifest: MusicManifest | null = null;
  readonly banks = new Map<InstrumentId, Bank>();
  private loading = new Map<InstrumentId, Promise<boolean>>();
  private loadedBytes = new Map<InstrumentId, number>();
  private decoders = new Map<number, BaseAudioContext>();
  private busIn: GainNode;
  private sfxDuck: GainNode;
  private volumeNode: GainNode;
  private reverbSend: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbOn: boolean;
  private layers = new Set<Layer>();
  private pianoSet: 'piano' | 'pianoFluid';
  private sampleCount = { scheduled: 0, stolen: 0, missed: 0 };
  private samplers = new Set<Sampler>();
  disposed = false;

  constructor(env: EngineEnv) {
    this.env = env;
    this.ctx = env.ctx;
    this.pianoSet = env.pianoSet ?? 'piano';
    this.reverbOn = env.reverb ?? TIER_LIMITS[env.tier].reverb !== 'off';
    this.busIn = env.ctx.createGain();
    this.sfxDuck = env.ctx.createGain();
    this.volumeNode = env.ctx.createGain();
    this.volumeNode.gain.value = env.volume ?? 1;
    this.busIn.connect(this.sfxDuck);
    this.sfxDuck.connect(this.volumeNode);
    this.volumeNode.connect(env.out);
    if (TIER_LIMITS[env.tier].reverb !== 'off') {
      const conv = env.ctx.createConvolver();
      conv.buffer = createImpulse(env.ctx, TIER_LIMITS[env.tier].reverbSeconds);
      const send = env.ctx.createGain();
      send.gain.value = this.reverbOn ? 1 : 0;
      const ret = env.ctx.createGain();
      ret.gain.value = 0.45;
      send.connect(conv);
      conv.connect(ret);
      ret.connect(this.busIn);
      this.reverbSend = send;
      this.reverbNode = conv;
    }
  }

  get tier(): QualityTier {
    return this.env.tier;
  }

  setVolume(v: number): void {
    this.volumeNode.gain.setTargetAtTime(clamp(v, 0, 1) ** 2, this.ctx.currentTime, 0.05);
  }
  setReverb(on: boolean): void {
    this.reverbOn = on;
    if (this.reverbSend) this.reverbSend.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.1);
  }
  setPianoSet(set: 'piano' | 'pianoFluid'): void {
    this.pianoSet = set;
  }
  /** Sidechain-style dip under an important effect: down fast, hold, ease back. Keeps the deepest of overlapping ducks. */
  duckForSfx(spec: DuckSpec = { gain: 0.5, hold: 0.15, release: 0.45 }): void {
    const t = this.ctx.currentTime;
    const p = this.sfxDuck.gain;
    const e = duckEnvelope(spec);
    const cur = Math.min(1, Math.max(0, p.value));
    const floor = Math.min(e.gain, cur);
    p.cancelScheduledValues(t);
    p.setTargetAtTime(floor, t, e.attack / 3);
    p.setTargetAtTime(1, t + e.attack + e.hold, e.release / 3);
  }

  // ------------------------------------------------------------------ loading

  private async fetchBuf(path: string): Promise<ArrayBuffer> {
    const f = this.env.fetchFn ?? fetch;
    const r = await f(this.env.baseUrl + path);
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.arrayBuffer();
  }

  private decoder(rate: number): BaseAudioContext {
    // Decode at the sample's own rate: decodeAudioData resamples to its context's rate, so the main context
    // (44.1/48 kHz) would cost 1.5x the memory the manifest promises.
    let d = this.decoders.get(rate);
    if (!d) {
      try {
        d = new OfflineAudioContext(1, 1, rate);
      } catch {
        d = this.ctx;
      }
      this.decoders.set(rate, d);
    }
    return d;
  }

  private decode(data: ArrayBuffer, rate: number): Promise<AudioBuffer> {
    const d = this.decoder(rate);
    return new Promise((resolve, reject) => {
      const p = d.decodeAudioData(data, resolve, reject);
      if (p && typeof p.then === 'function') p.then(resolve, reject);
    });
  }

  async init(): Promise<MusicManifest> {
    if (this.manifest) return this.manifest;
    this.manifest = JSON.parse(new TextDecoder().decode(await this.fetchBuf('manifest.json'))) as MusicManifest;
    return this.manifest;
  }

  get loadedMB(): number {
    let b = 0;
    for (const v of this.loadedBytes.values()) b += v;
    return b / 1048576;
  }

  /** Loads one instrument if it fits the tier's decoded-memory budget. Resolves false when skipped or failed. */
  ensure(id: InstrumentId): Promise<boolean> {
    if (this.banks.has(id)) return Promise.resolve(true);
    const pending = this.loading.get(id);
    if (pending) return pending;
    const p = this.loadInstrument(id).catch(() => false);
    this.loading.set(id, p);
    void p.then(() => this.loading.delete(id));
    return p;
  }

  private async loadInstrument(id: InstrumentId): Promise<boolean> {
    const m = await this.init();
    const meta = m.instruments[id];
    if (!meta) return false;
    const tier = this.env.tier;
    const samples = selectSamples(id, meta, tier);
    const rel = tier === 'low' ? [] : (meta.release ?? []);
    const bytes = decodedBytes(samples, meta.rate) + rel.reduce((s, r) => s + r.dur * meta.rate * 4, 0);
    const budget = TIER_LIMITS[tier].budgetMB * 1048576;
    let used = 0;
    for (const v of this.loadedBytes.values()) used += v;
    const essential = id === this.pianoSet;
    if (!essential && used + bytes > budget) return false;
    const buffers = new Map<string, AudioBuffer>();
    const files = [...samples.map((s) => s.file), ...rel.map((r) => r.file)];
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < files.length && !this.disposed) {
        const file = files[next++]!;
        const raw = await this.fetchBuf(file);
        buffers.set(file, await this.decode(raw, meta.rate));
      }
    };
    await Promise.all(Array.from({ length: TIER_LIMITS[tier].fetchConcurrency }, worker));
    if (this.disposed) return false;
    this.banks.set(id, { id, meta: { ...meta, release: rel }, samples, buffers });
    this.loadedBytes.set(id, bytes);
    return true;
  }

  /** The instruments a score needs (GM programs mapped), always including the kit when it has drums. */
  neededInstruments(score: Score): InstrumentId[] {
    const ids = new Set<InstrumentId>();
    for (const n of score.notes) {
      if (n.drum) ids.add('drums');
      else ids.add(programToInstrument(n.program, this.pianoSet));
    }
    return [...ids];
  }

  private samplerOptions(maxVoices?: number) {
    const lim = TIER_LIMITS[this.env.tier];
    return { maxVoices: maxVoices ?? lim.voices, pianoSet: this.pianoSet, releaseSamples: lim.releaseSamples, softFilter: lim.softFilter } as const;
  }

  // ------------------------------------------------------------------ layers

  async loadScore(src: PieceSource): Promise<Score> {
    const bytes = src.kind === 'bytes' ? src.bytes : await this.fetchBuf(src.file);
    return parseMidi(new Uint8Array(bytes));
  }

  async preload(ids: InstrumentId[]): Promise<void> {
    for (const id of ids) await this.ensure(id);
  }

  /** Starts a prepared score on its own bus. Loads whatever instruments it needs first. */
  async startScore(score: Score, o: { loop: boolean; fade: number; gain: number; voices?: number; onEnd?: () => void; send?: number; kind?: string }): Promise<Layer | null> {
    if (this.disposed) return null;
    await Promise.all(this.neededInstruments(score).map((id) => this.ensure(id)));
    if (this.disposed) return null;
    const ctx = this.ctx;
    const bus = ctx.createGain();
    const t = ctx.currentTime;
    bus.gain.setValueAtTime(0, t);
    bus.gain.linearRampToValueAtTime(1, t + Math.max(0.05, o.fade));
    const duckNode = ctx.createGain();
    bus.connect(duckNode);
    duckNode.connect(this.busIn);
    if (this.reverbSend && o.send !== 0) {
      const send = ctx.createGain();
      send.gain.value = o.send ?? 0.3;
      bus.connect(send);
      send.connect(this.reverbSend);
    }
    const sampler = new Sampler(ctx, bus, this.banks, this.samplerOptions(o.voices));
    this.samplers.add(sampler);
    const player = new ScorePlayer(ctx, sampler, score, { loop: o.loop, gain: o.gain, ...(o.onEnd ? { onEnd: o.onEnd } : {}), ...(this.env.timer ? { timer: this.env.timer } : {}) });
    let done = false;
    const layer: Layer = {
      score,
      player,
      bus,
      stop: (fade: number) => {
        if (done) return;
        done = true;
        const now = ctx.currentTime;
        try {
          bus.gain.cancelScheduledValues(now);
          bus.gain.setValueAtTime(bus.gain.value, now);
          bus.gain.linearRampToValueAtTime(0, now + Math.max(0.02, fade));
        } catch {
          /* ignore */
        }
        player.stop();
        globalThis.setTimeout(() => {
          this.sampleCount.scheduled += sampler.scheduled;
          this.sampleCount.stolen += sampler.stolen;
          this.sampleCount.missed += sampler.missed;
          this.samplers.delete(sampler);
          this.layers.delete(layer);
          try {
            bus.disconnect();
            duckNode.disconnect();
          } catch {
            /* ignore */
          }
          sampler.dispose();
        }, fade * 1000 + 400);
      },
      duck: (gain: number, seconds: number) => {
        const p = duckNode.gain;
        p.cancelScheduledValues(ctx.currentTime);
        p.setTargetAtTime(gain, ctx.currentTime, Math.max(0.05, seconds / 3));
      },
    };
    this.layers.add(layer);
    probe('layer', { kind: o.kind ?? 'piece', name: score.name ?? '', bpm: score.bpm, node: duckNode, bus });
    player.start();
    return layer;
  }

  async startPiece(src: PieceSource, o: { humanize: boolean; seed: number; fade: number; gain: number; onEnd: () => void }): Promise<Layer | null> {
    const raw = await this.loadScore(src);
    const score = prepareScore(raw, { enabled: o.humanize, seed: o.seed });
    return this.startScore(score, { loop: false, fade: o.fade, gain: o.gain, onEnd: o.onEnd, kind: 'piece' });
  }

  startCombat(seed: number, fade: number, root?: number): Promise<Layer | null> {
    return this.startScore(prepareScore(combatLayer(seed, root), { enabled: false, seed }), { loop: true, fade, gain: 0.85, voices: this.env.tier === 'low' ? 10 : 16, send: 0.12, kind: 'combat' });
  }

  async startSting(kind: 'victory' | 'defeat', onEnd: () => void): Promise<Layer | null> {
    if (kind === 'defeat') {
      // The opening of Chopin's Funeral March (built by tools/audio/build-music.mjs); the generated sting is the fallback.
      try {
        const raw = await this.loadScore({ kind: 'url', file: DEFEAT_STING_FILE });
        if (raw.notes.length > 8) return await this.startScore(prepareScore(raw, { enabled: true, seed: 1 }), { loop: false, fade: 0.05, gain: 0.9, onEnd, kind: 'sting' });
      } catch {
        /* file missing or unreadable: fall through to the generated sting */
      }
    }
    const s = kind === 'victory' ? victorySting() : defeatSting();
    return this.startScore(prepareScore(s, { enabled: false, seed: 1 }), { loop: false, fade: 0.05, gain: 0.9, onEnd, kind: 'sting' });
  }

  stats(): EngineStats {
    let voices = 0, scheduled = this.sampleCount.scheduled, stolen = this.sampleCount.stolen, missed = this.sampleCount.missed;
    let tick = 0, ticks = 0, worst = 0;
    const t = this.ctx.currentTime;
    for (const s of this.samplers) {
      voices += s.activeAt(t);
      scheduled += s.scheduled;
      stolen += s.stolen;
      missed += s.missed;
    }
    for (const l of this.layers) {
      tick += l.player.tickMs;
      ticks += l.player.ticks;
      worst = Math.max(worst, l.player.worstTickMs);
    }
    const loaded: Record<string, number> = {};
    for (const [id, b] of this.loadedBytes) loaded[id] = +(b / 1048576).toFixed(2);
    return {
      tier: this.env.tier,
      loadedMB: +this.loadedMB.toFixed(2),
      budgetMB: TIER_LIMITS[this.env.tier].budgetMB,
      loaded,
      voices,
      scheduled,
      stolen,
      missed,
      tickMsAvg: ticks ? tick / ticks : 0,
      tickMsWorst: worst,
      reverb: !!this.reverbSend && this.reverbOn,
    };
  }

  dispose(): void {
    this.disposed = true;
    for (const l of [...this.layers]) l.stop(0.05);
    try {
      this.busIn.disconnect();
      this.reverbNode?.disconnect();
    } catch {
      /* ignore */
    }
    this.banks.clear();
  }
}

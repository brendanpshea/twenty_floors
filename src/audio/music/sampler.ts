/**
 * Sampler on native Web Audio nodes only: one AudioBufferSourceNode + gain envelope per note (plus a lowpass for soft
 * notes), playbackRate for pitch between sampled notes. All timing is absolute audio-clock time, scheduled ahead.
 */
import { clamp } from '../helpers';
import { drumHit, pickRelease, pickSample, programToInstrument } from './instruments';
import type { InstrumentId, InstrumentMeta, NoteEvent, SampleMeta } from './types';
import { VoicePool } from './voices';

export interface Bank {
  id: InstrumentId;
  meta: InstrumentMeta;
  /** The samples actually loaded for this tier. */
  samples: SampleMeta[];
  buffers: Map<string, AudioBuffer>;
}

export interface SamplerOptions {
  maxVoices: number;
  /** Which piano set GM programs 0-7 use. */
  pianoSet: 'piano' | 'pianoFluid';
  /** Play a quiet key-release sample at note-off (piano). */
  releaseSamples: boolean;
  /** Soft notes get a lowpass. */
  softFilter: boolean;
  /** Per-instrument loudness trim. */
  levels?: Partial<Record<InstrumentId, number>>;
}

interface Voice {
  start: number;
  end: number;
  src: AudioBufferSourceNode;
  gain: GainNode;
}

const RELEASE_TAU: Record<string, number> = { piano: 0.16, sustain: 0.09, pluck: 0.25, perc: 0, drums: 0 };
export const DEFAULT_LEVELS: Record<InstrumentId, number> = {
  piano: 0.9,
  pianoFluid: 0.8,
  harp: 0.8,
  organ: 0.5,
  strings: 0.55,
  horn: 0.55,
  flute: 0.6,
  choir: 0.5,
  timpani: 0.8,
  drums: 0.7,
};

export class Sampler {
  private readonly pool: VoicePool<Voice>;
  /** Total notes scheduled (for the preview's counters). */
  scheduled = 0;
  /** Notes skipped because their instrument is not loaded. */
  missed = 0;
  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly dest: AudioNode,
    private readonly banks: ReadonlyMap<InstrumentId, Bank>,
    readonly opts: SamplerOptions,
  ) {
    this.pool = new VoicePool<Voice>(opts.maxVoices, (v, at) => this.cut(v, at));
  }

  get stolen(): number {
    return this.pool.stolen;
  }
  activeAt(t: number): number {
    return this.pool.active(t);
  }

  /** Instrument that will actually play this program: the wanted one, else the nearest loaded one. */
  resolve(program: number): InstrumentId | null {
    const want = programToInstrument(program, this.opts.pianoSet);
    if (this.banks.has(want)) return want;
    const order: InstrumentId[] = ['strings', 'organ', 'piano', 'pianoFluid', 'harp'];
    for (const id of order) if (this.banks.has(id)) return id;
    return null;
  }

  note(n: NoteEvent, at: number, gainScale = 1): void {
    if (n.drum) return this.drum(n, at, gainScale);
    const id = this.resolve(n.program);
    const bank = id ? this.banks.get(id) : undefined;
    if (!id || !bank) {
      this.missed++;
      return;
    }
    const pick = pickSample(bank.samples, n.midi, n.vel);
    const buf = pick ? bank.buffers.get(pick.sample.file) : undefined;
    if (!pick || !buf) {
      this.missed++;
      return;
    }
    const ctx = this.ctx;
    const kind = bank.meta.kind;
    const level = (this.opts.levels?.[id] ?? DEFAULT_LEVELS[id]) * gainScale;
    const peak = level * (0.25 + 0.75 * Math.pow(n.vel, 1.3));
    const hold = Math.max(0.05, n.end - n.t);
    const natural = (pick.sample.dur - (pick.sample.loopStart ? 0 : 0)) / pick.rate;
    const tau = RELEASE_TAU[kind] ?? 0.1;
    const looped = pick.sample.loopStart !== undefined && pick.sample.loopEnd !== undefined;
    const endAt = at + hold;
    const stopAt = looped ? endAt + tau * 6 + 0.05 : kind === 'perc' || kind === 'pluck' ? at + natural + 0.05 : Math.min(at + natural + 0.05, endAt + tau * 6 + 0.05);

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = pick.rate;
    if (looped) {
      src.loop = true;
      src.loopStart = pick.sample.loopStart!;
      src.loopEnd = pick.sample.loopEnd!;
    }
    const g = ctx.createGain();
    const attack = kind === 'sustain' ? 0.06 : 0.004;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + attack);
    if (tau > 0) {
      g.gain.setValueAtTime(peak, Math.max(at + attack, endAt));
      g.gain.setTargetAtTime(0, Math.max(at + attack, endAt), tau);
    }
    let head: AudioNode = src;
    if (this.opts.softFilter && n.vel < 0.4) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400 + n.vel * 9000;
      lp.Q.value = 0.3;
      head.connect(lp);
      head = lp;
    }
    head.connect(g);
    g.connect(this.dest);
    src.start(at);
    src.stop(stopAt);
    const voice: Voice = { start: at, end: Math.min(stopAt, endAt + tau * 3), src, gain: g };
    src.onended = () => {
      try {
        g.disconnect();
        if (head !== src) head.disconnect();
      } catch {
        /* already gone */
      }
    };
    this.pool.add(voice);
    this.scheduled++;

    if (this.opts.releaseSamples && kind === 'piano') {
      const rel = pickRelease(bank.meta.release, n.midi);
      const rb = rel ? bank.buffers.get(rel.file) : undefined;
      if (rel && rb && hold > 0.25) {
        const rs = ctx.createBufferSource();
        rs.buffer = rb;
        rs.playbackRate.value = Math.pow(2, (n.midi - rel.note) / 12);
        const rg = ctx.createGain();
        rg.gain.value = 0.12 * level * n.vel;
        rs.connect(rg);
        rg.connect(this.dest);
        rs.start(endAt);
        rs.onended = () => {
          try {
            rg.disconnect();
          } catch {
            /* ignore */
          }
        };
      }
    }
  }

  private drum(n: NoteEvent, at: number, gainScale: number): void {
    const bank = this.banks.get('drums');
    if (!bank) {
      this.missed++;
      return;
    }
    const hit = drumHit(n.midi);
    const s = bank.samples.find((x) => x.name === hit.name);
    const buf = s ? bank.buffers.get(s.file) : undefined;
    if (!s || !buf) {
      this.missed++;
      return;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = hit.rate;
    const g = this.ctx.createGain();
    const peak = (this.opts.levels?.drums ?? DEFAULT_LEVELS.drums) * hit.gain * gainScale * (0.3 + 0.7 * n.vel);
    g.gain.setValueAtTime(peak, at);
    const len = Math.min(s.dur / hit.rate, hit.cut ?? s.dur);
    if (hit.cut) {
      g.gain.setValueAtTime(peak, at + hit.cut * 0.4);
      g.gain.linearRampToValueAtTime(0, at + hit.cut);
    }
    src.connect(g);
    g.connect(this.dest);
    src.start(at);
    src.stop(at + len + 0.05);
    src.onended = () => {
      try {
        g.disconnect();
      } catch {
        /* ignore */
      }
    };
    this.pool.add({ start: at, end: at + len, src, gain: g });
    this.scheduled++;
  }

  /** Quick fade of one voice at `at` (voice stealing). */
  private cut(v: Voice, at: number): void {
    try {
      const t = Math.max(at, 0);
      v.gain.gain.cancelScheduledValues(t);
      v.gain.gain.setTargetAtTime(0, t, 0.015);
      v.src.stop(t + 0.12);
    } catch {
      /* already stopped */
    }
  }

  dispose(): void {
    this.pool.clear();
  }
}

/** Seconds of lookahead the player keeps scheduled. */
export const clampVoices = (n: number): number => clamp(Math.floor(n), 4, 96);

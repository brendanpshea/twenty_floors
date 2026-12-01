/**
 * Recorded layers under the synth recipes (CC0 clips built by tools/audio/build-sfx.mjs from sfxSamples.json).
 * Loaded lazily by group; until a group has arrived (or if decoding fails) the synth recipe plays alone.
 */
import { clamp, dbToGain, type Rng } from './helpers';
import { RECIPES } from './recipes';
import table from './sfxSamples.json';
import type { SfxId } from './types';

export type SampleGroup = 'ui' | 'world' | 'combat';
export const SAMPLE_GROUPS: readonly SampleGroup[] = ['ui', 'world', 'combat'];

/** Level of a peak-normalised (-1 dBFS) clip at the sfx bus so that, after the master trim (-4.4 dB), it lands near the recipe's peakDb. */
export const MASTER_TRIM_DB = -4.4;
export const sampleGainDb = (peakDb: number, offset = 0): number => peakDb - MASTER_TRIM_DB + 1 + offset;

export interface SampleEntry {
  group: SampleGroup;
  /** Linear gain of the clip on the sfx bus. */
  gain: number;
  /** Multiplier for the synth recipe played underneath. */
  proc: number;
  files: string[];
}

interface RawEntry { db: number; proc: number; files: { out: string }[] }

export const SAMPLE_TABLE: Partial<Record<SfxId, SampleEntry>> = (() => {
  const out: Partial<Record<SfxId, SampleEntry>> = {};
  for (const group of SAMPLE_GROUPS) {
    const g = (table as unknown as Record<string, Record<string, RawEntry>>)[group] ?? {};
    for (const [id, e] of Object.entries(g)) {
      const recipe = RECIPES[id as SfxId];
      if (!recipe) continue;
      out[id as SfxId] = { group, gain: dbToGain(sampleGainDb(recipe.peakDb, e.db)), proc: e.proc, files: e.files.map((f) => f.out) };
    }
  }
  return out;
})();

/** Ids whose first play should pull the combat set in. */
export const groupOf = (id: SfxId): SampleGroup | null => SAMPLE_TABLE[id]?.group ?? null;

export class SampleBank {
  private buffers = new Map<string, AudioBuffer>();
  private loading = new Map<SampleGroup, Promise<void>>();
  private last = new Map<SfxId, number>();
  disposed = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly baseUrl: string,
    private readonly fetchFn: typeof fetch | undefined = typeof fetch === 'function' ? fetch : undefined,
  ) {}

  has(group: SampleGroup): boolean {
    return this.loading.has(group);
  }

  /** Fetch and decode a group once; failures leave the synth fallback in place. */
  load(group: SampleGroup): Promise<void> {
    const cur = this.loading.get(group);
    if (cur) return cur;
    const f = this.fetchFn;
    const p = (async () => {
      if (!f) return;
      const names = new Set<string>();
      for (const e of Object.values(SAMPLE_TABLE)) if (e && e.group === group) for (const n of e.files) names.add(n);
      await Promise.all(
        [...names].map(async (n) => {
          try {
            const r = await f(`${this.baseUrl}${n}.ogg`);
            if (!r.ok) return;
            const buf = await this.ctx.decodeAudioData(await r.arrayBuffer());
            if (!this.disposed) this.buffers.set(n, buf);
          } catch {
            /* unsupported format or network: synth only */
          }
        }),
      );
    })();
    this.loading.set(group, p);
    return p;
  }

  /** The synth multiplier to use for `id` (1 when no clip is ready). Starts the clip when one is. */
  play(id: SfxId, ctx: BaseAudioContext, dest: AudioNode, t: number, rng: Rng, o: { gain: number; pan: number; pitch: number }): number {
    const e = SAMPLE_TABLE[id];
    if (!e) return 1;
    const ready = e.files.filter((n) => this.buffers.has(n));
    if (!ready.length) return 1;
    // avoid the same variant twice in a row
    const prev = this.last.get(id) ?? -1;
    let k = Math.floor(rng() * ready.length);
    if (ready.length > 1 && k === prev) k = (k + 1) % ready.length;
    this.last.set(id, k);
    const src = ctx.createBufferSource();
    src.buffer = this.buffers.get(ready[k]!)!;
    src.playbackRate.value = clamp(o.pitch * (1 + (rng() - 0.5) * 0.08), 0.5, 2);
    const g = ctx.createGain();
    g.gain.value = e.gain * o.gain;
    src.connect(g);
    let tail: AudioNode = g;
    if (o.pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(o.pan, -1, 1);
      g.connect(p);
      tail = p;
    }
    tail.connect(dest);
    src.onended = () => {
      try {
        src.disconnect();
        g.disconnect();
        if (tail !== g) tail.disconnect();
      } catch {
        /* ignore */
      }
    };
    src.start(t);
    return e.proc;
  }

  dispose(): void {
    this.disposed = true;
    this.buffers.clear();
  }
}

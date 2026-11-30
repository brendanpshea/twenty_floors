/**
 * Plays a prepared Score through a Sampler with a lookahead timer, so frame rate never affects timing.
 * `ScoreCursor` is the pure part (which notes fall in the next window, with looping).
 */
import type { Sampler } from './sampler';
import type { NoteEvent, Score } from './types';

export class ScoreCursor {
  private i = 0;
  private lap = 0;
  readonly length: number;
  constructor(
    private readonly score: Score,
    private readonly loop: boolean,
    /** Loop length; defaults to the score duration rounded up to a whole bar. */
    loopLength?: number,
  ) {
    const bar = (60 / score.bpm) * score.beatsPerBar;
    this.length = loopLength ?? Math.max(bar, Math.ceil(score.duration / bar) * bar);
  }

  /** Notes whose (looped) onset is < `until` score-seconds. Each returned with its absolute score time. */
  take(until: number): { note: NoteEvent; time: number }[] {
    const out: { note: NoteEvent; time: number }[] = [];
    const notes = this.score.notes;
    if (notes.length === 0) return out;
    for (;;) {
      if (this.i >= notes.length) {
        if (!this.loop) break;
        this.i = 0;
        this.lap++;
      }
      const n = notes[this.i]!;
      const time = n.t + this.lap * this.length;
      if (time >= until) break;
      out.push({ note: n, time });
      this.i++;
    }
    return out;
  }

  /** True once a non-looping score has handed out every note. */
  get exhausted(): boolean {
    return !this.loop && this.i >= this.score.notes.length;
  }
  get endTime(): number {
    return this.score.duration;
  }
}

export interface Timer {
  set(fn: () => void, ms: number): unknown;
  clear(h: unknown): void;
}
export const realTimer: Timer = {
  set: (fn, ms) => globalThis.setInterval(fn, ms),
  clear: (h) => globalThis.clearInterval(h as number),
};

export const LOOKAHEAD = 0.7;
export const TICK_MS = 120;

export class ScorePlayer {
  private cursor: ScoreCursor;
  private startAt = 0;
  private handle: unknown = null;
  private running = false;
  private endNotified = false;
  /** CPU-ish: milliseconds spent in tick() in total and the worst single tick. */
  tickMs = 0;
  worstTickMs = 0;
  ticks = 0;
  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly sampler: Sampler,
    readonly score: Score,
    private readonly opts: { loop: boolean; gain: number; onEnd?: () => void; timer?: Timer; clock?: () => number; loopLength?: number },
  ) {
    this.cursor = new ScoreCursor(score, opts.loop, opts.loopLength);
  }

  get isRunning(): boolean {
    return this.running;
  }
  /** Seconds into the score. */
  position(): number {
    return this.ctx.currentTime - this.startAt;
  }

  start(delay = 0.15): void {
    if (this.running) return;
    this.running = true;
    this.startAt = this.ctx.currentTime + delay;
    this.tick();
    const timer = this.opts.timer ?? realTimer;
    this.handle = timer.set(() => this.tick(), TICK_MS);
  }

  tick(): void {
    if (!this.running) return;
    const t0 = this.opts.clock ? this.opts.clock() : typeof performance !== 'undefined' ? performance.now() : 0;
    const now = this.ctx.currentTime;
    const until = now + LOOKAHEAD - this.startAt;
    for (const { note, time } of this.cursor.take(until)) {
      const at = this.startAt + time;
      if (at < now - 0.05) continue; // fell behind (tab was throttled): drop rather than flam
      this.sampler.note({ ...note, end: note.end - note.t + time }, Math.max(at, now), this.opts.gain);
    }
    if (!this.opts.loop && this.cursor.exhausted && !this.endNotified && now > this.startAt + this.score.duration + 1.5) {
      this.endNotified = true;
      this.opts.onEnd?.();
    }
    const dt = (this.opts.clock ? this.opts.clock() : typeof performance !== 'undefined' ? performance.now() : 0) - t0;
    this.tickMs += dt;
    this.worstTickMs = Math.max(this.worstTickMs, dt);
    this.ticks++;
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    (this.opts.timer ?? realTimer).clear(this.handle);
    this.handle = null;
  }
}

/** Voice cap with oldest-note stealing. Pure bookkeeping; the sampler supplies `kill`. */
export interface PoolVoice {
  start: number;
  end: number;
}

export class VoicePool<V extends PoolVoice> {
  private voices: V[] = [];
  stolen = 0;
  constructor(
    readonly cap: number,
    private readonly kill: (v: V, at: number) => void,
  ) {}

  active(at: number): number {
    let n = 0;
    for (const v of this.voices) if (v.start <= at && v.end > at) n++;
    return n;
  }

  /** Registers a voice starting at v.start; steals the oldest active voices while over the cap. */
  add(v: V): void {
    this.voices = this.voices.filter((x) => x.end > v.start - 0.5);
    let act = this.voices.filter((x) => x.start <= v.start && x.end > v.start);
    while (act.length >= this.cap) {
      let oldest = act[0]!;
      for (const x of act) if (x.start < oldest.start) oldest = x;
      this.kill(oldest, v.start);
      oldest.end = v.start;
      this.stolen++;
      act = act.filter((x) => x !== oldest);
    }
    this.voices.push(v);
  }

  get size(): number {
    return this.voices.length;
  }
  clear(): void {
    this.voices = [];
  }
}

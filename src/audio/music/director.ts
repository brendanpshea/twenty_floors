/**
 * The music director: a small state machine deciding what plays when. It owns no audio; a backend does the work,
 * so the logic is testable with a fake. Time is whatever clock the caller passes (seconds).
 *
 * Pacing: a piece, then a gap of ambience only (60-120 s), then the next; never wall-to-wall. Fights duck the
 * piece and fade a percussion/low-strings layer in and out. Boss and finale get their own piece on repeat.
 * Victory and defeat cut to a short sting.
 */
import type { ThemeId } from '../../core/types';
import type { Rng } from '../helpers';
import { MIX, STING_CUT_FADE } from '../mix';
import type { Slot } from './pieces';

export type Moment = 'explore' | 'boss' | 'finale' | 'victory' | 'defeat';

export interface DirectorBackend {
  startPiece(pieceId: string, fade: number): void;
  stopPiece(fade: number): void;
  duckPiece(gain: number, seconds: number): void;
  startCombat(fade: number): void;
  stopCombat(fade: number): void;
  sting(kind: 'victory' | 'defeat'): void;
}

export interface DirectorConfig {
  gapMin: number;
  gapMax: number;
  /** Seconds before the first piece after entering a place. */
  firstDelay: [number, number];
  /** Quiet time after a fight ends before the next piece may start. */
  afterCombat: [number, number];
  duck: number;
}

export const DEFAULT_DIRECTOR: DirectorConfig = { gapMin: 60, gapMax: 120, firstDelay: [6, 16], afterCombat: [14, 26], duck: MIX.pieceUnderCombat };

export type Phase = 'off' | 'idle' | 'piece' | 'sting';

export class MusicDirector {
  private enabled = false;
  private theme: ThemeId | null = null;
  private moment: Moment = 'explore';
  private combat = false;
  phase: Phase = 'off';
  nextAt = 0;
  private cur: { id: string; slot: Slot } | null = null;
  private readonly changeFns = new Set<(c: { id: string; slot: Slot } | null) => void>();
  lastId: string | null = null;
  private lastEndAt = -1e9;

  /** The piece now playing (or starting), or null. */
  get current(): { id: string; slot: Slot } | null {
    return this.cur;
  }
  private setCurrent(c: { id: string; slot: Slot } | null): void {
    const same = this.cur?.id === c?.id && (this.cur === null) === (c === null);
    this.cur = c;
    if (!same) for (const f of this.changeFns) f(c);
  }
  /** Called whenever the current piece changes (started, ended, stopped). No polling needed. */
  onChange(fn: (c: { id: string; slot: Slot } | null) => void): () => void {
    this.changeFns.add(fn);
    return () => void this.changeFns.delete(fn);
  }

  constructor(
    private readonly backend: DirectorBackend,
    private readonly playlist: (slot: Slot) => readonly string[],
    private readonly rng: Rng,
    private readonly cfg: DirectorConfig = DEFAULT_DIRECTOR,
  ) {}

  private between(lo: number, hi: number): number {
    return lo + this.rng() * (hi - lo);
  }

  /** The playlist slot the current theme/moment points at. */
  slot(): Slot {
    if (this.moment === 'boss') return 'boss';
    if (this.moment === 'finale') return 'finale';
    return this.theme ?? 'hub';
  }

  get isCombat(): boolean {
    return this.combat;
  }
  get currentMoment(): Moment {
    return this.moment;
  }
  get currentTheme(): ThemeId | null {
    return this.theme;
  }

  setEnabled(on: boolean, now: number): void {
    if (on === this.enabled) return;
    this.enabled = on;
    if (!on) {
      this.backend.stopPiece(1.5);
      this.backend.stopCombat(1.5);
      this.setCurrent(null);
      this.phase = 'off';
      return;
    }
    this.phase = 'idle';
    this.nextAt = now + this.between(...this.cfg.firstDelay);
    if (this.combat) this.backend.startCombat(1);
  }

  /** null = title / hub. A new place resets the moment to plain exploration (boss/finale are set after entering). */
  setTheme(theme: ThemeId | null, now: number): void {
    if (theme === this.theme && this.moment !== 'victory' && this.moment !== 'defeat') return;
    const prevSlot = this.slot();
    this.theme = theme;
    if (this.moment === 'boss' || this.moment === 'victory' || this.moment === 'defeat') this.moment = 'explore';
    if (this.moment === 'finale' && theme !== 'lair') this.moment = 'explore';
    if (!this.enabled) return;
    if (this.phase === 'piece' && this.slot() !== prevSlot) {
      this.backend.stopPiece(3);
      this.setCurrent(null);
      this.phase = 'idle';
      this.lastEndAt = now;
      this.nextAt = now + this.between(...this.cfg.firstDelay);
    } else if (this.phase === 'idle') {
      this.nextAt = Math.max(this.nextAt, now + 4);
    }
    // After a sting the next theme change is a fresh start.
    if (this.phase === 'sting') return;
  }

  setMoment(m: Moment, now: number): void {
    if (m === this.moment) return;
    const prev = this.moment;
    this.moment = m;
    if (!this.enabled) return;
    if (m === 'victory' || m === 'defeat') {
      this.backend.stopPiece(STING_CUT_FADE);
      this.backend.stopCombat(STING_CUT_FADE);
      this.setCurrent(null);
      this.phase = 'sting';
      this.backend.sting(m);
      return;
    }
    if (m === 'boss' || m === 'finale') {
      if (this.phase === 'piece') this.backend.stopPiece(1.5);
      this.backend.stopCombat(1.5);
      this.setCurrent(null);
      this.phase = 'idle';
      this.nextAt = now + 1.2;
      return;
    }
    // Back to exploration.
    if (prev === 'boss' || prev === 'finale') {
      if (this.phase === 'piece') this.backend.stopPiece(3);
      this.setCurrent(null);
      this.phase = 'idle';
      this.lastEndAt = now;
      this.nextAt = now + this.between(this.cfg.gapMin * 0.4, this.cfg.gapMax * 0.5);
      if (this.combat) this.backend.startCombat(1.5);
    }
  }

  setCombat(on: boolean, now: number): void {
    if (on === this.combat) return;
    this.combat = on;
    if (!this.enabled) return;
    const bossy = this.moment === 'boss' || this.moment === 'finale';
    if (on) {
      if (bossy || this.moment === 'victory' || this.moment === 'defeat') return;
      if (this.phase === 'piece') this.backend.duckPiece(this.cfg.duck, 1.2);
      this.backend.startCombat(1.4);
    } else {
      this.backend.stopCombat(3);
      if (this.phase === 'piece') this.backend.duckPiece(1, 3);
      if (this.phase === 'idle' && !bossy) this.nextAt = Math.max(this.nextAt, now + this.between(...this.cfg.afterCombat));
    }
  }

  /** The backend calls this when a piece finishes on its own. */
  pieceEnded(now: number): void {
    if (this.phase !== 'piece') return;
    this.phase = 'idle';
    this.setCurrent(null);
    this.lastEndAt = now;
    const bossy = this.moment === 'boss' || this.moment === 'finale';
    this.nextAt = bossy ? now + 3 : now + this.between(this.cfg.gapMin, this.cfg.gapMax);
  }

  stingEnded(now: number): void {
    if (this.phase !== 'sting') return;
    this.phase = 'idle';
    this.lastEndAt = now;
    this.nextAt = now + this.between(this.cfg.gapMin * 0.5, this.cfg.gapMax * 0.5);
    this.moment = 'explore';
  }

  /** Pick the next piece: not the one that just played unless it is the only choice. */
  pick(list: readonly string[]): string | null {
    if (list.length === 0) return null;
    const pool = list.length > 1 ? list.filter((id) => id !== this.lastId) : list;
    return pool[Math.floor(this.rng() * pool.length)] ?? null;
  }

  /** Skip to the next piece of this place's playlist now (a fight in progress holds it until the fight ends). */
  next(now: number): void {
    if (!this.enabled || this.phase === 'sting' || this.phase === 'off') return;
    if (this.phase === 'piece') {
      this.backend.stopPiece(1.5);
      this.setCurrent(null);
      this.phase = 'idle';
      this.lastEndAt = now;
    }
    this.nextAt = now;
    this.update(now);
  }

  update(now: number): void {
    if (!this.enabled || this.phase !== 'idle' || now < this.nextAt) return;
    const bossy = this.moment === 'boss' || this.moment === 'finale';
    if (this.combat && !bossy) return;
    const slot = this.slot();
    const id = this.pick(this.playlist(slot));
    if (!id) {
      // A gap in the table: try again much later rather than every tick.
      this.nextAt = now + 30;
      return;
    }
    this.lastId = id;
    this.setCurrent({ id, slot });
    this.phase = 'piece';
    this.backend.startPiece(id, bossy ? 1.5 : 2.5);
    if (this.combat && !bossy) this.backend.duckPiece(this.cfg.duck, 0.5);
  }
}

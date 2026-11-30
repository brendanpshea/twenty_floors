import { chordVector, isMoveAction } from './keymap';
import type { KeyAction } from './keymap';

export interface StepperOptions {
  /** After the first key goes down, wait this long for a second one so two keys make a diagonal. */
  chordMs?: number;
  /** Held key: wait this long after the first step before repeating. */
  firstRepeatMs?: number;
  /** Held key: wait this long between later steps. */
  repeatMs?: number;
}

/**
 * Held-key stepping. Press one or two move keys and the hero steps once (two keys within `chordMs` make a diagonal);
 * keep holding and it repeats. `step` is given the screen direction (right, up) and may be async: the next repeat
 * waits for it to finish, so a held key never queues moves faster than they play.
 */
export class Stepper {
  private readonly held = new Set<KeyAction>();
  /** Every move key pressed since the stepper was last idle (so a quick tap of two keys still makes its diagonal). */
  private readonly chord = new Set<KeyAction>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private stepped = false;
  private readonly opts: Required<StepperOptions>;

  constructor(
    private readonly step: (right: number, up: number) => void | Promise<void>,
    opts: StepperOptions = {},
  ) {
    this.opts = { chordMs: opts.chordMs ?? 45, firstRepeatMs: opts.firstRepeatMs ?? 230, repeatMs: opts.repeatMs ?? 70 };
  }

  get idle(): boolean {
    return !this.running && this.timer === null;
  }

  press(action: KeyAction): void {
    if (!isMoveAction(action) || this.held.has(action)) return;
    this.held.add(action);
    this.chord.add(action);
    if (this.timer === null && !this.running) {
      this.stepped = false;
      this.timer = setTimeout(() => void this.fire(), this.opts.chordMs);
    }
  }

  release(action: KeyAction): void {
    this.held.delete(action);
    if (this.held.size === 0 && this.stepped) this.stop();
  }

  /** Drop everything (focus lost, a panel opened). */
  stop(): void {
    this.held.clear();
    this.chord.clear();
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.stepped = false;
  }

  private async fire(): Promise<void> {
    this.timer = null;
    const first = !this.stepped;
    const vec = chordVector(first ? this.chord : this.held);
    this.chord.clear();
    if (this.held.size === 0 && !first) return;
    this.running = true;
    try {
      if (vec[0] !== 0 || vec[1] !== 0) await this.step(vec[0], vec[1]);
    } catch (err) {
      console.error('Step failed', err);
    } finally {
      this.running = false;
    }
    this.stepped = true;
    if (this.held.size === 0) {
      this.stop();
      return;
    }
    this.timer = setTimeout(() => void this.fire(), first ? this.opts.firstRepeatMs : this.opts.repeatMs);
  }
}

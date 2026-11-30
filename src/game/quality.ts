import type { QualityLevel } from '../core/types';
import { QUALITY_KEY } from './deps';
import type { StorageLike } from './deps';
import { loadQuality, saveQuality } from './save';

/**
 * Graphics quality: what the player chose, what the device suggests, and what a short frame-rate probe finds.
 * Pure logic (no navigator, no WebGL): `readDeviceHints` in src/render/deviceHints.ts gathers the hints in the browser.
 *
 * Rules: a manual choice (menu, saved) always wins; `?quality=` wins for that session only; otherwise the tier is
 * `pickQuality(hints)`, or the last automatic result from storage, and one probe on the first floor may step it once.
 */

export interface DeviceHints {
  /** `navigator.deviceMemory` in GB (Chromium only; undefined elsewhere). */
  deviceMemory?: number;
  /** `navigator.hardwareConcurrency`. */
  hardwareConcurrency?: number;
  /** Primary pointer is coarse (touch). */
  coarsePointer?: boolean;
  /** Shorter side of the screen in CSS pixels. */
  screenShort?: number;
  /** Unmasked WebGL renderer string, when the browser gives it. */
  gpu?: string;
}

export interface QualityPick {
  level: QualityLevel;
  /** True when no hint said anything (no memory, no cores, no software renderer, not a touch device): a probe may step up. */
  tentative: boolean;
}

const ORDER: readonly QualityLevel[] = ['low', 'medium', 'high'];
const SOFTWARE_GPU = /swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen|lavapipe/i;
/** Touch devices with a short side up to this are phones or tablets. */
const MOBILE_SHORT_SIDE = 1100;

const rank = (q: QualityLevel): number => ORDER.indexOf(q);
const lower = (a: QualityLevel, b: QualityLevel): QualityLevel => (rank(a) <= rank(b) ? a : b);

function fromMemory(gb: number | undefined): QualityLevel | null {
  if (gb === undefined || !(gb > 0)) return null;
  if (gb <= 2) return 'low';
  if (gb <= 4) return 'medium';
  if (gb >= 8) return 'high';
  return null;
}

function fromCores(n: number | undefined): QualityLevel | null {
  if (n === undefined || !(n > 0)) return null;
  if (n <= 2) return 'low';
  if (n <= 4) return 'medium';
  if (n >= 8) return 'high';
  return null;
}

/** Pick a starting tier from what the device says about itself. */
export function pickQuality(hints: DeviceHints): QualityPick {
  if (hints.gpu && SOFTWARE_GPU.test(hints.gpu)) return { level: 'low', tentative: false };
  const short = hints.screenShort ?? 0;
  const mobile = hints.coarsePointer === true && short > 0 && short <= MOBILE_SHORT_SIDE;
  const signals = [fromMemory(hints.deviceMemory), fromCores(hints.hardwareConcurrency)].filter((s): s is QualityLevel => s !== null);
  let level: QualityLevel = signals.length ? signals.reduce(lower) : 'medium';
  if (mobile) level = lower(level, 'medium');
  return { level, tentative: signals.length === 0 && !mobile };
}

// ---------------------------------------------------------------- probe

export interface ProbeConfig {
  /** Frames ignored after the probe starts (shader compiles, first uploads). */
  skipFrames: number;
  /** Length of the measured window in ms of frame time. */
  windowMs: number;
  /** Average fps below this: step down. */
  downFps: number;
  /** Average fps above this, with the slowest 5% of frames still quick: step up. */
  upFps: number;
  /** Slowest-5% frame time allowed for a step up, ms. */
  upWorstMs: number;
  /** A frame longer than this (hidden tab, stall) restarts the window. */
  stallMs: number;
}

export const PROBE_DEFAULTS: ProbeConfig = { skipFrames: 45, windowMs: 2500, downFps: 24, upFps: 55, upWorstMs: 25, stallMs: 2000 };

export type ProbeVerdict = 'down' | 'up' | 'ok';

/** Measures frame times over one window of real play. Feed it frame deltas; it answers once, then stays quiet until reset. */
export class QualityProbe {
  private skipped = 0;
  private times: number[] = [];
  private total = 0;
  private finished = false;

  constructor(private readonly cfg: ProbeConfig = PROBE_DEFAULTS) {}

  get done(): boolean {
    return this.finished;
  }

  reset(): void {
    this.skipped = 0;
    this.times = [];
    this.total = 0;
    this.finished = false;
  }

  /** `busy`: a fight animation or modal is running; the window restarts so it measures calm play. */
  sample(dtMs: number, busy: boolean): ProbeVerdict | null {
    if (this.finished) return null;
    if (busy || dtMs > this.cfg.stallMs || !(dtMs > 0)) {
      this.times = [];
      this.total = 0;
      return null;
    }
    if (this.skipped < this.cfg.skipFrames) {
      this.skipped++;
      return null;
    }
    this.times.push(dtMs);
    this.total += dtMs;
    if (this.total < this.cfg.windowMs) return null;
    this.finished = true;
    const fps = (this.times.length * 1000) / this.total;
    const sorted = [...this.times].sort((a, b) => a - b);
    const worst = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
    if (fps < this.cfg.downFps) return 'down';
    if (fps > this.cfg.upFps && worst <= this.cfg.upWorstMs) return 'up';
    return 'ok';
  }
}

// ---------------------------------------------------------------- controller

export const AUTO_QUALITY_KEY = 'twenty-floors.quality-auto';

interface StoredAuto {
  level: QualityLevel;
  tentative: boolean;
}

export function loadAutoQuality(storage: StorageLike): StoredAuto | null {
  try {
    const raw = storage.get(AUTO_QUALITY_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<StoredAuto>;
    if (v.level !== 'low' && v.level !== 'medium' && v.level !== 'high') return null;
    return { level: v.level, tentative: v.tentative === true };
  } catch {
    return null;
  }
}

function saveAutoQuality(storage: StorageLike, v: StoredAuto): void {
  try {
    storage.set(AUTO_QUALITY_KEY, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

/** The slice of the renderer the controller drives. */
export interface QualityTarget {
  setQuality(level: QualityLevel): void;
  /** Called with the time of every frame in ms. Absent in headless fakes: then there is no probe. */
  onFrame?(cb: (dtMs: number) => void): void;
}

export type QualityMode = 'auto' | 'manual' | 'url';

export interface QualityControllerOptions {
  storage: StorageLike;
  /** `?quality=`: this session only, saves nothing. */
  url?: QualityLevel;
  hints?: DeviceHints;
  probe?: ProbeConfig;
}

export class QualityController {
  mode: QualityMode;
  level: QualityLevel;
  /** Whether the current automatic tier came from no hints (so the probe may step up). */
  private tentative = false;
  private stepped = { down: false, up: false };
  private armed = false;
  private target: QualityTarget | null = null;
  private readonly probe: QualityProbe;
  /** Returns true while a fight animation or modal is running. Set by the game. */
  isBusy: () => boolean = () => false;

  constructor(private readonly opts: QualityControllerOptions) {
    this.probe = new QualityProbe(opts.probe);
    const manual = loadQuality(opts.storage);
    if (opts.url) {
      this.mode = 'url';
      this.level = opts.url;
    } else if (manual) {
      this.mode = 'manual';
      this.level = manual;
    } else {
      this.mode = 'auto';
      this.level = this.resolveAuto();
    }
  }

  private resolveAuto(): QualityLevel {
    const stored = loadAutoQuality(this.opts.storage);
    if (stored) {
      this.tentative = stored.tentative;
      return stored.level;
    }
    const pick = pickQuality(this.opts.hints ?? {});
    this.tentative = pick.tentative;
    return pick.level;
  }

  /** Connect the renderer (created with `level`) and start listening to its frames. */
  attach(target: QualityTarget): void {
    this.target = target;
    target.setQuality(this.level);
    target.onFrame?.((dt) => this.frame(dt));
  }

  private apply(level: QualityLevel): void {
    this.level = level;
    this.target?.setQuality(level);
  }

  /** The player chose a level: auto is off from now on. */
  setManual(level: QualityLevel): void {
    this.mode = 'manual';
    this.armed = false;
    saveQuality(this.opts.storage, level);
    this.apply(level);
  }

  /** The player chose Auto: forget the manual choice and start from the stored or picked tier. */
  setAuto(): void {
    try {
      this.opts.storage.remove(QUALITY_KEY);
    } catch {
      /* ignore */
    }
    this.mode = 'auto';
    this.stepped = { down: false, up: false };
    this.apply(this.resolveAuto());
    this.probe.reset();
    this.armed = true;
  }

  /** Called when the first floor is on screen; arms the probe once per session (auto mode only). */
  startProbe(): void {
    if (this.mode !== 'auto' || this.armed || this.probe.done) return;
    this.armed = true;
    this.probe.reset();
  }

  /** One frame of real play. */
  frame(dtMs: number, busy: boolean = this.isBusy()): void {
    if (!this.armed || this.mode !== 'auto') return;
    const verdict = this.probe.sample(dtMs, busy);
    if (!verdict || verdict === 'ok') return;
    this.armed = false;
    if (verdict === 'down' && !this.stepped.down && this.level !== 'low') {
      this.stepped.down = true;
      this.step(-1);
    } else if (verdict === 'up' && !this.stepped.down && !this.stepped.up && this.tentative && this.level === 'medium') {
      this.stepped.up = true;
      this.step(1);
    }
  }

  private step(dir: -1 | 1): void {
    const next = ORDER[rank(this.level) + dir];
    if (!next) return;
    // Either way the tier is now a measured result, not a guess.
    this.tentative = false;
    this.apply(next);
    saveAutoQuality(this.opts.storage, { level: next, tentative: false });
  }
}

/** The controller of a game, made on demand (tests and previews build a game without one). */
export function ensureQuality(deps: {
  quality?: QualityController;
  renderer: QualityTarget;
  storage: StorageLike;
  options: { quality?: QualityLevel };
}): QualityController {
  if (!deps.quality) {
    deps.quality = new QualityController({ storage: deps.storage, ...(deps.options.quality ? { url: deps.options.quality } : {}) });
    deps.quality.attach(deps.renderer);
  }
  return deps.quality;
}

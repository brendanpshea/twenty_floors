import { generateFloor } from '../gen';
import type { FloorPlan, QualityLevel, Renderer3D, ThemeId } from '../core/types';
import { backdropMode, prefersReducedMotion } from '../ui/titleModel';
import type { BackdropMode } from '../ui/titleModel';

/**
 * The title's live backdrop: the real renderer, a seeded crypt, a camera that drifts slowly over one room, dimmed and blurred
 * behind the menu. It exists only on the medium and high tiers without reduced motion; elsewhere the painted still stays.
 * Cheap by construction: lite render mode (about 0.7 px per CSS px, no shadows), no entities, no fog of war work, and it
 * stops (and the renderer returns to its normal mode) before the first floor of a run loads.
 */

/** A crypt with crystals and torches; the same floor every launch, so the title is the same place. */
export const TITLE_SEED = 20_20_20;
export const TITLE_THEME: ThemeId = 'crypt';
export const TITLE_DEPTH = 6;

/** The part of the renderer the backdrop uses (RendererWithDebug has them; the headless fakes have not). */
export interface DriftRenderer extends Renderer3D {
  setView(v: { yaw?: number; pitch?: number; dist?: number }): void;
  setLite(on: boolean): void;
}

export function canDrift(r: Renderer3D): r is DriftRenderer {
  const x = r as Partial<DriftRenderer>;
  return typeof x.setView === 'function' && typeof x.setLite === 'function';
}

export interface TitleBackdrop {
  readonly mode: BackdropMode;
  /** Stop drifting and give the renderer back; resolves once nothing of the backdrop is left in flight. */
  stop(): Promise<void>;
}

export interface TitleBackdropDeps {
  renderer: Renderer3D;
  tier: QualityLevel;
  /** The title shows the live layer (fades the painted still out) or hides it. */
  setLive?: (on: boolean) => void;
  reducedMotion?: boolean;
  /** Defer work until the title has painted and the browser is idle. */
  defer?: (fn: () => void) => void;
}

/** The room the camera drifts over: the one with the most dressing (lights and props), not a corridor. */
export function pickRoom(plan: FloorPlan): { x: number; y: number } {
  let best = plan.rooms[0];
  let bestScore = -1;
  for (const room of plan.rooms) {
    if (room.role === 'passage') continue;
    const inside = (p: { x: number; y: number }): boolean => p.x >= room.bounds.x0 && p.x <= room.bounds.x1 && p.y >= room.bounds.y0 && p.y <= room.bounds.y1;
    const score = plan.lights.filter((l) => inside(l.pos)).length * 3 + plan.props.filter((p) => inside(p.pos)).length;
    if (score > bestScore) {
      bestScore = score;
      best = room;
    }
  }
  return best ? { x: best.center.x, y: best.center.y } : { x: plan.entrance.x, y: plan.entrance.y };
}

const idle = (fn: () => void): void => {
  const w = globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(fn, { timeout: 1500 });
  else setTimeout(fn, 400);
};

export function startTitleBackdrop(deps: TitleBackdropDeps): TitleBackdrop {
  const { renderer, tier } = deps;
  const mode = backdropMode({ tier, reducedMotion: deps.reducedMotion ?? prefersReducedMotion(), canDrift: canDrift(renderer) });
  if (mode === 'static' || !canDrift(renderer)) return { mode: 'static', stop: () => Promise.resolve() };
  const r = renderer;
  let stopped = false;
  let raf = 0;
  let loading: Promise<void> = Promise.resolve();
  let lit = false;

  const begin = (): void => {
    if (stopped) return;
    loading = (async () => {
      let plan: FloorPlan;
      try {
        plan = generateFloor({ seed: TITLE_SEED, depth: TITLE_DEPTH, theme: TITLE_THEME });
      } catch {
        return;
      }
      if (stopped) return;
      r.setLite(true);
      lit = true;
      await r.loadFloor(plan);
      if (stopped) return;
      const c = pickRoom(plan);
      const t0 = performance.now();
      const frame = (): void => {
        if (stopped) return;
        raf = requestAnimationFrame(frame);
        const t = (performance.now() - t0) / 1000;
        r.setView({ yaw: 0.9 + t * 0.045, pitch: (38 + 3 * Math.sin(t * 0.09)) * (Math.PI / 180), dist: 17 + 1.8 * Math.sin(t * 0.07) });
        r.focusCamera({ x: c.x + 1.6 * Math.sin(t * 0.06), y: c.y + 1.2 * Math.cos(t * 0.05) });
      };
      frame();
      // Two frames later the first real picture is up: fade the painted still out.
      requestAnimationFrame(() => requestAnimationFrame(() => !stopped && deps.setLive?.(true)));
    })().catch(() => undefined);
  };
  (deps.defer ?? idle)(begin);

  return {
    mode: 'drift',
    stop: async () => {
      if (stopped) return;
      stopped = true;
      cancelAnimationFrame(raf);
      deps.setLive?.(false);
      await loading;
      if (lit) r.setLite(false);
    },
  };
}

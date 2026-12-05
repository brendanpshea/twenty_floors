/**
 * Where the camera goes for one enemy turn, planned before it plays (the rules have resolved the turn: its moves, targets and
 * hits are known). Pure: cells in, a camera target and distance out (the renderer applies it).
 *
 * Priority when everything cannot be shown together (the hero is a soft anchor throughout):
 *   - the hero is part of the action (targeted, or inside an area):  hero > targets > attack spot (the actor's end) > actor start;
 *   - the hero is not involved (the enemy attacks the companion far away): everything with the hero if it fits, then the action
 *     without the hero (it may leave the frame briefly; the camera comes back on the hero's turn).
 * The actor's start is dropped first; it is not asked for at all after a long walk (the actor comes in from the edge) or when
 * the actor ends beside a hero who is in view (a small adjustment at most).
 */
import { fitFrame, fitsAt, minimalPan } from './framing';
import { CAMERA_TUNING } from './cameraTuning';
import type { FramePoint, FrameRequest } from './framing';
import { CELL } from './util';

export interface Cell {
  x: number;
  y: number;
}

export type ActionRole = 'hero' | 'start' | 'end' | 'targets';

export interface ActionFrameInput {
  hero: Cell;
  /** Where the actor stands now (before its move plays). */
  start: Cell;
  /** Where it stands after its move: the attack spot. */
  end: Cell;
  /** Every creature or area centre the turn's attacks and spells aim at. */
  targets: readonly Cell[];
  /** The hero is targeted or inside an area effect. */
  heroInvolved: boolean;
  /** The actor's walk, cell by cell (empty when it does not move). */
  path: readonly Cell[];
}

export interface ActionView {
  /** The camera as it will be: its desired target (world), distance and angles. */
  x: number;
  z: number;
  dist: number;
  maxDist: number;
  yaw: number;
  pitch: number;
  fov: number;
  aspect: number;
  /** The clear part of the view (NDC) frames are fitted into, and the part that counts as "on screen" (no margin). */
  box?: { left: number; right: number; top: number; bottom: number };
  edge?: { left: number; right: number; top: number; bottom: number };
  /** Phones: when the action cannot be framed, centre on the hero and let the off-screen arrows point at the rest. */
  heroFallback?: boolean;
}

export interface ActionFramePlan {
  /** False when everything that matters is on screen already: the camera stays. */
  move: boolean;
  x: number;
  z: number;
  dist: number;
  /** What the chosen frame shows, and what was given up. */
  kept: ActionRole[];
  dropped: ActionRole[];
  /** The hero is inside the chosen frame. */
  heroKept: boolean;
  /** The frame (or the camera as it is) shows all the points asked for; false when even the last choice does not. */
  fits: boolean;
  /** A long walk that leaves the frame while the hero is not held: the camera tracks the actor along its path. */
  followPath: boolean;
}

/** A walk longer than this many cells that leaves the frame is followed. */
export const LONG_PATH = CAMERA_TUNING.longPathCells;

export function chebyshev(a: Cell, b: Cell): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

export function cellWorld(c: Cell): FramePoint {
  return { x: c.x * CELL + CELL / 2, z: c.y * CELL + CELL / 2, y: CAMERA_TUNING.figureHeight };
}

function dedupe(cells: readonly Cell[]): Cell[] {
  const out: Cell[] = [];
  for (const c of cells) if (!out.some((o) => o.x === c.x && o.y === c.y)) out.push(c);
  return out;
}

/** The camera target and distance for one enemy turn. */
export function planActionFrame(input: ActionFrameInput, view: ActionView): ActionFramePlan {
  const { hero, start, end, targets, heroInvolved, path } = input;
  const base = (pts: FramePoint[], minDist: number, box = view.box): FrameRequest => ({
    points: pts,
    yaw: view.yaw,
    pitch: view.pitch,
    fov: view.fov,
    aspect: view.aspect,
    minDist,
    maxDist: view.maxDist,
    ...(box ? { box } : {}),
  });
  const shown = (pts: FramePoint[]): boolean => fitsAt({ ...base(pts, view.dist), ...(view.edge ? { box: view.edge } : {}) }, view.x, view.z, view.dist);
  const heroShown = shown([cellWorld(hero)]);
  const adjacent = chebyshev(end, hero) <= 1;
  const longWalk = path.length > LONG_PATH;
  const askStart = !longWalk && !(adjacent && heroShown) && (start.x !== end.x || start.y !== end.y);

  type Cand = { roles: ActionRole[]; cells: Cell[] };
  const all: ActionRole[] = askStart ? ['hero', 'start', 'end', 'targets'] : ['hero', 'end', 'targets'];
  const cellsOf = (roles: readonly ActionRole[]): Cell[] =>
    dedupe(roles.flatMap((r) => (r === 'hero' ? [hero] : r === 'start' ? [start] : r === 'end' ? [end] : [...targets])));
  const order: ActionRole[][] = heroInvolved
    ? [all, ['hero', 'end', 'targets'], ['hero', 'targets'], ['hero']]
    : [all, ['hero', 'end', 'targets'], ['end', 'targets'], ['targets']];
  const cands: Cand[] = [];
  for (const roles of order) {
    if (cands.some((c) => c.roles.join() === roles.join())) continue;
    cands.push({ roles, cells: cellsOf(roles) });
  }
  const roleList: ActionRole[] = ['hero', 'start', 'end', 'targets'];
  const result = (c: Cand, move: boolean, x: number, z: number, dist: number, fits: boolean): ActionFramePlan => {
    const heroKept = c.roles.includes('hero');
    const pts = path.map(cellWorld);
    const inFrame = (p: FramePoint): boolean => fitsAt({ ...base([p], dist), ...(view.edge ? { box: view.edge } : {}) }, x, z, dist);
    const leaves = pts.some((p) => !inFrame(p));
    return {
      move,
      x,
      z,
      dist,
      kept: c.roles,
      dropped: roleList.filter((r) => !c.roles.includes(r) && (r !== 'start' || start.x !== end.x || start.y !== end.y)),
      heroKept,
      fits,
      followPath: longWalk && leaves && !heroKept,
    };
  };
  for (const c of cands) {
    const pts = c.cells.map(cellWorld);
    if (shown(pts)) return result(c, false, view.x, view.z, view.dist, true);
    // Least motion: slide the view just far enough (no zoom change) when that shows everything; back off only when it cannot.
    const pan = minimalPan(base(pts, view.dist), view.x, view.z, view.dist);
    if (pan) return result(c, pan.moved, pan.x, pan.z, view.dist, true);
    const r = fitFrame(base(pts, view.dist));
    if (r.fits) return result(c, true, r.x, r.z, r.dist, true);
  }
  // Nothing fits, not even the last choice. The hero is part of it: stay on the hero. Else show as much of the action as the zoom allows.
  const last = cands[cands.length - 1] as Cand;
  if (heroInvolved) return result(last, false, view.x, view.z, view.dist, false);
  if (view.heroFallback) {
    const hw = cellWorld(hero);
    const hc: Cand = { roles: ['hero'], cells: [hero] };
    return heroShown ? result(hc, false, view.x, view.z, view.dist, false) : result(hc, true, hw.x, hw.z, view.dist, false);
  }
  const r = fitFrame(base(last.cells.map(cellWorld), view.dist));
  return result(last, true, r.x, r.z, r.dist, false);
}

export interface CameraCommand {
  /** stay: nothing to do; frame: go to (x, z) at dist; follow: keep the actor centred at dist along its walk. */
  kind: 'stay' | 'frame' | 'follow';
  x: number;
  z: number;
  dist: number;
  /** A cut instead of a pan (reduced motion): the camera is there at once, so the game need not wait for it. */
  instant: boolean;
}

/** What the camera does with a plan. Pure. */
export function commandFor(plan: ActionFramePlan, reducedMotion: boolean): CameraCommand {
  const kind = !plan.move ? 'stay' : plan.followPath ? 'follow' : 'frame';
  return { kind, x: plan.x, z: plan.z, dist: plan.dist, instant: reducedMotion && kind !== 'stay' };
}

import { describe, expect, it } from 'vitest';
import { CELL } from './util';
import { cellWorld, commandFor, planActionFrame } from './actionFrame';
import type { ActionFrameInput, ActionView } from './actionFrame';
import { fitsAt } from './framing';

const hero = { x: 20, y: 20 };

function view(over: Partial<ActionView> = {}, phone = true): ActionView {
  const c = cellWorld(hero);
  return {
    x: c.x,
    z: c.z,
    dist: 20,
    maxDist: 40,
    yaw: 0.55,
    pitch: (55 * Math.PI) / 180,
    fov: 40,
    aspect: phone ? 390 / 844 : 1280 / 800,
    box: { left: -0.9, right: 0.9, top: 0.7, bottom: -0.55 },
    edge: { left: -0.95, right: 0.95, top: 0.75, bottom: -0.6 },
    ...over,
  };
}

function input(over: Partial<ActionFrameInput>): ActionFrameInput {
  return { hero, start: hero, end: hero, targets: [], heroInvolved: false, path: [], ...over };
}

const showing = (v: ActionView, p: { x: number; z: number; dist: number }, cells: { x: number; y: number }[]): boolean =>
  cells.every((c) =>
    fitsAt({ points: [cellWorld(c)], yaw: v.yaw, pitch: v.pitch, fov: v.fov, aspect: v.aspect, minDist: p.dist, maxDist: p.dist, ...(v.edge ? { box: v.edge } : {}) }, p.x, p.z, p.dist),
  );

describe('planActionFrame', () => {
  it('does not move when every point of the action is on screen already', () => {
    const v = view();
    const plan = planActionFrame(input({ start: { x: 22, y: 20 }, end: { x: 21, y: 20 }, targets: [hero], heroInvolved: true }), v);
    expect(plan.move).toBe(false);
    expect(plan.fits).toBe(true);
  });

  it('an enemy that ends beside a hero in view needs no pan even if it starts far off screen', () => {
    const v = view();
    const path = Array.from({ length: 9 }, (_, i) => ({ x: 30 - i, y: 20 }));
    const plan = planActionFrame(input({ start: { x: 31, y: 20 }, end: { x: 21, y: 20 }, path, targets: [hero], heroInvolved: true }), v);
    expect(plan.move).toBe(false);
    expect(plan.kept).not.toContain('start');
  });

  it('adjacent to a hero in view, the frame is the hero and the actor end only (start is not asked for)', () => {
    const v = view({ dist: 12 });
    const plan = planActionFrame(input({ start: { x: 24, y: 20 }, end: { x: 21, y: 20 }, path: [{ x: 23, y: 20 }, { x: 21, y: 20 }], targets: [hero], heroInvolved: true }), v);
    expect(plan.kept).toEqual(['hero', 'end', 'targets']);
  });

  it('a ranged enemy far from a hero it is not shooting: the action is framed, the hero may leave', () => {
    const v = view({ dist: 14 });
    const comp = { x: 20, y: 42 };
    const archer = { x: 20, y: 46 };
    const plan = planActionFrame(input({ start: archer, end: archer, targets: [comp], heroInvolved: false }), v);
    expect(plan.move).toBe(true);
    expect(plan.heroKept).toBe(false);
    expect(plan.kept).toEqual(['end', 'targets']);
    expect(showing(v, plan, [archer, comp])).toBe(true);
  });

  it('priority: with the hero involved, the actor start goes first, then the attack spot; the hero and targets stay', () => {
    const v = view({ dist: 14, maxDist: 15 });
    // Hero is shot at from far away: nothing but the hero and the target (the hero) can be held.
    const archer = { x: 20, y: 58 };
    const plan = planActionFrame(input({ start: archer, end: archer, targets: [hero], heroInvolved: true }), v);
    expect(plan.heroKept).toBe(true);
    expect(plan.kept).toContain('hero');
    expect(plan.kept).not.toContain('start');
    expect(plan.kept).not.toContain('end');
    expect(plan.move).toBe(false);
  });

  it('drops the actor start first, then the attack spot, keeping the hero and the targets', () => {
    const v = view({ dist: 14, maxDist: 16 });
    const start = { x: 20, y: 40 };
    const end = { x: 20, y: 31 };
    const plan = planActionFrame(input({ start, end, path: [{ x: 20, y: 35 }, end], targets: [hero], heroInvolved: true }), v);
    expect(plan.kept).toEqual(['hero', 'targets']);
    expect(plan.dropped).toEqual(['start', 'end']);
    const near = planActionFrame(input({ start: { x: 20, y: 30 }, end: { x: 20, y: 26 }, path: [{ x: 20, y: 28 }, { x: 20, y: 26 }], targets: [hero], heroInvolved: true }), view({ dist: 12, maxDist: 40 }));
    expect(near.kept[0]).toBe('hero');
    expect(near.dropped).not.toContain('end');
  });

  it('never zooms in', () => {
    const v = view({ dist: 25 });
    const plan = planActionFrame(input({ start: { x: 36, y: 20 }, end: { x: 34, y: 20 }, targets: [{ x: 33, y: 20 }] }), v);
    expect(plan.dist).toBeGreaterThanOrEqual(25 - 1e-6);
  });

  it('a long walk that leaves the frame while the hero is not held is followed along its path', () => {
    const v = view({ dist: 14 });
    const comp = { x: 20, y: 50 };
    const path = Array.from({ length: 12 }, (_, i) => ({ x: 20, y: 70 - i }));
    const plan = planActionFrame(input({ start: { x: 20, y: 71 }, end: { x: 20, y: 59 }, path, targets: [comp], heroInvolved: false }), v);
    expect(plan.heroKept).toBe(false);
    expect(plan.followPath).toBe(true);
  });

  it('a long walk into a hero that stays in frame is not followed (the enemy walks in from the edge)', () => {
    const v = view({ dist: 14 });
    const path = Array.from({ length: 12 }, (_, i) => ({ x: 33 - i, y: 20 }));
    const plan = planActionFrame(input({ start: { x: 34, y: 20 }, end: { x: 22, y: 20 }, path, targets: [hero], heroInvolved: true }), v);
    expect(plan.followPath).toBe(false);
    expect(plan.heroKept).toBe(true);
  });

  it('works on a wide desktop view too', () => {
    const v = view({ dist: 14 }, false);
    const plan = planActionFrame(input({ start: { x: 28, y: 20 }, end: { x: 26, y: 20 }, targets: [hero], heroInvolved: true }), v);
    expect(plan.heroKept).toBe(true);
    expect(CELL).toBeGreaterThan(0);
  });

  it('reduced motion cuts to the frame; otherwise it pans; no move stays put', () => {
    const v = view({ dist: 14 });
    const far = planActionFrame(input({ start: { x: 20, y: 46 }, end: { x: 20, y: 46 }, targets: [{ x: 20, y: 42 }] }), v);
    expect(far.move).toBe(true);
    expect(commandFor(far, true)).toMatchObject({ kind: 'frame', instant: true });
    expect(commandFor(far, false)).toMatchObject({ kind: 'frame', instant: false });
    const still = planActionFrame(input({ targets: [hero] }), v);
    expect(commandFor(still, true)).toMatchObject({ kind: 'stay', instant: false });
  });
});

describe('phone hero fallback', () => {
  const far = { x: 20, y: 70 };
  const far2 = { x: 70, y: 20 };
  it('centres on the hero when a far-off action cannot be framed', () => {
    const v = view({ maxDist: 20, heroFallback: true, x: cellWorld({ x: 30, y: 30 }).x, z: cellWorld({ x: 30, y: 30 }).z });
    const plan = planActionFrame(input({ start: far, end: far, targets: [far, far2], heroInvolved: false }), v);
    expect(plan.fits).toBe(false);
    expect(plan.move).toBe(true);
    expect(plan.dist).toBe(20);
    expect(plan.x).toBeCloseTo(cellWorld(hero).x, 5);
    expect(plan.z).toBeCloseTo(cellWorld(hero).z, 5);
  });
  it('without the flag (desktop) the old behaviour stays', () => {
    const v = view({ maxDist: 20 });
    const plan = planActionFrame(input({ start: far, end: far, targets: [far, far2], heroInvolved: false }), v);
    expect(plan.z).toBeGreaterThan(cellWorld(hero).z + 10);
  });
});

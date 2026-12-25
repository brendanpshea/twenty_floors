import { describe, expect, it } from 'vitest';
import { fitsAt, placeAt } from './framing';
import { boxShrank, planKeepClear } from './keepClear';

const VIEW = { yaw: 0.55, pitch: 0.96, fov: 40, aspect: 1.78, dist: 28, maxDist: 36 };
const OPEN = { left: -0.95, right: 0.95, top: 0.85, bottom: -0.55 };
/** A tip has come up over the lower part of the clear area. */
const TIP = { ...OPEN, bottom: -0.1 };
const hero = { x: 20, z: 20, y: 1.4 };
const foe = { x: 26, z: 29, y: 1.4 };
const mid = placeAt({ ...VIEW, box: OPEN }, 23, 24.5, VIEW.dist);
const view = { ...VIEW, ...mid };
const inside = (p: typeof hero, box: typeof OPEN, at: { x: number; z: number; dist: number }): boolean => fitsAt({ ...VIEW, points: [p], minDist: at.dist, box }, at.x, at.z, at.dist);

describe('boxShrank', () => {
  it('sees a panel come up, not one going away or the HUD breathing', () => {
    expect(boxShrank(OPEN, TIP)).toBe(true);
    expect(boxShrank(TIP, OPEN)).toBe(false);
    expect(boxShrank(OPEN, { ...OPEN, bottom: -0.54 })).toBe(false);
    expect(boxShrank(OPEN, { ...OPEN, left: 0 })).toBe(true);
  });
});

describe('planKeepClear', () => {
  it('moves so that a foe the tip has covered is in the clear again, with the hero', () => {
    expect(inside(foe, OPEN, view)).toBe(true);
    expect(inside(foe, TIP, view)).toBe(false);
    const p = planKeepClear([hero, foe], OPEN, TIP, view);
    expect(p).not.toBeNull();
    expect(inside(hero, TIP, p!)).toBe(true);
    expect(inside(foe, TIP, p!)).toBe(true);
  });
  it('stays put when nobody is covered, and does not chase someone who was out of view before', () => {
    expect(planKeepClear([{ ...hero, z: 17 }], OPEN, TIP, view)).toBeNull();
    const far = { x: 90, z: 90, y: 1.4 };
    expect(planKeepClear([far], OPEN, TIP, view)).toBeNull();
  });
  it('lets the companion go before a foe when they cannot all fit', () => {
    const slit = { left: -0.95, right: 0.95, top: 0.7, bottom: -0.2 };
    const companion = { x: 17, z: 14, y: 1.4, spare: true };
    const small = { ...view, maxDist: view.dist };
    const wide = { left: -1, right: 1, top: 1, bottom: -1 };
    expect(planKeepClear([hero, { ...companion, spare: false }, foe], wide, slit, small)).toBeNull();
    const p = planKeepClear([hero, companion, foe], wide, slit, small);
    expect(p).not.toBeNull();
    expect(inside(foe, slit, p!)).toBe(true);
  });
});

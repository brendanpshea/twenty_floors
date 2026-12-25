import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { CameraRig } from './camera';
import { deadZoneBox, deadZoneTarget } from './cameraTuning';

const BOX = { left: -1, right: 1, top: 1, bottom: -1 };

describe('dead zone maths', () => {
  it('is the middle of the clear box', () => {
    const z = deadZoneBox(BOX, 0.5, 0.5);
    expect(z).toEqual({ left: -0.5, right: 0.5, top: 0.5, bottom: -0.5 });
    const off = deadZoneBox({ left: -1, right: 0.5, top: 0.8, bottom: -0.6 }, 0.5, 0.5);
    expect(off.left).toBeCloseTo(-0.625);
    expect(off.right).toBeCloseTo(0.125);
  });
  it('leaves the camera still while the hero is inside', () => {
    expect(deadZoneTarget({ x: 0.3, y: -0.2 }, BOX, 0.5, 0.5)).toBeNull();
    expect(deadZoneTarget({ x: 0.5, y: 0.5 }, BOX, 0.5, 0.5)).toBeNull();
  });
  it('asks for the nearest point of the zone once the hero is outside', () => {
    expect(deadZoneTarget({ x: 0.9, y: 0 }, BOX, 0.5, 0.5)).toEqual({ x: 0.5, y: 0 });
    expect(deadZoneTarget({ x: -0.95, y: -0.9 }, BOX, 0.5, 0.5)).toEqual({ x: -0.5, y: -0.5 });
  });
});

function rigWithHero(hero: Vector3): CameraRig {
  const rig = new CameraRig({ clientHeight: 800 } as unknown as HTMLCanvasElement);
  rig.setBounds(40, 40, 2);
  rig.camera.aspect = 1.6;
  rig.camera.updateProjectionMatrix();
  rig.target.set(40, 0, 40);
  rig.focus.set(40, 0, 40);
  rig.setSoftFollow({ pos: (out) => !!out.copy(hero), box: () => BOX, active: () => true });
  rig.update(1);
  return rig;
}

const run = (rig: CameraRig, seconds: number): void => {
  for (let i = 0; i < seconds * 60; i++) rig.update(1 / 60);
};

describe('exploration follow', () => {
  it('does not move for a small step and follows a walk to the edge', () => {
    const hero = new Vector3(40, 0, 40);
    const rig = rigWithHero(hero);
    const t0 = rig.target.clone();
    hero.set(41, 0, 40.5);
    run(rig, 0.5);
    expect(rig.target.distanceTo(t0)).toBeLessThan(1e-6);
    // Walk 20 world units away in small steps: the camera must keep up (hero always within the clear box).
    for (let i = 0; i < 100; i++) {
      hero.x += 0.2;
      run(rig, 1 / 30);
    }
    const ndc = hero.clone().setY(0.9).project(rig.camera);
    expect(Math.abs(ndc.x)).toBeLessThan(0.7);
    expect(Math.abs(ndc.y)).toBeLessThan(0.7);
    expect(rig.target.x).toBeGreaterThan(t0.x + 5);
  });

  it('stays off after a pan until follow is resumed, then catches the hero', () => {
    const hero = new Vector3(40, 0, 40);
    const rig = rigWithHero(hero);
    (rig as unknown as { panPixels(dx: number, dy: number): void }).panPixels(300, 0);
    expect(rig.followSuspended).toBe(true);
    const panned = rig.target.clone();
    hero.set(60, 0, 40);
    run(rig, 1);
    expect(rig.target.distanceTo(panned)).toBeLessThan(1e-6);
    rig.resumeFollow();
    expect(rig.followSuspended).toBe(false);
    run(rig, 2);
    const ndc = hero.clone().setY(0.9).project(rig.camera);
    expect(Math.abs(ndc.x)).toBeLessThan(0.6);
  });

  it('a focus or a framing switches it off; setSoftFollow turns it back on', () => {
    const hero = new Vector3(40, 0, 40);
    const rig = rigWithHero(hero);
    rig.focusOn(10, 10, true);
    expect(rig.followSuspended).toBe(true);
    rig.setSoftFollow({ pos: (out) => !!out.copy(hero), box: () => BOX, active: () => true });
    expect(rig.followSuspended).toBe(false);
    rig.frameTo(10, 10, 20, true);
    expect(rig.followSuspended).toBe(true);
  });

  it('centres the hero when not exploring (a fight keeps the hard follow)', () => {
    const hero = new Vector3(40, 0, 40);
    const rig = rigWithHero(hero);
    rig.soft = { pos: (out) => !!out.copy(hero), box: () => BOX, active: () => false };
    hero.set(46, 0, 44);
    rig.update(1 / 60);
    expect(rig.target.x).toBeCloseTo(46);
    expect(rig.target.z).toBeCloseTo(44);
  });
});

describe('looking at a chest while exploring', () => {
  it('brings the chest into view beside the hero, eases back without a jump when it is let go, and leaves a dragged view alone', () => {
    const hero = new Vector3(40, 0, 40);
    let chest: { x: number; z: number; y: number } | null = null;
    const rig = rigWithHero(hero);
    rig.setSoftFollow({ pos: (out) => !!out.copy(hero), box: () => ({ left: -0.8, right: 0.8, top: 0.6, bottom: -0.4 }), active: () => true, look: () => chest });
    run(rig, 1);
    const on = (x: number, z: number): boolean => {
      const n = new Vector3(x, 0.5, z).project(rig.camera);
      return Math.abs(n.x) <= 0.85 && n.y <= 0.65 && n.y >= -0.45;
    };
    const at = { x: 46, z: 46, y: 0.5 };
    expect(on(at.x, at.z)).toBe(false);
    chest = at;
    run(rig, 1.5);
    expect(on(at.x, at.z)).toBe(true);
    expect(on(hero.x, hero.z)).toBe(true);
    chest = null;
    const before = rig.target.clone();
    rig.update(1 / 60);
    expect(rig.target.distanceTo(before)).toBeLessThan(0.5);
    rig.focusOn(60, 60, true); // the player looks elsewhere
    chest = at;
    run(rig, 0.5);
    expect(rig.target.x).toBeCloseTo(60, 5);
  });
});

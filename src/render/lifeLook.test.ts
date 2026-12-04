import { describe, expect, it } from 'vitest';
import { AnimationClip, Bone, Group, Quaternion, QuaternionKeyframeTrack, Vector3 } from 'three';
import { LIFE_TUNING, applyLife, breathWave, buildLifeRig, lookAngles, smoothToward, woundAmount, woundTint, wrapAngle, type LifeState } from './lifeLook';

const D = Math.PI / 180;

describe('look-at math', () => {
  const out = { yaw: 0, pitch: 0 };
  it('faces a target straight ahead with no turn', () => {
    lookAngles(0, 0, 5, 0, out);
    expect(out.yaw).toBeCloseTo(0);
    expect(out.pitch).toBeCloseTo(0);
  });
  it('turns toward a target at the side, relative to the body yaw', () => {
    lookAngles(0, 5, 5, 0, out);
    expect(out.yaw).toBeCloseTo(45 * D);
    lookAngles(Math.PI / 4, 5, 5, 0, out);
    expect(out.yaw).toBeCloseTo(0);
  });
  it('clamps yaw to 60 and pitch to 20 degrees', () => {
    lookAngles(0, 5, -1, 0, out);
    expect(out.yaw).toBeCloseTo(60 * D);
    lookAngles(0, -5, -1, 0, out);
    expect(out.yaw).toBeCloseTo(-60 * D);
    lookAngles(0, 0, 1, 5, out);
    expect(out.pitch).toBeCloseTo(20 * D);
    lookAngles(0, 0, 1, -5, out);
    expect(out.pitch).toBeCloseTo(-20 * D);
  });
  it('takes the short way round the circle', () => {
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(-Math.PI, 5);
    lookAngles(3.0, Math.sin(-3.0), Math.cos(-3.0), 0, out);
    expect(Math.abs(out.yaw)).toBeLessThanOrEqual(60 * D + 1e-9);
  });
  it('smooths toward the target without overshoot and independent of frame rate', () => {
    let a = 0;
    for (let i = 0; i < 10; i++) a = smoothToward(a, 1, 7, 0.016);
    let b = 0;
    for (let i = 0; i < 5; i++) b = smoothToward(b, 1, 7, 0.032);
    expect(a).toBeCloseTo(b, 6);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(1);
    expect(smoothToward(0, 1, 7, 100)).toBeCloseTo(1);
  });
});

describe('wear', () => {
  it('starts below the threshold and is full when badly hurt', () => {
    expect(woundAmount(1)).toBe(0);
    expect(woundAmount(0.36)).toBe(0);
    expect(woundAmount(0.35)).toBe(0);
    expect(woundAmount(0.28)).toBeGreaterThan(0);
    expect(woundAmount(0.28)).toBeLessThan(1);
    expect(woundAmount(0.2)).toBe(1);
    expect(woundAmount(0.05)).toBe(1);
  });
  it('is none for the dead and when switched off', () => {
    expect(woundAmount(0.1, true)).toBe(0);
    expect(woundAmount(0.1, false, { ...LIFE_TUNING.wound, enabled: false })).toBe(0);
  });
  it('tints darker and greyer, lerped by the amount; none at zero', () => {
    const o = { r: 0, g: 0, b: 0 };
    woundTint(0.8, 0.4, 0.2, 0, o);
    expect(o).toEqual({ r: 0.8, g: 0.4, b: 0.2 });
    woundTint(0.8, 0.4, 0.2, 1, o);
    expect(o.r).toBeLessThan(0.8);
    expect(o.r + o.g + o.b).toBeLessThan(1.4);
    expect(o.r - o.b).toBeLessThan(0.6);
    const h = { r: 0, g: 0, b: 0 };
    woundTint(0.8, 0.4, 0.2, 0.5, h);
    expect(h.r).toBeGreaterThan(o.r);
    expect(h.r).toBeLessThan(0.8);
  });
  it('breathes with a 3-5 s period, slower when hurt', () => {
    const crossing = (w: number): number => {
      let t = 0;
      let prev = breathWave(0, 0, w);
      while (t < 20) {
        t += 0.01;
        const v = breathWave(t, 0, w);
        if (prev < 0 && v >= 0) return t;
        prev = v;
      }
      return NaN;
    };
    const healthy = crossing(0);
    const hurt = crossing(1);
    expect(healthy).toBeGreaterThan(2.9);
    expect(healthy).toBeLessThan(5.1);
    expect(hurt).toBeGreaterThan(healthy);
  });
});

function rig(clip = false) {
  const root = new Group();
  const chest = new Bone();
  chest.name = 'chest';
  const head = new Bone();
  head.name = 'head';
  head.position.y = 1;
  chest.add(head);
  root.add(chest);
  const clips = clip ? [new AnimationClip('idle', 1, [new QuaternionKeyframeTrack('head.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1])])] : [];
  return { root, head, chest, life: buildLifeRig(root, clips, 0.3)! };
}
const state = (o: Partial<LifeState> = {}): LifeState => ({ yaw: 0, pitch: 0, idle: 0, wound: 0, ...o });
const ident = new Quaternion();

describe('applyLife', () => {
  it('needs a head bone', () => {
    expect(buildLifeRig(new Group(), [], 0)).toBeNull();
  });
  it('turns the head about the up axis', () => {
    const r = rig();
    applyLife(r.life, state({ yaw: 40 * D }), 0);
    const f = new Vector3(0, 0, 1).applyQuaternion(r.head.quaternion);
    expect(Math.atan2(f.x, f.z)).toBeCloseTo(40 * D);
  });
  it('is additive on a clip-driven bone and idempotent on a free one', () => {
    const r = rig(true);
    r.head.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), 0.5);
    applyLife(r.life, state({ yaw: 0.2 }), 0);
    const f = new Vector3(0, 0, 1).applyQuaternion(r.head.quaternion);
    expect(Math.atan2(f.x, f.z)).toBeCloseTo(0.7);
    const free = rig(false);
    applyLife(free.life, state({ yaw: 0.2 }), 0);
    applyLife(free.life, state({ yaw: 0.2 }), 0);
    const g = new Vector3(0, 0, 1).applyQuaternion(free.head.quaternion);
    expect(Math.atan2(g.x, g.z)).toBeCloseTo(0.2);
  });
  it('breathes only when idle, and slumps only when worn and idle', () => {
    const t = 1.1;
    const a = rig();
    applyLife(a.life, state({ idle: 0 }), t);
    expect(a.chest.scale.y).toBeCloseTo(1);
    applyLife(a.life, state({ idle: 1 }), t);
    expect(Math.abs(a.chest.scale.y - 1)).toBeGreaterThan(0.001);
    expect(Math.abs(a.chest.scale.y - 1)).toBeLessThan(0.03);
    const w = rig();
    applyLife(w.life, state({ idle: 1, wound: 1 }), 0);
    expect(w.head.quaternion.angleTo(ident)).toBeGreaterThan(0.1);
    const moving = rig();
    applyLife(moving.life, state({ idle: 0, wound: 1 }), 0);
    expect(moving.head.quaternion.angleTo(ident)).toBeCloseTo(0);
  });
  it('does nothing when look, breathing and wear are switched off', () => {
    const r = rig();
    const off = { ...LIFE_TUNING, look: { ...LIFE_TUNING.look, enabled: false }, breath: { ...LIFE_TUNING.breath, enabled: false }, wound: { ...LIFE_TUNING.wound, enabled: false } };
    applyLife(r.life, state({ yaw: 1, pitch: 0.3, idle: 1, wound: 1 }), 2, off);
    expect(r.head.quaternion.angleTo(ident)).toBeCloseTo(0);
    expect(r.chest.scale.y).toBeCloseTo(1);
  });
});

describe('head turn does not build up', () => {
  it('a bone some other clip animates, with no mixer resetting it, holds the same pose frame after frame', () => {
    const root = new Bone();
    root.name = 'root';
    const head = new Bone();
    head.name = 'head';
    root.add(head);
    // Another clip animates the head, so the bone counts as tracked, but nothing plays it: the mixer never resets the bone.
    const clip = new AnimationClip('wave', 1, [new QuaternionKeyframeTrack('head.quaternion', [0], [0, 0, 0, 1])]);
    const rig = buildLifeRig(root, [clip], 0.3)!;
    const s = { yaw: 0.5, pitch: 0.1, idle: 1, wound: 0 };
    applyLife(rig, s, 0);
    const first = head.quaternion.clone();
    for (let i = 1; i < 200; i++) applyLife(rig, s, i / 60);
    expect(head.quaternion.angleTo(first)).toBeLessThan(1e-6);
  });
});

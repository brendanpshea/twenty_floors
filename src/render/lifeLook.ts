import { Object3D, Quaternion, Vector3, type AnimationClip } from 'three';

/**
 * Small life touches on rigged figures: the head turns toward what the creature is fighting or watching, an idle figure breathes,
 * and a badly hurt one slumps and looks drained. Everything here is pure math or allocation-free; src/render/entities.ts feeds it
 * and applies it after the animation mixer update (additive on top of the clip's pose, so clips still play).
 */
export const LIFE_TUNING = {
  /** Off switch for the whole feature. */
  enabled: true,
  look: {
    enabled: true,
    /** Head turn limits, radians (60 degrees yaw, 20 degrees pitch). */
    maxYaw: (60 * Math.PI) / 180,
    maxPitch: (20 * Math.PI) / 180,
    /** Exponential smoothing rate per second (higher is snappier). */
    rate: 7,
    /** Seconds a combat target keeps the head turned after the last attack or hit. */
    hold: 2.6,
    /** Out of combat, creatures turn their heads toward the nearest opponent within this many world units. */
    sight: 9,
  },
  breath: {
    enabled: true,
    /** Period in seconds, varied per instance by +- this fraction. */
    period: 4,
    periodVary: 0.25,
    /** Chest scale amplitude (fraction) and chest nod amplitude (radians). */
    scale: 0.014,
    nod: 0.012,
  },
  wound: {
    enabled: true,
    /** Wear begins below this health fraction and is full at `full`. */
    start: 0.35,
    full: 0.2,
    /** At full wear colours are mixed this far toward grey, then multiplied by `dim`. */
    desat: 0.4,
    dim: 0.82,
    /** Idle slump at full wear, radians: whole chest and extra head nod. */
    slumpChest: (7 * Math.PI) / 180,
    slumpHead: (9 * Math.PI) / 180,
    /** Breathing period stretch at full wear (slower, heavier). */
    slowBreath: 1.5,
    /** Easing rate per second of the wear amount. */
    rate: 2.2,
  },
};

export type LifeTuning = typeof LIFE_TUNING;

const clampN = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Wraps an angle difference into [-PI, PI). */
export function wrapAngle(d: number): number {
  const t = Math.PI * 2;
  d = (d + Math.PI) % t;
  if (d < 0) d += t;
  return d - Math.PI;
}

/** Head yaw (relative to the body) and pitch (up positive) wanted to face an offset, clamped to the tuning limits. */
export function lookAngles(
  bodyYaw: number,
  dx: number,
  dz: number,
  dy: number,
  out: { yaw: number; pitch: number },
  t: LifeTuning['look'] = LIFE_TUNING.look,
): void {
  const flat = Math.hypot(dx, dz);
  if (flat < 1e-3) {
    out.yaw = 0;
    out.pitch = 0;
    return;
  }
  out.yaw = clampN(wrapAngle(Math.atan2(dx, dz) - bodyYaw), -t.maxYaw, t.maxYaw);
  out.pitch = clampN(Math.atan2(dy, flat), -t.maxPitch, t.maxPitch);
}

/** Frame-rate independent ease of `cur` toward `want`. */
export function smoothToward(cur: number, want: number, rate: number, dt: number): number {
  return cur + (want - cur) * (1 - Math.exp(-rate * Math.max(0, dt)));
}

/** 0 when healthy, 1 when badly hurt; smooth between `start` and `full` health fractions. Dead creatures show none. */
export function woundAmount(hp: number, dead = false, t: LifeTuning['wound'] = LIFE_TUNING.wound): number {
  if (dead || !t.enabled || hp <= 0) return 0;
  const u = clampN((t.start - hp) / (t.start - t.full), 0, 1);
  return u * u * (3 - 2 * u);
}

/** Mixes an RGB triple toward its grey and dims it by the wear amount (0..1); writes into `out`. */
export function woundTint(
  r: number,
  g: number,
  b: number,
  w: number,
  out: { r: number; g: number; b: number },
  t: LifeTuning['wound'] = LIFE_TUNING.wound,
): void {
  if (w <= 0) {
    out.r = r;
    out.g = g;
    out.b = b;
    return;
  }
  const grey = r * 0.3 + g * 0.55 + b * 0.15;
  const m = t.desat * w;
  const k = 1 - (1 - t.dim) * w;
  out.r = (r + (grey - r) * m) * k;
  out.g = (g + (grey - g) * m) * k;
  out.b = (b + (grey - b) * m) * k;
}

/** Breathing wave (-1..1) for a figure: period varied by its seed phase (0..1) and stretched by wear. */
export function breathWave(time: number, seedPhase: number, wound: number, t: LifeTuning = LIFE_TUNING): number {
  const period = t.breath.period * (1 + (seedPhase * 2 - 1) * t.breath.periodVary) * (1 + (t.wound.slowBreath - 1) * wound);
  return Math.sin((time / period + seedPhase) * Math.PI * 2);
}

interface LifeBone {
  bone: Object3D;
  restQ: Quaternion;
  restS: Vector3;
  /** True when a clip animates this bone's rotation / scale (the mixer rewrites it each frame, so we only add on top). */
  qTracked: boolean;
  sTracked: boolean;
  /** Rig-space up (yaw) and right (pitch) axes expressed in the bone's local frame. */
  yawAxis: Vector3;
  pitchAxis: Vector3;
}

/** Cached bones for the life touches; built once per figure. */
export interface LifeRig {
  head: LifeBone | null;
  chest: LifeBone | null;
  /** 0..1 per instance (from the variation seed). */
  phase: number;
}

const _q = new Quaternion();
const _q2 = new Quaternion();
const _qa = new Quaternion();
const _qb = new Quaternion();
const _v = new Vector3();

function boneInfo(root: Object3D, bone: Object3D, clips: readonly AnimationClip[]): LifeBone {
  const n = bone.name;
  const tracked = (prop: string): boolean => clips.some((c) => c.tracks.some((tr) => tr.name === `${n}.${prop}`));
  root.getWorldQuaternion(_qa);
  bone.getWorldQuaternion(_qb);
  const rel = _qa.invert().multiply(_qb); // rest rotation of the bone in the rig's frame
  const inv = rel.clone().invert();
  return {
    bone,
    restQ: bone.quaternion.clone(),
    restS: bone.scale.clone(),
    qTracked: tracked('quaternion'),
    sTracked: tracked('scale'),
    yawAxis: new Vector3(0, 1, 0).applyQuaternion(inv),
    pitchAxis: new Vector3(1, 0, 0).applyQuaternion(inv),
  };
}

const find = (root: Object3D, names: string[]): Object3D | undefined => {
  for (const n of names) {
    const o = root.getObjectByName(n);
    if (o) return o;
  }
  return undefined;
};

/** Looks up the head and chest bones once (hero rigs: 'head', 'chest'; goblin rigs capitalise; some use 'spine'). Null when there is no head bone. */
export function buildLifeRig(root: Object3D, clips: readonly AnimationClip[], phase: number): LifeRig | null {
  root.updateMatrixWorld(true);
  const head = find(root, ['head', 'Head']);
  if (!head) return null;
  const chest = find(root, ['chest', 'Chest', 'spine', 'Spine']);
  return { head: boneInfo(root, head, clips), chest: chest ? boneInfo(root, chest, clips) : null, phase };
}

/** Per-entity smoothed state. */
export interface LifeState {
  /** Head yaw / pitch (radians, relative to the body; pitch up positive). */
  yaw: number;
  pitch: number;
  /** 0..1: how idle the figure is (breathing and slump on) and how worn it is. */
  idle: number;
  wound: number;
}

/** Applies the life touches to the cached bones, after the mixer update. No allocation. */
export function applyLife(rig: LifeRig, s: LifeState, time: number, t: LifeTuning = LIFE_TUNING): void {
  const h = rig.head;
  if (h) {
    const slump = t.wound.enabled ? t.wound.slumpHead * s.wound * s.idle : 0;
    // Rotation about the right axis is positive nodding down, so a raised head is negative.
    const pitch = (t.look.enabled ? -s.pitch : 0) + slump;
    _q.setFromAxisAngle(h.yawAxis, t.look.enabled ? s.yaw : 0);
    _q2.setFromAxisAngle(h.pitchAxis, pitch);
    if (!h.qTracked) h.bone.quaternion.copy(h.restQ);
    h.bone.quaternion.multiply(_q).multiply(_q2);
  }
  const c = rig.chest;
  if (c) {
    const w = t.wound.enabled ? s.wound : 0;
    const wave = t.breath.enabled ? breathWave(time, rig.phase, w, t) * s.idle : 0;
    const slump = t.wound.slumpChest * w * s.idle;
    if (!c.qTracked) c.bone.quaternion.copy(c.restQ);
    if (slump !== 0 || wave !== 0) {
      _q.setFromAxisAngle(c.pitchAxis, slump + wave * t.breath.nod);
      c.bone.quaternion.multiply(_q);
    }
    if (!c.sTracked) c.bone.scale.copy(c.restS);
    if (wave !== 0) {
      const a = wave * t.breath.scale;
      _v.set(1 + a * 0.5, 1 + a, 1 + a * 0.5);
      c.bone.scale.multiply(_v);
    }
  }
}

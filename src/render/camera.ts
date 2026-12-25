import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { CAMERA_HOLD, actionFor, isTypingTarget } from '../input/keymap';
import type { KeyAction } from '../input/keymap';
import { CAMERA_TUNING, deadZoneTarget } from './cameraTuning';
import type { NdcBox } from './cameraTuning';
import { minimalPan } from './framing';
import type { FramePoint } from './framing';
import { angleDiff, clamp } from './util';

const PITCH_MIN = MathUtils.degToRad(35);
const PITCH_MAX = MathUtils.degToRad(80);
const DIST_MIN = CAMERA_TUNING.zoomMinDist;
const DIST_MAX = CAMERA_TUNING.zoomMaxDist;
const TAP_SLOP = 8;
/** Overview looks almost straight down; a hair off vertical keeps lookAt's up vector stable. */
const OVERVIEW_PITCH = MathUtils.degToRad(88);
const FAR = 160;

interface Ptr {
  id: number;
  x: number;
  y: number;
  sx: number;
  sy: number;
  type: string;
  button: number;
  moved: boolean;
}

/** Radians (about 25 degrees) of finger twist ignored before a two-finger gesture also turns the camera. */
const TWIST_LOCK = 0.45;

type Gesture = 'none' | 'pan' | 'rotate' | 'multi';

/**
 * Orbit camera around a ground target: pitch/distance clamped, smooth damping,
 * mouse and touch gestures, keyboard. Reports taps and hover as client coordinates.
 */
export class CameraRig {
  readonly camera = new PerspectiveCamera(40, 1, 0.5, FAR);
  /** Desired target (ground point). */
  readonly target = new Vector3();
  /** Smoothed target actually looked at. */
  readonly focus = new Vector3();
  yaw = 0.55;
  pitch = MathUtils.degToRad(55);
  dist = 22;
  get viewYaw(): number {
    return this.cYaw;
  }
  get viewDist(): number {
    return this.cDist;
  }
  get viewPitch(): number {
    return this.cPitch;
  }
  private cYaw = this.yaw;
  private cPitch = this.pitch;
  private cDist = this.dist;
  private distMax: number = DIST_MAX;
  /** The viewport's own zoom-out limit (phones read worse when far out); the overview may still go past it. */
  private zoomCap: number = DIST_MAX;

  /** A new zoom-out limit for this viewport (at most the rig's hard clamp); the camera comes in if it is past it. */
  setZoomCap(d: number): void {
    this.zoomCap = clamp(d, DIST_MIN, DIST_MAX);
    if (this.overview) return;
    this.distMax = this.zoomCap;
    if (this.dist > this.distMax) this.dist = this.distMax;
  }
  private pitchMax = PITCH_MAX;
  /** The view to return to when the overview is switched off; null while it is off. */
  private beforeOverview: { yaw: number; pitch: number; dist: number; x: number; z: number; follow: CameraRig['follow']; softOff: boolean } | null = null;
  private boundsX = 48;
  private boundsZ = 48;
  heightAt: (x: number, z: number) => number = () => 0;
  /** Writes the followed position into `out`; returns false if nothing to follow. */
  follow: ((out: Vector3) => boolean) | null = null;
  /**
   * Following with a dead zone (exploring): the hero may move inside the middle of the clear box without the camera moving; past it the camera
   * glides to keep the hero on the zone's edge. `active` false (a fight) makes it a plain hard follow. Any hand or scripted camera move
   * (drag, keys, focusOn, frameTo, overview) switches it off until `setSoftFollow` or `resumeFollow` is called again.
   */
  soft: { pos: (out: Vector3) => boolean; box: () => NdcBox | undefined; active: () => boolean; look?: () => FramePoint | null } | null = null;
  /** Seconds left of easing back gently after something looked at (a chest) is let go. */
  private easeBack = 0;
  private softOff = false;
  private tmp2 = new Vector3();
  private tmp3 = new Vector3();

  /** Follow with a dead zone and clear any hard follow. */
  setSoftFollow(soft: NonNullable<CameraRig['soft']>): void {
    this.soft = soft;
    this.follow = null;
    this.softOff = false;
  }

  /** Hard follow (or none with null); clears any dead-zone follow. */
  setFollow(f: CameraRig['follow']): void {
    this.follow = f;
    this.soft = null;
    this.softOff = false;
  }

  /** Nothing is following right now (it was never set, or a pan / framing / focus switched it off). */
  get followSuspended(): boolean {
    return this.softOff || (!this.follow && !this.soft);
  }

  /** Switch a dead-zone follow that a pan or a look-around suspended back on. */
  resumeFollow(): void {
    if (this.soft) this.softOff = false;
  }

  private stopFollow(): void {
    this.follow = null;
    this.softOff = true;
  }
  onTap: ((clientX: number, clientY: number) => void) | null = null;
  onHover: ((clientX: number, clientY: number, inside: boolean) => void) | null = null;
  /** A right click that was not a drag. */
  onSecondary: (() => void) | null = null;

  private ptrs = new Map<number, Ptr>();
  private gesture: Gesture = 'none';
  private tapCandidate = false;
  private pinchDist = 0;
  private pinchAng = 0;
  /** Twist since the two fingers landed, and whether it has passed TWIST_LOCK (until then a pinch only zooms and pans). */
  private twistAcc = 0;
  private twistOn = false;
  private pinchX = 0;
  private pinchY = 0;
  /** Camera keys held right now, by physical key (so Shift can be let go first). */
  private keys = new Map<string, KeyAction>();
  private tmp = new Vector3();
  private shakeAmp = 0;
  private nudgeX = 0;
  private nudgeZ = 0;
  private attached = false;
  private snapNext = true;
  /** Counts the player's own camera moves (drag, pinch, wheel, keys): lets the game see that the view was changed by hand. */
  userMoves = 0;

  /** The default distance for this viewport (see cameraTuning.defaultDistance); the renderer sets it. */
  private baseDist = 22;
  /** The player's own zoom as a multiple of the default distance, kept for the session (null: never zoomed by hand or reset). */
  private zoomPref: number | null = null;

  /** The distance the camera rests at: the viewport default, scaled by the player's own zoom when they have set one. */
  get restDist(): number {
    return clamp(this.baseDist * (this.zoomPref ?? 1), DIST_MIN, this.distMax);
  }

  /**
   * A new default distance (viewport changed, floor entered). The camera follows it only when it was resting at the old one: a
   * framed action keeps its own distance and returns to the new rest later.
   */
  setDefaultDist(d: number, instant: boolean): void {
    if (this.overview) return;
    const resting = Math.abs(this.dist - this.restDist) < 0.05;
    this.baseDist = d;
    if (resting) {
      this.dist = this.restDist;
      if (instant) this.snapNext = true;
    }
  }

  /** Back to the default view: the default distance (the player's zoom preference is dropped). The caller re-centres. */
  resetZoom(instant: boolean): void {
    this.zoomPref = null;
    this.dist = this.restDist;
    if (instant) this.snapNext = true;
  }

  /** One zoom step by a button: the wanted distance times `factor`, counted as the player's own zoom. */
  zoomBy(factor: number): void {
    this.userMoves++;
    this.dist = clamp(this.dist * factor, DIST_MIN, this.distMax);
    this.noteUserZoom();
  }

  private noteUserZoom(): void {
    this.zoomPref = this.dist / this.baseDist;
  }

  /** The farthest the camera may back off (grows in overview). */
  get maxDist(): number {
    return this.distMax;
  }

  get minDist(): number {
    return DIST_MIN;
  }

  /** The desired distance (not the eased one). */
  get wantDist(): number {
    return this.dist;
  }

  /** Move the target and the distance together (a framing of several creatures); stops following. */
  frameTo(x: number, z: number, dist: number, instant: boolean): void {
    this.target.set(x, 0, z);
    this.clampTarget();
    this.dist = clamp(dist, DIST_MIN, this.distMax);
    this.stopFollow();
    if (instant) this.snapNext = true;
  }

  constructor(private readonly canvas: HTMLCanvasElement) {}

  setBounds(widthCells: number, heightCells: number, cell: number): void {
    this.boundsX = widthCells * cell;
    this.boundsZ = heightCells * cell;
    if (this.beforeOverview) this.fitOverview();
  }

  get overview(): boolean {
    return this.beforeOverview !== null;
  }

  /**
   * Whole-floor view for reviewing layouts: looks straight down from far enough to frame the
   * floor, north up. Pan, zoom and rotate still work (zoom stops at the framing distance).
   * Switching it off restores the view and follow target it replaced.
   */
  setOverview(on: boolean): void {
    if (on === this.overview) return;
    if (on) {
      this.beforeOverview = { yaw: this.yaw, pitch: this.pitch, dist: this.dist, x: this.target.x, z: this.target.z, follow: this.follow, softOff: this.softOff };
      this.stopFollow();
      this.pitchMax = OVERVIEW_PITCH;
      this.fitOverview();
    } else {
      const b = this.beforeOverview;
      this.beforeOverview = null;
      this.distMax = this.zoomCap;
      this.pitchMax = PITCH_MAX;
      this.camera.far = FAR;
      this.camera.updateProjectionMatrix();
      if (b) {
        this.yaw = b.yaw;
        this.pitch = b.pitch;
        this.dist = b.dist;
        this.target.set(b.x, 0, b.z);
        // A follow target chosen while in overview wins over the one saved on the way in.
        if (!this.follow) {
          this.follow = b.follow;
          this.softOff = b.softOff;
        }
      }
    }
    this.snapNext = true;
  }

  /** Centre on the floor and back off until both its width and its depth fit the viewport. */
  private fitOverview(): void {
    const t = Math.tan(MathUtils.degToRad(this.camera.fov) / 2);
    const fit = Math.max(this.boundsZ / 2 / t, this.boundsX / 2 / (t * this.camera.aspect)) * 1.05;
    this.distMax = Math.max(DIST_MAX, fit);
    this.dist = this.distMax;
    this.yaw = 0;
    this.pitch = OVERVIEW_PITCH;
    this.target.set(this.boundsX / 2, 0, this.boundsZ / 2);
    this.camera.far = Math.max(FAR, this.distMax * 1.5);
    this.camera.updateProjectionMatrix();
    this.snapNext = true;
  }

  /** Jump to a world position without giving up the follow (a floor being entered). */
  aimAt(x: number, z: number): void {
    this.target.set(x, 0, z);
    this.clampTarget();
    this.snapNext = true;
  }

  /** Jump or ease to a world position. */
  focusOn(x: number, z: number, instant: boolean): void {
    this.target.set(x, 0, z);
    this.clampTarget();
    this.stopFollow();
    if (instant) this.snapNext = true;
  }

  setView(v: { yaw?: number; pitch?: number; dist?: number }, instant = true): void {
    if (v.yaw !== undefined) this.yaw = v.yaw;
    if (v.pitch !== undefined && Number.isFinite(v.pitch)) this.pitch = clamp(v.pitch, PITCH_MIN, this.pitchMax);
    if (v.dist !== undefined) this.dist = clamp(v.dist, DIST_MIN, this.distMax);
    if (instant) this.snapNext = true;
  }

  private clampTarget(): void {
    this.target.x = clamp(this.target.x, 0, this.boundsX);
    this.target.z = clamp(this.target.z, 0, this.boundsZ);
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    if (this.beforeOverview) this.fitOverview();
  }

  // ---- input -------------------------------------------------------------

  attach(): void {
    if (this.attached) return;
    this.attached = true;
    const c = this.canvas;
    c.addEventListener('pointerdown', this.onDown);
    c.addEventListener('pointermove', this.onMove);
    c.addEventListener('pointerup', this.onUp);
    c.addEventListener('pointercancel', this.onCancel);
    c.addEventListener('pointerleave', this.onLeave);
    c.addEventListener('wheel', this.onWheel, { passive: false });
    c.addEventListener('contextmenu', this.onContext);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onDown);
    c.removeEventListener('pointermove', this.onMove);
    c.removeEventListener('pointerup', this.onUp);
    c.removeEventListener('pointercancel', this.onCancel);
    c.removeEventListener('pointerleave', this.onLeave);
    c.removeEventListener('wheel', this.onWheel);
    c.removeEventListener('contextmenu', this.onContext);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.ptrs.clear();
    this.keys.clear();
  }

  private onContext = (e: Event): void => e.preventDefault();

  private onDown = (e: PointerEvent): void => {
    if (e.target !== this.canvas) return;
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const p: Ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, type: e.pointerType, button: e.button, moved: false };
    this.ptrs.set(e.pointerId, p);
    if (this.ptrs.size === 1) {
      this.tapCandidate = e.button === 0;
      // Left and middle drags slide the camera; right drag turns it.
      this.gesture = e.button === 0 || e.button === 1 ? 'pan' : 'rotate';
    } else {
      this.tapCandidate = false;
      this.beginMulti();
    }
    e.preventDefault();
  };

  private beginMulti(): void {
    this.gesture = 'multi';
    const [a, b] = this.firstTwo();
    if (!a || !b) return;
    this.pinchDist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    this.pinchAng = Math.atan2(b.y - a.y, b.x - a.x);
    this.twistAcc = 0;
    this.twistOn = false;
    this.pinchX = (a.x + b.x) / 2;
    this.pinchY = (a.y + b.y) / 2;
    a.moved = b.moved = true;
  }

  private firstTwo(): [Ptr | undefined, Ptr | undefined] {
    let a: Ptr | undefined;
    let b: Ptr | undefined;
    for (const p of this.ptrs.values()) {
      if (!a) a = p;
      else if (!b) {
        b = p;
        break;
      }
    }
    return [a, b];
  }

  private onMove = (e: PointerEvent): void => {
    const p = this.ptrs.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse' && this.onHover) this.onHover(e.clientX, e.clientY, true);
      return;
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.gesture === 'multi' && this.ptrs.size >= 2) {
      const [a, b] = this.firstTwo();
      if (!a || !b) return;
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      this.userMoves++;
      this.dist = clamp(this.dist * (this.pinchDist / d), DIST_MIN, this.distMax);
      this.noteUserZoom();
      // Pinching never turns the view by accident: the fingers must twist past TWIST_LOCK first.
      const dAng = angleDiff(this.pinchAng, ang);
      if (!this.twistOn) {
        this.twistAcc += dAng;
        if (Math.abs(this.twistAcc) > TWIST_LOCK) this.twistOn = true;
      } else {
        this.yaw += dAng;
      }
      this.panPixels(mx - this.pinchX, my - this.pinchY);
      this.pinchDist = d;
      this.pinchAng = ang;
      this.pinchX = mx;
      this.pinchY = my;
      return;
    }
    if (!p.moved) {
      if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > TAP_SLOP) {
        p.moved = true;
        this.tapCandidate = false;
      }
      return;
    }
    if (this.gesture === 'pan') {
      this.userMoves++;
      this.panPixels(dx, dy);
    } else if (this.gesture === 'rotate') {
      this.userMoves++;
      this.yaw -= dx * 0.006;
      this.pitch = clamp(this.pitch + dy * 0.004, PITCH_MIN, this.pitchMax);
    }
  };

  private onUp = (e: PointerEvent): void => {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    this.ptrs.delete(e.pointerId);
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (this.ptrs.size === 0) {
      if (this.tapCandidate && !p.moved && p.button === 0 && this.onTap) this.onTap(e.clientX, e.clientY);
      else if (!p.moved && p.button === 2 && p.type === 'mouse') this.onSecondary?.();
      this.tapCandidate = false;
      this.gesture = 'none';
    } else if (this.ptrs.size === 1) {
      // Back to one finger after a pinch: keep panning, never tap.
      for (const q of this.ptrs.values()) {
        q.moved = true;
        q.sx = q.x;
        q.sy = q.y;
      }
      this.gesture = 'pan';
      this.tapCandidate = false;
    } else {
      this.beginMulti();
    }
  };

  private onCancel = (e: PointerEvent): void => {
    this.ptrs.delete(e.pointerId);
    if (this.ptrs.size === 0) {
      this.gesture = 'none';
      this.tapCandidate = false;
    } else if (this.ptrs.size === 1) {
      this.gesture = 'pan';
      this.tapCandidate = false;
      for (const q of this.ptrs.values()) q.moved = true;
    }
  };

  private onLeave = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && this.onHover && !this.ptrs.has(e.pointerId)) this.onHover(e.clientX, e.clientY, false);
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.userMoves++;
    const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 400 : 1;
    this.dist = clamp(this.dist * Math.exp(e.deltaY * unit * 0.0012), DIST_MIN, this.distMax);
    this.noteUserZoom();
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (isTypingTarget(e.target)) return;
    const a = actionFor(e);
    if (a && CAMERA_HOLD.has(a)) this.keys.set(e.code || e.key, a);
  };
  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code || e.key);
  };
  private onBlur = (): void => {
    this.keys.clear();
    this.ptrs.clear();
    this.gesture = 'none';
  };

  /** Pan by a screen-space drag, "grabbing" the ground. Suspends following. */
  private panPixels(dx: number, dy: number): void {
    const h = this.canvas.clientHeight || 1;
    const wpp = (2 * this.cDist * Math.tan(MathUtils.degToRad(this.camera.fov) / 2)) / h;
    const sinP = Math.max(0.3, Math.sin(this.cPitch));
    const rx = Math.cos(this.cYaw);
    const rz = -Math.sin(this.cYaw);
    const fx = -Math.sin(this.cYaw);
    const fz = -Math.cos(this.cYaw);
    this.target.x += -rx * dx * wpp + fx * dy * (wpp / sinP);
    this.target.z += -rz * dx * wpp + fz * dy * (wpp / sinP);
    this.clampTarget();
    this.stopFollow();
  }

  // ---- per frame ---------------------------------------------------------

  update(dt: number): void {
    if (this.keys.size > 0) {
      const held = new Set(this.keys.values());
      this.userMoves++;
      let kx = 0;
      let kz = 0;
      if (held.has('camPanLeft')) kx -= 1;
      if (held.has('camPanRight')) kx += 1;
      if (held.has('camPanUp')) kz += 1;
      if (held.has('camPanDown')) kz -= 1;
      if (kx !== 0 || kz !== 0) {
        const sp = this.cDist * 0.9 * dt;
        const rx = Math.cos(this.cYaw);
        const rz = -Math.sin(this.cYaw);
        const fx = -Math.sin(this.cYaw);
        const fz = -Math.cos(this.cYaw);
        this.target.x += (rx * kx + fx * kz) * sp;
        this.target.z += (rz * kx + fz * kz) * sp;
        this.clampTarget();
        this.stopFollow();
      }
      if (held.has('camLeft')) this.yaw += 1.7 * dt;
      if (held.has('camRight')) this.yaw -= 1.7 * dt;
      if (held.has('camZoomIn')) this.dist = clamp(this.dist * Math.exp(-1.3 * dt), DIST_MIN, this.distMax);
      if (held.has('camZoomOut')) this.dist = clamp(this.dist * Math.exp(1.3 * dt), DIST_MIN, this.distMax);
      if (held.has('camZoomIn') || held.has('camZoomOut')) this.noteUserZoom();
    }
    if (this.follow && this.follow(this.tmp)) {
      this.target.x = this.tmp.x;
      this.target.z = this.tmp.z;
      this.clampTarget();
    } else if (this.soft && !this.softOff) this.softFollowStep(dt);

    const snap = this.snapNext;
    this.snapNext = false;
    const k = snap ? 1 : 1 - Math.exp(-dt * 9);
    const ka = snap ? 1 : 1 - Math.exp(-dt * 12);
    this.focus.x += (this.target.x - this.focus.x) * k;
    this.focus.z += (this.target.z - this.focus.z) * k;
    const gy = this.heightAt(this.focus.x, this.focus.z);
    this.focus.y += (gy - this.focus.y) * (snap ? 1 : 1 - Math.exp(-dt * 5));
    this.cYaw += angleDiff(this.cYaw, this.yaw) * ka;
    this.cPitch += (this.pitch - this.cPitch) * ka;
    this.cDist += (this.dist - this.cDist) * ka;

    const cp = Math.cos(this.cPitch);
    this.camera.position.set(
      this.focus.x + Math.sin(this.cYaw) * cp * this.cDist,
      this.focus.y + Math.sin(this.cPitch) * this.cDist,
      this.focus.z + Math.cos(this.cYaw) * cp * this.cDist,
    );
    if (this.shakeAmp > 0.002) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeAmp;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeAmp;
      this.camera.position.z += (Math.random() - 0.5) * this.shakeAmp;
      this.shakeAmp *= Math.exp(-dt * 14);
    } else this.shakeAmp = 0;
    if (this.nudgeX !== 0 || this.nudgeZ !== 0) {
      this.camera.position.x += this.nudgeX;
      this.camera.position.z += this.nudgeZ;
      const k = Math.exp(-dt * 9);
      this.nudgeX *= k;
      this.nudgeZ *= k;
      if (Math.abs(this.nudgeX) + Math.abs(this.nudgeZ) < 0.002) this.nudgeX = this.nudgeZ = 0;
    }
    this.camera.lookAt(this.focus);
  }

  /** One frame of the dead-zone follow: move the target only when the hero has left the zone, by just enough to bring it back to the zone's edge. */
  private softFollowStep(dt: number): void {
    const s = this.soft;
    if (!s || !s.pos(this.tmp)) return;
    const hero = this.tmp;
    if (!s.active()) {
      this.target.x = hero.x;
      this.target.z = hero.z;
      this.clampTarget();
      return;
    }
    const cam = this.camera;
    cam.updateMatrixWorld();
    const head = this.tmp2.set(hero.x, hero.y + 0.9, hero.z);
    const ndc = this.tmp3.copy(head).project(cam);
    const box = s.box() ?? { left: -1, right: 1, top: 1, bottom: -1 };
    if (ndc.z > 1) {
      this.target.x = hero.x;
      this.target.z = hero.z;
      this.clampTarget();
      return;
    }
    // Something worth seeing nearby (an unopened chest): hold the hero and it on screen together.
    const at = s.look?.() ?? null;
    if (at) {
      // Too far apart to show both (a narrow phone): lean that way as far as the hero's own place on screen allows.
      let pan: ReturnType<typeof minimalPan> = null;
      for (let t = 1; !pan && t > 0.2; t -= 0.1) {
        const toward = { x: hero.x + (at.x - hero.x) * t, z: hero.z + (at.z - hero.z) * t, ...(at.y === undefined ? {} : { y: at.y }) };
        pan = minimalPan(
          { points: [{ x: hero.x, z: hero.z, y: CAMERA_TUNING.figureHeight }, toward], yaw: this.yaw, pitch: this.pitch, fov: cam.fov, aspect: cam.aspect, minDist: this.dist, maxDist: this.dist, box },
          this.target.x,
          this.target.z,
          this.dist,
        );
      }
      if (pan) {
        this.easeBack = 1;
        this.glideTo(pan.x, pan.z, dt);
        return;
      }
    }
    this.easeBack = Math.max(0, this.easeBack - dt);
    const want = deadZoneTarget({ x: ndc.x, y: ndc.y }, box);
    if (!want) return;
    // Where the ground would have to be, under the current view, for the hero to stand at `want`; slide the view by the difference.
    const ray = this.tmp3.set(want.x, want.y, 0.5).unproject(cam).sub(cam.position);
    if (ray.y > -1e-4) return;
    const t = (head.y - cam.position.y) / ray.y;
    const px = cam.position.x + ray.x * t;
    const pz = cam.position.z + ray.z * t;
    const tx = this.focus.x + (head.x - px);
    const tz = this.focus.z + (head.z - pz);
    if (this.easeBack > 0) this.glideTo(tx, tz, dt);
    else {
      this.target.set(tx, 0, tz);
      this.clampTarget();
    }
  }

  /** Move the target toward a point no faster than `exploreLookSpeed`: well above a walk, so it never trails, but no jump. */
  private glideTo(x: number, z: number, dt: number): void {
    const dx = x - this.target.x;
    const dz = z - this.target.z;
    const d = Math.hypot(dx, dz);
    const k = this.snapNext || d < 1e-6 ? 1 : Math.min(1, (CAMERA_TUNING.exploreLookSpeed * dt) / d);
    this.target.x += dx * k;
    this.target.z += dz * k;
    this.clampTarget();
  }

  /** A small push of the camera along a world direction that eases back (a heavy blow lands). */
  nudge(dx: number, dz: number, amount: number): void {
    const l = Math.hypot(dx, dz) || 1;
    this.nudgeX = (dx / l) * amount;
    this.nudgeZ = (dz / l) * amount;
  }

  /** A brief positional shake (world units, decays in ~0.2 s). */
  shake(amount: number): void {
    this.shakeAmp = Math.max(this.shakeAmp, amount);
  }
}

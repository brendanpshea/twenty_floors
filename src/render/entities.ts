import {
  CapsuleGeometry,
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Points,
  PointsMaterial,
  CircleGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  Sprite,
  SpriteMaterial,
  CanvasTexture,
  SRGBColorSpace,
} from 'three';
import type { AnimationAction, Material, MeshLambertMaterial, Object3D, Quaternion } from 'three';
import type { AnimName, Faction, GridPos, Size, ThemeId, VisualSpec } from '../core/types';
import { hpBandOf } from '../core/hpBand';
import type { ModelCache, ModelLook } from './modelCache';
import { variationFor, hashString } from './variation';
import { LIFE_TUNING, applyLife, lookAngles, smoothToward, woundAmount, woundTint, type LifeState } from './lifeLook';
import { expressionFor } from './faces';
import { gearRoleOf, isUnique, monsterDef } from './monsterGear';
import { coversTarget } from './occlusion';
import { createStandIn } from './standins';
import type { BodyAnimState } from './procBodies';
import { buildObjectFigure, objectPack } from './objectModels';
import { loadPropModels, packsReady } from './propModels';
import { GeoBuilder } from './gb';
import { StatusMarks, veilFor } from './statusMarks';
import { STATUS_IDS, type StatusId } from './spellFx';
import type { Figure } from './standins';
import { CELL, angleDiff, clamp } from './util';

/** Walking speed in cells per second. */
const MOVE_CELLS_PER_SEC = 6;

/** Draw scale of procedural stand-ins by Size. Real models carry their size in the manifest scale. */
const SIZE_SCALE: Record<Size, number> = { tiny: 0.5, small: 0.8, medium: 1, large: 1.7, huge: 2.3 };
const RING_SCALE: Record<Size, number> = { tiny: 0.65, small: 0.82, medium: 1, large: 1.2, huge: 1.45 };
const ANIM_DUR: Record<AnimName, number> = { idle: 0, walk: 0, attack: 0.55, hit: 0.42, death: 0.9, cast: 0.85, shoot: 0.6, block: 0.5, dodge: 0.45 };

interface MoveJob {
  path: GridPos[];
  resolve: () => void;
}

/** Time budget (seconds) a model clip is fitted to, so a long clip (a mage's 2.5 s cast) never stalls combat pacing. */
const CLIP_BUDGET: Partial<Record<AnimName, number>> = { cast: 1.0, shoot: 0.6, block: 0.45, dodge: 0.45, hit: 0.5, attack: 0.9 };
/** The fastest a clip is ever played (beyond this it is cut short instead). */
const CLIP_MAX_RATE = 2.5;

interface OneShot {
  /** Playback rate applied to the model clip (1 when it already fits its budget). */
  rate: number;
  anim: AnimName;
  t: number;
  dur: number;
  resolve: () => void;
  /** True when a model clip drives this animation. */
  clip: boolean;
  /** False while the entity is still turning toward the target; the animation starts once aligned. */
  started: boolean;
  waitT: number;
}

/** How much brighter a living enemy is drawn (its material colour times this; see setFlashOpacity). */
const ENEMY_LIFT = 1.45;
const tintScratch = { r: 0, g: 0, b: 0 };

export class Entity {
  readonly root = new Group();
  readonly body = new Group();
  readonly proxy: Mesh;
  figure: Figure;
  cell: GridPos;
  readonly fp = 1;
  scale = 1;
  /** Growth on top of the figure's own scale (an Enlarge spell): eased toward growTarget each frame. */
  grow = 1;
  growTarget = 1;
  /** How solid the creature is drawn (Greater Invisibility: about a third), eased toward veilTarget. */
  veil = 1;
  veilTarget = 1;
  /** Scout silhouette: opacity cap on top of the veil while the creature is only heard, not seen (1 = off). */
  ghost = 1;
  /** Mirror Image: the ghostly duplicates circling the creature. */
  images: Mesh[] = [];
  /** Hunter's Mark: the rotating rune hovering above the creature, and how long it has been up (it pops in). */
  mark: Group | null = null;
  /** Vanish: the "?" over an enemy that lost track of the hero. */
  lostSprite: Sprite | null = null;
  /** The floor's key: a small gold key glinting over the key-carrier (or rising over the hero as it is picked up), and how long it has been up. */
  keySprite: Sprite | null = null;
  keyT = 0;
  /** An attackable object's badge over it (src/game/objectMarks.ts): 'hatch:3' (countdown), 'hatch:!' (will hatch), 'seal' or 'anchor'. */
  badge: string | null = null;
  badgeSprite: Sprite | null = null;
  /** Lasting condition and buff markers (statusMarks.ts): the ids, and the group of meshes they draw. */
  statuses: StatusId[] = [];
  statusGroup: Group | null = null;
  markT = 0;
  yaw = 0;
  targetYaw = 0;
  moveQueue: MoveJob[] = [];
  cur: MoveJob | null = null;
  curIndex = 0;
  segFromX = 0;
  segFromY = 0;
  segFromZ = 0;
  segLen = 0;
  segStarted = false;
  moving = false;
  walkPhase = 0;
  oneShot: OneShot | null = null;
  deathU = 0;
  /** True once a model's death clip has been played to its end (or jumped to it). */
  deathClipDone = false;
  lastShade = 1;
  dead = false;
  /** A fallen foe that can be searched: still pickable. */
  searchable = false;
  chestOpen = 0;
  chestWantOpen = false;
  flash = 0;
  glow = 0;
  /** A Death Throe glow in the creature's element colour (0xRRGGBB): builds for `dur` seconds, then fades. */
  pulse: { t: number; dur: number; color: number } | null = null;
  lastPulse = 0;
  lastFlash = -1;
  lastGlow = -1;
  opacity = 1;
  /** 1 normally; eases towards 0.3 while this creature would hide the camera target. */
  occFade = 1;
  /** How far (world units) the attack lunge carries toward the target. */
  reach = 0.6;
  /** Knock-back from an impact effect: eased out to a peak, then a damped spring back. */
  knock: { t: number; dx: number; dz: number; amp: number; peaked: boolean; resolve: () => void } | null = null;
  /** Falling into / climbing out of a hazard (dropEntity / riseEntity). */
  fx: { mode: 'drop' | 'rise'; lava: boolean; t: number; dur: number; sink: number; resolve: () => void } | null = null;
  lastOpacity = 1;
  seed: number;
  visible = true;
  selected = false;
  targetable = false;
  hp = 1;
  ring: Mesh | null = null;
  targetRing: Mesh | null = null;
  /** A faint red ring at an enemy's feet, so a dark creature in a dark room can still be found (hidden once it dies). */
  footRing: Mesh | null = null;
  /** HOUSE RULE (flight): how high the model floats now and where it is headed (world units), and the soft shadow left on the ground. */
  lift = 0;
  liftTarget = 0;
  liftShadow: Mesh | null = null;
  bar: Group | null = null;
  barFill: Sprite | null = null;
  baseAction: AnimationAction | null = null;
  activeShot: AnimationAction | null = null;
  swapToken = 0;
  height = 1.8;
  /** Per-instance size offset from src/render/variation.ts (1, 1 = none). */
  varyScale = 1;
  varyWidth = 1;
  /** Life touches (src/render/lifeLook.ts): smoothed head angles, idle and wear amounts. */
  life: LifeState = { yaw: 0, pitch: 0, idle: 0, wound: 0 };
  lastWound = 0;
  /** What the head follows: a creature id (or a fixed cell centre) for `lookT` more seconds after a strike; else `autoId`, the nearest opponent. */
  lookId: string | null = null;
  lookX = 0;
  lookZ = 0;
  lookT = 0;
  autoId: string | null = null;
  /** Wanted head angles (scratch, reused every frame). */
  readonly want = { yaw: 0, pitch: 0 };

  constructor(
    readonly id: string,
    readonly faction: Faction,
    readonly size: Size,
    readonly spec: VisualSpec,
    pos: GridPos,
    figure: Figure,
    proxyGeo: CylinderGeometry,
    proxyMat: Material,
  ) {
    this.figure = figure;
    this.cell = { x: pos.x, y: pos.y };
    this.seed = (id.length * 7.31 + id.charCodeAt(0) * 0.37) % 6.28;
    this.body.add(figure.root);
    this.root.add(this.body);
    this.proxy = new Mesh(proxyGeo, proxyMat);
    this.proxy.userData.entityId = id;
    this.root.add(this.proxy);
    this.applyFigureScale();
  }

  /** Scale policy: stand-ins by Size, models by manifest scale (already in the figure) times VisualSpec.scale. */
  applyFigureScale(): void {
    const vs = (this.spec.scale ?? 1) * this.varyScale;
    this.scale = (this.figure.kind === 'model' || this.figure.kind === 'rest' || this.figure.fixedScale ? 1 : SIZE_SCALE[this.size]) * vs * this.grow;
    this.height = this.figure.height * this.scale;
    const r = Math.min(2.4, Math.max(0.8, 0.28 * this.height + 0.35)); // capped so a dragon does not swallow clicks meant for neighbouring cells
    const h = Math.max(1.5, this.height + 0.3);
    this.proxy.scale.set(r, h, r);
    this.proxy.position.y = h / 2;
    const w = (this.spec.widthScale ?? 1) * this.varyWidth;
    this.body.scale.set(this.scale * w, this.scale, this.scale * w);
    if (this.bar) this.bar.position.y = this.height + 0.5;
  }
}

export interface EntityHost {
  group: Group;
  groundAt(x: number, y: number): number;
  models: ModelCache;
  shadowsOn(): boolean;
  theme(): ThemeId;
  /** World Y of the lava surface, or null on floors without lava. */
  lavaY?(): number | null;
  /** A creature has just arrived at cell `to` coming from `from` (liquid ripples). */
  onStep?(from: GridPos, to: GridPos): void;
  /** False on the low tier: attackable objects keep their procedural stand-ins instead of the prop-pack models. */
  objectModels?(): boolean;
  /** False on the low tier: no wound tint (look-at, breathing and slump stay). */
  woundTint?(): boolean;
}

/** Owns all entities: spawning, movement, procedural and clip animation, overlays. */
export class EntityManager {
  readonly entities = new Map<string, Entity>();
  /** Proxy meshes eligible for picking. Rebuilt when entity state changes. */
  readonly pickList: Mesh[] = [];
  private pickDirty = true;
  private proxyGeo = new CylinderGeometry(1, 1, 1, 8);
  private proxyMat = new MeshBasicMaterial({ visible: false });
  private ringGeo = new RingGeometry(0.78, 0.96, 40);
  private blobMat = new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false });
  private blobGeo = new CircleGeometry(0.7, 14).rotateX(-Math.PI / 2);
  /** All contact shadows in one instanced draw (used when real shadows are off). */
  private blobs = new InstancedMesh(this.blobGeo, this.blobMat, 128);
  private imageGeo = new CapsuleGeometry(0.5, 0.5, 3, 8);
  private imageMat = new MeshBasicMaterial({ color: 0x66ddff, transparent: true, opacity: 0.62, depthWrite: false });
  /** Hunter's Mark reticle: a thin ring, four ticks and a pointer, in green-gold, drawn over the scene. */
  private statusMarks = new StatusMarks();
  private markRingGeo = new RingGeometry(0.5, 0.58, 28).rotateX(-Math.PI / 2);
  private markRingMat = new MeshBasicMaterial({ color: 0xc8e65a, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, fog: false });
  private markGlyphGeo = new GeoBuilder()
    .box(0.16, 0.04, 0.05, 0xf4d44a, { x: 0.7 })
    .box(0.16, 0.04, 0.05, 0xf4d44a, { x: -0.7 })
    .box(0.05, 0.04, 0.16, 0xf4d44a, { z: 0.7 })
    .box(0.05, 0.04, 0.16, 0xf4d44a, { z: -0.7 })
    .cone(0.13, 0.3, 4, 0xc8e65a, { rx: Math.PI, y: -0.02 })
    .build();
  private markGlyphMat = new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, fog: false });
  private selMat = new MeshBasicMaterial({ color: 0x9fe0ff, transparent: true, opacity: 0.95, depthWrite: false });
  private tgtMat = new MeshBasicMaterial({ color: 0xff5a3a, transparent: true, opacity: 0.9, depthWrite: false });
  private footGeo = new RingGeometry(0.8, 0.9, 32);
  private footMat = new MeshBasicMaterial({ color: 0xe0503c, transparent: true, opacity: 0.5, depthWrite: false, fog: false });
  private barBgMat = new SpriteMaterial({ color: 0x120c0c, transparent: true, opacity: 0.85, depthTest: false, fog: false });
  private barMats = [0xe24a3a, 0xe2b83a, 0x5ad05a].map(
    (c) => new SpriteMaterial({ color: c, transparent: true, depthTest: false, fog: false }),
  );
  private time = 0;

  constructor(private readonly host: EntityHost) {
    this.blobs.count = 0;
    this.blobs.frustumCulled = false;
    this.blobs.renderOrder = 1;
    this.blobs.instanceMatrix.setUsage(DynamicDrawUsage);
    host.group.add(this.blobs);
  }

  private updateBlobs(): void {
    const arr = this.blobs.instanceMatrix.array as Float32Array;
    let n = 0;
    if (!this.host.shadowsOn()) {
      for (const e of this.entities.values()) {
        if (!e.visible || n >= 128 || e.figure.kind === 'rest' || e.fx?.mode === 'drop') continue;
        const sc = Math.max(0.6, e.height * 0.33) * (0.5 + 0.5 * e.lastOpacity);
        const o = n * 16;
        arr[o] = sc; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
        arr[o + 4] = 0; arr[o + 5] = 1; arr[o + 6] = 0; arr[o + 7] = 0;
        arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = sc; arr[o + 11] = 0;
        arr[o + 12] = e.root.position.x;
        arr[o + 13] = e.root.position.y + 0.06;
        arr[o + 14] = e.root.position.z;
        arr[o + 15] = 1;
        n++;
      }
    }
    this.blobs.count = n;
    this.blobs.visible = n > 0;
    this.blobs.instanceMatrix.needsUpdate = true;
  }

  // ---- lifecycle ---------------------------------------------------------

  spawn(id: string, visual: VisualSpec, pos: GridPos, opts: { faction: Faction; size: Size; defId?: string; named?: boolean }): void {
    if (this.entities.has(id)) this.remove(id);
    const fig = createStandIn(visual.model, visual.tint, opts.faction, this.host.theme());
    const e = new Entity(id, opts.faction, opts.size, visual, pos, fig, this.proxyGeo, this.proxyMat);
    // Per-instance look (size, colour, animation phase, role gear) for ordinary enemies only: not the hero, companions, objects or summons.
    const look: ModelLook = {};
    // A hero in a Shapechange form (defId = the form) gets the form's own look too (a gold dragon's palette), but no per-instance variation or gear.
    const formed = opts.faction === 'player' && !!opts.defId;
    const def = (opts.faction === 'enemy' || formed) && opts.defId ? monsterDef(opts.defId) : undefined;
    if (def) {
      const unique = formed || isUnique(def, opts.named ? 'named' : undefined);
      const vary = formed ? undefined : variationFor(id, unique);
      look.variation = vary;
      look.seed = id;
      if (!formed) look.gearRole = gearRoleOf(def);
      else look.lift = def.type === 'undead';
      look.creatureType = def.type;
      look.defId = def.id;
      look.unique = unique;
      if (vary) {
        e.varyScale = vary.scale;
        e.varyWidth = vary.width;
        e.applyFigureScale();
      }
    }
    if (!def && id === 'player') look.party = 'player';
    else if (!def && id === 'companion') look.party = 'ally';
    this.setCastShadow(e);
    if (opts.faction === 'enemy') {
      e.footRing = new Mesh(this.footGeo, this.footMat);
      e.footRing.rotation.x = -Math.PI / 2;
      e.footRing.position.y = 0.09;
      e.footRing.renderOrder = 2;
      e.footRing.scale.setScalar(this.ringScale(e));
      e.root.add(e.footRing);
    }
    this.entities.set(id, e);
    this.host.group.add(e.root);
    this.snapToCell(e);
    this.pickDirty = true;

    const token = ++e.swapToken;
    const pack = objectPack(visual.model);
    if (pack && this.host.objectModels?.() !== false) {
      const swap = (): void => {
        const cur = this.entities.get(id);
        if (cur !== e || e.swapToken !== token) return;
        const fig = buildObjectFigure(visual.model, visual.tint);
        if (fig) this.swapFigure(e, fig);
      };
      if (packsReady([pack])) swap();
      else void loadPropModels('', [pack]).then(swap);
    }
    void this.host.models.create(visual.model, visual.tint, def || look.party ? { ...visual, look } : visual).then((model) => {
      if (!model) return;
      const cur = this.entities.get(id);
      if (cur !== e || e.swapToken !== token) {
        model.dispose();
        return;
      }
      this.swapFigure(e, model);
    });
  }

  private swapFigure(e: Entity, model: Figure): void {
    e.body.remove(e.figure.root);
    e.figure.dispose();
    e.figure = model;
    if (model.life) model.life.phase = (hashString(`breath:${e.id}`) % 1000) / 1000;
    e.body.add(model.root);
    e.baseAction = null;
    e.activeShot = null;
    e.applyFigureScale();
    if (model.mixer) {
      model.mixer.addEventListener('finished', (ev) => {
        const act = (ev as unknown as { action: AnimationAction }).action;
        if (act === e.activeShot && e.oneShot) {
          // death clamps; others return to base
          if (e.oneShot.anim !== 'death') this.returnToBase(e);
          this.finishOneShot(e);
        }
      });
    }
    if (e.dead) {
      e.deathU = 1;
      e.deathClipDone = false;
      this.holdDeathPose(e);
    } else this.refreshBaseAction(e);
    this.setCastShadow(e);
    this.setFlashOpacity(e, true);
  }

  private setCastShadow(e: Entity): void {
    const on = this.host.shadowsOn();
    e.figure.root.traverse((o: Object3D) => {
      const m = o as Mesh;
      if (m.isMesh) m.castShadow = on && !m.userData.noShadow;
    });
  }

  refreshShadows(): void {
    for (const e of this.entities.values()) this.setCastShadow(e);
  }

  remove(id: string): void {
    const e = this.entities.get(id);
    if (!e) return;
    this.resolveAll(e);
    this.host.group.remove(e.root);
    e.figure.dispose();
    this.entities.delete(id);
    this.pickDirty = true;
  }

  private resolveAll(e: Entity): void {
    if (e.cur) e.cur.resolve();
    e.cur = null;
    for (const j of e.moveQueue) j.resolve();
    e.moveQueue.length = 0;
    this.finishOneShot(e);
    e.moving = false;
  }

  clear(): void {
    for (const id of [...this.entities.keys()]) this.remove(id);
  }

  dispose(): void {
    this.clear();
    this.statusMarks.dispose();
    this.proxyGeo.dispose();
    this.proxyMat.dispose();
    this.ringGeo.dispose();
    this.host.group.remove(this.blobs);
    this.blobs.dispose();
    this.blobGeo.dispose();
    this.selMat.dispose();
    this.tgtMat.dispose();
    this.blobMat.dispose();
    this.barBgMat.dispose();
    for (const m of this.barMats) m.dispose();
  }

  // ---- placement and movement -------------------------------------------

  private worldX(e: Entity, cx: number): number {
    return cx * CELL + CELL / 2;
  }
  private worldZ(e: Entity, cy: number): number {
    return cy * CELL + CELL / 2;
  }

  private snapToCell(e: Entity): void {
    e.root.position.set(this.worldX(e, e.cell.x), this.host.groundAt(e.cell.x, e.cell.y), this.worldZ(e, e.cell.y));
  }

  /** Re-snap everything to the (possibly new) floor heights. */
  refreshGround(): void {
    for (const e of this.entities.values()) if (!e.cur) this.snapToCell(e);
  }

  place(id: string, pos: GridPos): void {
    const e = this.entities.get(id);
    if (!e) return;
    if (e.cur) e.cur.resolve();
    e.cur = null;
    for (const j of e.moveQueue) j.resolve();
    e.moveQueue.length = 0;
    e.moving = false;
    e.cell = { x: pos.x, y: pos.y };
    this.snapToCell(e);
  }

  /** Tip and fall straight down out of sight (~0.5 s), then hide. 'lava' sinks to the slag with an orange flash and embers. */
  drop(id: string, into: 'fall' | 'lava'): Promise<void> {
    const e = this.entities.get(id);
    if (!e || !e.visible) return Promise.resolve();
    const lava = into === 'lava';
    const lavaY = lava ? this.host.lavaY?.() ?? null : null;
    // Lava swallows the body at the surface; a fall drops well below the floor.
    const sink = lavaY !== null ? Math.max(1.2, e.root.position.y - lavaY) + e.height : lava ? 2.5 + e.height : 7 + e.height;
    if (e.fx) e.fx.resolve();
    return new Promise<void>((resolve) => {
      e.fx = { mode: 'drop', lava, t: 0, dur: 0.5, sink, resolve };
      if (lava) this.spawnEmbers(e.root.position.x, lavaY ?? e.root.position.y - 1.5, e.root.position.z, 0.15);
    });
  }

  /** Reappear at `at` climbing up from below over ~0.4 s. */
  rise(id: string, at: GridPos): Promise<void> {
    const e = this.entities.get(id);
    if (!e) return Promise.resolve();
    if (e.fx) e.fx.resolve();
    this.place(id, at);
    e.visible = true;
    e.root.visible = true;
    this.pickDirty = true;
    return new Promise<void>((resolve) => {
      e.fx = { mode: 'rise', lava: false, t: 0, dur: 0.4, sink: 2.2, resolve };
    });
  }

  private speed = 1;
  private hitStop = 0;
  reducedMotion = false;

  /** Global time scale for movement, animation and effects (1 normal, 2 fast, 5 skip). */
  setSpeed(v: number): void {
    this.speed = v;
  }

  private embers: { pts: Points; pos: Float32Array; vel: Float32Array; t: number; delay: number } | null = null;

  private spawnEmbers(x: number, y: number, z: number, delay: number): void {
    if (!this.embers) {
      const N = 14;
      const pos = new Float32Array(N * 3);
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(pos, 3));
      const mat = new PointsMaterial({ color: 0xff9a30, size: 0.22, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, fog: false });
      const pts = new Points(geo, mat);
      pts.frustumCulled = false;
      pts.visible = false;
      this.host.group.add(pts);
      this.embers = { pts, pos, vel: new Float32Array(N * 3), t: 99, delay: 0 };
    }
    const em = this.embers;
    const N = em.pos.length / 3;
    for (let i = 0; i < N; i++) {
      em.pos[i * 3] = x;
      em.pos[i * 3 + 1] = y;
      em.pos[i * 3 + 2] = z;
      const a = (i / N) * Math.PI * 2 + i;
      em.vel[i * 3] = Math.cos(a) * (0.6 + 0.8 * ((i * 37) % 7) / 7);
      em.vel[i * 3 + 1] = 2.2 + 1.8 * ((i * 53) % 5) / 5;
      em.vel[i * 3 + 2] = Math.sin(a) * (0.6 + 0.8 * ((i * 29) % 7) / 7);
    }
    em.t = 0;
    em.delay = delay;
    em.pts.visible = false;
  }

  private updateEmbers(dt: number): void {
    const em = this.embers;
    if (!em || em.t > 1.1) return;
    em.t += dt;
    const t = em.t - em.delay;
    if (t < 0) return;
    em.pts.visible = t < 0.9;
    (em.pts.material as PointsMaterial).opacity = Math.max(0, 1 - t / 0.9);
    for (let i = 0; i < em.pos.length / 3; i++) {
      em.vel[i * 3 + 1]! -= 7 * dt;
      em.pos[i * 3] = em.pos[i * 3]! + em.vel[i * 3]! * dt;
      em.pos[i * 3 + 1] = em.pos[i * 3 + 1]! + em.vel[i * 3 + 1]! * dt;
      em.pos[i * 3 + 2] = em.pos[i * 3 + 2]! + em.vel[i * 3 + 2]! * dt;
    }
    em.pts.geometry.getAttribute('position').needsUpdate = true;
  }

  move(id: string, path: GridPos[]): Promise<void> {
    const e = this.entities.get(id);
    if (!e || path.length === 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      e.moveQueue.push({ path: path.map((p) => ({ x: p.x, y: p.y })), resolve });
    });
  }

  face(id: string, cell: GridPos): void {
    const e = this.entities.get(id);
    if (!e) return;
    this.faceCell(e, cell);
  }

  private faceCell(e: Entity, cell: GridPos): void {
    const dx = this.worldX(e, cell.x) - e.root.position.x;
    const dz = this.worldZ(e, cell.y) - e.root.position.z;
    if (dx * dx + dz * dz > 1e-4) e.targetYaw = Math.atan2(dx, dz);
  }

  /** A strike from `e` at `cell`: both heads turn to each other for a moment (the target found by its cell; else the cell itself). */
  private noteCombat(e: Entity, cell: GridPos): void {
    if (e.faction === 'object') return;
    let tgt: Entity | null = null;
    for (const o of this.entities.values()) {
      if (o !== e && !o.dead && o.faction !== 'object' && o.cell.x === cell.x && o.cell.y === cell.y) {
        tgt = o;
        break;
      }
    }
    e.lookT = LIFE_TUNING.look.hold;
    e.lookId = tgt ? tgt.id : null;
    e.lookX = this.worldX(e, cell.x);
    e.lookZ = this.worldZ(e, cell.y);
    if (tgt && tgt.faction !== e.faction) {
      tgt.lookT = LIFE_TUNING.look.hold;
      tgt.lookId = e.id;
    }
  }

  // ---- animation ---------------------------------------------------------

  playAnim(id: string, anim: AnimName, facing?: GridPos): Promise<void> {
    const e = this.entities.get(id);
    if (!e) return Promise.resolve();
    if (facing) {
      this.faceCell(e, facing);
      if (anim === 'attack' || anim === 'shoot' || anim === 'cast') this.noteCombat(e, facing);
    }
    if (anim === 'idle' || anim === 'walk') {
      this.finishOneShot(e);
      return Promise.resolve();
    }
    if (e.dead && anim !== 'death') return Promise.resolve();
    this.finishOneShot(e);
    if (anim === 'death') {
      e.dead = true;
      this.pickDirty = true;
      // A dying creature drops every ring at once (foot, target and selection), whatever state updates follow.
      this.hideRings(e);
    }
    const isChest = e.figure.kind === 'chest';
    if (isChest && anim === 'attack') e.chestWantOpen = true;
    const clipAct = this.clipFor(e, anim);
    if (facing && (anim === 'attack' || anim === 'shoot')) {
      // Carry the strike across: reach most of the way to the target, more for big creatures.
      const d = Math.hypot((facing.x * CELL + CELL / 2) - e.root.position.x, (facing.y * CELL + CELL / 2) - e.root.position.z);
      e.reach = anim === 'shoot' ? 0.25 : clamp(d * 0.42 + 0.12 * e.scale, 0.4, 1.3);
    } else if (anim === 'attack') e.reach = 0.6;
    let rate = 1;
    let clipDur = clipAct ? Math.min(3, clipAct.getClip().duration) : 0;
    const budget = CLIP_BUDGET[anim];
    if (clipAct && budget && clipDur > budget * 1.15) {
      // Fit a long clip to its budget by playing it faster, up to a cap; past the cap it is simply cut off at the budget.
      rate = Math.min(CLIP_MAX_RATE, clipDur / budget);
      clipDur = clipDur / rate;
    }
    const dur = clipAct ? clipDur : e.figure.kind === 'rest' ? 1.2 : ANIM_DUR[anim];
    const needTurn = !!facing && anim !== 'death' && Math.abs(angleDiff(e.yaw, e.targetYaw)) > 0.3;
    return new Promise<void>((resolve) => {
      e.oneShot = { anim, rate, t: 0, dur, resolve, clip: !!clipAct, started: !needTurn, waitT: 0 };
      if (!needTurn && clipAct) this.playClip(e, anim, rate);
      if (anim === 'hit') e.flash = 1;
    });
  }

  /** The model clip for an animation: 'shoot' falls back to 'attack'; block and dodge have no clip fallback (procedural). */
  private clipFor(e: Entity, anim: AnimName): AnimationAction | undefined {
    const a = e.figure.actions;
    return a?.[anim] ?? (anim === 'shoot' ? a?.attack : undefined);
  }

  private playClip(e: Entity, anim: AnimName, rate = 1): void {
    const act = this.clipFor(e, anim);
    if (!act) return;
    if (e.baseAction && e.baseAction !== act) e.baseAction.fadeOut(0.1);
    act.reset().fadeIn(0.08).play();
    act.setEffectiveTimeScale(rate);
    e.activeShot = act;
  }

  private returnToBase(e: Entity): void {
    if (e.activeShot) e.activeShot.fadeOut(0.12);
    e.activeShot = null;
    this.refreshBaseAction(e, true);
  }

  private refreshBaseAction(e: Entity, fade = false): void {
    const want = e.figure.actions?.[e.moving && e.figure.actions.walk ? 'walk' : 'idle'] ?? null;
    if (want === e.baseAction && want && want.isRunning()) return;
    if (e.baseAction && e.baseAction !== want) e.baseAction.fadeOut(0.15);
    e.baseAction = want;
    if (want) {
      want.reset();
      if (e.figure.loopPhase !== undefined) want.time = e.figure.loopPhase * want.getClip().duration;
      if (fade) want.fadeIn(0.15);
      want.play();
    }
  }

  private finishOneShot(e: Entity): void {
    const s = e.oneShot;
    if (!s) return;
    e.oneShot = null;
    if (s.anim === 'death') {
      e.deathU = 1;
      e.deathClipDone = true;
      if (!e.figure.actions?.death && e.figure.mixer) e.figure.mixer.timeScale = 0;
    }
    s.resolve();
  }

  setState(
    id: string,
    st: { selected?: boolean; targetable?: boolean; hpFraction?: number; dead?: boolean; visible?: boolean; scale?: number; veil?: number; silhouette?: number; images?: number; marked?: boolean; lost?: boolean; statuses?: string[]; searchable?: boolean; keyed?: boolean; breath?: boolean; badge?: string | null; aloft?: boolean },
  ): void {
    const e = this.entities.get(id);
    if (!e) return;
    if (st.aloft !== undefined) e.liftTarget = st.aloft ? CELL * 0.75 : 0;
    if (st.searchable !== undefined && st.searchable !== e.searchable) {
      e.searchable = st.searchable;
      this.pickDirty = true;
    }
    if (st.statuses !== undefined) this.setStatuses(e, e.dead && st.dead !== false ? [] : st.statuses);
    if (st.marked !== undefined) this.setMarked(e, st.marked && !(e.dead && st.dead !== false));
    if (st.lost !== undefined) this.setLost(e, st.lost);
    if (st.keyed !== undefined) this.setKeyed(e, st.keyed && !e.dead);
    if (st.breath !== undefined) e.figure.setBreath?.(st.breath);
    if (st.badge !== undefined) this.setBadge(e, e.dead ? null : st.badge);
    if (st.veil !== undefined) e.veilTarget = Math.max(0.1, Math.min(1, st.veil));
    if (st.silhouette !== undefined) e.ghost = Math.max(0.1, Math.min(1, st.silhouette));
    if (st.images !== undefined) this.setImages(e, Math.max(0, Math.min(3, Math.round(st.images))));
    if (st.scale !== undefined) e.growTarget = Math.max(0.25, Math.min(3, st.scale));
    if (st.visible !== undefined) {
      e.visible = st.visible;
      e.root.visible = st.visible;
      this.pickDirty = true;
    }
    if (st.selected !== undefined && st.selected !== e.selected) {
      e.selected = st.selected;
      if (st.selected && !e.ring) {
        e.ring = new Mesh(this.ringGeo, this.selMat);
        e.ring.rotation.x = -Math.PI / 2;
        e.ring.position.y = 0.1;
        e.ring.renderOrder = 3;
        e.ring.scale.setScalar(this.ringScale(e));
        e.root.add(e.ring);
      }
      if (e.ring) e.ring.visible = st.selected && !e.dead;
    }
    if (st.targetable !== undefined && st.targetable !== e.targetable) {
      e.targetable = st.targetable;
      if (st.targetable && !e.targetRing) {
        e.targetRing = new Mesh(this.ringGeo, this.tgtMat);
        e.targetRing.rotation.x = -Math.PI / 2;
        e.targetRing.position.y = 0.11;
        e.targetRing.renderOrder = 3;
        e.targetRing.scale.setScalar(this.ringScale(e) * 1.12);
        e.root.add(e.targetRing);
      }
      if (e.targetRing) e.targetRing.visible = st.targetable && !e.dead;
      if (e.footRing) e.footRing.visible = !st.targetable && !e.dead;
    }
    if (st.hpFraction !== undefined) this.setHp(e, st.hpFraction);
    if (st.dead !== undefined && st.dead !== e.dead) {
      e.dead = st.dead;
      // A dead creature keeps no ring: neither the faint foot ring nor the red target ring.
      if (st.dead) this.hideRings(e);
      else {
        if (e.footRing) e.footRing.visible = !e.targetable;
        if (e.targetRing) e.targetRing.visible = e.targetable;
      }
      this.setFlashOpacity(e, true);
      if (st.dead && e.figure.kind === 'chest') e.chestWantOpen = true;
      if (st.dead) {
        if (!e.oneShot || e.oneShot.anim !== 'death') {
          this.finishOneShot(e);
          e.deathU = 1;
          this.holdDeathPose(e);
        }
      } else {
        e.deathU = 0;
        e.deathClipDone = false;
        if (e.figure.mixer) e.figure.mixer.timeScale = 1;
        if (e.activeShot) e.activeShot.stop();
        e.activeShot = null;
        this.refreshBaseAction(e);
      }
      this.pickDirty = true;
    }
  }

  /** Put a model into the last frame of its death clip (without replaying it), or freeze it for the procedural topple. */
  private holdDeathPose(e: Entity): void {
    const act = e.figure.actions?.death;
    if (act) {
      if (!e.deathClipDone || !act.isRunning()) {
        if (e.baseAction) e.baseAction.stop();
        e.baseAction = null;
        act.reset();
        act.setEffectiveWeight(1);
        act.play();
        act.time = act.getClip().duration;
        e.activeShot = act;
      }
      e.deathClipDone = true;
    } else if (e.figure.mixer) {
      e.figure.mixer.timeScale = 0;
    }
  }

  private ringScale(e: Entity): number {
    // A hero scaled by species (halfling, orc) keeps its ring around the feet.
    const k = e.faction === 'player' ? Math.max(e.spec.scale ?? 1, (e.spec.scale ?? 1) * (e.spec.widthScale ?? 1)) : 1;
    return RING_SCALE[e.size] * clamp(k, 0.8, 1.2);
  }

  private setHp(e: Entity, frac: number): void {
    e.hp = clamp(frac, 0, 1);
    const show = e.hp < 1 && e.hp > 0 && !e.dead;
    if (!e.bar && show) {
      const bar = new Group();
      const bg = new Sprite(this.barBgMat);
      bg.scale.set(1.08, 0.17, 1);
      bg.renderOrder = 10;
      const fill = new Sprite(this.barMats[2]!);
      fill.center.set(0, 0.5);
      fill.position.set(-0.5, 0, 0);
      fill.renderOrder = 11;
      bar.add(bg, fill);
      bar.position.y = e.height + 0.5;
      e.bar = bar;
      e.barFill = fill;
      e.root.add(bar);
    }
    if (e.bar && e.barFill) {
      e.bar.visible = show;
      e.barFill.scale.set(Math.max(0.001, e.hp), 0.11, 1);
      // Red, amber, green: the HUD's bands (src/core/hpBand.ts).
      const band = hpBandOf(e.hp);
      e.barFill.material = this.barMats[band === 'ok' ? 2 : band === 'hurt' ? 1 : 0]!;
    }
  }

  // ---- queries -----------------------------------------------------------

  /** World point `frac` of the way up an entity (0 feet, 1 head). False if it does not exist. */
  pointOn(id: string, frac: number, out: { x: number; y: number; z: number }): boolean {
    const e = this.entities.get(id);
    if (!e) return false;
    out.x = e.root.position.x;
    out.y = e.root.position.y + e.height * frac;
    out.z = e.root.position.z;
    return true;
  }

  isVisible(id: string): boolean {
    const e = this.entities.get(id);
    return !!e && e.visible && e.root.visible;
  }

  /** Freeze animation for a beat (a critical hit lands). */
  hitPause(seconds: number): void {
    if (!this.reducedMotion) this.hitStop = Math.max(this.hitStop, seconds);
  }

  /** Knock an entity back from a world point (never leaves its cell), freeze animation briefly; resolves at the knock-back peak. */
  impact(id: string, fromX: number, fromZ: number, strength: number): Promise<void> {
    const e = this.entities.get(id);
    if (!e || e.dead) return Promise.resolve();
    if (e.knock) e.knock.resolve();
    let dx = e.root.position.x - fromX;
    let dz = e.root.position.z - fromZ;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    if (!this.reducedMotion && strength > 0.15) this.hitStop = Math.max(this.hitStop, strength * 0.07);
    e.flash = Math.max(e.flash, this.reducedMotion ? 0.5 : 1);
    const amp = this.reducedMotion ? 0.15 : 0.12 + 0.88 * strength; // world units; a cell is 2
    return new Promise<void>((resolve) => {
      e.knock = { t: 0, dx, dz, amp, peaked: false, resolve };
    });
  }

  /** World position a bit above an entity's head, for floating text. */
  headPosition(id: string, out: { x: number; y: number; z: number }): boolean {
    const e = this.entities.get(id);
    if (!e) return false;
    out.x = e.root.position.x;
    out.y = e.root.position.y + e.height + 0.9;
    out.z = e.root.position.z;
    return true;
  }

  /** Where a speech bubble goes: the head, or false when the entity is gone or hidden (fog). */
  speechPosition(id: string, out: { x: number; y: number; z: number }): boolean {
    const e = this.entities.get(id);
    return !!e && e.visible && this.headPosition(id, out);
  }

  position(id: string, out: { x: number; y: number; z: number }): boolean {
    const e = this.entities.get(id);
    if (!e) return false;
    out.x = e.root.position.x;
    out.y = e.root.position.y;
    out.z = e.root.position.z;
    return true;
  }

  rebuildPickList(): void {
    if (!this.pickDirty) return;
    this.pickDirty = false;
    this.pickList.length = 0;
    for (const e of this.entities.values()) if (e.visible && (!e.dead || e.searchable)) this.pickList.push(e.proxy);
  }

  // ---- per frame ---------------------------------------------------------

  update(dt: number, time: number, camQuat: Quaternion): void {
    this.time = time;
    // shared overlay pulses
    const pulse = 0.5 + 0.5 * Math.sin(time * 5);
    this.tgtMat.color.setRGB(1, 0.3 + 0.35 * pulse, 0.18 + 0.1 * pulse);
    this.tgtMat.opacity = 0.65 + 0.35 * pulse;
    this.selMat.opacity = 0.8 + 0.15 * Math.sin(time * 3);
    const sdt = dt * this.speed;
    let mdt = sdt;
    let pdt = sdt;
    if (this.hitStop > 0) {
      // Hit-stop: mixers freeze and poses crawl for a few frames.
      this.hitStop -= dt;
      mdt = 0;
      pdt = sdt * 0.04;
    }
    this.lifeScanT -= dt;
    if (this.lifeScanT <= 0) {
      this.lifeScanT = 0.3;
      this.scanOpponents();
    }
    for (const e of this.entities.values()) {
      if (e.lift !== e.liftTarget) {
        const d = e.liftTarget - e.lift;
        e.lift = Math.abs(d) < 0.01 ? e.liftTarget : e.lift + d * Math.min(1, sdt * 6);
      }
      if (e.lift > 0 || e.liftShadow) this.updateLiftShadow(e);
      if (e.veil !== e.veilTarget) {
        const d = e.veilTarget - e.veil;
        e.veil = Math.abs(d) < 0.01 ? e.veilTarget : e.veil + d * Math.min(1, sdt * 5);
      }
      // Mirror Image: the duplicates drift in a slow ring around the creature, bobbing a little.
      for (let i = 0; i < e.images.length; i++) {
        const m = e.images[i] as Mesh;
        const a = time * 1.3 + (i * Math.PI * 2) / e.images.length;
        const r = 0.62 + 0.12 * e.scale;
        m.position.set(Math.cos(a) * r, e.height * 0.5 + 0.06 * Math.sin(time * 3 + i), Math.sin(a) * r);
        m.scale.set(0.3 * e.height, e.height / 1.6, 0.3 * e.height);
      }
      if (e.statuses.length > 0) {
        if (e.statusGroup) this.statusMarks.animate(e.statusGroup, time, e.height * e.grow);
        e.veilTarget = veilFor(e.statuses, time);
        e.veil = e.veilTarget;
      }
      if (e.keySprite) {
        // A gold key over the head: it bobs and pulses; a fresh one rises from the chest-high into place (the pickup).
        e.keyT += sdt;
        const s = Math.max(0.8, e.height / 1.8) * e.grow;
        const rise = Math.min(1, e.keyT / 0.6);
        const ease = 1 - Math.pow(1 - rise, 3);
        const pulse = 1 + 0.08 * Math.sin(time * 5);
        e.keySprite.scale.set(0.9 * s * pulse * (0.5 + 0.5 * ease), 0.9 * s * pulse * (0.5 + 0.5 * ease), 1);
        e.keySprite.position.y = e.height * e.grow * (0.45 + 0.55 * ease) + 0.55 * ease + 0.07 * Math.sin(time * 2.6);
        e.keySprite.visible = !e.dead;
      }
      if (e.badgeSprite) {
        const urgent = e.badge === 'hatch:1';
        const pulse = 1 + (urgent ? 0.14 : 0.05) * Math.sin(time * (urgent ? 7 : 3));
        const sz = 0.95 * Math.max(0.9, e.height / 1.4) * pulse;
        e.badgeSprite.scale.set(sz, sz, 1);
        e.badgeSprite.position.y = e.height * e.grow + 0.65 + 0.05 * Math.sin(time * 2.2);
        e.badgeSprite.visible = !e.dead;
      }
      if (e.lostSprite) {
        const s = Math.max(0.8, e.height / 1.8) * e.grow;
        e.lostSprite.scale.set(0.5 * s, 0.5 * s, 1);
        e.lostSprite.position.y = e.height * e.grow + 0.7 + 0.06 * Math.sin(time * 3.2);
      }
      if (e.mark) {
        // Hunter's Mark: the rune turns and bobs over the head, popping in with a little overshoot.
        e.markT += sdt;
        const u = Math.min(1, e.markT / 0.3);
        const pop = u < 1 ? 1 + 2.2 * Math.pow(u - 1, 3) + 1.2 * Math.pow(u - 1, 2) : 1;
        e.mark.scale.setScalar(Math.max(0.01, pop) * 1.3 * Math.max(0.8, e.height / 1.8) * e.grow);
        e.mark.rotation.y = time * 1.8;
        e.mark.position.y = e.height * e.grow + 0.75 + 0.07 * Math.sin(time * 3.2);
      }
      if (e.grow !== e.growTarget) {
        // Swell or shrink over about a third of a second, with the rings and the health bar following.
        const d = e.growTarget - e.grow;
        e.grow = Math.abs(d) < 0.01 ? e.growTarget : e.grow + d * Math.min(1, sdt * 7);
        e.applyFigureScale();
        if (e.ring) e.ring.scale.setScalar(this.ringScale(e));
        if (e.targetRing) e.targetRing.scale.setScalar(this.ringScale(e) * 1.12);
      }
      this.updateMovement(e, sdt);
      const hides = !e.dead && e.visible && coversTarget(e.root.position.x, e.root.position.z, e.height);
      const fadeTo = hides ? 0.3 : 1;
      if (e.occFade !== fadeTo) e.occFade += Math.sign(fadeTo - e.occFade) * Math.min(Math.abs(fadeTo - e.occFade), dt * 5);
      if (e.figure.mixer) e.figure.mixer.update(mdt);
      this.updateLife(e, pdt, time);
      this.updatePose(e, pdt, time);
      if (e.bar) e.bar.quaternion.copy(camQuat);
    }
    this.updateEmbers(sdt);
    this.updateBlobs();
  }

  private updateMovement(e: Entity, dt: number): void {
    if (!e.cur && e.moveQueue.length > 0) {
      e.cur = e.moveQueue.shift()!;
      e.curIndex = 0;
      e.segStarted = false;
    }
    e.moving = false;
    if (e.cur) {
      let remain = MOVE_CELLS_PER_SEC * CELL * dt;
      const pos = e.root.position;
      let guard = 0;
      while (remain > 0 && e.cur && guard++ < 16) {
        const job = e.cur;
        const cell = job.path[e.curIndex];
        if (!cell) {
          this.finishMove(e);
          break;
        }
        const tx = this.worldX(e, cell.x);
        const tz = this.worldZ(e, cell.y);
        const ty = this.host.groundAt(cell.x, cell.y);
        if (!e.segStarted) {
          e.segFromX = pos.x;
          e.segFromY = pos.y;
          e.segFromZ = pos.z;
          e.segLen = Math.hypot(tx - pos.x, tz - pos.z);
          e.segStarted = true;
          if (e.segLen > 0.01) e.targetYaw = Math.atan2(tx - pos.x, tz - pos.z);
        }
        const dx = tx - pos.x;
        const dz = tz - pos.z;
        const dist = Math.hypot(dx, dz);
        e.moving = true;
        if (dist <= remain) {
          pos.set(tx, ty, tz);
          remain -= dist;
          const fromX = e.cell.x;
          const fromY = e.cell.y;
          e.cell.x = cell.x;
          e.cell.y = cell.y;
          this.host.onStep?.({ x: fromX, y: fromY }, cell);
          e.curIndex++;
          e.segStarted = false;
          if (e.curIndex >= job.path.length) {
            this.finishMove(e);
            // start the next queued job within the same frame budget
            if (e.moveQueue.length > 0) {
              e.cur = e.moveQueue.shift()!;
              e.curIndex = 0;
            }
          }
        } else {
          const k = remain / dist;
          pos.x += dx * k;
          pos.z += dz * k;
          const prog = e.segLen > 0 ? 1 - (dist - remain) / e.segLen : 1;
          pos.y = e.segFromY + (ty - e.segFromY) * clamp(prog, 0, 1);
          remain = 0;
        }
      }
    }
    if (e.moving) e.walkPhase += dt * MOVE_CELLS_PER_SEC * 1.9;
    // smooth yaw
    const dy = angleDiff(e.yaw, e.targetYaw);
    e.yaw += dy * (1 - Math.exp(-dt * 18));
    e.body.rotation.y = e.yaw;
    if (e.figure.actions && e.figure.mixer) {
      const wantWalk = e.moving && !!e.figure.actions.walk;
      const isWalk = e.baseAction === e.figure.actions.walk && !!e.baseAction;
      if (!e.oneShot && !e.dead && wantWalk !== isWalk) this.refreshBaseAction(e, true);
    }
  }

  private finishMove(e: Entity): void {
    const job = e.cur;
    e.cur = null;
    e.segStarted = false;
    if (job) {
      // Snap to the final cell so the entity never rests mid-air.
      const last = job.path[job.path.length - 1];
      if (last) {
        e.cell.x = last.x;
        e.cell.y = last.y;
        e.root.position.set(this.worldX(e, last.x), this.host.groundAt(last.x, last.y), this.worldZ(e, last.y));
      }
      job.resolve();
    }
  }

  private lifeScanT = 0;

  /** Every ~0.3 s: each creature notes its nearest living opponent in sight (out-of-combat head turns). No allocation. */
  private scanOpponents(): void {
    const sight2 = LIFE_TUNING.look.sight * LIFE_TUNING.look.sight;
    for (const e of this.entities.values()) {
      e.autoId = null;
      if (e.faction === 'object' || e.dead || !e.visible || !e.figure.life) continue;
      let best = sight2;
      for (const o of this.entities.values()) {
        if (o === e || o.dead || o.faction === 'object' || !o.visible || (o.faction === 'enemy') === (e.faction === 'enemy')) continue;
        const dx = o.root.position.x - e.root.position.x;
        const dz = o.root.position.z - e.root.position.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < best) {
          best = d2;
          e.autoId = o.id;
        }
      }
    }
  }

  /** Head look-at, breathing and wear on the cached bones, after the mixer update (so clips still play underneath). */
  private updateLife(e: Entity, dt: number, time: number): void {
    if (e.faction === 'object') return;
    const T = LIFE_TUNING;
    const L = e.life;
    const wearOn = T.enabled && T.wound.enabled && this.host.woundTint?.() !== false;
    L.wound = smoothToward(L.wound, wearOn ? woundAmount(e.hp, e.dead, T.wound) : 0, T.wound.rate, dt);
    if (L.wound < 0.004) L.wound = 0;
    const rig = e.figure.life;
    if (!T.enabled || !rig || e.dead || !e.visible || e.fx) return;
    L.idle = smoothToward(L.idle, e.moving || e.oneShot ? 0 : 1, 5, dt);
    const w = e.want;
    w.yaw = 0;
    w.pitch = 0;
    if (T.look.enabled) {
      let tgt: Entity | undefined;
      let fixed = false;
      if (e.lookT > 0) {
        e.lookT -= dt;
        tgt = e.lookId ? this.entities.get(e.lookId) : undefined;
        if (tgt?.dead) tgt = undefined;
        fixed = !tgt && !e.lookId;
      } else if (e.autoId) tgt = this.entities.get(e.autoId);
      if (tgt || fixed) {
        const tx = tgt ? tgt.root.position.x : e.lookX;
        const tz = tgt ? tgt.root.position.z : e.lookZ;
        const dy = tgt ? tgt.root.position.y + tgt.height * 0.85 - (e.root.position.y + e.height * 0.85) : 0;
        lookAngles(e.yaw, tx - e.root.position.x, tz - e.root.position.z, dy, w, T.look);
      }
    }
    L.yaw = smoothToward(L.yaw, w.yaw, T.look.rate, dt);
    L.pitch = smoothToward(L.pitch, w.pitch, T.look.rate, dt);
    applyLife(rig, L, time, T);
  }

  private updatePose(e: Entity, dt: number, time: number): void {
    const f = e.figure;
    if (f.kind === 'rest') {
      // Rest sites animate themselves; no corpse darkening, fade or topple when spent.
      const s = e.oneShot;
      let castU = -1;
      if (s) {
        s.started = true;
        s.t += dt;
        if (s.anim === 'cast' || s.anim === 'attack') castU = Math.min(1, s.t / s.dur);
        if (s.t >= s.dur) this.finishOneShot(e);
      }
      f.tick?.(time, castU, e.dead);
      if (e.flash > 0) e.flash = Math.max(0, e.flash - dt * 3);
      return;
    }
    const P = f.parts;
    const pending = e.oneShot;
    if (f.kind === 'chest' && f.tick) f.tick(time, pending && pending.anim === 'cast' ? Math.min(1, pending.t / pending.dur) : -1, e.dead);
    if (pending && !pending.started) {
      pending.waitT += dt;
      if (Math.abs(angleDiff(e.yaw, e.targetYaw)) < 0.25 || pending.waitT > 0.45) {
        pending.started = true;
        if (pending.clip) this.playClip(e, pending.anim, pending.rate);
      }
    }
    const shot = pending && pending.started ? pending : null;
    // Painted face follows what the figure is doing (strike snarls, hit winces, death closes the eyes).
    e.figure.face?.set(expressionFor((pending ?? shot)?.anim, e.dead || pending?.anim === 'death'));
    let u = 0;
    if (shot) {
      shot.t += dt;
      u = shot.dur > 0 ? clamp(shot.t / shot.dur, 0, 1) : 1;
    }
    const proc = !shot || !shot.clip; // procedural body motion for this frame
    const t = time + e.seed;
    let bobY = 0;
    let offZ = 0;
    let side = 0;
    let rotX = 0;
    let rotZ = 0;
    let sy = 1;
    let sxz = 1;
    let armL = -0.12;
    let armR = -0.22;
    let legL = 0;
    let legR = 0;
    let headX = 0;
    let flash = e.flash;
    let glow = 0;
    let opacity = 1;
    let shade = 1;

    const clipBase = !!e.baseAction;
    // Procedural bodies animate themselves (see procBodies.ts): no stock squash, bob or topple for them.
    const kind: Figure['kind'] | 'proc' = f.animate ? 'proc' : f.kind;
    if (!e.dead && !(shot && shot.anim === 'death')) {
      if (e.moving) {
        if (kind !== 'proc' && (!clipBase || !e.figure.actions?.walk)) {
          const s = Math.sin(e.walkPhase);
          bobY = Math.abs(s) * (kind === 'blob' ? 0.14 : 0.11);
          rotX = 0.07;
          legL = s * 0.85;
          legR = -s * 0.85;
          armL = -0.12 - s * 0.6;
          armR = -0.22 + s * 0.6;
          if (kind === 'blob') {
            sy = 1 + s * 0.1;
            sxz = 1 - s * 0.05;
          }
          if (kind === 'beast') headX = Math.sin(e.walkPhase * 2) * 0.1;
        }
      } else if (!clipBase && kind !== 'proc') {
        const s = Math.sin(t * 2.2);
        bobY = s * 0.018;
        sy = 1 + s * 0.012;
        armR = -0.22 + Math.sin(t * 2.2 + 1) * 0.04;
        armL = -0.12 - Math.sin(t * 2.2) * 0.03;
        if (kind === 'blob') {
          sy = 1 + s * 0.05;
          sxz = 1 - s * 0.025;
        }
      }
    }

    if (shot && proc) {
      switch (shot.anim) {
        case 'attack': {
          const w = u < 0.35 ? u / 0.35 : 1 - (u - 0.35) / 0.65;
          const lunge = Math.sin(Math.PI * clamp(u * 1.15, 0, 1));
          offZ = lunge * e.reach;
          armR = -0.22 - 2.5 * (u < 0.35 ? w : w * w) + (u > 0.35 ? 0.9 * Math.sin(((u - 0.35) / 0.65) * Math.PI) : 0);
          armL = -0.5 * w;
          rotX = 0.18 * lunge;
          legL = 0.4 * lunge;
          legR = -0.3 * lunge;
          if (kind === 'beast') {
            headX = 0.7 * lunge;
            bobY = 0.1 * lunge;
          }
          if (kind === 'blob') {
            sy = 1 - 0.25 * lunge;
            sxz = 1 + 0.15 * lunge;
          }
          break;
        }
        case 'hit': {
          const k = Math.sin(Math.PI * u);
          offZ = -0.32 * k;
          rotX = -0.3 * k;
          rotZ = Math.sin(u * 28) * 0.07 * (1 - u);
          armL = armR = -0.9 * k;
          flash = Math.max(flash, 1 - u);
          if (kind === 'blob') {
            sy = 1 - 0.3 * k;
            sxz = 1 + 0.2 * k;
          }
          break;
        }
        case 'cast': {
          const env = u < 0.3 ? u / 0.3 : u > 0.78 ? (1 - u) / 0.22 : 1;
          const eased = env * env * (3 - 2 * env);
          armL = armR = -0.2 - 2.4 * eased;
          bobY = 0.12 * eased;
          glow = kind === 'chest' ? 0 : 0.8 * Math.sin(Math.PI * u);
          if (kind === 'blob') sy = 1 + 0.25 * eased;
          break;
        }
        case 'shoot': {
          // Draw back, then snap forward on release.
          const draw = u < 0.55 ? u / 0.55 : 0;
          const rel = u >= 0.55 ? Math.sin(Math.PI * clamp((u - 0.55) / 0.45, 0, 1)) : 0;
          armL = -1.45 * Math.min(1, u * 5);
          armR = -0.3 - 1.3 * draw + 0.9 * rel;
          rotX = -0.16 * draw + 0.14 * rel;
          offZ = -0.1 * draw + 0.15 * rel;
          if (kind === 'beast') {
            headX = -0.4 * draw + 0.5 * rel;
            offZ = -0.2 * draw + 0.4 * rel;
          }
          if (kind === 'blob') {
            sy = 1 + 0.15 * draw - 0.2 * rel;
            sxz = 1 - 0.08 * draw + 0.1 * rel;
          }
          break;
        }
        case 'block': {
          // Raise the shield arm and plant the feet: small step back and brace.
          const env = u < 0.25 ? u / 0.25 : u > 0.75 ? (1 - u) / 0.25 : 1;
          const k = env * env * (3 - 2 * env);
          if (kind === 'beast' || kind === 'blob' || kind === 'proc') {
            side = Math.sin(Math.PI * u) * 0.5;
            bobY = 0.12 * Math.sin(Math.PI * u);
            rotZ = -side * 0.35;
          } else {
            armL = -1.7 * k;
            armR = -0.9 * k;
            offZ = -0.22 * k;
            rotX = -0.12 * k;
            bobY = -0.04 * k;
          }
          break;
        }
        case 'dodge': {
          // A quick sidestep and return (a hop for animals).
          const k = Math.sin(Math.PI * u);
          side = 0.6 * k * (e.seed > 3.14 ? 1 : -1);
          rotZ = -side * 0.4;
          bobY = (kind === 'beast' || kind === 'blob' || kind === 'proc' ? 0.18 : 0.06) * k;
          if (kind !== 'beast' && kind !== 'blob' && kind !== 'proc') {
            legL = 0.6 * k;
            legR = -0.5 * k;
          }
          break;
        }
        case 'death': {
          break;
        }
        default:
          break;
      }
    }

    if (shot && shot.clip && (shot.anim === 'attack' || shot.anim === 'shoot')) {
      // A model's own attack clip plays in place; add the forward step so the strike connects.
      offZ = Math.max(offZ, Math.sin(Math.PI * clamp(u * 1.1, 0, 1)) * e.reach * (shot.anim === 'attack' ? 0.85 : 0.2));
    }

    // Death pose (animated or held).
    const dying = shot && shot.anim === 'death';
    if (dying || e.dead) {
      let k = 1;
      if (dying && shot) k = u;
      else k = e.deathU;
      const ease = 1 - (1 - k) * (1 - k);
      if (proc && !(f.actions?.death)) {
        if (kind === 'proc') {
          // the body collapses on its own
        } else if (kind === 'blob') {
          sy = 1 - 0.8 * ease;
          sxz = 1 + 0.35 * ease;
        } else if (kind === 'beast') {
          rotZ = Math.PI * 0.5 * ease;
          bobY = 0.3 * ease;
          legL = 0.6 * ease;
          legR = -0.5 * ease;
        } else if (kind === 'chest') {
          // chests do not die
        } else {
          rotX = -Math.PI * 0.5 * ease;
          bobY = 0.16 * ease;
          armL = -0.2 + 1.2 * ease;
          armR = -0.22 - 0.8 * ease;
          offZ = -0.1 * ease;
        }
      }
      shade = kind === 'chest' ? 0.8 : 1 - 0.5 * ease;
      if ((f.baseOpacity ?? 1) < 1) opacity = 1 - 0.35 * ease;
      flash = Math.max(flash, (1 - k) * 0.6);
      if (dying && shot && shot.t >= shot.dur) {
        e.deathU = 1;
        this.finishOneShot(e);
      }
    } else if (shot && shot.t >= shot.dur && !shot.clip) {
      this.finishOneShot(e);
    } else if (shot && shot.clip && shot.t >= shot.dur + 0.5) {
      // safety net if a 'finished' event never arrives
      if (shot.anim !== 'death') this.returnToBase(e);
      this.finishOneShot(e);
    }

    if (e.flash > 0) e.flash = Math.max(0, e.flash - dt * 3);
    if (e.chestWantOpen) e.chestOpen = Math.min(1, e.chestOpen + dt * 2.2);

    if (e.fx) {
      const fx = e.fx;
      fx.t += dt;
      const u = Math.min(1, fx.t / fx.dur);
      if (fx.mode === 'drop') {
        const g = u * u; // gravity: slow start, fast finish
        bobY -= g * fx.sink;
        rotX += g * 1.1;
        sxz *= 1 - 0.25 * g;
        sy *= 1 - 0.25 * g;
        if (fx.lava && u > 0.3) flash = Math.max(flash, 0.9 * (1 - u));
        if (u >= 1) {
          e.fx = null;
          e.visible = false;
          e.root.visible = false;
          this.pickDirty = true;
          fx.resolve();
        }
      } else {
        const ease = 1 - (1 - u) * (1 - u);
        bobY -= (1 - ease) * fx.sink;
        rotX += (1 - ease) * 0.5;
        sxz *= 0.85 + 0.15 * ease;
        sy *= 0.85 + 0.15 * ease;
        if (u >= 1) {
          e.fx = null;
          fx.resolve();
        }
      }
    }

    let kx = 0;
    let kz = 0;
    if (e.knock) {
      const kn = e.knock;
      kn.t += dt;
      const peak = 0.09;
      let a = 0;
      if (kn.t < peak) {
        const p = kn.t / peak;
        a = 1 - (1 - p) * (1 - p);
      } else {
        if (!kn.peaked) {
          kn.peaked = true;
          kn.resolve();
        }
        const p = (kn.t - peak) / 0.32;
        a = p >= 1 ? 0 : (1 - p) * (1 - p) * (1 + 0.12 * Math.sin(p * 9));
        if (p >= 1) e.knock = null;
      }
      kx = kn.dx * kn.amp * a;
      kz = kn.dz * kn.amp * a;
      sy *= 1 - 0.08 * kn.amp * a;
    }

    // apply
    const b = e.body;
    const base = e.scale;
    b.position.set(0, bobY + e.lift + (e.lift > 0 ? 0.05 * Math.sin(this.time * 2.4) : 0), 0);
    b.rotation.x = rotX;
    b.rotation.z = rotZ;
    const wk = e.spec.widthScale ?? 1;
    b.scale.set(base * sxz * wk, base * sy, base * sxz * wk);
    if (offZ !== 0) {
      // lunge along the facing direction (body yaw already rotates local z)
      b.position.x = Math.sin(e.yaw) * offZ;
      b.position.z = Math.cos(e.yaw) * offZ;
    }
    if (side !== 0) {
      b.position.x += Math.cos(e.yaw) * side;
      b.position.z -= Math.sin(e.yaw) * side;
    }
    if (kx !== 0 || kz !== 0) {
      b.position.x += kx;
      b.position.z += kz;
    }
    if (f.animate) {
      const st = this.animState;
      st.time = time;
      st.dt = dt;
      st.moving = e.moving && !e.dead;
      st.anim = shot ? shot.anim : null;
      st.u = u;
      st.hp = e.hp;
      st.dead = e.dead;
      st.deathU = dying ? u : e.deathU;
      st.flash = flash;
      f.animate(st);
    }
    if (P.armL) P.armL.rotation.x = armL;
    if (P.armR) P.armR.rotation.x = armR;
    if (P.legL) P.legL.rotation.x = legL;
    if (P.legR) P.legR.rotation.x = legR;
    if (P.head && kind === 'beast') P.head.rotation.x = headX;
    if (P.lid) P.lid.rotation.x = -1.75 * e.chestOpen;

    // Selection / state overlays follow the ground, not the animation.
    if (e.bar) {
      // Billboard sprites need no orientation; keep the bar above the head.
      e.bar.position.y = e.height + 0.5;
    }

    this.setFlashOpacity(e, false, flash, glow, opacity * e.occFade * Math.min(e.veil, e.ghost), shade);
    if (e.pulse) this.tickPulse(e, dt);
  }

  /** Death Throe: the whole figure glows `color`, ramping up over `dur` seconds, then fading out. */
  pulse(id: string, color: number, seconds: number): void {
    const e = this.entities.get(id);
    if (e) e.pulse = { t: 0, dur: Math.max(0.05, seconds), color };
  }

  private tickPulse(e: Entity, dt: number): void {
    const p = e.pulse as NonNullable<Entity['pulse']>;
    p.t += dt;
    const k = p.t < p.dur ? p.t / p.dur : Math.max(0, 1 - (p.t - p.dur) / 0.3);
    const rgb = { r: ((p.color >> 16) & 255) / 255, g: ((p.color >> 8) & 255) / 255, b: (p.color & 255) / 255 };
    for (const m of e.figure.materials) {
      const em = (m as MeshLambertMaterial).emissive;
      if (em) em.setRGB(Math.max(em.r, rgb.r * k * 0.9), Math.max(em.g, rgb.g * k * 0.9), Math.max(em.b, rgb.b * k * 0.9));
    }
    e.lastFlash = -1; // the next ordinary update rewrites the emissive colour
    if (k <= 0) e.pulse = null;
  }

  /** Vanish: show or remove a small "?" above an enemy that has lost track of the hero. */
  private setLost(e: Entity, on: boolean): void {
    if (!on) {
      if (e.lostSprite) {
        e.root.remove(e.lostSprite);
        e.lostSprite = null;
      }
      return;
    }
    if (e.lostSprite) return;
    const mat = this.lostMaterial();
    if (!mat) return;
    const sp = new Sprite(mat);
    sp.renderOrder = 32;
    e.lostSprite = sp;
    e.root.add(sp);
  }

  private setKeyed(e: Entity, on: boolean): void {
    if (!on) {
      if (e.keySprite) {
        e.root.remove(e.keySprite);
        e.keySprite = null;
      }
      return;
    }
    if (e.keySprite) return;
    const mat = this.keyMaterial();
    if (!mat) return;
    const sp = new Sprite(mat);
    sp.renderOrder = 31;
    sp.position.y = e.height * 0.45;
    e.keySprite = sp;
    e.keyT = 0;
    e.root.add(sp);
  }

  private badgeMats = new Map<string, SpriteMaterial | null>();

  /** Show, change or remove the badge over an object (a hatching countdown, a lock, an anchor gem). */
  private setBadge(e: Entity, badge: string | null): void {
    if (badge === e.badge) return;
    e.badge = badge;
    if (e.badgeSprite) {
      e.root.remove(e.badgeSprite);
      e.badgeSprite = null;
    }
    if (!badge) return;
    const mat = this.badgeMaterial(badge);
    if (!mat) return;
    const sp = new Sprite(mat);
    sp.renderOrder = 32;
    sp.position.y = e.height * e.grow + 0.5;
    e.badgeSprite = sp;
    e.root.add(sp);
  }

  /** A round badge drawn on a canvas, shared by kind: amber with the number for a countdown, a pale padlock for a sealed object, a teal gem for an anchor. Null without a canvas (tests). */
  private badgeMaterial(badge: string): SpriteMaterial | null {
    const have = this.badgeMats.get(badge);
    if (have !== undefined) return have;
    let mat: SpriteMaterial | null = null;
    try {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 128;
      const g = cv.getContext('2d');
      if (g) {
        const [kind, text = ''] = badge.split(':');
        const colour = kind === 'hatch' ? ['#ffb23a', '#5a2a00'] : kind === 'anchor' ? ['#6ff0d0', '#0a3a34'] : kind === 'quest' ? ['#ffd84a', '#4a3200'] : kind === 'talk' ? ['#9fd0ff', '#123049'] : ['#c8d0e0', '#2a3040'];
        g.beginPath();
        g.arc(64, 64, 52, 0, Math.PI * 2);
        g.fillStyle = 'rgba(20,16,12,0.82)';
        g.fill();
        g.lineWidth = 7;
        g.strokeStyle = colour[0]!;
        g.stroke();
        g.fillStyle = colour[0]!;
        g.strokeStyle = colour[1]!;
        g.lineJoin = 'round';
        g.lineCap = 'round';
        if (kind === 'hatch') {
          g.font = `bold ${text.length > 1 ? 54 : 70}px system-ui, sans-serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.lineWidth = 6;
          g.fillText(text, 64, 68);
        } else if (kind === 'quest') {
          g.font = 'bold 82px system-ui, sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText('!', 64, 68);
        } else if (kind === 'talk') {
          // Three dots: somebody has something to say.
          for (const x of [42, 64, 86]) {
            g.beginPath();
            g.arc(x, 64, 8, 0, Math.PI * 2);
            g.fill();
          }
        } else if (kind === 'anchor') {
          g.beginPath();
          g.moveTo(64, 30);
          g.lineTo(88, 64);
          g.lineTo(64, 98);
          g.lineTo(40, 64);
          g.closePath();
          g.fill();
          g.lineWidth = 5;
          g.stroke();
        } else {
          // A padlock: body and shackle.
          g.fillRect(44, 62, 40, 32);
          g.lineWidth = 8;
          g.strokeStyle = colour[0]!;
          g.beginPath();
          g.arc(64, 62, 15, Math.PI, 0);
          g.stroke();
          g.fillStyle = colour[1]!;
          g.fillRect(61, 72, 6, 12);
        }
        const tex = new CanvasTexture(cv);
        tex.colorSpace = SRGBColorSpace;
        mat = new SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false });
      }
    } catch {
      mat = null;
    }
    this.badgeMats.set(badge, mat);
    return mat;
  }

  private keyMat: SpriteMaterial | null | undefined;
  /** One shared gold-key sprite material, drawn on a canvas (null where there is no canvas, e.g. in tests). */
  private keyMaterial(): SpriteMaterial | null {
    if (this.keyMat !== undefined) return this.keyMat;
    this.keyMat = null;
    try {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 96;
      const g = cv.getContext('2d');
      if (g) {
        // A soft gold glow behind a bright key: ring bow at the left, shaft, two teeth.
        const glow = g.createRadialGradient(48, 48, 4, 48, 48, 46);
        glow.addColorStop(0, 'rgba(255,226,120,0.85)');
        glow.addColorStop(1, 'rgba(255,200,60,0)');
        g.fillStyle = glow;
        g.fillRect(0, 0, 96, 96);
        g.save();
        g.translate(48, 48);
        g.rotate(-Math.PI / 4);
        g.lineJoin = 'round';
        g.lineCap = 'round';
        const key = (): void => {
          g.beginPath();
          g.arc(-20, 0, 12, 0, Math.PI * 2);
          g.moveTo(-8, 0);
          g.lineTo(26, 0);
          g.moveTo(18, 0);
          g.lineTo(18, 11);
          g.moveTo(26, 0);
          g.lineTo(26, 9);
        };
        g.strokeStyle = '#2a1a02';
        g.lineWidth = 11;
        key();
        g.stroke();
        g.strokeStyle = '#ffd84a';
        g.lineWidth = 6;
        key();
        g.stroke();
        g.strokeStyle = '#fff3b0';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(-20, 0, 12, Math.PI * 1.1, Math.PI * 1.7);
        g.stroke();
        g.restore();
        const tex = new CanvasTexture(cv);
        this.keyMat = new SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false });
      }
    } catch {
      this.keyMat = null;
    }
    return this.keyMat;
  }

  private lostMat: SpriteMaterial | null | undefined;
  /** One shared "?" sprite material, drawn on a canvas (null where there is no canvas, e.g. in tests). */
  private lostMaterial(): SpriteMaterial | null {
    if (this.lostMat !== undefined) return this.lostMat;
    this.lostMat = null;
    try {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      const g = cv.getContext('2d');
      if (g) {
        g.font = 'bold 54px sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineWidth = 7;
        g.strokeStyle = '#1a1208';
        g.strokeText('?', 32, 34);
        g.fillStyle = '#f4d44a';
        g.fillText('?', 32, 34);
        const tex = new CanvasTexture(cv);
        this.lostMat = new SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false });
      }
    } catch {
      this.lostMat = null;
    }
    return this.lostMat;
  }

  /** Lasting condition and buff markers: replaces the creature's list; the figure returns to solid when Blur or invisibility ends. */
  /** A dead creature drops every ring and marker: foot, target and selection rings, condition marks, Hunter's Mark. */
  private hideRings(e: Entity): void {
    if (e.footRing) e.footRing.visible = false;
    if (e.targetRing) e.targetRing.visible = false;
    if (e.ring) e.ring.visible = false;
    this.setStatuses(e, []);
    this.setMarked(e, false);
    this.setKeyed(e, false);
    this.setBadge(e, null);
  }

  private liftShadowGeo = new CircleGeometry(0.55, 24);
  private liftShadowMat = new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false });

  /** A soft dark disc on the ground under a creature that floats; it fades as the creature settles. */
  private updateLiftShadow(e: Entity): void {
    if (e.lift <= 0.01 && e.liftTarget === 0) {
      if (e.liftShadow) {
        e.root.remove(e.liftShadow);
        e.liftShadow = null;
      }
      return;
    }
    if (!e.liftShadow) {
      e.liftShadow = new Mesh(this.liftShadowGeo, this.liftShadowMat);
      e.liftShadow.rotation.x = -Math.PI / 2;
      e.liftShadow.position.y = 0.07;
      e.liftShadow.renderOrder = 1;
      e.root.add(e.liftShadow);
    }
    e.liftShadow.scale.setScalar(Math.max(0.5, e.height * 0.7) * (1 - 0.25 * Math.min(1, e.lift / CELL)));
    e.liftShadow.visible = !e.dead;
  }

  private setStatuses(e: Entity, ids: string[]): void {
    const next = STATUS_IDS.filter((x) => ids.includes(x));
    if (next.length === e.statuses.length && next.every((x, i) => x === e.statuses[i])) return;
    const hadVeil = e.statuses.includes('blur') || e.statuses.includes('invisible');
    if (e.statusGroup) {
      e.root.remove(e.statusGroup);
      e.statusGroup = null;
    }
    e.statuses = next;
    if (hadVeil && !next.includes('blur') && !next.includes('invisible')) e.veilTarget = 1;
    if (next.length === 0) return;
    e.statusGroup = this.statusMarks.build(next);
    if (e.statusGroup) e.root.add(e.statusGroup);
  }

  /** Hunter's Mark: show or remove the rune above the creature (it pops in, then turns and bobs). */
  private setMarked(e: Entity, on: boolean): void {
    if (!on) {
      if (e.mark) {
        e.root.remove(e.mark);
        e.mark = null;
      }
      return;
    }
    if (e.mark) return;
    const g = new Group();
    const ring = new Mesh(this.markRingGeo, this.markRingMat);
    ring.renderOrder = 30;
    g.add(ring);
    if (this.markGlyphGeo) {
      const glyph = new Mesh(this.markGlyphGeo, this.markGlyphMat);
      glyph.renderOrder = 31;
      g.add(glyph);
    }
    g.scale.setScalar(0.01);
    e.markT = 0;
    e.mark = g;
    e.root.add(g);
  }

  /** Mirror Image: show `n` ghostly duplicates around the entity (pale, see-through figures of its height). */
  private setImages(e: Entity, n: number): void {
    while (e.images.length > n) {
      const m = e.images.pop() as Mesh;
      e.root.remove(m);
    }
    while (e.images.length < n) {
      const m = new Mesh(this.imageGeo, this.imageMat);
      m.renderOrder = 2;
      e.root.add(m);
      e.images.push(m);
    }
  }

  private setFlashOpacity(e: Entity, force: boolean, flash = e.lastFlash < 0 ? 0 : e.lastFlash, glow = e.lastGlow < 0 ? 0 : e.lastGlow, opacity = e.lastOpacity, shade = e.lastShade): void {
    const changedFx = force || Math.abs(flash - e.lastFlash) > 0.01 || Math.abs(glow - e.lastGlow) > 0.01;
    if (changedFx) {
      e.lastFlash = flash;
      e.lastGlow = glow;
      for (const m of e.figure.materials) {
        const em = (m as MeshLambertMaterial).emissive;
        if (em) em.setRGB(flash + glow * 0.3, flash * 0.18 + glow * 0.55, flash * 0.12 + glow * 0.9);
      }
    }
    const wound = e.life.wound;
    if (force || Math.abs(shade - e.lastShade) > 0.005 || Math.abs(wound - e.lastWound) > 0.01 || (wound === 0 && e.lastWound !== 0)) {
      e.lastShade = shade;
      e.lastWound = wound;
      // A living enemy is drawn a little brighter in its own colours, so a dark creature in a dark theme does not sink into the floor.
      const lit = shade * (e.faction === 'enemy' && !e.dead ? ENEMY_LIFT : 1);
      for (const m of e.figure.materials) {
        const c = (m as MeshLambertMaterial).color;
        if (!c) continue;
        const ud = m.userData as { baseColor?: { r: number; g: number; b: number } };
        if (!ud.baseColor) ud.baseColor = { r: c.r, g: c.g, b: c.b };
        woundTint(ud.baseColor.r * lit, ud.baseColor.g * lit, ud.baseColor.b * lit, wound, tintScratch);
        c.setRGB(tintScratch.r, tintScratch.g, tintScratch.b);
      }
    }
    if (force || Math.abs(opacity - e.lastOpacity) > 0.005) {
      e.lastOpacity = opacity;
      for (const m of e.figure.materials) {
        const base = (m.userData['baseOpacity'] as number | undefined) ?? e.figure.baseOpacity ?? 1;
        const wantT = opacity * base < 0.999;
        if (m.transparent !== wantT) {
          m.transparent = wantT;
          m.needsUpdate = true;
        }
        m.opacity = opacity * base;
        m.depthWrite = base >= 1 && (!wantT || opacity > 0.6);
      }
    }
  }

  private animState: BodyAnimState = { time: 0, dt: 0, moving: false, anim: null, u: 0, hp: 1, dead: false, deathU: 0, flash: 0 };

  get currentTime(): number {
    return this.time;
  }
}

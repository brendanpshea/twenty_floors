import { Group, NeutralToneMapping, PCFShadowMap, Scene, Vector3, WebGLRenderer } from 'three';
import type {
  AnimName,
  AnimationSpeed,
  CellHighlight,
  Faction,
  FloatTextStyle,
  FloorPlan,
  GridPos,
  PickResult,
  QualityLevel,
  Renderer3D,
  Size,
  TrapView,
  SearchMarkView,
  HazardView,
  SpellGroundView,
  VisualEffect,
  VisualSpec,
} from '../core/types';
import { CellKind } from '../core/types';
import { CameraRig } from './camera';
import { fitFrame, placeAt } from './framing';
import { commandFor, planActionFrame } from './actionFrame';
import { CAMERA_TUNING, actionMaxDist, defaultDistance, pxPerUnit, sizeClass, zoomOutLimit } from './cameraTuning';
import type { NdcBox } from './cameraTuning';
import { boxShrank, planKeepClear } from './keepClear';
import { EntityManager } from './entities';
import { Effects } from './effects';
import { setChestDetail } from './standins';
import { FloatText } from './floatText';
import { buildFloor } from './floorBuilder';
import { applyGrade } from './surfaces';
import type { DecalId } from '../core/decals';
import type { FloorBuild } from './floorBuilder';
import { buildBackdrop } from './backdrop';
import type { Backdrop } from './backdrop';
import { Fow, timeUniform } from './fow';
import { Highlights } from './highlights';
import { Lighting } from './lighting';
import { Markers } from './markers';
import { TrapMarkers } from './traps';
import { SearchMarkers } from './searchMarks';
import { LockedGate } from './gate';
import { HazardMarkers } from './hazards';
import { SpellGround } from './spellGround';
import { ModelCache } from './modelCache';
import { setCreatureLookQuality, setCreatureLookTime, setCreatureLookTouch, setCreatureLookViewport } from './creatureLook';
import { disableOcclusion, occScale, updateOcclusion } from './occlusion';
import { Picker } from './picking';
import type { PickOut } from './picking';
import { buildProps } from './props';
import { loadPropModels, onPropModelsReady, packsFor, packsReady } from './propModels';
import type { PropField } from './props';
import { lookFor } from './themeLooks';
import { LIQUID_PARAMS, Ripples, highlightYOnLiquid } from './liquid';
import type { ThemeLook } from './themeLooks';
import { CELL, STEP } from './util';

const PIXEL_RATIO: Record<QualityLevel, number> = { low: 1, medium: 1.5, high: 2 };

export interface RenderStats {
  fps: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

/** The Renderer3D contract plus a few debug/preview helpers. */
export interface RendererWithDebug extends Renderer3D {
  stats(): RenderStats;
  /** Set the camera orbit directly (radians / world units). */
  setView(v: { yaw?: number; pitch?: number; dist?: number }): void;
  /**
   * Whole-floor overview for reviewing layouts: frames the floor from above, with distance fog
   * and wall cut-away off. Switching it off restores the previous view. Not part of Renderer3D.
   */
  setOverview(on: boolean): void;
  readonly overview: boolean;
  readonly quality: QualityLevel;
  /** Backdrop mode (the title's slow drift): about 0.7 of a pixel per CSS pixel and no shadows, whatever the tier. Off restores both. */
  setLite(on: boolean): void;
  /** CSS pixel (client) coordinates of a cell or entity, or null if it is behind the camera. Not part of Renderer3D. */
  project(at: GridPos | string): { x: number; y: number } | null;
  /** Attach the off-screen enemy arrows layer (main.ts builds it in the UI root). Not part of Renderer3D. */
  attachMarks(overlay: MarksOverlay): void;
  /** Debug: current yaw (radians), moving flag and cell of an entity. */
  entityInfo(id: string): { yaw: number; targetYaw: number; moving: boolean; cell: GridPos; dead: boolean; baseAnim: string | null } | null;
}

export interface RendererOptions {
  manifestUrl?: string;
  quality?: QualityLevel;
}

/** What the renderer needs of the off-screen arrows layer (src/ui/offscreenMarks.ts), so render does not import the UI. */
export interface MarksOverlay {
  readonly wanted: readonly import('../core/types').ThreatMark[];
  readonly active: boolean;
  onPick: ((id: string) => void) | null;
  setMarks(marks: import('../core/types').ThreatMark[] | null): void;
  flash?(id: string): void;
  safeRect(w: number, h: number): { left: number; top: number; right: number; bottom: number };
  update(projected: { id: string; x: number; y: number }[], w: number, h: number): void;
}

class RendererImpl implements RendererWithDebug {
  private readonly gl: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly rig: CameraRig;
  private readonly lighting: Lighting;
  private readonly models: ModelCache;
  private readonly entities: EntityManager;
  private readonly picker: Picker;
  private readonly floats: FloatText;
  private readonly highlights: Highlights;
  private readonly markers = new Markers();
  private readonly trapMarkers = new TrapMarkers();
  private readonly searchMarkers = new SearchMarkers();
  private readonly gate = new LockedGate();
  private readonly hazardMarkers = new HazardMarkers();
  private readonly spellGround = new SpellGround();
  private readonly entityGroup = new Group();
  private readonly fxGroup = new Group();
  private readonly propsGroup = new Group();
  private floor: FloorBuild | null = null;
  private blood = true;
  private props: PropField | null = null;
  private fow: Fow | null = null;
  private fowActive = false;
  private plan: FloorPlan | null = null;
  private look: ThemeLook | null = null;
  private lavaSurfaceY: number | null = null;
  private ripples: Ripples | null = null;
  private readonly effects: Effects;
  private revealedMask: Uint8Array | null = null;
  private animSpeed: AnimationSpeed = 'normal';
  private floatSpeed = 1;
  private pickCb: ((p: PickResult) => void) | null = null;
  private hoverCb: ((p: PickResult) => void) | null = null;
  private secondaryCb: (() => void) | null = null;
  private running = false;
  private raf = 0;
  private frameCb: ((dtMs: number) => void) | null = null;
  private lastT = 0;
  private time = 0;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private fps = 0;
  private resizeObs: ResizeObserver;
  private disposed = false;
  private lite = false;
  private liteView: { yaw: number; pitch: number; dist: number } | null = null;
  private contextLost = false;
  private hoverPending = false;
  private hoverX = 0;
  private hoverY = 0;
  private hoverInside = false;
  private hoverCell: GridPos | null = null;
  private hoverEntity: string | null = null;
  private pickOut: PickOut = { cell: null, entityId: null };
  private tmpV = new Vector3();
  private readonly heroAt = new Vector3();
  private backdrop: Backdrop | null = null;
  private cssW = 0;
  private cssH = 0;
  quality: QualityLevel;
  private offPropModels: () => void;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    opts: RendererOptions,
  ) {
    this.quality = opts.quality ?? 'medium';
    this.gl = new WebGLRenderer({
      canvas,
      antialias: this.quality !== 'low',
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.gl.toneMapping = NeutralToneMapping;
    this.gl.toneMappingExposure = 1.0;
    this.gl.shadowMap.type = PCFShadowMap;
    this.gl.shadowMap.autoUpdate = true;

    this.lighting = new Lighting(this.scene);
    this.offPropModels = onPropModelsReady(() => this.rebuildProps());
    this.models = new ModelCache(opts.manifestUrl ?? 'assets/manifest.json');
    try {
      setCreatureLookTouch(window.matchMedia('(pointer: coarse)').matches);
    } catch {
      /* keep the touch default */
    }
    this.scene.add(this.propsGroup, this.entityGroup, this.fxGroup, this.markers.group, this.trapMarkers.group, this.hazardMarkers.group, this.spellGround.group, this.searchMarkers.group, this.gate.group);
    this.entities = new EntityManager({
      group: this.entityGroup,
      groundAt: (x, y) => this.groundAt(x, y),
      models: this.models,
      shadowsOn: () => this.lighting.shadowsEnabled,
      theme: () => this.plan?.theme ?? 'crypt',
      lavaY: () => this.lavaSurfaceY,
      onStep: (from, to) => this.onEntityStep(from, to),
      objectModels: () => this.quality !== 'low',
      woundTint: () => this.quality !== 'low',
    });
    this.rig = new CameraRig(canvas);
    this.picker = new Picker(this.rig.camera, canvas, this.entities, this.searchMarkers);
    this.floats = new FloatText(this.fxGroup);
    this.effects = new Effects({
      point: (a, frac, out) => this.anchorPoint(a, frac, out),
      hidden: (a) => (typeof a === 'string' ? !this.entities.isVisible(a) : !this.cellRevealed(a.x, a.y)),
      cellRevealed: (x, y) => this.cellRevealed(x, y),
      groundAt: (x, y) => this.groundAt(x, y),
      impact: (id, fx, fz, st) => this.entities.impact(id, fx, fz, st),
      shake: (a) => this.rig.shake(a),
      solid: (x, y) => this.solidCell(x, y),
      mapSize: this.mapSize,
      hitPause: (sec) => this.entities.hitPause(sec),
      nudge: (dx, dz, a) => this.rig.nudge(dx, dz, a),
      decal: (id, x, z, scale) => this.addDecal(id as DecalId, { x: Math.floor(x / CELL), y: Math.floor(z / CELL) }, scale),
    });
    this.entities.reducedMotion = this.effects.reducedMotion;
    this.spellGround.reducedMotion = this.effects.reducedMotion;
    this.fxGroup.add(this.effects.group);
    this.highlights = new Highlights(this.fxGroup);

    this.rig.heightAt = (x, z) => this.heightAtWorld(x, z);
    this.rig.onTap = (cx, cy) => this.handleTap(cx, cy);
    this.rig.onSecondary = () => this.secondaryCb?.();
    this.rig.onHover = (cx, cy, inside) => {
      this.hoverX = cx;
      this.hoverY = cy;
      this.hoverInside = inside;
      this.hoverPending = true;
    };
    this.rig.attach();

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas);
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    document.addEventListener('visibilitychange', this.onVisibility);

    this.applyQuality();
    this.resize();
    this.start();
  }

  // ---- helpers -----------------------------------------------------------

  private groundAt(x: number, y: number): number {
    const f = this.floor;
    const p = this.plan;
    if (!f || !p || x < 0 || y < 0 || x >= p.width || y >= p.height) return 0;
    const g = f.groundY[y * p.width + x]!;
    if (g === g) return g;
    return (p.elevation[y * p.width + x] ?? 0) * STEP;
  }

  /**
   * Where highlight quads sit: Chasm cells (drop or lava) hover at the rim, the highest walkable neighbour (null = ordinary cell);
   * water and ice quads sit on the surface instead of the wading depth underneath.
   */
  private hazardRim = (x: number, y: number): number | null => {
    const p = this.plan;
    if (!p || x < 0 || y < 0 || x >= p.width || y >= p.height) return null;
    if (p.kinds[y * p.width + x] !== CellKind.Chasm) return null;
    let best = -Infinity;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= p.width || ny >= p.height) continue;
        const k = p.kinds[ny * p.width + nx];
        if (k === CellKind.Floor || k === CellKind.Door || k === CellKind.Water) best = Math.max(best, this.groundAt(nx, ny) + (k === CellKind.Water ? 0.3 : 0));
      }
    }
    return best === -Infinity ? (p.elevation[y * p.width + x] ?? 0) * STEP + 1 : best;
  };

  private highlightGround = (x: number, y: number): number => {
    const g = this.groundAt(x, y);
    const p = this.plan;
    if (p && x >= 0 && y >= 0 && x < p.width && y < p.height && p.kinds[y * p.width + x] === CellKind.Water) {
      return highlightYOnLiquid(g, this.floor?.liquid?.surfaceY[y * p.width + x], !!this.look?.ice);
    }
    return g;
  };

  private isLiquidCell = (x: number, y: number): boolean => {
    const p = this.plan;
    return !!p && x >= 0 && y >= 0 && x < p.width && y < p.height && p.kinds[y * p.width + x] === CellKind.Water;
  };

  /** Plan size for the missile maths (updated per floor, shared with Effects). */
  private readonly mapSize = { w: 0, h: 0 };

  /** A wall, solid rock or off the map: where a missed shot stops. */
  private solidCell(x: number, y: number): boolean {
    const p = this.plan;
    if (!p || x < 0 || y < 0 || x >= p.width || y >= p.height) return true;
    const k = p.kinds[y * p.width + x];
    return k === CellKind.Wall || k === CellKind.Void;
  }

  private cellRevealed(x: number, y: number): boolean {
    const p = this.plan;
    if (!p || x < 0 || y < 0 || x >= p.width || y >= p.height) return false;
    if (!this.fowActive || !this.revealedMask) return true;
    return this.revealedMask[y * p.width + x] === 1;
  }

  private anchorPoint(a: string | GridPos, frac: number, out: { x: number; y: number; z: number }): boolean {
    if (typeof a === 'string') return this.entities.pointOn(a, frac, out);
    out.x = a.x * CELL + CELL / 2;
    out.z = a.y * CELL + CELL / 2;
    out.y = this.groundAt(a.x, a.y) + frac * 1.8;
    return true;
  }

  private heightAtWorld(wx: number, wz: number): number {
    const p = this.plan;
    if (!p) return 0;
    const x = Math.floor(wx / CELL);
    const y = Math.floor(wz / CELL);
    return this.groundAt(Math.min(p.width - 1, Math.max(0, x)), Math.min(p.height - 1, Math.max(0, y)));
  }

  private resize(): void {
    const w = this.canvas.clientWidth || this.canvas.width || 1;
    const h = this.canvas.clientHeight || this.canvas.height || 1;
    this.cssW = w;
    this.cssH = h;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    this.gl.setPixelRatio(this.lite ? 0.7 : Math.min(dpr, PIXEL_RATIO[this.quality]));
    this.gl.setSize(w, h, false);
    this.rig.resize(w, h);
    setCreatureLookViewport(w, h);
    if (this.adaptiveZoom && !this.lite) this.refreshDefaultZoom(true);
  }

  /** The default zoom follows the viewport once a floor is on (the title backdrop and previews keep their own distance). */
  private adaptiveZoom = false;

  /** Camera moves cut instead of easing: reduced motion, or the animation speed is Skip. */
  private get cutCamera(): boolean {
    return this.effects.reducedMotion || this.animSpeed === 'skip';
  }

  /**
   * Work out the default camera distance from the viewport (src/render/cameraTuning.ts): how much floor the clear part of the
   * screen should show on this size of screen. The rig rests there unless the player has zoomed by hand.
   */
  refreshDefaultZoom(instant: boolean): void {
    if (this.cssW < 2 || this.cssH < 2) return;
    this.rig.setZoomCap(zoomOutLimit(this.cssW, this.cssH, this.rig.camera.fov));
    if (this.rig.overview) return;
    const box = this.clearBox(0);
    const d = defaultDistance({ width: this.cssW, height: this.cssH, yaw: this.rig.yaw, pitch: this.rig.pitch, fov: this.rig.camera.fov, ...(box ? { box } : {}) });
    this.rig.setDefaultDist(d, instant);
  }

  /** The View entry of the menu (and Home): the default zoom again, and the camera back on the hero. */
  resetView(): void {
    this.refreshDefaultZoom(false);
    this.rig.resetZoom(this.cutCamera);
    this.actionZoom = null;
    this.preFrame = null;
  }

  private applyQuality(): void {
    const high = this.quality === 'high';
    this.lighting.setQuality(this.quality);
    this.effects.setQuality(this.quality);
    setChestDetail(this.quality !== 'low');
    setCreatureLookQuality(this.quality);
    this.searchMarkers.animated = this.quality !== 'low';
    this.gl.shadowMap.enabled = high && !this.lite;
    if (this.floor) {
      for (const m of this.floor.solids) m.castShadow = false;
      this.floor.floorMaterial.needsUpdate = true;
    }
    this.entities.refreshShadows();
    this.resize();
  }

  // ---- Renderer3D --------------------------------------------------------

  /**
   * Warm the model cache so spawnEntity shows real models on the first frame. Resolves when every key has loaded
   * or after `timeoutMs` (default 2000), whichever comes first. Not part of Renderer3D: callers may call it before spawning.
   */
  /**
   * Off-interface helper for terrain hazards: the creature tips and falls straight down out of sight over ~0.5 s
   * (shrinking slightly), then is hidden (`visible` false). into 'lava': it sinks to the slag with an orange flash and
   * a burst of embers. Resolves when it is gone. Call `riseEntity` (or setEntityState visible) to bring it back.
   */
  dropEntity(id: string, into: 'fall' | 'lava'): Promise<void> {
    const at = this.entities.entities.get(id)?.cell;
    if (at) this.splash(at);
    return this.entities.drop(id, into);
  }

  /** Off-interface: the creature reappears at the rim cell `at`, climbing up from below over ~0.4 s. Resolves when done. */
  riseEntity(id: string, at: GridPos): Promise<void> {
    return this.entities.rise(id, at);
  }

  /** Preview only: `pause` stops the effect clock; `advance` then steps it by that many seconds. */
  debugEffects(pause: boolean, advance = 0): void {
    this.effects.debugPaused = pause;
    if (advance > 0) this.effects.debugAdvance(advance);
  }

  preloadModels(keys: string[], timeoutMs = 2000): Promise<void> {
    return this.models.preload(keys, timeoutMs);
  }

  async loadFloor(plan: FloorPlan): Promise<void> {
    // The default hero is needed on every floor; start fetching it (bounded) while the floor builds.
    const warm = this.models.preload(['hero_knight', 'hero_barbarian', 'hero_rogue', 'hero_rogue_bow', 'chest'], 2000);
    this.disposeFloor();
    this.fightIds = null;
    this.effects.clearMissiles();
    this.mapSize.w = plan.width;
    this.mapSize.h = plan.height;
    this.trapMarkers.clear();
    this.hazardMarkers.clear();
    this.spellGround.clear();
    this.searchMarkers.clear();
    this.gate.clear();
    const look = lookFor(plan);
    this.plan = plan;
    this.look = look;
    this.lavaSurfaceY = null;
    if (look.lava) {
      let low = 0;
      for (let i = 0; i < plan.width * plan.height; i++) {
        const k = plan.kinds[i];
        if (k === CellKind.Floor || k === CellKind.Door || k === CellKind.Water) low = Math.min(low, (plan.elevation[i] ?? 0) * STEP);
      }
      this.lavaSurfaceY = low - look.lava.depth;
    }
    const fow = new Fow(plan.width, plan.height);
    this.fow = fow;
    this.fowActive = false;
    const floor = buildFloor(plan, look, fow, { rich: this.quality !== 'low', quality: this.quality });
    this.floor = floor;
    if (floor.liquid && this.quality !== 'low') {
      const rp = new Ripples(14, LIQUID_PARAMS[floor.liquid.kind].foam, floor.liquid.kind === 'sewage' || floor.liquid.kind === 'marsh' ? 0.4 : 0.6);
      if (['warrens', 'depths', 'sewers', 'fungal', 'hold', 'ruin', 'drowned'].includes(look.id)) {
        rp.setDrips(floor.liquid.cells, (cx, cy) => this.cellRevealed(cx, cy));
      }
      this.ripples = rp;
      this.scene.add(rp.mesh);
    }
    floor.decals?.setBlood(this.blood);
    this.scene.add(floor.group);
    this.backdrop = buildBackdrop(plan, look);
    if (this.backdrop) this.scene.add(this.backdrop.mesh);
    this.props = buildProps(plan, look, fow, floor.bake, floor.groundY, this.propsGroup, this.quality);
    this.markers.build(plan, (x, y) => this.groundAt(x, y));
    this.markers.refresh(fow, false);
    this.lighting.setLook(look);
    occScale.v = look.wallStyle === 'foliage' ? 1.7 : 1;
    this.lighting.setLights(plan.lights, (x, y) => this.groundAt(x, y));
    this.rig.setBounds(plan.width, plan.height, CELL);
    this.adaptiveZoom = true;
    this.picker.setFloor(plan.width, plan.height, floor.topH, floor.wallBase);
    applyGrade(this.gl, look.id, this.scene);
    this.applyQuality();
    this.entities.refreshGround();
    this.highlights.setPalette(look.highlight ?? 'default');
    this.highlights.setGrid(plan.width, plan.height, plan.difficult);
    this.highlights.set([], this.highlightGround, this.hazardRim);
    // KayKit prop models come after the floor is playable and the hero is in: procedural props stand in, then swap.
    void warm.then(() => this.fetchPropModels());
    await warm;
    // In overview the rig has already framed the new floor (setBounds above).
    if (this.rig.overview) return;
    this.rig.focusOn(plan.entrance.x * CELL + CELL / 2, plan.entrance.y * CELL + CELL / 2, true);
    this.rig.focus.set(plan.entrance.x * CELL + CELL / 2, this.groundAt(plan.entrance.x, plan.entrance.y), plan.entrance.y * CELL + CELL / 2);
  }

  /** Props cost of the current floor (preview and tests). */
  propStats(): PropField['stats'] | null {
    return this.props?.stats ?? null;
  }

  private fetchPropModels(): void {
    if (this.quality === 'low' || this.disposed || !this.plan || !this.look) return;
    // Only the packs this floor's props use (its theme's), not every pack.
    const need = packsFor(this.plan.props.map((p) => p.type), this.quality, this.look.id);
    if (!packsReady(need)) void loadPropModels('', need);
  }

  /** Rebuild the prop meshes of the current floor (prop models arrived, or the quality tier changed). */
  private rebuildProps(): void {
    const { plan, look, floor, fow } = this;
    if (!plan || !look || !floor || !fow || this.disposed) return;
    this.props?.dispose();
    this.props = buildProps(plan, look, fow, floor.bake, floor.groundY, this.propsGroup, this.quality);
  }

  /** A creature stepped between cells: a ring where it enters or leaves a liquid cell. */
  private onEntityStep(from: GridPos, to: GridPos): void {
    if (this.quality !== 'low') this.splash(this.isLiquid(to) ? to : this.isLiquid(from) ? from : null);
  }

  private isLiquid(c: GridPos): boolean {
    const f = this.floor?.liquid;
    return !!f && c.x >= 0 && c.y >= 0 && !!this.plan && c.x < this.plan.width && c.y < this.plan.height && f.surfaceY[c.y * this.plan.width + c.x]! === f.surfaceY[c.y * this.plan.width + c.x]!;
  }

  /** Off-interface: a ring on the liquid in `cell` (a creature entering or leaving, something dropped in). No-op outside liquid cells. */
  splash(cell: GridPos | null): void {
    const f = this.floor?.liquid;
    if (!cell || !f || !this.ripples || !this.plan || !this.isLiquid(cell) || !this.cellRevealed(cell.x, cell.y)) return;
    const y = f.surfaceY[cell.y * this.plan.width + cell.x]! + 0.05;
    this.ripples.spawn(cell.x * CELL + CELL / 2, y, cell.y * CELL + CELL / 2);
  }

  private disposeFloor(): void {
    if (this.backdrop) {
      this.scene.remove(this.backdrop.mesh);
      this.backdrop.dispose();
      this.backdrop = null;
    }
    if (this.ripples) {
      this.scene.remove(this.ripples.mesh);
      this.ripples.dispose();
      this.ripples = null;
    }
    if (this.props) {
      this.props.dispose();
      this.props = null;
    }
    if (this.floor) {
      this.scene.remove(this.floor.group);
      this.floor.dispose();
      this.floor = null;
    }
    if (this.fow) {
      this.fow.dispose();
      this.fow = null;
    }
  }

  spawnEntity(id: string, visual: VisualSpec, pos: GridPos, opts: { faction: Faction; size: Size; defId?: string; named?: boolean }): void {
    this.entities.spawn(id, visual, pos, opts);
  }

  removeEntity(id: string): void {
    this.entities.remove(id);
    if (this.followId === id) this.followEntity(null);
  }

  moveEntity(id: string, path: GridPos[]): Promise<void> {
    return this.entities.move(id, path);
  }

  placeEntity(id: string, pos: GridPos): void {
    this.entities.place(id, pos);
  }

  playAnim(id: string, anim: AnimName, opts?: { facing?: GridPos }): Promise<void> {
    return this.entities.playAnim(id, anim, opts?.facing);
  }

  setEntityState(
    id: string,
    state: { selected?: boolean; targetable?: boolean; hpFraction?: number; dead?: boolean; visible?: boolean; scale?: number; veil?: number; images?: number; marked?: boolean; lost?: boolean; statuses?: string[]; silhouette?: number; searchable?: boolean; keyed?: boolean; breath?: boolean; badge?: string | null; aloft?: boolean },
  ): void {
    this.entities.setState(id, state);
  }

  floatText(at: string | GridPos, text: string, style: FloatTextStyle): void {
    const v = this.tmpV;
    if (typeof at === 'string') {
      if (!this.entities.headPosition(at, v)) return;
    } else {
      v.set(at.x * CELL + CELL / 2, this.groundAt(at.x, at.y) + 1.6, at.y * CELL + CELL / 2);
    }
    this.floats.spawn(v.x, v.y, v.z, text, style);
  }

  say(entityId: string, text: string): void {
    const v = this.tmpV;
    if (!this.entities.speechPosition(entityId, v)) return;
    this.floats.spawn(v.x, v.y, v.z, text, 'bark', (out) => this.entities.speechPosition(entityId, out), this.effects.reducedMotion);
  }

  setHighlights(cells: CellHighlight[]): void {
    this.highlights.set(cells, this.highlightGround, this.hazardRim, this.isLiquidCell);
  }

  setRevealed(mask: Uint8Array): void {
    if (!this.fow || !this.plan) return;
    this.revealedMask = mask;
    this.fow.setMask(mask, this.plan.kinds);
    this.fowActive = true;
    this.markers.refresh(this.fow, true);
  }

  focusCamera(pos: GridPos, opts?: { instant?: boolean }): void {
    this.followId = null;
    this.lookAt(pos.x * CELL + CELL / 2, pos.y * CELL + CELL / 2, !!opts?.instant);
  }

  /** Point the camera so that a ground point stands in the middle of what the HUD leaves clear, not of the whole screen. */
  private lookAt(x: number, z: number, instant: boolean): void {
    const rig = this.rig;
    const box = rig.overview ? undefined : this.clearBox(0);
    const at = box ? placeAt({ yaw: rig.yaw, pitch: rig.pitch, fov: rig.camera.fov, aspect: rig.camera.aspect, box }, x, z, rig.wantDist) : { x, z };
    rig.focusOn(at.x, at.z, instant);
  }

  private marks: MarksOverlay | null = null;
  private markProj: { id: string; x: number; y: number }[] = [];
  /** The distance before a combat opening frame backed off, and the player's camera moves at that moment. */
  private preFrame: { dist: number; moves: number } | null = null;

  attachMarks(overlay: MarksOverlay): void {
    this.marks = overlay;
    overlay.onPick = (id) => {
      const p = new Vector3();
      if (!this.entities.position(id, p)) return;
      this.followId = null;
      this.lookAt(p.x, p.z, false);
    };
  }

  setThreatMarks(marks: import('../core/types').ThreatMark[] | null): void {
    this.marks?.setMarks(marks);
  }

  cameraMoves(): number {
    return this.rig.userMoves;
  }

  /** Client position of an entity or cell, not clamped to the viewport and never null (behind the camera it is mirrored back). */
  private screenOf(at: string | GridPos, out: { x: number; y: number }): boolean {
    const v = this.tmpV;
    if (typeof at === 'string') {
      if (!this.entities.position(at, v)) return false;
      v.y += 0.9;
    } else v.set(at.x * CELL + CELL / 2, this.groundAt(at.x, at.y), at.y * CELL + CELL / 2);
    const cam = this.rig.camera;
    v.project(cam);
    let nx = v.x;
    let ny = v.y;
    if (v.z > 1) {
      nx = -nx;
      ny = -ny;
    }
    out.x = ((nx + 1) / 2) * this.cssW;
    out.y = ((1 - ny) / 2) * this.cssH;
    return true;
  }

  isOnScreen(at: string | GridPos): boolean {
    this.rig.camera.updateMatrixWorld();
    const p = { x: 0, y: 0 };
    if (!this.screenOf(at, p)) return true;
    const r = this.marks?.safeRect(this.cssW, this.cssH) ?? { left: 0, top: 0, right: this.cssW, bottom: this.cssH };
    return p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom && this.tmpV.z <= 1;
  }

  flashThreatMark(id: string): void {
    this.marks?.flash?.(id);
  }

  entityCell(id: string): GridPos | null {
    const v = this.tmpV;
    if (!this.entities.position(id, v)) return null;
    return { x: Math.floor(v.x / CELL), y: Math.floor(v.z / CELL) };
  }

  /** The viewport box (NDC) the HUD leaves clear, `pad` inside it. Undefined when the layout is not known. */
  private clearBox(pad: number): { left: number; right: number; top: number; bottom: number } | undefined {
    const safe = this.marks?.safeRect(this.cssW, this.cssH);
    if (!safe) return undefined;
    return {
      left: (safe.left / this.cssW) * 2 - 1 + pad,
      right: (safe.right / this.cssW) * 2 - 1 - pad,
      top: 1 - (safe.top / this.cssH) * 2 - pad,
      bottom: 1 - (safe.bottom / this.cssH) * 2 + pad,
    };
  }

  /** The distance before the first enemy-turn zoom-out of a round (restored when the camera returns to the hero), and the camera moves then. */
  private actionZoom: { dist: number; moves: number } | null = null;
  /** Where the camera is going has been set by `frameAction` and has not arrived yet. */
  private settling = false;

  frameAction(input: import('../core/types').ActionFrameRequest): { moved: boolean; followed: boolean; heroKept: boolean; fits: boolean } {
    const rig = this.rig;
    const v = new Vector3();
    const at = this.followId && this.entities.position(this.followId, v) ? { x: v.x, z: v.z } : { x: rig.target.x, z: rig.target.z };
    const box = this.clearBox(CAMERA_TUNING.frameMargin);
    const edge = this.clearBox(CAMERA_TUNING.onScreenMargin) ?? { left: -1, right: 1, top: 1, bottom: -1 };
    const plan = planActionFrame(input, {
      x: at.x,
      z: at.z,
      dist: rig.wantDist,
      maxDist: actionMaxDist(rig.wantDist, rig.maxDist, Math.min(this.cssW, this.cssH)),
      yaw: rig.yaw,
      pitch: rig.pitch,
      fov: rig.camera.fov,
      aspect: rig.camera.aspect,
      ...(box ? { box } : {}),
      edge,
      heroFallback: sizeClass(Math.min(this.cssW, this.cssH)) < 1,
    });
    const cmd = commandFor(plan, this.cutCamera);
    const out = { moved: cmd.kind !== 'stay', followed: cmd.kind === 'follow', heroKept: plan.heroKept, fits: plan.fits };
    if (cmd.kind === 'stay') return out;
    if (!this.preFrame) this.preFrame = { dist: rig.wantDist, moves: rig.userMoves };
    if (!this.actionZoom && cmd.dist > rig.wantDist + 0.01) this.actionZoom = { dist: rig.wantDist, moves: rig.userMoves };
    if (cmd.kind === 'follow') {
      rig.setView({ dist: cmd.dist }, cmd.instant);
      this.followEntity(input.actorId);
    } else {
      this.followId = null;
      rig.frameTo(cmd.x, cmd.z, cmd.dist, cmd.instant);
    }
    this.settling = true;
    return out;
  }

  cameraSettled(maxMs: number): Promise<void> {
    if (!this.settling) return Promise.resolve();
    const rig = this.rig;
    const t0 = performance.now();
    return new Promise((resolve) => {
      const tick = (): void => {
        const near = Math.hypot(rig.focus.x - rig.target.x, rig.focus.z - rig.target.z) < 0.35 && Math.abs(rig.viewDist - rig.wantDist) < 0.4;
        if (near || this.cutCamera || performance.now() - t0 >= maxMs || document.hidden) {
          this.settling = false;
          resolve();
        } else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  frameCombat(ids: string[]): void {
    const v = new Vector3();
    const at = (id: string): { x: number; z: number; y: number } | null => (this.entities.position(id, v) ? { x: v.x, z: v.z, y: CAMERA_TUNING.figureHeight } : null);
    const hero = at('player');
    if (!hero) return;
    this.fightIds = ids.slice();
    this.lastClear = null;
    const comp = ids.includes('companion') ? at('companion') : null;
    // Hostiles nearest the hero first: if all of them cannot fit, the farthest are given up one at a time.
    const foes = ids
      .filter((id) => id !== 'player' && id !== 'companion')
      .map((id) => at(id))
      .filter((p): p is { x: number; z: number; y: number } => p !== null)
      .sort((a, b) => Math.hypot(a.x - hero.x, a.z - hero.z) - Math.hypot(b.x - hero.x, b.z - hero.z));
    const rig = this.rig;
    if (!this.preFrame) this.preFrame = { dist: rig.wantDist, moves: rig.userMoves };
    // The combat HUD is up: the default distance for this layout (the camera only ever backs off from the distance it has now).
    if (this.adaptiveZoom) this.refreshDefaultZoom(false);
    // Fit inside the part of the view the HUD leaves clear (on a phone the panels take much of the lower half).
    let box = this.clearBox(CAMERA_TUNING.frameMargin);
    const req = (n: number, withComp = true): Parameters<typeof fitFrame>[0] => ({
      points: [hero, ...(comp && withComp ? [comp] : []), ...foes.slice(0, n)],
      yaw: rig.yaw,
      pitch: rig.pitch,
      fov: rig.camera.fov,
      aspect: rig.camera.aspect,
      minDist: rig.wantDist,
      maxDist: rig.maxDist,
      ...(foes[0] ? { fallback: { a: hero, b: foes[0] } } : {}),
      ...(box ? { box } : {}),
    });
    let res = fitFrame(req(foes.length));
    if (!res.fits && box) {
      // A small screen: use the border kept for the edge arrows too, then let the companion go, before any foe is given up.
      box = this.tightBox(this.clearBox(0) ?? box);
      res = fitFrame(req(foes.length));
      if (!res.fits && comp) res = fitFrame(req(foes.length, false));
    }
    for (let n = foes.length - 1; !res.fits && n >= 1; n--) res = fitFrame(req(n));
    if (!res.fits) res = fitFrame(req(foes.length)); // nothing fits: the middle of the hero and the nearest hostile, as far out as allowed
    if (!this.preFrame) this.preFrame = { dist: rig.wantDist, moves: rig.userMoves };
    this.followId = null;
    rig.frameTo(res.x, res.z, res.dist, this.cutCamera);
    this.preFrame.moves = rig.userMoves;
  }

  releaseCombatFrame(): void {
    this.fightIds = null;
    this.lastClear = null;
    const p = this.preFrame;
    this.preFrame = null;
    if (!p || this.rig.userMoves !== p.moves) return;
    this.rig.setView({ dist: this.rig.restDist }, this.cutCamera);
  }

  returnToHero(): void {
    const z = this.actionZoom;
    this.actionZoom = null;
    let recentre = false;
    // An action backed the camera off: the distance the player had returns, unless they have zoomed or panned since.
    if (z && this.rig.userMoves === z.moves) {
      this.rig.setView({ dist: z.dist }, this.cutCamera);
      recentre = true;
    }
    const hero = this.entityCell('player');
    if (hero && (recentre || !this.isOnScreen('player'))) this.focusCamera(hero, { instant: this.cutCamera });
  }

  private followId: string | null = null;
  followEntity(id: string | null): void {
    // Back on the hero after an enemy turn backed the camera off: the old distance returns (unless the player has zoomed since).
    if (id === 'player' && this.actionZoom) {
      const z = this.actionZoom;
      this.actionZoom = null;
      if (this.rig.userMoves === z.moves) this.rig.setView({ dist: z.dist }, this.cutCamera);
    }
    this.followId = id;
    if (id === null) {
      this.rig.setFollow(null);
      return;
    }
    const pos = (out: Vector3): boolean => this.entities.position(id, out);
    // The hero is followed with a dead zone while exploring (a fight keeps it centred); anything else is followed hard.
    if (id === 'player') {
      this.rig.setSoftFollow({
        pos,
        box: () => this.clearBox(CAMERA_TUNING.frameMargin),
        active: () => this.exploring(),
        look: () => {
          const c = this.lookProbe();
          return c ? { x: c.x * CELL + CELL / 2, z: c.y * CELL + CELL / 2, y: this.groundAt(c.x, c.y) + 0.5 } : null;
        },
      });
    }
    else this.rig.setFollow(pos);
  }

  frameArrival(cells: GridPos[]): void {
    if (cells.length === 0 || this.rig.overview) return;
    const box = this.clearBox(CAMERA_TUNING.frameMargin);
    const cam = this.rig.camera;
    const points = cells.map((c) => ({ x: c.x * CELL + CELL / 2, z: c.y * CELL + CELL / 2, y: this.groundAt(c.x, c.y) }));
    const dist = this.rig.wantDist;
    // Fixed distance: only the target moves. The dead zone around the hero then pulls it back if the room is larger than the view.
    const at = fitFrame({ points, yaw: this.rig.yaw, pitch: this.rig.pitch, fov: cam.fov, aspect: cam.aspect, minDist: dist, maxDist: dist, ...(box ? { box } : {}) });
    this.rig.aimAt(at.x, at.z);
  }

  private exploring: () => boolean = () => false;
  /** The game says whether the hero is exploring (not in a fight): only then is the hero followed with a dead zone. */
  setExploreProbe(fn: () => boolean): void {
    this.exploring = fn;
  }

  private lookProbe: () => GridPos | null = () => null;
  /** The game names the cell worth keeping in view beside the exploring hero (an unopened chest nearby), or null. */
  setLookProbe(fn: () => GridPos | null): void {
    this.lookProbe = fn;
  }

  zoomCamera(factor: number): void {
    this.rig.zoomBy(factor);
  }

  /** The player gave the camera back: follow the hero again after a drag or a look around. Called when a new move starts. */
  resumeFollow(): void {
    if (this.followId === 'player' && !this.rig.followSuspended) return;
    this.followEntity('player');
  }

  onPick(cb: (pick: PickResult) => void): void {
    this.pickCb = cb;
  }

  onHover(cb: (pick: PickResult) => void): void {
    this.hoverCb = cb;
  }

  onSecondary(cb: () => void): void {
    this.secondaryCb = cb;
  }

  cameraYaw(): number {
    return this.rig.viewYaw;
  }

  setCursor(cursor: string): void {
    if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;
  }

  playEffect(effect: VisualEffect): Promise<void> {
    this.scorch(effect);
    return this.effects.play(effect);
  }

  /** A fire area (a burst, a cone, a breath, Fireball) leaves one scorch mark near its middle. */
  private scorch(effect: VisualEffect): void {
    const decals = this.floor?.decals;
    if (!decals) return;
    const fire = effect.kind === 'area' ? effect.element === 'fire' : effect.kind === 'spell' ? effect.element === 'fire' || effect.id === 'fireball' : false;
    const cells = effect.kind === 'area' || effect.kind === 'spell' ? effect.cells : undefined;
    if (!fire || !cells || cells.length < 2) return;
    const mx = cells.reduce((a, c) => a + c.x, 0) / cells.length;
    const my = cells.reduce((a, c) => a + c.y, 0) / cells.length;
    let best = cells[0]!;
    for (const c of cells) if (Math.hypot(c.x - mx, c.y - my) < Math.hypot(best.x - mx, best.y - my)) best = c;
    decals.add('scorch_blast', best);
  }

  /** Leaves a decal on a cell (what a creature that died there leaves). No-op on the low tier or where it does not fit. */
  addDecal(id: DecalId, cell: GridPos, scale?: number): void {
    this.floor?.decals?.add(id, cell, scale);
  }

  /** The "Blood: off" setting: hides the blood decals. */
  setBlood(on: boolean): void {
    this.blood = on;
    this.floor?.decals?.setBlood(on);
  }

  /** Show or update a trap marker (spotted or sprung traps only; the game never shows a hidden one). */
  setTrap(id: string, cell: GridPos, view: TrapView): void {
    this.trapMarkers.set(id, cell, view, this.groundAt(cell.x, cell.y));
  }

  removeTrap(id: string): void {
    this.trapMarkers.remove(id);
  }

  /** Show or update the glint over a noticed, unsearched cache or body (src/game/search.ts). */
  setSearchMark(id: string, cell: GridPos, view: SearchMarkView): void {
    this.searchMarkers.set(id, cell, view, this.groundAt(cell.x, cell.y));
  }

  removeSearchMark(id: string): void {
    this.searchMarkers.remove(id);
  }

  /** Show the locked door over its cells (src/game/lock.ts), or take it away (null: it was opened, or the floor ended). */
  setGate(cells: readonly GridPos[] | null): void {
    if (!cells || !this.plan || !this.fow || !this.floor) {
      this.gate.clear();
      return;
    }
    this.gate.set(cells, this.plan.width, this.fow, this.floor.bake, (x, y) => this.groundAt(x, y));
  }

  /** Show or update a floor hazard (src/core/hazards.ts): a vent, a noticed cracked tile or thin ice, or what a collapse or break left. */
  setHazard(id: string, cell: GridPos, view: HazardView): void {
    this.hazardMarkers.set(id, cell, view, this.groundAt(cell.x, cell.y));
  }

  removeHazard(id: string): void {
    this.hazardMarkers.remove(id);
  }

  /** The vines, web or glyph of a binding spell over its cells; null lets it wither. */
  setSpellGround(id: string, view: SpellGroundView | null, instant = false): void {
    if (view) this.spellGround.set(id, view, (x, y) => this.groundAt(x, y), instant);
    else this.spellGround.remove(id);
  }

  /** A vent erupting, a tile dropping away, ice breaking. Resolves when the main beat lands. */
  hazardEffect(fx: 'ventErupt' | 'collapse' | 'iceBreak', cells: GridPos[], opts: { element?: string } = {}): Promise<void> {
    return this.hazardMarkers.effect(fx, cells, opts, (x, y) => this.groundAt(x, y));
  }

  /** A Death Throe: the creature glows `color` for `seconds`, then fades. */
  pulseEntity(id: string, color: number, seconds: number): void {
    this.entities.pulse(id, color, seconds);
  }

  setAnimationSpeed(speed: AnimationSpeed): void {
    this.animSpeed = speed;
    const k = speed === 'skip' ? 5 : speed === 'fast' ? 2 : 1;
    this.entities.setSpeed(k);
    this.effects.setSpeed(k);
    this.hazardMarkers.setSpeed(k);
    this.spellGround.setSpeed(k);
    this.floatSpeed = k;
  }

  /**
   * Switch tier live. Applies at once: pixel ratio, shadows, light pool, particle caps, chest detail.
   * Applies from the next floor only: the floor's extra geometry (`rich`). Not changeable after start: antialiasing.
   */
  setQuality(level: QualityLevel): void {
    if (level === this.quality) return;
    this.quality = level;
    this.applyQuality();
    this.rebuildProps();
    this.fetchPropModels();
  }

  onFrame(cb: (dtMs: number) => void): void {
    this.frameCb = cb;
  }

  start(): void {
    if (this.running || this.disposed) return;
    this.running = true;
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.offPropModels();
    this.stop();
    this.rig.detach();
    this.resizeObs.disconnect();
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.disposeFloor();
    this.entities.dispose();
    this.floats.dispose();
    this.highlights.dispose();
    this.effects.dispose();
    this.markers.dispose();
    this.trapMarkers.dispose();
    this.searchMarkers.dispose();
    this.gate.dispose();
    this.hazardMarkers.dispose();
    this.spellGround.dispose();
    this.lighting.dispose();
    this.models.dispose();
    this.gl.dispose();
  }

  // ---- debug -------------------------------------------------------------

  stats(): RenderStats {
    const i = this.gl.info;
    return {
      fps: this.fps,
      drawCalls: i.render.calls,
      triangles: i.render.triangles,
      geometries: i.memory.geometries,
      textures: i.memory.textures,
    };
  }

  setView(v: { yaw?: number; pitch?: number; dist?: number }): void {
    this.rig.setView(v, true);
  }

  get overview(): boolean {
    return this.rig.overview;
  }

  setLite(on: boolean): void {
    if (on === this.lite) return;
    this.lite = on;
    // The backdrop turns the camera; the floors that follow get the view the player had.
    if (on) this.liteView = { yaw: this.rig.yaw, pitch: this.rig.pitch, dist: this.rig.dist };
    else if (this.liteView) {
      this.rig.setView(this.liteView, true);
      this.liteView = null;
    }
    this.gl.shadowMap.enabled = this.quality === 'high' && !on;
    this.resize();
  }

  setOverview(on: boolean): void {
    this.rig.setOverview(on);
    this.lighting.setOverview(on);
  }

  project(at: GridPos | string): { x: number; y: number } | null {
    const v = this.tmpV;
    if (typeof at === 'string') {
      if (!this.entities.position(at, v)) return null;
      v.y += 0.9;
    } else {
      v.set(at.x * CELL + CELL / 2, this.groundAt(at.x, at.y), at.y * CELL + CELL / 2);
    }
    const cam = this.rig.camera;
    cam.updateMatrixWorld();
    v.project(cam);
    if (v.z > 1 || v.z < -1) return null;
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  entityInfo(id: string): { yaw: number; targetYaw: number; moving: boolean; cell: GridPos; dead: boolean; baseAnim: string | null } | null {
    const e = this.entities.entities.get(id);
    if (!e) return null;
    const a = e.figure.actions;
    const base = e.baseAction && a ? (Object.keys(a).find((k) => a[k as keyof typeof a] === e.baseAction) ?? null) : null;
    return { yaw: e.yaw, targetYaw: e.targetYaw, moving: e.moving, cell: { x: e.cell.x, y: e.cell.y }, dead: e.dead, baseAnim: base };
  }

  // ---- input -------------------------------------------------------------

  private handleTap(cx: number, cy: number): void {
    if (!this.pickCb) return;
    this.picker.pick(cx, cy, this.pickOut);
    this.pickCb({ cell: this.pickOut.cell, entityId: this.pickOut.entityId });
  }

  private processHover(): void {
    this.hoverPending = false;
    let cell: GridPos | null = null;
    let ent: string | null = null;
    if (this.hoverInside) {
      this.picker.pick(this.hoverX, this.hoverY, this.pickOut);
      cell = this.pickOut.cell;
      ent = this.pickOut.entityId;
    }
    const same =
      ent === this.hoverEntity &&
      ((cell === null && this.hoverCell === null) ||
        (cell !== null && this.hoverCell !== null && cell.x === this.hoverCell.x && cell.y === this.hoverCell.y));
    if (same) return;
    this.hoverCell = cell ? { x: cell.x, y: cell.y } : null;
    this.hoverEntity = ent;
    this.hoverCb?.({ cell: this.hoverCell ? { ...this.hoverCell } : null, entityId: ent });
  }

  // ---- loop --------------------------------------------------------------

  private frame = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    if (this.contextLost) return;
    this.frameCb?.(now - this.lastT);
    const dt = Math.min(0.1, Math.max(0, (now - this.lastT) / 1000));
    this.lastT = now;
    this.time += dt;
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.5) {
      this.fps = this.fpsFrames / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
    timeUniform.value = this.time;
    this.rig.update(dt);
    if (this.rig.overview) disableOcclusion();
    else updateOcclusion(this.rig.focus.x, this.rig.focus.z, this.rig.viewYaw, this.rig.viewDist, this.rig.viewPitch);
    this.lighting.update(dt, this.time, this.rig.focus, this.entities.position('player', this.heroAt) ? this.heroAt : this.rig.focus);
    this.fow?.update(dt);
    setCreatureLookTime(this.time);
    this.entities.update(dt, this.time, this.rig.camera.quaternion);
    this.floats.setView(pxPerUnit(this.cssH, this.rig.camera.fov, this.rig.wantDist), Math.min(this.cssW, this.cssH));
    this.floats.update(dt * this.floatSpeed);
    this.effects.update(dt);
    this.ripples?.update(dt, this.time);
    this.highlights.update(this.time);
    this.markers.update(this.time);
    this.trapMarkers.update(this.time);
    this.searchMarkers.update(this.time);
    this.gate.update(this.time);
    this.hazardMarkers.update(this.time);
    this.spellGround.update(dt, this.time);
    if (this.hoverPending) this.processHover();
    if (this.fightIds) this.keepClear();
    if (this.marks?.active) this.updateMarks();
    this.gl.render(this.scene, this.rig.camera);
  };

  /** The clear box let out a little toward the HUD (into the border kept for the edge arrows): for a fight that does not fit otherwise. */
  private tightBox(b: NdcBox): NdcBox {
    const x = (2 * CAMERA_TUNING.tightFrameSlackPx) / this.cssW;
    const y = (2 * CAMERA_TUNING.tightFrameSlackPx) / this.cssH;
    return { left: b.left - x, right: b.right + x, top: b.top + y, bottom: b.bottom - y };
  }

  /** Who the opening frame of the fight took in (null outside a fight). */
  private fightIds: string[] | null = null;
  /** The clear box of the last frame in a fight, and the player's camera moves then. */
  private lastClear: { box: NdcBox; moves: number } | null = null;

  /**
   * A panel has come up in a fight (a tip, usually) over someone who was in view: slide, or back off a little, so that everyone who was
   * in view still is. A view the player has moved by hand since is left alone, and nothing moves when the panel goes.
   */
  private keepClear(): void {
    const box = this.clearBox(0);
    const rig = this.rig;
    const prev = this.lastClear;
    if (!box || rig.overview) return;
    this.lastClear = { box, moves: rig.userMoves };
    if (!prev || prev.moves !== rig.userMoves || !rig.followSuspended || !boxShrank(prev.box, box)) return;
    const v = this.tmpV;
    const points = [...new Set(['player', ...(this.fightIds ?? []), ...(this.marks?.wanted.map((m) => m.id) ?? [])])].flatMap((id) => (this.entities.position(id, v) ? [{ x: v.x, z: v.z, y: CAMERA_TUNING.figureHeight, spare: id === 'companion' }] : []));
    const maxDist = actionMaxDist(rig.wantDist, Math.min(rig.maxDist, rig.wantDist * CAMERA_TUNING.keepClearZoomFactor), Math.min(this.cssW, this.cssH));
    const view = { x: rig.target.x, z: rig.target.z, dist: rig.wantDist, maxDist, yaw: rig.yaw, pitch: rig.pitch, fov: rig.camera.fov, aspect: rig.camera.aspect };
    const plan = planKeepClear(points, this.tightBox(prev.box), box, view, this.tightBox(box));
    if (!plan) return;
    if (!this.preFrame) this.preFrame = { dist: rig.wantDist, moves: rig.userMoves };
    this.followId = null;
    rig.frameTo(plan.x, plan.z, plan.dist, this.cutCamera);
  }

  private updateMarks(): void {
    const m = this.marks;
    if (!m) return;
    this.rig.camera.updateMatrixWorld();
    const out = this.markProj;
    out.length = 0;
    const p = { x: 0, y: 0 };
    for (const w of m.wanted) if (this.screenOf(w.id, p)) out.push({ id: w.id, x: p.x, y: p.y });
    m.update(out, this.cssW, this.cssH);
  }

  private onVisibility = (): void => {
    if (document.hidden) {
      cancelAnimationFrame(this.raf);
    } else if (this.running) {
      this.lastT = performance.now();
      cancelAnimationFrame(this.raf);
      this.raf = requestAnimationFrame(this.frame);
    }
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
  };

  private onContextRestored = (): void => {
    this.contextLost = false;
    this.resize();
  };
}

export function createRenderer(canvas: HTMLCanvasElement, opts: RendererOptions = {}): RendererWithDebug {
  return new RendererImpl(canvas, opts);
}

export type { QualityLevel };

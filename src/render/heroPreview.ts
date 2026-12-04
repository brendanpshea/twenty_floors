import { AmbientLight, Color, DirectionalLight, Group, HemisphereLight, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type { VisualSpec } from '../core/types';
import { ModelCache } from './modelCache';
import type { ModelLook } from './modelCache';
import { createStandIn, standInKind } from './standins';
import type { Figure } from './standins';
import { setCreatureLookTime, setCreatureLookViewport } from './creatureLook';
import type { BodyAnimState } from './procBodies';

/**
 * A tiny standalone 3D view of one or more heroes (creation screen, dev contact sheet): its own renderer,
 * a neutral light rig, a slow turntable. Cheap: one draw per figure, and the loop stops when `dispose` is called.
 */
export class HeroPreview {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(28, 1, 0.1, 50);
  private models = new ModelCache('assets/manifest.json');
  private rig = new Group();
  private figures: Figure[] = [];
  private token = 0;
  private raf = 0;
  private last = 0;
  private spin = 0;
  private count = 1;
  private sized = '';
  private animState: BodyAnimState = { time: 0, dt: 0, moving: false, anim: null, u: 0, hp: 1, dead: false, deathU: 0, flash: 0 };

  constructor(
    readonly canvas: HTMLCanvasElement,
    private opts: { turntable?: boolean; spacing?: number; minDist?: number; yaw?: number; elev?: number; lookY?: number } = {},
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setClearColor(new Color(0x000000), 0);
    this.scene.add(new HemisphereLight(0xdfe6ff, 0x4a3f36, 1.5), new AmbientLight(0xffffff, 0.5));
    const key = new DirectionalLight(0xfff0d8, 2.4);
    key.position.set(3, 6, 5);
    this.scene.add(key, this.rig);
    this.frame();
  }

  /** Show these looks side by side (a creation screen passes one). Replaces what was shown. */
  async show(visuals: VisualSpec[], looks?: (ModelLook | undefined)[]): Promise<void> {
    const token = ++this.token;
    // Procedural bodies (oozes, elementals, swarms) are built in code, not loaded.
    const made = await Promise.all(visuals.map((v, i) => (standInKind(v.model) === 'proc' ? Promise.resolve(createStandIn(v.model, v.tint, 'enemy')) : this.models.create(v.model, v.tint, looks?.[i] ? { ...v, look: looks[i] } : v))));
    if (token !== this.token) {
      for (const f of made) f?.dispose();
      return;
    }
    this.clear();
    const spacing = this.opts.spacing ?? 1.8;
    made.forEach((fig, i) => {
      if (!fig) return;
      const v = visuals[i]!;
      const vary = looks?.[i]?.variation;
      const s = (v.scale ?? 1) * (vary?.scale ?? 1);
      const w = s * (v.widthScale ?? 1) * (vary?.width ?? 1);
      const holder = new Group();
      fig.root.scale.set(w, s, w);
      holder.add(fig.root);
      holder.position.x = (i - (visuals.length - 1) / 2) * spacing;
      this.rig.add(holder);
      this.figures.push(fig);
      const idle = fig.actions?.idle;
      idle?.play();
      if (idle && fig.loopPhase !== undefined) idle.time = fig.loopPhase * idle.getClip().duration;
    });
    this.count = visuals.length;
    this.rig.rotation.y = 0;
    this.spin = 0;
  }

  private clear(): void {
    for (const f of this.figures) {
      this.rig.remove(f.root.parent ?? f.root);
      f.dispose();
    }
    this.figures = [];
  }

  private frame = (): void => {
    this.raf = requestAnimationFrame(this.frame);
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, now - (this.last || now));
    this.last = now;
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    if (this.sized !== `${w}x${h}`) {
      this.sized = `${w}x${h}`;
      this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      setCreatureLookViewport(w, h);
    }
    setCreatureLookTime(now);
    // Fit the lineup: distance from the width of the row and the height of a hero.
    const rowW = (this.count - 1) * (this.opts.spacing ?? 1.8) + 1.8;
    const dist = Math.max(this.opts.minDist ?? 5.2, (rowW / 2 / Math.tan((this.camera.fov * Math.PI) / 360) / this.camera.aspect) * 1.0);
    const ly = this.opts.lookY ?? 0.95;
    this.camera.position.set(0, ly + 0.2 + dist * (this.opts.elev ?? 0.18), dist);
    this.camera.lookAt(0, ly, 0);
    if (this.opts.turntable) {
      this.spin += dt * 0.6;
      for (const holder of this.rig.children) holder.rotation.y = Math.sin(this.spin) * 0.6;
    } else for (const holder of this.rig.children) holder.rotation.y = this.opts.yaw ?? 0.35;
    for (const f of this.figures) {
      f.mixer?.update(dt);
      if (f.animate) {
        const st = this.animState;
        st.time = now;
        st.dt = dt;
        f.animate(st);
      }
    }
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.token++;
    this.clear();
    this.models.dispose();
    this.renderer.dispose();
  }
}

import { AdditiveBlending, BoxGeometry, BufferGeometry as BufGeo, Float32BufferAttribute, CircleGeometry, ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshPhongMaterial, PlaneGeometry, RingGeometry, Shape, ShapeGeometry, SphereGeometry } from 'three';
import type { BufferGeometry, Material, Object3D } from 'three';
import type { GridPos, HazardView } from '../core/types';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildPoolContour, contourRibbon, poolSpots } from './pool';
import { CELL, hash2 } from './util';

/**
 * Floor hazards (src/core/hazards.ts) as the player sees them: vents (an iron grate that puffs, glows and fumes the round before it erupts),
 * cracked flagstones and thin ice the hero has noticed (hidden ones are not drawn at all), and what is left after a tile has
 * collapsed (a dark pit) or the ice has broken (open water). One-shot effects: an eruption, a tile dropping away, ice breaking.
 */

interface Puff {
  mesh: Mesh;
  phase: number;
}

interface Item {
  group: Group;
  view: HazardView;
  puffs: Puff[];
  glow: MeshBasicMaterial[];
  ripple: Mesh[];
  disposables: { dispose(): void }[];
}

/** A patch of touching cells drawn as one pool (green slime, the open water of broken ice): one body, one highlight, one rim, one set of bubbles. */
interface Pool {
  kind: 'slime' | 'water';
  seed: number;
  cells: Map<string, { cell: GridPos; ground: number }>;
  group: Group | null;
  glow: MeshBasicMaterial[];
  ripple: Mesh[];
  disposables: { dispose(): void }[];
}

interface Fx {
  t: number;
  dur: number;
  tick(u: number, dt: number): void;
  end(): void;
}

const FIRE = 0xff7a30;
const BRIMSTONE = 0xffd23a;
const FROST = 0x9fdcff;

/** The tint of each damage type of the dragon's lair effects. */
const ELEMENT_TINT: Record<string, number> = { fire: FIRE, cold: FROST, lightning: 0x5f98ff, poison: 0x7ad04a, acid: 0xb4e03a, bludgeoning: 0xb8ac98, necrotic: 0xa070e0, psychic: 0xe070c0, thunder: 0xc8c8d8, force: 0xd0a0ff, radiant: 0xffe890, piercing: 0xd8e8f0 };

/** The tint of a vent's breath. */
function breath(view: HazardView): number {
  return view.element === 'cold' ? FROST : view.label?.startsWith('brimstone') ? BRIMSTONE : FIRE;
}

export class HazardMarkers {
  readonly group = new Group();
  private items = new Map<string, Item>();
  private pools = new Map<string, Pool>();
  private poolOf = new Map<string, string>();
  private fx: Fx[] = [];
  private last = 0;
  private speed = 1;

  setSpeed(k: number): void {
    this.speed = k;
  }

  /** The pool a hazard belongs to, when its view names a patch of the same kind (slime; broken ice). */
  private poolKey(view: HazardView): { key: string; kind: Pool['kind'] } | null {
    if (view.patch === undefined) return null;
    if (view.kind === 'slime') return { key: `slime:${view.patch}`, kind: 'slime' };
    if (view.kind === 'thinIce' && view.gone) return { key: `water:${view.patch}`, kind: 'water' };
    return null;
  }

  private setPooled(id: string, cell: GridPos, ground: number, key: string, kind: Pool['kind'], patch: number): void {
    let pool = this.pools.get(key);
    if (!pool) {
      pool = { kind, seed: patch * 101 + (kind === 'slime' ? 7 : 13), cells: new Map(), group: null, glow: [], ripple: [], disposables: [] };
      this.pools.set(key, pool);
    }
    pool.cells.set(id, { cell, ground });
    this.poolOf.set(id, key);
    this.buildPool(pool);
  }

  private disposePool(pool: Pool): void {
    if (pool.group) this.group.remove(pool.group);
    for (const d of pool.disposables) d.dispose();
    pool.group = null;
    pool.glow = [];
    pool.ripple = [];
    pool.disposables = [];
  }

  /** (Re)build a pool from the cells it has now: the outline is one organic contour round all of them (src/render/pool.ts). */
  private buildPool(pool: Pool): void {
    this.disposePool(pool);
    const cells = [...pool.cells.values()];
    const pts = cells.map((c) => c.cell);
    const contour = buildPoolContour(pts, pool.seed);
    if (contour.length < 3) return;
    const g = new Group();
    g.position.y = cells.reduce((a, c) => a + c.ground, 0) / cells.length + 0.03;
    const keep = <T extends BufferGeometry | Material>(o: T): T => {
      pool.disposables.push(o);
      return o;
    };
    const flat = (loop: { x: number; y: number }[]): BufferGeometry => {
      const sh = new Shape();
      loop.forEach((p, i) => (i === 0 ? sh.moveTo(p.x * CELL, -p.y * CELL) : sh.lineTo(p.x * CELL, -p.y * CELL)));
      sh.closePath();
      return new ShapeGeometry(sh).rotateX(-Math.PI / 2);
    };
    const mesh = (geo: BufferGeometry, mat: Material, y: number): Mesh => {
      const m = new Mesh(keep(geo), keep(mat));
      m.position.y = y;
      m.renderOrder = 2;
      g.add(m);
      return m;
    };
    const decal = (color: number, opacity: number, blend = false): MeshBasicMaterial =>
      new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...(blend ? { blending: AdditiveBlending } : {}) });
    const ribbon = (width: number): BufferGeometry => {
      const r = contourRibbon(contour, width);
      const geo = new BufGeo();
      geo.setAttribute('position', new Float32BufferAttribute(r.points.flatMap((p) => [p.x * CELL, 0, p.y * CELL]), 3));
      geo.setIndex(r.index);
      return geo;
    };
    const spots = poolSpots(pts, pool.seed, Math.min(10, 2 + pts.length * 2));
    if (pool.kind === 'slime') {
      // A bright, glossy, wet pool (the opposite of the dull dried stains): a body, a raised highlight, a glowing rim and a few bubbles.
      mesh(flat(contour), new MeshPhongMaterial({ color: 0x4fe01c, emissive: 0x145a06, specular: 0xe8ffd0, shininess: 120, side: DoubleSide, transparent: true, opacity: 0.93, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 0);
      const inner = buildPoolContour(pts, pool.seed, { inset: 0.2 });
      if (inner.length >= 3) mesh(flat(inner), new MeshPhongMaterial({ color: 0x8cff3c, emissive: 0x1f7a0a, specular: 0xffffff, shininess: 160, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 0.015);
      const rim = decal(0xc8ff4a, 0.5, true);
      mesh(ribbon(0.08), rim, 0.025);
      pool.glow.push(rim);
      const bubbles = spots.map((s, i) => {
        const b = new SphereGeometry(0.09 + hash2(pool.seed, i, 22) * 0.07, 8, 6);
        b.scale(1, 0.6, 1);
        b.translate(s.x * CELL, 0.03, s.y * CELL);
        return b;
      });
      if (bubbles.length > 0) {
        const merged = mergeGeometries(bubbles, false);
        for (const b of bubbles) b.dispose();
        if (merged) mesh(merged, new MeshPhongMaterial({ color: 0xb8ff70, specular: 0xffffff, shininess: 200 }), 0.03);
      }
    } else {
      // Open, freezing water with ripples.
      mesh(flat(contour), decal(0x0a2a48, 0.92), -0.01);
      const rim = decal(0xbfe8ff, 0.4, true);
      mesh(ribbon(0.06), rim, 0.02);
      pool.glow.push(rim);
      spots.slice(0, 3).forEach((s, i) => {
        const r = mesh(new RingGeometry(0.4, 0.46, 20).rotateX(-Math.PI / 2), decal(0xbfe8ff, 0.5), 0.02);
        r.position.x = s.x * CELL;
        r.position.z = s.y * CELL;
        r.userData['phase'] = i / 3;
        pool.ripple.push(r);
      });
    }
    pool.group = g;
    this.group.add(g);
  }

  set(id: string, cell: GridPos, view: HazardView, ground: number): void {
    this.remove(id);
    const pk = this.poolKey(view);
    if (pk) {
      this.setPooled(id, cell, ground, pk.key, pk.kind, view.patch as number);
      return;
    }
    const g = new Group();
    g.position.set(cell.x * CELL + CELL / 2, ground + 0.03, cell.y * CELL + CELL / 2);
    const disposables: { dispose(): void }[] = [];
    const keep = <T extends BufferGeometry | Material>(o: T): T => {
      disposables.push(o);
      return o;
    };
    const add = (geo: BufferGeometry, mat: Material, y = 0): Mesh => {
      const m = new Mesh(keep(geo), keep(mat));
      m.position.y = y;
      m.renderOrder = 2;
      g.add(m);
      return m;
    };
    const decal = (color: number, opacity: number, blend = false): MeshBasicMaterial =>
      new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...(blend ? { blending: AdditiveBlending } : {}) });
    const puffs: Puff[] = [];
    const glow: MeshBasicMaterial[] = [];
    const ripple: Mesh[] = [];
    const seed = cell.x * 31 + cell.y * 17;

    if (view.kind === 'vent') {
      const tint = breath(view);
      // The grate: an iron ring round a black throat with a few cross bars.
      add(new RingGeometry(0.42, 0.78, 20).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0x3a3430, side: DoubleSide }), 0.01);
      add(new CircleGeometry(0.42, 16).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0x0b0908, side: DoubleSide }), 0.012);
      for (let i = 0; i < 3; i++) {
        const bar = add(new BoxGeometry(0.9, 0.05, 0.07), new MeshLambertMaterial({ color: 0x4a423a }), 0.05);
        bar.rotation.y = (i * Math.PI) / 3;
      }
      if (view.primed) {
        // The warning: the blast zone tinted, a hot glow in the throat.
        const zone = decal(tint, 0.16);
        add(new PlaneGeometry(CELL * 3 - 0.1, CELL * 3 - 0.1).rotateX(-Math.PI / 2), zone, 0.005);
        glow.push(zone);
        const core = decal(tint, 0.85, true);
        add(new CircleGeometry(0.5, 16).rotateX(-Math.PI / 2), core, 0.02);
        glow.push(core);
        const rim = decal(tint, 0.6, true);
        add(new RingGeometry(0.78, 1.0, 24).rotateX(-Math.PI / 2), rim, 0.02);
        glow.push(rim);
      }
      const n = view.primed ? 7 : 4;
      for (let i = 0; i < n; i++) {
        const mat = new MeshBasicMaterial({ color: view.primed ? tint : view.element === 'cold' ? 0xdcefff : 0xb8b0a8, transparent: true, opacity: 0, depthWrite: false });
        const m = add(new SphereGeometry(0.2, 6, 5), mat, 0.1);
        puffs.push({ mesh: m, phase: (i / n + hash2(seed, i, 3) * 0.2) % 1 });
      }
    } else if (view.kind === 'mark') {
      // The dragon's lair (src/core/lair.ts): a strike announced for the next round, or a zone that lingers (fog, an acid pool).
      const tint = ELEMENT_TINT[view.element ?? 'fire'] ?? FIRE;
      const zone = view.markKind === 'zone';
      const base = decal(tint, zone ? (view.primed ? 0.16 : 0.34) : 0.3);
      add(new PlaneGeometry(CELL * 0.96, CELL * 0.96).rotateX(-Math.PI / 2), base, 0.012);
      glow.push(base);
      const edge = decal(tint, 0.85, true);
      add(new RingGeometry(0.84, 0.98, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2), edge, 0.03);
      glow.push(edge);
      if (!zone) {
        // A strike: a bright core and a cross, so it reads as "this cell, next round".
        const core = decal(tint, 0.7, true);
        add(new CircleGeometry(0.3, 14).rotateX(-Math.PI / 2), core, 0.035);
        glow.push(core);
      } else if (!view.primed) {
        // A zone that is hurting now: rolling puffs of fog or the bubbles of the pool.
        const acid = view.element === 'acid';
        for (let i = 0; i < 4; i++) {
          const mat = new MeshBasicMaterial({ color: tint, transparent: true, opacity: 0, depthWrite: false });
          const m = add(new SphereGeometry(acid ? 0.14 : 0.32, 7, 5), mat, 0.1);
          m.position.x = (hash2(seed, i, 41) - 0.5) * 1.1;
          m.position.z = (hash2(seed, i, 42) - 0.5) * 1.1;
          puffs.push({ mesh: m, phase: (i / 4 + hash2(seed, i, 43) * 0.2) % 1 });
        }
      }
    } else if (view.kind === 'crack') {
      if (view.gone) {
        // A pit where the tile was: black, with a ragged edge.
        const shape = new Shape();
        const n = 14;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          const r = 0.78 + hash2(cell.x * 7 + i, cell.y * 5, 11) * 0.24;
          const x = Math.cos(a) * r;
          const y = Math.sin(a) * r;
          if (i === 0) shape.moveTo(x, y);
          else shape.lineTo(x, y);
        }
        shape.closePath();
        add(new ShapeGeometry(shape).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0x040302, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 0.04);
        add(new ShapeGeometry(shape).rotateX(-Math.PI / 2).scale(0.55, 1, 0.55), new MeshBasicMaterial({ color: 0x000000, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 0.05);
      } else {
        // A cracked flagstone: a pale plate with dark fissures.
        add(new BoxGeometry(CELL * 0.9, 0.05, CELL * 0.9), new MeshLambertMaterial({ color: 0x8c8068 }), 0.01);
        const dark = new MeshBasicMaterial({ color: 0x0c0907 });
        for (let i = 0; i < 6; i++) {
          const len = 0.5 + hash2(seed, i, 5) * 0.8;
          const b = add(new BoxGeometry(len, 0.02, 0.06), dark, 0.05);
          b.position.x = (hash2(seed, i, 6) - 0.5) * 1.0;
          b.position.z = (hash2(seed, i, 7) - 0.5) * 1.0;
          b.rotation.y = hash2(seed, i, 8) * Math.PI;
        }
        const warn = decal(0xffd070, 0.35);
        add(new RingGeometry(0.88, 0.98, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2), warn, 0.07);
        glow.push(warn);
      }
    } else if (view.gone) {
      // Broken ice: open, freezing water with a ripple.
      add(new PlaneGeometry(CELL * 0.98, CELL * 0.98).rotateX(-Math.PI / 2), decal(0x0a2a48, 0.92), 0.02);
      for (let i = 0; i < 2; i++) {
        const r = add(new RingGeometry(0.4, 0.46, 20).rotateX(-Math.PI / 2), decal(0xbfe8ff, 0.5), 0.05);
        r.userData['phase'] = i / 2;
        ripple.push(r);
      }
    } else {
      // Thin ice that has been noticed: pale and glassy, with fine cracks and a cold shine.
      add(new BoxGeometry(CELL * 0.96, 0.04, CELL * 0.96), new MeshBasicMaterial({ color: 0xdff4ff, transparent: true, opacity: 0.55, depthWrite: false }), 0.02);
      const line = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
      for (let i = 0; i < 5; i++) {
        const len = 0.5 + hash2(seed, i, 15) * 0.9;
        const b = add(new BoxGeometry(len, 0.01, 0.035), line, 0.05);
        b.position.x = (hash2(seed, i, 16) - 0.5) * 1.1;
        b.position.z = (hash2(seed, i, 17) - 0.5) * 1.1;
        b.rotation.y = hash2(seed, i, 18) * Math.PI;
      }
      const warn = decal(0x7fd0ff, 0.4);
      add(new RingGeometry(0.88, 0.98, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2), warn, 0.07);
      glow.push(warn);
    }
    this.group.add(g);
    this.items.set(id, { group: g, view, puffs, glow, ripple, disposables });
  }

  remove(id: string): void {
    const pk = this.poolOf.get(id);
    if (pk !== undefined) {
      this.poolOf.delete(id);
      const pool = this.pools.get(pk);
      if (pool) {
        pool.cells.delete(id);
        if (pool.cells.size === 0) {
          this.disposePool(pool);
          this.pools.delete(pk);
        } else this.buildPool(pool);
      }
      return;
    }
    const it = this.items.get(id);
    if (!it) return;
    this.group.remove(it.group);
    for (const d of it.disposables) d.dispose();
    this.items.delete(id);
  }

  clear(): void {
    for (const id of [...this.items.keys()]) this.remove(id);
    for (const pool of this.pools.values()) this.disposePool(pool);
    this.pools.clear();
    this.poolOf.clear();
    for (const f of this.fx) f.end();
    this.fx = [];
  }

  /** One-shot effects; resolves when the main beat lands (the effect keeps playing after that). */
  effect(kind: 'ventErupt' | 'collapse' | 'iceBreak', cells: GridPos[], opts: { element?: string } = {}, groundAt: (x: number, y: number) => number = () => 0): Promise<void> {
    const first = cells[0];
    if (!first) return Promise.resolve();
    // An eruption covers a zone: its centre is the middle of the list; the other effects are on one cell.
    const c = kind === 'ventErupt' ? (cells[Math.floor(cells.length / 2)] as GridPos) : first;
    const root = new Group();
    root.position.set(c.x * CELL + CELL / 2, groundAt(c.x, c.y) + 0.05, c.y * CELL + CELL / 2);
    this.group.add(root);
    const owned: { dispose(): void }[] = [];
    const mat = (color: number, opacity = 1, blend = false): MeshBasicMaterial => {
      const m = new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, ...(blend ? { blending: AdditiveBlending } : {}) });
      owned.push(m);
      return m;
    };
    const mesh = (geo: BufferGeometry, m: Material, parent: Object3D = root): Mesh => {
      owned.push(geo);
      const o = new Mesh(geo, m);
      o.renderOrder = 3;
      parent.add(o);
      return o;
    };
    const bits: { m: Mesh; vx: number; vy: number; vz: number; spin: number }[] = [];
    const spray = (n: number, color: number, size: number, up: number, spread: number, blend = false): void => {
      for (let i = 0; i < n; i++) {
        const a = hash2(c.x + i, c.y, 21) * Math.PI * 2;
        const s = (0.4 + hash2(c.x, c.y + i, 22)) * spread;
        const m = mesh(new BoxGeometry(size, size, size), mat(color, 0.95, blend));
        m.position.set(Math.cos(a) * 0.3, 0.1, Math.sin(a) * 0.3);
        bits.push({ m, vx: Math.cos(a) * s, vy: up * (0.5 + hash2(c.x + i, c.y, 23)), vz: Math.sin(a) * s, spin: hash2(c.x, c.y, i) * 6 });
      }
    };
    let tick: (u: number, dt: number) => void;
    let dur = 1;
    let beat = 0.3;
    if (kind === 'ventErupt') {
      const tint = ELEMENT_TINT[opts.element ?? 'fire'] ?? FIRE;
      const flash = mat(tint, 0.8, true);
      mesh(new PlaneGeometry(CELL * 3 - 0.1, CELL * 3 - 0.1).rotateX(-Math.PI / 2), flash).position.y = 0.02;
      const col = mat(tint, 0.9, true);
      const column = mesh(new CylinderGeometry(0.55, 0.85, 1, 12, 1, true), col);
      const core = mat(opts.element === 'cold' ? 0xffffff : 0xfff0b0, 0.9, true);
      const inner = mesh(new ConeGeometry(0.45, 1, 10, 1, true), core);
      spray(14, tint, 0.16, 5, 3.2, true);
      dur = 1.1;
      beat = 0.2;
      tick = (u, dt) => {
        const rise = Math.min(1, u / 0.25);
        const h = 0.2 + 3.6 * rise;
        column.scale.set(1 + u * 0.6, h, 1 + u * 0.6);
        column.position.y = h / 2;
        inner.scale.set(1, h * 0.8, 1);
        inner.position.y = h * 0.4;
        const fade = u < 0.35 ? 1 : Math.max(0, 1 - (u - 0.35) / 0.65);
        col.opacity = 0.85 * fade;
        core.opacity = 0.9 * fade;
        flash.opacity = 0.7 * Math.max(0, 1 - u * 2.2);
        for (const b of bits) {
          b.vy -= 9 * dt;
          b.m.position.x += b.vx * dt;
          b.m.position.y += b.vy * dt;
          b.m.position.z += b.vz * dt;
          b.m.rotation.x += b.spin * dt;
          (b.m.material as MeshBasicMaterial).opacity = Math.max(0, 1 - u * 1.1);
        }
      };
    } else if (kind === 'collapse') {
      // The flagstone shudders, then drops away in a cloud of dust and chips.
      const tile = mesh(new BoxGeometry(CELL * 0.92, 0.18, CELL * 0.92), new MeshLambertMaterial({ color: 0x8c8068 }));
      owned.push(tile.material as Material);
      tile.position.y = 0.02;
      const dust = mat(0xb8ac98, 0);
      const cloud = mesh(new SphereGeometry(0.9, 8, 6), dust);
      cloud.position.y = 0.2;
      spray(10, 0x6e6454, 0.14, 2.5, 1.8);
      dur = 1.0;
      beat = 0.35;
      tick = (u, dt) => {
        if (u < 0.3) {
          tile.position.x = Math.sin(u * 90) * 0.04;
          tile.position.z = Math.cos(u * 70) * 0.04;
        } else {
          const f = u - 0.3;
          tile.position.y = 0.02 - f * f * 14;
          tile.rotation.x = f * 1.6;
          tile.rotation.z = f * 0.9;
        }
        cloud.scale.setScalar(0.4 + u * 1.3);
        cloud.position.y = 0.2 + u * 0.9;
        dust.opacity = u < 0.15 ? 0 : 0.75 * (1 - u);
        for (const b of bits) {
          if (u < 0.3) continue;
          b.vy -= 9 * dt;
          b.m.position.x += b.vx * dt;
          b.m.position.y += b.vy * dt;
          b.m.position.z += b.vz * dt;
          (b.m.material as MeshBasicMaterial).opacity = Math.max(0, 1 - u * 1.2);
        }
        for (const b of bits) b.m.visible = true;
      };
      for (const b of bits) b.m.visible = false;
    } else {
      // Ice: shards tip into the water, a splash ring spreads, droplets fly.
      const shards: Mesh[] = [];
      for (let i = 0; i < 4; i++) {
        const s = mesh(new BoxGeometry(0.9, 0.06, 0.9), mat(0xdff4ff, 0.8));
        s.position.set((i % 2 ? 0.45 : -0.45), 0.04, (i < 2 ? 0.45 : -0.45));
        shards.push(s);
      }
      const ring = mat(0xffffff, 0.8);
      const splash = mesh(new RingGeometry(0.5, 0.72, 24).rotateX(-Math.PI / 2), ring);
      spray(14, 0xffffff, 0.16, 4.2, 1.3);
      dur = 1.1;
      beat = 0.25;
      tick = (u, dt) => {
        shards.forEach((s, i) => {
          s.position.y = 0.04 - Math.max(0, u - 0.1) * 1.6;
          s.rotation.x = (i % 2 ? 1 : -1) * u * 0.9;
          s.rotation.z = (i < 2 ? 1 : -1) * u * 0.9;
          (s.material as MeshBasicMaterial).opacity = 0.8 * Math.max(0, 1 - u * 1.1);
        });
        splash.scale.setScalar(1 + u * 3);
        ring.opacity = 0.8 * (1 - u);
        for (const b of bits) {
          b.vy -= 11 * dt;
          b.m.position.x += b.vx * dt;
          b.m.position.y += b.vy * dt;
          b.m.position.z += b.vz * dt;
          (b.m.material as MeshBasicMaterial).opacity = Math.max(0, 1 - u * 1.2);
        }
      };
    }
    return new Promise<void>((resolve) => {
      let landed = false;
      const f: Fx = {
        t: 0,
        dur,
        tick: (u, dt) => {
          tick(u, dt);
          if (!landed && u >= beat / dur) {
            landed = true;
            resolve();
          }
        },
        end: () => {
          this.group.remove(root);
          for (const d of owned) d.dispose();
          resolve();
        },
      };
      this.fx.push(f);
    });
  }

  update(time: number): void {
    const dt = Math.min(0.1, Math.max(0, time - this.last));
    this.last = time;
    for (const it of this.items.values()) {
      const hot = it.view.primed === true;
      for (const p of it.puffs) {
        const u = (time * (hot ? 0.9 : 0.4) + p.phase) % 1;
        const m = p.mesh;
        m.position.y = 0.1 + u * (hot ? 2.2 : 1.4);
        m.position.x = Math.sin(u * 5 + p.phase * 9) * 0.15;
        m.scale.setScalar(0.5 + u * (hot ? 1.8 : 1.2));
        (m.material as MeshBasicMaterial).opacity = (hot ? 0.55 : 0.28) * Math.sin(u * Math.PI);
      }
      if (hot) for (const [i, g] of it.glow.entries()) g.opacity = (i === 0 ? 0.2 : 0.8) * (0.7 + 0.3 * Math.sin(time * 9));
      else for (const g of it.glow) g.opacity = 0.3 + 0.12 * Math.sin(time * 2.4);
      for (const r of it.ripple) {
        const u = (time * 0.5 + (r.userData['phase'] as number)) % 1;
        r.scale.setScalar(0.6 + u * 1.8);
        (r.material as MeshBasicMaterial).opacity = 0.5 * (1 - u);
      }
    }
    for (const pool of this.pools.values()) {
      for (const gm of pool.glow) gm.opacity = 0.3 + 0.12 * Math.sin(time * 2.4);
      for (const r of pool.ripple) {
        const u = (time * 0.5 + (r.userData['phase'] as number)) % 1;
        r.scale.setScalar(0.6 + u * 1.8);
        (r.material as MeshBasicMaterial).opacity = 0.5 * (1 - u);
      }
    }
    if (this.fx.length > 0) {
      const k = this.speed;
      for (const f of [...this.fx]) {
        f.t += dt * k;
        const u = Math.min(1, f.t / f.dur);
        f.tick(u, dt * k);
        if (u >= 1) {
          f.end();
          this.fx.splice(this.fx.indexOf(f), 1);
        }
      }
    }
  }

  dispose(): void {
    this.clear();
  }
}

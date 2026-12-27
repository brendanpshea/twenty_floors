import { BoxGeometry, CircleGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, RingGeometry } from 'three';
import type { BufferGeometry, Material } from 'three';
import type { DamageType, GridPos, TrapView } from '../core/types';
import { GeoBuilder } from './gb';
import { CELL } from './util';

/** The tint of a trap's rune by damage type: fire orange, frost blue, lightning yellow, acid green, necrotic violet, poison green. */
const TINT: Partial<Record<DamageType, number>> = {
  fire: 0xff7a30,
  cold: 0x7fd0ff,
  lightning: 0xffe650,
  acid: 0x9be84a,
  necrotic: 0xa070e0,
  poison: 0x7fe070,
};
const NEUTRAL = 0xe8c070;

interface Item {
  group: Group;
  pulse: MeshBasicMaterial | null;
  base: number;
  disposables: { dispose(): void }[];
}

/** The magic glyphs keep a colour of their own, whatever they do: dread violet, maze blue, soul rose. */
const GLYPH_TINT: Partial<Record<TrapView['kind'], number>> = { dreadGlyph: 0xb67aff, mazeGlyph: 0x5ec8ff, soulGlyph: 0xff6ca8 };

/**
 * Markers for spotted traps (and sprung ones): a faint rune ring on the floor cell, tinted by the trap's damage type, with a
 * small low-poly icon (a lid, a tripwire between two posts, a pressure plate). A sprung trap shows its open pit or a scorch.
 * Hidden traps are not drawn at all.
 */
export class TrapMarkers {
  readonly group = new Group();
  private items = new Map<string, Item>();

  set(id: string, cell: GridPos, view: TrapView, ground: number): void {
    this.remove(id);
    const g = new Group();
    g.position.set(cell.x * CELL + CELL / 2, ground + 0.03, cell.y * CELL + CELL / 2);
    const disposables: { dispose(): void }[] = [];
    const tint = GLYPH_TINT[view.kind] ?? TINT[view.damageType] ?? NEUTRAL;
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
    const decal = (color: number, opacity: number): MeshBasicMaterial =>
      new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

    const pit = view.kind === 'hiddenPit' || view.kind === 'spikedPit';
    const wire = view.kind === 'collapsingRoof' || view.kind === 'fallingNet';
    let pulse: MeshBasicMaterial | null = null;
    const base = view.sprung ? 0.3 : 0.55;

    if (!view.sprung) {
      // The rune: a ring and a cross, in the trap's tint.
      pulse = decal(tint, base);
      add(new RingGeometry(0.62, 0.78, 24).rotateX(-Math.PI / 2), pulse);
      const arm = decal(tint, base * 0.9);
      const barA = new BoxGeometry(0.9, 0.01, 0.07);
      const barB = new BoxGeometry(0.07, 0.01, 0.9);
      const a = add(barA, arm, 0.005);
      a.rotation.y = Math.PI / 4;
      const b = add(barB, arm, 0.005);
      b.rotation.y = Math.PI / 4;
    } else {
      // Sprung: a scorch mark, or the dark open pit.
      add(new CircleGeometry(pit ? 0.78 : 0.7, 16).rotateX(-Math.PI / 2), decal(pit ? 0x050403 : 0x1a1512, pit ? 0.95 : 0.55));
      pulse = null;
    }

    // The icon.
    const gb = new GeoBuilder();
    if (pit) {
      if (view.sprung) {
        gb.box(1.5, 0.08, 0.14, 0x4a3a28, { z: 0.78 });
        gb.box(1.5, 0.08, 0.14, 0x4a3a28, { z: -0.78 });
        gb.box(0.14, 0.08, 1.5, 0x4a3a28, { x: 0.78 });
        gb.box(0.14, 0.08, 1.5, 0x4a3a28, { x: -0.78 });
        // A hinged lid hanging open at one edge.
        gb.box(1.3, 0.06, 0.12, 0x6b5238, { y: 0.35, z: -0.85, rx: 1.1 });
      } else {
        // The lid: two planks with a seam.
        gb.box(1.35, 0.05, 0.62, 0x6b5238, { y: 0.05, z: 0.34 });
        gb.box(1.35, 0.05, 0.62, 0x5e4830, { y: 0.05, z: -0.34 });
      }
      if (view.kind === 'spikedPit' && view.sprung) for (const [x, z] of [[-0.3, -0.2], [0.25, 0.1], [0, 0.35], [-0.2, 0.3]] as const) gb.cone(0.08, 0.4, 4, 0xb8b8c0, { x, z, y: 0.05 });
    } else if (wire) {
      gb.cyl(0.07, 0.09, 0.55, 5, 0x6b5238, { x: -0.85, y: 0.28 });
      gb.cyl(0.07, 0.09, 0.55, 5, 0x6b5238, { x: 0.85, y: 0.28 });
      if (!view.sprung) gb.box(1.7, 0.025, 0.025, tint, { y: 0.14 });
      else gb.box(0.8, 0.025, 0.025, tint, { y: 0.05, x: 0.3, z: 0.2, ry: 0.5 });
      if (view.kind === 'collapsingRoof' && view.sprung) for (const [x, z, s] of [[-0.3, -0.2, 0.3], [0.3, 0.25, 0.25], [0.1, -0.4, 0.2]] as const) gb.box(s, s * 0.7, s, 0x6a625a, { x, z, y: s * 0.35, ry: x * 3 });
      if (view.kind === 'fallingNet' && view.sprung) gb.box(1.5, 0.04, 1.5, 0x8a7a58, { y: 0.05 });
    } else if (view.kind === 'dreadGlyph' || view.kind === 'mazeGlyph' || view.kind === 'soulGlyph') {
      // A magic glyph: a floating shard over the rune, broken once it has flared.
      if (!view.sprung) {
        const shard = new GeoBuilder();
        shard.cone(0.2, 0.42, 4, tint, { y: 0.66 });
        shard.cone(0.2, 0.42, 4, tint, { y: 0.45, rx: Math.PI, shade: 0.75 });
        const lit = shard.build();
        if (lit) add(lit, new MeshBasicMaterial({ vertexColors: true })); // it gives its own light
      } else for (const [x, z] of [[-0.2, 0.1], [0.22, -0.12], [0.05, 0.28]] as const) gb.box(0.12, 0.05, 0.12, 0x4a4456, { x, z, y: 0.03, ry: x * 4 });
    } else {
      // A pressure plate: a low slab, pressed in once sprung.
      gb.box(1.0, view.sprung ? 0.03 : 0.07, 1.0, view.sprung ? 0x4a4440 : 0x8a8478, { y: view.sprung ? 0.015 : 0.035 });
      if (!view.sprung) gb.box(0.55, 0.02, 0.55, tint, { y: 0.08, ry: Math.PI / 4, shade: 0.8 });
    }
    const geo = gb.build();
    if (geo) {
      const mat = new MeshLambertMaterial({ vertexColors: true });
      add(geo, mat, 0);
    }

    this.group.add(g);
    this.items.set(id, { group: g, pulse, base, disposables });
  }

  remove(id: string): void {
    const it = this.items.get(id);
    if (!it) return;
    this.group.remove(it.group);
    for (const d of it.disposables) d.dispose();
    this.items.delete(id);
  }

  clear(): void {
    for (const id of [...this.items.keys()]) this.remove(id);
  }

  /** A slow breathing of the rune so a spotted trap catches the eye without shouting. */
  update(time: number): void {
    for (const it of this.items.values()) if (it.pulse) it.pulse.opacity = it.base * (0.75 + 0.25 * Math.sin(time * 2.4));
  }

  dispose(): void {
    this.clear();
  }
}

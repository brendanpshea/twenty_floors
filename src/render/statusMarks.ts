import {
  AdditiveBlending,
  BufferGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  TorusGeometry,
} from 'three';
import type { StatusId } from './spellFx';

/**
 * Lasting markers on a creature while a condition or buff lasts: shackles (held), a dark veil (blinded), motes circling the head
 * (confused), a faint golden ring (Shield of Faith), an icy shell (Armor of Agathys), a pale ring at the feet (wards), twin green rings (a creature only borrowed for the hero's side: a brawl, Dominate). Blur and
 * Greater Invisibility change how solid the figure is drawn instead (see `veilFor`). All share a few geometries and materials, built once.
 */

/** How solid the figure is drawn at `time` while it wears these markers (1 = normal). */
export function veilFor(ids: readonly StatusId[], time: number): number {
  if (ids.includes('invisible')) return 0.35;
  if (ids.includes('blur')) return 0.74 + 0.14 * Math.sin(time * 5.5);
  return 1;
}

const MOTE_COLORS = [0xff6ad5, 0x6ad8ff, 0xffe066, 0x9dff7a];

export class StatusMarks {
  private readonly torus = new TorusGeometry(0.62, 0.045, 5, 12).rotateX(Math.PI / 2);
  private readonly ring = new RingGeometry(0.78, 0.86, 24).rotateX(-Math.PI / 2);
  private readonly shell = new IcosahedronGeometry(1, 1);
  private readonly mote = new IcosahedronGeometry(0.11, 0);
  private readonly veil = new IcosahedronGeometry(0.5, 1);
  private readonly steel = new MeshBasicMaterial({ color: 0xb59a48 });
  private readonly gold = new MeshBasicMaterial({ color: 0xffd966, transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false });
  private readonly ice = new MeshBasicMaterial({ color: 0x8fdcff, wireframe: true, transparent: true, opacity: 0.55, depthWrite: false, fog: false });
  private readonly dark = new MeshBasicMaterial({ color: 0x2b1745, transparent: true, opacity: 0.62, depthWrite: false, fog: false });
  private readonly glow = new MeshBasicMaterial({ color: 0xd68cff, wireframe: true, transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false, fog: false });
  private readonly pale = new MeshBasicMaterial({ color: 0xcfe4ff, transparent: true, opacity: 0.45, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false });
  private readonly teal = new MeshBasicMaterial({ color: 0x4dffb8, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false });
  private readonly motes = MOTE_COLORS.map((c) => new MeshBasicMaterial({ color: c, fog: false }));
  private readonly disposables: { dispose(): void }[] = [];

  constructor() {
    this.disposables.push(this.torus, this.ring, this.shell, this.mote, this.veil, this.steel, this.gold, this.ice, this.dark, this.glow, this.pale, this.teal, ...this.motes);
  }

  /** The group of meshes for these markers (null if none draws anything). Add it to the creature's root; `animate` drives it. */
  build(ids: readonly StatusId[]): Group | null {
    const g = new Group();
    const add = (geo: BufferGeometry, mat: MeshBasicMaterial, name: string, order = 5): Mesh => {
      const m = new Mesh(geo, mat);
      m.name = name;
      m.renderOrder = order;
      g.add(m);
      return m;
    };
    for (const id of ids) {
      switch (id) {
        case 'held':
          add(this.torus, this.steel, 'held0');
          add(this.torus, this.steel, 'held1');
          add(this.torus, this.steel, 'held2');
          break;
        case 'blinded':
          add(this.veil, this.dark, 'blinded', 6);
          break;
        case 'confused':
          for (let i = 0; i < 4; i++) add(this.mote, this.motes[i % this.motes.length]!, `confused${i}`, 7);
          break;
        case 'faith':
          add(this.ring, this.gold, 'faith', 4);
          break;
        case 'agathys':
          add(this.shell, this.ice, 'agathys', 4);
          break;
        case 'ward':
          add(this.ring, this.pale, 'ward', 4);
          break;
        case 'outlined':
          add(this.shell, this.glow, 'outlined', 4);
          break;
        case 'turned':
          // Only borrowed for now (a brawl, Dominate): a bright green ring at the feet and a second one around the chest, turning against each other.
          add(this.ring, this.teal, 'turned0', 4);
          add(this.ring, this.teal, 'turned1', 4);
          break;
        default:
          break;
      }
    }
    return g.children.length > 0 ? g : null;
  }

  animate(g: Group, time: number, h: number): void {
    for (const m of g.children) {
      const n = m.name;
      if (n.startsWith('held')) {
        const i = Number(n.slice(4));
        const f = 0.9 + 0.06 * Math.sin(time * 2 + i);
        m.position.y = h * (0.12 + 0.36 * i);
        m.scale.set(f * (1 - 0.1 * i), 1, f * (1 - 0.1 * i));
        m.rotation.y = time * (i % 2 ? 0.6 : -0.6);
      } else if (n === 'blinded') {
        m.position.y = h * 0.88;
        const p = 0.95 + 0.05 * Math.sin(time * 4);
        m.scale.set(p * (h / 1.8), p * (h / 1.8) * 0.95, p * (h / 1.8));
      } else if (n.startsWith('confused')) {
        const i = Number(n.slice(8));
        const a = time * 3.2 + (i * Math.PI) / 2;
        m.position.set(Math.cos(a) * 0.36, h + 0.28 + 0.05 * Math.sin(time * 6 + i), Math.sin(a) * 0.36);
      } else if (n === 'faith') {
        m.position.y = h * 0.5 + 0.06 * Math.sin(time * 1.6);
        m.rotation.y = time * 0.8;
        m.scale.setScalar(0.85 + 0.05 * Math.sin(time * 2));
      } else if (n === 'agathys') {
        m.position.y = h * 0.5;
        m.rotation.y = time * 0.5;
        const s = 1 + 0.03 * Math.sin(time * 3);
        m.scale.set(0.62 * (h / 1.8) * s, 0.98 * (h / 1.8) * s, 0.62 * (h / 1.8) * s);
      } else if (n === 'outlined') {
        // Faerie Fire: a violet lattice of light round the whole figure, pulsing.
        m.position.y = h * 0.5;
        m.rotation.y = time * 0.9;
        const s = 1 + 0.05 * Math.sin(time * 4);
        m.scale.set(0.7 * (h / 1.8) * s, 1.0 * (h / 1.8) * s, 0.7 * (h / 1.8) * s);
      } else if (n.startsWith('turned')) {
        const i = Number(n.slice(6));
        m.position.y = i === 0 ? 0.1 : h * 0.55 + 0.05 * Math.sin(time * 2);
        m.rotation.y = (i === 0 ? 1 : -1) * time * 1.1;
        m.scale.setScalar(i === 0 ? 1.0 + 0.05 * Math.sin(time * 3) : 0.75);
      } else if (n === 'ward') {
        m.position.y = 0.12;
        m.rotation.y = -time * 0.7;
        m.scale.setScalar(0.9 + 0.04 * Math.sin(time * 2.4));
      }
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

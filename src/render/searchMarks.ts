import { AdditiveBlending, NormalBlending, BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshBasicMaterial, Points, PointsMaterial } from 'three';
import type { GridPos, SearchMarkView } from '../core/types';
import { CELL } from './util';

const GOLD = [1.0, 0.82, 0.4] as const;
/** Trapped: drawn with normal blending (additive reads near-white on a bright floor), so it stays a saturated red. */
const WARN = [0.9, 0.04, 0.02] as const;
const SPARKS = 5;

/** A soft round spark with a small cross, so the points read as a glint and not as squares. */
function softDot(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 14);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  g.fillStyle = 'rgba(255,255,255,0.8)';
  g.fillRect(15, 3, 2, 26);
  g.fillRect(3, 15, 26, 2);
  return new CanvasTexture(c);
}

interface Item {
  group: Group;
  points: Points;
  proxy: Mesh;
  cell: GridPos;
  phase: number[];
  tint: readonly [number, number, number];
  color: BufferAttribute;
}

/**
 * The glint over a noticed, unsearched cache or fallen body (src/game/search.ts): a few tiny additive points that twinkle, gold, or
 * a warm warning tint when the cache's trap was detected. Not a ring. On the low tier it holds still. Each mark also carries an
 * invisible pick volume (like a chest's) so a tap on it walks the hero over to search.
 */
export class SearchMarkers {
  readonly group = new Group();
  /** The invisible pick volumes, for the picker. */
  readonly pickList: Mesh[] = [];
  private items = new Map<string, Item>();
  private proxyGeo = new CylinderGeometry(0.55, 0.55, 1, 8);
  private proxyMat = new MeshBasicMaterial({ visible: false });
  private mat = new PointsMaterial({ size: 0.42, vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, map: softDot() });
  private warnMat = new PointsMaterial({ size: 0.5, vertexColors: true, transparent: true, blending: NormalBlending, depthWrite: false, fog: false, map: this.mat.map });
  /** False on the low tier: a steady glint, no twinkle. */
  animated = true;

  set(id: string, cell: GridPos, view: SearchMarkView, ground: number): void {
    this.remove(id);
    const g = new Group();
    g.position.set(cell.x * CELL + CELL / 2, ground, cell.y * CELL + CELL / 2);
    const top = view.height ?? 0.9;
    const pos = new Float32Array(SPARKS * 3);
    const phase: number[] = [];
    for (let i = 0; i < SPARKS; i++) {
      const a = (i / SPARKS) * Math.PI * 2 + (cell.x * 7 + cell.y * 3);
      const r = 0.12 + 0.2 * ((i * 37) % 10) / 10;
      pos[i * 3] = Math.cos(a) * r * CELL;
      pos[i * 3 + 1] = top + 0.1 + 0.4 * (((i * 53) % 10) / 10);
      pos[i * 3 + 2] = Math.sin(a) * r * CELL;
      phase.push(i * 1.7 + cell.x);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    const color = new BufferAttribute(new Float32Array(SPARKS * 3), 3);
    geo.setAttribute('color', color);
    const points = new Points(geo, view.trapped ? this.warnMat : this.mat);
    points.renderOrder = 4;
    points.frustumCulled = false;
    g.add(points);
    const proxy = new Mesh(this.proxyGeo, this.proxyMat);
    proxy.userData.entityId = id;
    proxy.scale.set(CELL * 0.9, top + 0.4, CELL * 0.9);
    proxy.position.set(0, (top + 0.4) / 2, 0);
    g.add(proxy);
    this.group.add(g);
    this.pickList.push(proxy);
    const item: Item = { group: g, points, proxy, cell: { x: cell.x, y: cell.y }, phase, tint: view.trapped ? WARN : GOLD, color };
    this.items.set(id, item);
    this.shine(item, 0);
  }

  cellOf(id: string): GridPos | null {
    return this.items.get(id)?.cell ?? null;
  }

  remove(id: string): void {
    const it = this.items.get(id);
    if (!it) return;
    this.group.remove(it.group);
    it.points.geometry.dispose();
    const i = this.pickList.indexOf(it.proxy);
    if (i >= 0) this.pickList.splice(i, 1);
    this.items.delete(id);
  }

  clear(): void {
    for (const id of [...this.items.keys()]) this.remove(id);
  }

  /** Show or hide a mark without forgetting it (its cell went into the fog). */
  setVisible(id: string, on: boolean): void {
    const it = this.items.get(id);
    if (!it) return;
    it.group.visible = on;
    const i = this.pickList.indexOf(it.proxy);
    if (on && i < 0) this.pickList.push(it.proxy);
    if (!on && i >= 0) this.pickList.splice(i, 1);
  }

  private shine(it: Item, time: number): void {
    const arr = it.color.array as Float32Array;
    for (let i = 0; i < SPARKS; i++) {
      const k = this.animated ? Math.max(0, Math.sin(time * 2.2 + (it.phase[i] as number))) ** 3 : 0.55;
      // additive gold dims toward black (invisible); the red one is opaque-ish, so it only breathes between dark and full red
      const b = it.tint === WARN ? 0.65 + 0.35 * k : 0.15 + 0.85 * k;
      arr[i * 3] = it.tint[0] * b;
      arr[i * 3 + 1] = it.tint[1] * b;
      arr[i * 3 + 2] = it.tint[2] * b;
    }
    it.color.needsUpdate = true;
  }

  update(time: number): void {
    if (!this.animated) return;
    for (const it of this.items.values()) if (it.group.visible) this.shine(it, time);
  }

  dispose(): void {
    this.clear();
    this.proxyGeo.dispose();
    this.proxyMat.dispose();
    this.mat.map?.dispose();
    this.mat.dispose();
    this.warnMat.dispose();
  }
}

import type { BufferGeometry, Object3D } from 'three';
import { BufferAttribute } from 'three';

/**
 * Removes baked-in pieces from a model at load: a mesh is split into connected components of triangles (vertices welded by position, so
 * split UV or normal seams do not cut a piece in two), and the components that match the model's rule are dropped from the index buffer.
 * The imp's halo is one such piece: a ring floating above the head, baked into the 'Demon' mesh.
 */
export interface StripRule {
  /** Mesh names the rule applies to (case-insensitive substring). */
  meshes: string[];
  /** 'floating-above': a component whose bounding-box centre lies in the top part of the model's height (a halo, a floating ring). */
  kind: 'floating-above';
  /** The model's own up axis in geometry space (a Blender export can be Z-up under a rotated node). Default 'y'. */
  axis?: 'x' | 'y' | 'z';
  /** Where "the top part" starts, as a fraction of the height of all the rule's meshes together (0 = their bottom). */
  above: number;
  /** A piece must also sit on the model's midline: its bounding-box centre on x within this fraction of the height of x = 0 (a halo is centred, a horn tip is not). */
  centred: number;
  /** A piece taller than this fraction of that height is never stripped (so a head or a horn that is its own component stays). */
  maxHeight: number;
}

/** Per model key (src/../manifest.json). Only the imp so far. */
export const STRIP_COMPONENTS: Record<string, StripRule> = {
  imp: { meshes: ['demon'], kind: 'floating-above', axis: 'z', above: 0.8, centred: 0.05, maxHeight: 0.35 },
};

interface Comp {
  tris: number[];
  /** Bounding-box centre on x. */
  cx: number;
  /** Extent along the rule's up axis (named Y for the default). */
  minY: number;
  maxY: number;
}

/** Triangle components of an indexed or non-indexed geometry, welding vertices that share a position. */
export function triangleComponents(geo: BufferGeometry, axis: 'x' | 'y' | 'z' = 'y'): Comp[] {
  const pos = geo.getAttribute('position');
  if (!pos) return [];
  const index = geo.index;
  const triCount = (index ? index.count : pos.count) / 3;
  const vi = (t: number, k: number): number => (index ? index.getX(t * 3 + k) : t * 3 + k);
  // Weld by quantised position.
  const weld = new Map<string, number>();
  const rep = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    const found = weld.get(key);
    if (found === undefined) {
      weld.set(key, i);
      rep[i] = i;
    } else rep[i] = found;
  }
  const parent = new Int32Array(pos.count).map((_, i) => i);
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]!]!;
      a = parent[a]!;
    }
    return a;
  };
  for (let t = 0; t < triCount; t++) {
    const a = find(rep[vi(t, 0)]!);
    const b = find(rep[vi(t, 1)]!);
    const c = find(rep[vi(t, 2)]!);
    parent[b] = a;
    parent[find(c)] = a;
  }
  const comps = new Map<number, Comp>();
  const xs = new Map<Comp, number[]>();
  for (let t = 0; t < triCount; t++) {
    const root = find(rep[vi(t, 0)]!);
    let c = comps.get(root);
    if (!c) comps.set(root, (c = { tris: [], cx: 0, minY: Infinity, maxY: -Infinity }));
    if (c.tris.length === 0) xs.set(c, [Infinity, -Infinity]);
    c.tris.push(t);
    const xr = xs.get(c)!;
    for (let k = 0; k < 3; k++) {
      const x = pos.getX(vi(t, k));
      if (x < xr[0]!) xr[0] = x;
      if (x > xr[1]!) xr[1] = x;
      const y = axis === 'x' ? pos.getX(vi(t, k)) : axis === 'z' ? pos.getZ(vi(t, k)) : pos.getY(vi(t, k));
      if (y < c.minY) c.minY = y;
      if (y > c.maxY) c.maxY = y;
    }
  }
  for (const [c, r] of xs) c.cx = (r[0]! + r[1]!) / 2;
  return [...comps.values()];
}

/** The components a rule drops, given the y range of every geometry the rule covers (a part such as the halo can sit in a mesh of its own, so the range is the model's). */
export function componentsToStrip(comps: Comp[], rule: StripRule, range: { min: number; max: number }): Comp[] {
  const h = range.max - range.min;
  return comps.filter((c) => (c.minY + c.maxY) / 2 >= range.min + rule.above * h && c.maxY - c.minY <= rule.maxHeight * h && Math.abs(c.cx) <= rule.centred * h);
}

/** Drops the matching triangles from the geometry's index buffer in place (a non-indexed geometry gets an index first). Returns the number of triangles removed. */
export function stripGeometry(geo: BufferGeometry, rule: StripRule, range: { min: number; max: number }): number {
  const comps = triangleComponents(geo, rule.axis);
  const drop = componentsToStrip(comps, rule, range);
  if (!drop.length) return 0;
  const dead = new Set<number>();
  for (const c of drop) for (const t of c.tris) dead.add(t);
  const pos = geo.getAttribute('position');
  const index = geo.index;
  const triCount = (index ? index.count : pos.count) / 3;
  const keep: number[] = [];
  for (let t = 0; t < triCount; t++) {
    if (dead.has(t)) continue;
    for (let k = 0; k < 3; k++) keep.push(index ? index.getX(t * 3 + k) : t * 3 + k);
  }
  geo.setIndex(new BufferAttribute(pos.count > 65535 ? new Uint32Array(keep) : new Uint16Array(keep), 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return dead.size;
}

/** Applies the model's rule (if any) to every matching mesh under the scene. Call once per loaded model. Returns the triangles removed. */
export function stripModel(scene: Object3D, key: string, table: Record<string, StripRule> = STRIP_COMPONENTS): number {
  const rule = table[key];
  if (!rule) return 0;
  const geos: BufferGeometry[] = [];
  scene.traverse((o) => {
    const mesh = o as { isMesh?: boolean; name: string; geometry?: BufferGeometry; parent?: Object3D | null };
    if (!mesh.isMesh || !mesh.geometry || geos.includes(mesh.geometry)) return;
    const names = `${mesh.name} ${mesh.parent?.name ?? ''}`.toLowerCase();
    if (rule.meshes.some((m) => names.includes(m.toLowerCase()))) geos.push(mesh.geometry);
  });
  const range = { min: Infinity, max: -Infinity };
  for (const g of geos) {
    for (const c of triangleComponents(g, rule.axis)) {
      range.min = Math.min(range.min, c.minY);
      range.max = Math.max(range.max, c.maxY);
    }
  }
  let removed = 0;
  for (const g of geos) removed += stripGeometry(g, rule, range);
  return removed;
}

import { BufferAttribute, BufferGeometry, CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, SRGBColorSpace } from 'three';
import type { Texture } from 'three';
import { rugById, type PlacedRug, type RugDef } from '../core/rugs';
import type { FloorPlan } from '../core/types';
import type { Bake } from './bake';
import type { Fow } from './fow';
import { CELL } from './util';

/**
 * Floor rugs: every rug of a floor is a handful of flat quads (one per cell it touches, so the fog of war reveals a rug
 * with the cells under it) in ONE mesh with ONE material and ONE atlas texture: one draw call per floor, whatever the rug count.
 *
 * The atlas is packed at load from the rugs the floor uses (a shelf packer over the table's pixel sizes, so the layout is
 * known before any image arrives); the WebPs are drawn into a canvas as they load, and the texture is uploaded again then.
 * Four rugs are about 512 x 512 (1.3 MB with mipmaps); the low tier draws them at half size (a quarter of that).
 * Tiers: all keep rugs (cheap); low just uses the smaller atlas.
 */

/** Lift above the floor top (macro cracks and slab joints lie within 0.07 of it); polygon offset does the rest. */
const LIFT = 0.03;
/** Brightness of the rug before the baked light (the textures are brighter than the stone round them). */
const DIM = 0.82;
const PAD = 4;

export interface AtlasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface AtlasLayout {
  w: number;
  h: number;
  rects: Map<string, AtlasRect>;
}

const pow2 = (n: number): number => {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
};

/** Shelf-packs the rugs' images (scaled by `scale`, `PAD` pixels round each) into a power-of-two atlas, no wider than 2048. */
export function layoutAtlas(defs: readonly { id: string; w: number; h: number }[], scale: number): AtlasLayout {
  const items = defs.map((d) => ({ id: d.id, w: Math.max(1, Math.round(d.w * scale)), h: Math.max(1, Math.round(d.h * scale)) })).sort((a, b) => b.h - a.h || a.id.localeCompare(b.id));
  const widest = items.reduce((m, i) => Math.max(m, i.w + 2 * PAD), 1);
  for (let width = Math.max(64, pow2(widest)); width <= 2048; width *= 2) {
    const rects = new Map<string, AtlasRect>();
    let x = 0;
    let y = 0;
    let rowH = 0;
    for (const it of items) {
      if (x + it.w + 2 * PAD > width) {
        x = 0;
        y += rowH;
        rowH = 0;
      }
      rects.set(it.id, { x: x + PAD, y: y + PAD, w: it.w, h: it.h });
      x += it.w + 2 * PAD;
      rowH = Math.max(rowH, it.h + 2 * PAD);
    }
    const height = pow2(Math.max(1, y + rowH));
    // Prefer a roughly square atlas; accept the widest as the last resort.
    if (height <= width || width >= 2048) return { w: width, h: height, rects };
  }
  return { w: 64, h: 64, rects: new Map() };
}

const images = new Map<string, Promise<HTMLImageElement | null>>();
export function loadImage(file: string, dir = 'rugs'): Promise<HTMLImageElement | null> {
  const key = `${dir}/${file}`;
  let p = images.get(key);
  if (!p) {
    p = new Promise((resolve) => {
      if (typeof document === 'undefined' || typeof Image === 'undefined') return resolve(null);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = new URL(`assets/${dir}/${file}`, document.baseURI).href;
    });
    images.set(key, p);
  }
  return p;
}

export interface RugMesh {
  mesh: Mesh;
  /** Draw calls (always 1) and triangles, for the stats and tests. */
  triangles: number;
  atlas: { w: number; h: number; bytes: number };
  dispose(): void;
}

/**
 * Builds the rug mesh of a floor, or null when it has no rugs. `topH` is the floor builder's standing height per cell.
 * The mesh is not added to any scene; the caller adds it.
 */
export function buildRugs(plan: FloorPlan, fow: Fow, bake: Bake, topH: Float32Array, opts: { rich: boolean }): RugMesh | null {
  const placed = (plan.rugs ?? []).filter((r) => rugById(r.id));
  if (placed.length === 0) return null;
  const used = [...new Set(placed.map((r) => r.id))].map((id) => rugById(id)!);
  const scale = opts.rich ? 1 : 0.5;
  const layout = layoutAtlas(used, scale);

  // ---- atlas texture ----
  let texture: Texture;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = layout.w;
    canvas.height = layout.h;
    const ctx = canvas.getContext('2d');
    const t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = 4;
    texture = t;
    if (ctx) {
      for (const d of used) {
        const rect = layout.rects.get(d.id)!;
        void loadImage(d.file).then((img) => {
          if (!img) return;
          ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h);
          t.needsUpdate = true;
        });
      }
    }
  } else {
    texture = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    texture.needsUpdate = true;
  }

  // ---- geometry: one quad per (rug, cell) ----
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const cell: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const S = new Float32Array(3);
  const W = plan.width;
  const EPS = 1e-6;
  const vert = (r: PlacedRug, rect: AtlasRect, x0: number, y0: number, ex: number, ey: number, x: number, y: number, ci: number, yh: number, tone: number): void => {
    // (x, y) in cell units. s, t: the position on the image (t downwards), after the rug's rotation.
    const fx = (x - x0) / ex;
    const fy = (y - y0) / ey;
    const s = r.rot === 0 ? fx : fy;
    const t = r.rot === 0 ? fy : 1 - fx;
    const px = rect.x + s * rect.w;
    const py = rect.y + t * rect.h;
    const wx = x * CELL;
    const wz = y * CELL;
    bake.sample(wx, wz, S);
    pos.push(wx, yh, wz);
    nor.push(0, 1, 0);
    col.push(S[0]! * tone, S[1]! * tone, S[2]! * tone);
    cell.push(ci);
    uv.push(px / layout.w, 1 - py / layout.h);
  };
  for (const r of placed) {
    const def = rugById(r.id)!;
    const rect = layout.rects.get(r.id)!;
    const x0 = r.x - r.ex / 2;
    const y0 = r.y - r.ey / 2;
    const x1 = r.x + r.ex / 2;
    const y1 = r.y + r.ey / 2;
    const tone = DIM * (def.tint ? 0.88 + 0.2 * r.tone : 1);
    for (let cy = Math.floor(y0 + EPS); cy <= Math.ceil(y1 - EPS) - 1; cy++) {
      for (let cx = Math.floor(x0 + EPS); cx <= Math.ceil(x1 - EPS) - 1; cx++) {
        if (cx < 0 || cy < 0 || cx >= W || cy >= plan.height) continue;
        const ci = cy * W + cx;
        const top = topH[ci]!;
        if (top !== top) continue;
        const ax = Math.max(x0, cx);
        const ay = Math.max(y0, cy);
        const bx = Math.min(x1, cx + 1);
        const by = Math.min(y1, cy + 1);
        if (bx - ax < EPS || by - ay < EPS) continue;
        const yh = top + LIFT;
        const base = pos.length / 3;
        vert(r, rect, x0, y0, r.ex, r.ey, ax, ay, ci, yh, tone);
        vert(r, rect, x0, y0, r.ex, r.ey, bx, ay, ci, yh, tone);
        vert(r, rect, x0, y0, r.ex, r.ey, bx, by, ci, yh, tone);
        vert(r, rect, x0, y0, r.ex, r.ey, ax, by, ci, yh, tone);
        // Vertices run (ax,ay) (bx,ay) (bx,by) (ax,by) in x and z; this winding faces up (+y).
        idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
      }
    }
  }
  if (idx.length === 0) {
    texture.dispose();
    return null;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  geo.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geo.setAttribute('cellIdx', new BufferAttribute(new Float32Array(cell), 1));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  geo.computeBoundingBox();

  const mat = new MeshLambertMaterial({
    map: texture,
    vertexColors: true,
    transparent: true,
    alphaTest: 0.02,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  fow.patch(mat, { hero: true });
  const mesh = new Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 0;
  mesh.name = 'rugs';
  return {
    mesh,
    triangles: idx.length / 3,
    atlas: { w: layout.w, h: layout.h, bytes: Math.round(layout.w * layout.h * 4 * 1.34) },
    dispose() {
      geo.dispose();
      mat.dispose();
      texture.dispose();
    },
  };
}

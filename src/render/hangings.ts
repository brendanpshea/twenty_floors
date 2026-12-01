import { BufferAttribute, BufferGeometry, CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, SRGBColorSpace } from 'three';
import type { Texture } from 'three';
import { HANGING_SIZE, HANGING_TUNING, SIDE_DELTA, WIDE_SIZE, hangingById, isWide, type HangingSide, type PlacedHanging } from '../core/hangings';
import type { FloorPlan } from '../core/types';
import { CellKind } from '../core/types';
import type { Bake } from './bake';
import type { Fow } from './fow';
import { layoutAtlas, loadImage, type AtlasRect } from './rugs';
import { CELL } from './util';

/**
 * Wall hangings: every hanging of a floor is one quad lying flat against a wall face, in ONE mesh with ONE material and ONE
 * atlas texture (one draw call per floor). The atlas holds only the images the floor uses, so a floor without hangings loads
 * no texture at all (the WebPs are fetched lazily when the mesh is built).
 *
 * The quad sits HANG_OFF in front of the wall, lit like the walls (baked light at the spot, a wall-like dimming, Lambert
 * with the quad's real normal). It uses the floor's occlusion shader: when the wall it hangs on is lowered because it stands
 * between the camera and its target, the hanging is hidden (a hanging cannot sink with the wall without floating above it).
 * Tiers: the low tier draws none (HANGING_TUNING.lowTier).
 */

/** Distance in front of the wall face (world units, 1.5 cm at the usual scale of 1 unit = 1 m). */
const HANG_OFF = 0.02;
/** Brightness before the baked light: the paint is brighter than the stone it hangs on. */
const DIM = 0.8;
/** Hidden once the wall's sink factor passes this. */
const HIDE_ABOVE = 0.1;

export interface HangingMesh {
  mesh: Mesh;
  /** Triangles, for the stats and tests (one draw call). */
  triangles: number;
  atlas: { w: number; h: number; bytes: number };
  dispose(): void;
}

/** Outward unit normal (toward the room) and the direction the image's right edge points to, for a side. */
export function sideFrame(side: HangingSide): { nx: number; nz: number; rx: number; rz: number } {
  switch (side) {
    case 'n':
      return { nx: 0, nz: 1, rx: 1, rz: 0 };
    case 's':
      return { nx: 0, nz: -1, rx: -1, rz: 0 };
    case 'w':
      return { nx: 1, nz: 0, rx: 0, rz: -1 };
    case 'e':
      return { nx: -1, nz: 0, rx: 0, rz: 1 };
  }
}

/**
 * Builds the hanging mesh of a floor, or null when it has none (or the tier draws none). `topH` is the floor builder's
 * standing height per cell, `wallBase` the wall cells' base height for the occlusion shader. Not added to any scene.
 */
export function buildHangings(plan: FloorPlan, fow: Fow, bake: Bake, topH: Float32Array, wallBase: Float32Array, opts: { rich: boolean }): HangingMesh | null {
  if (!HANGING_TUNING.enabled || (!opts.rich && !HANGING_TUNING.lowTier)) return null;
  const W = plan.width;
  const placed = (plan.hangings ?? []).filter((h) => hangingById(h.id) && h.x >= 0 && h.y >= 0 && h.x < W && h.y < plan.height);
  if (placed.length === 0) return null;
  const used = [...new Set(placed.map((h) => h.id))].map((id) => hangingById(id)!);
  const layout = layoutAtlas(used, opts.rich ? 1 : 0.5);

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
        void loadImage(d.file, 'hangings').then((img) => {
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

  // ---- geometry: one quad per hanging ----
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const cell: number[] = [];
  const uv: number[] = [];
  const wb: number[] = [];
  const idx: number[] = [];
  const S = new Float32Array(3);
  for (const h of placed) {
    const def = hangingById(h.id)!;
    const rect: AtlasRect = layout.rects.get(h.id)!;
    const ci = h.y * W + h.x;
    const top = topH[ci]!;
    if (top !== top) continue;
    const [dx, dz] = SIDE_DELTA[h.side];
    const wi = (h.y + dz) * W + (h.x + dx);
    if (plan.kinds[wi] !== CellKind.Wall) continue;
    const f = sideFrame(h.side);
    const size = isWide(def) ? WIDE_SIZE : HANGING_SIZE[def.kind];
    const hh = size.height;
    const ww = (hh * def.w) / def.h;
    // The face lies on the cell's edge on the wall side; the centre is the middle of that edge.
    const ex = (h.x + 0.5 + dx * 0.5) * CELL;
    const ez = (h.y + 0.5 + dz * 0.5) * CELL;
    const cx = ex + f.nx * HANG_OFF;
    const cz = ez + f.nz * HANG_OFF;
    const y0 = top + size.bottom;
    const y1 = y0 + hh;
    const tone = DIM * (0.92 + 0.16 * h.tone);
    // Light: sampled a little in front of the face (the wall's own cells are dark).
    const base = pos.length / 3;
    const wbase = wallBase[wi]! === wallBase[wi]! ? wallBase[wi]! : top - 0.04;
    const corners: [number, number, number, number][] = [
      [-1, y0, 0, 1], // bottom left: (side along right, y, u, v from top)
      [1, y0, 1, 1],
      [1, y1, 1, 0],
      [-1, y1, 0, 0],
    ];
    for (const [sgn, y, u, v] of corners) {
      const wx = cx + f.rx * sgn * (ww / 2);
      const wz = cz + f.rz * sgn * (ww / 2);
      bake.sample(wx + f.nx * 0.4, wz + f.nz * 0.4, S);
      pos.push(wx, y, wz);
      nor.push(f.nx, 0, f.nz);
      col.push(S[0]! * tone, S[1]! * tone, S[2]! * tone);
      cell.push(ci);
      wb.push(wbase);
      uv.push((rect.x + u * rect.w) / layout.w, 1 - (rect.y + v * rect.h) / layout.h);
    }
    // right x up faces the room, so (bl, br, tr) and (bl, tr, tl) are counter-clockwise seen from it.
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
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
  geo.setAttribute('wbase', new BufferAttribute(new Float32Array(wb), 1));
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
  fow.patch(mat, { occlude: true, hero: true });
  // Hide (instead of sinking) when the wall behind is lowered by the occlusion shader.
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    const needle = 'transformed.y -= max(0.0, transformed.y - wbase - 0.2) * of * 0.85;';
    if (shader.vertexShader.includes(needle)) shader.vertexShader = shader.vertexShader.replace(needle, `transformed.y -= 0.0 * of;\n  if (of > ${HIDE_ABOVE.toFixed(3)}) fowVis = 0.0;`);
  };
  const key = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => `${key()}-hang`;
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.name = 'hangings';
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

export type { PlacedHanging };

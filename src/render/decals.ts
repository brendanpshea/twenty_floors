import { BufferAttribute, BufferGeometry, CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, SRGBColorSpace } from 'three';
import type { Texture } from 'three';
import { OBJECT_DEBRIS, OBJECT_TUNING } from '../core/objects';
import { DECAL_TUNING, DEATH_DECAL_IDS, decalById, decalExtent, staticLook, type DecalDef, type DecalId, type PlacedDecal } from '../core/decals';
import type { FloorPlan } from '../core/types';
import { CellKind } from '../core/types';
import type { Bake } from './bake';
import type { Fow } from './fow';
import { layoutAtlas, loadImage, type AtlasRect } from './rugs';
import { CELL } from './util';

/**
 * Floor decals (stains, moss, frost, circles, coins): the same pattern as the rugs. Every decal of a floor is ONE rotated quad
 * (its fog of war follows the cell its centre is in) in ONE mesh with ONE material and ONE atlas: one draw call per floor.
 * The atlas holds the images the floor's plan uses, plus (middle and high tiers) the four death decals, so a fight can leave
 * blood, ichor, slime or a scorch mark without loading anything. The low tier draws the atlas at half size and makes no fight decals.
 *
 * Static decals come from the plan; fight decals (`add`) are kept to DECAL_TUNING.deathCap, the oldest first, and are not saved.
 * Drawn above the rugs (a little higher, a stronger polygon offset) and below the grime, contact shadows and props.
 */

const LIFT = 0.045;

export interface DecalMesh {
  mesh: Mesh;
  /** Draw calls (always 1) and the atlas size, for the stats and tests. */
  atlas: { w: number; h: number; bytes: number };
  /** Quads currently drawn. */
  count(): number;
  /** Fight decals currently kept. */
  fightCount(): number;
  /** Leaves a decal on a cell (a fight's remains); false when it cannot (low tier, not in the atlas, not plain floor, a hidden blood decal still counts). */
  add(id: DecalId, cell: { x: number; y: number }, scale?: number): boolean;
  /** "Blood: off" hides the blood decals (blood pool, ichor splat), static and fight ones. */
  setBlood(on: boolean): void;
  dispose(): void;
}

/** Pushes onto a list kept to `cap`: the oldest goes first. Returns the removed one, if any. */
export function pushCapped<T>(list: T[], item: T, cap: number): T | undefined {
  list.push(item);
  return list.length > cap ? list.shift() : undefined;
}

/** The images a floor's decals need: its plan's, and the death decals when `fight`. */
export function decalsNeeded(plan: Pick<FloorPlan, 'decals'> & { depth?: number }, fight: boolean): DecalDef[] {
  const ids = new Set<DecalId>((plan.decals ?? []).map((d) => staticLook(d.id)));
  if (fight) for (const id of DEATH_DECAL_IDS) ids.add(id);
  // What a broken attackable object leaves (src/core/objects.ts): only on floors that can have objects.
  if (fight && OBJECT_TUNING.enabled && (plan.depth ?? 0) >= OBJECT_TUNING.minDepth) for (const id of Object.values(OBJECT_DEBRIS)) ids.add(id);
  return [...ids].map((id) => decalById(id)).filter((d): d is DecalDef => !!d);
}

export function buildDecals(plan: FloorPlan, fow: Fow, bake: Bake, topH: Float32Array, opts: { rich: boolean }): DecalMesh | null {
  const fight = opts.rich && DECAL_TUNING.deathCap > 0;
  const used = decalsNeeded(plan, fight);
  if (used.length === 0) return null;
  const layout = layoutAtlas(used, opts.rich ? 1 : 0.5);
  const rects = layout.rects;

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
        const rect = rects.get(d.id)!;
        void loadImage(d.file, 'decals').then((img) => {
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

  const stat: PlacedDecal[] = (plan.decals ?? []).map((d) => ({ ...d, id: staticLook(d.id) })).filter((d) => rects.has(d.id));
  const fights: PlacedDecal[] = [];
  const cap = stat.length + (fight ? DECAL_TUNING.deathCap : 0);
  const pos = new Float32Array(cap * 12);
  const nor = new Float32Array(cap * 12);
  for (let i = 0; i < cap * 4; i++) nor[i * 3 + 1] = 1;
  const col = new Float32Array(cap * 12);
  const cellA = new Float32Array(cap * 4);
  const uv = new Float32Array(cap * 8);
  const idx = new Uint32Array(cap * 6);
  for (let q = 0; q < cap; q++) {
    const b = q * 4;
    idx.set([b, b + 2, b + 1, b, b + 3, b + 2], q * 6);
  }
  const geo = new BufferGeometry();
  const aPos = new BufferAttribute(pos, 3);
  const aCol = new BufferAttribute(col, 3);
  const aCell = new BufferAttribute(cellA, 1);
  const aUv = new BufferAttribute(uv, 2);
  for (const a of [aPos, aCol, aCell, aUv]) a.setUsage(35048); // DynamicDrawUsage
  geo.setAttribute('position', aPos);
  geo.setAttribute('normal', new BufferAttribute(nor, 3));
  geo.setAttribute('color', aCol);
  geo.setAttribute('uv', aUv);
  geo.setAttribute('cellIdx', aCell);
  geo.setIndex(new BufferAttribute(idx, 1));

  let blood = true;
  let drawn = 0;
  const S = new Float32Array(3);
  const W = plan.width;
  const corners: readonly (readonly [number, number])[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

  const rebuild = (): void => {
    let q = 0;
    for (const d of [...stat, ...fights]) {
      const def = decalById(d.id)!;
      if (def.blood && !blood) continue;
      const cx = Math.floor(d.x);
      const cy = Math.floor(d.y);
      if (cx < 0 || cy < 0 || cx >= W || cy >= plan.height) continue;
      const ci = cy * W + cx;
      const top = topH[ci]!;
      if (top !== top) continue;
      const rect = rects.get(d.id) as AtlasRect;
      const [ex, ey] = decalExtent(def, d.s);
      const tone = def.dim * (0.9 + 0.2 * d.tone);
      const cos = Math.cos(d.rot);
      const sin = Math.sin(d.rot);
      for (let k = 0; k < 4; k++) {
        const [sx, sy] = corners[k]!;
        const lx = (sx * ex) / 2;
        const lz = (sy * ey) / 2;
        const wx = (d.x + lx * cos - lz * sin) * CELL;
        const wz = (d.y + lx * sin + lz * cos) * CELL;
        const v = q * 4 + k;
        bake.sample(wx, wz, S);
        pos[v * 3] = wx;
        pos[v * 3 + 1] = top + LIFT;
        pos[v * 3 + 2] = wz;
        col[v * 3] = S[0]! * tone;
        col[v * 3 + 1] = S[1]! * tone;
        col[v * 3 + 2] = S[2]! * tone;
        cellA[v] = ci;
        uv[v * 2] = (rect.x + (sx < 0 ? 0 : 1) * rect.w) / layout.w;
        uv[v * 2 + 1] = 1 - (rect.y + (sy < 0 ? 0 : 1) * rect.h) / layout.h;
      }
      q++;
    }
    drawn = q;
    geo.setDrawRange(0, q * 6);
    aPos.needsUpdate = aCol.needsUpdate = aCell.needsUpdate = aUv.needsUpdate = true;
    geo.computeBoundingSphere();
  };
  rebuild();

  const mat = new MeshLambertMaterial({
    map: texture,
    vertexColors: true,
    transparent: true,
    alphaTest: 0.02,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  fow.patch(mat, { hero: true });
  const mesh = new Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 0.5;
  mesh.name = 'decals';

  let seq = 0;
  return {
    mesh,
    atlas: { w: layout.w, h: layout.h, bytes: Math.round(layout.w * layout.h * 4 * 1.34) },
    count: () => drawn,
    fightCount: () => fights.length,
    add(id, cell, scale = 1) {
      const def = decalById(id);
      if (!fight || !def || !rects.has(id)) return false;
      const ci = cell.y * W + cell.x;
      if (cell.x < 0 || cell.y < 0 || cell.x >= W || cell.y >= plan.height || plan.kinds[ci] !== CellKind.Floor) return false;
      // A small deterministic scatter from the running count and the cell (no Math.random: a replayed fight looks the same).
      seq++;
      const h = Math.sin(ci * 12.9898 + seq * 78.233) * 43758.5453;
      const r1 = h - Math.floor(h);
      const r2 = (r1 * 7.31) % 1;
      const r3 = (r1 * 3.77) % 1;
      pushCapped(fights, { id, x: cell.x + 0.5 + (r2 - 0.5) * 0.3, y: cell.y + 0.5 + (r3 - 0.5) * 0.3, s: +((def.size[0] + r2 * (def.size[1] - def.size[0])) * scale).toFixed(2), rot: r1 * Math.PI * 2, tone: r3 }, DECAL_TUNING.deathCap);
      rebuild();
      return true;
    },
    setBlood(on) {
      if (on === blood) return;
      blood = on;
      rebuild();
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      texture.dispose();
    },
  };
}

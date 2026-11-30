import { BufferAttribute, BufferGeometry, Color, Matrix4, SRGBColorSpace } from 'three';
import type { Mesh, Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { QualityLevel, ThemeId } from '../core/types';

/**
 * Model-backed props: KayKit Dungeon Remastered and Halloween Bits (CC0, see CREDITS.md) replace the hand-built
 * procedural geometry of some prop types. The procedural builders in props.ts stay as the stand-in until the pack files
 * have loaded (props are then rebuilt once), as the whole path when `quality=low`, and for headless use.
 *
 * Each pack is ONE glb (tools/assets/build-props.mjs) with one node per model and one shared 256 px atlas, so every
 * model is one instanced mesh and every pack one material. Native pack units are scaled per variant here.
 */

export type PackId = 'kk_dungeon' | 'kk_halloween' | 'kn_survival' | 'kn_graveyard';
const PACK_IDS: PackId[] = ['kk_dungeon', 'kk_halloween', 'kn_survival', 'kn_graveyard'];

export interface ModelVariant {
  pack: PackId;
  node: string;
  /** Uniform scale from native pack units to game units (a cell is 2 units; the hero about 1.8 tall). */
  s: number;
  /** Baked yaw (radians), for models whose front is not +z. */
  ry?: number;
  /** Lift above the floor (default: the model's lowest point rests on the floor). */
  y?: number;
  /** Wall-mounted: the model's back (lowest z) sits at z = -wall, i.e. against the wall of its cell. */
  wall?: number;
  /** Offsets in the cell. */
  dx?: number;
  dz?: number;
  /** Only used at `high` quality (more variety, heavier pieces). */
  high?: boolean;
}

export interface ModelProp {
  variants: ModelVariant[];
  /** Keep the procedural glow part (flames, glints) on top of the model. */
  keepGlow?: boolean;
  /** Per-instance colour: banners are cream cloth tinted to the theme's banner colours. */
  banner?: boolean;
}

const D = (node: string, s: number, o: Partial<ModelVariant> = {}): ModelVariant => ({ pack: 'kk_dungeon', node, s, ...o });
const K = (pack: 'kn_survival' | 'kn_graveyard', node: string, s: number, o: Partial<ModelVariant> = {}): ModelVariant => ({ pack, node, s, ...o });
const H = (node: string, s: number, o: Partial<ModelVariant> = {}): ModelVariant => ({ pack: 'kk_halloween', node, s, ...o });

/** Prop type to its model variants. A type missing here (or all variants unloaded) draws procedurally. */
export const MODEL_PROPS: Record<string, ModelProp> = {
  barrel: { variants: [D('barrel_large', 0.52), D('barrel_small', 0.9), D('barrel_small_stack', 0.55, { high: true })] },
  keg: { variants: [D('keg', 0.5), D('keg_decorated', 0.42, { high: true })] },
  crate: { variants: [D('box_large', 0.62), D('crates_stacked', 0.45), D('box_small_decorated', 0.8, { high: true })] },
  banner: { variants: [D('banner_white', 0.5, { wall: 0.93, y: 0.35 }), D('banner_thin_white', 0.5, { wall: 0.93, y: 0.35 }), D('banner_patternA_white', 0.5, { wall: 0.93, y: 0.35, high: true })], banner: true },
  table: { variants: [D('table_medium', 0.8), D('table_medium_tablecloth', 0.8)] },
  bunk: { variants: [D('bed_frame', 0.6, { ry: 0 }), D('bed_floor', 0.6, { high: true })] },
  gold_pile: { variants: [D('coin_stack_large', 1.0), D('coin_stack_medium', 1.2, { high: true })], keepGlow: true },
  skull_pile: { variants: [H('skull_heap', 0.5)] },
  bones: { variants: [H('bone_scatter', 0.5)] },
  // Kenney Survival Kit and Graveyard Kit (gaps the KayKit packs leave: camp gear, anvil, urns, altar, obelisk)
  bedroll: { variants: [K('kn_survival', 'bedroll', 3.0)] },
  campfire: { variants: [K('kn_survival', 'campfire-pit', 3.3)], keepGlow: true },
  anvil: { variants: [K('kn_survival', 'workbench-anvil', 2.4)] },
  urn: { variants: [K('kn_graveyard', 'urn-round', 2.6), K('kn_graveyard', 'urn-square', 2.6, { high: true })] },
  altar: { variants: [K('kn_graveyard', 'altar-stone', 1.5)] },
  standing_stone: { variants: [K('kn_graveyard', 'pillar-obelisk', 2.2)] },
  // New prop types (dress vignettes use them)
  trunk: { variants: [D('trunk_large_A', 0.6), D('trunk_large_B', 0.6, { high: true }), D('trunk_medium_A', 0.8)] },
  coffin: { variants: [H('coffin', 0.62), H('coffin_decorated', 0.62, { high: true })] },
  gravestone: { variants: [H('grave_A', 0.62), H('grave_B', 0.62), H('gravestone', 0.8, { high: true })] },
  lantern: { variants: [H('lantern_standing', 1.4)] },
};

/** Per-theme multiplier on the models' colours (they are warm wood and cool grey stone); 0xffffff leaves them alone. */
export const MODEL_TINT: Record<ThemeId, number> = {
  warrens: 0xffffff,
  crypt: 0xc8cce0,
  sewers: 0xa8c0b0,
  fungal: 0xa8c4b8,
  hold: 0xffffff,
  library: 0xf4e4cc,
  depths: 0xb0b4d0,
  foundry: 0xe8c0a0,
  ice: 0xd0e2ff,
  ruin: 0xd4d8c4,
  hell: 0xe89080,
  lair: 0xf0d0b0,
  forest: 0xd0e0b8,
  marsh: 0xc0d0b0,
  peaks: 0xd8dcec,
};

/** Banner cloth colours per theme (the model is cream; instance colour does the dyeing). */
export const BANNER_COLORS: Record<ThemeId, number[]> = {
  warrens: [0x9a3a22, 0x6a4a2a],
  crypt: [0x5a3a7a, 0x2a2a3a, 0x6a1a1a],
  sewers: [0x3a6a5a, 0x5a6a2a],
  fungal: [0x3a8a6a, 0x6a3a7a],
  hold: [0xa02a22, 0x2a4a8a, 0x2a6a3a],
  library: [0x2a4a8a, 0x7a2a3a, 0x2a6a4a],
  depths: [0x3a3a7a, 0x4a2a5a],
  foundry: [0xa03a1a, 0x3a2a22],
  ice: [0x2a5aa0, 0x5a8ac0],
  ruin: [0x2a6a3a, 0x7a3a2a],
  hell: [0x8a1212, 0x2a0a0a],
  lair: [0x8a1a1a, 0xa07a1a],
  forest: [0x2a6a2a, 0x6a4a2a],
  marsh: [0x3a6a4a, 0x5a5a2a],
  peaks: [0x2a4a8a, 0x8a2a2a],
};

interface Pack {
  nodes: Map<string, BufferGeometry>;
  texture: Texture | null;
}

const packs = new Map<PackId, Pack>();
let enabled = true;

/** Preview A/B (`propmodels=0`): draw every prop procedurally whatever the quality. */
export function setPropModelsEnabled(on: boolean): void {
  enabled = on;
}

const listeners = new Set<() => void>();
let loading: Promise<boolean> | null = null;

/** True once both packs are available (loaded or injected). */
export function propModelsReady(): boolean {
  return PACK_IDS.every((id) => packs.has(id));
}

/** Called once when the packs become ready. Returns an unsubscribe function. */
export function onPropModelsReady(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Tests: register a pack from ready-made geometries (position, normal, uv), without any file. */
export function injectPropPack(id: PackId, nodes: Map<string, BufferGeometry>, texture: Texture | null = null): void {
  packs.set(id, { nodes, texture });
  variantCache.clear();
  if (propModelsReady()) for (const l of [...listeners]) l();
}

export function resetPropModels(): void {
  packs.clear();
  variantCache.clear();
  loading = null;
}

/** Fetch the props manifest and both pack files. Resolves true when all loaded; false on any failure (stand-ins stay). */
export function loadPropModels(base = ''): Promise<boolean> {
  if (propModelsReady()) return Promise.resolve(true);
  if (loading) return loading;
  loading = (async () => {
    try {
      if (typeof fetch !== 'function' || typeof document === 'undefined') return false;
      const rel = (p: string): string => new URL(base + p, document.baseURI).href;
      const res = await fetch(rel('assets/props/manifest.json'));
      if (!res.ok) return false;
      const man = (await res.json()) as { packs: Record<string, { url: string }> };
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      await Promise.all(
        PACK_IDS.map(async (id) => {
          const entry = man.packs[id];
          if (!entry) throw new Error(`props manifest has no ${id}`);
          const gltf = await loader.loadAsync(rel(entry.url));
          const nodes = new Map<string, BufferGeometry>();
          let texture: Texture | null = null;
          gltf.scene.updateMatrixWorld(true);
          for (const child of gltf.scene.children) {
            let mesh: Mesh | null = null;
            child.traverse((o) => {
              if (!mesh && (o as Mesh).isMesh) mesh = o as Mesh;
            });
            if (!mesh) continue;
            const m: Mesh = mesh;
            nodes.set(child.name, floatGeometry(m.geometry, m.matrixWorld));
            const mat = m.material as { map?: Texture | null };
            if (!texture && mat.map) texture = mat.map;
          }
          if (texture) texture.colorSpace = SRGBColorSpace;
          packs.set(id, { nodes, texture });
        }),
      );
      variantCache.clear();
      for (const l of [...listeners]) l();
      return true;
    } catch (err) {
      console.warn('[render] prop models failed to load; procedural props stay', err);
      loading = null;
      return false;
    }
  })();
  return loading;
}

/** Plain float position/normal/uv copy of a (possibly quantized) geometry, with `m` applied. */
function floatGeometry(src: BufferGeometry, m: Matrix4): BufferGeometry {
  const g = new BufferGeometry();
  for (const name of ['position', 'normal', 'uv'] as const) {
    const a = src.getAttribute(name);
    if (!a) continue;
    const items = a.itemSize;
    const arr = new Float32Array(a.count * items);
    for (let i = 0; i < a.count; i++) {
      arr[i * items] = a.getX(i);
      arr[i * items + 1] = a.getY(i);
      if (items > 2) arr[i * items + 2] = a.getZ(i);
    }
    g.setAttribute(name, new BufferAttribute(arr, items));
  }
  const idx = src.getIndex();
  if (idx) g.setIndex(new BufferAttribute(new Uint32Array(Array.from({ length: idx.count }, (_, i) => idx.getX(i))), 1));
  g.applyMatrix4(m);
  return g;
}

const variantCache = new Map<string, BufferGeometry>();

/** The baked, scaled geometry of a variant, or null when its pack is not loaded. Cached; shared by floors, never disposed. */
export function variantGeometry(v: ModelVariant): BufferGeometry | null {
  const pack = packs.get(v.pack);
  const src = pack?.nodes.get(v.node);
  if (!src) return null;
  const key = `${v.pack}/${v.node}/${v.s}/${v.ry ?? 0}/${v.y ?? 'g'}/${v.wall ?? ''}/${v.dx ?? 0}/${v.dz ?? 0}`;
  let g = variantCache.get(key);
  if (!g) {
    g = src.clone();
    g.scale(v.s, v.s, v.s);
    if (v.ry) g.rotateY(v.ry);
    g.computeBoundingBox();
    const bb = g.boundingBox!;
    const dy = v.y !== undefined && v.wall === undefined ? v.y : v.y !== undefined ? v.y - bb.min.y : -bb.min.y;
    const dz = v.wall !== undefined ? -v.wall - bb.min.z : 0;
    g.translate(v.dx ?? 0, dy, (v.dz ?? 0) + dz);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    variantCache.set(key, g);
  }
  return g;
}

export function packTexture(id: PackId): Texture | null {
  return packs.get(id)?.texture ?? null;
}

/** Variants of a prop type usable now at this quality: none for `low` (procedural), no `high` pieces below high. */
export function activeVariants(type: string, quality: QualityLevel): ModelVariant[] {
  if (quality === 'low' || !enabled) return [];
  const mp = MODEL_PROPS[type];
  if (!mp) return [];
  return mp.variants.filter((v) => (quality === 'high' || !v.high) && packs.get(v.pack)?.nodes.has(v.node));
}

const _c = new Color();
/** Linear-space RGB multiplier for a theme (and banner colour) to fold into the instance colour. */
export function tintRgb(theme: ThemeId, banner: number | null, out: [number, number, number]): void {
  _c.setHex(banner ?? MODEL_TINT[theme] ?? 0xffffff, SRGBColorSpace);
  out[0] = _c.r;
  out[1] = _c.g;
  out[2] = _c.b;
}

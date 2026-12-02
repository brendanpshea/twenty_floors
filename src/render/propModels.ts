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

export type PackId = 'kk_dungeon' | 'kk_halloween' | 'kn_survival' | 'kn_graveyard' | 'kn_castle' | 'kn_town' | 'kk_forest' | 'kk_resource' | 'q_fantasy' | 'pp_qd';
export const PACK_IDS: PackId[] = ['kk_dungeon', 'kk_halloween', 'kn_survival', 'kn_graveyard', 'kn_castle', 'kn_town', 'kk_forest', 'kk_resource', 'q_fantasy', 'pp_qd'];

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
  /** Only used at `medium` (a lighter stand-in for pieces that are heavy in bulk, such as bookcases); `high` uses the full ones. */
  med?: boolean;
  /** Brightness multiplier on the instance colour (pale stone from a dark atlas). */
  boost?: number;
  /** Only used on floors of these themes (the type's other variants cover the rest). */
  themes?: ThemeId[];
}

export interface ModelProp {
  variants: ModelVariant[];
  /** Keep the procedural glow part (flames, glints) on top of the model. */
  keepGlow?: boolean;
  /** Per-instance colour: banners are cream cloth tinted to the theme's banner colours. */
  banner?: boolean;
}

const D = (node: string, s: number, o: Partial<ModelVariant> = {}): ModelVariant => ({ pack: 'kk_dungeon', node, s, ...o });
const K = (pack: 'kn_survival' | 'kn_graveyard' | 'kn_castle' | 'kn_town', node: string, s: number, o: Partial<ModelVariant> = {}): ModelVariant => ({ pack, node, s, ...o });
const H = (node: string, s: number, o: Partial<ModelVariant> = {}): ModelVariant => ({ pack: 'kk_halloween', node, s, ...o });
const Q = (node: string, s: number, o: Partial<ModelVariant> = {}): ModelVariant => ({ pack: 'q_fantasy', node, s, ...o });
const F = (node: string, s: number, o: Partial<ModelVariant> = {}): ModelVariant => ({ pack: 'kk_forest', node, s, ...o });
const R = (node: string, s: number, o: Partial<ModelVariant> = {}): ModelVariant => ({ pack: 'kk_resource', node, s, ...o });
const P = (node: string, s: number, o: Partial<ModelVariant> = {}): ModelVariant => ({ pack: 'pp_qd', node, s, ...o });
const NATURE: ThemeId[] = ['forest', 'marsh', 'peaks', 'ruin'];

/** Prop type to its model variants. A type missing here (or all variants unloaded) draws procedurally. */
export const MODEL_PROPS: Record<string, ModelProp> = {
  barrel: { variants: [D('barrel_large', 0.52), D('barrel_small', 0.9), D('barrel_small_stack', 0.55, { high: true }), Q('Barrel_Holder', 0.8, { high: true })] },
  keg: { variants: [D('keg', 0.5), D('keg_decorated', 0.42, { high: true })] },
  crate: { variants: [D('box_large', 0.62), D('crates_stacked', 0.45), D('box_small_decorated', 0.8, { high: true })] },
  banner: { variants: [D('banner_white', 0.5, { wall: 0.93, y: 0.35 }), D('banner_thin_white', 0.5, { wall: 0.93, y: 0.35 }), D('banner_patternA_white', 0.5, { wall: 0.93, y: 0.35, high: true })], banner: true },
  table: { variants: [D('table_medium', 0.8), D('table_medium_tablecloth', 0.8), Q('Table_Large', 0.6, { high: true })] },
  bunk: { variants: [D('bed_frame', 0.6, { ry: 0 }), D('bed_floor', 0.6, { high: true })] },
  gold_pile: { variants: [D('coin_stack_large', 1.0), D('coin_stack_medium', 1.2, { high: true })], keepGlow: true },
  skull_pile: { variants: [H('skull_heap', 0.5)] },
  // the baked scatter is 700 tris a piece and hell holds dozens: medium keeps the 120-triangle procedural bones
  bones: { variants: [H('bone_scatter', 0.5, { high: true })] },
  // Kenney Survival Kit and Graveyard Kit (gaps the KayKit packs leave: camp gear, anvil, urns, altar, obelisk)
  bedroll: { variants: [K('kn_survival', 'bedroll', 3.0)] },
  campfire: { variants: [K('kn_survival', 'campfire-pit', 3.3)], keepGlow: true },
  anvil: { variants: [K('kn_survival', 'workbench-anvil', 3.4)] },
  urn: { variants: [K('kn_graveyard', 'urn-round', 2.6), K('kn_graveyard', 'urn-square', 2.6, { high: true }), Q('Vase_2', 1.2, { high: true }), Q('Vase_4', 1.5, { high: true })] },
  altar: { variants: [K('kn_graveyard', 'altar-stone', 1.5)] },
  standing_stone: { variants: [K('kn_graveyard', 'pillar-obelisk', 2.2)] },
  // New prop types (dress vignettes use them)
  trunk: { variants: [D('trunk_large_A', 0.6), D('trunk_large_B', 0.6, { high: true }), D('trunk_medium_A', 0.8)] },
  coffin: { variants: [H('coffin', 0.62), H('coffin_decorated', 0.62, { high: true })] },
  gravestone: { variants: [H('grave_A', 0.62), H('grave_B', 0.62), H('gravestone', 0.8, { high: true })] },
  lantern: { variants: [H('lantern_standing', 1.4)] },

  // Richer dressing (Quaternius Fantasy Props MegaKit, KayKit Resource Bits, KayKit Forest, a Quaternius dungeon wall mount)
  // a library holds up to ~90 of them: medium draws a 255-triangle copy, high the 550 and 900-triangle ones
  bookshelf: { variants: [Q('Bookcase_2_lo', 0.8, { med: true }), Q('Bookcase_2', 0.8, { high: true }), Q('Cabinet', 0.95, { high: true })] },
  book_pile: { variants: [Q('Book_Stack_1', 1.6), Q('Book_Stack_2', 1.6), Q('BookGroup_Small_1', 1.5, { high: true }), Q('BookGroup_Small_2', 1.5, { high: true }), Q('BookGroup_Small_3', 1.5, { high: true })] },
  weapon_rack: { variants: [Q('WeaponStand', 0.85, { wall: 0.93 })] },
  cauldron: { variants: [Q('Cauldron', 1.1)] },
  cage: { variants: [Q('Cage_Small', 1.2)] },
  workbench: { variants: [Q('Workbench', 0.8)] },
  planks: { variants: [R('Wood_Planks_Stack_Medium', 0.7), R('Wood_Planks_Stack_Small', 0.9), R('Wood_Log_Stack', 0.7, { high: true })] },
  pallet: { variants: [R('Pallet_Wood_Covered_A', 0.85), R('Pallet_Wood_Covered_B', 0.85, { high: true })] },
  ingots: { variants: [R('Iron_Bars_Stack_Large', 0.8), R('Iron_Bars_Stack_Medium', 0.8), R('Copper_Bars_Stack_Large', 0.8, { high: true }), R('Gold_Bars_Stack_Small', 1.1, { high: true })] },
  sword_mount: { variants: [P('sword_mount', 0.9, { wall: 0.93, y: 1.2 })] },
  gnarled_tree: {
    variants: [
      F('Tree_1_A_Color1', 0.62, { themes: ['forest', 'ruin'] }),
      F('Tree_2_A_Color1', 0.62, { themes: ['forest', 'ruin'] }),
      F('Tree_3_A_Color1', 0.6, { themes: ['forest'], high: true }),
      F('Tree_4_A_Color1', 0.6, { themes: ['forest', 'ruin'], high: true }),
      F('Tree_Bare_1_A_Color1', 0.75, { themes: ['marsh', 'peaks', 'ruin'] }),
      F('Tree_Bare_2_A_Color1', 0.7, { themes: ['marsh', 'peaks'] }),
      F('Tree_2_A_Color1', 0.55, { themes: ['marsh'] }),
    ],
  },
  bush: { variants: [F('Bush_3_A_Color1', 1.1, { themes: NATURE }), F('Bush_2_A_Color1', 1.6, { themes: NATURE }), F('Bush_4_A_Color1', 1.5, { themes: NATURE, high: true })] },
  boulder: { variants: [F('Rock_1_K_Color1', 0.42), F('Rock_3_R_Color1', 0.32), F('Rock_3_A_Color1', 1.6, { high: true })] },

  // Landmarks (one per floor, see src/gen/dress.ts)
  lm_tent: { variants: [K('kn_survival', 'war_tent', 1)], keepGlow: true },
  lm_mausoleum: { variants: [K('kn_graveyard', 'mausoleum', 1.6)] },
  // lm_obelisk: drawn procedurally (propsLandmarks.ts); the Kenney monolith read as a dark navy box
  lm_fountain: { variants: [K('kn_town', 'fountain-round-detail', 1.6, { boost: 1.5 }), K('kn_town', 'fountain-square', 1.6, { high: true })] },
  lm_siege: { variants: [K('kn_castle', 'siege-catapult', 1.9), K('kn_castle', 'siege-trebuchet', 1.8), K('kn_castle', 'siege-ballista', 2.0, { high: true })] },
  lm_reading: { variants: [Q('rotunda', 1)], keepGlow: true },
  lm_works: { variants: [Q('foundry_works', 1)], keepGlow: true },
  lm_statue: { variants: [P('statue_plinth', 1.2, { boost: 1.3 })] },
  lm_cauldron: { variants: [Q('cauldron_fire', 0.9)], keepGlow: true },
  lm_hoard: { variants: [{ pack: 'kk_dungeon', node: 'hoard', s: 0.6 }] },
  lm_great_tree: { variants: [F('stone_ring', 1)] },
  lm_dead_tree: { variants: [H('fen_tree', 1, { boost: 1.8 })], keepGlow: true },
  lm_cairn: { variants: [F('cairn', 0.75)] },
};

/** Per-theme multiplier on the models' colours (they are warm wood and cool grey stone); 0xffffff leaves them alone. */
export const MODEL_TINT: Record<ThemeId, number> = {
  warrens: 0xeedcc4,
  crypt: 0xd4d8e4,
  sewers: 0xb4c2ac,
  fungal: 0xb4c0c8,
  hold: 0xf0e2cc,
  library: 0xe8dcc8,
  depths: 0xc4c8dc,
  foundry: 0xe8c0a0,
  ice: 0xd0e2ff,
  ruin: 0xc2cdc0,
  hell: 0xd8a090,
  lair: 0xe0c8aa,
  forest: 0xc0d0aa,
  marsh: 0xbccaa8,
  drowned: 0xc4dcd4,
  peaks: 0xdfe3f0,
  necropolis: 0xf0dcb8,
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
  drowned: [0x2a6a6a, 0x3a5a4a],
  peaks: [0x2a4a8a, 0x8a2a2a],
  necropolis: [0x2a6a6a, 0x8a3a22],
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
const packLoads = new Map<PackId, Promise<boolean>>();
let manifestLoad: Promise<Record<string, { url: string }>> | null = null;

/** True once every pack is available (loaded or injected). */
export function propModelsReady(): boolean {
  return PACK_IDS.every((id) => packs.has(id));
}

/** True once these packs are available. */
export function packsReady(ids: Iterable<PackId>): boolean {
  for (const id of ids) if (!packs.has(id)) return false;
  return true;
}

/**
 * The packs a floor needs: those of the model variants usable at this quality and theme for the prop types the floor
 * actually holds (`types`). A floor fetches only these, not all of them.
 */
export function packsFor(types: Iterable<string>, quality: QualityLevel, theme?: ThemeId): PackId[] {
  if (quality === 'low' || !enabled) return [];
  const out = new Set<PackId>();
  for (const t of new Set(types)) {
    const mp = MODEL_PROPS[t];
    if (!mp) continue;
    for (const v of mp.variants) if ((quality === 'high' ? !v.med : !v.high) && (!theme || !v.themes || v.themes.includes(theme))) out.add(v.pack);
  }
  return [...out];
}

/** Called each time a batch of packs has become available. Returns an unsubscribe function. */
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
  packLoads.clear();
  manifestLoad = null;
}

/** Fetch the props manifest and the named pack files (default: all). Resolves true when all of them are loaded; false on any failure (stand-ins stay). */
export function loadPropModels(base = '', ids: readonly PackId[] = PACK_IDS): Promise<boolean> {
  if (packsReady(ids)) return Promise.resolve(true);
  if (typeof fetch !== 'function' || typeof document === 'undefined') return Promise.resolve(false);
  const rel = (p: string): string => new URL(base + p, document.baseURI).href;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  manifestLoad ??= fetch(rel('assets/props/manifest.json')).then(async (res) => {
    if (!res.ok) throw new Error(`props manifest ${res.status}`);
    return ((await res.json()) as { packs: Record<string, { url: string }> }).packs;
  });
  const manifest = manifestLoad;
  const one = (id: PackId): Promise<boolean> => {
    let p = packLoads.get(id);
    if (!p) {
      p = (async () => {
        const entry = (await manifest)[id];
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
        return true;
      })().catch((err) => {
        console.warn(`[render] prop pack ${id} failed to load; procedural props stay`, err);
        packLoads.delete(id);
        manifestLoad = null;
        return false;
      });
      packLoads.set(id, p);
    }
    return p;
  };
  return Promise.all(ids.map(one)).then((r) => {
    variantCache.clear();
    for (const l of [...listeners]) l();
    return r.every(Boolean);
  });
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
export function activeVariants(type: string, quality: QualityLevel, theme?: ThemeId): ModelVariant[] {
  if (quality === 'low' || !enabled) return [];
  const mp = MODEL_PROPS[type];
  if (!mp) return [];
  return mp.variants.filter((v) => (quality === 'high' ? !v.med : !v.high) && (!theme || !v.themes || v.themes.includes(theme)) && packs.get(v.pack)?.nodes.has(v.node));
}

const _c = new Color();
/** Linear-space RGB multiplier for a theme (and banner colour) to fold into the instance colour. */
export function tintRgb(theme: ThemeId, banner: number | null, out: [number, number, number]): void {
  _c.setHex(banner ?? MODEL_TINT[theme] ?? 0xffffff, SRGBColorSpace);
  out[0] = _c.r;
  out[1] = _c.g;
  out[2] = _c.b;
}

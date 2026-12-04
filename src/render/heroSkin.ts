import { CanvasTexture, type Material, type Mesh, type Object3D, type Texture } from 'three';

/**
 * Hero skin tone. The hero rigs (hero_knight, hero_barbarian, hero_rogue, hero_rogue_bow, hero_mage) are painted from one
 * palette texture each: an 8 x 4 grid of vertical gradient swatches, with the head, hands and any bare skin on the peach swatch(es).
 * A tone is applied by repainting those swatches on a private copy of the texture (keeping each swatch's own shading), so only
 * skin changes: armour, cloth, hair and weapons use other swatches and are never touched, and armour dressing (src/render/modelCache.ts)
 * cannot paint over skin it does not reach.
 */

const COLS = 8;
const ROWS = 4;

/** The skin swatches ([column, row]) of each rig's texture. */
const SKIN_CELLS: Record<string, [number, number][]> = {
  hero_knight: [[0, 0]],
  hero_barbarian: [[0, 0]],
  hero_rogue: [[0, 0]],
  hero_rogue_bow: [[0, 0]],
  // The mage's hands are bare: they sit on the peach swatch in the third row.
  hero_mage: [[0, 0], [7, 2]],
};

/** The hair swatch: every rig paints the hair on the head's second swatch (colour and brightness vary per rig). */
const HAIR_CELLS: [number, number][] = [[1, 0]];

/** The rig key ("hero_rogue_bow") in a model url, if it is one of the hero rigs. */
export function heroRigOf(url: string): string | undefined {
  return /hero_(knight|barbarian|rogue_bow|rogue|mage)\.glb/.exec(url)?.[0].replace(/\.glb$/, '');
}

const lum = (r: number, g: number, b: number): number => 0.299 * r + 0.587 * g + 0.114 * b;

/** A copy of `src` with each group's swatches recoloured to its tone, each pixel keeping its brightness relative to the swatch's middle. */
export function paintedTexture(src: Texture, groups: { cells: [number, number][]; tone: number }[]): CanvasTexture | null {
  const img = src.image as CanvasImageSource & { width?: number; height?: number };
  const w = img?.width ?? 0;
  const h = img?.height ?? 0;
  if (!w || !h || typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    const cw = Math.floor(w / COLS);
    const ch = Math.floor(h / ROWS);
    // Canvas pixels are sRGB bytes, so each hex is used directly.
    for (const { cells, tone } of groups) {
      const R = (tone >> 16) & 255;
      const G = (tone >> 8) & 255;
      const B = tone & 255;
      for (const [col, row] of cells) {
        const x0 = col * cw;
        const y0 = row * ch;
        const data = ctx.getImageData(x0, y0, cw, ch);
        const d = data.data;
        const mid = (Math.floor(ch / 2) * cw + Math.floor(cw / 4)) * 4;
        const ref = Math.max(1, lum(d[mid]!, d[mid + 1]!, d[mid + 2]!));
        for (let i = 0; i < d.length; i += 4) {
          const f = Math.min(1.45, Math.max(0.55, lum(d[i]!, d[i + 1]!, d[i + 2]!) / ref));
          d[i] = Math.min(255, R * f);
          d[i + 1] = Math.min(255, G * f);
          d[i + 2] = Math.min(255, B * f);
        }
        ctx.putImageData(data, x0, y0);
      }
    }
    const tex = new CanvasTexture(canvas);
    tex.flipY = src.flipY;
    tex.colorSpace = src.colorSpace;
    tex.wrapS = src.wrapS;
    tex.wrapT = src.wrapT;
    tex.magFilter = src.magFilter;
    tex.minFilter = src.minFilter;
    tex.anisotropy = src.anisotropy;
    return tex;
  } catch {
    return null;
  }
}

/** Repaints the rig's skin swatches in `tone` on every mesh under `root` that uses the rig's texture (materials must already be private clones). Returns what to dispose, or null if nothing was repainted. */
export function applyHeroSkin(root: Object3D, rig: string, tone: number, hair?: number): { dispose(): void } | null {
  const cells = SKIN_CELLS[rig];
  if (!cells) return null;
  let source: Texture | undefined;
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || source) return;
    if (!/head$/i.test(mesh.name)) return;
    const first = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as (Material & { map?: Texture | null }) | undefined;
    source = first?.map ?? undefined;
  });
  if (!source) return null;
  const painted = paintedTexture(source, [{ cells, tone }, ...(hair !== undefined ? [{ cells: HAIR_CELLS, tone: hair }] : [])]);
  if (!painted) return null;
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const std = m as Material & { map?: Texture | null };
      if (std.map === source) {
        std.map = painted;
        std.needsUpdate = true;
      }
    }
  });
  return { dispose: () => painted.dispose() };
}

import { Box3, Color, Group, Mesh, MeshLambertMaterial } from 'three';
import type { Figure } from './standins';
import { applyMaterialRecipe, MATERIAL_TUNING, OBJECT_MATERIAL } from './materials';
import { packTexture, variantGeometry, type ModelVariant, type PackId } from './propModels';

/**
 * Attackable objects (src/core/objects.ts) drawn with the real prop models of the KayKit and Quaternius packs instead of the procedural
 * stand-ins in standins.ts, where one fits: a keg, a crate, a coffin, a cage, a vase, a plinth. The stand-in shows first (and stays on the
 * low tier or if the pack does not load); the entity manager swaps this figure in once the pack is there. Kinds with no match in the
 * packs (jars, coil, pod, egg sac, soul and canopic jars, the web bundle) keep their stand-ins.
 */

export interface ObjectModel {
  variant: ModelVariant;
  /** How much of the kind's tint is multiplied into the model's colours (0..1). */
  tintMix: number;
  /** Self-lit share of the tint (0 = none): volatile and hatching objects glow a little so they read at a glance. */
  glow: number;
}

/** Model key (`ObjectKindDef.model`) to the pack model. */
export const OBJECT_MODELS: Record<string, ObjectModel> = {
  obj_keg: { variant: { pack: 'kk_dungeon', node: 'keg_decorated', s: 0.44 }, tintMix: 0.3, glow: 0.22 },
  obj_crate: { variant: { pack: 'kk_dungeon', node: 'crates_stacked', s: 0.45 }, tintMix: 0.2, glow: 0 },
  obj_coffin: { variant: { pack: 'kk_halloween', node: 'coffin', s: 0.62 }, tintMix: 0.1, glow: 0 },
  obj_sarcophagus: { variant: { pack: 'kn_graveyard', node: 'altar-stone', s: 1.5 }, tintMix: 0.35, glow: 0.12 },
  obj_cage: { variant: { pack: 'q_fantasy', node: 'Cage_Small', s: 1.2 }, tintMix: 0.3, glow: 0 },
  obj_urn: { variant: { pack: 'q_fantasy', node: 'Vase_2', s: 1.2 }, tintMix: 0.2, glow: 0 },
  obj_frost_urn: { variant: { pack: 'q_fantasy', node: 'Vase_4', s: 1.5 }, tintMix: 0.55, glow: 0.3 },
};

export const objectModel = (key: string): ObjectModel | undefined => OBJECT_MODELS[key];

/** The figure for an object model key once its pack has loaded, or null (use the stand-in). */
export function buildObjectFigure(key: string, tint: number | undefined): Figure | null {
  const om = OBJECT_MODELS[key];
  if (!om) return null;
  const geo = variantGeometry(om.variant);
  if (!geo) return null;
  const mat = new MeshLambertMaterial({ map: packTexture(om.variant.pack) });
  const t = new Color(tint ?? 0xffffff);
  mat.color.setRGB(1, 1, 1).lerp(t, om.tintMix);
  if (om.glow > 0) mat.emissive.copy(t).multiplyScalar(om.glow);
  const root = new Group();
  const body = new Mesh(geo, mat);
  root.add(body);
  const wear = MATERIAL_TUNING.enabled ? OBJECT_MATERIAL[key] : undefined;
  if (wear) applyMaterialRecipe(root, wear.recipe, { seed: key, mix: wear.mix });
  const height = Math.max(0.4, new Box3().setFromObject(root).max.y);
  // The geometry is shared and cached by the prop pack code: only the material is ours to dispose.
  return { root, parts: { body }, materials: [mat], height, kind: 'blob', dispose() { mat.dispose(); } };
}

export const objectPack = (key: string): PackId | undefined => OBJECT_MODELS[key]?.variant.pack;

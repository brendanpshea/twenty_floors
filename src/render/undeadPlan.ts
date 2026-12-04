import type { MonsterDef } from '../core/types';
import { hashString, seededRandom } from './variation';

/**
 * Undead variety, pure part: which eye colour, wear pieces, missing parts and (for the monsters that share the one ghost model) which
 * silhouette a creature gets. Everything is a table plus a seeded draw by creature id, so a resumed floor shows the same bones.
 * `ModelCache` builds the result (src/render/undeadWear.ts): eye glow on the rig's eye materials or small emissive spheres on the head,
 * rags, rusted scraps and cobwebs on bones, grave dirt in the body shader, a hidden jaw or arm, trailing wisps.
 */
export const UNDEAD_TUNING = {
  /** Master off switch (eyes, wear, missing parts, dirt, silhouettes and trails). */
  enabled: true,
  eyes: true,
  /** Glow strength of rig eye materials; fallback eye spheres use it too. */
  eyeStrength: 1.5,
  wear: true,
  /** Chance of a second wear piece. */
  wearSecond: 0.4,
  /** Chance of grave dirt on a body (the shader darkens the lower third). */
  dirt: 0.75,
  dirtStrength: 0.55,
  missing: true,
  /** Chance a skeleton loses its jaw or an arm, a zombie or ghoul a forearm (never bosses or named creatures). */
  missingChance: 0.2,
  silhouette: true,
  trails: true,
  /** Tiers that draw the trailing wisps (the strands animate in the vertex shader). */
  trailTiers: { low: false, medium: true, high: true } as Record<'low' | 'medium' | 'high', boolean>,
};

/** Eye glow per monster id (every undead has one; see the data test). */
export const EYE_COLOURS: Record<string, number> = {
  skeleton: 0x9ff4ff,
  zombie: 0xd8c43a,
  shadow: 0xd4d8e8,
  ghoul: 0x7ee854,
  ghast: 0xa6f040,
  wight: 0x8cc8ff,
  mummy: 0xffb030,
  ghost: 0xe0f0ff,
  specter: 0xa878ff,
  minotaur_skeleton: 0xffa23c,
  ogre_zombie: 0xd8c43a,
  swarm_of_crawling_claws: 0x9ff4ff,
  wraith: 0xb45cff,
  vampire_spawn: 0xff3a3a,
  vampire: 0xff2222,
  will_o_wisp: 0x9affb8,
  mummy_lord: 0xffc43c,
  lich: 0x58ffd8,
  grave_champion: 0x9ff4ff,
  dread_captain: 0xff7050,
  wight_lord: 0x78b4ff,
  bone_colossus: 0xeaf2ff,
  banshee_queen: 0xc898ff,
  death_knight: 0xff5a1c,
  // Not undead, but on the shared ghost model.
  cloaker: 0xff4868,
  invisible_stalker: 0xbfe8ff,
  rug_of_smothering: 0xffa040,
};

export type WearId = 'rags_chest' | 'rags_hips' | 'rust_pauldron' | 'rust_greave' | 'cobweb';
export type UndeadFamily = 'skeleton' | 'zombie' | 'armoured' | 'mummy' | 'ghost' | 'other';

const FAMILY: Record<string, UndeadFamily> = {
  skeleton: 'skeleton',
  minotaur_skeleton: 'skeleton',
  bone_colossus: 'skeleton',
  zombie: 'zombie',
  ghoul: 'zombie',
  ghast: 'zombie',
  ogre_zombie: 'zombie',
  wight: 'armoured',
  grave_champion: 'armoured',
  dread_captain: 'armoured',
  wight_lord: 'armoured',
  death_knight: 'armoured',
  vampire: 'armoured',
  vampire_spawn: 'armoured',
  lich: 'armoured',
  mummy: 'mummy',
  mummy_lord: 'mummy',
};

export const WEAR_POOLS: Record<UndeadFamily, readonly { id: WearId; weight: number }[]> = {
  skeleton: [
    { id: 'rags_hips', weight: 3 },
    { id: 'rust_pauldron', weight: 2 },
    { id: 'rust_greave', weight: 1.5 },
    { id: 'rags_chest', weight: 1 },
    { id: 'cobweb', weight: 1.2 },
  ],
  zombie: [
    { id: 'rags_chest', weight: 3 },
    { id: 'rags_hips', weight: 3 },
    { id: 'rust_pauldron', weight: 0.8 },
    { id: 'cobweb', weight: 0.6 },
  ],
  armoured: [
    { id: 'rust_pauldron', weight: 2 },
    { id: 'rags_hips', weight: 2 },
    { id: 'rust_greave', weight: 1 },
    { id: 'cobweb', weight: 1.2 },
  ],
  mummy: [
    { id: 'rags_chest', weight: 2 },
    { id: 'rags_hips', weight: 2 },
    { id: 'cobweb', weight: 2.5 },
  ],
  ghost: [],
  other: [],
};

/** A fan of ribbon strands hanging from a bone, in units of the figure's height. */
export interface TrailSpec {
  bone: 'head' | 'chest' | 'hips';
  /** Anchor relative to the bone, as a fraction of the figure height (y up, z forward). */
  y: number;
  z: number;
  count: number;
  /** Length of the longest strand and the strand width at the top. */
  len: number;
  width: number;
  /** Half width of the fan, and how far the strands lean backwards. */
  spread: number;
  tilt: number;
  /** Sway amplitude at the tip and sway speed (radians per second). */
  sway: number;
  speed: number;
  color: number;
  /** Opacity at the top of the strand (it fades to nothing at the tip). */
  alpha: number;
}

export interface Silhouette {
  /** Horizontal and vertical stretch on top of the visual's scale. */
  width: number;
  height: number;
  /** Overrides the figure's base opacity. */
  opacity?: number;
  /** Tall pointed hood on the head. */
  cowl?: { color: number; height: number; radius: number };
  trails?: TrailSpec[];
  /** Animated alpha shimmer on the body (the elemental look) for flickering things. */
  shimmer?: boolean;
  /** Ghost bone tint, multiplied on top of the visual's tint (0xffffff = none). */
  tint?: number;
}

/**
 * One distinct look per monster id on the shared ghost model. Read at game zoom: wraith tall and hooded with a ragged hem, shadow thin and
 * low with smoke, specter a wide wispy flare, ghost long flowing hair, will-o'-wisp small and flickering, cloaker a flat winged cloak,
 * invisible stalker nearly clear with wind strands, the rug a flat sheet.
 */
export const SHARED_LOOKS: Record<string, Silhouette> = {
  shadow: {
    width: 0.78,
    height: 0.82,
    opacity: 0.62,
    trails: [{ bone: 'chest', y: -0.2, z: -0.04, count: 5, len: 0.42, width: 0.1, spread: 0.12, tilt: 0.45, sway: 0.07, speed: 2.2, color: 0x14101c, alpha: 0.8 }],
  },
  ghost: {
    width: 1,
    height: 1.05,
    opacity: 0.6,
    trails: [
      { bone: 'head', y: 0.02, z: -0.16, count: 8, len: 0.8, width: 0.05, spread: 0.34, tilt: 0.3, sway: 0.09, speed: 1.4, color: 0xe6f0ff, alpha: 0.75 },
      { bone: 'chest', y: -0.2, z: 0, count: 4, len: 0.3, width: 0.09, spread: 0.12, tilt: 0.25, sway: 0.05, speed: 1.1, color: 0xcfe0f4, alpha: 0.55 },
    ],
  },
  specter: {
    width: 1.3,
    height: 0.78,
    opacity: 0.5,
    trails: [{ bone: 'chest', y: -0.2, z: 0, count: 8, len: 0.34, width: 0.12, spread: 0.3, tilt: 0.1, sway: 0.08, speed: 1.7, color: 0xcfe0ff, alpha: 0.65 }],
  },
  wraith: {
    width: 0.88,
    height: 1.22,
    opacity: 0.85,
    cowl: { color: 0x2a1c3c, height: 0.3, radius: 0.26 },
    trails: [{ bone: 'chest', y: -0.2, z: -0.02, count: 9, len: 0.52, width: 0.09, spread: 0.22, tilt: 0.22, sway: 0.06, speed: 1.5, color: 0x201430, alpha: 0.95 }],
  },
  will_o_wisp: {
    width: 0.7,
    height: 0.8,
    opacity: 0.8,
    shimmer: true,
    trails: [{ bone: 'chest', y: -0.2, z: -0.05, count: 3, len: 0.7, width: 0.12, spread: 0.06, tilt: 0.5, sway: 0.1, speed: 4.5, color: 0xa0ffc0, alpha: 0.7 }],
  },
  cloaker: {
    width: 1.5,
    height: 0.6,
    opacity: 1,
    trails: [
      { bone: 'chest', y: 0.12, z: -0.02, count: 3, len: 0.5, width: 0.22, spread: 0.42, tilt: 0.12, sway: 0.04, speed: 1.6, color: 0x120c18, alpha: 1 },
    ],
  },
  invisible_stalker: {
    width: 0.9,
    height: 1.1,
    opacity: 0.26,
    trails: [{ bone: 'chest', y: -0.2, z: -0.03, count: 5, len: 0.45, width: 0.06, spread: 0.18, tilt: 0.4, sway: 0.09, speed: 3, color: 0xd8f0ff, alpha: 0.5 }],
  },
  rug_of_smothering: { width: 1.6, height: 0.28, opacity: 1 },
};

export interface UndeadPlan {
  family: UndeadFamily;
  eye?: { color: number; strength: number };
  wear: WearId[];
  /** A hidden part: the jaw mesh, an arm mesh, or a forearm bone scaled away. */
  missing: 'jaw' | 'armL' | 'armR' | null;
  /** Grave dirt in the body shader. */
  dirt: boolean;
  silhouette?: Silhouette;
}

export const familyOf = (defId: string): UndeadFamily => FAMILY[defId] ?? 'other';

/** The plan for a creature, or null when it is neither undead nor on the shared ghost model (or the whole thing is off). Pure and seeded. */
export function undeadPlanFor(def: MonsterDef | undefined, id: string, unique: boolean, tuning = UNDEAD_TUNING): UndeadPlan | null {
  if (!tuning.enabled || !def) return null;
  const undead = def.type === 'undead';
  const sil = tuning.silhouette ? SHARED_LOOKS[def.id] : undefined;
  if (!undead && !sil) return null;
  const r = seededRandom(hashString(`undead:${id}`));
  const family = undead ? (FAMILY[def.id] ?? 'other') : 'other';
  const eyeColor = EYE_COLOURS[def.id];
  const plan: UndeadPlan = {
    family,
    eye: tuning.eyes && eyeColor !== undefined ? { color: eyeColor, strength: tuning.eyeStrength } : undefined,
    wear: [],
    missing: null,
    dirt: false,
    silhouette: sil,
  };
  if (!undead) return plan;
  if (tuning.wear) {
    const pool = WEAR_POOLS[family];
    let want = 1 + (r() < tuning.wearSecond ? 1 : 0);
    const picked: WearId[] = [];
    while (want-- > 0) {
      const open = pool.filter((o) => !picked.includes(o.id));
      const total = open.reduce((s, o) => s + o.weight, 0);
      if (total <= 0) break;
      let x = r() * total;
      picked.push((open.find((o) => (x -= o.weight) < 0) ?? open[open.length - 1]!).id);
    }
    plan.wear = picked;
  }
  plan.dirt = family === 'zombie' || family === 'skeleton' || family === 'armoured' || family === 'mummy' ? r() < tuning.dirt : false;
  if (tuning.missing && !unique && (family === 'skeleton' || family === 'zombie') && r() < tuning.missingChance) {
    const side = r() < 0.5 ? 'armL' : 'armR';
    plan.missing = family === 'skeleton' && r() < 0.5 ? 'jaw' : side;
  }
  return plan;
}

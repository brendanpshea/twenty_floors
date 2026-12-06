import type { DecalId } from './decals';
import type { DamageType, ObjectInfo, ThemeId } from './types';

/**
 * Attackable objects (HOUSE RULES, built on the DMG's "Objects" rules): kegs and jars, egg sacs and sarcophagi, and a boss's soul jars.
 * Everything that can be tuned lives in this file (OBJECT_TUNING and OBJECT_KINDS); `OBJECT_TUNING.enabled` is the master switch (off:
 * no floor has any object and every fight is as it was). The rules are in src/rules/combat.ts (an object is a Creature of faction
 * 'object': it has no turn, is not in the initiative, never counts as an enemy for the end of a fight, and only the hero's side may
 * target it), the numbers and creatures in src/rules/objects.ts, the placement in src/gen/objects.ts.
 *
 * DMG object rules kept close: Armor Class by material (glass or crystal 13, wood or bone 15, stone 17, iron 19), hit points by size and
 * fragility (small fragile 2, small resilient 5, medium fragile 4, medium resilient 18, large fragile 5, large resilient 27), immune to
 * poison and psychic damage and to every condition, no saving throws (an area simply damages it: it fails them all).
 */

/** What an object does when it falls (or stands). */
export type ObjectClass = ObjectInfo['cls'];

export type ObjectMaterial = 'glass' | 'crystal' | 'wood' | 'bone' | 'stone' | 'iron';

/** Armor Class by material (DMG, "Objects"). */
export const MATERIAL_AC: Record<ObjectMaterial, number> = { glass: 13, crystal: 13, wood: 15, bone: 15, stone: 17, iron: 19 };

/** Hit points by size and fragility (DMG, "Objects", averaged). */
export const OBJECT_HP: Record<'small' | 'medium' | 'large', { fragile: number; resilient: number }> = {
  small: { fragile: 2, resilient: 5 },
  medium: { fragile: 4, resilient: 18 },
  large: { fragile: 5, resilient: 27 },
};

export interface ObjectKindDef {
  id: string;
  label: string;
  cls: ObjectClass;
  material: ObjectMaterial;
  size: 'small' | 'medium' | 'large';
  fragile: boolean;
  /** The model key the renderer draws (a procedural stand-in; see src/render/standins.ts). */
  model: string;
  /** 0xRRGGBB tint of the model. */
  tint: number;
  /** Themes whose rooms may hold one (volatile and spawner kinds). */
  themes: ThemeId[];
  /** Volatile: the burst. The dice are d6s (`diceBase` + floor(depth / `dicePerDepth`)), the save Dexterity (DC `dcBase` + floor(depth / `dcDepthDiv`)), half on a success. */
  burst?: { type: DamageType; radius: 1 | 2; diceBase: number; dicePerDepth: number; label: string; after?: 'burning' | 'ice' | 'cloud' | 'corrode' };
  /** Volatile: these damage types set it off at once (a keg: any fire at all). */
  ignites?: DamageType[];
  /** Spawner: 'hatching' kinds break open on their own after `rounds`; 'sealed' kinds only when broken. The creatures come from `pool`, best that fits the budget share first. */
  spawn?: { pool: string[]; rounds?: number; share: number; max: number; verb: string };
  /** Anchor: the boss it serves and what each standing one gives it. */
  anchor?: { boss: string; boon: 'regen' | 'resist'; regen?: number; hpPerDepth: number };
  /** The tooltip line ("Powder keg: explodes (fire)"). */
  tip: string;
}

export const OBJECT_TUNING = {
  /** Master switch: off, no floor has any object. */
  enabled: true,
  /** Floors shallower than this have none (floor 1 is the solo floor). */
  minDepth: 2,
  /** Volatile objects per floor: [min, max] by depth band (floors up to `upTo`). */
  volatilePerFloor: [{ upTo: 4, count: [2, 3] }, { upTo: 20, count: [3, 5] }] as { upTo: number; count: [number, number] }[],
  /** Per ordinary combat room: the chance it holds one volatile object (until the floor's count is used up), and a second one nearby. */
  volatileRoomChance: 0.5,
  /** Of the spawners a floor gets, about this share are HIDDEN ones: they look like plain dressing (no warning, no flag) and release their creatures when broken, even by a stray area spell. */
  hiddenShare: 0.34,
  /** Spawner objects per floor (from `spawnerMinDepth`): [min, max]. */
  spawnerPerFloor: [1, 2] as [number, number],
  spawnerMinDepth: 3,
  /** Anchors: per boss room [min, max]. */
  anchorsPerRoom: [2, 3] as [number, number],
  /** Volatile burst: Dexterity save DC = dcBase + floor(depth / dcDepthDiv); damage multiplier on the dice. */
  dcBase: 12,
  dcDepthDiv: 6,
  damageScale: 1,
  /** A released or hatched creature costs about this share of a combat room's budget (the kind's `share` times this). */
  spawnShareScale: 1,
  /** Anchors: how much the boon is worth (a multiplier on the kind's regen). 0 turns the boon off while the jars still stand. */
  anchorBoon: 1,
};

const GLOW = { fire: 0xd8602a, acid: 0x8ac048, cold: 0x7cc8e8, lightning: 0xd8d84a, poison: 0x9a6ac8 };

export const OBJECT_KINDS: ObjectKindDef[] = [
  // ------------------------------------------------------------------ volatile: they burst when broken
  { id: 'powder_keg', label: 'Powder keg', cls: 'volatile', material: 'wood', size: 'medium', fragile: true, model: 'obj_keg', tint: GLOW.fire, themes: ['warrens', 'hold', 'depths', 'foundry', 'ruin', 'hell', 'sewers'], burst: { type: 'fire', radius: 2, diceBase: 1, dicePerDepth: 2, label: 'Powder keg', after: 'burning' }, ignites: ['fire'], tip: 'Powder keg: explodes (fire). Any fire sets it off.' },
  { id: 'alchemist_jar', label: "Alchemist's jar", cls: 'volatile', material: 'glass', size: 'small', fragile: true, model: 'obj_jar', tint: GLOW.acid, themes: ['library', 'crypt', 'sewers', 'fungal', 'necropolis', 'hold'], burst: { type: 'acid', radius: 1, diceBase: 1, dicePerDepth: 2, label: "Alchemist's jar", after: 'corrode' }, tip: "Alchemist's jar: bursts (acid)." },
  { id: 'frost_urn', label: 'Frost urn', cls: 'volatile', material: 'stone', size: 'medium', fragile: true, model: 'obj_frost_urn', tint: GLOW.cold, themes: ['ice', 'peaks', 'library', 'crypt', 'drowned'], burst: { type: 'cold', radius: 2, diceBase: 1, dicePerDepth: 2, label: 'Frost urn', after: 'ice' }, tip: 'Frost urn: shatters in a freezing burst (cold).' },
  { id: 'lightning_coil', label: 'Lightning coil', cls: 'volatile', material: 'iron', size: 'medium', fragile: false, model: 'obj_coil', tint: GLOW.lightning, themes: ['foundry', 'peaks', 'library', 'hell'], burst: { type: 'lightning', radius: 2, diceBase: 1, dicePerDepth: 2, label: 'Lightning coil' }, ignites: ['lightning'], tip: 'Lightning coil: discharges (lightning) when broken or struck by lightning.' },
  { id: 'spore_pod', label: 'Spore pod', cls: 'volatile', material: 'wood', size: 'small', fragile: true, model: 'obj_pod', tint: GLOW.poison, themes: ['fungal', 'marsh', 'forest', 'sewers', 'drowned'], burst: { type: 'poison', radius: 2, diceBase: 1, dicePerDepth: 2, label: 'Spore pod', after: 'cloud' }, tip: 'Spore pod: bursts in a cloud of spores (poison).' },
  // ------------------------------------------------------------------ spawners: they release enemies
  { id: 'egg_sac', label: 'Egg sac', cls: 'hatching', material: 'bone', size: 'medium', fragile: true, model: 'obj_egg', tint: 0xdde8a8, themes: ['fungal', 'forest', 'marsh', 'warrens', 'depths', 'ruin'], spawn: { pool: ['giant_spider', 'ettercap', 'phase_spider', 'drider'], rounds: 3, share: 0.35, max: 3, verb: 'hatches' }, tip: 'Egg sac: hatches spiders unless it is destroyed first.' },
  { id: 'summoning_idol', label: 'Summoning idol', cls: 'hatching', material: 'stone', size: 'medium', fragile: false, model: 'obj_idol', tint: 0xa04838, themes: ['hell', 'foundry', 'library', 'ruin', 'hold'], spawn: { pool: ['imp', 'magma_mephit', 'hell_hound', 'bearded_devil', 'barbed_devil', 'vrock'], rounds: 3, share: 0.35, max: 3, verb: 'calls forth' }, tip: 'Summoning idol: calls forth fiends unless it is destroyed first.' },
  { id: 'sarcophagus', label: 'Sealed sarcophagus', cls: 'sealed', material: 'stone', size: 'large', fragile: false, model: 'obj_sarcophagus', tint: 0x8a8070, themes: ['crypt', 'necropolis', 'ruin', 'drowned', 'library'], spawn: { pool: ['skeleton', 'ghoul', 'ghast', 'wight', 'wraith', 'vampire_spawn'], share: 0.45, max: 3, verb: 'opens' }, tip: 'Sealed sarcophagus: breaking it lets the dead out.' },
  { id: 'cage', label: 'Locked cage', cls: 'sealed', material: 'iron', size: 'medium', fragile: false, model: 'obj_cage', tint: 0x6a6a72, themes: ['warrens', 'hold', 'forest', 'depths', 'peaks', 'ice'], spawn: { pool: ['wolf', 'dire_wolf', 'tiger', 'saber_toothed_tiger', 'giant_ape'], share: 0.45, max: 2, verb: 'bursts open' }, tip: 'Locked cage: something is inside. Tap to try the lock.' },
  // ------------------------------------------------------------------ hidden spawners: plain dressing with something inside (never flagged, never warned about)
  { id: 'plain_sarcophagus', label: 'Sarcophagus', cls: 'hidden', material: 'stone', size: 'large', fragile: false, model: 'obj_coffin', tint: 0x8a8070, themes: ['crypt', 'necropolis', 'ruin', 'drowned', 'library'], spawn: { pool: ['skeleton', 'ghoul', 'ghast', 'wight', 'wraith', 'vampire_spawn'], share: 0.45, max: 3, verb: 'bursts open' }, tip: 'Sarcophagus' },
  { id: 'plain_crate', label: 'Crate', cls: 'hidden', material: 'wood', size: 'medium', fragile: true, model: 'obj_crate', tint: 0x9a7a4a, themes: ['warrens', 'hold', 'depths', 'sewers', 'foundry', 'hell'], spawn: { pool: ['giant_rat', 'wolf', 'bugbear_warrior', 'ogre', 'hell_hound', 'barbed_devil'], share: 0.4, max: 3, verb: 'bursts open' }, tip: 'Crate' },
  { id: 'plain_urn', label: 'Urn', cls: 'hidden', material: 'stone', size: 'small', fragile: true, model: 'obj_urn', tint: 0xb0a090, themes: ['crypt', 'necropolis', 'library', 'ice', 'peaks', 'marsh', 'drowned'], spawn: { pool: ['specter', 'shadow', 'ghost', 'wraith', 'banshee_queen'], share: 0.4, max: 2, verb: 'cracks open' }, tip: 'Urn' },
  { id: 'web_bundle', label: 'Web bundle', cls: 'hidden', material: 'bone', size: 'medium', fragile: true, model: 'obj_cocoon', tint: 0xd8d8cc, themes: ['fungal', 'forest', 'marsh', 'warrens', 'depths', 'ruin'], spawn: { pool: ['giant_spider', 'ettercap', 'phase_spider', 'drider'], share: 0.4, max: 3, verb: 'splits open' }, tip: 'Web bundle' },
  // ------------------------------------------------------------------ anchors: a boss draws strength from them
  { id: 'soul_jar', label: 'Soul jar', cls: 'anchor', material: 'crystal', size: 'small', fragile: false, model: 'obj_soul_jar', tint: 0x9ad0c0, themes: [], anchor: { boss: 'lich', boon: 'regen', regen: 10, hpPerDepth: 1 }, tip: 'Soul jar: the lich regains 10 HP a turn for each one that stands.' },
  { id: 'canopic_jar', label: 'Canopic jar', cls: 'anchor', material: 'stone', size: 'small', fragile: false, model: 'obj_canopic', tint: 0xc8b070, themes: [], anchor: { boss: 'mummy_lord', boon: 'resist', hpPerDepth: 0.5 }, tip: 'Canopic jar: while any stands, the mummy lord resists all damage.' },
];

export const objectKind = (id: string): ObjectKindDef | undefined => OBJECT_KINDS.find((k) => k.id === id);

/** An object as the floor placed it (not saved: a seed gives the same ones; what has been broken is saved by index). */
export interface PlacedObject {
  id: string;
  kind: string;
  pos: { x: number; y: number };
  roomId: number;
}

/** The boss ids that have anchors, and the kind for each. */
export const anchorKindFor = (bossId: string): ObjectKindDef | undefined => OBJECT_KINDS.find((k) => k.anchor?.boss === bossId);

/** The Dexterity save DC of a volatile burst at this depth. */
export const burstDc = (depth: number): number => OBJECT_TUNING.dcBase + Math.floor(depth / OBJECT_TUNING.dcDepthDiv);

/** The number of d6 in a volatile burst at this depth. */
export function burstDice(k: ObjectKindDef, depth: number): number {
  const b = k.burst;
  if (!b) return 0;
  return Math.max(1, Math.round((b.diceBase + Math.floor(depth / b.dicePerDepth)) * OBJECT_TUNING.damageScale));
}

/** What a broken object leaves on the floor (a decal from src/core/decals.ts), by kind. */
export const OBJECT_DEBRIS: Record<string, DecalId> = {
  powder_keg: 'broken_keg',
  alchemist_jar: 'broken_acid_jar',
  frost_urn: 'broken_frost_urn',
  lightning_coil: 'broken_coil',
  spore_pod: 'broken_spore_pod',
  egg_sac: 'broken_egg_sac',
  summoning_idol: 'broken_idol',
  sarcophagus: 'broken_sarcophagus',
  plain_sarcophagus: 'broken_sarcophagus',
  cage: 'dust_rubble',
  plain_crate: 'broken_crate',
  plain_urn: 'dust_rubble',
  web_bundle: 'broken_cocoon',
  soul_jar: 'broken_soul_jar',
  canopic_jar: 'broken_canopic',
};

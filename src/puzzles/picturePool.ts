/**
 * The pool a Picture Lock draws its picture from, decoupled from the chest's reward: monster portraits and floor decals of the
 * floor's theme first, then general pools (spell icons, item icons, chest art, wall hangings, rugs, hero portraits in the colour
 * mode) and a set of bold silhouettes made for small boards. Item icons are capped at about 15 % of the picks and potions and
 * swords at about 5 %, by construction (the group is picked first, by weight, then the picture inside the group), so a size where
 * few paintings are recognisable does not fill up with potions. Pure: a function of the Rng, the floor's theme and depth.
 */
import { MONSTERS } from '../data/monsters';
import type { ThemeId } from '../core/types';
import type { Rng } from '../core/rng';
import { PIXEL_SIDES, isPixelKey, pixelIcon, pixelIconsOfSide } from './pixelIcons';
import { BIG_SIDE, isSceneKey, scene, scenesOfSide } from './scenes';
import { abstractKeys, abstractSideOf, abstractStyleOf, isAbstractKey } from './abstractGen';
import { PICTURE_COLORS, PICTURE_COLOR_SIZES, PICTURE_FLOORS, PICTURE_MASKS, PICTURE_SIZES } from './pictureMasks';

export type PictureGroup = 'monster' | 'hero' | 'decal' | 'item' | 'chest' | 'spell' | 'hanging' | 'rug' | 'sil' | 'pixel' | 'scene' | 'object' | 'abstract';

/** The group of a picture key: icons are bare names, everything else is "<folder>/<name>". */
export function pictureGroup(key: string): PictureGroup {
  const slash = key.indexOf('/');
  if (slash < 0) return 'item';
  if (isAbstractKey(key)) return 'abstract';
  if (isPixelKey(key)) return 'pixel';
  if (isSceneKey(key)) return key.startsWith('ic/') ? 'object' : 'scene';
  const dir = key.slice(0, slash);
  switch (dir) {
    case 'monsters':
      return 'monster';
    case 'portraits':
      return 'hero';
    case 'decals':
      return 'decal';
    case 'chests':
      return 'chest';
    case 'spells':
      return 'spell';
    case 'hangings':
      return 'hanging';
    case 'rugs':
      return 'rug';
    default:
      return 'sil';
  }
}

/** Where the painting is under public/assets, without the extension ("icons/longsword", "monsters/aboleth"). */
export function pictureAssetPath(key: string): string {
  return key.indexOf('/') < 0 ? `icons/${key}` : key;
}

/** Potions and swords: the icons that every chest seems to show, kept rare. */
export const isRareItem = (key: string): boolean => pictureGroup(key) === 'item' && (key.startsWith('potion_') || /(sword|blade)$/.test(key));

const T = (s: string): ThemeId[] => s.split(' ') as ThemeId[];

/** Themes each floor decal belongs to (a decal outside its themes is still a general pick). */
const DECAL_THEMES: Record<string, ThemeId[]> = {
  acid_pool: T('sewers depths foundry'),
  arcane_circle: T('library ruin hell'),
  ash_pile: T('hell foundry ruin'),
  blood_pool: T('warrens hold crypt lair'),
  blood_smear: T('warrens hold lair'),
  bone_scatter: T('crypt lair depths ruin'),
  claw_marks: T('warrens forest lair peaks'),
  coin_spill: T('hold lair ruin'),
  dust_rubble: T('ruin depths hold drowned'),
  ember_burn: T('hell foundry lair'),
  frost_patch: T('ice peaks'),
  gem_scatter: T('lair depths hold'),
  hell_circle: T('hell'),
  ice_puddle: T('ice peaks'),
  ichor_splat: T('depths fungal hell'),
  lava_crack: T('hell foundry'),
  lightning_burn: T('peaks library foundry'),
  moss_patch: T('forest marsh fungal sewers drowned'),
  poison_mist: T('marsh fungal sewers'),
  potion_spill: T('library hold crypt'),
  sand_drift: T('ruin peaks'),
  scorch_blast: T('foundry hell lair'),
  slime_toxic: T('sewers fungal marsh depths'),
  slime_trail: T('sewers fungal depths'),
  spider_web: T('crypt depths forest warrens'),
  straw_scatter: T('warrens hold forest'),
  tar_puddle: T('foundry sewers'),
  water_puddle: T('sewers marsh depths forest drowned'),
};

/** Themes the bold silhouettes suit (public/assets/silhouettes/sil_<name>); a silhouette not listed here is a general pick. */
const SIL_THEMES: Record<string, ThemeId[]> = {
  spider: T('crypt depths forest warrens'),
  bat: T('depths crypt warrens fungal'),
  skull: T('crypt hell ruin'),
  dragon_head: T('lair hell peaks'),
  key: T('hold library ruin'),
  lantern: T('sewers hold warrens foundry'),
  mushroom: T('fungal forest marsh'),
  owl: T('forest library ruin'),
  crown: T('hold lair ruin'),
  candle: T('crypt library hell'),
  wolf_howl: T('forest peaks ice warrens'),
  anvil: T('foundry hold'),
  snake: T('marsh sewers depths ruin drowned'),
  tower: T('hold library ruin'),
  moon_cloud: T('peaks forest ice'),
  cat: T('library hold sewers'),
  rat: T('warrens sewers hold'),
  scorpion: T('ruin depths'),
  frog: T('marsh forest sewers'),
  raven: T('marsh crypt forest ruin'),
  beetle: T('warrens sewers fungal'),
  crab: T('sewers marsh depths drowned'),
  boar_head: T('forest warrens hold'),
  horse_head: T('hold forest'),
  round_shield: T('hold'),
  helmet: T('hold ruin'),
  hourglass: T('library crypt'),
  scroll: T('library'),
  bell: T('library crypt hold drowned'),
  hooded_lantern: T('sewers crypt warrens'),
  pine: T('forest peaks'),
  dead_tree: T('forest marsh'),
  castle_gate: T('hold ruin'),
  ship: T('sewers marsh drowned'),
  house: T('hold forest'),
  bridge: T('ruin forest hold'),
  mountain: T('peaks ice'),
  sun: T('ruin peaks'),
  oak_leaf: T('forest'),
  flame: T('foundry hell lair'),
  water_drop: T('sewers marsh depths ice drowned'),
  crystals: T('depths ice peaks'),
  waterfall: T('sewers marsh peaks drowned'),
  cave: T('depths warrens'),
  well: T('sewers hold marsh'),
  windmill: T('forest hold peaks'),
};

const monsterThemes = new Map<string, readonly ThemeId[]>();
function themesOfMonsterKey(key: string): readonly ThemeId[] {
  if (monsterThemes.size === 0) for (const m of MONSTERS) monsterThemes.set(m.id, m.themes);
  const name = key.slice(key.indexOf('/') + 1);
  return monsterThemes.get(name) ?? monsterThemes.get(name.replace(/_2$/, '')) ?? [];
}

/** The themes a picture belongs to (empty: a general picture). */
export function pictureThemes(key: string): readonly ThemeId[] {
  const name = key.slice(key.indexOf('/') + 1);
  switch (pictureGroup(key)) {
    case 'monster':
      return themesOfMonsterKey(key);
    case 'decal':
      return DECAL_THEMES[name] ?? [];
    case 'pixel':
      return pixelIcon(key)?.themes ?? [];
    case 'scene':
    case 'object':
      return scene(key)?.themes ?? [];
    case 'sil':
      return SIL_THEMES[name.replace(/^sil_/, '')] ?? [];
    default:
      return [];
  }
}

/** Can this monster appear on this floor (the encounter tables, tools/assets/monster-floors.json)? */
export const monsterOnFloor = (key: string, floor: number): boolean => floor >= 1 && floor <= 30 && ((PICTURE_FLOORS[key] ?? 0) & (1 << (floor - 1))) !== 0;

export interface PoolWant {
  theme?: ThemeId;
  floor?: number;
  /** The screen's longest board side: at BIG_SIDE only scenes that fit are offered. */
  maxSide?: number;
}

/**
 * One-colour pictures of 10 tiles and up that are left out of the pool because they do not read as what they are named at that size
 * (reviewed at real tile size, see the owner's round-2 decision). The photo-derived items, monsters, portraits, decals, spells, banners and rugs
 * are all unreadable blobs there, so of the stored masks only the silhouettes that read are offered, minus the ones listed here.
 * Sizes 5 to 9 are untouched. The masks themselves stay in pictureMasks.ts (generated by tools/gen_picture_masks.py); this is the one
 * place that decides what is offered. The colour pictures got the same review (see COLOUR_READABLE below).
 */
export const BLOB_FROM_SIDE = 10;
export const SIL_UNREADABLE_AT_BLOB_SIDES: ReadonlySet<string> = new Set([
  'sil_cave', 'sil_crystals', 'sil_oak_leaf', 'sil_waterfall', 'sil_well', 'sil_moon_cloud', 'sil_hooded_lantern', 'sil_dragon_head',
  'sil_wolf_howl', 'sil_boar_head', 'sil_bridge', 'sil_castle_gate', 'sil_snake', 'sil_ship', 'sil_windmill',
]);
const GROUPS_UNREADABLE_AT_BLOB_SIDES: readonly PictureGroup[] = ['item', 'monster', 'hero', 'decal', 'chest', 'spell', 'hanging', 'rug'];
/** True for a stored one-colour picture that is offered at this side. */
export function readableAtSide(key: string, side: number): boolean {
  if (side < BLOB_FROM_SIDE) return true;
  const g = pictureGroup(key);
  if (GROUPS_UNREADABLE_AT_BLOB_SIDES.includes(g)) return false;
  return !(g === 'sil' && SIL_UNREADABLE_AT_BLOB_SIDES.has(key.split('/').pop() as string));
}

/**
 * The colour-mode photo-derived pictures (PICTURE_COLORS, sizes 10 to 15) got the same review at real tile size: a stored picture is
 * offered at a side only when its name (the part after the folder) is in that side's set. The rest are blobs at that size (most
 * items, armour, banners, tapestries, rugs, decals, and every monster and hero portrait: at 15 tiles they are still people-blobs). What reads: potion
 * bottles and rings, shields, helmets and a few simple objects, spell orbs and flames. The owner asked for the strict bar: you would
 * name it without the caption. tools/dumpColourMasks.ts dumps them for the contact sheets.
 */
const names = (s: string): string[] => s.split(/\s+/).filter((x) => x !== '');
const COLOUR_POTIONS = 'potion_acid potion_healing potion_heart potion_luck potion_moon potion_poison potion_starlight potion_storm potion_tonic potion_fire';
const COLOUR_RINGS = 'ring_fire ring_frost ring_venom';
const COLOUR_ITEMS_12 = `${COLOUR_POTIONS} ${COLOUR_RINGS} rings_pair oil_flask shield_heater shield_red shield_round helm_great helm_winged coin_pouch gold_pile fireball chromatic_orb`;
export const COLOUR_READABLE: Readonly<Record<number, ReadonlySet<string>>> = {
  10: new Set(names(`${COLOUR_POTIONS} ${COLOUR_RINGS} shield_heater shield_red`)),
  12: new Set(names(`${COLOUR_ITEMS_12} scroll_plum`)),
  13: new Set(names(`${COLOUR_ITEMS_12} scroll_plum`)),
  15: new Set(names(`${COLOUR_ITEMS_12} scroll_crane potion_blood potion_death amulet_phoenix hand_crossbow light_crossbow fire_shield boss_open wood_open`)),
};
/** True for a stored colour picture that is offered at this side. */
export function colourReadableAtSide(key: string, side: number): boolean {
  return COLOUR_READABLE[side]?.has(key.split('/').pop() as string) ?? false;
}

/** The board sides of the procedural abstract pictures offered on the big boards (the scenes there are 16 to 20 tiles a side). */
const BIG_ABSTRACT_SIDES: readonly number[] = [16, 20];

/** The board side a scene, icon or abstract key is drawn on (0 for the other pictures, which exist at several sides). */
const keySide = (key: string): number => (isAbstractKey(key) ? abstractSideOf(key) : (scene(key)?.side ?? 0));

/** Pictures with a stored shape at a side (the quality filter's survivors), in a stable order. Colour: those with a colour map. */
const poolCache = new Map<string, readonly string[]>();
export function picturePool(side: number, colour: boolean): readonly string[] {
  const id = `${side}:${colour ? 1 : 0}`;
  let pool = poolCache.get(id);
  if (!pool) {
    if (side === BIG_SIDE) {
      // the big boards: only the scenes and icons drawn at 16 tiles or more
      pool = [...scenesOfSide(side, colour).map((s) => s.key), ...BIG_ABSTRACT_SIDES.flatMap((s) => abstractKeys(s, colour))];
    } else if (!colour && PIXEL_SIDES.includes(side)) {
      // 5 x 5 and 6 x 6: only the hand-drawn icons (a downsampled painting is a blob at these sizes), and the procedural abstracts.
      pool = [...pixelIconsOfSide(side).map((i) => i.key), ...abstractKeys(side, false)];
    } else if (colour) {
      const at = (PICTURE_COLOR_SIZES as readonly number[]).indexOf(side);
      pool = at < 0 ? [] : [...Object.keys(PICTURE_COLORS).filter((k) => (PICTURE_COLORS[k]?.maps[at] ?? '') !== '').filter((k) => colourReadableAtSide(k, side)), ...scenesOfSide(side, true).map((s) => s.key), ...abstractKeys(side, true)];
    } else {
      const at = (PICTURE_SIZES as readonly number[]).indexOf(side);
      pool = at < 0 ? [] : [...Object.keys(PICTURE_MASKS).filter((k) => (PICTURE_MASKS[k]?.[at] ?? '') !== '').filter((k) => readableAtSide(k, side)), ...scenesOfSide(side, false).map((s) => s.key), ...abstractKeys(side, false)];
    }
    poolCache.set(id, pool);
  }
  return pool;
}

interface Bucket {
  /** Total weight of the bucket among the others. */
  weight: number;
  keys: string[];
  /** Weight of each key inside the bucket. */
  w: number[];
}

/** Share of the picks silhouettes get, by side: bold shapes are what a small board can show. */
const SIL_SHARE = (side: number): number => (side <= 7 ? 0.4 : side === 8 ? 0.25 : 0.08);
/** Item icons: at most this share of the picks; potions and swords at most this share. */
export const ITEM_CAP = 0.14;
export const RARE_CAP = 0.05;
/** Shares of the picks on the sizes that have them: the composed scenes (one colour or colour) and the single objects. */
export const SCENE_SHARE = 0.4;
export const OBJECT_SHARE = 0.12;
/** ... but no more than this much per picture the kind has on that side, so a handful of them are not shown over and over. */
export const SCENE_PER_PICTURE = 0.05;
export const OBJECT_PER_PICTURE = 0.015;
/** The colour icons are the main hand-picked content of the colour sizes 10 to 15, so they get a larger share there. */
export const COLOUR_OBJECT_SHARE = 0.4;
export const COLOUR_OBJECT_PER_PICTURE = 0.02;

/**
 * Share of the picks the procedural abstract pictures (abstractGen.ts) get, by side and mode: a modest slice where the hand-picked pool
 * is deep (5 to 9), a larger one on the one-colour 10 to 15 boards where it is thin, a small one in colour and on the big boards.
 * Scaled down when a side has fewer than ABSTRACT_FULL pictures, so a handful are not shown over and over.
 */
export const ABSTRACT_SHARE = (side: number, colour: boolean): number => (side === BIG_SIDE ? 0.12 : colour ? 0.2 : side <= 6 ? 0.2 : side <= 9 ? 0.25 : 0.4);
const ABSTRACT_FULL = 60;
const abstractShare = (side: number, colour: boolean, count: number): number => ABSTRACT_SHARE(side, colour) * Math.min(1, count / ABSTRACT_FULL);

/** The weighted buckets for a side. Exported for the tests (they measure the mix). */
export function pictureBuckets(side: number, colour: boolean, want: PoolWant): Bucket[] {
  const pool = picturePool(side, colour);
  const mk = (weight: number): Bucket => ({ weight, keys: [], w: [] });
  const monTheme = mk(30);
  const monOther = mk(6);
  const decTheme = mk(18);
  const decOther = mk(4);
  const hero = mk(colour ? 10 : 0);
  const spell = mk(10);
  const chest = mk(3);
  const hang = mk(3);
  const rug = mk(2);
  const sil = mk(0);
  const itemMain = mk(0);
  const itemRare = mk(0);
  const pix = mk(1);
  const scn = mk(0);
  const obj = mk(0);
  const abs = mk(0);
  const absCount = new Map<string, number>();
  for (const key of pool) if (pictureGroup(key) === 'abstract' && !(side === BIG_SIDE && want.maxSide !== undefined && keySide(key) > want.maxSide)) absCount.set(abstractStyleOf(key) ?? '', (absCount.get(abstractStyleOf(key) ?? '') ?? 0) + 1);
  for (const key of pool) {
    const g = pictureGroup(key);
    if (side === BIG_SIDE && want.maxSide !== undefined && keySide(key) > want.maxSide) continue;
    const themes = pictureThemes(key);
    const on = want.theme !== undefined && themes.includes(want.theme);
    const push = (b: Bucket, w = 1): void => {
      b.keys.push(key);
      b.w.push(w);
    };
    if (g === 'abstract') push(abs, 1 / Math.sqrt(absCount.get(abstractStyleOf(key) ?? '') ?? 1));
    else if (g === 'pixel') push(pix, on ? 4 : 1);
    else if (g === 'scene') push(scn, on ? 3 : 1);
    else if (g === 'object') push(obj, on ? 3 : 1);
    else if (g === 'monster') {
      if (want.theme === undefined) push(monTheme);
      else if (on) push(monTheme, want.floor !== undefined && monsterOnFloor(key, want.floor) ? 3 : 1);
      else push(monOther);
    } else if (g === 'decal') {
      if (want.theme === undefined) push(decTheme);
      else if (on) push(decTheme);
      else push(decOther);
    } else if (g === 'hero') push(hero);
    else if (g === 'spell') push(spell);
    else if (g === 'chest') push(chest);
    else if (g === 'hanging') push(hang);
    else if (g === 'rug') push(rug);
    else if (g === 'sil') push(sil, on ? 4 : 1);
    else if (isRareItem(key)) push(itemRare);
    else push(itemMain);
  }
  if (pix.keys.length > 0) {
    // 5 x 5 and 6 x 6: the hand-drawn icons, with the procedural abstracts as a modest share
    if (abs.keys.length === 0) return [pix];
    const s = abstractShare(side, colour, abs.keys.length);
    abs.weight = (pix.weight * s) / (1 - s);
    return [pix, abs];
  }
  const base = [monTheme, monOther, decTheme, decOther, hero, spell, chest, hang, rug].filter((b) => b.keys.length > 0);
  // A bucket with only a few pictures left after the quality filter weighs less, so the same two do not come up every time.
  for (const b of base) b.weight *= Math.min(1, b.keys.length / 12) ** 1.5;
  let rest = base.reduce((a, b) => a + b.weight, 0);
  // Silhouettes take their share of the picks; items and the rare items are capped against everything else.
  if (sil.keys.length > 0) {
    const f = SIL_SHARE(side);
    sil.weight = rest > 0 ? (rest * f) / (1 - f) : 1;
    rest += sil.weight;
  }
  if (itemMain.keys.length + itemRare.keys.length > 0) {
    const total = rest > 0 ? Math.min(12, (rest * ITEM_CAP) / (1 - ITEM_CAP)) : 1;
    const rareMax = (rest + total) * RARE_CAP * 0.94;
    const rareW = itemRare.keys.length > 0 ? Math.min(itemMain.keys.length > 0 ? total * 0.3 : total, rareMax) : 0;
    itemRare.weight = rareW;
    itemMain.weight = itemMain.keys.length > 0 ? total - rareW : 0;
  }
  // The hand-composed scenes are the main draw on the big boards; the single objects from the icon sheets are a modest extra.
  const others = [...base, sil, itemMain, itemRare].filter((b) => b.keys.length > 0 && b.weight > 0);
  const restW = others.reduce((a, b) => a + b.weight, 0);
  if (restW === 0) {
    // the big boards (no photo-derived masks that large): scenes mostly, with the single objects now and then
    // (weighted by the square root of how many each kind has, so a few scenes are not shown over and over)
    scn.weight = Math.sqrt(scn.keys.length);
    obj.weight = Math.sqrt(obj.keys.length);
    if (abs.keys.length > 0) {
      const s = abstractShare(side, colour, abs.keys.length);
      abs.weight = ((scn.weight + obj.weight) * s) / (1 - s);
    }
    return [scn, obj, abs].filter((b) => b.keys.length > 0 && b.weight > 0);
  }
  if (obj.keys.length > 0) {
    const os = colour ? Math.min(COLOUR_OBJECT_SHARE, COLOUR_OBJECT_PER_PICTURE * obj.keys.length) : Math.min(OBJECT_SHARE, OBJECT_PER_PICTURE * obj.keys.length);
    obj.weight = (restW * os) / (1 - os);
    others.push(obj);
  }
  if (scn.keys.length > 0) {
    const have = restW + obj.weight;
    const ss = Math.min(SCENE_SHARE, SCENE_PER_PICTURE * scn.keys.length);
    scn.weight = (have * ss) / (1 - ss);
    others.push(scn);
  }
  if (abs.keys.length > 0) {
    // the procedural abstracts fill what the hand-picked pictures leave thin: a larger share where the hand-picked pool is small
    const have = others.reduce((a, b) => a + b.weight, 0);
    const s = abstractShare(side, colour, abs.keys.length);
    abs.weight = (have * s) / (1 - s);
    others.push(abs);
  }
  return others;
}

/** Pick a picture for a board side from the pool, by seed. Null when the pool is empty at this side. */
export function pickPicture(rng: Rng, side: number, colour: boolean, want: PoolWant): string | null {
  const buckets = pictureBuckets(side, colour, want);
  if (buckets.length === 0) return null;
  const total = buckets.reduce((a, b) => a + b.weight, 0);
  let r = rng.next() * total;
  let bucket = buckets[buckets.length - 1] as Bucket;
  for (const b of buckets) {
    if (r < b.weight) {
      bucket = b;
      break;
    }
    r -= b.weight;
  }
  const wsum = bucket.w.reduce((a, b) => a + b, 0);
  let q = rng.next() * wsum;
  for (let i = 0; i < bucket.keys.length; i++) {
    const wi = bucket.w[i] as number;
    if (q < wi) return bucket.keys[i] as string;
    q -= wi;
  }
  return bucket.keys[bucket.keys.length - 1] as string;
}

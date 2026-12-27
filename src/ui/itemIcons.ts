import type { ItemDef } from '../core/types';

/**
 * Painted item icons (public/assets/icons/<name>.webp, 128 px, transparent). `itemIconFor` picks one by the most specific rule first:
 * explicit magic item ids, then runed weapons and armour, then the base weapon or armour, then the worn slot. Items with no good
 * match (oils, manuals, tomes, wands, stones, collars, arrows) return undefined and keep their line-drawn SVG glyph.
 */

type IconSource = Pick<ItemDef, 'id' | 'kind'> & Partial<Pick<ItemDef, 'baseId' | 'slot' | 'weapon'>>;

/** Every icon file shipped in public/assets/icons (a test checks this list against the folder). */
export const ICON_NAMES = [
  'amulet_heart', 'amulet_phoenix', 'amulet_tear', 'battleaxe', 'belt_giant', 'blowgun', 'bolts', 'bone_armor', 'bone_harness', 'boots_shadow',
  'boots_vine', 'boots_winged', 'bracers_rune', 'breastplate', 'breastplate_plain', 'brooch_shield', 'chain_mail', 'chain_shirt', 'circlet',
  'cloak_red', 'cloak_starry', 'club', 'coin_pouch', 'crystal_bow', 'dagger', 'darts', 'dragon_scale', 'elven_leather', 'flail', 'flame_sword',
  'frost_spear', 'gauntlets_plate', 'gauntlets_spiked', 'gauntlets_storm', 'glaive', 'gold_pile', 'golden_mace', 'greatclub', 'greatsword',
  'greaves', 'halberd', 'half_plate', 'hand_crossbow', 'handaxe', 'heavy_crossbow', 'helm_great', 'helm_winged', 'hide', 'ice_shard', 'ioun_stone',
  'javelins', 'key', 'leaf_armor', 'leather', 'light_crossbow', 'light_hammer', 'longbow', 'longsword', 'luckstone', 'mantle_arcane', 'manual',
  'morningstar', 'musket', 'necklace_fang', 'oil_flask', 'padded', 'pistol', 'plate', 'potion_acid', 'potion_blood', 'potion_death',
  'potion_feather', 'potion_fire', 'potion_flame_bomb', 'potion_frost', 'potion_healing', 'potion_heart', 'potion_luck', 'potion_moon',
  'potion_poison', 'potion_starlight', 'potion_storm', 'potion_tonic', 'potion_vapour', 'quiver', 'ring_fire', 'ring_frost', 'ring_mail',
  'ring_venom', 'rings_pair', 'robe_arcane', 'rune_hammer', 'scale_mail', 'scarab', 'scimitar', 'scroll', 'shadow_leather', 'shield_heater',
  'shield_red', 'shield_round', 'shield_tower', 'shortbow', 'shortsword', 'sickle', 'sling', 'splint', 'staff', 'staff_fire', 'staff_frost',
  'staff_healing', 'storm_sword', 'studded_leather', 'sun_blade', 'tome', 'trident', 'venom_glaive', 'void_blade', 'wand_arcane', 'wand_fire',
  'wand_lightning', 'wand_web', 'war_pick', 'warhammer', 'whip',
] as const;
export type ItemIconName = (typeof ICON_NAMES)[number];

/** Icons that are not items: the loot pop-up's gold (a pile, or a pouch for a big purse). */
export const GOLD_ICONS = ['gold_pile', 'coin_pouch'] as const satisfies readonly ItemIconName[];

/** Where the icon files are served from, under the app's base URL (works for a sub-path deploy too). */
export function itemIconUrl(name: string): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  return `${base}assets/icons/${name}.webp`;
}

/** Weapons with no special rule: the closest of the sixteen weapon icons. */
const WEAPON_BASE: Record<string, ItemIconName> = {
  longsword: 'longsword', greatsword: 'greatsword', shortsword: 'shortsword', rapier: 'scimitar', scimitar: 'scimitar', dagger: 'dagger', whip: 'whip',
  handaxe: 'handaxe', battleaxe: 'battleaxe', greataxe: 'battleaxe',
  warhammer: 'warhammer', maul: 'warhammer', light_hammer: 'light_hammer', war_pick: 'war_pick',
  club: 'club', greatclub: 'greatclub', mace: 'morningstar', flail: 'flail', morningstar: 'morningstar',
  quarterstaff: 'staff',
  shortbow: 'shortbow', longbow: 'longbow', light_crossbow: 'light_crossbow', hand_crossbow: 'hand_crossbow', heavy_crossbow: 'heavy_crossbow',
  sling: 'sling', blowgun: 'blowgun', dart: 'darts', musket: 'musket', pistol: 'pistol',
  spear: 'javelins', javelin: 'javelins', trident: 'trident', lance: 'halberd', pike: 'halberd', glaive: 'glaive', halberd: 'halberd',
  sickle: 'sickle',
};

const ARMOR_BASE: Record<string, ItemIconName> = {
  padded: 'padded', leather: 'leather', studded_leather: 'studded_leather', hide: 'hide', chain_shirt: 'chain_shirt', scale_mail: 'scale_mail',
  breastplate: 'breastplate_plain', half_plate: 'half_plate', ring_mail: 'ring_mail', chain_mail: 'chain_mail', splint: 'splint', plate: 'plate',
};

const SWORDS = new Set(['longsword', 'greatsword', 'shortsword', 'scimitar', 'rapier']);
const FIRE_RUNES = new Set(['fire_bolt', 'produce_flame', 'scorching_ray', 'fireball', 'flame_blade', 'flame_strike']);
const STORM_RUNES = new Set(['shocking_grasp', 'lightning_bolt', 'call_lightning', 'chain_lightning']);
const SUN_RUNES = new Set(['sacred_flame', 'guiding_bolt', 'guiding_bolt_l4', 'starry_wisp', 'moonbeam']);
const VOID_RUNES = new Set(['chill_touch', 'blight', 'inflict_wounds', 'inflict_wounds_l4', 'disintegrate', 'bestow_curse']);

const RESIST_POTION: Record<string, ItemIconName> = {
  acid: 'potion_acid', cold: 'potion_frost', fire: 'potion_fire', force: 'potion_starlight', lightning: 'potion_storm', necrotic: 'potion_death',
  poison: 'potion_poison', psychic: 'potion_moon', radiant: 'potion_luck', thunder: 'potion_storm',
};
const GIANT_POTION: Record<string, ItemIconName> = {
  hill: 'potion_blood', frost: 'potion_frost', stone: 'potion_tonic', fire: 'potion_fire', cloud: 'potion_vapour', storm: 'potion_storm',
};
const POTION: Record<string, ItemIconName> = {
  potion_healing: 'potion_healing', potion_greater_healing: 'potion_heart', potion_superior_healing: 'potion_blood', potion_supreme_healing: 'potion_blood',
  potion_of_invulnerability: 'potion_starlight', potion_of_growth: 'potion_tonic', potion_of_speed: 'potion_feather', potion_of_flying: 'potion_feather',
  potion_of_heroism: 'potion_luck', potion_of_bless: 'potion_starlight', potion_of_shield_of_faith: 'potion_starlight', potion_of_false_life: 'potion_heart',
  potion_of_longstrider: 'potion_feather', potion_of_protection: 'potion_starlight', potion_of_aid: 'potion_heart', potion_of_blur: 'potion_vapour',
  potion_of_barkskin: 'potion_tonic', potion_of_fire_shield: 'potion_fire', potion_of_mirror_image: 'potion_moon', potion_of_death_ward: 'potion_death',
  potion_of_freedom_of_movement: 'potion_feather', dust_of_appearance: 'potion_vapour',
  potion_of_greater_invisibility: 'potion_vapour', potion_of_polymorph: 'potion_moon', potion_of_stoneskin: 'potion_tonic',
};

function potion(id: string): ItemIconName | undefined {
  if (id.startsWith('manual_')) return 'manual';
  if (id.startsWith('tome_')) return 'tome';
  if (id.startsWith('oil_of_')) return 'oil_flask';
  const r = /^potion_of_resistance_([a-z]+)$/.exec(id)?.[1];
  if (r) return RESIST_POTION[r];
  const g = /^potion_of_giant_strength_([a-z]+)$/.exec(id)?.[1];
  if (g) return GIANT_POTION[g];
  return POTION[id];
}

/** The 'ring_of_resistance_fire' style elemental suffix, if any. */
const element = (id: string): string | undefined => /_of_resistance_([a-z]+)$/.exec(id)?.[1];

function wondrous(id: string, slot: ItemDef['slot'] | undefined): ItemIconName | undefined {
  if (id.startsWith('collar_')) return undefined;
  if (id.startsWith('ioun_stone')) return 'ioun_stone';
  // Summon items (src/rules/summon.ts): the closest painted icons.
  if (id.startsWith('elemental_gem_')) return 'ioun_stone';
  if (id.startsWith('bag_of_tricks_')) return 'coin_pouch';
  if (id.startsWith('figurine_')) return 'luckstone';
  if (id.startsWith('horn_of_valhalla_')) return 'helm_winged';
  if (id === 'stone_of_good_luck') return 'luckstone';
  if (id === 'scarab_of_protection') return 'scarab';
  if (id === 'brooch_of_shielding') return 'brooch_shield';
  if (id === 'wand_of_magic_missiles') return 'wand_arcane';
  if (id === 'wand_of_fireballs') return 'wand_fire';
  if (id === 'wand_of_lightning_bolts') return 'wand_lightning';
  if (id === 'wand_of_fear' || id === 'wand_of_paralysis') return 'wand_arcane';
  if (id.startsWith('rod_of_the_pact_keeper') || id.startsWith('wand_of_the_war_mage')) return 'wand_arcane';
  if (id === 'robe_of_the_archmagi') return 'robe_arcane';
  if (id === 'mantle_of_spell_resistance') return 'mantle_arcane';
  if (id === 'ring_of_spell_turning') return 'rings_pair';
  if (id.startsWith('wand_')) return 'wand_web';
  if (id === 'staff_of_fire') return 'staff_fire';
  if (id === 'staff_of_frost') return 'staff_frost';
  if (id === 'staff_of_healing') return 'staff_healing';
  if (id.startsWith('staff_of_')) return 'staff';
  if (id.startsWith('ring_of_resistance_')) {
    const e = element(id);
    return e === 'fire' ? 'ring_fire' : e === 'cold' ? 'ring_frost' : e === 'poison' ? 'ring_venom' : 'rings_pair';
  }
  if (id === 'ring_of_warmth') return 'ring_fire';
  if (id === 'gauntlets_of_ogre_power') return 'gauntlets_spiked';
  if (id === 'gloves_of_dexterity_19') return 'gauntlets_plate';
  if (id.startsWith('gloves_of_dexterity_')) return 'gauntlets_storm';
  if (id === 'amulet_of_health') return 'amulet_heart';
  if (id === 'periapt_of_wound_closure') return 'amulet_phoenix';
  if (id === 'periapt_of_proof_against_poison') return 'necklace_fang';
  if (id === 'cloak_of_displacement' || id === 'cloak_of_arachnida') return 'cloak_starry';
  if (id.startsWith('headband_') || id.startsWith('circlet_')) return 'circlet';
  switch (slot) {
    case 'ring': return 'rings_pair';
    case 'neck': return 'amulet_tear';
    case 'cloak': return 'cloak_red';
    case 'belt': return 'belt_giant';
    case 'wrists': return 'bracers_rune';
    case 'hands': return 'gauntlets_plate';
    case 'feet': return 'boots_winged';
    case 'head': return 'circlet';
    default: return undefined;
  }
}

function weapon(item: IconSource, base: string): ItemIconName | undefined {
  const id = item.id;
  const tier = /_plus([123])$/.exec(id)?.[1];
  if (id.startsWith('runed_')) {
    const spell = id.slice(`runed_${base}_`.length).replace(/_p[123]$/, '');
    if (base === 'longbow' || base === 'shortbow') return 'crystal_bow';
    if (SWORDS.has(base)) {
      if (FIRE_RUNES.has(spell)) return 'flame_sword';
      if (STORM_RUNES.has(spell)) return 'storm_sword';
      if (VOID_RUNES.has(spell)) return 'void_blade';
      if (SUN_RUNES.has(spell)) return 'sun_blade';
    }
    return WEAPON_BASE[base];
  }
  if (tier) {
    if (base === 'mace') return 'golden_mace';
    if ((base === 'warhammer' || base === 'maul' || base === 'light_hammer') && tier !== '1') return 'rune_hammer';
    if ((base === 'longbow' || base === 'shortbow') && tier === '3') return 'crystal_bow';
  }
  return WEAPON_BASE[base];
}

function armor(id: string, base: string): ItemIconName | undefined {
  if (id.startsWith('runedarmor_')) {
    if (base === 'padded') return 'robe_arcane';
    if (/_(blur|mirror_image|greater_invisibility)_p/.test(id) && (base === 'leather' || base === 'studded_leather')) return 'shadow_leather';
  }
  if (base === 'scale_mail' && /_of_resistance_/.test(id)) return 'dragon_scale';
  if (base === 'studded_leather' && /_of_resistance_/.test(id)) return 'elven_leather';
  if (base === 'hide' && /_plus[123]$/.test(id)) return 'leaf_armor';
  if (base === 'leather' && /_plus[23]$/.test(id)) return 'shadow_leather';
  // The plain SRD breastplate has its own plain icon; enchanted ones get the decorated cuirass.
  if (base === 'breastplate' && id !== 'breastplate') return 'breastplate';
  return ARMOR_BASE[base];
}

/** The icon name for an item, or undefined if it has none (the caller then keeps its SVG glyph). */
export function itemIconFor(item: IconSource): ItemIconName | undefined {
  const base = item.baseId ?? item.id;
  if (item.id.startsWith('arrow_of_slaying')) return 'quiver';
  if (item.id.startsWith('scroll_')) return 'scroll';
  if (item.id === 'bottled_rest') return 'potion_moon';
  if (item.kind === 'consumable') return potion(item.id);
  if (item.kind === 'wondrous') return wondrous(item.id, item.slot);
  if (item.kind === 'shield') {
    const tier = /_plus([123])$/.exec(item.id)?.[1];
    return tier === '3' ? 'shield_tower' : tier === '2' ? 'shield_red' : 'shield_heater';
  }
  if (item.kind === 'armor') return armor(item.id, base);
  if (item.kind === 'weapon') return weapon(item, base);
  return undefined;
}

/** An <img> for the item's painted icon at `px` square, or null if it has none. Width and height are set so nothing shifts as it loads. */
export function itemIconImg(item: IconSource, px: number): HTMLImageElement | null {
  const name = itemIconFor(item);
  if (!name) return null;
  const img = document.createElement('img');
  img.className = 'tf-item-img';
  img.src = itemIconUrl(name);
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.width = px;
  img.height = px;
  img.draggable = false;
  return img;
}

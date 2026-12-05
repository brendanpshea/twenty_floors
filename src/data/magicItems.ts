import type { CreatureType, DamageType, ItemDef, ItemRarity, PassiveEffect, WornSlot } from '../core/types';
import { BUFFS, type BuffDef } from './buffs';
import { ARMOR, SHIELDS, WEAPONS } from './items';
import { SPELLS } from './spells';
import { RUNE_ARMOR_BASES, RUNE_ARMOR_CHARGES, RUNE_ARMOR_SPELLS, runeArmorBonuses, runeArmorRarity, runedArmorId } from './runedArmor';
import { BOW_RUNE_SPELLS, RUNE_AREA_CHARGES, RUNE_CHARGES, RUNE_SPELLS, RUNE_TIERS, runeBases, runeBonuses, runeItemRarity, runeSpellLists, runedId } from './runedWeapons';

/*
 * Magic items built by formula from the fixed PassiveEffect vocabulary.
 *
 * Names, rarities, attunement and numbers are transcribed from the SRD 5.2.1
 * "Magic Items A-Z" chapter. Only the parts of an item the engine can express
 * are kept; anything else is dropped (and listed in each description's source
 * family below as an approximation). Descriptions are original text.
 * Class restrictions on attunement (e.g. "by a Spellcaster") are not
 * representable and are ignored; `attunement` is just true or false.
 *
 * Every family is one generator call. MAGIC_FAMILIES keeps the grouping so
 * tests can pin the count of each; MAGIC_ITEMS is the flat catalog.
 */

export interface MagicFamily {
  /** Stable key for the family. */
  key: string;
  /** The SRD item name this family transcribes, or null for ORIGINAL content. */
  srdName: string | null;
  items: ItemDef[];
}

/**
 * HOUSE RULE: the SRD gives no prices for magic items, so every item costs the
 * price of its rarity times a per-family factor (see FAMILY_FACTOR). Magic
 * weapons and armor add the base item's cost on top.
 */
export const RARITY_PRICE: Readonly<Record<Exclude<ItemRarity, 'common'>, number>> = {
  uncommon: 400,
  rare: 1500,
  veryRare: 5000,
  legendary: 15000,
};

/**
 * HOUSE RULE: per-family price factor (allowed range 0.5 to 2). Below 1 for
 * items clearly weaker than their rarity (charged or situational items), 1
 * otherwise. Nothing is above 1.
 */
export const FAMILY_FACTOR: Readonly<Record<string, number>> = {
  ring_of_water_walking: 0.5, // situational
  ring_of_feather_falling: 0.5, // situational
  ring_of_warmth: 0.5, // cold resistance alone
  ring_of_evasion: 0.75, // three charges
  ring_of_shooting_stars: 0.75, // charged
  circlet_of_blasting: 0.5, // one casting a rest
  scarab_of_protection: 0.5, // only the +1 AC of three properties is kept
  boots_of_the_winterlands: 0.75,
  stone_of_good_luck: 0.75, // only the saving-throw half is kept
  periapt_of_wound_closure: 0.75, // only the Hit Die half is kept
  weapon_of_warning: 0.75, // utility, no damage
  wand_of_magic_missiles: 0.75, // charged
  wand_of_fireballs: 0.75,
  wand_of_lightning_bolts: 0.75,
  wand_of_web: 0.75,
  wand_of_binding: 0.75,
  wand_of_fear: 0.75,
  wand_of_paralysis: 0.75,
  staff_of_healing: 0.75,
  staff_of_fire: 0.75,
  staff_of_frost: 0.75,
  runed_weapon: 0.75, // charged, one spell
  runed_armor: 0.75, // charged, one spell
  mace_of_disruption: 0.75, // destroy-on-low-HP rider dropped
  sword_of_wounding: 0.75, // no-healing rider dropped
  luck_blade: 0.75, // Wish charges dropped
  hammer_of_thunderbolts: 0.75, // thunderclap and Giant's Bane dropped
  sword_of_sharpness: 0.75, // Exhaustion rider dropped
  giant_slayer: 0.75, // Prone rider dropped
  mithral_armor: 1,
  // Consumables: the SRD suggests half price for one-use items.
  potion_of_resistance: 0.5,
  potion_of_giant_strength: 0.5,
  potion_of_invulnerability: 0.5,
  potion_of_speed: 0.5,
  potion_of_flying: 0.5,
  oil_of_slipperiness: 0.5,
  dust_of_appearance: 0.5, // situational
  // Summon items: allies for one fight (see docs/SUMMONS.md). Consumed ones at half, once-a-floor ones a little under list.
  elemental_gem: 0.5,
  horn_of_valhalla: 0.5,
  bag_of_tricks: 0.75,
  figurine_of_wondrous_power: 0.75,
  potion_of_heroism: 0.5,
  potion_of_growth: 0.5,
  // A bottled spell of level 1 to 4: priced like a low Spell Scroll, well under a true potion of its rarity.
  spell_potion: 0.25,
};

const factorOf = (key: string): number => FAMILY_FACTOR[key] ?? 1;

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Price of a rarity tier for a family. */
function priceOf(key: string, rarity: ItemRarity): number {
  if (rarity === 'common') {
    throw new Error('magic items are never common');
  }
  return round2(RARITY_PRICE[rarity] * factorOf(key));
}

const DAMAGE_TYPES_RESISTABLE: DamageType[] = [
  'acid',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'poison',
  'psychic',
  'radiant',
  'thunder',
];

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Average of NdS + B, rounded half up: the fixed charges per long rest standing in for a dawn roll. */
function avgRoll(n: number, sides: number, bonus: number): number {
  return Math.round((n * (sides + 1)) / 2 + bonus);
}

function findBase(list: ItemDef[], id: string): ItemDef {
  const base = list.find((i) => i.id === id);
  if (!base) {
    throw new Error(`unknown base item ${id}`);
  }
  return base;
}

interface WornSpec {
  id: string;
  name: string;
  family: string;
  slot?: WornSlot;
  rarity: ItemRarity;
  attunement: boolean;
  passives: PassiveEffect[];
  description: string;
}

function wondrous(s: WornSpec): ItemDef {
  const item: ItemDef = {
    id: s.id,
    name: s.name,
    kind: 'wondrous',
    description: s.description,
    cost: priceOf(s.family, s.rarity),
    rarity: s.rarity,
    attunement: s.attunement,
    passives: s.passives,
  };
  if (s.slot) {
    item.slot = s.slot;
  }
  return item;
}

/** A magic weapon: deep copy of the base weapon plus effects. */
function weaponOf(
  base: ItemDef,
  o: {
    id: string;
    name: string;
    family: string;
    rarity: ItemRarity;
    attunement: boolean;
    magicBonus?: number;
    passives: PassiveEffect[];
    description: string;
  },
): ItemDef {
  const copy: ItemDef = structuredClone(base);
  const item: ItemDef = {
    ...copy,
    id: o.id,
    name: o.name,
    description: o.description,
    cost: round2(base.cost + priceOf(o.family, o.rarity)),
    rarity: o.rarity,
    attunement: o.attunement,
    passives: o.passives,
    baseId: base.id,
  };
  if (o.magicBonus !== undefined) {
    item.magicBonus = o.magicBonus;
  }
  return item;
}

/** A magic armor or shield: deep copy of the base plus effects. */
function armorOf(
  base: ItemDef,
  o: {
    id: string;
    name: string;
    family: string;
    rarity: ItemRarity;
    attunement: boolean;
    magicBonus?: number;
    passives?: PassiveEffect[];
    description: string;
  },
): ItemDef {
  const copy: ItemDef = structuredClone(base);
  const item: ItemDef = {
    ...copy,
    id: o.id,
    name: o.name,
    description: o.description,
    cost: round2(base.cost + priceOf(o.family, o.rarity)),
    rarity: o.rarity,
    attunement: o.attunement,
    baseId: base.id,
  };
  if (o.passives) {
    item.passives = o.passives;
  }
  if (o.magicBonus !== undefined) {
    item.magicBonus = o.magicBonus;
  }
  return item;
}

/** The creature types an Arrow of Slaying exists for: every CreatureType. */
export const ARROW_TYPES: CreatureType[] = ['aberration', 'beast', 'celestial', 'construct', 'dragon', 'elemental', 'fey', 'fiend', 'giant', 'humanoid', 'monstrosity', 'ooze', 'plant', 'undead'];

/** The item id of the Arrow of Slaying for a creature type. */
export const arrowOfSlayingId = (type: CreatureType): string => `arrow_of_slaying_${type}`;

/**
 * Arrow of Slaying (SRD 5.2.1 "Ammunition of Slaying": Very Rare; a creature of the chosen type that takes damage from it makes a DC 17
 * Constitution save, taking an extra 6d10 Force damage on a failure or half as much on a success; it then becomes nonmagical).
 * HOUSE RULE: no button. The pack's arrow is used automatically by the first longbow or shortbow hit against a boss (an elite when
 * there is no boss) of its type (combat.ts slayingArrow). It has no price: chests hold it (src/rules/arrows.ts), shops never sell it.
 */
function arrowsOfSlaying(): ItemDef[] {
  return ARROW_TYPES.map((t) => ({
    id: arrowOfSlayingId(t),
    name: `Arrow of Slaying (${cap(t)})`,
    kind: 'wondrous' as const,
    description: `Used on your first bow hit against a ${t} boss.`,
    cost: 0,
    rarity: 'veryRare' as const,
    slayingArrow: t,
  }));
}

const fam = (key: string, srdName: string | null, items: ItemDef[]): MagicFamily => ({ key, srdName, items });

// ---------------------------------------------------------------------------
// 1. Resistance
// ---------------------------------------------------------------------------

/** Ring of Resistance (Rare, no attunement), one per damage type in the SRD table. */
function ringsOfResistance(): ItemDef[] {
  return DAMAGE_TYPES_RESISTABLE.map((t) =>
    wondrous({
      id: `ring_of_resistance_${t}`,
      name: `Ring of Resistance (${cap(t)})`,
      family: 'ring_of_resistance',
      slot: 'ring',
      rarity: 'rare',
      attunement: false,
      passives: [{ type: 'resistance', damageType: t }],
      description: `Half damage from ${t}.`,
    }),
  );
}

// ---------------------------------------------------------------------------
// Collar of Protection (ORIGINAL, not in the SRD): a wondrous item only the travelling companion wears
// ---------------------------------------------------------------------------

/** The damage types a +2 or +3 Collar of Protection may resist (one per collar, drawn when it is found). */
export const COLLAR_DAMAGE_TYPES: readonly DamageType[] = DAMAGE_TYPES_RESISTABLE;

/** The collar tiers and their rarities: +1 uncommon, +2 rare, +3 very rare. */
/** The id of the Rod of the Pact Keeper of a tier (+1 is the plain id). */
export const rodId = (tier: 1 | 2 | 3): string => (tier === 1 ? 'rod_of_the_pact_keeper' : `rod_of_the_pact_keeper_${tier}`);
/** The id of the Ring of Protection of a tier (+1 is the SRD ring and the plain id; +2 and +3 are HOUSE RULE). */
/** The id of the Wand of the War Mage of a tier (+1 is `wand_of_the_war_mage`). */
export const warMageId = (tier: 1 | 2 | 3): string => (tier === 1 ? 'wand_of_the_war_mage' : `wand_of_the_war_mage_${tier}`);

/** Attunement 'by a spellcaster' (any class or subclass that casts). */
function spellcasterOnly(item: ItemDef): ItemDef {
  item.attunementBy = { spellcaster: true, text: 'a spellcaster' };
  return item;
}

export const ringProtectionId = (tier: 1 | 2 | 3): string => (tier === 1 ? 'ring_of_protection' : `ring_of_protection_${tier}`);

export const COLLAR_RARITY: Readonly<Record<1 | 2 | 3, ItemRarity>> = { 1: 'uncommon', 2: 'rare', 3: 'veryRare' };

/** The item id of a collar: `collar_of_protection_1`, or `collar_of_protection_2_fire` and `collar_of_protection_3_fire`. */
export function collarId(tier: 1 | 2 | 3, type?: DamageType): string {
  return tier === 1 || !type ? 'collar_of_protection_1' : `collar_of_protection_${tier}_${type}`;
}

/** What a collar id means: its bonus and (from +2) its resistance; null when the id is not a collar's. */
export function parseCollarId(id: string): { tier: 1 | 2 | 3; resistance?: DamageType } | null {
  if (id === 'collar_of_protection_1') return { tier: 1 };
  const m = /^collar_of_protection_([23])_([a-z]+)$/.exec(id);
  const type = m?.[2] as DamageType | undefined;
  if (!m || !type || !COLLAR_DAMAGE_TYPES.includes(type)) return null;
  return { tier: Number(m[1]) as 2 | 3, resistance: type };
}

function collarsOfProtection(): ItemDef[] {
  const make = (tier: 1 | 2 | 3, type?: DamageType): ItemDef => {
    const passives: PassiveEffect[] = [
      { type: 'acBonus', amount: tier },
      { type: 'saveBonus', amount: tier },
    ];
    if (type) passives.push({ type: 'resistance', damageType: type });
    const item = wondrous({
      id: collarId(tier, type),
      name: `Collar of Protection +${tier}${type ? ` (${cap(type)})` : ''}`,
      family: 'collar_of_protection',
      rarity: COLLAR_RARITY[tier],
      attunement: false,
      passives,
      description: type
        ? `Companion only. +${tier} Armor Class and saves, and ${type} resistance.`
        : `Companion only. +${tier} Armor Class and saves.`,
    });
    item.companionOnly = true;
    return item;
  };
  return [make(1), ...([2, 3] as const).flatMap((t) => COLLAR_DAMAGE_TYPES.map((d) => make(t, d)))];
}

const RESISTANCE_ARMORS = ['studded_leather', 'scale_mail', 'breastplate', 'half_plate', 'chain_mail', 'splint', 'plate'];

/** Armor of Resistance (Rare, attunement) for a subset of armors x the ten SRD damage types. */
function armorsOfResistance(): ItemDef[] {
  const out: ItemDef[] = [];
  for (const armorId of RESISTANCE_ARMORS) {
    const base = findBase(ARMOR, armorId);
    for (const t of DAMAGE_TYPES_RESISTABLE) {
      out.push(
        armorOf(base, {
          id: `${base.id}_of_resistance_${t}`,
          name: `${base.name} of Resistance (${cap(t)})`,
          family: 'armor_of_resistance',
          rarity: 'rare',
          attunement: true,
          passives: [{ type: 'resistance', damageType: t }],
          description: `Half damage from ${t} while attuned.`,
        }),
      );
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 2. Ability scores
// ---------------------------------------------------------------------------

const BELTS: Array<{ id: string; label: string; score: number; rarity: ItemRarity }> = [
  { id: 'hill', label: 'hill', score: 21, rarity: 'rare' },
  { id: 'frost', label: 'frost', score: 23, rarity: 'veryRare' },
  { id: 'stone', label: 'stone', score: 23, rarity: 'veryRare' },
  { id: 'fire', label: 'fire', score: 25, rarity: 'veryRare' },
  { id: 'cloud', label: 'cloud', score: 27, rarity: 'legendary' },
  { id: 'storm', label: 'storm', score: 29, rarity: 'legendary' },
];

function beltsOfGiantStrength(): ItemDef[] {
  return BELTS.map((b) =>
    wondrous({
      id: `belt_of_giant_strength_${b.id}`,
      name: `Belt of Giant Strength (${b.label})`,
      family: 'belt_of_giant_strength',
      slot: 'belt',
      rarity: b.rarity,
      attunement: true,
      passives: [{ type: 'setAbility', ability: 'str', score: b.score }],
      description: `Raises Strength to ${b.score} if lower.`,
    }),
  );
}

// ---------------------------------------------------------------------------
// Gloves of Dexterity (ORIGINAL, not in the SRD): the Dexterity mirror of the Belts of Giant Strength, one step lower
// ---------------------------------------------------------------------------

/** The gloves, the hands-slot twin of the giant belts: Dexterity becomes 19, 21 or 23 if lower (the belts give 21, 23 and 25). */
export const GLOVES_OF_DEXTERITY: Array<{ score: 19 | 21 | 23; name: string; rarity: ItemRarity }> = [
  { score: 19, name: 'Gloves of the Cat', rarity: 'rare' },
  { score: 21, name: 'Gloves of the Lynx', rarity: 'veryRare' },
  { score: 23, name: 'Gloves of the Panther', rarity: 'veryRare' },
];

/** The item id of the gloves that set Dexterity to `score`. */
export const glovesId = (score: 19 | 21 | 23): string => `gloves_of_dexterity_${score}`;

function glovesOfDexterity(): ItemDef[] {
  return GLOVES_OF_DEXTERITY.map((g) =>
    wondrous({
      id: glovesId(g.score),
      name: g.name,
      family: 'gloves_of_dexterity',
      slot: 'hands',
      rarity: g.rarity,
      attunement: true,
      passives: [{ type: 'setAbility', ability: 'dex', score: g.score }],
      description: `Dexterity becomes ${g.score} if lower.`,
    }),
  );
}

/**
 * Oathbow (Very Rare, attunement, Longbow). SRD: a command word makes the target of an attack your sworn enemy until it dies
 * or 7 days pass; one at a time; advantage against it with this bow, no benefit from half or three-quarters cover for it, no
 * disadvantage at long range, an extra 3d6 piercing on a hit; disadvantage with all other weapons while it lives. Simplified
 * here (no button): the first creature the bow hits in a fight becomes the sworn enemy for that fight, a boss or elite first
 * when there is one; there is no new choice once it has died. The hit that names it already carries the 3d6.
 */
function oathbow(): ItemDef {
  return weaponOf(findBase(WEAPONS, 'longbow'), {
    id: 'oathbow',
    name: 'Oathbow',
    family: 'oathbow',
    rarity: 'veryRare',
    attunement: true,
    passives: [{ type: 'swornEnemy', dice: '3d6' }],
    description: 'Your first target is your sworn enemy: advantage, ignores cover, no range penalty, +3d6. Other weapons have disadvantage while it lives.',
  });
}

/**
 * Scimitar of Speed (Very Rare, attunement). SRD: +2 to attack and damage rolls, and one attack with it as a Bonus Action on each
 * of your turns. The +2 is a `weaponBonus` passive (not a +N), so the item stays a wonder of its rarity in chests.
 */
function scimitarOfSpeed(): ItemDef {
  return weaponOf(findBase(WEAPONS, 'scimitar'), {
    id: 'scimitar_of_speed',
    name: 'Scimitar of Speed',
    family: 'scimitar_of_speed',
    rarity: 'veryRare',
    attunement: true,
    passives: [{ type: 'weaponBonus', amount: 2 }, { type: 'bonusAttack' }],
    description: '+2 to attack and damage. One extra attack with it as a bonus action each turn.',
  });
}

const IOUN_STONES: Array<{ id: string; ability: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha'; label: string }> = [
  { id: 'agility', ability: 'dex', label: 'Dexterity' },
  { id: 'fortitude', ability: 'con', label: 'Constitution' },
  { id: 'insight', ability: 'wis', label: 'Wisdom' },
  { id: 'intellect', ability: 'int', label: 'Intelligence' },
  { id: 'leadership', ability: 'cha', label: 'Charisma' },
  { id: 'strength', ability: 'str', label: 'Strength' },
];

/** Ioun Stones that raise a score by 2 (Very Rare), plus Awareness and Protection (Rare). */
function iounStones(): ItemDef[] {
  const out: ItemDef[] = IOUN_STONES.map((s) =>
    wondrous({
      id: `ioun_stone_${s.id}`,
      name: `Ioun Stone (${cap(s.id)})`,
      family: 'ioun_stone',
      slot: 'head',
      rarity: 'veryRare',
      attunement: true,
      passives: [{ type: 'abilityBonus', ability: s.ability, amount: 2, max: 20 }],
      description: `Adds 2 to ${s.label}, up to 20.`,
    }),
  );
  out.push(
    wondrous({
      id: 'ioun_stone_awareness',
      name: 'Ioun Stone (Awareness)',
      family: 'ioun_stone',
      slot: 'head',
      rarity: 'rare',
      attunement: true,
      passives: [{ type: 'initiativeAdvantage' }],
      description: 'Advantage on initiative rolls.',
    }),
    wondrous({
      id: 'ioun_stone_protection',
      name: 'Ioun Stone (Protection)',
      family: 'ioun_stone',
      slot: 'head',
      rarity: 'rare',
      attunement: true,
      passives: [{ type: 'acBonus', amount: 1 }],
      description: '+1 Armor Class.',
    }),
    // HOUSE RULE: the SRD's 15 hit points an hour become 2 a turn.
    wondrous({
      id: 'ioun_stone_regeneration',
      name: 'Ioun Stone (Regeneration)',
      family: 'ioun_stone',
      slot: 'head',
      rarity: 'legendary',
      attunement: true,
      passives: [{ type: 'regeneration', amount: 2 }],
      description: 'HOUSE RULE: regain 2 hit points at the start of each of your turns.',
    }),
  );
  return out;
}

// ---------------------------------------------------------------------------
// 3. Protection and armor
// ---------------------------------------------------------------------------

/** Adamantine Armor: any medium or heavy armor except hide (Uncommon, no attunement). */
function adamantineArmors(): ItemDef[] {
  return ARMOR.filter((a) => a.armor && a.armor.category !== 'light' && a.id !== 'hide').map((base) =>
    armorOf(base, {
      id: `adamantine_${base.id}`,
      name: `Adamantine ${base.name}`,
      family: 'adamantine_armor',
      rarity: 'uncommon',
      attunement: false,
      passives: [{ type: 'critImmunity' }],
      description: 'Critical hits against the wearer are normal hits.',
    }),
  );
}

/**
 * Mithral Armor: any medium or heavy armor except hide (Uncommon). It loses the
 * Strength requirement and Stealth disadvantage; it has no passives and no
 * bonus, only that changed armor block, so we generate it only for armors the
 * change affects.
 */
function mithralArmors(): ItemDef[] {
  return ARMOR.filter(
    (a) =>
      a.armor &&
      a.armor.category !== 'light' &&
      a.id !== 'hide' &&
      (a.armor.stealthDisadvantage || a.armor.strRequirement !== undefined),
  ).map((base) => {
    const item = armorOf(base, {
      id: `mithral_${base.id}`,
      name: `Mithral ${base.name}`,
      family: 'mithral_armor',
      rarity: 'uncommon',
      attunement: false,
      description: 'No Strength requirement, no Stealth penalty.',
    });
    if (item.armor) {
      delete item.armor.strRequirement;
      delete item.armor.stealthDisadvantage;
    }
    return item;
  });
}

const DRAGON_SCALE: Array<{ color: string; type: DamageType }> = [
  { color: 'black', type: 'acid' },
  { color: 'blue', type: 'lightning' },
  { color: 'brass', type: 'fire' },
  { color: 'bronze', type: 'lightning' },
  { color: 'copper', type: 'acid' },
  { color: 'gold', type: 'fire' },
  { color: 'green', type: 'poison' },
  { color: 'red', type: 'fire' },
  { color: 'silver', type: 'cold' },
  { color: 'white', type: 'cold' },
];

/** Dragon Scale Mail (Very Rare, attunement): +1 AC and one resistance by dragon color. */
function dragonScaleMails(): ItemDef[] {
  const base = findBase(ARMOR, 'scale_mail');
  return DRAGON_SCALE.map((d) =>
    armorOf(base, {
      id: `dragon_scale_mail_${d.color}`,
      name: `Dragon Scale Mail (${cap(d.color)})`,
      family: 'dragon_scale_mail',
      rarity: 'veryRare',
      attunement: true,
      magicBonus: 1,
      passives: [{ type: 'resistance', damageType: d.type }],
      description: `+1 Armor Class and ${d.type} resistance.`,
    }),
  );
}

function elvenChains(): ItemDef[] {
  return ['chain_mail', 'chain_shirt'].map((id) => {
    const base = findBase(ARMOR, id);
    return armorOf(base, {
      id: `elven_${base.id}`,
      name: `Elven ${base.name}`,
      family: 'elven_chain',
      rarity: 'rare',
      attunement: false,
      magicBonus: 1,
      description: 'Fine elven mail. +1 Armor Class.',
    });
  });
}

function dwarvenPlates(): ItemDef[] {
  return ['half_plate', 'plate'].map((id) => {
    const base = findBase(ARMOR, id);
    return armorOf(base, {
      id: `dwarven_${base.id}`,
      name: `Dwarven ${base.name}`,
      family: 'dwarven_plate',
      rarity: 'veryRare',
      attunement: false,
      magicBonus: 2,
      description: 'Dwarf-forged plate. +2 Armor Class.',
    });
  });
}


// ---------------------------------------------------------------------------
// Timed consumables. Durations are in fights: an SRD "1 minute" or "10 minutes"
// is 1 fight, "1 hour" or longer is 3 fights.
// ---------------------------------------------------------------------------

function timedConsumable(o: {
  id: string;
  name: string;
  family: string;
  rarity: ItemRarity;
  passives: PassiveEffect[];
  fights: number;
  hover?: boolean;
  /** HOUSE RULE: also works on the drinker's companion (ItemDef.sharesWithCompanion). */
  shares?: boolean;
  description: string;
}): ItemDef {
  const timed: { effect: 'timed'; passives: PassiveEffect[]; fights: number; hover?: boolean } = {
    effect: 'timed',
    passives: o.passives,
    fights: o.fights,
  };
  if (o.hover) {
    timed.hover = true;
  }
  return {
    id: o.id,
    name: o.name,
    kind: 'consumable',
    description: o.description,
    cost: priceOf(o.family, o.rarity),
    icon: 'potion',
    rarity: o.rarity,
    ...(o.shares ? { sharesWithCompanion: true } : {}),
    consumable: timed,
  };
}

/** Potion of Resistance (Uncommon, 1 hour = 3 fights), one per SRD damage type. */
function potionsOfResistance(): ItemDef[] {
  return DAMAGE_TYPES_RESISTABLE.map((t) =>
    timedConsumable({
      id: `potion_of_resistance_${t}`,
      name: `Potion of Resistance (${cap(t)})`,
      family: 'potion_of_resistance',
      rarity: 'uncommon',
      fights: 3,
      passives: [{ type: 'resistance', damageType: t }],
      shares: true,
      description: sharedText(true, `Half ${t} damage for 3 fights.`),
    }),
  );
}

/** "You and your companion" for a potion that also works on the companion (the HOUSE RULE flag `sharesWithCompanion`). */
const sharedText = (shares: boolean, text: string): string => (shares ? `You and your companion: ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text);

const fightsText = (n: number): string => (n === 1 ? 'for the next fight' : `for the next ${n} fights`);

/** Bottled spells (original items; the spells are the SRD's): one potion for each buff in src/data/buffs.ts that has no SRD potion. */
function spellPotions(): ItemDef[] {
  return Object.values(BUFFS)
    .filter((d) => d.potion && !d.potion.srdName)
    .map((d) =>
      timedConsumable({
        id: `potion_of_${d.id}`,
        name: (d.potion as NonNullable<BuffDef['potion']>).name ?? `Potion of ${d.name}`,
        family: 'spell_potion',
        rarity: (d.potion as NonNullable<BuffDef['potion']>).rarity,
        fights: d.fights,
        passives: d.passives,
        ...((d.potion as NonNullable<BuffDef['potion']>).shares ? { shares: true } : {}),
        description: sharedText(
          (d.potion as NonNullable<BuffDef['potion']>).shares === true,
          d.passives.every((p) => p.type === 'tempHp') ? `${d.summary.replace(/\.$/, '')} when drunk.` : `${d.summary.replace(/\.$/, '')}, ${fightsText(d.fights)}.`,
        ),
      }),
    );
}

/** Potion of Giant Strength (SRD table), 1 hour = 3 fights. */
function potionsOfGiantStrength(): ItemDef[] {
  const tiers: Array<{ id: string; score: number; rarity: ItemRarity }> = [
    { id: 'hill', score: 21, rarity: 'uncommon' },
    { id: 'frost', score: 23, rarity: 'rare' },
    { id: 'stone', score: 23, rarity: 'rare' },
    { id: 'fire', score: 25, rarity: 'rare' },
    { id: 'cloud', score: 27, rarity: 'veryRare' },
    { id: 'storm', score: 29, rarity: 'legendary' },
  ];
  return tiers.map((t) =>
    timedConsumable({
      id: `potion_of_giant_strength_${t.id}`,
      name: `Potion of Giant Strength (${t.id})`,
      family: 'potion_of_giant_strength',
      rarity: t.rarity,
      fights: 3,
      passives: [{ type: 'setAbility', ability: 'str', score: t.score }],
      description: `Raises Strength to ${t.score} (if lower) for 3 fights.`,
    }),
  );
}

const ALL_DAMAGE_TYPES: DamageType[] = [
  'acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder',
];

// ---------------------------------------------------------------------------
// 4. Weapons
// ---------------------------------------------------------------------------

/** The base weapons we generate "any simple or martial" items for. */
const ANY_WEAPON_BASES = ['longsword', 'greatsword', 'shortsword', 'battleaxe', 'greataxe', 'longbow'];
/** Melee subset for "any melee weapon" items. */
const ANY_MELEE_BASES = ['longsword', 'greatsword', 'shortsword', 'battleaxe', 'greataxe'];

/**
 * Dragon Slayer: +1, extra 3d6 of the weapon's type against Dragons (Rare, no attunement).
 * The SRD formula is shared with the ORIGINAL "bane" weapons below.
 */
const SLAYER_BONUS = 1;
const SLAYER_DICE = '3d6';
const SLAYER_RARITY: ItemRarity = 'rare';

function slayerWeapons(creature: CreatureType, nameOf: (base: ItemDef) => string, idOf: (base: ItemDef) => string, family: string): ItemDef[] {
  return ANY_WEAPON_BASES.map((id) => {
    const base = findBase(WEAPONS, id);
    return weaponOf(base, {
      id: idOf(base),
      name: nameOf(base),
      family,
      rarity: SLAYER_RARITY,
      attunement: false,
      magicBonus: SLAYER_BONUS,
      passives: [{ type: 'weaponDamage', dice: SLAYER_DICE, versus: [creature] }],
      description: `+${SLAYER_BONUS} ${base.name.toLowerCase()}. Extra ${SLAYER_DICE} damage to ${creature} creatures.`,
    });
  });
}

function dragonSlayers(): ItemDef[] {
  return slayerWeapons(
    'dragon',
    (b) => `Dragon Slayer (${b.name})`,
    (b) => `dragon_slayer_${b.id}`,
    'dragon_slayer',
  );
}

/** Giant Slayer: +1, extra 2d6 of the weapon's type against Giants. The Prone-on-failed-save rider is not kept. */
function giantSlayers(): ItemDef[] {
  return ANY_WEAPON_BASES.map((id) => {
    const base = findBase(WEAPONS, id);
    return weaponOf(base, {
      id: `giant_slayer_${base.id}`,
      name: `Giant Slayer (${base.name})`,
      family: 'giant_slayer',
      rarity: 'rare',
      attunement: false,
      magicBonus: 1,
      passives: [{ type: 'weaponDamage', dice: '2d6', versus: ['giant'] }],
      description: `+1 ${base.name.toLowerCase()}. Extra 2d6 damage to giants.`,
    });
  });
}

/** Vicious Weapon: extra 2d6 damage of the weapon's type on every hit (Rare, no attunement), no plain bonus. */
function viciousWeapons(): ItemDef[] {
  return ANY_WEAPON_BASES.map((id) => {
    const base = findBase(WEAPONS, id);
    return weaponOf(base, {
      id: `vicious_${base.id}`,
      name: `Vicious Weapon (${base.name})`,
      family: 'vicious_weapon',
      rarity: 'rare',
      attunement: false,
      passives: [{ type: 'weaponDamage', dice: '2d6' }],
      description: `Adds 2d6 damage to every hit.`,
    });
  });
}

/** Weapon of Warning (Uncommon, attunement): advantage on initiative. Only the initiative part is kept. */
function weaponsOfWarning(): ItemDef[] {
  return ANY_WEAPON_BASES.map((id) => {
    const base = findBase(WEAPONS, id);
    return weaponOf(base, {
      id: `weapon_of_warning_${base.id}`,
      name: `Weapon of Warning (${base.name})`,
      family: 'weapon_of_warning',
      rarity: 'uncommon',
      attunement: true,
      passives: [{ type: 'initiativeAdvantage' }],
      description: `Advantage on initiative rolls while attuned.`,
    });
  });
}

/** Flame Tongue (Rare, attunement): extra 2d6 fire on a hit. The command-word ignition is modeled as always lit. */
function flameTongues(): ItemDef[] {
  return ANY_MELEE_BASES.map((id) => {
    const base = findBase(WEAPONS, id);
    return weaponOf(base, {
      id: `flame_tongue_${base.id}`,
      name: `Flame Tongue (${base.name})`,
      family: 'flame_tongue',
      rarity: 'rare',
      attunement: true,
      passives: [{ type: 'weaponDamage', dice: '2d6', damageType: 'fire' }],
      description: `Extra 2d6 fire damage on a hit.`,
    });
  });
}

const SWORD_BASES = ['glaive', 'greatsword', 'longsword', 'rapier', 'scimitar', 'shortsword'];

/** Frost Brand (Very Rare, attunement): extra 1d6 cold on a hit, and fire resistance while held. */
function frostBrands(): ItemDef[] {
  return SWORD_BASES.map((id) => {
    const base = findBase(WEAPONS, id);
    return weaponOf(base, {
      id: `frost_brand_${base.id}`,
      name: `Frost Brand (${base.name})`,
      family: 'frost_brand',
      rarity: 'veryRare',
      attunement: true,
      passives: [
        { type: 'weaponDamage', dice: '1d6', damageType: 'cold' },
        { type: 'resistance', damageType: 'fire' },
      ],
      description: `Extra 1d6 cold damage on a hit. Fire resistance.`,
    });
  });
}

/** Sword of Wounding (Rare, attunement): extra 2d6 necrotic on a hit. The no-healing save rider is not kept. */
function swordsOfWounding(): ItemDef[] {
  return SWORD_BASES.map((id) => {
    const base = findBase(WEAPONS, id);
    return weaponOf(base, {
      id: `sword_of_wounding_${base.id}`,
      name: `Sword of Wounding (${base.name})`,
      family: 'sword_of_wounding',
      rarity: 'rare',
      attunement: true,
      passives: [{ type: 'weaponDamage', dice: '2d6', damageType: 'necrotic' }],
      description: `Extra 2d6 necrotic damage on a hit.`,
    });
  });
}

/** Mace of Disruption (Rare, attunement): extra 2d6 radiant against fiends and undead. The destroy-at-25-HP rider is not kept. */
function maceOfDisruption(): ItemDef[] {
  const base = findBase(WEAPONS, 'mace');
  return [
    weaponOf(base, {
      id: 'mace_of_disruption',
      name: 'Mace of Disruption',
      family: 'mace_of_disruption',
      rarity: 'rare',
      attunement: true,
      passives: [{ type: 'weaponDamage', dice: '2d6', damageType: 'radiant', versus: ['fiend', 'undead'] }],
      description: 'Extra 2d6 radiant damage to fiends and undead.',
    }),
  ];
}

// ---------------------------------------------------------------------------
// Named weapons (SRD 5.2.1 "Magic Items A-Z"): the +N is a `weaponBonus` passive, not a magicBonus, so each stays a wonder of its rarity
// (chests draw it as a wonder; legendary ones only from boss chests, see ITEM_GATING.legendaryFromDepth).
// ---------------------------------------------------------------------------

/** "Any Simple or Martial weapon" bases: the usual set plus the light scimitar and the rapier. */
const ANY_BLADE_BASES = [...ANY_WEAPON_BASES, 'scimitar', 'rapier'];
/** "Any melee weapon" bases. */
const ANY_MELEE_BLADE_BASES = [...ANY_MELEE_BASES, 'scimitar', 'rapier'];

function namedWeapons(o: {
  key: string;
  name: string;
  bases: string[];
  rarity: ItemRarity;
  attunement: boolean;
  passives: PassiveEffect[];
  description: (base: ItemDef) => string;
  attunementBy?: ItemDef['attunementBy'];
  tweak?: (item: ItemDef) => void;
}): ItemDef[] {
  return o.bases.map((id) => {
    const base = findBase(WEAPONS, id);
    const item = weaponOf(base, {
      id: o.bases.length === 1 ? o.key : `${o.key}_${base.id}`,
      name: o.bases.length === 1 ? o.name : `${o.name} (${base.name})`,
      family: o.key,
      rarity: o.rarity,
      attunement: o.attunement,
      passives: o.passives.map((p) => ({ ...p })),
      description: o.description(base),
    });
    if (o.attunementBy) item.attunementBy = { ...o.attunementBy };
    o.tweak?.(item);
    return item;
  });
}

/** Holy Avenger (Legendary, attunement by a Paladin, any Simple or Martial weapon): +3, extra 2d10 radiant against Fiends and Undead, and an aura of advantage on saves against magic (the hero and its companion). */
function holyAvengers(): ItemDef[] {
  return namedWeapons({
    key: 'holy_avenger',
    name: 'Holy Avenger',
    bases: ANY_BLADE_BASES,
    rarity: 'legendary',
    attunement: true,
    attunementBy: { classId: 'paladin', text: 'a Paladin' },
    passives: [{ type: 'weaponBonus', amount: 3 }, { type: 'weaponDamage', dice: '2d10', damageType: 'radiant', versus: ['fiend', 'undead'] }, { type: 'holyAura' }],
    description: (b) => `+3 ${b.name.toLowerCase()}. Extra 2d10 radiant to fiends and undead. You and your allies near you have advantage on saves against magic.`,
  });
}

/** Vorpal Sword (Legendary, attunement; Glaive, Greatsword, Longsword or Scimitar): +3, ignores Slashing resistance, a natural 20 beheads (extra 30 slashing where it cannot). */
function vorpalSwords(): ItemDef[] {
  return namedWeapons({
    key: 'vorpal_sword',
    name: 'Vorpal Sword',
    bases: ['glaive', 'greatsword', 'longsword', 'scimitar'],
    rarity: 'legendary',
    attunement: true,
    passives: [{ type: 'weaponBonus', amount: 3 }, { type: 'behead', extra: 30 }],
    description: (b) => `+3 ${b.name.toLowerCase()} that ignores slashing resistance. A natural 20 cuts off the head and kills (bosses and headless creatures take 30 extra slashing instead).`,
  });
}

/** Defender (Legendary, attunement, any melee weapon): +3, which moves to Armor Class below half hit points (automatic). */
function defenders(): ItemDef[] {
  return namedWeapons({
    key: 'defender',
    name: 'Defender',
    bases: ANY_MELEE_BLADE_BASES,
    rarity: 'legendary',
    attunement: true,
    passives: [{ type: 'weaponBonus', amount: 3 }, { type: 'defender', amount: 3 }],
    description: (b) => `+3 ${b.name.toLowerCase()}. Below half your hit points the +3 guards you (+3 AC) instead of your attacks and damage.`,
  });
}

/** Luck Blade (Legendary, attunement; Glaive, Greatsword, Longsword, Rapier, Scimitar, Sickle or Shortsword): +1, +1 to saves, one reroll a long rest. Wish is not kept. */
function luckBlades(): ItemDef[] {
  return namedWeapons({
    key: 'luck_blade',
    name: 'Luck Blade',
    bases: ['glaive', 'greatsword', 'longsword', 'rapier', 'scimitar', 'sickle', 'shortsword'],
    rarity: 'legendary',
    attunement: true,
    passives: [{ type: 'weaponBonus', amount: 1 }, { type: 'saveBonus', amount: 1 }, { type: 'bladeLuck' }],
    description: (b) => `+1 ${b.name.toLowerCase()} and +1 to saves. Once a long rest it rerolls a failed save or a missed attack on a boss or elite.`,
  });
}

/** Hammer of Thunderbolts (Legendary, attunement; Maul or Warhammer): +1. The thunderclap charges and Giant's Bane are not kept. */
function hammersOfThunderbolts(): ItemDef[] {
  return namedWeapons({
    key: 'hammer_of_thunderbolts',
    name: 'Hammer of Thunderbolts',
    bases: ['maul', 'warhammer'],
    rarity: 'legendary',
    attunement: true,
    passives: [{ type: 'weaponBonus', amount: 1 }],
    description: (b) => `A +1 ${b.name.toLowerCase()} (its thunderclap and Giant's Bane are not kept).`,
  });
}

/** Sword of Sharpness (Very Rare, attunement; Glaive, Greatsword, Longsword or Scimitar): a natural 20 adds 14 slashing (the Exhaustion level is not kept). */
function swordsOfSharpness(): ItemDef[] {
  return namedWeapons({
    key: 'sword_of_sharpness',
    name: 'Sword of Sharpness',
    bases: ['glaive', 'greatsword', 'longsword', 'scimitar'],
    rarity: 'veryRare',
    attunement: true,
    passives: [{ type: 'critExtra', amount: 14, damageType: 'slashing' }],
    description: (b) => `A natural 20 with this ${b.name.toLowerCase()} deals 14 extra slashing damage.`,
  });
}

/** Nine Lives Stealer (Very Rare, attunement, any Simple or Martial weapon): +2; a natural 20 against a creature under 100 hit points: DC 15 Constitution save or it dies. 1d8 + 1 charges (6), back each long rest here. */
function nineLivesStealers(): ItemDef[] {
  return namedWeapons({
    key: 'nine_lives_stealer',
    name: 'Nine Lives Stealer',
    bases: ANY_BLADE_BASES,
    rarity: 'veryRare',
    attunement: true,
    passives: [{ type: 'weaponBonus', amount: 2 }, { type: 'lifeStealing', dc: 15, hpBelow: 100, charges: avgRoll(1, 8, 1) }],
    description: (b) => `+2 ${b.name.toLowerCase()}. A natural 20 against a creature under 100 hit points: DC 15 Constitution save or it dies (not constructs or undead). Six charges a long rest.`,
  });
}

/** Dwarven Thrower (Very Rare, attunement by a Dwarf or a hero attuned to a Belt of Dwarvenkind; Warhammer): +3, thrown 20/60 ft, extra 1d8 force when thrown (2d8 against Giants). It always flies back. */
function dwarvenThrower(): ItemDef[] {
  return namedWeapons({
    key: 'dwarven_thrower',
    name: 'Dwarven Thrower',
    bases: ['warhammer'],
    rarity: 'veryRare',
    attunement: true,
    attunementBy: { speciesId: 'dwarf', orAttunedTo: 'belt_of_dwarvenkind', text: 'a Dwarf or a hero attuned to a Belt of Dwarvenkind' },
    passives: [{ type: 'weaponBonus', amount: 3 }, { type: 'thrownDamage', dice: '1d8', damageType: 'force', versus: ['giant'], versusExtra: '1d8' }],
    description: () => '+3 warhammer you can throw (20/60 ft) for 1d8 extra force damage, 2d8 against giants. It returns to your hand.',
    tweak: (item) => {
      const w = item.weapon as NonNullable<ItemDef['weapon']>;
      w.properties = [...w.properties, 'thrown'];
      w.range = { normal: 4, long: 12 };
    },
  });
}

/** Sun Blade (Rare, attunement, Longsword): a finesse longsword of radiant damage, +2, extra 1d8 radiant against Undead. The light is cosmetic. */
function sunBlade(): ItemDef[] {
  return namedWeapons({
    key: 'sun_blade',
    name: 'Sun Blade',
    bases: ['longsword'],
    rarity: 'rare',
    attunement: true,
    passives: [{ type: 'weaponBonus', amount: 2 }, { type: 'weaponDamage', dice: '1d8', damageType: 'radiant', versus: ['undead'] }],
    description: () => 'A finesse longsword of radiance: +2, radiant damage, and 1d8 extra radiant damage to undead.',
    tweak: (item) => {
      const w = item.weapon as NonNullable<ItemDef['weapon']>;
      w.damage = { ...w.damage, type: 'radiant' };
      if (!w.properties.includes('finesse')) w.properties = [...w.properties, 'finesse'];
    },
  });
}

/** Sword of Life Stealing (Rare, attunement): a natural 20 deals 15 extra necrotic damage (not to Constructs or Undead) and you gain that many temporary hit points. */
function swordsOfLifeStealing(): ItemDef[] {
  return namedWeapons({
    key: 'sword_of_life_stealing',
    name: 'Sword of Life Stealing',
    bases: SWORD_BASES,
    rarity: 'rare',
    attunement: true,
    passives: [{ type: 'critExtra', amount: 15, damageType: 'necrotic', except: ['construct', 'undead'], leech: true }],
    description: (b) => `A natural 20 with this ${b.name.toLowerCase()} deals 15 extra necrotic damage and gives you as many temporary hit points (not against constructs or undead).`,
  });
}

/** Dagger of Venom (Rare, no attunement): +1; once a long rest the first hit coats: DC 15 Constitution save or 2d10 poison and Poisoned. Applied automatically to the first hit against a non-immune target (a boss or elite first). */
function daggerOfVenom(): ItemDef[] {
  return namedWeapons({
    key: 'dagger_of_venom',
    name: 'Dagger of Venom',
    bases: ['dagger'],
    rarity: 'rare',
    attunement: false,
    passives: [{ type: 'weaponBonus', amount: 1 }, { type: 'venom', dc: 15, dice: '2d10', damageType: 'poison' }],
    description: () => '+1 dagger. Once a long rest its first hit (on a boss or elite if one stands) risks 2d10 poison and the poisoned condition (DC 15 Constitution).',
  });
}

/** Berserker Axe (Rare, attunement; Battleaxe, Greataxe or Halberd): +1 and 1 more hit point per level. The curse (berserk frenzy, disadvantage with other weapons) is NOT kept. */
function berserkerAxes(): ItemDef[] {
  return namedWeapons({
    key: 'berserker_axe',
    name: 'Berserker Axe',
    bases: ['battleaxe', 'greataxe', 'halberd'],
    rarity: 'rare',
    attunement: true,
    passives: [{ type: 'weaponBonus', amount: 1 }, { type: 'maxHpBonus', perLevel: 1 }],
    description: (b) => `+1 ${b.name.toLowerCase()} and 1 extra hit point per level (without the curse).`,
  });
}

// ORIGINAL (not in the SRD): weapons of slaying for other creature types, modelled
// exactly on the SRD's Dragon Slayer (same +1 bonus, same extra 3d6, same rarity).
export const BANE_TYPES: CreatureType[] = [
  'undead',
  'fiend',
  'aberration',
  'beast',
  'construct',
  'elemental',
  'fey',
  'monstrosity',
  'ooze',
  'plant',
  'celestial',
  'humanoid',
];

/** ORIGINAL (not in the SRD): "<Type>bane <Weapon>" for each BANE_TYPES entry and slayer base weapon. */
function baneWeapons(): ItemDef[] {
  return BANE_TYPES.flatMap((t) =>
    slayerWeapons(
      t,
      (b) => `${cap(t)}bane ${b.name}`,
      (b) => `${t}bane_${b.id}`,
      'bane_weapon',
    ),
  );
}


/**
 * ORIGINAL (not in the SRD): "Runed <Weapon> of <Spell>", every base in RUNE_BASES with every spell in RUNE_SPELLS (src/data/runedWeapons.ts).
 * A weapon passive `runedSpell` (a weapon-only passive, so the +1/+2 is `weaponBonus` and the item stays a wonder of its rarity in chests).
 */
function runedWeapons(): ItemDef[] {
  const out: ItemDef[] = [];
  for (const r of RUNE_SPELLS) {
    const spell = SPELLS.find((x) => x.id === r.spellId);
    if (!spell) throw new Error(`unknown rune spell ${r.spellId}`);
    const tier = RUNE_TIERS[r.rarity];
    const cantrip = r.level === 0;
    const how = spell.resolution === 'attack' ? `+${tier.attack} to hit` : spell.resolution === 'save' ? `DC ${tier.dc}` : '';
    const what = `${spell.name}${r.level > spell.level ? ` at level ${r.level}` : ''}`;
    const area = BOW_RUNE_SPELLS.has(r.spellId) && spell.targeting.kind === 'point';
    const charges = area ? RUNE_AREA_CHARGES : RUNE_CHARGES;
    const description = area
      ? `Once per fight, on a hit, casts ${what} on the target${how ? ` (${how})` : ''}. Holds fire if you or your ally would be hit. ${charges} charges per floor.`
      : cantrip
      ? `Once per fight, on a hit, casts ${what}${how ? ` (${how})` : ''}. Base damage. ${charges} charges per floor.`
      : `Once per fight, on a hit, casts ${what}${how ? ` (${how})` : ''}. ${charges} charges per floor.`;
    for (const bonus of runeBonuses(r)) {
      for (const b of runeBases(r)) {
        out.push(
          weaponOf(findBase(WEAPONS, b), {
            id: runedId(b, r, bonus),
            name: `+${bonus} Runed ${findBase(WEAPONS, b).name} of ${spell.name}${r.level > spell.level ? ` (level ${r.level})` : ''}`,
            family: 'runed_weapon',
            rarity: runeItemRarity(r, bonus),
            attunement: true,
            passives: [
              { type: 'weaponBonus', amount: bonus },
              { type: 'runedSpell', spellId: r.spellId, level: r.level, lists: runeSpellLists(r.spellId), dc: tier.dc, attack: tier.attack, charges },
            ],
            description,
          }),
        );
      }
    }
  }
  return out;
}

/**
 * ORIGINAL (not in the SRD): "Runed <Armor> of <Spell>" (src/data/runedArmor.ts). The armor's +N is `magicBonus`; the passive `runedArmor`
 * holds the spell that switches on at the start of each fight. Light armor takes every spell, heavy armor only +1 with an uncommon one.
 */
function runedArmors(): ItemDef[] {
  const out: ItemDef[] = [];
  for (const r of RUNE_ARMOR_SPELLS) {
    const spell = SPELLS.find((x) => x.id === r.spellId);
    if (!spell) throw new Error(`unknown rune spell ${r.spellId}`);
    const what = `${spell.name}${r.level > spell.level ? ` at level ${r.level}` : ''}`;
    for (const { id, weight } of RUNE_ARMOR_BASES) {
      const base = findBase(ARMOR, id);
      for (const bonus of runeArmorBonuses(r, weight)) {
        const item = armorOf(base, {
          id: runedArmorId(id, r, bonus),
          name: `+${bonus} Runed ${base.name} of ${spell.name}${r.level > spell.level ? ` (level ${r.level})` : ''}`,
          family: 'runed_armor',
          rarity: runeArmorRarity(r, bonus),
          attunement: true,
          // The +N is an `acBonus` passive, not `magicBonus`, so the item stays a wonder of its rarity in chests (as the runed weapons' weaponBonus does).
          passives: [{ type: 'acBonus', amount: bonus }, { type: 'runedArmor', spellId: r.spellId, level: r.level, buff: r.buff, charges: RUNE_ARMOR_CHARGES }],
          description: `Each fight, casts ${what} on you. ${RUNE_ARMOR_CHARGES} charges per floor.`,
        });
        // Priced by rarity alone (a plate base would put a +1 piece above a +2 one).
        item.cost = priceOf('runed_armor', item.rarity as ItemRarity);
        out.push(item);
      }
    }
  }
  return out;
}

/*
 * Charges (wands, staffs). The SRD regains a dice roll of charges at dawn; here
 * `charges` is the average of that roll, rounded half up, as the uses per long
 * rest (1d6+1 -> 5, 1d6+4 -> 8). Where one item offers several spells, the
 * pool is split between them: each spell gets the whole casts it can afford at
 * its SRD charge cost, and at least one cast so it is reachable.
 */

function build(): MagicFamily[] {
  const families: MagicFamily[] = [];

  families.push(fam('ring_of_resistance', 'Ring of Resistance', ringsOfResistance()));
  families.push(fam('armor_of_resistance', 'Armor of Resistance', armorsOfResistance()));

  families.push(
    fam('gauntlets_of_ogre_power', 'Gauntlets of Ogre Power', [
      wondrous({
        id: 'gauntlets_of_ogre_power',
        name: 'Gauntlets of Ogre Power',
        family: 'gauntlets_of_ogre_power',
        slot: 'hands',
        rarity: 'uncommon',
        attunement: true,
        passives: [{ type: 'setAbility', ability: 'str', score: 19 }],
        description: 'Raises Strength to 19 if lower.',
      }),
    ]),
  );
  families.push(fam('belt_of_giant_strength', 'Belt of Giant Strength', beltsOfGiantStrength()));
  families.push(fam('gloves_of_dexterity', null, glovesOfDexterity()));
  families.push(
    fam('bracers_of_archery', 'Bracers of Archery', [
      wondrous({
        id: 'bracers_of_archery',
        name: 'Bracers of Archery',
        family: 'bracers_of_archery',
        slot: 'wrists',
        rarity: 'uncommon',
        attunement: true,
        passives: [{ type: 'bowDamage', amount: 2 }],
        description: '+2 damage with longbows and shortbows.',
      }),
    ]),
  );
  families.push(fam('oathbow', 'Oathbow', [oathbow()]));
  families.push(fam('scimitar_of_speed', 'Scimitar of Speed', [scimitarOfSpeed()]));
  families.push(fam('holy_avenger', 'Holy Avenger', holyAvengers()));
  families.push(fam('vorpal_sword', 'Vorpal Sword', vorpalSwords()));
  families.push(fam('defender', 'Defender', defenders()));
  families.push(fam('luck_blade', 'Luck Blade', luckBlades()));
  families.push(fam('hammer_of_thunderbolts', 'Hammer of Thunderbolts', hammersOfThunderbolts()));
  families.push(fam('sword_of_sharpness', 'Sword of Sharpness', swordsOfSharpness()));
  families.push(fam('nine_lives_stealer', 'Nine Lives Stealer', nineLivesStealers()));
  families.push(fam('dwarven_thrower', 'Dwarven Thrower', dwarvenThrower()));
  families.push(fam('sun_blade', 'Sun Blade', sunBlade()));
  families.push(fam('sword_of_life_stealing', 'Sword of Life Stealing', swordsOfLifeStealing()));
  families.push(fam('dagger_of_venom', 'Dagger of Venom', daggerOfVenom()));
  families.push(fam('berserker_axe', 'Berserker Axe', berserkerAxes()));
  families.push(
    fam('headband_of_intellect', 'Headband of Intellect', [
      wondrous({
        id: 'headband_of_intellect',
        name: 'Headband of Intellect',
        family: 'headband_of_intellect',
        slot: 'head',
        rarity: 'uncommon',
        attunement: true,
        passives: [{ type: 'setAbility', ability: 'int', score: 19 }],
        description: 'Raises Intelligence to 19 if lower.',
      }),
    ]),
  );
  families.push(
    fam('amulet_of_health', 'Amulet of Health', [
      wondrous({
        id: 'amulet_of_health',
        name: 'Amulet of Health',
        family: 'amulet_of_health',
        slot: 'neck',
        rarity: 'rare',
        attunement: true,
        passives: [{ type: 'setAbility', ability: 'con', score: 19 }],
        description: 'Raises Constitution to 19 if lower.',
      }),
    ]),
  );
  // Poison resistance is granted by the SRD only to non-dwarves; the hero is assumed not to be a dwarf.
  families.push(
    fam('belt_of_dwarvenkind', 'Belt of Dwarvenkind', [
      wondrous({
        id: 'belt_of_dwarvenkind',
        name: 'Belt of Dwarvenkind',
        family: 'belt_of_dwarvenkind',
        slot: 'belt',
        rarity: 'rare',
        attunement: true,
        passives: [
          { type: 'abilityBonus', ability: 'con', amount: 2, max: 20 },
          { type: 'resistance', damageType: 'poison' },
        ],
        description: 'Adds 2 to Constitution (up to 20). Poison resistance.',
      }),
    ]),
  );
  families.push(fam('ioun_stone', 'Ioun Stone', iounStones()));
  families.push(
    fam('periapt_of_proof_against_poison', 'Periapt of Proof against Poison', [
      wondrous({
        id: 'periapt_of_proof_against_poison',
        name: 'Periapt of Proof against Poison',
        family: 'periapt_of_proof_against_poison',
        slot: 'neck',
        rarity: 'rare',
        attunement: true,
        passives: [
          { type: 'immunity', damageType: 'poison' },
          { type: 'conditionImmunity', condition: 'poisoned' },
        ],
        description: 'Immune to poison damage and the poisoned condition.',
      }),
    ]),
  );

  families.push(fam('collar_of_protection', null, collarsOfProtection()));
  families.push(
    fam(
      'ring_of_protection',
      'Ring of Protection',
      ([1, 2, 3] as const).map((tier) =>
        wondrous({
          id: ringProtectionId(tier),
          name: tier === 1 ? 'Ring of Protection' : `Ring of Protection +${tier}`,
          family: 'ring_of_protection',
          slot: 'ring',
          // HOUSE RULE: the SRD has only the +1 ring (rare); the +2 (rare) and +3 (very rare) are ours.
          rarity: tier === 3 ? 'veryRare' : 'rare',
          attunement: true,
          passives: [
            { type: 'acBonus', amount: tier },
            { type: 'saveBonus', amount: tier },
          ],
          description: tier === 1 ? '+1 Armor Class and saving throws.' : `HOUSE RULE: +${tier} Armor Class and saving throws.`,
        }),
      ),
    ),
  );
  // Rod of the Pact Keeper (SRD): +1, +2 or +3 to the Warlock's spell attack rolls and spell save DCs. (The daily regain-a-slot feature is not played.)
  families.push(
    fam(
      'rod_of_the_pact_keeper',
      'Rod of the Pact Keeper',
      ([1, 2, 3] as const).map((tier) =>
        wondrous({
          id: rodId(tier),
          name: `Rod of the Pact Keeper +${tier}`,
          family: 'rod_of_the_pact_keeper',
          rarity: COLLAR_RARITY[tier],
          attunement: true,
          passives: [{ type: 'spellBonus', amount: tier }],
          description: `+${tier} to spell attack rolls and spell save DCs of your Warlock spells.`,
        }),
      ).map((i) => {
        i.attunementBy = { classId: 'warlock', text: 'a Warlock' };
        return i;
      }),
    ),
  );
  families.push(
    fam('cloak_of_protection', 'Cloak of Protection', [
      wondrous({
        id: 'cloak_of_protection',
        name: 'Cloak of Protection',
        family: 'cloak_of_protection',
        slot: 'cloak',
        rarity: 'uncommon',
        attunement: true,
        passives: [
          { type: 'acBonus', amount: 1 },
          { type: 'saveBonus', amount: 1 },
        ],
        description: '+1 Armor Class and saving throws.',
      }),
    ]),
  );
  families.push(
    fam('bracers_of_defense', 'Bracers of Defense', [
      wondrous({
        id: 'bracers_of_defense',
        name: 'Bracers of Defense',
        family: 'bracers_of_defense',
        slot: 'wrists',
        rarity: 'rare',
        attunement: true,
        passives: [{ type: 'unarmoredAcBonus', amount: 2 }],
        description: '+2 Armor Class with no armor or shield.',
      }),
    ]),
  );
  families.push(
    fam('cloak_of_displacement', 'Cloak of Displacement', [
      wondrous({
        id: 'cloak_of_displacement',
        name: 'Cloak of Displacement',
        family: 'cloak_of_displacement',
        slot: 'cloak',
        rarity: 'rare',
        attunement: true,
        passives: [{ type: 'displacement' }],
        description: 'Attacks against the wearer have disadvantage until it is hit.',
      }),
    ]),
  );
  families.push(fam('adamantine_armor', 'Adamantine Armor', adamantineArmors()));
  families.push(fam('mithral_armor', 'Mithral Armor', mithralArmors()));
  families.push(fam('elven_chain', 'Elven Chain', elvenChains()));
  families.push(fam('dwarven_plate', 'Dwarven Plate', dwarvenPlates()));
  families.push(
    fam('glamoured_studded_leather', 'Glamoured Studded Leather', [
      armorOf(findBase(ARMOR, 'studded_leather'), {
        id: 'glamoured_studded_leather',
        name: 'Glamoured Studded Leather',
        family: 'glamoured_studded_leather',
        rarity: 'rare',
        attunement: false,
        magicBonus: 1,
        description: 'Studded leather that looks like clothes. +1 Armor Class.',
      }),
    ]),
  );
  families.push(fam('dragon_scale_mail', 'Dragon Scale Mail', dragonScaleMails()));
  families.push(
    fam('armor_of_invulnerability', 'Armor of Invulnerability', [
      armorOf(findBase(ARMOR, 'plate'), {
        id: 'armor_of_invulnerability',
        name: 'Armor of Invulnerability',
        family: 'armor_of_invulnerability',
        rarity: 'legendary',
        attunement: true,
        passives: [
          { type: 'resistance', damageType: 'bludgeoning' },
          { type: 'resistance', damageType: 'piercing' },
          { type: 'resistance', damageType: 'slashing' },
        ],
        description: 'Resistance to bludgeoning, piercing and slashing damage.',
      }),
    ]),
  );
  families.push(
    fam('sentinel_shield', 'Sentinel Shield', [
      armorOf(findBase(SHIELDS, 'shield'), {
        id: 'sentinel_shield',
        name: 'Sentinel Shield',
        family: 'sentinel_shield',
        rarity: 'uncommon',
        attunement: false,
        passives: [{ type: 'initiativeAdvantage' }],
        description: 'Advantage on initiative rolls.',
      }),
    ]),
  );
  families.push(
    fam('shield_of_the_cavalier', 'Shield of the Cavalier', [
      armorOf(findBase(SHIELDS, 'shield'), {
        id: 'shield_of_the_cavalier',
        name: 'Shield of the Cavalier',
        family: 'shield_of_the_cavalier',
        rarity: 'veryRare',
        attunement: true,
        magicBonus: 2,
        description: 'A further +2 Armor Class on top of the shield bonus.',
      }),
    ]),
  );
  // Arrow-Catching Shield (Rare, attunement): +2 AC against ranged attack rolls; as a reaction, take a ranged attack aimed
  // at a creature within 5 ft (taken automatically for an ally; see `interceptor` in combat.ts).
  families.push(
    fam('arrow_catching_shield', 'Arrow-Catching Shield', [
      armorOf(findBase(SHIELDS, 'shield'), {
        id: 'arrow_catching_shield',
        name: 'Arrow-Catching Shield',
        family: 'arrow_catching_shield',
        rarity: 'rare',
        attunement: true,
        passives: [
          { type: 'rangedAcBonus', amount: 2 },
          { type: 'interceptRanged', cells: 1, reaction: true, weaponOnly: false },
        ],
        description: 'Turns aside arrows and bolts, and can draw a shot meant for your companion.',
      }),
    ]),
  );
  // Spellguard Shield (Very Rare, attunement): advantage on saves against spells and magical effects; spell attacks have disadvantage.
  families.push(
    fam('spellguard_shield', 'Spellguard Shield', [
      armorOf(findBase(SHIELDS, 'shield'), {
        id: 'spellguard_shield',
        name: 'Spellguard Shield',
        family: 'spellguard_shield',
        rarity: 'veryRare',
        attunement: true,
        passives: [{ type: 'spellWard' }],
        description: 'Spells are easier to resist and harder to land on its bearer.',
      }),
    ]),
  );
  // Animated Shield (Very Rare, attunement): it hovers and protects as if wielded, leaving the hands free. The bonus action
  // to animate it and its one-minute limit are not kept: it is modeled as always animate.
  families.push(
    fam('animated_shield', 'Animated Shield', [
      armorOf(findBase(SHIELDS, 'shield'), {
        id: 'animated_shield',
        name: 'Animated Shield',
        family: 'animated_shield',
        rarity: 'veryRare',
        attunement: true,
        passives: [{ type: 'handsFree' }],
        description: 'Floats at your side, leaving both hands free for a two-handed weapon.',
      }),
    ]),
  );
  // Shield of Missile Attraction (Rare, attunement, cursed): resistance to damage from ranged weapon attacks; ranged weapon
  // attacks aimed at a creature within 10 ft are aimed at the bearer instead. The curse's hold (it cannot simply be taken
  // off) is not kept: unequipping it ends both effects.
  families.push(
    fam('shield_of_missile_attraction', 'Shield of Missile Attraction', [
      armorOf(findBase(SHIELDS, 'shield'), {
        id: 'shield_of_missile_attraction',
        name: 'Shield of Missile Attraction',
        family: 'shield_of_missile_attraction',
        rarity: 'rare',
        attunement: true,
        passives: [{ type: 'rangedWeaponResistance' }, { type: 'interceptRanged', cells: 2, reaction: false, weaponOnly: true }],
        description: 'Cursed. Arrows hurt its bearer less, but archers nearby aim at it.',
      }),
    ]),
  );
  families.push(
    fam('brooch_of_shielding', 'Brooch of Shielding', [
      wondrous({
        id: 'brooch_of_shielding',
        name: 'Brooch of Shielding',
        family: 'brooch_of_shielding',
        slot: 'neck',
        rarity: 'uncommon',
        attunement: true,
        passives: [{ type: 'resistance', damageType: 'force' }],
        description: 'Resistance to force damage.',
      }),
    ]),
  );
  families.push(
    fam('periapt_of_wound_closure', 'Periapt of Wound Closure', [
      wondrous({
        id: 'periapt_of_wound_closure',
        name: 'Periapt of Wound Closure',
        family: 'periapt_of_wound_closure',
        slot: 'neck',
        rarity: 'uncommon',
        attunement: true,
        passives: [{ type: 'doubleHitDiceHealing' }],
        description: 'Doubles hit points restored by each Hit Die spent on a short rest.',
      }),
    ]),
  );
  families.push(
    fam('scarab_of_protection', 'Scarab of Protection', [
      wondrous({
        id: 'scarab_of_protection',
        name: 'Scarab of Protection',
        family: 'scarab_of_protection',
        slot: 'neck',
        rarity: 'legendary',
        attunement: true,
        passives: [{ type: 'acBonus', amount: 1 }],
        description: '+1 Armor Class.',
      }),
    ]),
  );
  families.push(
    fam('stone_of_good_luck', 'Stone of Good Luck (Luckstone)', [
      wondrous({
        id: 'stone_of_good_luck',
        name: 'Stone of Good Luck (Luckstone)',
        family: 'stone_of_good_luck',
        rarity: 'uncommon',
        attunement: true,
        passives: [{ type: 'saveBonus', amount: 1 }],
        description: '+1 to all saving throws.',
      }),
    ]),
  );

  families.push(fam('dragon_slayer', 'Dragon Slayer', dragonSlayers()));
  families.push(fam('giant_slayer', 'Giant Slayer', giantSlayers()));
  families.push(fam('vicious_weapon', 'Vicious Weapon', viciousWeapons()));
  families.push(fam('weapon_of_warning', 'Weapon of Warning', weaponsOfWarning()));
  families.push(fam('flame_tongue', 'Flame Tongue', flameTongues()));
  families.push(fam('frost_brand', 'Frost Brand', frostBrands()));
  families.push(fam('sword_of_wounding', 'Sword of Wounding', swordsOfWounding()));
  families.push(fam('mace_of_disruption', 'Mace of Disruption', maceOfDisruption()));

  // Movement and terrain
  families.push(
    fam('ring_of_feather_falling', 'Ring of Feather Falling', [
      wondrous({
        id: 'ring_of_feather_falling',
        name: 'Ring of Feather Falling',
        family: 'ring_of_feather_falling',
        slot: 'ring',
        rarity: 'rare',
        attunement: true,
        passives: [{ type: 'ignoreHazard', hazard: 'fall' }],
        description: 'Falls cause no damage.',
      }),
    ]),
  );
  // Rings from the SRD that mean something here (Evasion, Regeneration, Warmth, Shooting Stars).
  // Ring of Mind Shielding (thoughts, lies, alignment: nothing in a dungeon crawl) and Ring of Jumping (no jumping in the engine) are left out.
  families.push(
    fam('ring_of_evasion', 'Ring of Evasion', [
      wondrous({
        id: 'ring_of_evasion',
        name: 'Ring of Evasion',
        family: 'ring_of_evasion',
        slot: 'ring',
        rarity: 'rare',
        attunement: true,
        passives: [{ type: 'evasion', charges: 3 }],
        description: 'Three charges. A failed Dexterity save that matters becomes a success (your reaction). 1d3 charges return after a long rest.',
      }),
    ]),
  );
  // HOUSE RULE translation: the SRD's 1d6 hit points every 10 minutes is 1d6 after each fight won (a fight is ten minutes, DESIGN.md).
  families.push(
    fam('ring_of_regeneration', 'Ring of Regeneration', [
      wondrous({
        id: 'ring_of_regeneration',
        name: 'Ring of Regeneration',
        family: 'ring_of_regeneration',
        slot: 'ring',
        rarity: 'veryRare',
        attunement: true,
        passives: [{ type: 'fightRegen', dice: '1d6' }],
        description: 'Regain 1d6 hit points after every fight you win (ten minutes pass in a fight).',
      }),
    ]),
  );
  families.push(
    fam('ring_of_warmth', 'Ring of Warmth', [
      wondrous({
        id: 'ring_of_warmth',
        name: 'Ring of Warmth',
        family: 'ring_of_warmth',
        slot: 'ring',
        rarity: 'uncommon',
        attunement: true,
        passives: [{ type: 'resistance', damageType: 'cold' }],
        description: 'Half damage from cold.',
      }),
    ]),
  );
  // HOUSE RULE: the SRD ring shares six charges between its powers; here each power has its own charges (Faerie Fire 2, Shooting Stars 3, Ball Lightning 1) back after a long rest. Light and Dancing Lights are left out.
  families.push(
    fam('ring_of_shooting_stars', 'Ring of Shooting Stars', [
      wondrous({
        id: 'ring_of_shooting_stars',
        name: 'Ring of Shooting Stars',
        family: 'ring_of_shooting_stars',
        slot: 'ring',
        rarity: 'veryRare',
        attunement: true,
        passives: [
          { type: 'castSpell', spellId: 'faerie_fire', charges: 2, saveDc: 15 },
          { type: 'castSpell', spellId: 'shooting_stars', charges: 3, saveDc: 15 },
          { type: 'castSpell', spellId: 'ball_lightning', charges: 1, saveDc: 15 },
        ],
        description: 'Casts Faerie Fire (2), Shooting Stars (3, 5d4 fire) and Ball Lightning (1, 4d12 lightning), DC 15, back after a long rest.',
      }),
    ]),
  );
  families.push(
    fam('ring_of_water_walking', 'Ring of Water Walking', [
      wondrous({
        id: 'ring_of_water_walking',
        name: 'Ring of Water Walking',
        family: 'ring_of_water_walking',
        slot: 'ring',
        rarity: 'uncommon',
        attunement: false,
        passives: [{ type: 'ignoreHazard', hazard: 'water' }],
        description: 'Walk on water.',
      }),
    ]),
  );
  families.push(
    fam('boots_of_the_winterlands', 'Boots of the Winterlands', [
      wondrous({
        id: 'boots_of_the_winterlands',
        name: 'Boots of the Winterlands',
        family: 'boots_of_the_winterlands',
        slot: 'feet',
        rarity: 'uncommon',
        attunement: true,
        passives: [
          { type: 'resistance', damageType: 'cold' },
          { type: 'ignoreHazard', hazard: 'ice' },
        ],
        description: 'Cold resistance and sure footing on ice.',
      }),
    ]),
  );
  // Winged Boots (SRD 5.2, uncommon, attunement): a fly speed equal to the walking speed for up to 4 hours a day. HOUSE RULE: 3 fights of
  // flight a long rest (see FLIGHT.bootsFights); in a fight the wearer may be aloft (src/rules/flight.ts).
  families.push(
    fam('winged_boots', 'Winged Boots', [
      wondrous({
        id: 'winged_boots',
        name: 'Winged Boots',
        family: 'winged_boots',
        slot: 'feet',
        rarity: 'uncommon',
        attunement: true,
        passives: [{ type: 'flight', fights: 3 }],
        description: 'Fly for 3 fights between long rests: rise out of the reach of melee foes.',
      }),
    ]),
  );
  // The SRD ring stops Paralyzed/Restrained only from magic; here it blocks both conditions from every source.
  families.push(
    fam('ring_of_free_action', 'Ring of Free Action', [
      wondrous({
        id: 'ring_of_free_action',
        name: 'Ring of Free Action',
        family: 'ring_of_free_action',
        slot: 'ring',
        rarity: 'rare',
        attunement: true,
        passives: [
          { type: 'conditionImmunity', condition: 'paralyzed' },
          { type: 'conditionImmunity', condition: 'restrained' },
        ],
        description: 'Immune to paralyzed and restrained.',
      }),
    ]),
  );
  families.push(
    fam('cloak_of_arachnida', 'Cloak of Arachnida', [
      wondrous({
        id: 'cloak_of_arachnida',
        name: 'Cloak of Arachnida',
        family: 'cloak_of_arachnida',
        slot: 'cloak',
        rarity: 'veryRare',
        attunement: true,
        passives: [
          { type: 'resistance', damageType: 'poison' },
          { type: 'castSpell', spellId: 'web', charges: 1, saveDc: 13 },
        ],
        description: 'Poison resistance. Casts Web (DC 13) once per long rest.',
      }),
    ]),
  );

  // Wands and staffs (no slot: they work from the pack)
  const regain1d6p1 = avgRoll(1, 6, 1); // 5
  families.push(
    fam('wand_of_magic_missiles', 'Wand of Magic Missiles', [
      wondrous({
        id: 'wand_of_magic_missiles',
        name: 'Wand of Magic Missiles',
        family: 'wand_of_magic_missiles',
        rarity: 'uncommon',
        attunement: false,
        passives: [{ type: 'castSpell', spellId: 'magic_missile', charges: regain1d6p1, extra: 3 }],
        description: `SRD: no attunement. Casts Magic Missile, ${regain1d6p1} charges per long rest; each extra charge spent adds a level (a dart).`,
      }),
    ]),
  );
  families.push(
    fam('wand_of_fireballs', 'Wand of Fireballs', [
      spellcasterOnly(wondrous({
        id: 'wand_of_fireballs',
        name: 'Wand of Fireballs',
        family: 'wand_of_fireballs',
        rarity: 'rare',
        attunement: true,
        passives: [{ type: 'castSpell', spellId: 'fireball', charges: regain1d6p1, saveDc: 15, extra: 3 }],
        description: `Casts Fireball (DC 15), ${regain1d6p1} charges per long rest; each extra charge spent adds a level (+1d6).`,
      })),
    ]),
  );
  families.push(
    fam('wand_of_lightning_bolts', 'Wand of Lightning Bolts', [
      spellcasterOnly(wondrous({
        id: 'wand_of_lightning_bolts',
        name: 'Wand of Lightning Bolts',
        family: 'wand_of_lightning_bolts',
        rarity: 'rare',
        attunement: true,
        passives: [{ type: 'castSpell', spellId: 'lightning_bolt', charges: regain1d6p1, saveDc: 15, extra: 3 }],
        description: `Casts Lightning Bolt (DC 15), ${regain1d6p1} charges per long rest; each extra charge spent adds a level (+1d6).`,
      })),
    ]),
  );
  families.push(
    fam('wand_of_web', 'Wand of Web', [
      spellcasterOnly(wondrous({
        id: 'wand_of_web',
        name: 'Wand of Web',
        family: 'wand_of_web',
        rarity: 'uncommon',
        attunement: true,
        passives: [{ type: 'castSpell', spellId: 'web', charges: regain1d6p1, saveDc: 13 }],
        description: `Casts Web (DC 13), ${regain1d6p1} times per long rest.`,
      })),
    ]),
  );
  // Hold Person costs 2 charges: floor(5 / 2) = 2 casts. Hold Monster (5 charges) is not offered.
  families.push(
    fam('wand_of_binding', 'Wand of Binding', [
      spellcasterOnly(wondrous({
        id: 'wand_of_binding',
        name: 'Wand of Binding',
        family: 'wand_of_binding',
        rarity: 'rare',
        attunement: true,
        passives: [{ type: 'castSpell', spellId: 'hold_person', charges: Math.floor(regain1d6p1 / 2), saveDc: 17 }],
        description: 'Casts Hold Person (DC 17) twice per long rest.',
      })),
    ]),
  );
  // Wand of Fear (SRD, rare, attunement by a spellcaster): the Cone of Fear (2 charges, DC 15 Wisdom); Command is not played. 7 charges: 5 a rest here, so 2 casts.
  families.push(
    fam('wand_of_fear', 'Wand of Fear', [
      spellcasterOnly(wondrous({
        id: 'wand_of_fear',
        name: 'Wand of Fear',
        family: 'wand_of_fear',
        rarity: 'rare',
        attunement: true,
        passives: [{ type: 'castSpell', spellId: 'fear', charges: Math.floor(regain1d6p1 / 2), saveDc: 15 }],
        description: 'Casts Fear (DC 15), twice per long rest (2 charges each).',
      })),
    ]),
  );
  // Wand of Paralysis (SRD, rare, attunement by a spellcaster): a ray, 1 charge, DC 15. HOUSE RULE: it casts Hold Monster (a Wisdom save, not the SRD Constitution save).
  families.push(
    fam('wand_of_paralysis', 'Wand of Paralysis', [
      spellcasterOnly(wondrous({
        id: 'wand_of_paralysis',
        name: 'Wand of Paralysis',
        family: 'wand_of_paralysis',
        rarity: 'rare',
        attunement: true,
        passives: [{ type: 'castSpell', spellId: 'hold_monster', charges: regain1d6p1, saveDc: 15 }],
        description: `Casts Hold Monster (DC 15), ${regain1d6p1} charges per long rest. HOUSE RULE: a Wisdom save (the SRD ray asks Constitution).`,
      })),
    ]),
  );
  // 8 charges: Cure Wounds at 1 charge each (3 casts) leaves 5 for one Mass Cure Wounds.
  families.push(
    fam('staff_of_healing', 'Staff of Healing', [
      wondrous({
        id: 'staff_of_healing',
        name: 'Staff of Healing',
        family: 'staff_of_healing',
        rarity: 'rare',
        attunement: true,
        passives: [
          { type: 'castSpell', spellId: 'cure_wounds', charges: 3 },
          { type: 'castSpell', spellId: 'mass_cure_wounds', charges: 1 },
        ],
        description: 'Casts Cure Wounds three times and Mass Cure Wounds once per long rest.',
      }),
    ]),
  );
  // 8 charges: Burning Hands 1 + Fireball 3 + Wall of Fire 4 = 8 exactly, one cast each.
  families.push(
    fam('staff_of_fire', 'Staff of Fire', [
      wondrous({
        id: 'staff_of_fire',
        name: 'Staff of Fire',
        family: 'staff_of_fire',
        rarity: 'veryRare',
        attunement: true,
        passives: [
          { type: 'resistance', damageType: 'fire' },
          { type: 'castSpell', spellId: 'burning_hands', charges: 1 },
          { type: 'castSpell', spellId: 'fireball', charges: 1 },
          { type: 'castSpell', spellId: 'wall_of_fire', charges: 1 },
        ],
        description: 'Fire resistance. Casts Burning Hands, Fireball and Wall of Fire once each per long rest.',
      }),
    ]),
  );
  // 8 charges: Cone of Cold 5 + Ice Storm 4 = 9, one cast each (Fog Cloud and Wall of Ice are not offered).
  families.push(
    fam('staff_of_frost', 'Staff of Frost', [
      wondrous({
        id: 'staff_of_frost',
        name: 'Staff of Frost',
        family: 'staff_of_frost',
        rarity: 'veryRare',
        attunement: true,
        passives: [
          { type: 'resistance', damageType: 'cold' },
          { type: 'castSpell', spellId: 'cone_of_cold', charges: 1 },
          { type: 'castSpell', spellId: 'ice_storm', charges: 1 },
        ],
        description: 'Cold resistance. Casts Cone of Cold and Ice Storm once each per long rest.',
      }),
    ]),
  );
  // ---- Very rare and legendary items for the casters (Cleric, Warlock, Wizard Knight). HOUSE RULE for all of them: attunement is
  // 'by a spellcaster' (the SRD names Sorcerer, Warlock, Wizard for most), so any class or subclass that casts may attune.
  // Staff of Power (Very Rare, attunement): SRD +2 to spell attack rolls, AC and saving throws (and a +2 quarterstaff, dropped).
  // Charges (20 a dawn) become one cast each of four of its spells a long rest (HOUSE RULE). Held in the pack, like the other staffs.
  families.push(
    fam('staff_of_power', 'Staff of Power', [
      spellcasterOnly(
        wondrous({
          id: 'staff_of_power',
          name: 'Staff of Power',
          family: 'staff_of_power',
          rarity: 'veryRare',
          attunement: true,
          passives: [
            { type: 'acBonus', amount: 2 },
            { type: 'saveBonus', amount: 2 },
            { type: 'spellAttackBonus', amount: 2 },
            { type: 'castSpell', spellId: 'fireball', charges: 1, saveDc: 17 },
            { type: 'castSpell', spellId: 'lightning_bolt', charges: 1, saveDc: 17 },
            { type: 'castSpell', spellId: 'cone_of_cold', charges: 1, saveDc: 17 },
            { type: 'castSpell', spellId: 'hold_monster', charges: 1, saveDc: 17 },
          ],
          description: 'HOUSE RULE: spellcasters only; charges are one cast each a long rest. +2 Armor Class, saving throws and spell attack rolls. Casts Fireball, Lightning Bolt, Cone of Cold and Hold Monster (DC 17) once each.',
        }),
      ),
    ]),
  );
  // Staff of the Magi (Legendary, attunement): SRD +2 to spell attack rolls, advantage on saves against spells, a stock of spells and
  // Spell Absorption (dropped: the advantage stands in for it). Charges (50) become one cast of four spells and two Magic Missiles.
  families.push(
    fam('staff_of_the_magi', 'Staff of the Magi', [
      spellcasterOnly(
        wondrous({
          id: 'staff_of_the_magi',
          name: 'Staff of the Magi',
          family: 'staff_of_the_magi',
          rarity: 'legendary',
          attunement: true,
          passives: [
            { type: 'spellAttackBonus', amount: 2 },
            { type: 'magicResistance' },
            { type: 'castSpell', spellId: 'magic_missile', charges: 2 },
            { type: 'castSpell', spellId: 'fireball', charges: 1, saveDc: 18 },
            { type: 'castSpell', spellId: 'lightning_bolt', charges: 1, saveDc: 18 },
            { type: 'castSpell', spellId: 'ice_storm', charges: 1, saveDc: 18 },
            { type: 'castSpell', spellId: 'wall_of_fire', charges: 1, saveDc: 18 },
          ],
          description: 'HOUSE RULE: spellcasters only; charges are casts a long rest. +2 spell attack rolls, advantage on saves against spells (Spell Absorption simplified to it). Casts Magic Missile twice and Fireball, Lightning Bolt, Ice Storm and Wall of Fire (DC 18) once each.',
        }),
      ),
    ]),
  );
  // Robe of the Archmagi (Legendary, attunement, SRD by a Sorcerer, Warlock or Wizard): base AC 15 + Dexterity with no armor, advantage on
  // saves against spells, +2 to spell save DC and spell attack rolls. HOUSE RULE: any spellcaster, and it also stands over light armor.
  families.push(
    fam('robe_of_the_archmagi', 'Robe of the Archmagi', [
      spellcasterOnly(
        wondrous({
          id: 'robe_of_the_archmagi',
          name: 'Robe of the Archmagi',
          family: 'robe_of_the_archmagi',
          slot: 'cloak',
          rarity: 'legendary',
          attunement: true,
          passives: [{ type: 'unarmoredBaseAc', ac: 15 }, { type: 'magicResistance' }, { type: 'spellBonus', amount: 2 }],
          description: 'HOUSE RULE: any spellcaster; also over light armor. Armor Class 15 + Dexterity with no armor, advantage on saves against spells, +2 to spell save DC and spell attack rolls.',
        }),
      ),
    ]),
  );
  // Ring of Spell Turning (Legendary, attunement): SRD advantage on saves against spells, and a spell that fails its save and targets only you is reflected (dropped).
  families.push(
    fam('ring_of_spell_turning', 'Ring of Spell Turning', [
      wondrous({
        id: 'ring_of_spell_turning',
        name: 'Ring of Spell Turning',
        family: 'ring_of_spell_turning',
        slot: 'ring',
        rarity: 'legendary',
        attunement: true,
        passives: [{ type: 'magicResistance' }],
        description: 'Advantage on saving throws against spells and magical effects (the reflecting is not played).',
      }),
    ]),
  );
  // Mantle of Spell Resistance (Rare, attunement): advantage on saves against spells.
  families.push(
    fam('mantle_of_spell_resistance', 'Mantle of Spell Resistance', [
      wondrous({
        id: 'mantle_of_spell_resistance',
        name: 'Mantle of Spell Resistance',
        family: 'mantle_of_spell_resistance',
        slot: 'cloak',
        rarity: 'rare',
        attunement: true,
        passives: [{ type: 'magicResistance' }],
        description: 'Advantage on saving throws against spells and magical effects.',
      }),
    ]),
  );
  // Wand of the War Mage +1/+2/+3 (Uncommon, Rare, Very Rare; attunement by a spellcaster): +N to spell attack rolls (the ignored half cover is not played).
  families.push(
    fam(
      'wand_of_the_war_mage',
      'Wand of the War Mage',
      ([1, 2, 3] as const).map((tier) =>
        spellcasterOnly(
          wondrous({
            id: warMageId(tier),
            name: `Wand of the War Mage +${tier}`,
            family: 'wand_of_the_war_mage',
            rarity: tier === 1 ? 'uncommon' : tier === 2 ? 'rare' : 'veryRare',
            attunement: true,
            passives: [{ type: 'spellAttackBonus', amount: tier }],
            description: `HOUSE RULE: spellcasters only. +${tier} to spell attack rolls.`,
          }),
        ),
      ),
    ),
  );
  // Ioun Stone (Regeneration) (Legendary, attunement): SRD regain 15 hit points an hour; HOUSE RULE 2 a turn in a fight.
  // (Added to the Ioun Stone family below.)
  families.push(
    fam('circlet_of_blasting', 'Circlet of Blasting', [
      wondrous({
        id: 'circlet_of_blasting',
        name: 'Circlet of Blasting',
        family: 'circlet_of_blasting',
        slot: 'head',
        rarity: 'uncommon',
        attunement: false,
        passives: [{ type: 'castSpell', spellId: 'scorching_ray', charges: 1, attackBonus: 5 }],
        description: 'Casts Scorching Ray (+5 to hit) once per long rest.',
      }),
    ]),
  );

  // Timed consumables (see timedConsumable).
  families.push(fam('potion_of_resistance', 'Potion of Resistance', potionsOfResistance()));
  families.push(fam('potion_of_giant_strength', 'Potion of Giant Strength', potionsOfGiantStrength()));
  families.push(
    fam('potion_of_invulnerability', 'Potion of Invulnerability', [
      timedConsumable({
        id: 'potion_of_invulnerability',
        name: 'Potion of Invulnerability',
        family: 'potion_of_invulnerability',
        rarity: 'rare',
        fights: 1,
        passives: ALL_DAMAGE_TYPES.map((t): PassiveEffect => ({ type: 'resistance', damageType: t })),
        description: 'Resistance to all damage for the next fight.',
      }),
    ]),
  );
  // Potion of Growth (Uncommon): the enlarge effect of Enlarge/Reduce for 10 minutes (1 fight). See the enlarge entry of src/data/buffs.ts.
  families.push(
    fam('potion_of_growth', 'Potion of Growth', [
      timedConsumable({
        id: 'potion_of_growth',
        name: 'Potion of Growth',
        family: 'potion_of_growth',
        rarity: 'uncommon',
        fights: (BUFFS['enlarge'] as BuffDef).fights,
        passives: (BUFFS['enlarge'] as BuffDef).passives,
        description: 'Next fight: +1d4 weapon damage and advantage on Strength saves.',
      }),
    ]),
  );
  // Potion of Speed: the Haste spell for 1 minute (1 fight), no concentration. See the haste entry of src/data/buffs.ts.
  families.push(
    fam('potion_of_speed', 'Potion of Speed', [
      timedConsumable({
        id: 'potion_of_speed',
        name: 'Potion of Speed',
        family: 'potion_of_speed',
        rarity: 'veryRare',
        fights: (BUFFS['haste'] as BuffDef).fights,
        passives: (BUFFS['haste'] as BuffDef).passives,
        description: 'Next fight: double speed, +2 Armor Class, advantage on Dexterity saves, one extra weapon attack each turn.',
      }),
    ]),
  );
  families.push(
    fam('potion_of_flying', 'Potion of Flying', [
      timedConsumable({
        id: 'potion_of_flying',
        name: 'Potion of Flying',
        family: 'potion_of_flying',
        rarity: 'veryRare',
        fights: 3,
        hover: true,
        passives: [{ type: 'flight' }],
        description: 'Fly and hover for 3 fights.',
      }),
    ]),
  );
  // Potion of Heroism (Rare): 10 Temporary Hit Points, the Bless spell and immunity to Frightened for 1 hour (3 fights; the hit points come once).
  families.push(
    fam('potion_of_heroism', 'Potion of Heroism', [
      timedConsumable({
        id: 'potion_of_heroism',
        name: 'Potion of Heroism',
        family: 'potion_of_heroism',
        rarity: 'rare',
        fights: 3,
        passives: [{ type: 'tempHp', amount: 10 }, { type: 'bless' }, { type: 'conditionImmunity', condition: 'frightened' }],
        shares: true,
        description: sharedText(true, '10 temporary hit points now, +1d4 to attack rolls and saves, and no fear, for 3 fights.'),
      }),
    ]),
  );
  // ORIGINAL items (not in the SRD): SRD buff and defense spells in a bottle, for a party with no full caster. Each does
  // what the spell does, without concentration; "10 minutes" is 1 fight and "1 hour" or more is 3, as for the potions above.
  families.push(fam('spell_potion', null, spellPotions()));
  // Oil of Slipperiness: Freedom of Movement for 8 hours (3 fights, HOUSE RULE: the whole oil, for you and your companion); the grease-on-the-ground use is not modelled.
  families.push(
    fam('oil_of_slipperiness', 'Oil of Slipperiness', [
      timedConsumable({
        id: 'oil_of_slipperiness',
        name: 'Oil of Slipperiness',
        family: 'oil_of_slipperiness',
        rarity: 'uncommon',
        fights: 3,
        passives: [
          { type: 'conditionImmunity', condition: 'paralyzed' },
          { type: 'conditionImmunity', condition: 'restrained' },
          { type: 'conditionImmunity', condition: 'grappled' },
          { type: 'conditionImmunity', condition: 'slowed' },
          { type: 'freedom' },
        ],
        shares: true,
        description: sharedText(true, 'Cannot be paralyzed, restrained, grappled or slowed. Grapples fall away and difficult terrain is free, for 3 fights.'),
      }),
    ]),
  );
  // ORIGINAL (not in the SRD): Dust of Appearance. Thrown in a fight at a spot within 20 ft: invisible creatures in the 10-ft cloud
  // become visible and cannot hide or turn invisible for 1 minute (10 rounds). A thrown item, not a drink: see the `dustReveal` action in character.ts.
  families.push(
    fam('dust_of_appearance', null, [
      timedConsumable({
        id: 'dust_of_appearance',
        name: 'Dust of Appearance',
        family: 'dust_of_appearance',
        rarity: 'uncommon',
        fights: 1,
        passives: [{ type: 'revealInvisible', rounds: 10 }],
        description: 'Throw it at a spot within 20 ft: invisible creatures in the 10-ft cloud become visible and cannot hide or turn invisible for 10 rounds.',
      }),
    ]),
  );


  // Summon items (src/rules/summon.ts, docs/SUMMONS.md). Worn from the pack like a wand. The Elemental Gem and the Horn of Valhalla are used up;
  // the Bag of Tricks and the Figurines work once a floor (back on taking the stairs, not from a rest). One summon item a fight.
  const gemColours: [string, string, string, ItemRarity][] = [
    ['air', 'Blue Sapphire', 'air', 'uncommon'],
    ['earth', 'Yellow Diamond', 'earth', 'uncommon'],
    ['fire', 'Red Corundum', 'fire', 'uncommon'],
    ['water', 'Emerald', 'water', 'uncommon'],
  ];
  families.push(
    fam('elemental_gem', 'Elemental Gem', gemColours.map(([el, stone, , rarity]) =>
      wondrous({
        id: `elemental_gem_${el}`,
        name: `Elemental Gem (${stone})`,
        family: 'elemental_gem',
        rarity,
        attunement: false,
        passives: [{ type: 'summonItem', spec: `gem_${el}`, use: 'consumed' }],
        description: `Once, in a fight: a ${el} spirit fights for you for an hour (HOUSE RULE: three fights, or until it falls or the floor ends). The gem is used up.`,
      }),
    )),
  );
  const bags: [string, string][] = [['gray', 'Gray'], ['rust', 'Rust'], ['tan', 'Tan']];
  families.push(
    fam('bag_of_tricks', 'Bag of Tricks', bags.map(([colour, label]) =>
      wondrous({
        id: `bag_of_tricks_${colour}`,
        name: `Bag of Tricks (${label})`,
        family: 'bag_of_tricks',
        rarity: 'uncommon',
        attunement: false,
        passives: [{ type: 'summonItem', spec: `bag_${colour}`, use: 'floor' }],
        description: 'Once a floor, in a fight: a random beast tumbles out and fights for you until the fight ends.',
      }),
    )),
  );
  const figurines: [string, string, ItemRarity, string][] = [
    ['onyx_dog', 'Onyx Dog', 'rare', 'A hound of black stone'],
    ['silver_raven', 'Silver Raven', 'uncommon', 'A silver raven'],
    ['ivory_goats', 'Ivory Goats', 'rare', 'Three ivory goats'],
    ['bronze_griffon', 'Bronze Griffon', 'rare', 'A bronze griffon'],
    ['golden_lions', 'Golden Lions', 'rare', 'Two golden lions'],
    ['marble_elephant', 'Marble Elephant', 'veryRare', 'A marble elephant'],
  ];
  families.push(
    fam('figurine_of_wondrous_power', 'Figurine of Wondrous Power', figurines.map(([key, name, rarity, what]) =>
      wondrous({
        id: `figurine_${key}`,
        name: `Figurine of Wondrous Power (${name})`,
        family: 'figurine_of_wondrous_power',
        rarity,
        attunement: false,
        passives: [{ type: 'summonItem', spec: `figurine_${key}`, use: 'floor' }],
        description: `Once a floor, in a fight: ${what.toLowerCase()} comes alive and fights for you until the fight ends.`,
      }),
    )),
  );
  const horns: [string, string, number, ItemRarity][] = [['silver', 'Silver', 2, 'rare'], ['brass', 'Brass', 3, 'rare'], ['bronze', 'Bronze', 4, 'veryRare'], ['iron', 'Iron', 5, 'legendary']];
  families.push(
    fam('horn_of_valhalla', 'Horn of Valhalla', horns.map(([key, label, n, rarity]) =>
      wondrous({
        id: `horn_of_valhalla_${key}`,
        name: `Horn of Valhalla (${label})`,
        family: 'horn_of_valhalla',
        rarity,
        attunement: false,
        passives: [{ type: 'summonItem', spec: `horn_${key}`, use: 'consumed' }],
        description: `Once, in a fight: ${n} spirit warriors answer the horn until the fight ends (three at most can stand; the rest lend their strength). The horn is used up.`,
      }),
    )),
  );

  // ORIGINAL (not in the SRD): weapons of slaying for other creature types.
  families.push(fam('bane_weapon', null, baneWeapons()));
  // ORIGINAL (not in the SRD): weapons that cast a stored spell on a hit.
  families.push(fam('runed_weapon', null, runedWeapons()));
  families.push(fam('runed_armor', null, runedArmors()));

  return families;
}

export const MAGIC_FAMILIES: MagicFamily[] = build();

/** SRD "Ammunition of Slaying", one single-use arrow per creature type (HOUSE RULE: found in chests, never sold). Not a worn magic item, so not in MAGIC_ITEMS. */
export const ARROWS_OF_SLAYING: ItemDef[] = arrowsOfSlaying();

/** Every magic item defined here. The ORIGINAL ones are listed in ORIGINAL_ITEM_IDS. */
export const MAGIC_ITEMS: ItemDef[] = MAGIC_FAMILIES.flatMap((f) => f.items);

/** Ids of items that are not in the SRD (the "bane" weapons). */
export const ORIGINAL_ITEM_IDS: Set<string> = new Set(
  MAGIC_FAMILIES.filter((f) => f.srdName === null).flatMap((f) => f.items.map((i) => i.id)),
);

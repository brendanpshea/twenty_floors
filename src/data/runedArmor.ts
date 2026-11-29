import type { ItemRarity } from '../core/types';
import { RUNE_REST_DIE, runeItemRarity, type RuneSpell } from './runedWeapons';

/*
 * RUNED ARMOR (ORIGINAL, not in the SRD): "Runed <Armor> of <Spell>". Armor holds ONE abjuration or illusion spell that switches on by
 * itself as each fight starts (before the first turn): no action, no concentration, no button, and it lasts that fight only. It spends one
 * charge; 4 charges per floor, refilled on entering a floor, and a long rest gives back 1d4 (RUNE_REST_DIE), never past the maximum.
 * The armor is +1, +2 or +3 and needs attunement. It is never sold; it is found. Lighter armor is more common (see armorLootWeight).
 */

/** Charges per floor, and the die a long rest rolls (RUNE_REST_DIE, shared with runed weapons). */
export const RUNE_ARMOR_CHARGES = 4;
export { RUNE_REST_DIE };

export interface RuneArmorSpell extends RuneSpell {
  /** The BUFFS id (src/data/buffs.ts) the spell puts on the wearer. */
  buff: string;
}

/**
 * The spells, by rarity. All abjuration or illusion in src/data/spells.ts (a test pins it). Dropped: Stoneskin (transmutation there),
 * Globe of Invulnerability (it would need every enemy spell checked against its level), Shield, Invisibility and Sanctuary (by request).
 */
export const RUNE_ARMOR_SPELLS: readonly RuneArmorSpell[] = [
  { spellId: 'blade_ward', level: 0, rarity: 'uncommon', buff: 'blade_ward' },
  { spellId: 'shield_of_faith', level: 1, rarity: 'uncommon', buff: 'shield_of_faith' },
  { spellId: 'protection_from_evil_and_good', level: 1, rarity: 'uncommon', buff: 'protection' },
  { spellId: 'armor_of_agathys', level: 1, rarity: 'uncommon', buff: 'armor_of_agathys' },
  { spellId: 'blur', level: 2, rarity: 'rare', buff: 'blur' },
  { spellId: 'mirror_image', level: 2, rarity: 'rare', buff: 'mirror_image' },
  { spellId: 'aid', level: 2, rarity: 'rare', buff: 'aid' },
  { spellId: 'protection_from_energy', level: 3, rarity: 'rare', buff: 'protection_from_energy' },
  { spellId: 'armor_of_agathys', level: 3, rarity: 'rare', buff: 'armor_of_agathys_3' },
  { spellId: 'greater_invisibility', level: 4, rarity: 'veryRare', buff: 'greater_invisibility' },
  { spellId: 'death_ward', level: 4, rarity: 'veryRare', buff: 'death_ward' },
  { spellId: 'freedom_of_movement', level: 4, rarity: 'veryRare', buff: 'freedom_of_movement' },
];

export type ArmorWeight = 'light' | 'medium' | 'heavy';

/** Armor bases and their weight: light armor takes the full range, medium up to +2 and a rare spell, heavy only +1 and an uncommon spell. */
export const RUNE_ARMOR_BASES: ReadonlyArray<{ id: string; weight: ArmorWeight }> = [
  { id: 'padded', weight: 'light' },
  { id: 'leather', weight: 'light' },
  { id: 'studded_leather', weight: 'light' },
  { id: 'hide', weight: 'medium' },
  { id: 'chain_shirt', weight: 'medium' },
  { id: 'scale_mail', weight: 'medium' },
  { id: 'breastplate', weight: 'medium' },
  { id: 'half_plate', weight: 'medium' },
  { id: 'chain_mail', weight: 'heavy' },
  { id: 'splint', weight: 'heavy' },
  { id: 'plate', weight: 'heavy' },
];

const RANK = { uncommon: 0, rare: 1, veryRare: 2, legendary: 3 } as const;
const CAPS: Record<ArmorWeight, { spell: number; bonus: number }> = { light: { spell: 3, bonus: 3 }, medium: { spell: 1, bonus: 2 }, heavy: { spell: 0, bonus: 1 } };

/** The bonuses a spell comes in on an armor weight: its default and one higher (as for weapons), within the weight's cap. Empty if the spell is too strong for it. */
export function runeArmorBonuses(r: RuneArmorSpell, weight: ArmorWeight): number[] {
  const cap = CAPS[weight];
  if (RANK[r.rarity] > cap.spell) return [];
  const base = r.rarity === 'veryRare' ? 2 : 1;
  return [base, base + 1].filter((b) => b <= cap.bonus);
}

export const runeArmorRarity = (r: RuneArmorSpell, bonus: number): ItemRarity => runeItemRarity(r, bonus);

export const runedArmorId = (base: string, r: RuneArmorSpell, bonus: number): string => `runedarmor_${base}_${r.buff}_p${bonus}`;

/** The resource-pool key of a runed armor's charges. */
export const runeArmorPoolKey = (itemId: string): string => `rune_armor_${itemId}`;

/** Loot weight of a base: light armor is common, medium less, heavy rare. Hide and chain shirt stay in the light-favoured pool. */
export const ARMOR_LOOT_WEIGHT: Record<ArmorWeight, number> = { light: 1, medium: 0.4, heavy: 0.15 };
export const armorLootWeight = (baseId: string): number => {
  const b = RUNE_ARMOR_BASES.find((x) => x.id === baseId);
  if (!b) return 1;
  return baseId === 'hide' || baseId === 'chain_shirt' ? ARMOR_LOOT_WEIGHT.light : ARMOR_LOOT_WEIGHT[b.weight];
};

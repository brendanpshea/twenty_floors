import type { ItemRarity, SpellList } from '../core/types';
import { SPELLS } from './spells';

/*
 * RUNED WEAPONS (ORIGINAL, not in the SRD): "Runed <Weapon> of <Spell>". A weapon holds ONE single-target SRD spell and casts it by
 * itself when it hits (no action, no concentration, no policy chip). HOUSE numbers: the weapon is +1 (uncommon, rare) or +2 (very
 * rare) and needs attunement; the spell uses the WEAPON's save DC and spell attack bonus, not the hero's.
 *
 * - Cantrip runes (uncommon): the first hit of each fight, a charge like any other rune, the cantrip's BASE dice (HOUSE RULE: no scaling with level).
 * - Spell runes: the first hit of each fight with that weapon, 1 charge of 4, which come back when a new floor begins (a long rest gives 1d4).
 * - Control runes (see CONTROL_RUNES) only fire at a valid target that is not already under the effect, and only while the weapon's
 *   previous control effect has ended. They never use the hero's concentration (HOUSE RULE).
 */

export const RUNE_BASES = ['longsword', 'greatsword', 'shortsword', 'scimitar', 'rapier', 'battleaxe', 'greataxe', 'longbow'] as const;

/** Charges per floor: single-target runes and (its own tunable, so it can be lowered later) the area runes of bows. */
export const RUNE_CHARGES = 4;
export const RUNE_AREA_CHARGES = 4;
/** Size of the die a long rest rolls for runed charges (weapons and armor): 1d4 back, never past the maximum. The average, 3, is used without a roll. */
export const RUNE_REST_DIE = 4;

/** Bases a bow-only rune (area spells centred on the target, Disintegrate) comes on. */
export const RUNE_BOW_BASES = ['longbow', 'shortbow'] as const;

/** HOUSE numbers by rarity: save DC, spell attack bonus and the weapon's +N. */
export const RUNE_TIERS: Record<'uncommon' | 'rare' | 'veryRare' | 'legendary', { dc: number; attack: number; bonus: number }> = {
  uncommon: { dc: 13, attack: 5, bonus: 1 },
  rare: { dc: 15, attack: 7, bonus: 1 },
  veryRare: { dc: 17, attack: 9, bonus: 2 },
  legendary: { dc: 19, attack: 11, bonus: 3 },
};

export interface RuneSpell {
  spellId: string;
  /** The level it is cast at (a level 1 spell at 4 is the cleric's very rare rune). 0 for a cantrip. */
  level: number;
  rarity: Extract<ItemRarity, 'uncommon' | 'rare' | 'veryRare' | 'legendary'>;
  /** Bows only: an area spell centred on the creature the arrow hits (it spares the hero and its companion), or Disintegrate. */
  bow?: true;
  /** Melee weapons only (Flame Blade). */
  melee?: true;
}

/**
 * The spells, by rarity. Lists come from the SPELLS data (SRD 5.2.1 membership). Dropped as not single-target: Acid Splash, Faerie Fire,
 * Entangle, Shatter, Web, Slow, Hypnotic Pattern, Fireball, Lightning Bolt, Flame Strike, the conjure spells and the summoning ones.
 * Very rare: wizard Hold Monster and Blight, druid Blight, cleric Inflict Wounds and Guiding Bolt cast at level 4 (no cleric spell
 * of level 4 or 5 is single-target in the engine).
 */
export const RUNE_SPELLS: readonly RuneSpell[] = [
  // Cantrips.
  { spellId: 'fire_bolt', level: 0, rarity: 'uncommon' },
  { spellId: 'ray_of_frost', level: 0, rarity: 'uncommon' },
  { spellId: 'shocking_grasp', level: 0, rarity: 'uncommon' },
  { spellId: 'chill_touch', level: 0, rarity: 'uncommon' },
  { spellId: 'poison_spray', level: 0, rarity: 'uncommon' },
  { spellId: 'sacred_flame', level: 0, rarity: 'uncommon' },
  { spellId: 'starry_wisp', level: 0, rarity: 'uncommon' },
  { spellId: 'produce_flame', level: 0, rarity: 'uncommon' },
  { spellId: 'thorn_whip', level: 0, rarity: 'uncommon' },
  // Level 1.
  { spellId: 'chromatic_orb', level: 1, rarity: 'uncommon' },
  { spellId: 'ray_of_sickness', level: 1, rarity: 'uncommon' },
  { spellId: 'ice_knife', level: 1, rarity: 'uncommon' },
  { spellId: 'guiding_bolt', level: 1, rarity: 'uncommon' },
  { spellId: 'inflict_wounds', level: 1, rarity: 'uncommon' },
  { spellId: 'command', level: 1, rarity: 'uncommon' },
  // Levels 2 and 3.
  { spellId: 'hold_person', level: 2, rarity: 'rare' },
  { spellId: 'blindness_deafness', level: 2, rarity: 'rare' },
  { spellId: 'scorching_ray', level: 2, rarity: 'rare' },
  { spellId: 'bestow_curse', level: 3, rarity: 'rare' },
  { spellId: 'flame_blade', level: 2, rarity: 'rare', melee: true },
  { spellId: 'moonbeam', level: 2, rarity: 'rare' },
  { spellId: 'call_lightning', level: 3, rarity: 'rare' },
  // Levels 4 and 5.
  { spellId: 'hold_monster', level: 5, rarity: 'veryRare' },
  { spellId: 'blight', level: 4, rarity: 'veryRare' },
  { spellId: 'confusion', level: 4, rarity: 'veryRare' },
  { spellId: 'inflict_wounds', level: 4, rarity: 'veryRare' },
  { spellId: 'guiding_bolt', level: 4, rarity: 'veryRare' },
  // Bows only. Fireball and Lightning Bolt are wizard spells; Ice Storm druid and wizard; Flame Strike cleric (cleric and druid have no
  // level 3 area spell in the engine, so their rare bows come from the table above). Cone of Cold and Wall of Fire do not fit an arrow.
  { spellId: 'fireball', level: 3, rarity: 'rare', bow: true },
  { spellId: 'lightning_bolt', level: 3, rarity: 'rare', bow: true },
  { spellId: 'ice_storm', level: 4, rarity: 'veryRare', bow: true },
  { spellId: 'flame_strike', level: 5, rarity: 'veryRare', bow: true },
  // Legendary (DC 19 / +11, a +3 bow): wizard spells of level 6.
  { spellId: 'chain_lightning', level: 6, rarity: 'legendary', bow: true },
  { spellId: 'disintegrate', level: 6, rarity: 'legendary', bow: true },
];

/** The bases a rune comes on. */
export const runeBases = (r: RuneSpell): readonly string[] => (r.bow ? RUNE_BOW_BASES : r.melee ? RUNE_BASES.filter((b) => b !== 'longbow') : RUNE_BASES);

/** Spells that only a bow holds. */
export const BOW_RUNE_SPELLS: ReadonlySet<string> = new Set(RUNE_SPELLS.filter((r) => r.bow).map((r) => r.spellId));

/** Spells that disable or hamper the target: they fire only at a valid target that is not already under the effect. */
export const CONTROL_RUNES: ReadonlySet<string> = new Set(['hold_person', 'hold_monster', 'command', 'blindness_deafness', 'bestow_curse', 'confusion']);

const RARITY_RANK = ['uncommon', 'rare', 'veryRare', 'legendary'] as const;

/**
 * HOUSE RULE: the spell and the weapon's +N are rated apart. Spell: cantrip or level 1 uncommon, 2-3 rare, 4-5 very rare, 6+ legendary.
 * Bonus: +1 uncommon, +2 rare, +3 very rare. The item is the higher of the two; when both are the same and at least rare, one step higher.
 * The save DC and spell attack follow the SPELL's tier (RUNE_TIERS[r.rarity]), not the item's rarity.
 */
export function runeItemRarity(r: RuneSpell, bonus: number): RuneSpell['rarity'] {
  const sp = RARITY_RANK.indexOf(r.rarity);
  const bo = bonus - 1;
  if (sp === bo && sp >= 1) return RARITY_RANK[Math.min(3, sp + 1)] as RuneSpell['rarity'];
  return RARITY_RANK[Math.max(sp, bo)] as RuneSpell['rarity'];
}

/** The bonus a spell comes with by default (its tier's), and the one step higher variant (up to +3). */
export const defaultBonus = (r: RuneSpell): number => RUNE_TIERS[r.rarity].bonus;
export const runeBonuses = (r: RuneSpell): number[] => (defaultBonus(r) < 3 ? [defaultBonus(r), defaultBonus(r) + 1] : [defaultBonus(r)]);

export function baseLevel(spellId: string): number {
  return SPELLS.find((s) => s.id === spellId)?.level ?? 0;
}

/** The item id of a runed weapon: a spell cast above its own level carries `_l<level>`. */
export const runedId = (base: string, r: RuneSpell, bonus: number = defaultBonus(r)): string =>
  `runed_${base}_${r.spellId}${r.level > baseLevel(r.spellId) ? `_l${r.level}` : ''}${bonus !== defaultBonus(r) ? `_p${bonus}` : ''}`;

export function runeSpellLists(spellId: string): SpellList[] {
  return (SPELLS.find((s) => s.id === spellId)?.lists ?? []) as SpellList[];
}

/** The resource-pool key of a runed weapon's charges (the off-hand copy has its own). */
export const runePoolKey = (itemId: string, offhand: boolean): string => `rune_${itemId}${offhand ? '_off' : ''}`;

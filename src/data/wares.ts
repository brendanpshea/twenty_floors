import type { ItemDef, ItemRarity } from '../core/types';

/**
 * Valuable one-use wares the apothecary always has something of (character.ts `staplesAt`): Spell Scrolls and Bottled Rest.
 *
 * SPELL SCROLL (SRD 5.2): one casting of the spell with no slot, save DC and attack bonus by the spell's level. HOUSE RULES: anyone can read one (there
 * is no other caster in the party), and a hero with a casting class, or trained in Arcana, uses its own spell DC and attack when they are better.
 * BOTTLED REST (original): the benefits of a Short Rest at once, between fights. It works once until the next Long Rest.
 */
interface ScrollSpec {
  spellId: string;
  name: string;
  level: number;
  /** First depth that sells it. */
  from: number;
  cost: number;
  rarity: ItemRarity;
  text: string;
}

export const SCROLLS: readonly ScrollSpec[] = [
  { spellId: 'scorching_ray', name: 'Scorching Ray', level: 2, from: 2, cost: 120, rarity: 'uncommon', text: 'Three rays of 2d6 fire' },
  { spellId: 'hold_person', name: 'Hold Person', level: 2, from: 2, cost: 120, rarity: 'uncommon', text: 'Paralyzes one humanoid' },
  { spellId: 'fireball', name: 'Fireball', level: 3, from: 5, cost: 300, rarity: 'uncommon', text: '8d6 fire in a wide blast' },
  { spellId: 'lightning_bolt', name: 'Lightning Bolt', level: 3, from: 5, cost: 300, rarity: 'uncommon', text: '8d6 lightning in a line' },
  { spellId: 'ice_storm', name: 'Ice Storm', level: 4, from: 8, cost: 550, rarity: 'rare', text: '2d10 bludgeoning and 4d6 cold in a wide blast' },
  { spellId: 'cone_of_cold', name: 'Cone of Cold', level: 5, from: 10, cost: 900, rarity: 'rare', text: '8d8 cold in a great cone' },
  { spellId: 'hold_monster', name: 'Hold Monster', level: 5, from: 10, cost: 900, rarity: 'rare', text: 'Paralyzes one creature' },
  { spellId: 'chain_lightning', name: 'Chain Lightning', level: 6, from: 14, cost: 1600, rarity: 'veryRare', text: '10d8 lightning to up to four foes' },
  { spellId: 'disintegrate', name: 'Disintegrate', level: 6, from: 14, cost: 1600, rarity: 'veryRare', text: '10d6 + 40 force to one foe' },
];

/** Save DC and attack bonus of a Spell Scroll by the level of its spell (SRD 5.2). */
export const scrollPower = (level: number): { dc: number; attack: number } => (level <= 2 ? { dc: 13, attack: 5 } : level <= 4 ? { dc: 15, attack: 7 } : level <= 6 ? { dc: 17, attack: 9 } : { dc: 18, attack: 10 });

export const scrollId = (spellId: string): string => `scroll_${spellId}`;
export const BOTTLED_REST = 'bottled_rest';

export const WARES: ItemDef[] = [
  {
    id: BOTTLED_REST,
    name: 'Bottled Rest',
    kind: 'consumable',
    description: 'Drink it between fights for the benefits of a Short Rest at once. Works once until your next Long Rest.',
    cost: 200,
    icon: 'potion',
    rarity: 'uncommon',
    consumable: { effect: 'rest' },
  },
  ...SCROLLS.map(
    (s): ItemDef => ({
      id: scrollId(s.spellId),
      name: `Scroll of ${s.name}`,
      kind: 'consumable',
      description: `Read it in a fight: ${s.text}. Save DC ${scrollPower(s.level).dc}, or your own if you cast spells or know Arcana.`,
      cost: s.cost,
      icon: 'star',
      rarity: s.rarity,
      consumable: { effect: 'scroll', spellId: s.spellId, ...scrollPower(s.level) },
    }),
  ),
];

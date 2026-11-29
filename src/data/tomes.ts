import type { Ability, ItemDef } from '../core/types';

/*
 * The SRD's six stat books (Manual of Gainful Exercise, Manual of Bodily Health, Manual of Quickness of Action, Tome of Clear
 * Thought, Tome of Understanding, Tome of Leadership and Influence): Very Rare; after studying one the ability rises by 2, to a
 * maximum of 30. HOUSE RULE: reading one is a single action out of combat, raises the score by 2 and its cap of 20 by 2 (so
 * 20 can become 22, and more with more books), and the book is used up. They are never sold and sit in no ordinary chest:
 * only a deep floor's boss chest holds one (see src/rules/tomes.ts). cost 0 keeps every shop and loot filter off them.
 */
export const TOME_DEFS: { ability: Ability; id: string; name: string; label: string }[] = [
  { ability: 'str', id: 'manual_gainful_exercise', name: 'Manual of Gainful Exercise', label: 'Strength' },
  { ability: 'dex', id: 'manual_quickness_of_action', name: 'Manual of Quickness of Action', label: 'Dexterity' },
  { ability: 'con', id: 'manual_bodily_health', name: 'Manual of Bodily Health', label: 'Constitution' },
  { ability: 'int', id: 'tome_clear_thought', name: 'Tome of Clear Thought', label: 'Intelligence' },
  { ability: 'wis', id: 'tome_understanding', name: 'Tome of Understanding', label: 'Wisdom' },
  { ability: 'cha', id: 'tome_leadership_influence', name: 'Tome of Leadership and Influence', label: 'Charisma' },
];

export const TOMES: ItemDef[] = TOME_DEFS.map((t) => ({
  id: t.id,
  name: t.name,
  kind: 'consumable',
  description: `Read it: +2 ${t.label} (and its maximum). Out of combat only.`,
  cost: 0,
  icon: 'star',
  rarity: 'veryRare',
  tome: t.ability,
}));

import type { ItemDef } from '../core/types';

/**
 * The floor's key (src/gen/lock.ts, src/game/lock.ts): hidden in a cache or carried by the boss, it opens the locked side room of
 * ONE floor and is used up by the lock (an unused one is dropped when the hero takes the stairs). cost 0 keeps every shop and
 * loot filter off it; kind 'consumable' with no effect keeps it out of the gear slots.
 */
export const KEY_ITEM_ID = 'floor_key';

export const KEYS: ItemDef[] = [
  {
    id: KEY_ITEM_ID,
    name: 'Iron Key',
    kind: 'consumable',
    description: "Opens this floor's locked door. It does not leave the floor.",
    cost: 0,
    icon: 'key',
  },
];

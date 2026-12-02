import type { Rng } from '../core/rng';
import type { ItemDef, ItemStack, PlayerCharacter } from '../core/types';
import { ITEM_GATING, CHEST_RULE, drawConsumable, effectiveAbilities, wondersAt } from './character';
import { skillProficiency } from './expertise';
import { abilityMod } from './util';

/**
 * The locked door (HOUSE RULE; src/gen/lock.ts places it, src/game/lock.ts plays it): one per floor (floors 2 to 19), either on a small
 * dead-end side room (a vault) or, from floor 3, on the BOSS room's doorway (the stairs are beyond it). The floor's key is earned in
 * plain sight: a guard room (a key chest appears when its last foe falls) or a key-carrier (one foe wears the key and drops it). With it
 * the door just opens; without it the hero may force the door with one Strength (Athletics) check per rest. A vault holds the room's
 * ordinary chest and a vault chest.
 *
 * The vault chest is an extra, modest reward, paid for out of the floor's chest gold: when a floor has a locked room its other chests
 * pay `goldShare` of the floor's gold less, and the vault pays it. What it adds is mostly gear: from the first magic floor on it holds a
 * magic item (wondrous, runed or named gear, never plain +N gear: the smith makes that) about two times in three, of any unlocked
 * rarity (an ordinary chest holds the lesser ones), else two consumables.
 */
export const LOCK_RULE = {
  /** Floors that may have a locked room: not floor 1 (the lesson) and never the lair. */
  minDepth: 2,
  maxDepth: 19,
  /** Of the floors that could have one, the share that does (the rest keep their side room open). */
  chance: 0.8,
  /** The room is small: at most this many walkable cells, behind a doorway at most this many cells wide. */
  maxArea: 80,
  maxGate: 4,
  /** The boss door: floors that may have it on the boss room's doorway instead of a vault (never floor 1, never the lair), and the chance. */
  bossDoorMinDepth: 3,
  bossDoorChance: 0.5,
  /** Of the floors with a lock, the share whose key waits in a guard room's chest (the rest: carried by a foe). */
  guardShare: 0.5,
  /** Forcing the door fails this many times (one try per rest) and the lock gives way on its own: no run is ever stuck at a door. */
  wearDownTries: 3,
  /** Strength (Athletics) DC to force the door: 15 on floors 2 to 4, up to 19 on 17 to 19. */
  forceDc: (depth: number): number => Math.min(20, 15 + Math.floor((depth - 1) / 4)),
};

export const VAULT_RULE = {
  /** The vault's gold, and the gold the floor's other chests give up, as a share of the floor's chest gold. */
  goldShare: 0.12,
  /** The chance of a magic item from the first magic floor (ITEM_GATING.chestMagicMinDepth). */
  magicChance: 0.65,
  /** Of the consumables, the share that is a healing potion. */
  healingShare: CHEST_RULE.healingShare,
};

export interface VaultOptions {
  /** How well each item suits the hero (rules/lootFit.ts): the magic item is drawn with these weights. */
  fit?: (item: ItemDef) => number;
}

/** What the vault chest holds on `depth`: gold, then a magic item or two consumables. Deterministic for a given rng. */
export function vaultLoot(depth: number, rng: Rng, opts: VaultOptions = {}): { gold: number; items: ItemStack[] } {
  const c = CHEST_RULE;
  const roll = rng.int(c.goldMin + c.goldPerDepthMin * depth, c.goldMax + c.goldPerDepthMax * depth);
  const gold = Math.max(1, Math.round(roll * VAULT_RULE.goldShare));
  const items: ItemStack[] = [];
  if (depth >= ITEM_GATING.chestMagicMinDepth && rng.chance(VAULT_RULE.magicChance)) {
    // Any unlocked rarity (below legendary); the companion's collars stay with the ordinary chests.
    const pool = wondersAt(depth).filter((i) => !i.companionOnly);
    if (pool.length > 0) {
      const fit = opts.fit;
      const weights = fit ? pool.map((i) => Math.max(fit(i), 0)) : [];
      const found = weights.some((w) => w > 0) ? rng.weighted(pool, weights) : rng.pick(pool);
      items.push({ itemId: found.id, quantity: 1 });
      return { gold, items };
    }
  }
  for (let k = 0; k < 2; k++) {
    const found = drawConsumable(depth, rng, VAULT_RULE.healingShare);
    if (!found) continue;
    const have = items.find((x) => x.itemId === found.itemId);
    if (have) have.quantity += found.quantity;
    else items.push(found);
  }
  return { gold, items };
}

/** The hero's Strength (Athletics) bonus: Strength modifier plus proficiency when trained (double with expertise). */
export function athleticsBonus(pc: PlayerCharacter): number {
  return abilityMod(effectiveAbilities(pc).str) + skillProficiency(pc, 'athletics');
}

export interface ForceRoll {
  d20: number;
  bonus: number;
  total: number;
  dc: number;
  success: boolean;
}

/** Force a locked door: one Strength (Athletics) check. A natural 20 always opens it, a natural 1 never does. */
export function rollForce(pc: PlayerCharacter, dc: number, rng: Rng): ForceRoll {
  const bonus = athleticsBonus(pc);
  const d20 = rng.die(20);
  const total = d20 + bonus;
  return { d20, bonus, total, dc, success: d20 === 20 || (d20 !== 1 && total >= dc) };
}

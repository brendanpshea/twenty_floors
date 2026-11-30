import type { CreatureType, ItemStack, PlayerCharacter } from '../core/types';
import type { Rng } from '../core/rng';
import { MILESTONE_FLOORS } from '../core/themes';
import { arrowOfSlayingId } from '../data/magicItems';
import { getItem } from './items';

/**
 * HOUSE RULE (Arrows of Slaying, the SRD's Ammunition of Slaying): from floor 5 on, a floor may hide ONE Arrow of Slaying for the
 * creature type of THAT FLOOR'S BOSS in one ordinary chest, but only for a hero that shoots a longbow or shortbow (no dead loot).
 * It is an extra item in that chest, not a replacement. The roll is deterministic from the floor's rng. The engine uses the arrow by
 * itself (combat.ts slayingArrow): the first bow hit against a boss (an elite when none) of its type.
 */
export const ARROW_RULE = {
  /** First floor that can hold one. */
  minDepth: 5,
  /** Chance per floor, and on the last (milestone) floor. */
  chance: 0.4,
  milestoneChance: 0.6,
  /** The apothecary sells this many types of Arrow of Slaying to a bow hero (from `minDepth`), each at `shopPrice` (the DMG's 600 gp for Ammunition of Slaying). */
  shopKinds: 2,
  shopPrice: 600,
};

/** Whether the hero shoots a bow: a longbow or shortbow (or a magic one) in the ranged slot or the main hand. */
export function usesBow(pc: PlayerCharacter): boolean {
  return [pc.equipped.ranged, pc.equipped.mainHand].some((id) => {
    const item = id ? getItem(id) : undefined;
    const kind = item?.baseId ?? item?.id;
    return item?.kind === 'weapon' && (kind === 'longbow' || kind === 'shortbow');
  });
}

export interface ArrowDrop {
  /** Index among the floor's ordinary chests (0-based). */
  chestIndex: number;
  /** The arrow's item id. */
  itemId: string;
}

/** The floor's Arrow of Slaying, if any: which ordinary chest holds it and which item. `rng` is the floor's rng (a fork of its own is used). */
export function floorArrow(depth: number, rng: Rng, o: { bossType: CreatureType | undefined; chests: number; bow: boolean }): ArrowDrop | null {
  if (!o.bow || !o.bossType || o.chests < 1 || depth < ARROW_RULE.minDepth) return null;
  const r = rng.fork('arrow');
  if (!r.chance(depth >= MILESTONE_FLOORS ? ARROW_RULE.milestoneChance : ARROW_RULE.chance)) return null;
  return { chestIndex: r.int(0, o.chests - 1), itemId: arrowOfSlayingId(o.bossType) };
}

/** The arrow of a floor's drop for chest number `index`, as a stack to add to the loot (or undefined). */
export function arrowFor(drop: ArrowDrop | null, index: number): ItemStack | undefined {
  return drop && drop.chestIndex === index ? { itemId: drop.itemId, quantity: 1 } : undefined;
}

import { ATTUNEMENT_LIMIT, type CompanionState, type PlayerCharacter } from '../core/types';
import { parseCollarId } from '../data/magicItems';
import { canEquip } from './character';
import { compareItem } from './compare';
import { getItem } from './items';
import { itemEffectLines } from './hubNotes';
import { attunedIds } from './passives';

/** A find the hero would do well to put on at once. */
export interface EquipOffer {
  /** 'hero': the hero equips it; 'collar': it goes on the companion. */
  kind: 'hero' | 'collar';
  itemId: string;
  /** One line on why (the shop's comparison summary, or what the collar gives). */
  summary: string;
}

/**
 * Whether a find that is now in the pack is worth offering "Equip now": a weapon, armor, shield or worn magic item the
 * shop's own comparison (compareItem, as if the hero did not own it yet) calls an upgrade, that can be put on and, if it
 * needs attunement, has a slot; or a collar a step above the one the companion wears (none counts as tier 0).
 * `pc` is the hero WITH the find in the pack.
 */
export function equipOffer(pc: PlayerCharacter, itemId: string, companion?: CompanionState): EquipOffer | null {
  const item = getItem(itemId);
  if (!item || item.kind === 'consumable') return null;
  if (!pc.inventory.some((s) => s.itemId === itemId && s.quantity > 0)) return null;
  if (item.companionOnly) {
    if (!companion) return null;
    const tier = parseCollarId(itemId)?.tier ?? 0;
    const worn = companion.collar ? (parseCollarId(companion.collar)?.tier ?? 0) : 0;
    if (tier <= worn) return null;
    return { kind: 'collar', itemId, summary: itemEffectLines(item).join('. ') || item.description };
  }
  if (!canEquip(pc, itemId).ok) return null;
  if (item.attunement && !attunedIds(pc).includes(itemId) && attunedIds(pc).length >= ATTUNEMENT_LIMIT) return null;
  // Already on (a second copy of what is worn is not an upgrade).
  if (Object.values(pc.equipped).includes(itemId) || Object.values(pc.worn ?? {}).includes(itemId)) return null;
  const without: PlayerCharacter = { ...pc, inventory: pc.inventory.map((s) => (s.itemId === itemId ? { ...s, quantity: s.quantity - 1 } : s)).filter((s) => s.quantity > 0) };
  const cmp = compareItem(without, itemId);
  if (cmp?.verdict !== 'upgrade') return null;
  return { kind: 'hero', itemId, summary: cmp.summary };
}

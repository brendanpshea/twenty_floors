import type { Ability, PlayerCharacter } from '../core/types';
import { castingAbilityFor } from '../core/abilityPlan';
import { classFor } from './classes';
import { effectiveAbilities, finalAbilities } from './character';
import { attackAbility } from './lootFit';
import { requireItem } from './items';
import { abilityLabel, tomeAbilityOf, tomeItemId } from './tomes';
import { abilityMod, clone } from './util';

/**
 * The ability a stat tome dropped for this hero would raise: always one the class needs, so a book is never dead weight. The
 * candidates are the main attack ability (Dexterity for an archer, a finesse main weapon or the higher of the two, else
 * Strength), the class or subclass casting ability if it has one, and Constitution; the one with the LOWEST current score
 * (item bonuses and tomes already read count) wins, ties to main, then casting, then Constitution.
 */
export function neededTomeAbility(pc: PlayerCharacter): Ability {
  const cls = classFor(pc.build);
  const cast = cls ? castingAbilityFor(cls) : undefined;
  const candidates: Ability[] = [attackAbility(pc)];
  if (cast && !candidates.includes(cast)) candidates.push(cast);
  if (!candidates.includes('con')) candidates.push('con');
  const scores = effectiveAbilities(pc);
  return candidates.reduce((best, a) => (scores[a] < scores[best] ? a : best));
}

/** The tomes a hero has read, as a list (ability, count read, score now), for the Character panel. */
export function tomesRead(pc: PlayerCharacter): { ability: Ability; name: string; read: number; score: number }[] {
  const score = finalAbilities(pc.build);
  return (['str', 'dex', 'con', 'int', 'wis', 'cha'] as Ability[])
    .filter((a) => (pc.build.tomes?.[a] ?? 0) > 0)
    .map((a) => ({ ability: a, name: abilityLabel(a), read: pc.build.tomes?.[a] ?? 0, score: score[a] }));
}

/** Reading a tome out of combat: +2 to its ability (and its cap), the book is used up. Throws when the hero does not carry it. */
export function readTome(pc: PlayerCharacter, itemId: string): { pc: PlayerCharacter; ability: Ability } {
  const item = requireItem(itemId);
  const ability = item.tome ?? tomeAbilityOf(itemId);
  if (!ability) throw new Error(`${item.name} cannot be read`);
  const stack = pc.inventory.find((s) => s.itemId === itemId && s.quantity > 0);
  if (!stack) throw new Error(`You do not have ${item.name}`);
  const next = clone(pc);
  const conBefore = abilityMod(finalAbilities(pc.build).con);
  next.build.tomes = { ...(next.build.tomes ?? {}), [ability]: (next.build.tomes?.[ability] ?? 0) + 1 };
  // A higher Constitution modifier counts for every level already taken (as at a level-up).
  const retro = Math.max(0, (abilityMod(finalAbilities(next.build).con) - conBefore) * pc.level);
  next.maxHp += retro;
  next.hp += retro;
  const s = next.inventory.find((x) => x.itemId === itemId) as { quantity: number };
  s.quantity -= 1;
  next.inventory = next.inventory.filter((x) => x.quantity > 0);
  return { pc: next, ability };
}

/** The harness hero's tomes: `n` books read, each of the ability the hero needs at the time (the same rule as a drop). */
export function withReadTomes(pc: PlayerCharacter, n: number): PlayerCharacter {
  let cur = pc;
  for (let i = 0; i < n; i++) {
    const id = tomeItemId(neededTomeAbility(cur));
    cur = readTome({ ...cur, inventory: [...cur.inventory, { itemId: id, quantity: 1 }] }, id).pc;
  }
  return cur;
}

import { Rng, hashSeed } from '../core/rng';
import type { BlessingId, PlayerCharacter, ResourcePool } from '../core/types';
import { BLESSINGS, blessingDef } from '../data/blessings';
import { RESCUE_POOL } from './util';

/** Blessings (HOUSE RULE; src/data/blessings.ts, docs/DESIGN.md "Blessings"): where the shrines are, what each offers, and what a gift changes on the hero. Pure and seeded. */
export const BLESSING_RULE = {
  /** The floors with a shrine. */
  floors: [2, 6, 11, 16] as readonly number[],
  /** Gifts to choose from. */
  offers: 3,
  /** Hermes: off every price, and added to what a search beat its DC by. */
  discount: 0.15,
  searchEdge: 5,
};

/** What suits a class best, best first: the first one it does not have yet is always among the offers. The balance harness takes them in this order. */
const SUITS: Record<string, readonly BlessingId[]> = {
  cleric: ['brigid', 'asclepius', 'twins', 'hermes', 'heracles'],
  warlock: ['asclepius', 'brigid', 'hermes', 'heracles', 'twins'],
  ranger: ['skadi', 'brigid', 'asclepius', 'twins', 'hermes', 'heracles'],
  wizard_knight: ['brigid', 'twins', 'asclepius', 'heracles', 'hermes'],
  paladin: ['twins', 'asclepius', 'brigid', 'heracles', 'hermes'],
  fighter: ['twins', 'heracles', 'asclepius', 'brigid', 'hermes'],
};

export const hasBlessing = (pc: Pick<PlayerCharacter, 'blessings'>, id: BlessingId): boolean => pc.blessings?.includes(id) === true;

/** The gifts this hero could still use, best first. Skadi's is only for those who have Hunter's Mark from their class. */
export function openBlessings(pc: PlayerCharacter): BlessingId[] {
  const order = SUITS[pc.build.classId] ?? (SUITS['fighter'] as readonly BlessingId[]);
  return order.filter((id) => !hasBlessing(pc, id));
}

/** What the shrine of this floor offers: the best fit, and others drawn from the floor's seed. */
export function blessingOffers(pc: PlayerCharacter, seed: number): BlessingId[] {
  const [best, ...rest] = openBlessings(pc);
  if (!best) return [];
  const rng = new Rng(hashSeed(seed, 'shrine'));
  return [best, ...rng.shuffle(rest).slice(0, BLESSING_RULE.offers - 1)];
}

/** Brigid's fire: a die more at levels 11 and 17, as a cantrip grows. */
export const brigidDice = (level: number): string => (level >= 17 ? '3d8' : level >= 11 ? '2d8' : '1d8');

export const blessingText = (id: BlessingId, level: number): string => (blessingDef(id)?.does ?? '').replace('{dice}', brigidDice(level));

export const rescuePool = (): ResourcePool => ({ name: 'Asclepius', current: 1, max: 1, refresh: 'longRest' });

/** The hero with one more blessing (the same hero when it has it already). */
export function grantBlessing(pc: PlayerCharacter, id: BlessingId): PlayerCharacter {
  if (hasBlessing(pc, id) || !blessingDef(id)) return pc;
  return {
    ...pc,
    blessings: [...(pc.blessings ?? []), id],
    ...(id === 'asclepius' ? { resources: { ...pc.resources, [RESCUE_POOL]: rescuePool() } } : {}),
  };
}

/** The combat flags of the hero's blessings (`_<flag>` on the Creature). */
export function blessingFlags(pc: PlayerCharacter): string[] {
  return (pc.blessings ?? []).flatMap((id) => (id === 'skadi' ? ['markFree'] : id === 'asclepius' ? [] : [id]));
}

/** The gifts a hero has as it arrives on a floor, one from each shrine behind it (the balance harness). */
export function withScheduledBlessings(pc: PlayerCharacter, depth: number): PlayerCharacter {
  let next = pc;
  for (const f of BLESSING_RULE.floors) {
    const id = f < depth ? openBlessings(next)[0] : undefined;
    if (id) next = grantBlessing(next, id);
  }
  return next;
}

export const blessingRows = (pc: PlayerCharacter): { name: string; summary: string }[] =>
  BLESSINGS.filter((b) => hasBlessing(pc, b.id)).map((b) => ({ name: b.name, summary: blessingText(b.id, pc.level) }));

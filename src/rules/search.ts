import type { Rng } from '../core/rng';
import type { CachePlacement, ItemStack, MonsterDef, PlayerCharacter } from '../core/types';
import { trapsForDepth, type TrapId } from '../data/traps';
import { CHEST_RULE, drawConsumable, effectiveAbilities } from './character';
import { BLESSING_RULE, hasBlessing } from './blessings';
import { skillProficiency } from './expertise';
import { heroTrapSense } from './stealth';
import { trapEffectText, type TrapInstance } from './traps';
import { abilityMod } from './util';

/**
 * Searchable caches and bodies (HOUSE RULE: the SRD has the Search action and the Investigation skill, but no hidden stashes).
 *
 * A few props on every floor hold something (gold, a potion). The hero notices one only when passive Perception reaches its hide DC
 * from a few cells away; then walks up and searches it with one Intelligence (Investigation) check against that DC: a success finds
 * everything, a failure finds the gold only. Either way the cache is empty afterwards. Fallen foes that carried gear can be searched
 * the same way (bodies are always noticed). About one cache in five is rigged with a small trap (floor 3 and deeper).
 *
 * Treasure pace: caches and bodies are paid OUT OF the floor's chest gold (CACHE_RULE.goldShare of it, taken from every chest) and
 * one consumable (the first ordinary chest of a floor with caches holds none), so a floor pays what it did before.
 */
export const CACHE_RULE = {
  /** Caches per floor: [min, max] by depth. */
  count: (depth: number): [number, number] => (depth <= 4 ? [3, 3] : depth <= 10 ? [3, 4] : [4, 5]),
  /** Hide DC: 10 + depth / 3 (rounded down); an obvious cache is DC 8. */
  hideDc: (depth: number, obvious: boolean): number => (obvious ? 8 : 10 + Math.floor(depth / 3)),
  /** Share of caches in plain sight. */
  obviousShare: 0.25,
  /** How close (cells, in line of sight) a cache must be to be noticed. */
  noticeRange: 6,
  /** Caches this near (cells) to each other are not both chosen. */
  spacing: 3,
  /** Rigged caches: share, first floor, and the trap kinds (small ones from src/data/traps.ts; each must have a tier at the floor's depth). */
  trapChance: 0.2,
  trapMinDepth: 3,
  trapKinds: ['poisonedDarts', 'fallingNet', 'collapsingRoof'] as TrapId[],
  /** The share of a floor's chest gold that moves to caches and bodies, and how it divides between them. */
  goldShare: 0.25,
  cacheGoldShare: 0.6,
  /** Bodies the floor's pool is split for; no floor pays out more than this many. At most `bodiesPerFight` per fight. */
  bodySlots: 3,
  bodiesPerFight: 2,
  /** Extra gold for the boss's and an elite's body, relative to an ordinary one's share (a fraction of the slot, the rest goes to the others). */
  bigBody: 1.4,
  /** The one consumable moved out of the chests: caches hold it between them, bodies add a little more of the monster's own. */
  cacheConsumable: 0.6,
  bodyConsumable: 0.1,
  bossBodyConsumable: 0.5,
  /** The Investigation DC of a body (easier than a hidden cache: the hero knows where to look). */
  bodyDc: (depth: number): number => 8 + Math.floor(depth / 3),
  /** Of a consumable found, the share that is a healing potion (as in a chest). */
  healingShare: CHEST_RULE.healingShare,
};

/** Creature types that plausibly carry gear and coin (a skeleton keeps its old kit; a ghoul or a dire wolf does not). */
const CARRIERS = new Set(['humanoid', 'giant', 'undead', 'fiend']);

/** Whether a fallen foe may be searched: elites and bosses always, else a humanoid, giant, undead or fiend that is not a mindless swarm. */
export function carriesGear(def: Pick<MonsterDef, 'type' | 'role' | 'cr'> | undefined): boolean {
  if (!def) return false;
  if (def.role === 'boss' || def.role === 'elite') return true;
  return CARRIERS.has(def.type) && def.role !== 'minion';
}

export interface BodyCandidate {
  id: string;
  def: Pick<MonsterDef, 'type' | 'role' | 'cr'> | undefined;
  boss: boolean;
}

/** The bodies that stay after a fight: bosses first, then elites, then the highest challenge rating; at most `bodiesPerFight`. */
export function pickBodies(fallen: readonly BodyCandidate[], room: number = CACHE_RULE.bodiesPerFight): BodyCandidate[] {
  const rank = (c: BodyCandidate): number => (c.boss ? 3 : c.def?.role === 'boss' || c.def?.role === 'elite' ? 2 : 1) * 1000 + (c.def?.cr ?? 0);
  return fallen
    .filter((c) => c.boss || carriesGear(c.def))
    .sort((a, b) => rank(b) - rank(a) || a.id.localeCompare(b.id))
    .slice(0, Math.max(0, room));
}

/** The gold of one ordinary chest, on average, on this floor (CHEST_RULE's mean). */
export function meanChestGold(depth: number): number {
  const c = CHEST_RULE;
  return (c.goldMin + c.goldMax + (c.goldPerDepthMin + c.goldPerDepthMax) * depth) / 2;
}

/** The gold set aside for caches and bodies on a floor: CACHE_RULE.goldShare of the floor's chest gold. */
export function cachePool(depth: number): number {
  return meanChestGold(depth) * CACHE_RULE.goldShare;
}

// ------------------------------------------------------------------ noticing

/** The hero's passive score for noticing: passive Perception (Wisdom, proficiency), or passive Investigation when that is better (the trap rule). */
export function heroNoticeScore(pc: PlayerCharacter): number {
  return heroTrapSense(pc).passive;
}

/** Whether a passive score notices something hidden at `dc`. */
export function noticed(passive: number, dc: number): boolean {
  return passive >= dc;
}

// ----------------------------------------------------------------- searching

export interface SearchRoll {
  d20: number;
  bonus: number;
  total: number;
  dc: number;
  success: boolean;
}

/**
 * The hero's bonus to a search: Intelligence (Investigation) or, when better, Wisdom (Perception), like the passive score that notices
 * traps and caches (HOUSE RULE). Proficiency when trained, double with expertise.
 */
export function searchSkill(pc: PlayerCharacter): { bonus: number; skill: 'Investigation' | 'Perception' } {
  const ab = effectiveAbilities(pc);
  const inv = abilityMod(ab.int) + skillProficiency(pc, 'investigation');
  const per = abilityMod(ab.wis) + skillProficiency(pc, 'perception');
  return inv >= per ? { bonus: inv, skill: 'Investigation' } : { bonus: per, skill: 'Perception' };
}
export const investigationBonus = (pc: PlayerCharacter): number => searchSkill(pc).bonus;

/** HOUSE RULE: a search that beats its DC by this much turns up more: extra gold and a chance of one more consumable. */
export const SEARCH_EDGE: readonly { by: number; gold: number; item: number }[] = [
  { by: 5, gold: 1.5, item: 0.25 },
  { by: 10, gold: 2, item: 0.5 },
];

/** By how much a search beat its DC, with Hermes's luck where the hero has it. */
export const searchMargin = (pc: PlayerCharacter, roll: Pick<SearchRoll, 'total' | 'dc'>): number => roll.total - roll.dc + (hasBlessing(pc, 'hermes') ? BLESSING_RULE.searchEdge : 0);

/** What a search by this margin adds (the gold factor and the chance of one more consumable). */
export const searchEdge = (margin: number): { gold: number; item: number } => SEARCH_EDGE.reduce<{ gold: number; item: number }>((v, e) => (margin >= e.by ? e : v), { gold: 1, item: 0 });

/** One search: Investigation against the cache's DC. A natural 20 always finds everything; a natural 1 never does. */
export function rollSearch(pc: PlayerCharacter, dc: number, rng: Rng): SearchRoll {
  const bonus = investigationBonus(pc);
  const d20 = rng.die(20);
  const total = d20 + bonus;
  return { d20, bonus, total, dc, success: d20 === 20 || (d20 !== 1 && total >= dc) };
}

export interface Find {
  gold: number;
  /** What a good search adds to the gold. */
  items: ItemStack[];
}

/**
 * What a cache or body holds: gold, always found; and, when it is found with a good search, a consumable (potion tier, a bottled
 * spell deeper down). `caches` is the floor's cache count (the pool divides between them). Magic gear is never here.
 */
export function cacheFind(depth: number, rng: Rng, o: { kind: 'cache' | 'body'; caches: number; big?: boolean }): Find {
  const R = CACHE_RULE;
  const pool = cachePool(depth);
  const jitter = 0.7 + rng.next() * 0.6;
  let gold: number;
  let itemChance: number;
  if (o.kind === 'cache') {
    gold = (pool * R.cacheGoldShare * jitter) / Math.max(1, o.caches);
    itemChance = R.cacheConsumable / Math.max(1, o.caches);
  } else {
    gold = (pool * (1 - R.cacheGoldShare) * jitter) / R.bodySlots;
    itemChance = o.big ? R.bossBodyConsumable : R.bodyConsumable;
    if (o.big) gold *= R.bigBody;
  }
  const items: ItemStack[] = [];
  if (rng.chance(itemChance)) {
    const found = drawConsumable(depth, rng, R.healingShare);
    if (found) items.push(found);
  }
  return { gold: Math.max(1, Math.round(gold)), items };
}

/** What a search finds: everything on a success (and more on a very good one, SEARCH_EDGE), the gold alone on a failure. */
export function foundBy(find: Find, success: boolean, more?: { margin: number; depth: number; rng: Rng }): Find {
  if (!success) return { gold: find.gold, items: [] };
  const edge = more ? searchEdge(more.margin) : { gold: 1, item: 0 };
  if (!more || edge.gold <= 1) return find;
  const items = [...find.items];
  if (more.rng.chance(edge.item)) {
    const extra = drawConsumable(more.depth, more.rng, CACHE_RULE.healingShare);
    if (extra) items.push(extra);
  }
  return { gold: Math.round(find.gold * edge.gold), items };
}

// ---------------------------------------------------------------------- traps

/** Whether a floor's cache is rigged, and with which trap (a TrapId usable at that depth). */
export function cacheTrapFor(depth: number, rng: Rng): TrapId | undefined {
  if (depth < CACHE_RULE.trapMinDepth || !rng.chance(CACHE_RULE.trapChance)) return undefined;
  const open = new Set(trapsForDepth(depth).map((t) => t.id));
  const kinds = CACHE_RULE.trapKinds.filter((k) => open.has(k));
  return kinds.length > 0 ? rng.pick(kinds) : undefined;
}

/** A cache trap goes off once, whatever its kind would do on the floor. */
export function oneShot(t: TrapInstance): TrapInstance {
  t.charges = 1;
  return t;
}

/** The Dexterity save or damage line shown with a detected trapped cache. */
export function cacheTrapText(t: TrapInstance): string {
  return `${t.name}: ${trapEffectText(t)}.`;
}

/** A cache's hint on hover: its prop and, once noticed, whether it is rigged. */
export function cacheLabel(c: Pick<CachePlacement, 'prop'>): string {
  const names: Record<string, string> = { bones: 'bone pile', skull_pile: 'skull pile', weapon_rack: 'weapon rack', bedroll: 'bedroll' };
  return names[c.prop] ?? c.prop;
}

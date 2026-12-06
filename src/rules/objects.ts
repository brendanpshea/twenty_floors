import { Rng, hashSeed } from '../core/rng';
import { MATERIAL_AC, OBJECT_HP, OBJECT_TUNING, anchorKindFor, burstDc, burstDice, objectKind, type ObjectKindDef, type PlacedObject } from '../core/objects';
import type { Condition, Creature, DamageType, GridPos } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { levelBudgetAt } from './encounters';
import { instantiateMonster } from './monster';
import { SUMMON_FLAG } from './summon';
import { flagPool } from './util';

/**
 * Attackable objects as creatures (src/core/objects.ts has the table and the rules in words). An object is a Creature of faction 'object' with
 * `object` set: the DMG numbers for its material and size, immune to poison and psychic damage and to every condition. Anchors grow a little
 * with depth. Spawners hold their creatures from the floor's seed.
 */

const ALL_CONDITIONS: Condition[] = ['blinded', 'burning', 'charmed', 'confused', 'frightened', 'grappled', 'incapacitated', 'invisible', 'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained', 'slowed', 'stunned', 'unconscious', 'dodging', 'disengaged', 'outlined'];
const IMMUNE: DamageType[] = ['poison', 'psychic'];

/** Armor Class and hit points of a kind at a depth (anchors add `hpPerDepth` a floor). */
export function objectStats(k: ObjectKindDef, depth: number): { ac: number; hp: number } {
  const base = OBJECT_HP[k.size][k.fragile ? 'fragile' : 'resilient'];
  const hp = k.anchor ? base + Math.round(k.anchor.hpPerDepth * Math.max(1, depth)) : base + (k.cls === 'volatile' ? 0 : Math.floor(depth / 3));
  return { ac: MATERIAL_AC[k.material], hp };
}

/** The creatures a spawner holds on this floor: the toughest of its pool that fits its share of a combat room's budget, as many as fit (up to the kind's maximum). */
export function heldBy(k: ObjectKindDef, depth: number, seed: number): string[] {
  const s = k.spawn;
  if (!s) return [];
  const budget = levelBudgetAt(depth) * s.share * OBJECT_TUNING.spawnShareScale;
  const defs = s.pool.map((id) => MONSTERS.find((m) => m.id === id)).filter((m): m is NonNullable<typeof m> => m !== undefined);
  const fit = defs.filter((m) => m.xp <= budget);
  const rng = new Rng(hashSeed(seed, `held:${k.id}`));
  // The top two that fit are both candidates (a seed picks one); with nothing that fits, the cheapest one alone.
  const cands = fit.length > 0 ? fit.slice(-2) : defs.slice(0, 1);
  const def = rng.pick(cands);
  const n = Math.max(1, Math.min(s.max, Math.floor(budget / Math.max(1, def.xp))));
  return Array.from({ length: n }, () => def.id);
}

/** An object of the floor as a creature. `seed` fixes what a spawner holds (the floor's seed). */
export function instantiateObject(p: PlacedObject, depth: number, seed: number, bossId?: string): Creature {
  const k = objectKind(p.kind);
  if (!k) throw new Error(`Unknown object kind ${p.kind}`);
  const { ac, hp } = objectStats(k, depth);
  const info: NonNullable<Creature['object']> = {
    kind: k.id,
    cls: k.cls,
    tip: k.tip,
    ...(k.anchor ? { bossId: bossId ?? k.anchor.boss } : {}),
    ...(k.spawn ? { holds: heldBy(k, depth, hashSeed(seed, p.id)) } : {}),
  };
  return {
    id: p.id,
    defId: k.id,
    name: k.label,
    faction: 'object',
    pos: { x: p.pos.x, y: p.pos.y },
    size: k.size,
    level: 0,
    abilities: { str: 10, dex: 10, con: 10, int: 1, wis: 1, cha: 1 },
    proficiencyBonus: 2,
    saveProficiencies: [],
    ac,
    maxHp: hp,
    hp,
    tempHp: 0,
    speed: 0,
    resistances: [],
    vulnerabilities: [],
    immunities: [...IMMUNE],
    conditionImmunities: [...ALL_CONDITIONS],
    conditions: [],
    traits: [],
    actions: [],
    resources: {},
    visual: { model: k.model, tint: k.tint },
    dead: false,
    object: info,
  };
}

/** One creature released by a spawner: an enemy for this fight only (a summon: no body, no loot, no experience). */
export function releasedCreature(defId: string, id: string, pos: GridPos): Creature {
  const def = MONSTERS.find((m) => m.id === defId);
  if (!def) throw new Error(`Unknown monster ${defId}`);
  const c = instantiateMonster(def, id, pos);
  c.resources[SUMMON_FLAG] = { ...flagPool('object'), name: 'object' };
  return c;
}

/** The burst of a volatile object at a depth, as the Death Throe machinery takes it. */
export function burstSpec(k: ObjectKindDef, depth: number): { label: string; radius: number; save: 'dex'; dc: number; damage: string; type: DamageType; after?: 'burning' | 'ice' | 'cloud' | 'corrode' } | undefined {
  const b = k.burst;
  if (!b) return undefined;
  return { label: b.label, radius: b.radius, save: 'dex', dc: burstDc(depth), damage: `${burstDice(k, depth)}d6`, type: b.type, ...(b.after ? { after: b.after } : {}) };
}

/** What a boss gets from its standing anchors: HP regained each turn start (lich) and whether it resists all damage (mummy lord). */
export function anchorBoon(bossDefId: string, standing: number): { regen: number; resistAll: boolean } {
  const k = anchorKindFor(bossDefId);
  if (!k?.anchor || standing <= 0 || OBJECT_TUNING.anchorBoon <= 0) return { regen: 0, resistAll: false };
  return k.anchor.boon === 'regen' ? { regen: Math.round((k.anchor.regen ?? 0) * standing * OBJECT_TUNING.anchorBoon), resistAll: false } : { regen: 0, resistAll: true };
}

// ------------------------------------------------------------------ what the player sees before and after (preview and tooltip)

const cheb = (a: GridPos, b: GridPos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** The ground and the creatures a volatile object's burst would reach where it stands: the same square and line-of-sight rule as `detonate` in combat.ts. */
export function blastZone(nav: { inBounds(p: GridPos): boolean; isWalkable(p: GridPos): boolean; hasLineOfSight(a: GridPos, b: GridPos): boolean }, at: GridPos, radius: number, creatures: readonly Creature[], self?: string): { cells: GridPos[]; victims: Creature[] } {
  const cells: GridPos[] = [];
  for (let y = at.y - radius; y <= at.y + radius; y++) for (let x = at.x - radius; x <= at.x + radius; x++) if (nav.inBounds({ x, y }) && nav.isWalkable({ x, y })) cells.push({ x, y });
  const victims = creatures.filter((o) => o.id !== self && !o.dead && o.hp > 0 && !o.away && cheb(o.pos, at) <= radius && (cheb(o.pos, at) <= 1 || nav.hasLineOfSight(at, o.pos)));
  return { cells, victims };
}

const squares = (n: number): string => `${n} square${n === 1 ? '' : 's'}`;

/**
 * The tooltip of an object: what it is, what it does and what the player should know before swinging ("Powder keg: explodes, fire, 2 squares").
 * `hatchLeft` is the countdown of a hatching one in a fight. Hidden spawners say nothing beyond their name (an empty tip): they look like dressing.
 */
export function objectTip(info: NonNullable<Creature['object']>, depth: number, hatchLeft?: number): string {
  const k = objectKind(info.kind);
  if (!k) return info.tip;
  if (info.cls === 'hidden') return '';
  if (info.cls === 'volatile' && k.burst) {
    const b = k.burst;
    return `${k.label}: explodes, ${b.type}, ${squares(b.radius)}. ${burstDice(k, depth)}d6, Dexterity save DC ${burstDc(depth)} for half. Hurts friend and foe.${k.ignites?.length ? ` ${k.ignites.map((t) => t[0]!.toUpperCase() + t.slice(1)).join(' and ')} sets it off at once.` : ''}`;
  }
  if (info.cls === 'hatching') {
    const when = hatchLeft === undefined ? `in ${k.spawn?.rounds ?? 3} rounds of a fight` : hatchLeft <= 1 ? 'next round' : `in ${hatchLeft} rounds`;
    return `${k.label}: hatches ${when} unless destroyed first.`;
  }
  if (info.kind === 'cage') return `${k.label}: something is inside. Breaking it lets it out.`;
  if (info.cls === 'sealed') return `${k.label}: sealed. Whatever is inside comes out only if it is broken.`;
  if (info.cls === 'anchor') return k.tip;
  return info.tip;
}

/** The burst of the volatile object `o` (a creature) as radius and type, or undefined. */
export function objectBurst(o: Creature): { radius: number; type: DamageType } | undefined {
  if (o.object?.cls !== 'volatile') return undefined;
  const b = objectKind(o.object.kind)?.burst;
  return b ? { radius: b.radius, type: b.type } : undefined;
}

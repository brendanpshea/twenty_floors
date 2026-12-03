import type { ActionDef, Creature, GridPos, MonsterDef, ResourcePool } from '../core/types';
import { CELL_FEET } from '../core/types';
import { aggressiveAction, commandersStrikeAction, rageAction, recklessAction, standardActions } from './actions';
import { PASSIVE_FLAGS } from './passives';
import { clone } from './util';
import { MONSTERS } from '../data/monsters';
import { COMPANIONS } from '../data/companions';
import { SUMMON_AID } from '../data/summonAid';

/** The creature type of a creature in play (the hero is a humanoid); undefined when unknown. */
export function creatureType(c: Pick<Creature, 'id' | 'defId' | 'faction'>): string | undefined {
  if (c.id === 'player') return 'humanoid';
  return MONSTERS.find((m) => m.id === c.defId)?.type ?? COMPANIONS.find((m) => m.id === c.defId)?.base.type;
}

/** True for a humanoid (Hold Person and the like work only on these). */
export const isHumanoid = (c: Pick<Creature, 'id' | 'defId' | 'faction'>): boolean => creatureType(c) === 'humanoid';

/**
 * Fighting features (MonsterDef.features): hidden pools and actions the combat engine plays. Hidden flag pools have max 0.
 * Also used by boss kits (src/rules/bossKits.ts) to give a boss features its stat block lacks.
 */
export function addFeatures(c: { resources: Record<string, ResourcePool>; actions: ActionDef[] }, feats: MonsterDef['features']): void {
  const { resources } = c;
  const actions = c.actions;
  if (feats?.stunningStrike) resources['_stunningStrike'] = { name: String(feats.stunningStrike.dc), current: feats.stunningStrike.uses, max: 0, refresh: 'floor' };
  if (feats?.recklessAttack) actions.push(recklessAction());
  if (feats?.rage) {
    resources['_rageDmg'] = { name: String(feats.rage.damage), current: 0, max: 0, refresh: 'floor' };
    actions.push(rageAction());
  }
  if (feats?.lightFeet) resources['_lightFeet'] = { name: 'Light Feet', current: 0, max: 0, refresh: 'floor' };
  if (feats?.relentless) resources['_relentless'] = { name: 'Relentless', current: feats.relentless.uses ?? 1, max: 0, refresh: 'floor' };
  if (feats?.deflectMissiles) resources['_deflect'] = { name: feats.deflectMissiles.reduce, current: 1, max: 0, refresh: 'floor' };
  if (feats?.cuttingWords) resources['_cutting'] = { name: feats.cuttingWords.die, current: feats.cuttingWords.uses, max: 0, refresh: 'floor' };
  if (feats?.shield) {
    resources['shieldReaction'] = { name: 'Shield', current: feats.shield.uses, max: 0, refresh: 'floor' };
    actions.push({
      id: 'shield', name: 'Shield', description: 'Reaction: +5 Armor Class until the start of its next turn.', icon: 'spell', cost: 'reaction',
      targeting: { kind: 'self' }, uses: { resource: 'shieldReaction', amount: 1 }, effects: ['shield'],
    });
  }
  if (feats?.counterspell) resources['_counterspell'] = { name: 'Counterspell', current: feats.counterspell.uses, max: 0, refresh: 'floor' };
  if (feats?.mistyStep) {
    resources['mistyStep'] = { name: 'Misty Step', current: feats.mistyStep.uses, max: 0, refresh: 'floor' };
    actions.push({
      id: 'misty_step', name: 'Misty Step', description: 'Bonus action: teleport up to 30 ft to an open space you can see.', icon: 'spell', cost: 'bonus',
      targeting: { kind: 'point', range: 6, area: { shape: 'sphere', size: 0 } }, uses: { resource: 'mistyStep', amount: 1 }, effects: ['teleport'],
    });
  }
  if (feats?.dimensionDoor) {
    const name = feats.dimensionDoor.name ?? 'Dimension Door';
    resources['dimensionDoor'] = { name, current: feats.dimensionDoor.uses, max: 0, refresh: 'floor' };
    actions.push({
      id: 'dimension_door', name, description: 'Action: step through space to another place and leave the fight.', icon: 'spell', cost: 'action',
      targeting: { kind: 'self' }, uses: { resource: 'dimensionDoor', amount: 1 }, effects: ['escapeFight'],
    });
  }
  if (feats?.mistyEscape) resources['_mistyEscape'] = { name: 'Misty Escape', current: 1, max: 0, refresh: 'floor' };
  if (feats?.superiority) {
    const sup = feats.superiority;
    resources['_superiority'] = { name: `${sup.die}:${sup.dc}`, current: sup.dice, max: 0, refresh: 'floor' };
    if (sup.maneuvers.includes('menacing')) resources['_menacing'] = { name: 'Menacing Attack', current: 0, max: 0, refresh: 'floor' };
    if (sup.maneuvers.includes('commander')) actions.push(commandersStrikeAction());
  }
  if (feats?.summonAid) {
    // Summon Aid: one scaled spirit ally (src/rules/summon.ts), called once a fight when the trigger is met (the AI: ai.ts `summonAidCommand`).
    const aid = feats.summonAid;
    resources['summonAid'] = { name: 'Call Ally', current: 1, max: 1, refresh: 'floor' };
    resources['_summonAid'] = { name: aid.trigger, current: 1, max: 0, refresh: 'floor' };
    actions.push({
      id: 'summon_aid',
      name: 'Call Ally',
      description: 'Calls a spirit ally that fights until the fight ends, it is slain or the caster loses concentration.',
      icon: 'special',
      cost: 'action',
      targeting: { kind: 'self' },
      uses: { resource: 'summonAid', amount: 1 },
      effects: [`summon:aid:${aid.template}:${aid.level}:${aid.concentration ? 1 : 0}${aid.name ? `:${aid.name}` : ''}`, ...(aid.concentration ? ['concentration:10'] : [])],
    });
  }
}

/** Build a combat-ready Creature from a stat block. */
export function instantiateMonster(def: MonsterDef, id: string, pos: GridPos): Creature {
  const actions: ActionDef[] = clone(def.actions);
  for (const std of standardActions()) {
    if (!actions.some((a) => a.id === std.id)) actions.push(std);
  }
  if (def.traits.includes('aggressive') && !actions.some((a) => a.id === 'aggressive')) {
    actions.push(aggressiveAction());
  }
  // Limited-use abilities. HOUSE RULE (data convention): on a monster's action `uses.amount` is the number of uses per floor
  // ("2/Day" is 2) and each use takes 1 from the pool, so a pool is as big as the largest amount among the actions that share it.
  const resources: Record<string, ResourcePool> = {};
  for (const a of actions) {
    if (!a.uses) continue;
    const n = Math.max(1, a.uses.amount);
    const pool = resources[a.uses.resource];
    if (pool) {
      pool.current = pool.max = Math.max(pool.max, n);
    } else {
      resources[a.uses.resource] = { name: a.uses.resource, current: n, max: n, refresh: 'floor' };
    }
    a.uses = { resource: a.uses.resource, amount: 1 };
  }
  const aid = def.features?.summonAid ?? (SUMMON_AID.enabled ? SUMMON_AID.byDef[def.id] : undefined);
  addFeatures({ resources, actions }, aid ? { ...def.features, summonAid: aid } : def.features);
  // Summon Aid (addFeatures): the feature on the stat block, or the stock-monster table behind its switch.
  // Hurt-when-hit: the combat engine's Fire Shield code reads this pool ("<dice>:<type>[:<label>]") after a melee hit lands.
  if (def.retaliate) {
    const { dice, damageType, name } = def.retaliate;
    resources[PASSIVE_FLAGS.retaliate] = { name: `${dice}:${damageType}${name ? `:${name}` : ''}`, current: 1, max: 0, refresh: 'floor' };
  }
  // Legendary Resistance: a pool the engine spends when a save that matters fails. The legendary action itself is one a round (combat.ts).
  if (def.legendary?.resistance) resources['legendaryResistance'] = { name: 'Legendary Resistance', current: def.legendary.resistance, max: def.legendary.resistance, refresh: 'floor' };
  // Regeneration reuses the hidden `_regen` pool the engine reads at the start of every turn (see startTurn).
  if (def.regeneration) resources['_regen'] = { name: 'Regeneration', current: def.regeneration.amount, max: 0, refresh: 'longRest' };
  return {
    id,
    defId: def.id,
    name: def.name,
    faction: 'enemy',
    pos: { x: pos.x, y: pos.y },
    size: def.size,
    level: def.cr,
    abilities: { ...def.abilities },
    proficiencyBonus: def.proficiencyBonus,
    saveProficiencies: [...def.saveProficiencies],
    ac: def.ac,
    maxHp: def.hp,
    hp: def.hp,
    tempHp: 0,
    speed: Math.round(def.speedFt / CELL_FEET),
    resistances: [...def.resistances],
    vulnerabilities: [...def.vulnerabilities],
    immunities: [...def.immunities],
    conditionImmunities: [...def.conditionImmunities],
    conditions: [],
    traits: [...def.traits],
    ...(def.auras ? { auras: def.auras.map((a) => ({ ...a })) } : {}),
    ...(def.regeneration?.stoppedBy ? { regenStoppedBy: [...def.regeneration.stoppedBy] } : {}),
    actions,
    resources,
    visual: { ...def.visual },
    ...(def.legendary ? { legendary: clone(def.legendary) } : {}),
    dead: false,
  };
}

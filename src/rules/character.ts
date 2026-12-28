import { ATTUNEMENT_LIMIT, QUICK_SLOTS } from '../core/types';
import { isSkinId, SKIN_KEY } from '../core/skin';
import { Rng, hashSeed } from '../core/rng';
import type {
  Ability,
  AbilityScores,
  ActionDef,
  CharacterBuild,
  BackgroundInfo,
  BuildPreset,
  ChoiceSlot,
  CreationOptions,
  FeatOffer,
  DamagePart,
  DamageType,
  PassiveEffect,
  Creature,
  ItemDef,
  ItemRarity,
  WeaponMastery,
  ItemStack,
  LevelUpPreview,
  PlayerCharacter,
  ResourcePool,
  Skill,
} from '../core/types';
import { GEAR_SCHEDULE } from './gearSchedule';
import { BOTTLED_REST, SCROLLS, scrollId } from '../data/wares';
import { COLLAR_DAMAGE_TYPES, collarId, parseCollarId, ringProtectionId, rodId } from '../data/magicItems';
import { MONSTERS } from '../data/monsters';
import { getBuff } from '../data/buffs';
import { FORM_SPELL_IDS, formDef, formSpecOf } from '../data/shapeForms';
import { standardActions } from './actions';
import { BACKGROUNDS, ORIGIN_FEATS, ORIGIN_FEAT_KEY, buildOriginFeat, featFlags, getOriginFeat } from './backgrounds';
import {
  IMPLEMENTED_SPELL_IDS,
  OUT_OF_COMBAT_ONLY_SPELLS,
  MI_ABILITIES,
  casterFor,
  isSpellAction,
  getSpell,
  knownSpells,
  spellActionId,
  spellPools,
  spellToAction,
  trueStrikeBonusDice,
  upcastAction,
  type Caster,
} from './spells';
import { addClericActions } from './clericActions';
import { creationClasses, classFor, classInfo, classResources, getClass, masteryKey, preparedAt, slotRowAt, type ClassDef, type PreparedSpell } from './classes';
import { heroRiders } from './riders';
import { RUNE_REST_DIE, runePoolKey } from '../data/runedWeapons';
import { runeArmorPoolKey } from '../data/runedArmor';
import { FEAT_PREFIX, asiKeys, featBonusAbility, featFlagsOf, featIdOf, featOffers, featSaves, featStyles, getFeat, hasFeat, isLevelPickKey, suggestedFeatIds, validateLevelPicks } from './feats';
import { averageDice, rollDice, withModifier } from './dice';
import { FIENDISH_VIGOR_TEMP, hasInfernalMantle, PACT_BLADE, eldritchBlastBeams, fiendResistance, hasInvocation, hasLessonTough, invocationAvailable, invocationsKnown, warlockChoiceFlags } from '../data/warlock';
import { BRAND_POOL, BLADE_TUNING } from '../data/boundBlade';
import { getItem, itemCatalog, requireItem } from './items';
import { TOME_RULE, tomeChance, tomeItemId } from './tomes';
import { describePassive } from './describe';
import { SUMMON_SPECS } from './summon';
import { blessingFlags, brigidDice, hasBlessing, rescuePool } from './blessings';
import { discountedPrice, heroPerks, type HeroPerks } from './perks';
import { ARROW_RULE, usesBow } from './arrows';
import { plainGearOf } from './plainGear';
import { FLIGHT } from './flight';
import { PASSIVE_FLAGS, canAttuneTo, hovers, activePassives, applyAbilityPassives, attunedIds, creaturePassives, tickTimedEffects, addTimedEffect, hasPassive, passiveAcBonus, passiveMaxHp, weaponPassives } from './passives';
import { ADRENALINE_KEY, ANCESTRY_KEY, BREATH_KEY, DRACONIC_ANCESTRY, SPECIES, getSpecies, speciesCantrip, speciesChoice, speciesHasFlag, speciesResistances, speciesResources, speciesSlots, speciesFlagPools, speciesSize, POUNCE_CELLS, POUNCE_KEY, type SpeciesDef } from './species';
import { ABILITIES, RESCUE_POOL, abilityMod, clone, flagPool, proficiencyForLevel } from './util';


export const STARTING_GOLD = 10;
export const STARTING_POTIONS = 2;
const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
const POINT_BUY = {
  budget: 27,
  min: 8,
  max: 15,
  costs: { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 } as Record<number, number>,
};

export function getCreationOptions(): CreationOptions {
  return {
    species: SPECIES.map((s) => s.info),
    classes: creationClasses().map((c) => classInfo(c)),
    backgrounds: BACKGROUNDS,
    originFeats: ORIGIN_FEATS,
    standardArray: [...STANDARD_ARRAY],
    pointBuy: { ...POINT_BUY, costs: { ...POINT_BUY.costs } },
  };
}

/**
 * Default free increases for a priority list: the top two abilities (15 and 14 in the standard array) end up at 16 and
 * 16, so +2 goes to the second and +1 to the first. House rule: backgrounds do not tie to abilities, any two will do.
 */
export function assignIncreases(priority: Ability[]): Partial<Record<Ability, number>> {
  const [first, second] = priority;
  if (!first || !second) throw new Error('assignIncreases needs two abilities');
  return { [second]: 2, [first]: 1 };
}

/** The class skills a preset trains: its own list (default Perception, Survival), minus what the background grants, topped up from the class list. */
function presetSkills(preset: BuildPreset, granted: Skill[], classId: string): Skill[] {
  const cls = getClass(classId);
  const count = cls?.skillChoices.count ?? 2;
  const out = (preset.skills ?? ['perception', 'survival']).filter((s) => !granted.includes(s) && (cls?.skillChoices.from.includes(s) ?? true));
  for (const s of cls?.skillChoices.from ?? []) if (out.length < count && !out.includes(s) && !granted.includes(s)) out.push(s);
  return out.slice(0, count);
}

/** A valid CharacterBuild from a class preset and a background (default skills, origin feat with its picks and casting ability). */
export function buildFromPreset(
  preset: BuildPreset,
  backgroundId: string,
  opts: { name?: string; speciesId?: string; classId?: string; featChoices?: Record<string, string>; originFeat?: string; subclass?: string } = {},
): CharacterBuild {
  const bg = BACKGROUNDS.find((b) => b.id === backgroundId);
  if (!bg) throw new Error(`Unknown background: ${backgroundId}`);
  const inc = assignIncreases(preset.abilityPriority);
  const build: CharacterBuild = {
    name: opts.name ?? 'Hero',
    speciesId: opts.speciesId ?? 'human',
    classId: opts.classId ?? 'fighter',
    backgroundId,
    baseAbilities: { ...preset.abilities },
    abilityIncreases: inc,
    skills: presetSkills(preset, bg.skills, opts.classId ?? 'fighter'),
    choices: { ...preset.choices },
  };
  // Default skills: Perception and Survival where the class offers them, else the first of the class list the background does not grant.
  const cls = getClass(build.classId);
  if (cls && !build.skills.every((s) => cls.skillChoices.from.includes(s) && !bg.skills.includes(s))) {
    build.skills = cls.skillChoices.from.filter((s) => !bg.skills.includes(s)).slice(0, cls.skillChoices.count);
  }
  if (opts.subclass) build.choices['subclass'] = opts.subclass;
  const sp = getSpecies(build.speciesId);
  if (sp) for (const [k, v] of Object.entries(sp.info.defaultChoices ?? {})) build.choices[k] = v;
  const feat = opts.originFeat ? getOriginFeat(opts.originFeat) : bg.feat;
  if (!feat) throw new Error(`Unknown origin feat: ${opts.originFeat}`);
  build.choices[ORIGIN_FEAT_KEY] = feat.id;
  if (feat.choices.length > 0) {
    const final = finalAbilities(build);
    for (const slot of feat.choices) {
      if (slot.key === 'mi_ability') {
        build.choices[slot.key] = MI_ABILITIES.reduce((best, a) => (final[a] > final[best] ? a : best), MI_ABILITIES[0] as Ability);
      } else if (slot.group) {
        const used = feat.choices.filter((x) => x.group === slot.group && build.choices[x.key] !== undefined).map((x) => build.choices[x.key]);
        build.choices[slot.key] = (slot.options.find((o) => !used.includes(o.id)) as { id: string }).id;
      } else {
        build.choices[slot.key] = (slot.options[0] as { id: string }).id;
      }
    }
    Object.assign(build.choices, opts.featChoices ?? {});
  }
  return build;
}

/** Ability scores after the background's increases. */
export function finalAbilities(build: CharacterBuild, withTomes = true): AbilityScores {
  const out = { ...build.baseAbilities };
  for (const a of ABILITIES) out[a] += build.abilityIncreases[a] ?? 0;
  // Level-up choices: Ability Score Improvements ("asi4", "asi6", ...) in level order, then the Epic Boon.
  for (const k of asiKeys(build.choices)) {
    // A feat pick (`feat:<id>`): its +1 goes to the ability stored beside it (cap 20, like an ASI).
    const featId = featIdOf(build.choices[k]);
    if (featId !== undefined) {
      const ability = featBonusAbility({ key: k, level: Number(k.slice(3)), id: featId, ...(ABILITIES.includes(build.choices[`${k}_ability`] as Ability) ? { ability: build.choices[`${k}_ability`] as Ability } : {}) }, build);
      if (ability) out[ability] = Math.max(out[ability], Math.min(20, out[ability] + 1));
      continue;
    }
    for (const part of (build.choices[k] as string).split(',')) {
      const m = /^(str|dex|con|int|wis|cha)\+(\d)$/.exec(part);
      if (m) out[m[1] as Ability] = Math.max(out[m[1] as Ability], Math.min(20, out[m[1] as Ability] + Number(m[2])));
    }
  }
  const boon = build.choices?.['epicBoon'];
  if (boon) {
    const best: Ability = out.str >= out.dex ? 'str' : 'dex';
    out[best] = boon === 'combatProwess' ? Math.min(30, out[best] + 1) : Math.min(20, out[best] + 2);
  }
  // HOUSE RULE (stat tomes): each book read adds 2 AFTER the cap of 20, so it also raises the cap by 2 (20 -> 22).
  if (withTomes) for (const a of ABILITIES) out[a] += (build.tomes?.[a] ?? 0) * TOME_RULE.perTome;
  return out;
}

/** The class of a build, resolved for its subclass (features, flags and spellcasting of that subclass only). */
function classOf(build: CharacterBuild): ClassDef {
  const c = classFor(build);
  if (!c) throw new Error(`Unknown class: ${build.classId}`);
  return c;
}

function speciesOf(build: CharacterBuild): SpeciesDef {
  const s = getSpecies(build.speciesId);
  if (!s) throw new Error(`Unknown species: ${build.speciesId}`);
  return s;
}

export function validateBuild(build: CharacterBuild): string[] {
  const errors: string[] = [];
  const name = build.name?.trim() ?? '';
  if (name.length < 1 || name.length > 24) errors.push('Name must be 1 to 24 characters.');
  const species = getSpecies(build.speciesId);
  if (!species) errors.push(`Unknown species: ${build.speciesId}`);
  const cls = getClass(build.classId);
  if (!cls) errors.push(`Unknown class: ${build.classId}`);
  const bg = BACKGROUNDS.find((b) => b.id === build.backgroundId);
  if (!bg) errors.push(`Unknown background: ${build.backgroundId}`);

  const scores = ABILITIES.map((a) => build.baseAbilities?.[a]);
  if (scores.some((s) => typeof s !== 'number' || !Number.isInteger(s))) {
    errors.push('Ability scores must be whole numbers.');
  } else {
    const nums = scores as number[];
    const isStandard = [...nums].sort((a, b) => b - a).join(',') === STANDARD_ARRAY.join(',');
    const inRange = nums.every((n) => n >= POINT_BUY.min && n <= POINT_BUY.max);
    const cost = inRange ? nums.reduce((s, n) => s + (POINT_BUY.costs[n] as number), 0) : Infinity;
    if (!isStandard && !(inRange && cost <= POINT_BUY.budget)) {
      errors.push(`Ability scores must be the standard array or a point buy of at most ${POINT_BUY.budget} points (scores ${POINT_BUY.min}-${POINT_BUY.max}).`);
    }
  }

  const inc = build.abilityIncreases ?? {};
  const positive: number[] = [];
  for (const [key, value] of Object.entries(inc)) {
    if (!ABILITIES.includes(key as Ability)) errors.push(`Unknown ability in increases: ${key}`);
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 2) errors.push(`Invalid increase for ${key}.`);
    else if (value > 0) positive.push(value);
  }
  const pattern = positive.sort((a, b) => b - a).join(',');
  if (pattern !== '2,1') errors.push('Ability increases must be +2 to one ability and +1 to a different one.');
  else if (ABILITIES.some((a) => (build.baseAbilities?.[a] ?? 0) + (inc[a] ?? 0) > 20)) errors.push('Ability scores cannot exceed 20.');

  if (cls) {
    const skills = build.skills ?? [];
    if (skills.length !== cls.skillChoices.count) errors.push(`Choose exactly ${cls.skillChoices.count} skills.`);
    if (new Set(skills).size !== skills.length) errors.push('Skills must be distinct.');
    for (const s of skills) {
      if (!cls.skillChoices.from.includes(s)) errors.push(`${s} is not a ${cls.name} skill.`);
      if (bg?.skills.includes(s)) errors.push(`${s} is already granted by the background.`);
    }
    const choices = build.choices ?? {};
    for (const slot of cls.choices) {
      const picked = choices[slot.key];
      if (picked === undefined) errors.push(`Missing choice: ${slot.name}.`);
      else if (!slot.options.some((o) => o.id === picked)) errors.push(`Invalid ${slot.name}: ${picked}.`);
    }
    const featSlots = buildOriginFeat(build)?.choices ?? [];
    const subs = cls.subclasses ?? [];
    if (choices['subclass'] !== undefined && !subs.some((x) => x.id === choices['subclass'])) errors.push(`Invalid subclass: ${choices['subclass']}.`);
    for (const key of Object.keys(choices)) {
      if (key !== 'masteries' && key !== 'subclass' && key !== SKIN_KEY && key !== ORIGIN_FEAT_KEY && !isLevelPickKey(key, build) && !cls.choices.some((s) => s.key === key) && !featSlots.some((s) => s.key === key) && !(species && speciesSlots(species).some((s) => s.key === key))) {
        errors.push(`Unknown choice: ${key}.`);
      }
    }
  }
  // Level-up picks: ability score improvements and feats (old saves with plain ASI values stay valid).
  errors.push(...validateLevelPicks(build));
  // Species choices (Draconic Ancestry, Fiendish Legacy): optional (a saved build without one uses the default), but valid when present.
  if (species) {
    for (const slot of speciesSlots(species)) {
      const picked = build.choices?.[slot.key];
      if (picked !== undefined && !slot.options.some((o) => o.id === picked)) errors.push(`Invalid ${slot.name}: ${picked}.`);
    }
  }
  // Skin tone: optional (an old save has none), but a tone of the species' palette when present.
  if (species && build.choices?.[SKIN_KEY] !== undefined && !isSkinId(build.speciesId, build.choices[SKIN_KEY])) errors.push(`Invalid skin tone: ${build.choices[SKIN_KEY]}.`);
  // Origin feat choices (Magic Initiate: two distinct cantrips, a level 1 spell and a casting ability).
  const pickedFeat = build.choices?.[ORIGIN_FEAT_KEY];
  if (pickedFeat !== undefined && !getOriginFeat(pickedFeat)) errors.push(`Unknown origin feat: ${pickedFeat}.`);
  const originFeat = buildOriginFeat(build);
  if (originFeat) {
    const choices = build.choices ?? {};
    const byGroup = new Map<string, string[]>();
    for (const slot of originFeat.choices) {
      const picked = choices[slot.key];
      if (picked === undefined) errors.push(`Missing choice: ${slot.name}.`);
      else if (!slot.options.some((o) => o.id === picked)) errors.push(`Invalid ${slot.name}: ${picked}.`);
      else if (slot.group) byGroup.set(slot.group, [...(byGroup.get(slot.group) ?? []), picked]);
    }
    for (const [group, picks] of byGroup) {
      if (new Set(picks).size !== picks.length) errors.push(`Choose different options for each ${group.replace('mi_', '')} slot.`);
    }
  }
  return errors;
}

/** HP gained at one level: hit die maximum (solo-balance rule) + CON modifier + species bonus, at least 1. */
function hpPerLevel(build: CharacterBuild): number {
  const cls = classOf(build);
  const sp = speciesOf(build);
  // Enduring: +2 hit points every level.
  return Math.max(1, cls.hitDie + abilityMod(finalAbilities(build).con) + sp.hpPerLevel + (hasFeat(build, 'enduring') ? 2 : 0) + (hasLessonTough(build.choices) ? 2 : 0));
}

/** Resource pools the feats add (Guarded Mind: one use per short or long rest). */
export function featPools(build: CharacterBuild): Record<string, ResourcePool> {
  return hasFeat(build, 'guarded_mind') ? { guardedMind: { name: 'Guarded Mind', current: 1, max: 1, refresh: 'shortRest' } } : {};
}

function characterResources(build: CharacterBuild, level: number): Record<string, ResourcePool> {
  return {
    ...featPools(build),
    ...clone(classResources(classOf(build), level)),
    ...speciesResources(speciesOf(build), level),
    ...spellPools(build),
    // HOUSE RULE "Last Stand": replaces death saves; refreshes on entering a floor, not on a short rest.
    lastStand: { name: 'Last Stand', current: 1, max: 1, refresh: 'floor' as const },
  };
}

export function createCharacter(build: CharacterBuild): PlayerCharacter {
  const errors = validateBuild(build);
  if (errors.length > 0) throw new Error(`Invalid character: ${errors.join(' ')}`);
  const cls = classOf(build);
  const kit = cls.kits.find((k) => k.id === build.choices['startingKit']);
  if (!kit) throw new Error('Invalid starting kit');
  const inventory: ItemStack[] = clone(kit.items);
  addToStack(inventory, 'potion_healing', STARTING_POTIONS);
  const maxHp = hpPerLevel(build);
  return {
    build: clone({ ...build, name: build.name.trim(), choices: { ...build.choices, masteries: build.choices['masteries'] ?? kit.masteredKinds.join(',') } }),
    level: 1,
    maxHp,
    hp: maxHp,
    hitDiceLeft: 1,
    resources: characterResources(build, 1),
    inventory,
    equipped: { ...kit.equipped },
    gold: STARTING_GOLD,
  };
}

function addToStack(inv: ItemStack[], itemId: string, qty: number): void {
  const s = inv.find((x) => x.itemId === itemId);
  if (s) s.quantity += qty;
  else inv.push({ itemId, quantity: qty });
}

// ------------------------------------------------------------------ equipment

/** Fighting styles the hero has: the level-1 style, from level 7 (Champion) a second one, and styles taken as feats. */
function fightingStyles(pc: PlayerCharacter): string[] {
  return [pc.build.choices['fightingStyle'], pc.build.choices['fightingStyle2'], ...featStyles(pc.build)].filter((s): s is string => typeof s === 'string');
}

/** Hit points a Constitution item adds in play (Amulet of Health: Con 19): the change in modifier times the level, as when a score is raised. */
function itemConHp(pc: PlayerCharacter): number {
  return (abilityMod(effectiveAbilities(pc).con) - abilityMod(finalAbilities(pc.build).con)) * pc.level;
}

/** Ability scores with the worn and equipped item passives applied (Gauntlets of Ogre Power, Headband of Intellect...). */
export function effectiveAbilities(pc: PlayerCharacter): AbilityScores {
  return applyAbilityPassives(finalAbilities(pc.build), creaturePassives(pc));
}

export function computeAc(pc: PlayerCharacter): number {
  const dex = abilityMod(effectiveAbilities(pc).dex);
  const armor = pc.equipped.armor ? getItem(pc.equipped.armor)?.armor : undefined;
  let ac = 10 + dex;
  // Mage Armor: an unarmored hero's base AC becomes 13 + Dexterity modifier (until the next long rest).
  if (!armor && (pc.resources['_mageArmor']?.current ?? 0) > 0) ac = 13 + dex;
  // Warlock invocation Armor of Shadows: Mage Armor at will, so an unarmored warlock always has the 13 + Dexterity base.
  if (!armor && hasInvocation(pc.build.choices, 'armor_of_shadows')) ac = Math.max(ac, 13 + dex);
  // HOUSE RULE (Fiend Patron, src/data/warlock.ts Infernal Mantle): with no armor or light armor the base AC is at least 13 + Charisma (and the +N of the light armor, so the smith has something to sell it).
  const mantle = hasInfernalMantle(pc.build.classId, pc.build.choices) && (!armor || armor.category === 'light') ? 13 + abilityMod(effectiveAbilities(pc).cha) + (armor && pc.equipped.armor ? getItem(pc.equipped.armor)?.magicBonus ?? 0 : 0) : 0;
  // Robe of the Archmagi (HOUSE RULE: also over light armor, so a leather-clad Warlock can wear it): base AC 15 + Dexterity.
  const robe = creaturePassives(pc).reduce((n, p) => Math.max(n, p.type === 'unarmoredBaseAc' ? p.ac : 0), 0);
  if (robe && (!armor || armor.category === 'light')) ac = Math.max(ac, robe + dex + (armor && fightingStyles(pc).includes('defense') ? 1 : 0));
  if (armor) {
    const cap = armor.dexCap;
    ac = armor.baseAc + (cap === undefined ? dex : Math.min(dex, cap));
    if (fightingStyles(pc).includes('defense')) ac += 1;
    ac += (pc.equipped.armor ? getItem(pc.equipped.armor)?.magicBonus : 0) ?? 0;
  }
  // The Robe of the Archmagi raises the Mantle too: 15 + Charisma.
  ac = Math.max(ac, mantle, mantle && robe ? mantle - 13 + robe : 0);
  const shield = pc.equipped.offHand ? getItem(pc.equipped.offHand) : undefined;
  if (shield?.kind === 'shield') ac += (shield.shieldBonus ?? 2) + (shield.magicBonus ?? 0);
  // Twin Blades: +1 AC while a weapon is wielded in each hand.
  if (hasFeat(pc.build, 'twin_blades') && offhandPartner(pc)) ac += 1;
  // HOUSE RULE: the Two-Weapon Fighting style gives +1 AC while a melee weapon is held in each hand (no shield).
  if (fightingStyles(pc).includes('twoWeaponFighting') && offhandPartner(pc)) ac += 1;
  // Barkskin: Armor Class cannot be lower than the spell's floor.
  const floor = creaturePassives(pc).reduce((n, p) => Math.max(n, p.type === 'minimumAc' ? p.ac : 0), 0);
  return Math.max(ac + passiveAcBonus(pc), floor);
}

/**
 * Engine effect ids for a weapon mastery property. Nick is handled by the off-hand action (weaponActions).
 * Cleave carries the ability modifier the second attack's damage leaves out.
 * `tactical` (Fighter 9, Tactical Master): HOUSE RULE for the automation, a Graze weapon uses Sap instead
 * (Push, Sap and Slow are the only properties it may be swapped for, and Graze is the weakest to give up).
 */
function masteryEffects(mastery: WeaponMastery | undefined, mod: number, pb: number, tactical = false): string[] {
  if (tactical && mastery === 'graze') mastery = 'sap';
  switch (mastery) {
    case 'cleave':
      return [`mastery:cleave:${Math.max(0, mod)}`];
    case 'slow':
      return ['mastery:slow'];
    case 'vex':
      return ['mastery:vex'];
    case 'sap':
      return ['mastery:sap'];
    case 'push':
      return ['mastery:push'];
    case 'graze':
      return [`mastery:graze:${Math.max(0, mod)}`];
    case 'topple':
      return [`mastery:topple:${8 + mod + pb}`];
    default:
      return [];
  }
}

/** Weapon kinds (base item ids) whose mastery the hero can use: build.choices.masteries, else the starting kit's. */
export function masteredKinds(pc: PlayerCharacter): string[] {
  const raw = pc.build.choices['masteries'];
  if (raw !== undefined) return raw.split(',').filter((x) => x.length > 0);
  return classOf(pc.build).kits.find((k) => k.id === pc.build.choices['startingKit'])?.masteredKinds ?? [];
}

function fmtMod(n: number): string {
  return n >= 0 ? `+${n}` : String(n);
}

/**
 * Equipment slots: `mainHand` + `offHand` are the melee set (weapon + shield, or two Light weapons) and `ranged`
 * is a bow or crossbow the hero switches to freely when shooting. A character saved before the ranged slot
 * existed may hold a bow in `mainHand`: this returns a normalized copy (bow to `ranged`, a carried melee weapon
 * promoted to `mainHand`). The stored character is never changed; the game may persist the result.
 */
export function migrateEquipment(pc: PlayerCharacter): PlayerCharacter {
  const main = pc.equipped.mainHand ? getItem(pc.equipped.mainHand) : undefined;
  const w = main?.weapon;
  if (!main || !w || w.melee || w.properties.includes('thrown') || pc.equipped.ranged) return pc;
  const next = clone(pc);
  next.equipped.ranged = main.id;
  delete next.equipped.mainHand;
  const shieldOn = next.equipped.offHand !== undefined;
  const carried = next.inventory
    .map((s) => getItem(s.itemId))
    .filter((i): i is ItemDef => !!i?.weapon?.melee && !i.weapon.properties.includes('thrown'))
    .filter((i) => !(shieldOn && i.weapon?.properties.includes('twoHanded')));
  const best = carried.sort((a, b) => averageDice((b.weapon as NonNullable<ItemDef['weapon']>).damage.dice) - averageDice((a.weapon as NonNullable<ItemDef['weapon']>).damage.dice))[0];
  if (best) next.equipped.mainHand = best.id;
  return next;
}

function weaponAction(
  item: ItemDef,
  mode: 'attack' | 'throw',
  opts: {
    abilities: AbilityScores;
    pb: number;
    styles: string[];
    twoHands: boolean;
    /** Dueling applies: one-handed melee weapon, no other weapon held. */
    dueling?: boolean;
    mastered?: boolean;
    /** Tactical Master (Fighter 9) is active. */
    tactical?: boolean;
    /** Off-hand attack of two-weapon fighting: no modifier on the damage unless negative (or the style). */
    offhand?: { free: boolean };
    /** The weapon's attack has a Light off-hand partner. */
    lightPair?: boolean;
    /** Spellcasting ability modifier replacing the weapon's own (True Strike). */
    modOverride?: number;
    /** The weapon-only passives of the item that work for the hero (weaponDamage, weaponCritDamage, critRange). */
    passives?: PassiveEffect[];
    /** The attack is the weapon's Bonus Action attack (Scimitar of Speed): it takes the full ability modifier. */
    bonusAttack?: boolean;
    /** Long Reach (feat): the weapon is one of the reach weapons; an attack with it opens the Bonus Action butt strike and the reach reaction. */
    reachMain?: boolean;
    /** Heavy Hitter (feat): a Heavy weapon's attacks carry the 'heavyWeapon' tag. */
    heavyHitter?: boolean;
    /** Extra damage on ranged attacks with a Longbow or Shortbow (Bracers of Archery). */
    bowDamage?: number;
    /** The weapon is the Warlock's pact weapon (Pact of the Blade): its attacks carry the 'pactBlade' tag (combat.ts picks the damage type; Eldritch Smite and Lifedrinker ride on it). */
    pact?: boolean;
  },
): ActionDef {
  const w = item.weapon as NonNullable<ItemDef['weapon']>;
  const str = abilityMod(opts.abilities.str);
  const dex = abilityMod(opts.abilities.dex);
  const finesse = w.properties.includes('finesse');
  const ranged = !w.melee && mode === 'attack';
  const mod = opts.modOverride ?? (ranged ? dex : finesse ? Math.max(str, dex) : str);
  const archery = ranged && opts.styles.includes('archery') ? 2 : 0;
  const mb = (item.magicBonus ?? 0) + (opts.passives ?? []).reduce((n, p) => n + (p.type === 'weaponBonus' ? p.amount : 0), 0);
  const bowKind = item.baseId ?? item.id;
  const bowBonus = ranged && mode === 'attack' && (bowKind === 'longbow' || bowKind === 'shortbow') ? (opts.bowDamage ?? 0) : 0;
  const bonus = mod + opts.pb + archery + mb;
  let dice = opts.twoHands && w.versatileDice ? w.versatileDice : w.damage.dice;
  // HOUSE RULE: with the Two-Weapon Fighting style the off-hand weapon's damage die is one size larger (d4>d6>d8>d10).
  if (opts.offhand && opts.styles.includes('twoWeaponFighting')) dice = stepUpDie(dice);
  const dmgMod = opts.offhand && !opts.styles.includes('twoWeaponFighting') ? Math.min(0, mod) : mod;
  const duel = opts.dueling ? 2 : 0;
  const dmgDice = `${dice}${dmgMod + mb + duel + bowBonus === 0 ? '' : fmtMod(dmgMod + mb + duel + bowBonus)}`;
  const masteryFx = opts.mastered ? masteryEffects(w.mastery, mod, opts.pb, opts.tactical) : [];
  // SRD Heavy property: disadvantage with a Heavy weapon if Strength (melee) or Dexterity (ranged) is below 13.
  const heavyFx = w.properties.includes('heavy') && mode === 'attack' && (ranged ? opts.abilities.dex : opts.abilities.str) < 13 ? ['heavyDisadvantage'] : [];
  // Item passives on the weapon: flat extra damage parts; riders against some creature types and the critical effects travel as effects.
  const extraParts: DamagePart[] = [];
  const passiveFx: string[] = [];
  for (const p of opts.passives ?? []) {
    if (p.type === 'weaponDamage') {
      if (p.versus && p.versus.length > 0) passiveFx.push(`bane:${p.dice}:${p.damageType ?? w.damage.type}:${p.versus.join('/')}`);
      else extraParts.push({ dice: p.dice, type: p.damageType ?? w.damage.type });
    } else if (p.type === 'weaponCritDamage') passiveFx.push(`critdmg:${p.dice}:${p.damageType ?? w.damage.type}`);
    else if (p.type === 'critRange') passiveFx.push(`crit:${p.from}`);
    else if (p.type === 'swornEnemy') passiveFx.push(`sworn:${p.dice}`);
    else if (p.type === 'critExtra') passiveFx.push(`critx:${p.amount}:${p.damageType}:${(p.except ?? []).join('/') || '-'}:${p.leech ? 1 : 0}`);
    else if (p.type === 'behead') passiveFx.push(`behead:${p.extra}`);
    else if (p.type === 'lifeStealing') passiveFx.push(`lifesteal:${p.dc}:${p.hpBelow}`);
    else if (p.type === 'defender') passiveFx.push(`defender:${p.amount}`);
    else if (p.type === 'venom') passiveFx.push(`venom:${p.dc}:${p.dice}:${p.damageType}`);
    else if (p.type === 'thrownDamage' && mode === 'throw') {
      extraParts.push({ dice: p.dice, type: p.damageType });
      if (p.versusExtra && p.versus) passiveFx.push(`bane:${p.versusExtra}:${p.damageType}:${p.versus.join('/')}`);
    }
    // Runed weapon: the stored spell, its DC and attack, and the charge pool ('-' for a cantrip). combat.ts runeTrigger plays it.
    else if (p.type === 'runedSpell') passiveFx.push(`rune:${p.spellId}:${p.level}:${p.dc}:${p.attack}:${p.charges > 0 ? runePoolKey(item.id, opts.offhand !== undefined) : '-'}:${p.charges}`);
  }
  const base = { cost: 'action' as const, attack: { bonus }, damage: [{ dice: dmgDice, type: w.damage.type }, ...extraParts] };
  if (mode === 'throw') {
    const r = w.range ?? { normal: 4, long: 12 };
    return {
      ...base,
      id: `throw_${item.id}`,
      name: `Throw ${item.name}`,
      description: `${fmtMod(bonus)} to hit, ${dmgDice} ${w.damage.type}. Range ${r.normal * 5} ft.`,
      icon: 'thrown',
      ...(masteryFx.length + passiveFx.length > 0 ? { effects: [...masteryFx, ...passiveFx] } : {}),
      targeting: { kind: 'creature', melee: false, range: r.normal, longRange: r.long },
    };
  }
  const gwf = !ranged && opts.twoHands && opts.styles.includes('greatWeaponFighting');
  const loadingFx = w.properties.includes('loading') ? ['loading'] : [];
  // Tactical Master (HOUSE RULE: the replacement is chosen by the engine, see combat.ts): the weapon's own property travels with the action.
  const tmFx = opts.tactical && opts.mastered && w.mastery ? [`tmOwn:${w.mastery}:${Math.max(0, mod)}`] : [];
  // Heavy Hitter reads the 'heavyWeapon' tag; Long Reach the 'reachMain' tag (the attack action of a reach weapon).
  const featFx = [...(opts.heavyHitter && w.properties.includes('heavy') ? ['heavyWeapon'] : []), ...(opts.reachMain ? ['reachMain'] : []), ...(opts.pact ? ['pactBlade'] : [])];
  const fx = [...(gwf ? ['greatWeaponFighting'] : []), ...masteryFx, ...tmFx, ...passiveFx, ...heavyFx, ...loadingFx, ...featFx, ...(opts.lightPair ? ['lightAttack'] : [])];
  if (opts.bonusAttack) {
    // Scimitar of Speed: its own attack as a Bonus Action, no prior attack needed, with the full modifier (the SRD wording has no Light-property limit).
    return {
      ...base,
      id: `speed_${item.id}`,
      name: `Bonus: ${item.name}`,
      description: `Bonus action. ${fmtMod(bonus)} to hit, ${dmgDice} ${w.damage.type}.`,
      icon: 'melee',
      cost: 'bonus',
      effects: ['weaponAttack', 'bonusAttack', ...fx.filter((e) => e !== 'lightAttack')],
      targeting: { kind: 'creature', melee: true, range: w.properties.includes('reach') ? 2 : 1 },
    };
  }
  if (opts.offhand) {
    const nick = opts.offhand.free;
    return {
      ...base,
      id: `offhand_${item.id}`,
      name: `Off-hand: ${item.name}`,
      description: `${nick ? 'Nick: made as part of your Attack action. ' : 'Bonus action after attacking with your main hand. '}${fmtMod(bonus)} to hit, ${dmgDice} ${w.damage.type}.`,
      icon: 'melee',
      cost: nick ? 'free' : 'bonus',
      effects: ['offhand', ...fx],
      targeting: { kind: 'creature', melee: true, range: 1 },
    };
  }
  const common = {
    ...base,
    id: `atk_${item.id}`,
    name: item.name,
    description: `${fmtMod(bonus)} to hit, ${dmgDice} ${w.damage.type}.${opts.pact ? ' Pact weapon: Charisma, magic, best of necrotic, psychic or radiant.' : ''}`,
    ...(fx.length > 0 ? { effects: fx } : {}),
  };
  if (ranged) {
    const r = w.range ?? { normal: 8, long: 24 };
    return { ...common, icon: 'ranged', targeting: { kind: 'creature', melee: false, range: r.normal, longRange: r.long } };
  }
  return { ...common, icon: 'melee', targeting: { kind: 'creature', melee: true, range: w.properties.includes('reach') ? 2 : 1 } };
}

/** Weapons Long Reach works with (by base item id). */
export const LONG_REACH_KINDS = ['spear', 'glaive', 'halberd', 'pike', 'quarterstaff'];

const isLight = (i: ItemDef | undefined): boolean => !!i?.weapon?.melee && i.weapon.properties.includes('light');
const oneHandedMelee = (i: ItemDef | undefined): boolean => !!i?.weapon?.melee && !i.weapon.properties.includes('twoHanded');

/** The off-hand Light weapon that pairs with the main hand for two-weapon fighting, if any. */
function offhandPartner(pc: PlayerCharacter): ItemDef | undefined {
  const main = pc.equipped.mainHand ? getItem(pc.equipped.mainHand) : undefined;
  const off = pc.equipped.offHand ? getItem(pc.equipped.offHand) : undefined;
  if (!main || !off) return undefined;
  // Twin Blades: any one-handed melee weapon pairs with another; otherwise both must be Light.
  const twin = hasFeat(pc.build, 'twin_blades') && oneHandedMelee(main) && oneHandedMelee(off);
  if (!twin && !(isLight(main) && isLight(off))) return undefined;
  const owned = pc.inventory.find((s) => s.itemId === main.id)?.quantity ?? 1;
  return off.id === main.id && owned < 2 ? undefined : off;
}

const DIE_STEPS = [4, 6, 8, 10, 12];
/** One die size larger ("1d6" -> "1d8"); d12 and odd dice stay as they are. */
export function stepUpDie(dice: string): string {
  return dice.replace(/^(\d+)d(\d+)$/, (m, n: string, f: string) => {
    const i = DIE_STEPS.indexOf(Number(f));
    return i < 0 || i === DIE_STEPS.length - 1 ? m : `${n}d${DIE_STEPS[i + 1]}`;
  });
}

/** Weapon attack actions: main-hand melee, the ranged slot, the off-hand attack, and thrown weapons. */
function weaponActions(pcRaw: PlayerCharacter, abilitiesRaw: AbilityScores, pb: number): ActionDef[] {
  const pc = migrateEquipment(pcRaw);
  // HOUSE RULE (True Strike built in): a Cleric's weapon attacks use Wisdom for the attack and damage rolls and deal radiant damage.
  const trueStrike = classOf(pc.build).flagsAt(pc.level).includes('cleric');
  // HOUSE RULE (Bound Blade, Blade-Bound): a Bound Blade Warlock attacks and deals damage with Charisma with every weapon. Pact of the Blade (SRD): the pact weapon, the main-hand
  // melee weapon, does so for any Warlock.
  const chaAbilities: AbilityScores = { ...abilitiesRaw, str: abilitiesRaw.cha, dex: abilitiesRaw.cha };
  const boundBlade = classOf(pc.build).flagsAt(pc.level).includes('boundBlade');
  const abilities: AbilityScores = trueStrike ? { ...abilitiesRaw, str: abilitiesRaw.wis, dex: abilitiesRaw.wis } : boundBlade ? chaAbilities : abilitiesRaw;
  const pact = hasInvocation(pc.build.choices, PACT_BLADE);
  const result = weaponActionsInner(pc, abilities, pb, pact ? chaAbilities : abilities, pact);
  if (!trueStrike) return result;
  // True Strike (SRD cantrip): extra radiant damage of 1d6 at level 5, 2d6 at 11 and 3d6 at 17.
  const extra = pc.level >= 17 ? '3d6' : pc.level >= 11 ? '2d6' : pc.level >= 5 ? '1d6' : undefined;
  return result.map((a) =>
    a.id.startsWith('throw_') || !a.damage?.[0] || a.cost !== 'action'
      ? a
      : {
          ...a,
          damage: [{ ...a.damage[0], type: 'radiant' as const }, ...(extra ? [{ dice: extra, type: 'radiant' as const }] : []), ...a.damage.slice(1)],
          description: `${a.description} HOUSE RULE: True Strike, Wisdom and radiant${extra ? `, plus ${extra} radiant` : ''}.`,
        },
  );
}
function weaponActionsInner(pc: PlayerCharacter, abilities: AbilityScores, pb: number, mainAbilities: AbilityScores = abilities, pact = false): ActionDef[] {
  const styles = fightingStyles(pc);
  const tactical = classOf(pc.build).flagsAt(pc.level).includes('tacticalMaster');
  const kinds = masteredKinds(pc);
  const mastered = (i: ItemDef): boolean => kinds.includes(i.baseId ?? i.id);
  const hasWeapon = (i: ItemDef | undefined): i is ItemDef => !!i?.weapon;
  const main = pc.equipped.mainHand ? getItem(pc.equipped.mainHand) : undefined;
  const rangedItem = pc.equipped.ranged ? getItem(pc.equipped.ranged) : undefined;
  const out: ActionDef[] = [];
  const shieldOn = pc.equipped.offHand !== undefined && fillsHand(getItem(pc.equipped.offHand));
  const partner = offhandPartner(pc);
  const bowDamage = creaturePassives(pc).reduce((n, p) => n + (p.type === 'bowDamage' ? p.amount : 0), 0);
  /** The Bonus Action attack of a weapon in the main or off hand that has one (Scimitar of Speed). */
  const speedAttack = (item: ItemDef | undefined): ActionDef | undefined => {
    const passives = item?.weapon ? weaponPassives(pc, item) : [];
    if (!item || !passives.some((p) => p.type === 'bonusAttack') || !item.weapon?.melee) return undefined;
    return weaponAction(item, 'attack', { abilities, pb, styles, tactical, twoHands: false, mastered: mastered(item), bonusAttack: true, passives });
  };
  if (hasWeapon(main)) {
    const w = main.weapon as NonNullable<ItemDef['weapon']>;
    const twoHands = w.properties.includes('twoHanded') || (w.properties.includes('versatile') && !shieldOn && !partner);
    // Dueling (SRD): a melee weapon in one hand and no other weapon (a shield is fine; a second weapon, or a two-handed grip, is not).
    const offItem = pc.equipped.offHand ? getItem(pc.equipped.offHand) : undefined;
    const dueling = styles.includes('dueling') && w.melee && !twoHands && !offItem?.weapon && partner === undefined;
    const reachMain = hasFeat(pc.build, 'long_reach') && w.melee && LONG_REACH_KINDS.includes(main.baseId ?? main.id);
    out.push(weaponAction(main, 'attack', { abilities: mainAbilities, pb, styles, tactical, twoHands, dueling, mastered: mastered(main), lightPair: partner !== undefined, passives: weaponPassives(pc, main), reachMain, heavyHitter: hasFeat(pc.build, 'heavy_hitter'), pact: pact && w.melee }));
    // Heavy Hitter: after a critical hit or a kill with a melee weapon, one more attack as a Bonus Action (usable only then).
    if (hasFeat(pc.build, 'heavy_hitter') && w.melee) {
      const follow = weaponAction(main, 'attack', { abilities: mainAbilities, pb, styles, tactical, twoHands, mastered: mastered(main), bonusAttack: true, passives: weaponPassives(pc, main), heavyHitter: true });
      out.push({
        ...follow,
        id: `heavy_${main.id}`,
        name: `Follow-up: ${main.name}`,
        description: `Bonus action, after a critical hit or a kill with a melee weapon. ${fmtMod(follow.attack?.bonus ?? 0)} to hit, ${follow.damage?.[0]?.dice ?? ''} ${w.damage.type}.`,
        effects: [...(follow.effects ?? []).filter((e) => e !== 'bonusAttack'), 'bonusAttack', 'heavyFollow'],
      });
    }
    // Long Reach: a butt strike as a Bonus Action after attacking with the reach weapon.
    if (reachMain) {
      const first = out[0] as ActionDef;
      const butt = abilityMod(abilities.str) + (main.magicBonus ?? 0);
      out.push({
        id: `butt_${main.id}`,
        name: 'Butt Strike',
        description: `Bonus action, after attacking with ${main.name}. ${fmtMod(first.attack?.bonus ?? 0)} to hit, 1d4${butt === 0 ? '' : fmtMod(butt)} bludgeoning.`,
        icon: 'melee',
        cost: 'bonus',
        attack: { bonus: first.attack?.bonus ?? 0 },
        damage: [{ dice: `1d4${butt === 0 ? '' : fmtMod(butt)}`, type: 'bludgeoning' }],
        effects: ['weaponAttack', 'bonusAttack', 'buttStrike'],
        targeting: { kind: 'creature', melee: true, range: 1 },
      });
    }
  }
  if (hasWeapon(rangedItem)) out.push(weaponAction(rangedItem, 'attack', { abilities, pb, styles, tactical, twoHands: false, mastered: mastered(rangedItem), passives: weaponPassives(pc, rangedItem), bowDamage }));
  if (hasWeapon(main) && partner) {
    // Nick: the extra attack of the Light property is made as part of the Attack action (once per turn) instead of a bonus action.
    // SRD: the mastery of the weapon that makes the extra attack (the off-hand one) decides.
    const nick = mastered(partner) && partner.weapon?.mastery === 'nick';
    // A partner with its own Bonus Action attack (Scimitar of Speed) replaces the plain off-hand bonus attack; a Nick attack is free and stays.
    if (nick || !speedAttack(partner)) out.push(weaponAction(partner, 'attack', { abilities, pb, styles, tactical, twoHands: false, mastered: mastered(partner), offhand: { free: nick }, passives: weaponPassives(pc, partner) }));
  }
  for (const item of [main, partner]) {
    const bonus = hasWeapon(item) ? speedAttack(item) : undefined;
    if (bonus && !out.some((a) => a.id === bonus.id)) out.push(bonus);
  }
  const carried = pc.inventory
    .map((s) => getItem(s.itemId))
    .filter(hasWeapon)
    .filter((i, idx, arr) => arr.findIndex((x) => x.id === i.id) === idx);
  for (const item of carried) {
    const w = item.weapon as NonNullable<ItemDef['weapon']>;
    if (w.properties.includes('thrown')) {
      out.push(weaponAction(item, 'throw', { abilities, pb, styles, tactical, twoHands: false, mastered: mastered(item), passives: weaponPassives(pc, item) }));
    }
  }
  if (out.length === 0) {
    const mod = abilityMod(abilities.str);
    // Whiskerfolk Claws: the unarmed strike is 1d6 slashing.
    const claws = speciesHasFlag(pc.build.speciesId, 'claws');
    const dice = claws ? `1d6${mod === 0 ? '' : fmtMod(mod)}` : String(Math.max(1, 1 + mod));
    out.push({
      id: 'unarmed',
      name: claws ? 'Claws' : 'Unarmed Strike',
      description: `${fmtMod(mod + pb)} to hit, ${dice} ${claws ? 'slashing' : 'bludgeoning'}.`,
      icon: 'melee',
      cost: 'action',
      targeting: { kind: 'creature', melee: true, range: 1 },
      attack: { bonus: mod + pb },
      damage: [{ dice, type: claws ? 'slashing' : 'bludgeoning' }],
    });
  }
  return out;
}

/** True Strike: one attack with the main-hand (else ranged) weapon using the spellcasting ability, plus radiant dice from level 5. */
/** Eldritch Blast for this caster: one beam per `eldritchBlastBeams`, Agonizing Blast adds the Charisma modifier to each, Eldritch Spear reaches 300 ft. */
function eldritchBlastAction(a: ActionDef, pc: PlayerCharacter, caster: Caster): void {
  const beams = eldritchBlastBeams(pc.level);
  const agonizing = hasInvocation(pc.build.choices, 'agonizing_blast') && caster.mod > 0;
  if (agonizing && a.damage) a.damage = a.damage.map((d, i) => (i === 0 ? { ...d, dice: withModifier(d.dice, caster.mod) } : d));
  if (hasInvocation(pc.build.choices, 'eldritch_spear') && a.targeting.kind === 'creature') a.targeting = { ...a.targeting, range: 60 };
  a.effects = [...(a.effects ?? []).filter((e) => !e.startsWith('beams:')), `beams:${beams}`, ...(hasInvocation(pc.build.choices, 'repelling_blast') ? ['mastery:push'] : []), ...(hasInvocation(pc.build.choices, 'binding_blast') ? ['bindingBlastSlow'] : [])];
  const first = a.damage?.[0];
  a.description = `${beams > 1 ? `${beams} beams, each` : 'Ranged spell attack'} ${a.attack ? `${caster.attack >= 0 ? '+' : ''}${caster.attack} to hit` : ''}${first ? `, ${first.dice} ${first.type}` : ''}. ${beams > 1 ? 'Split the beams among targets. ' : ''}${agonizing ? 'Agonizing Blast adds your Charisma modifier to each beam. ' : ''}At will.`.replace(/\s+/g, ' ');
}

function trueStrikeAction(pcRaw: PlayerCharacter, abilities: AbilityScores, pb: number, caster: Caster): ActionDef | undefined {
  const pc = migrateEquipment(pcRaw);
  const id = pc.equipped.mainHand ?? pc.equipped.ranged;
  const item = id ? getItem(id) : undefined;
  if (!item?.weapon) return undefined;
  const w = item.weapon;
  const shieldOn = pc.equipped.offHand !== undefined && fillsHand(getItem(pc.equipped.offHand));
  const twoHands = w.properties.includes('twoHanded') || (w.properties.includes('versatile') && !shieldOn);
  const base = weaponAction(item, 'attack', { abilities, pb, styles: fightingStyles(pc), twoHands, modOverride: caster.mod });
  const extra = trueStrikeBonusDice(caster.level);
  const damage = [...(base.damage ?? []), ...(extra ? [{ dice: extra, type: 'radiant' as const }] : [])];
  const fx = (base.effects ?? []).filter((e) => !e.startsWith('mastery:') && e !== 'lightAttack');
  return {
    ...base,
    id: 'spell_true_strike',
    name: 'True Strike',
    icon: 'spell',
    description: `${fmtMod(base.attack?.bonus ?? 0)} to hit, ${damage.map((d) => `${d.dice} ${d.type}`).join(' + ')}. One attack with ${item.name} using your spellcasting ability${extra ? `, plus ${extra} radiant` : ''}.`,
    damage,
    effects: ['spell', 'weaponAttack', 'trueStrike', ...fx],
  };
}

/** The quick slots (QUICK_SLOTS, in core/types): stacks of consumables that can be used in a fight (a stack is as many of one item as the hero carries). */

/** The item ids in the quick slots: the hero's own choice (kept to what it still carries), else its first four consumable stacks. */
export function quickSlotIds(pc: PlayerCharacter): string[] {
  const carried = (id: string): boolean => getItem(id)?.consumable !== undefined && pc.inventory.some((s) => s.itemId === id && s.quantity > 0);
  const chosen = pc.quick;
  if (chosen) return chosen.filter(carried).slice(0, QUICK_SLOTS);
  return pc.inventory.filter((s) => carried(s.itemId) && getItem(s.itemId)?.consumable?.effect !== 'rest').map((s) => s.itemId).slice(0, QUICK_SLOTS);
}

/** Put a consumable in a quick slot (0-3), or empty the slot with null. The other slots keep what they hold. */
export function setQuickSlot(pc: PlayerCharacter, slot: number, itemId: string | null): PlayerCharacter {
  if (slot < 0 || slot >= QUICK_SLOTS) throw new Error('No such quick slot');
  if (itemId !== null && !getItem(itemId)?.consumable) throw new Error('Only consumables go in a quick slot');
  if (itemId !== null && !pc.inventory.some((s) => s.itemId === itemId && s.quantity > 0)) throw new Error('You do not carry that');
  const next = clone(pc);
  const row: (string | null)[] = Array.from({ length: QUICK_SLOTS }, (_, i) => quickSlotIds(pc)[i] ?? null);
  row[slot] = itemId;
  next.quick = row.filter((id, i): id is string => id !== null && row.indexOf(id) === i);
  return next;
}

/** Resource-pool key of an item's spell charges (they refill on a long rest and persist between fights). */
export const itemChargeKey = (itemId: string, spellId: string): string => `charge:${itemId}:${spellId}`;
export const itemSpellActionId = (itemId: string, spellId: string): string => `itemspell_${itemId}_${spellId}`;

/** Spells granted by wands, staffs and other items: one action each, with charges that return on a long rest. */
function grantItemSpells(pc: PlayerCharacter, abilities: AbilityScores, actions: ActionDef[], resources: Record<string, ResourcePool>): void {
  const mod = Math.max(0, abilityMod(abilities.int), abilityMod(abilities.wis), abilityMod(abilities.cha));
  const pb = proficiencyForLevel(pc.level);
  const caster = { ...casterFor('cha', abilities, pc.level), mod, attack: pb + mod, dc: 8 + pb + mod };
  for (const ap of activePassives(pc)) {
    const p = ap.passive;
    if (p.type !== 'castSpell' || p.charges <= 0) continue;
    const spell = getSpell(p.spellId);
    const item = getItem(ap.itemId);
    if (!spell || !item) continue;
    const base = spellToAction(spell, caster);
    const key = itemChargeKey(ap.itemId, p.spellId);
    const action: ActionDef = { ...base, id: itemSpellActionId(ap.itemId, p.spellId), name: `${spell.name} (${item.name})`, uses: { resource: key, amount: 1 } };
    if (p.saveDc !== undefined && action.save) action.save = { ...action.save, dc: p.saveDc };
    if (p.attackBonus !== undefined && action.attack) action.attack = { bonus: p.attackBonus };
    action.description = `${base.description.replace(' Once per long rest.', '')} From ${item.name}: ${p.charges} charge${p.charges === 1 ? '' : 's'}, back after a long rest.`;
    // Wands read as "Fireball (wand)": the item's own name is long and the HUD shows the charges left.
    if (/^Wand of /.test(item.name)) action.name = `${spell.name} (wand)`;
    actions.push(action);
    // SRD wands (Magic Missiles, Fireballs, Lightning Bolts): each extra charge spent raises the spell one level. One action per extra, drawing on the same pool.
    for (let n = 1; n <= Math.min(p.extra ?? 0, p.charges - 1); n++) {
      actions.push({
        ...upcastAction(action, n),
        id: `${action.id}_x${n}`,
        name: `${action.name.replace(' (wand)', '')} +${n} (wand)`,
        uses: { resource: key, amount: 1 + n },
        description: `${action.description} Spends ${1 + n} charges: cast as a level ${spell.level + n} spell.`,
      });
    }
    const old = pc.resources[key];
    resources[key] = { name: `${item.name}: ${spell.name}`, current: old ? Math.min(old.current, p.charges) : p.charges, max: p.charges, refresh: 'longRest' };
  }
}

/** The hero's own spell numbers, for reading a scroll: a casting class, or training in Arcana (Intelligence, HOUSE RULE). The best of the two; undefined: neither. */
function scrollCaster(pc: PlayerCharacter, abilities: AbilityScores): { mod: number; attack: number; dc: number } | undefined {
  const mods = [classOf(pc.build).castingAbility, pc.build.skills.includes('arcana') ? ('int' as Ability) : undefined].filter((a): a is Ability => a !== undefined).map((a) => abilityMod(abilities[a]));
  if (mods.length === 0) return undefined;
  const mod = Math.max(...mods);
  const pb = proficiencyForLevel(pc.level);
  return { mod, attack: pb + mod, dc: 8 + pb + mod };
}

/** Resource-pool key of a summon item's use (once a floor, or its single use). Never refilled by a rest. */
export const summonUseKey = (itemId: string): string => `summon:${itemId}`;

/**
 * Summon items (the Elemental Gem, Bag of Tricks, Figurines, Horn of Valhalla): one action each, `summon:<spec>` for the combat engine. The
 * pool refills on taking the stairs ('floor') and is untouched by rests; a 'consumed' item is used up after the fight it was used in (see syncFromCreature).
 */
function grantItemSummons(pc: PlayerCharacter, actions: ActionDef[], resources: Record<string, ResourcePool>): void {
  for (const ap of activePassives(pc)) {
    const p = ap.passive;
    if (p.type !== 'summonItem') continue;
    const item = getItem(ap.itemId);
    const key = summonUseKey(ap.itemId);
    if (!item || !SUMMON_SPECS[p.spec] || resources[key]) continue;
    actions.push({
      id: `summon_${ap.itemId}`,
      name: item.name.replace(/ \(.*\)$/, ''),
      description: `${p.use === 'consumed' ? 'Once, then it is used up' : 'Once a floor'}: ${item.description.replace(/^Once[^:]*: /, '')} One summoning item a fight; three summoned allies at most.`,
      icon: 'special',
      cost: 'action',
      targeting: { kind: 'self' },
      uses: { resource: key, amount: 1 },
      effects: [`summon:${p.spec}`, 'summonItem'],
    });
    const old = pc.resources[key];
    resources[key] = { name: item.name, current: old ? Math.min(old.current, 1) : 1, max: 1, refresh: p.use === 'floor' ? 'floor' : 'longRest' };
  }
}

/** Extra walking speed from passives, in cells. */
function passiveSpeed(pc: PlayerCharacter): number {
  return creaturePassives(pc).reduce((n, p) => n + (p.type === 'speedBonus' ? p.cells : 0), 0);
}

/**
 * HOUSE RULE (ItemDef.sharesWithCompanion): the passives of the hero's running potions that also work on the companion, for the same
 * fights. Temporary hit points come once, with the drink, so they are left out here (the combat engine gives them when it is drunk in a fight).
 */
export function sharedPassivesOf(pc: PlayerCharacter): PassiveEffect[] {
  return (pc.timed ?? []).filter((t) => getItem(t.id)?.sharesWithCompanion === true).flatMap((t) => t.passives.filter((p) => p.type !== 'tempHp'));
}

/** The passives the combat engine reads as hidden resource flags (they are not shown to the player). */
function applyPassiveFlags(pc: PlayerCharacter, resources: Record<string, ResourcePool>): void {
  const ps = creaturePassives(pc);
  const pool = (name: string, current: number): ResourcePool => ({ name, current, max: 0, refresh: 'longRest' });
  const save = ps.reduce((n, p) => n + (p.type === 'saveBonus' ? p.amount : 0), 0);
  if (save !== 0) resources[PASSIVE_FLAGS.saveBonus] = pool('Save bonus', save);
  if (hasPassive(pc, 'initiativeAdvantage')) resources[PASSIVE_FLAGS.initAdv] = flagPool('initAdv');
  if (hasPassive(pc, 'critImmunity')) resources[PASSIVE_FLAGS.critImmunity] = flagPool('critImmunity');
  if (hasPassive(pc, 'displacement')) resources[PASSIVE_FLAGS.displacement] = flagPool('displacement');
  const regen = ps.reduce((n, p) => n + (p.type === 'regeneration' ? p.amount : 0), 0);
  if (regen > 0) resources[PASSIVE_FLAGS.regeneration] = pool('Regeneration', regen);
  if (hovers(pc)) {
    resources['_hover'] = flagPool('hover');
    for (const h of ['fall', 'lava'] as const) resources[PASSIVE_FLAGS.ignorePrefix + h] = flagPool('ignore_' + h);
  }
  // Winged Boots (HOUSE RULE): a few fights of flight between long rests; the first Take Off of a fight spends one.
  for (const p of ps) if (p.type === 'flight' && p.fights !== undefined) resources['_wings'] = { name: 'Winged Boots', current: pc.resources['_wings']?.current ?? FLIGHT.bootsFights, max: FLIGHT.bootsFights, refresh: 'longRest' };
  for (const p of ps) if (p.type === 'ignoreHazard') resources[PASSIVE_FLAGS.ignorePrefix + p.hazard] = flagPool('ignore_' + p.hazard);
  // Spell effects (see src/data/buffs.ts).
  if (hasPassive(pc, 'deathWard')) resources[PASSIVE_FLAGS.deathWard] = { name: 'Death Ward', current: 1, max: 0, refresh: 'longRest' };
  if (hasPassive(pc, 'attackAdvantage')) resources[PASSIVE_FLAGS.attackAdv] = flagPool('attackAdv');
  if (hasPassive(pc, 'unseen')) resources[PASSIVE_FLAGS.unseen] = flagPool('unseen');
  for (const p of ps) {
    if (p.type === 'mirrorImage') resources[PASSIVE_FLAGS.mirror] = { name: 'Mirror Image', current: pc.resources[PASSIVE_FLAGS.mirror]?.current ?? p.images, max: 0, refresh: 'longRest' };
    if (p.type === 'polymorph') {
      resources[PASSIVE_FLAGS.polymorph] = { name: p.monsterId, current: 1, max: 0, refresh: 'longRest' };
      if (p.keepMind) resources[PASSIVE_FLAGS.formMind] = flagPool('formMind');
    }
  }
  if (hasPassive(pc, 'extraAttack')) resources[PASSIVE_FLAGS.hasteAttack] = flagPool('hasteAttack');
  if (hasPassive(pc, 'sizeUp')) resources[PASSIVE_FLAGS.enlarged] = flagPool('enlarged');
  for (const p of ps) {
    if (p.type === 'saveAdvantage') resources[PASSIVE_FLAGS.saveAdvPrefix + p.ability] = flagPool('saveAdv_' + p.ability);
    if (p.type === 'bonusWeaponDice') resources[PASSIVE_FLAGS.bonusDice] = { name: p.dice, current: 1, max: 0, refresh: 'longRest' };
    if (p.type === 'retaliate') resources[PASSIVE_FLAGS.retaliate] = { name: `${p.dice}:${p.damageType}`, current: 1, max: 0, refresh: 'longRest' };
  }
  if (hasPassive(pc, 'freedom')) resources[PASSIVE_FLAGS.freedom] = flagPool('freedom');
  if (hasPassive(pc, 'bless')) resources[PASSIVE_FLAGS.blessed] = flagPool('blessed');
  if (hasPassive(pc, 'attackersDisadvantage')) resources[PASSIVE_FLAGS.blur] = flagPool('blur');
  for (const p of ps) if (p.type === 'wardVersus') for (const t of p.versus) resources[PASSIVE_FLAGS.wardPrefix + t] = flagPool('ward_' + t);
  // Shields with effects of their own.
  const rangedAc = ps.reduce((n, p) => n + (p.type === 'rangedAcBonus' ? p.amount : 0), 0);
  if (rangedAc !== 0) resources[PASSIVE_FLAGS.rangedAc] = pool('Ranged AC', rangedAc);
  for (const p of ps) {
    if (p.type === 'interceptRanged') {
      resources[PASSIVE_FLAGS.intercept] = pool('Intercept', p.cells);
      if (!p.reaction) resources[PASSIVE_FLAGS.interceptFree] = flagPool('interceptFree');
      if (p.weaponOnly) resources[PASSIVE_FLAGS.interceptWeaponOnly] = flagPool('interceptWeaponOnly');
    }
    if (p.type === 'rangedWeaponResistance') resources[PASSIVE_FLAGS.rangedResist] = flagPool('rangedResist');
    if (p.type === 'magicResistance') resources[PASSIVE_FLAGS.magicResistance] = flagPool('magicResistance');
    if (p.type === 'spellWard') {
      resources[PASSIVE_FLAGS.spellWard] = flagPool('spellWard');
      resources[PASSIVE_FLAGS.magicResistance] = flagPool('magicResistance');
    }
  }
  // Magic weapons with a trick of their own (Holy Avenger, Luck Blade, Defender, Dagger of Venom, Nine Lives Stealer). The weapon-only ones
  // also work from the off hand; the charged ones keep what is left from the character sheet.
  const charged = (key: string, name: string, max: number): ResourcePool => {
    const old = pc.resources[key];
    return { name, current: old ? Math.min(old.current, max) : max, max, refresh: 'longRest' };
  };
  for (const { passive: p } of activePassives(pc)) {
    if (p.type === 'holyAura') resources[PASSIVE_FLAGS.holyAura] = flagPool('holyAura');
    else if (p.type === 'bladeLuck') resources[PASSIVE_FLAGS.bladeLuck] = charged(PASSIVE_FLAGS.bladeLuck, 'Luck Blade reroll', 1);
    else if (p.type === 'evasion') resources[PASSIVE_FLAGS.evasion] = charged(PASSIVE_FLAGS.evasion, 'Evasion charges', p.charges);
    else if (p.type === 'venom') resources[PASSIVE_FLAGS.venom] = charged(PASSIVE_FLAGS.venom, 'Venom coat', 1);
    else if (p.type === 'lifeStealing') resources[PASSIVE_FLAGS.nineLives] = charged(PASSIVE_FLAGS.nineLives, 'Nine Lives charges', p.charges);
    else if (p.type === 'defender') resources[PASSIVE_FLAGS.defender] = { name: 'Defender', current: p.amount, max: 0, refresh: 'longRest' };
  }
}

/**
 * Paladin class actions, from the pools and flags the class declares: Lay on Hands (self, and an adjacent ally), the Channel
 * Divinity options (Sacred Weapon, Turn the Unholy, Abjure Foes), Holy Nimbus. Also turns the Aura of Protection flag into its bonus
 * (Charisma modifier, at least +1). combat.ts plays the effects (`layOnHands`, `sacredWeapon:N`, `abjureFoes:N`, `holyNimbus:N`).
 */
function addPaladinActions(pc: PlayerCharacter, abilities: AbilityScores, resources: Record<string, ResourcePool>, actions: ActionDef[]): void {
  const cha = Math.max(1, abilityMod(abilities.cha));
  if (resources['_auraProtection']) resources['_auraProtection'] = { name: 'Aura of Protection', current: cha, max: 0, refresh: 'longRest' };
  if (resources['layOnHands']) {
    const restoring = classOf(pc.build).flagsAt(pc.level).includes('restoringTouch');
    const extra = restoring ? ' 5 points also end Blinded, Charmed, Frightened, Paralyzed, Stunned or Poisoned.' : ' 5 points also cure Poisoned.';
    actions.push({
      id: 'lay_on_hands',
      name: 'Lay on Hands',
      description: `Bonus action: heal yourself from the pool, up to what you are missing.${extra}`,
      icon: 'heal',
      cost: 'bonus',
      targeting: { kind: 'self' },
      effects: ['layOnHands'],
    });
    actions.push({
      id: 'lay_on_hands_ally',
      name: 'Lay on Hands (ally)',
      description: 'Bonus action: heal an adjacent ally from the pool.',
      icon: 'heal',
      cost: 'bonus',
      targeting: { kind: 'creature', melee: true, range: 1, friendly: true },
      effects: ['layOnHands'],
      menu: 'more',
    });
  }
  if (resources['channelDivinity']) {
    actions.push({
      id: 'sacred_weapon',
      name: 'Sacred Weapon',
      description: `Channel Divinity: +${cha} to your melee attack rolls for this fight.`,
      icon: 'surge',
      cost: 'free',
      targeting: { kind: 'self' },
      uses: { resource: 'channelDivinity', amount: 1 },
      effects: [`sacredWeapon:${cha}`],
    });
    // HOUSE RULE (Turn the Unholy, the Devotion Paladin): the classic turning, as Frightened for a minute.
    const turn = casterFor('cha', abilities, pc.level);
    actions.push({
      id: 'turn_the_unholy',
      name: 'Turn the Unholy',
      description: `Channel Divinity, action: undead and fiends within 30 ft make a Wisdom save (DC ${turn.dc}) or are Frightened for a minute.`,
      icon: 'surge',
      cost: 'action',
      targeting: { kind: 'self' },
      save: { ability: 'wis', dc: turn.dc, halfOnSave: false },
      uses: { resource: 'channelDivinity', amount: 1 },
      effects: ['turnUnholy', 'magic'],
      menu: 'more',
    });
    if (pc.level >= 9) {
      const caster = casterFor('cha', abilities, pc.level);
      actions.push({
        id: 'abjure_foes',
        name: 'Abjure Foes',
        description: `Channel Divinity, action: up to ${cha} foes within 60 ft make a Wisdom save (DC ${caster.dc}) or are Frightened and slowed.`,
        icon: 'surge',
        cost: 'action',
        targeting: { kind: 'self' },
        save: { ability: 'wis', dc: caster.dc, halfOnSave: false },
        uses: { resource: 'channelDivinity', amount: 1 },
        effects: [`abjureFoes:${cha}`, 'magic'],
        menu: 'more',
      });
    }
  }
  if (resources['holyNimbus']) {
    const dmg = cha + proficiencyForLevel(pc.level);
    actions.push({
      id: 'holy_nimbus',
      name: 'Holy Nimbus',
      description: `Bonus action: for this fight, enemies starting a turn within 30 ft take ${dmg} radiant damage.`,
      icon: 'surge',
      cost: 'bonus',
      targeting: { kind: 'self' },
      uses: { resource: 'holyNimbus', amount: 1 },
      effects: [`holyNimbus:${dmg}`],
    });
  }
}

export function toCreature(pc: PlayerCharacter, pos: { x: number; y: number }): Creature {
  const cls = classOf(pc.build);
  const sp = speciesOf(pc.build);
  const abilities = effectiveAbilities(pc);
  const pb = proficiencyForLevel(pc.level);
  const actions: ActionDef[] = [...weaponActions(pc, abilities, pb)];

  const resources: Record<string, ResourcePool> = clone(pc.resources);
  for (const f of [...sp.flags, ...cls.flagsAt(pc.level), ...featFlags(buildOriginFeat(pc.build)?.id), ...featFlagsOf(pc.build), ...warlockChoiceFlags(pc.build.choices), ...blessingFlags(pc)]) resources['_' + f] = flagPool(f);
  // Asclepius's pool goes with his blessing (an older save may hold one from a class feature that is gone).
  if (!hasBlessing(pc, 'asclepius')) delete resources[RESCUE_POOL];
  else resources[RESCUE_POOL] ??= rescuePool();
  // Ironclad: in heavy armor, weapon damage taken drops by the proficiency bonus (the flag's value).
  if (hasFeat(pc.build, 'ironclad') && (pc.equipped.armor ? getItem(pc.equipped.armor)?.armor?.category : undefined) === 'heavy') resources['_ironclad'] = { name: 'Ironclad', current: pb, max: 0, refresh: 'longRest' };
  // Bulwark: the shove after a melee hit needs a shield on the arm (the Dexterity save half works without one).
  if (hasFeat(pc.build, 'bulwark') && (pc.equipped.offHand ? getItem(pc.equipped.offHand)?.kind : undefined) === 'shield') resources['_bulwark'] = flagPool('bulwark');
  // Guarded Mind: a hero whose pool was never stored (a build set up outside the level-up) still gets its use.
  for (const [key, pool] of Object.entries(featPools(pc.build))) if (!resources[key]) resources[key] = { ...pool };
  if (pc.build.choices['epicBoon'] === 'combatProwess') resources['_combatProwess'] = flagPool('combatProwess');
  // Extra Attack: attacks per Attack action, and how many of each thrown weapon are carried (one throw per weapon per attack).
  // Thirsting Blade (SRD invocation, level 5, needs Pact of the Blade): two attacks with the Attack action.
  const thirsting = pc.level >= 5 && hasInvocation(pc.build.choices, 'thirsting_blade') && hasInvocation(pc.build.choices, PACT_BLADE);
  const attacks = Math.max(cls.attacksAt?.(pc.level) ?? 1, thirsting ? 2 : 1);
  // Lifedrinker spends a Hit Point Die in a fight (the pool is written back by syncFromCreature).
  if (pc.build.choices['subclass'] === 'bound_blade' && hasInvocation(pc.build.choices, 'lifedrinker') && pc.level >= 9) resources['_hitDice'] = { name: 'Hit Point Dice', current: pc.hitDiceLeft, max: 0, refresh: 'longRest' };
  if (attacks > 1) resources['_attacks'] = { name: 'Attacks', current: attacks, max: 0, refresh: 'longRest' };
  for (const stack of pc.inventory) {
    const item = getItem(stack.itemId);
    // HOUSE RULE (Arrow of Slaying): the pack's arrows are a pool the engine spends (syncFromCreature takes it back out of the pack).
    if (item?.slayingArrow && stack.quantity > 0) resources[`item:${item.id}`] = { name: item.name, current: stack.quantity, max: stack.quantity, refresh: 'longRest' };
    if (item?.weapon?.properties.includes('thrown') && stack.quantity > 0) {
      resources[`_carry_${item.id}`] = { name: item.name, current: stack.quantity, max: 0, refresh: 'longRest' };
    }
  }

  if (resources['secondWind']) {
    actions.push({
      id: 'second_wind',
      name: 'Second Wind',
      description: `Bonus action: regain 1d10 + ${pc.level} hit points${cls.flagsAt(pc.level).includes('tacticalShift') ? ', then move up to half your speed without provoking opportunity attacks' : ''}.`,
      icon: 'heal',
      cost: 'bonus',
      targeting: { kind: 'self' },
      heal: `1d10+${pc.level}`,
      uses: { resource: 'secondWind', amount: 1 },
      effects: ['secondWind'],
    });
  }
  // Brand (Bound Blade Warlock, HOUSE RULE): a bonus action marks a foe within 30 ft until the fight ends (src/data/boundBlade.ts; combat.ts plays `brand`).
  if (resources[BRAND_POOL]) {
    actions.push({
      id: 'brand',
      name: 'Brand',
      description: `HOUSE RULE. Bonus action: mark a creature within 30 ft until the fight ends. Your weapon hits against it add +${pb * BLADE_TUNING.damageFactor} damage, you score a critical hit on a ${BLADE_TUNING.critFrom}-20, and when it dies you regain ${pc.level + Math.max(0, abilityMod(abilities.cha))} hit points.`,
      icon: 'spell',
      cost: 'bonus',
      targeting: { kind: 'creature', melee: false, range: 6 },
      uses: { resource: BRAND_POOL, amount: 1 },
      effects: ['brand'],
    });
  }
  // Tireless (Ranger 10): a Magic action for temporary hit points. Nature's Veil (Ranger 14): a bonus action to turn Invisible.
  if (resources['tireless']) {
    const dice = `1d8+${Math.max(1, abilityMod(abilities.wis))}`;
    actions.push({
      id: 'tireless',
      name: 'Tireless',
      description: `Action: gain ${dice} temporary hit points.`,
      icon: 'heal',
      cost: 'action',
      targeting: { kind: 'self' },
      uses: { resource: 'tireless', amount: 1 },
      effects: ['falseLife', `tempHp:${dice}`],
    });
  }
  if (resources['natureVeil']) {
    actions.push({
      id: 'nature_veil',
      name: "Nature's Veil",
      description: 'Bonus action: turn Invisible until the end of your next turn. Your attacks have advantage, attacks against you have disadvantage.',
      icon: 'spell',
      cost: 'bonus',
      targeting: { kind: 'self' },
      uses: { resource: 'natureVeil', amount: 1 },
      effects: ['natureVeil'],
    });
  }
  if (resources['actionSurge']) {
    actions.push({
      id: 'action_surge',
      name: 'Action Surge',
      description: 'Take one additional action this turn (a full new Attack action, with all its attacks). Usable once per turn, after you have used your action.',
      icon: 'surge',
      cost: 'free',
      targeting: { kind: 'self' },
      uses: { resource: 'actionSurge', amount: 1 },
      effects: ['actionSurge'],
    });
    // Wizard Knight, Surge Step: a free teleport usable once right after Action Surge, before the extra action.
    if (cls.flagsAt(pc.level).includes('surgeStep')) {
      actions.push({
        id: 'surge_step',
        name: 'Surge Step',
        description: 'Free, right after Action Surge: teleport up to 30 ft to an open space you can see, then take the extra action.',
        icon: 'surge',
        cost: 'free',
        targeting: { kind: 'point', range: 6, area: { shape: 'sphere', size: 0 } },
        effects: ['surgeStep'],
      });
    }
  }
  if (pc.build.classId !== 'cleric') addPaladinActions(pc, abilities, resources, actions);
  actions.push(...standardActions());
  const quick = quickSlotIds(pc);
  for (const stack of pc.inventory) {
    const item = getItem(stack.itemId);
    if (!item?.consumable || stack.quantity <= 0 || !quick.includes(item.id)) continue;
    const key = `item:${item.id}`;
    resources[key] = { name: item.name, current: stack.quantity, max: stack.quantity, refresh: 'longRest' };
    if (item.consumable.effect === 'rest') continue; // Bottled Rest: between fights only
    if (item.consumable.effect === 'scroll') {
      const spell = getSpell(item.consumable.spellId);
      if (!spell) continue;
      const own = scrollCaster(pc, abilities);
      const dc = Math.max(item.consumable.dc, own?.dc ?? 0);
      const bonus = Math.max(item.consumable.attack, own?.attack ?? 0);
      const base = spellToAction(spell, { ...casterFor('int', abilities, pc.level), mod: own?.mod ?? 0, attack: bonus, dc });
      actions.push({ ...base, id: itemSpellActionId(item.id, spell.id), name: item.name, uses: { resource: key, amount: 1 }, description: `${base.description.replace(' Once per long rest.', '')} The scroll is used up.` });
      continue;
    }
    const dust = item.consumable.effect === 'timed' ? item.consumable.passives.find((p) => p.type === 'revealInvisible') : undefined;
    if (dust && dust.type === 'revealInvisible') {
      // Dust of Appearance: thrown at a point within 20 ft, a 10-ft cloud (combat.ts plays `dustReveal`).
      actions.push({
        id: `use_${item.id}`,
        name: item.name,
        description: `Throw at a spot within 20 ft: invisible creatures within 10 ft of it become visible and cannot hide or turn invisible for ${dust.rounds} rounds.`,
        icon: 'potion',
        cost: 'action',
        targeting: { kind: 'point', range: 4, area: { shape: 'sphere', size: 2 } },
        uses: { resource: key, amount: 1 },
        effects: [`dustReveal:${dust.rounds}`],
      });
      continue;
    }
    if (item.consumable.effect === 'timed') {
      const lines = item.consumable.passives.map(describePassive).filter((t): t is string => t !== null);
      actions.push({
        id: `use_${item.id}`,
        name: item.name,
        description: `Bonus action: use for ${item.consumable.fights === 1 ? 'this fight' : `${item.consumable.fights} fights`}${item.consumable.hover ? ' (narrow flight)' : ''}${lines.length ? `: ${lines.join('; ')}` : ''}.`,
        icon: 'potion',
        cost: 'bonus',
        targeting: { kind: 'self' },
        uses: { resource: key, amount: 1 },
        effects: [`timedUse:${item.id}`],
      });
      continue;
    }
    actions.push({
      id: `drink_${item.id}`,
      name: item.name,
      description: `Bonus action: drink to regain ${item.consumable.dice} hit points.`,
      icon: 'potion',
      cost: 'bonus',
      targeting: { kind: 'self' },
      heal: item.consumable.dice,
      uses: { resource: key, amount: 1 },
    });
  }

  // Spells from the origin feat (Magic Initiate): cantrips at will, the level 1 spell once per long rest.
  const known = knownSpells(pc.build);
  if (known.length > 0) {
    const ability = MI_ABILITIES.includes(pc.build.choices['mi_ability'] as Ability) ? (pc.build.choices['mi_ability'] as Ability) : 'int';
    const caster = casterFor(ability, abilities, pc.level);
    const armored = pc.equipped.armor !== undefined;
    for (const spell of known) {
      let action: ActionDef | undefined;
      if (spell.id === 'true_strike') action = trueStrikeAction(pc, abilities, pb, caster);
      else if (spell.id === 'mage_armor' && armored) action = undefined;
      else action = spellToAction(spell, caster);
      if (!action) continue;
      actions.push(action);
      if (action.uses && !resources[action.uses.resource]) {
        resources[action.uses.resource] = { name: spell.name, current: 1, max: 1, refresh: 'longRest' };
      }
    }
  }

  // Fixed prepared spells of the class (no picking): cast with the class's casting ability, level 1+ ones with spell slots.
  // On the action bar when the class says `bar`, otherwise under "More".
  if (cls.castingAbility) {
    const base = casterFor(cls.castingAbility, abilities, pc.level);
    // Rod of the Pact Keeper: +N to spell attack rolls and save DCs.
    const rod = activePassives(pc).reduce((n, ap) => n + (ap.passive.type === 'spellBonus' ? ap.passive.amount : 0), 0);
    // Staff of Power, Wand of the War Mage: +N to spell attack rolls only.
    const atk = activePassives(pc).reduce((n, ap) => n + (ap.passive.type === 'spellAttackBonus' ? ap.passive.amount : 0), 0);
    const caster = rod || atk ? { ...base, attack: base.attack + rod + atk, dc: base.dc + rod } : base;
    const barGroups = new Map<string, PreparedSpell>();
    for (const prep of preparedAt(cls, pc.level)) {
      const spell = getSpell(prep.spellId);
      if (!spell || !IMPLEMENTED_SPELL_IDS.has(spell.id) || OUT_OF_COMBAT_ONLY_SPELLS.has(spell.id) || actions.some((x) => x.id === spellActionId(spell.id))) continue;
      if (spell.id === 'mage_armor' && pc.equipped.armor !== undefined) continue;
      const action = spell.id === 'true_strike' ? trueStrikeAction(pc, abilities, pb, caster) : spellToAction(spell, caster, true);
      if (!action) continue;
      if (spell.id === 'eldritch_blast') eldritchBlastAction(action, pc, caster);
      // Mystic Arcanum: no slot; one use per long rest from the class's pool.
      if (prep.arcanum) {
        delete action.slot;
        action.uses = { resource: prep.arcanum, amount: 1 };
        action.description = action.description.replace(' Uses a spell slot.', ' Mystic Arcanum: once per long rest, no spell slot.');
      }
      if (!prep.bar) action.menu = 'more';
      actions.push(action);
      barGroups.set(action.id, prep);
    }
    // A bar group keeps its highest-level spells on the bar; the lower ones move to "More".
    const groups = new Map<string, { id: string; level: number }[]>();
    for (const [id, prep] of barGroups) {
      if (!prep.barGroup) continue;
      const list = groups.get(prep.barGroup.id) ?? [];
      list.push({ id, level: getSpell(prep.spellId)?.level ?? 0 });
      groups.set(prep.barGroup.id, list);
    }
    for (const [gid, list] of groups) {
      const keep = [...barGroups.values()].find((p) => p.barGroup?.id === gid)?.barGroup?.keep ?? 2;
      list.sort((a, b) => b.level - a.level);
      for (const x of list.slice(keep)) {
        const act = actions.find((a) => a.id === x.id);
        if (act) act.menu = 'more';
      }
    }
  }

  // Species cantrip (Tiefling Fiendish Legacy), cast with Charisma; skipped if Magic Initiate already gave it.
  const legacyCantrip = speciesCantrip(sp, pc.build.choices);
  const legacySpell = legacyCantrip && !known.some((k) => k.id === legacyCantrip) ? getSpell(legacyCantrip) : undefined;
  if (legacySpell) actions.push(spellToAction(legacySpell, casterFor('cha', abilities, pc.level)));
  addClericActions(pc, abilities, cls.flagsAt(pc.level), resources, actions);
  // Brigid's blessing on a cantrip with a saving throw (one that rolls to hit takes the fire as it lands, combat.ts).
  if (hasBlessing(pc, 'brigid')) {
    for (const x of actions) if (isSpellAction(x) && x.save && !x.attack && x.damage?.length && !x.uses && !x.slot && x.cost === 'action') x.damage = [...x.damage, { dice: brigidDice(pc.level), type: 'fire' }];
  }
  // Wizard Knight, Battle Magic (7): a cantrip stands in for one attack of the Attack action. Greater Battle Magic (18): a level 1 or 2
  // spell stands in for two. The combat engine reads these tags (combat.ts, `poolWeight`).
  const flagsNow = cls.flagsAt(pc.level);
  if (flagsNow.includes('battleMagic')) {
    for (const a of actions) {
      if (!a.id.startsWith('spell_') || !isSpellAction(a) || a.cost !== 'action') continue;
      if (a.uses === undefined && a.slot === undefined) {
        a.effects = [...(a.effects ?? []), 'battleMagic'];
        a.description += ' Can replace one attack of the Attack action.';
      } else if (flagsNow.includes('greaterBattleMagic') && a.slot !== undefined && a.slot.level <= 2) {
        a.effects = [...(a.effects ?? []), 'battleMagic2'];
        a.description += ' Can replace two attacks of the Attack action.';
      }
    }
  }
  // Orc Adrenaline Rush: a bonus-action Dash (the dash-by-clicking flow picks it up) that also grants temporary hit points.
  if (resources[ADRENALINE_KEY]) {
    actions.push({
      id: 'adrenaline_rush',
      name: 'Adrenaline Rush',
      description: `Bonus action: Dash and gain ${pb} temp HP.`,
      icon: 'dash',
      cost: 'bonus',
      targeting: { kind: 'self' },
      uses: { resource: ADRENALINE_KEY, amount: 1 },
      effects: ['dash', `adrenaline:${pb}`],
    });
  }
  // Whiskerfolk Pounce: a bonus action that adds 20 ft of movement this turn.
  if (resources[POUNCE_KEY]) {
    actions.push({
      id: 'pounce',
      name: 'Pounce',
      description: 'Bonus action: move 20 ft further this turn.',
      icon: 'dash',
      cost: 'bonus',
      targeting: { kind: 'self' },
      uses: { resource: POUNCE_KEY, amount: 1 },
      effects: [`pounce:${POUNCE_CELLS}`],
    });
  }
  // Dragonborn Breath Weapon: replaces one attack of the Attack action (combat.ts treats its id as an attack of the pool).
  if (resources[BREATH_KEY]) {
    const type = DRACONIC_ANCESTRY[speciesChoice(sp, pc.build.choices, ANCESTRY_KEY) ?? 'red'] ?? 'fire';
    const dc = 8 + abilityMod(abilities.con) + pb;
    const dice = `${pc.level >= 17 ? 4 : pc.level >= 11 ? 3 : pc.level >= 5 ? 2 : 1}d10`;
    actions.push({
      id: 'breath_weapon',
      name: 'Breath Weapon',
      description: `15-ft cone. DEX save DC ${dc}: ${dice} ${type}, half on a success. Replaces one attack.`,
      icon: 'breath',
      cost: 'action',
      targeting: { kind: 'point', range: 0, area: { shape: 'cone', size: 3 } },
      save: { ability: 'dex', dc, halfOnSave: true },
      damage: [{ dice, type }],
      uses: { resource: BREATH_KEY, amount: 1 },
      effects: ['breathWeapon'],
    });
  }

  // Runed weapons: one pool of charges per weapon in hand; full on entering a floor, 1d4 back on a long rest (see longRest).
  for (const a of actions) {
    const r = a.effects?.find((e) => e.startsWith('rune:'))?.split(':');
    const pool = r?.[5];
    if (!r || !pool || pool === '-' || resources[pool]) continue;
    const old = pc.resources[pool];
    resources[pool] = { name: `Rune: ${getSpell(r[1] as string)?.name ?? r[1]}`, current: old ? Math.min(old.current, Number(r[6])) : Number(r[6]), max: Number(r[6]), refresh: 'floor' };
  }
  // Runed armor: one pool of charges (4 a floor, 1d4 back on a long rest) and a marker the combat engine reads as the fight starts.
  for (const { itemId, passive: p } of activePassives(pc)) {
    if (p.type !== 'runedArmor') continue;
    const pool = runeArmorPoolKey(itemId);
    const old = pc.resources[pool];
    resources[pool] = { name: `Runed armor: ${getSpell(p.spellId)?.name ?? p.spellId}`, current: old ? Math.min(old.current, p.charges) : p.charges, max: p.charges, refresh: 'floor' };
    resources[PASSIVE_FLAGS.armorRune] = { name: `${p.buff}:${pool}:${p.level}`, current: 1, max: 0, refresh: 'longRest' };
  }
  grantItemSpells(pc, abilities, actions, resources);
  grantItemSummons(pc, actions, resources);
  applyPassiveFlags(pc, resources);
  // Automatic riders (Divine Smite, Hunter's Mark) with the hero's policy for each; the combat engine plays them.
  const riders = heroRiders(pc);
  const armor = pc.equipped.armor ? getItem(pc.equipped.armor)?.armor : undefined;
  const tooWeak = armor?.strRequirement !== undefined && abilities.str < armor.strRequirement;
  return {
    id: 'player',
    defId: cls.id,
    name: pc.build.name,
    faction: 'player',
    pos: { x: pos.x, y: pos.y },
    size: speciesSize(sp, pc.build.choices),
    level: pc.level,
    abilities,
    proficiencyBonus: pb,
    saveProficiencies: [...new Set([...cls.saves, ...featSaves(pc.build)])],
    ac: computeAc(pc),
    maxHp: pc.maxHp + passiveMaxHp(pc) + itemConHp(pc),
    // Full health stays full when an item raises the maximum.
    hp: pc.hp >= pc.maxHp ? pc.maxHp + passiveMaxHp(pc) + itemConHp(pc) : pc.hp,
    // Temporary hit points from False Life cast between fights last until the next long rest.
    // Fiendish Vigor (Warlock invocation): False Life at will, so every fight starts with the maximum temporary hit points.
    tempHp: Math.max(pc.resources['_tempHp']?.current ?? 0, hasInvocation(pc.build.choices, 'fiendish_vigor') ? FIENDISH_VIGOR_TEMP : 0),
    // Armor without enough Strength costs 10 ft of speed (SRD 5.2).
    // Roving (Ranger 6): +10 ft while not in heavy armor.
    speed: Math.max(0, sp.speed - (tooWeak ? 2 : 0) + passiveSpeed(pc) + (cls.flagsAt(pc.level).includes('roving') && armor?.category !== 'heavy' ? 2 : 0)) * creaturePassives(pc).reduce((n, p) => (p.type === 'speedMultiplier' ? n * p.factor : n), 1),
    resistances: [...new Set([...speciesResistances(sp, pc.build.choices), ...(fiendResistance(pc.build.choices, pc.level) as DamageType[]), ...creaturePassives(pc).flatMap((p) => (p.type === 'resistance' ? [p.damageType] : []))])],
    vulnerabilities: [],
    immunities: creaturePassives(pc).flatMap((p) => (p.type === 'immunity' ? [p.damageType] : [])),
    conditionImmunities: creaturePassives(pc).flatMap((p) => (p.type === 'conditionImmunity' ? [p.condition] : [])),
    conditions: [],
    traits: [],
    actions,
    resources,
    ...(riders.length > 0 ? { riders } : {}),
    ...(sharedPassivesOf(pc).length > 0 ? { sharedPassives: sharedPassivesOf(pc) } : {}),
    visual: { ...sp.info.visual },
    dead: false,
  };
}

/** A new PlayerCharacter with hit points, resources and consumed items copied back from the creature. */
export function syncFromCreature(pc: PlayerCharacter, creature: Creature): PlayerCharacter {
  const next = clone(pc);
  next.hp = Math.max(0, Math.min(next.maxHp, creature.hp));
  const hd = creature.resources['_hitDice'];
  if (hd) next.hitDiceLeft = Math.max(0, Math.min(next.level, hd.current));
  for (const [key, pool] of Object.entries(next.resources)) {
    const c = creature.resources[key];
    if (c) pool.current = Math.max(0, Math.min(pool.max, c.current));
  }
  // Hidden state that outlives a fight until the next long rest (max 0, so a long rest clears it): False Life's temporary HP and Mage Armor.
  const temp = Math.max(0, creature.tempHp);
  if (temp > 0 || next.resources['_tempHp']) next.resources['_tempHp'] = { name: 'Temporary HP', current: temp, max: 0, refresh: 'longRest' };
  if ((creature.resources['_mageArmor']?.current ?? 0) > 0) next.resources['_mageArmor'] = { name: 'Mage Armor', current: 1, max: 0, refresh: 'longRest' };
  let withTimed = next;
  for (const [key, pool] of Object.entries(creature.resources)) {
    if (!key.startsWith('item:')) continue;
    const id = key.slice('item:'.length);
    const stack = next.inventory.find((s) => s.itemId === id);
    const def = getItem(id);
    // A timed consumable used in the fight starts its effect (this fight counts, so it is ticked below).
    if (stack && def?.consumable?.effect === 'timed' && pool.current < stack.quantity && !def.consumable.passives.some((p) => p.type === 'revealInvisible')) {
      withTimed = addTimedEffect(withTimed, { id: def.id, name: def.name, passives: def.consumable.passives, fightsLeft: def.consumable.fights, ...(def.consumable.hover ? { hover: true } : {}) });
    }
    if (stack) stack.quantity = Math.max(0, pool.current);
  }
  if (withTimed !== next) next.timed = withTimed.timed;
  next.inventory = next.inventory.filter((s) => s.quantity > 0);
  // Summon items: a floor item keeps its use until the next floor; a consumed one is used up (one of the stack) after the fight it was used in.
  for (const [key, pool] of Object.entries(creature.resources)) {
    if (!key.startsWith('summon:')) continue;
    const id = key.slice('summon:'.length);
    const consumed = getItem(id)?.passives?.some((p) => p.type === 'summonItem' && p.use === 'consumed') === true;
    const stack = next.inventory.find((x) => x.itemId === id);
    if (consumed && pool.current <= 0 && stack) {
      stack.quantity -= 1;
      next.inventory = next.inventory.filter((x) => x.quantity > 0);
      if (stack.quantity > 0) next.resources[key] = { ...pool, current: pool.max };
      else delete next.resources[key];
    } else next.resources[key] = { ...pool, current: Math.max(0, Math.min(pool.max, pool.current)) };
  }
  // Item spell charges outlive the fight until the next long rest.
  for (const [key, pool] of Object.entries(creature.resources)) if (key.startsWith('charge:') || key.startsWith('rune_')) next.resources[key] = { ...pool, current: Math.max(0, Math.min(pool.max, pool.current)) };
  // One-use effects that were used up in the fight end now (Death Ward's save, a Polymorph whose form was beaten down),
  // and Mirror Image keeps only the duplicates that are left.
  const spent = (type: string): boolean => creature.resources[PASSIVE_FLAGS.spentPrefix + type] !== undefined;
  if (next.timed) next.timed = next.timed.filter((t) => !t.passives.some((p) => spent(p.type)));
  // Winged Boots: the fights of flight left until the next long rest (HOUSE RULE, src/rules/flight.ts).
  const wings = creature.resources['_wings'];
  if (wings) next.resources['_wings'] = { ...wings };
  const images = creature.resources[PASSIVE_FLAGS.mirror];
  if (images && images.current > 0) next.resources[PASSIVE_FLAGS.mirror] = { ...images };
  else delete next.resources[PASSIVE_FLAGS.mirror];
  if (images && images.current <= 0 && next.timed) next.timed = next.timed.filter((t) => !t.passives.some((p) => p.type === 'mirrorImage'));
  // HOUSE RULE (Shapechange, concentration up to an hour = 3 fights): a form still worn at the end of the fight stays for the next ones; one that
  // ended (its temporary hit points gone, its concentration broken) is over.
  const worn = creature.resources[PASSIVE_FLAGS.polymorph];
  const formSpec = creature.resources[PASSIVE_FLAGS.formMind] && worn ? formSpecOf(worn.name) : undefined;
  if (next.timed) next.timed = next.timed.filter((t) => !FORM_SPELL_IDS.has(t.id) || (formSpec !== undefined && t.id === formSpec.id));
  if (formSpec && creature.tempHp > 0 && !(next.timed ?? []).some((t) => t.id === formSpec.id)) {
    next.timed = [...(next.timed ?? []), { id: formSpec.id, name: getBuff(formSpec.id)?.name ?? formSpec.id, passives: getBuff(formSpec.id)?.passives ?? [], fightsLeft: getBuff(formSpec.id)?.fights ?? 3 }];
  }
  // A fight has been fought: timed effects run down.
  return tickTimedEffects(next);
}

// -------------------------------------------------------------------- levelling

/** An ASI option that would still raise something (every named score below 20). */
function asiUseful(abilities: AbilityScores, id: string): boolean {
  return id.split(',').every((part) => {
    const m = /^(str|dex|con|int|wis|cha)\+(\d)$/.exec(part);
    return !!m && abilities[m[1] as Ability] < 20;
  });
}

/** The weapon mastery a new mastery slot offers: base weapons with a mastery property not yet known, carried ones first. */
function masterySlot(pc: PlayerCharacter, toLevel: number): ChoiceSlot {
  const known = masteredKinds(pc);
  const carried = new Set(pc.inventory.map((s) => getItem(s.itemId)?.baseId ?? s.itemId));
  const options = [...itemCatalog()]
    .filter((i) => i.kind === 'weapon' && i.weapon?.mastery && i.baseId === undefined && !i.magicBonus && !known.includes(i.id))
    .sort((a, b) => Number(carried.has(b.id)) - Number(carried.has(a.id)) || a.name.localeCompare(b.name))
    .map((i) => ({ id: i.id, name: i.name, description: `Mastery: ${i.weapon?.mastery}${carried.has(i.id) ? ' (you carry one)' : ''}.` }));
  return { key: masteryKey(toLevel), name: 'Weapon Mastery', options };
}

/** The choices a level-up asks for, with ASI options trimmed to those that still raise a score. */
function levelSlots(pc: PlayerCharacter, to: number): ChoiceSlot[] {
  const cls = classOf(pc.build);
  // A tome's +2 does not count: an ASI still raises the score under the ordinary cap (the book's 2 comes on top).
  const abilities = finalAbilities(pc.build, false);
  const out: ChoiceSlot[] = [];
  for (const slot of cls.levelChoices[to] ?? []) {
    let options = slot.options.map((o) => ({ ...o }));
    const isAsi = slot.key.startsWith('asi');
    if (isAsi) options = options.filter((o) => asiUseful(abilities, o.id));
    if (slot.key === 'fightingStyle2') options = options.filter((o) => !fightingStyles(pc).includes(o.id));
    // Eldritch Invocations: the ones already known are not offered again.
    if (slot.group === 'invocation') options = options.filter((o) => !invocationsKnown(pc.build.choices).includes(o.id) && invocationAvailable(pc.build.choices, o.id, to));
    if (isAsi) {
      // An ASI level is "ability scores or a feat": the ability scores are the options, the feats come with their prerequisites checked.
      const offers = featOffers(pc.build, slot.key);
      const wanted = new Set(suggestedFeatIds(pc.build, offers));
      out.push({ ...slot, name: 'Ability scores or a feat', options, feats: offers.map((o) => (wanted.has(o.id) ? { ...o, suggested: true } : o)) });
      continue;
    }
    out.push({ ...slot, options });
  }
  if ((cls.weaponMasteriesAt?.(to) ?? 0) > (cls.weaponMasteriesAt?.(pc.level) ?? 0)) {
    const slot = masterySlot(pc, to);
    if (slot.options.length > 0) out.push(slot);
  }
  return out;
}

export function previewLevelUp(pc: PlayerCharacter): LevelUpPreview | null {
  const cls = classOf(pc.build);
  if (pc.level >= cls.maxLevel) return null;
  const to = pc.level + 1;
  const feats = cls.features.filter((f) => f.level === to).map((f) => `${f.name}: ${f.summary}`);
  const row = classResources(cls, to);
  const before = classResources(cls, pc.level);
  for (const prep of preparedAt(cls, to)) if (prep.level === to) feats.push(`Prepared spell: ${getSpell(prep.spellId)?.name ?? prep.spellId}.`);
  for (const [key, pool] of Object.entries(row)) {
    const old = before[key];
    if (old && pool.max > old.max) feats.push(key.startsWith('slot') ? `${pool.name}: ${old.max} to ${pool.max}.` : `${pool.name}: ${old.max} to ${pool.max} uses.`);
    else if (!old && key.startsWith('slot')) feats.push(`${pool.name}: ${pool.max}.`);
  }
  const attacks = cls.attacksAt?.(to) ?? 1;
  const slots = levelSlots(pc, to);
  if (slots.some((s) => s.key.startsWith('asi'))) feats.push('Raise your ability scores or take a feat. Hit points rise retroactively if your Constitution modifier rises (or with Enduring).');
  if (cls.weaponMasteriesAt && cls.weaponMasteriesAt(to) > cls.weaponMasteriesAt(pc.level)) feats.push(`Weapon Mastery: you can now use ${cls.weaponMasteriesAt(to)} weapon kinds.`);
  if (attacks > (cls.attacksAt?.(pc.level) ?? 1)) feats.push(`Attack action: ${attacks} attacks.`);
  return { fromLevel: pc.level, toLevel: to, hpGain: hpPerLevel(pc.build), featureSummaries: feats, choices: slots };
}

/** Fill the follow-up choices of a suggested feat: the ability (the one that gains most, a useful save for Unshakable) and any sub-choices. */
function followUps(pc: PlayerCharacter, offer: FeatOffer, out: Record<string, string>): void {
  const ab = finalAbilities(pc.build);
  if (offer.abilityKey && offer.abilityOptions && offer.abilityOptions.length > 0) {
    const opts = offer.abilityOptions;
    const save = getFeat(offer.id)?.chooseSave;
    const best = save ? (['wis', 'con', 'dex', 'int', 'cha', 'str'] as Ability[]).find((a) => opts.includes(a)) : [...opts].filter((a) => ab[a] < 20).sort((a, b) => ab[b] - ab[a])[0];
    out[offer.abilityKey] = best ?? (opts[0] as Ability);
  }
  for (const sub of offer.slots ?? []) {
    const used = (offer.slots ?? []).filter((x) => x.group !== undefined && x.group === sub.group && out[x.key] !== undefined).map((x) => out[x.key]);
    out[sub.key] = (sub.options.find((o) => !used.includes(o.id)) ?? (sub.options[0] as { id: string })).id;
  }
}

/**
 * Sensible picks for every choice of the next level-up (for autoplay, quick builds and the balance runs):
 * ASIs raise the better of Strength or Dexterity to 20 and then Constitution; the second fighting style fits
 * the wielded gear; a new weapon mastery is the first offered (a weapon you carry); the Epic Boon is Combat Prowess.
 */
export function suggestedLevelChoices(pc: PlayerCharacter): Record<string, string> {
  const preview = previewLevelUp(pc);
  const out: Record<string, string> = {};
  if (!preview) return out;
  const ab = finalAbilities(pc.build);
  const primary: Ability = pc.build.classId === 'warlock' ? 'cha' : ab.str >= ab.dex ? 'str' : 'dex';
  const pair = (a: Ability, b: Ability): string => {
    const order = ABILITIES.indexOf(a) < ABILITIES.indexOf(b) ? [a, b] : [b, a];
    return `${order[0]}+1,${order[1]}+1`;
  };
  for (const slot of preview.choices) {
    const has = (id: string): boolean => slot.options.some((o) => o.id === id);
    let pick: string | undefined;
    if (slot.key.startsWith('asi')) {
      const offers = slot.feats ?? [];
      const wishFeat = suggestedFeatIds(pc.build, offers)[0];
      // The first feat slot takes the build's first feat; later slots raise the main ability to 20 first, then take the build's feats.
      if (wishFeat !== undefined && (asiKeys(pc.build.choices).length === 0 || ab[primary] >= 20)) {
        out[slot.key] = FEAT_PREFIX + wishFeat;
        followUps(pc, offers.find((o) => o.id === wishFeat) as FeatOffer, out);
        continue;
      }
      // A Wizard Knight casts with Intelligence: after the weapon score, Intelligence comes before Constitution.
      const wizard = pc.build.choices['subclass'] === 'wizard_knight';
      const wish = wizard
        ? [ab[primary] <= 18 ? `${primary}+2` : '', ab[primary] === 19 ? pair(primary, 'int') : '', ab.int <= 18 ? 'int+2' : '', ab.con <= 18 ? 'con+2' : '', pair('con', primary === 'str' ? 'dex' : 'str')]
        : [
        ab[primary] <= 18 ? `${primary}+2` : '',
        ab[primary] === 19 ? pair(primary, 'con') : '',
        ab.con <= 18 ? 'con+2' : '',
        pair('con', primary === 'str' ? 'dex' : 'str'),
        `${primary === 'str' ? 'dex' : 'str'}+2`,
      ];
      pick = wish.find((id) => id !== '' && has(id));
      if (pick === undefined && slot.options.length === 0) {
        const any = offers.find((o) => !o.disabled);
        if (any) {
          out[slot.key] = FEAT_PREFIX + any.id;
          followUps(pc, any, out);
          continue;
        }
      }
    } else if (slot.key === 'fightingStyle2') {
      const main = pc.equipped.mainHand ? getItem(pc.equipped.mainHand) : undefined;
      const pref = main?.weapon?.properties.includes('twoHanded') ? ['greatWeaponFighting', 'defense'] : pc.equipped.ranged && !pc.equipped.mainHand ? ['archery', 'defense'] : ['defense', 'archery', 'twoWeaponFighting'];
      pick = pref.find(has);
    } else if (slot.key === 'epicBoon') {
      pick = 'combatProwess';
    }
    // Two invocation picks in one level-up (levels 2 and 5) take two different options.
    if (pick === undefined && slot.group === 'invocation') pick = slot.options.find((o) => !Object.values(out).includes(o.id))?.id;
    out[slot.key] = pick ?? (slot.options[0] as { id: string }).id;
  }
  return out;
}

export function applyLevelUp(pc: PlayerCharacter, choices: Record<string, string>): PlayerCharacter {
  const preview = previewLevelUp(pc);
  if (!preview) throw new Error('Already at maximum level');
  const cls = classOf(pc.build);
  const next = clone(pc);
  const conBefore = abilityMod(finalAbilities(pc.build).con);
  for (const slot of preview.choices) {
    const picked = choices[slot.key];
    const featId = featIdOf(picked);
    if (featId !== undefined) {
      // A feat in an ability score slot: its prerequisite, the ability pick and any sub-choices are checked here.
      const offer = slot.feats?.find((o) => o.id === featId);
      if (!offer) throw new Error(`Invalid or missing choice: ${slot.name}`);
      if (offer.disabled) throw new Error(`${offer.name}: ${offer.disabled}`);
      next.build.choices[slot.key] = picked as string;
      if (offer.abilityKey && offer.abilityOptions) {
        const ability = choices[offer.abilityKey] ?? (offer.abilityOptions.length === 1 ? offer.abilityOptions[0] : undefined);
        if (!ability || !offer.abilityOptions.includes(ability as Ability)) throw new Error(`Choose an ability for ${offer.name}.`);
        next.build.choices[offer.abilityKey] = ability;
      }
      const seen = new Map<string, string[]>();
      for (const sub of offer.slots ?? []) {
        const v = choices[sub.key];
        if (!v || !sub.options.some((o) => o.id === v)) throw new Error(`Invalid or missing choice: ${sub.name}`);
        if (sub.group) {
          if ((seen.get(sub.group) ?? []).includes(v)) throw new Error(`Choose different options for ${sub.name}.`);
          seen.set(sub.group, [...(seen.get(sub.group) ?? []), v]);
        }
        next.build.choices[sub.key] = v;
      }
      continue;
    }
    if (!picked || !slot.options.some((o) => o.id === picked)) throw new Error(`Invalid or missing choice: ${slot.name}`);
    if (slot.group === 'invocation' && preview.choices.some((o) => o !== slot && o.group === 'invocation' && choices[o.key] === picked)) throw new Error(`Choose different options for ${slot.name}.`);
    next.build.choices[slot.key] = picked;
    if (slot.key.startsWith('mastery')) next.build.choices['masteries'] = [...masteredKinds(pc), picked].join(',');
  }
  next.level = preview.toLevel;
  // A higher Constitution modifier counts for every level already taken (SRD), then the new level's hit points.
  const retro = (abilityMod(finalAbilities(next.build).con) - conBefore) * pc.level;
  // Enduring is retroactive too: +2 for each level already taken.
  const enduring = hasFeat(next.build, 'enduring') && !hasFeat(pc.build, 'enduring') ? 2 * pc.level : 0;
  // Hardy (Lessons of the First Ones; HOUSE RULE feat) is retroactive too.
  const tough = hasLessonTough(next.build.choices) && !hasLessonTough(pc.build.choices) ? 2 * pc.level : 0;
  const gain = hpPerLevel(next.build) + Math.max(0, retro) + enduring + tough;
  next.maxHp += gain;
  next.hp += gain;
  next.hitDiceLeft += 1;
  // Pact Magic: the slot level rises, so the pools of the old level go (only a Pact caster loses a slot level).
  if (cls.pactMagic) for (const key of Object.keys(next.resources)) if (/^slot[1-9]$/.test(key) && !(key in classResources(cls, next.level))) delete next.resources[key];
  for (const [key, pool] of Object.entries(classResources(cls, next.level))) {
    const old = next.resources[key];
    next.resources[key] = old
      ? { ...pool, current: Math.max(0, Math.min(pool.max, old.current + (pool.max - old.max))) }
      : { ...pool };
  }
  // Magic Initiate taken as a feat: its level 1 spell comes with a use per long rest.
  for (const [key, pool] of Object.entries(spellPools(next.build))) if (!next.resources[key]) next.resources[key] = { ...pool };
  for (const [key, pool] of Object.entries(featPools(next.build))) if (!next.resources[key]) next.resources[key] = { ...pool };
  for (const [key, pool] of Object.entries(speciesResources(speciesOf(next.build), next.level))) {
    const old = next.resources[key];
    next.resources[key] = old
      ? { ...pool, current: Math.max(0, Math.min(pool.max, old.current + (pool.max - old.max))) }
      : { ...pool };
  }
  return next;
}

// ------------------------------------------------------------------------ rests

function hitDieAverage(pc: PlayerCharacter): number {
  return (classOf(pc.build).hitDie + 1) / 2 + abilityMod(finalAbilities(pc.build).con);
}

/** True if the next Hit Die would be spent by an optimal short rest. */
function wouldSpendDie(pc: PlayerCharacter): boolean {
  const missing = pc.maxHp - pc.hp;
  if (pc.hitDiceLeft <= 0 || missing <= 0) return false;
  return missing >= hitDieAverage(pc) || pc.hp < pc.maxHp * 0.5;
}

/** Would a short rest do anything? For the HUD. */
export function shortRestGain(pc: PlayerCharacter): { hp: boolean; resources: boolean } {
  const cls = classOf(pc.build);
  const resources = Object.entries(pc.resources).some(
    ([key, pool]) => pool.current < pool.max && (pool.refresh === 'shortRest' || (cls.shortRestRecovery[key] ?? 0) > 0),
  );
  return { hp: wouldSpendDie(pc), resources };
}

/**
 * SRD 5.2 short rest. Spends Hit Dice one at a time (class hit die + CON,
 * at least 1 each) while a die is left and at least an average die of HP is
 * missing, or the hero is below half HP with anything missing. Second Wind
 * regains one use, Action Surge its use. Last Stand is untouched. The
 * 2-per-long-rest limit is the caller's job.
 */
export function takeShortRest(pc: PlayerCharacter, rng: Rng): { pc: PlayerCharacter; healed: number; hitDiceSpent: number } {
  const cls = classOf(pc.build);
  const con = abilityMod(effectiveAbilities(pc).con);
  const double = hasPassive(pc, 'doubleHitDiceHealing');
  const next = clone(pc);
  let healed = 0;
  let spent = 0;
  while (wouldSpendDie(next)) {
    const roll = Math.max(1, rng.die(cls.hitDie) + con) * (double ? 2 : 1);
    const gain = Math.min(roll, next.maxHp - next.hp);
    next.hp += gain;
    healed += gain;
    next.hitDiceLeft -= 1;
    spent += 1;
  }
  for (const [key, pool] of Object.entries(next.resources)) {
    if (pool.refresh === 'shortRest') pool.current = pool.max;
    else {
      const n = cls.shortRestRecovery[key];
      if (n) pool.current = Math.min(pool.max, pool.current + n);
    }
  }
  return { pc: withRally(endForm(next)), healed, hitDiceSpent: spent };
}

/** HOUSE RULE (Shapechange): a rest (an hour) or a new floor ends a worn form; the form's temporary hit points go with it. */
export function endForm(pc: PlayerCharacter): PlayerCharacter {
  if (!(pc.timed ?? []).some((t) => FORM_SPELL_IDS.has(t.id))) return pc;
  pc.timed = (pc.timed ?? []).filter((t) => !FORM_SPELL_IDS.has(t.id));
  delete pc.resources['_tempHp'];
  return pc;
}

/** A runed weapon's charge pool (see runePoolKey). */
export const isRunePool = (key: string): boolean => key.startsWith('rune_');

/** Would a long rest do anything? */
export function longRestGain(pc: PlayerCharacter): boolean {
  return (
    pc.hp < pc.maxHp ||
    pc.hitDiceLeft < pc.level ||
    Object.entries(pc.resources).some(([key, pool]) => key !== 'lastStand' && !key.startsWith('summon:') && pool.current < pool.max)
  );
}

/** Long rest: full HP, all Hit Dice, every resource except Last Stand (that returns on entering a floor). */
export function longRest(pc: PlayerCharacter, rng?: Rng): PlayerCharacter {
  const next = clone(pc);
  next.hp = next.maxHp;
  next.hitDiceLeft = next.level;
  for (const [key, pool] of Object.entries(next.resources)) {
    // HOUSE RULE: a runed weapon's charges come back with each floor; a long rest gives 1d4 of them (3 without a roll), never past the maximum.
    if (isRunePool(key)) pool.current = Math.min(pool.max, pool.current + (rng ? rng.int(1, RUNE_REST_DIE) : 3));
    // Ring of Evasion: 1d3 charges back at dawn (2 without a roll), as in the SRD.
    else if (key === PASSIVE_FLAGS.evasion) pool.current = Math.min(pool.max, pool.current + (rng ? rng.int(1, 3) : 2));
    else if (key !== 'lastStand' && !key.startsWith('summon:')) pool.current = pool.max;
  }
  return withRally(endForm(next));
}

/**
 * Ring of Regeneration. HOUSE RULE translation: the SRD's 1d6 hit points every 10 minutes becomes 1d6 after each fight won (DESIGN.md:
 * ten minutes is one fight). Only while the hero has at least 1 hit point; a rest is still the way to heal a lot.
 */
export function applyFightRegen(pc: PlayerCharacter, rng: Rng): { pc: PlayerCharacter; healed: number } {
  if (pc.hp <= 0 || pc.hp >= pc.maxHp) return { pc, healed: 0 };
  let total = 0;
  for (const p of creaturePassives(pc)) if (p.type === 'fightRegen') total += rollDice(rng, p.dice).total;
  if (total <= 0) return { pc, healed: 0 };
  const next = clone(pc);
  const healed = Math.min(total, next.maxHp - next.hp);
  next.hp += healed;
  return { pc: next, healed };
}

/** Magical Cunning was used since the last long rest (max 0: a long rest clears it). */
const CUNNING_KEY = '_magicalCunning';

/**
 * Magical Cunning (SRD 5.2, Warlock level 2), played by itself (HOUSE RULE: no minute-long rite to click): after a fight won with no Pact slot left,
 * half of them (rounded up) come back, once per long rest. All of them from level 20 (Eldritch Master).
 */
export function magicalCunning(pc: PlayerCharacter): { pc: PlayerCharacter; slots: number } {
  if (pc.build.classId !== 'warlock' || pc.level < 2 || pc.hp <= 0 || (pc.resources[CUNNING_KEY]?.current ?? 0) > 0) return { pc, slots: 0 };
  const pools = Object.entries(pc.resources).filter(([k, p]) => /^slot\d$/.test(k) && p.max > 0);
  if (pools.length === 0 || pools.some(([, p]) => p.current > 0)) return { pc, slots: 0 };
  const next = clone(pc);
  let slots = 0;
  for (const [k] of pools) {
    const p = next.resources[k] as ResourcePool;
    p.current = pc.level >= 20 ? p.max : Math.ceil(p.max / 2);
    slots += p.current;
  }
  next.resources[CUNNING_KEY] = { name: 'Magical Cunning', current: 1, max: 0, refresh: 'longRest' };
  return { pc: next, slots };
}

/** Rally: the temporary hit points a rest (and the start of a run) gives the hero and the companion: level + the better of Wisdom or Charisma modifier (at least 1). 0 without the feat. */
export function rallyTempHp(pc: PlayerCharacter): number {
  if (!hasFeat(pc.build, 'rally')) return 0;
  const ab = effectiveAbilities(pc);
  return Math.max(1, pc.level + Math.max(abilityMod(ab.wis), abilityMod(ab.cha)));
}

/** The hero after a rest, with Rally's temporary hit points (they do not stack: the higher amount stays). Mutates and returns `pc` (a copy the caller owns). */
function withRally(pc: PlayerCharacter): PlayerCharacter {
  const amount = rallyTempHp(pc);
  if (amount <= 0) return pc;
  pc.resources['_tempHp'] = { name: 'Temporary HP', current: Math.max(amount, pc.resources['_tempHp']?.current ?? 0), max: 0, refresh: 'longRest' };
  return pc;
}

/** The hero with Rally's temporary hit points as after a rest (a copy). For a hero who took the feat at a level-up, and at the start of a run. */
export function applyRally(pc: PlayerCharacter): PlayerCharacter {
  return withRally(clone(pc));
}

/** What the hero's feats change for the companion's rests and fight: Battle Bond and Rally's temporary hit points. */
export function companionFeats(pc: PlayerCharacter): { battleBond: boolean; rallyTemp: number } {
  return { battleBond: hasFeat(pc.build, 'battle_bond'), rallyTemp: rallyTempHp(pc) };
}

/** Entering a floor restores Last Stand (once per floor, however many long rests). */
export function enterFloor(pc: PlayerCharacter): PlayerCharacter {
  const next = clone(pc);
  const ls = next.resources['lastStand'];
  if (ls) ls.current = ls.max;
  for (const pool of Object.values(next.resources)) if (pool.refresh === 'floor') pool.current = pool.max;
  delete next.summons; // summoned spirits last up to 3 fights, never past the floor
  return endForm(next); // a Shapechange form too
}

// -------------------------------------------------------------------- hub helpers

/** Gold for clearing a floor. */
/** Economy tuning (mutable for the balance harness). */
// Gold is for the smith's upgrades (SMITH in rules/smith.ts) and potions: cumulative gold covers about two of the three gear slots of the schedule (src/balance/economy.test.ts, smithEconomy.ts).
export const ECONOMY = { rewardBase: 250, rewardPerDepth: 175 };

export function floorReward(depth: number): number {
  return ECONOMY.rewardBase + ECONOMY.rewardPerDepth * depth;
}

/**
 * Gating for shops and loot, in one place. Magic bonuses unlock at these depths.
 * Nothing magic is sold or found on floors 1-3.
 */
export const ITEM_GATING = {
  /** First depth at which a +N item may be in the shop. */
  shopMagicMinDepth: { 1: 4, 2: 9, 3: 15 } as Record<number, number>,
  /** First depth at which a chest may hold a +1 weapon or shield, and the chance per chest. */
  chestMagicMinDepth: 4,
  chestMagicChance: 0.12,
  /** First depth at which the boss chest may hold a magic find (floor 3: the run's first magic item comes from its third boss). */
  bossChestMagicMinDepth: 3,
  /** How many kinds of healing potion a shop sells (the strongest ones unlocked), and the most items on a hero's shelf. */
  shopPotionKinds: 2,
  /** Other potions and oils on the shelf (Resistance, Giant Strength, Speed...), each of a different family, from the rarities unlocked at the depth. */
  shopElixirSlots: 4,
  /** The cheapest of them (bottled level 1 and 2 spells) are sold from this depth, before their rarity unlocks. */
  cheapElixirMinDepth: 2,
  cheapElixirCost: 100,
  /** The chance that a boss chest holds a magic find at silver (gold 1.5 times, bronze half), from the gated depth. Boss chests are where the powerful items are. */
  bossChestMagicChance: 0.75,
  shopMaxItems: 16,
  /** The apothecary's rotating curio: one magic item per visit (never legendary, never plain +N gear), priced at list, at most this many times the floor reward. Seeded per run and depth. */
  curioCostFactor: 4,
  /** Weight of a weapon, armor or shield with its own magic (runed gear, hundreds of kinds) next to a wondrous item (weight 1) in the curio draw. */
  curioGearWeight: 0.1,
  /** First depth that sells Greater Healing. */
  greaterPotionMinDepth: 3,
  /** First depth of each higher healing potion (sold when the catalog has it): a potion that heals 7 is no help to a hero of 100 hit points. */
  potionMinDepth: { potion_superior_healing: 9, potion_supreme_healing: 15 } as Record<string, number>,
  /** First depth at which a magic item of each rarity (rings, cloaks, wands, weapons of slaying...) is sold or found; legendary items are never sold, and only boss chests hold them (see `legendaryFromDepth`). */
  wonderMinDepth: { uncommon: 4, rare: 9, veryRare: 15 } as Partial<Record<ItemRarity, number>>,
  /**
   * Legendary weapons: only BOSS chests hold them, from this floor. When such a chest holds a wonder, it is drawn from the legendary pool
   * with the chance `legendaryShare(depth)`: base at the first floor, plus perDepth for each floor after it, up to the cap
   * (5% on floor 11, 10% on 12, 30% on 16, 40% on 18, 50% from 20).
   */
  legendaryFromDepth: 11,
  legendaryShareBase: 0.05,
  legendarySharePerDepth: 0.05,
  legendaryShareCap: 0.5,
  /** Extra magic items of their own per shop beyond the curio (a test and variant knob: 0), and the price cap as a multiple of the floor reward at that depth. */
  shopWonderSlots: 0,
  shopWonderCostFactor: 4,
  /**
   * Share of the magic finds of a chest that are one of the magic items of their own (wondrous items, runed gear, named weapons) instead of
   * plain +N gear. Upgrades are found, not earned: plain +N gear is what the smith makes for gold, so chests lean away from it
   * (a found +1 shield is still possible).
   */
  chestWonderShare: 0.85,
};

/** The strongest healing potion in a list (what a sensible buyer stocks up on). */
export function bestPotion(items: readonly ItemDef[]): ItemDef | undefined {
  return items.filter((i) => i.consumable?.effect === 'heal' && i.cost > 0).sort((a, b) => averageDice((b.consumable as { dice: string }).dice) - averageDice((a.consumable as { dice: string }).dice))[0];
}

/** Why the hero cannot put on an item that is the companion's (Collar of Protection). */
export const COMPANION_ONLY_HINT = 'Worn by your companion \u2014 equip it in the Companion section';

const RARITY_ORDER: ItemRarity[] = ['common', 'uncommon', 'rare', 'veryRare', 'legendary'];

/** A magic item that is not just +N gear: it has a rarity of its own (see data/magicItems). */
export function isWonder(i: ItemDef): boolean {
  return i.rarity !== undefined && i.rarity !== 'common' && !i.magicBonus && i.cost > 0 && i.kind !== 'consumable';
}

/** The magic items on offer at `depth`: only the rarities unlocked by then (none before the first gated depth). */
export function wondersAt(depth: number): ItemDef[] {
  const unlocked = (r: ItemRarity | undefined): boolean => {
    const min = r ? ITEM_GATING.wonderMinDepth[r] : undefined;
    return min !== undefined && depth >= min;
  };
  return [...itemCatalog()].filter((i) => isWonder(i) && unlocked(i.rarity)).sort((x, y) => x.id.localeCompare(y.id));
}

/** The legendary items a boss chest may hold on `depth` (none before `legendaryFromDepth`). */
export function legendariesAt(depth: number): ItemDef[] {
  if (depth < ITEM_GATING.legendaryFromDepth) return [];
  return [...itemCatalog()].filter((i) => isWonder(i) && i.rarity === 'legendary').sort((x, y) => x.id.localeCompare(y.id));
}

/** The chance that a boss chest's wonder on `depth` is legendary (0 before `legendaryFromDepth`). */
export function legendaryShare(depth: number): number {
  const g = ITEM_GATING;
  if (depth < g.legendaryFromDepth) return 0;
  return Math.min(g.legendaryShareCap, g.legendaryShareBase + g.legendarySharePerDepth * (depth - g.legendaryFromDepth));
}

/** The healing potions sold at `depth`, weakest first (a potion that heals 7 is no help to a hero of 100 hit points). */
export function healingPotionsAt(depth: number): ItemDef[] {
  const g = ITEM_GATING;
  const all = [...itemCatalog()];
  const ids = ['potion_healing', ...(depth >= g.greaterPotionMinDepth ? ['potion_greater_healing'] : []), ...Object.entries(g.potionMinDepth).filter(([, min]) => depth >= min).map(([id]) => id)];
  return ids.map((id) => all.find((i) => i.id === id && i.cost > 0)).filter((i): i is ItemDef => !!i).sort((x, y) => x.cost - y.cost);
}

/** A potion or oil's family: one entry per kind of Resistance and Giant Strength would crowd out the rest. */
function elixirFamily(i: ItemDef): string {
  return i.id.startsWith('potion_of_resistance') ? 'resistance' : i.id.startsWith('potion_of_giant_strength') ? 'giant' : i.id;
}

/**
 * Potions and oils other than healing open at `depth`: the rarities unlocked by then (legendary never), plus the cheap bottled
 * spells from `cheapFrom` (the shop sells those from ITEM_GATING.cheapElixirMinDepth; chests hold them from floor 1).
 */
export function elixirsAt(depth: number, cheapFrom: number = ITEM_GATING.cheapElixirMinDepth): ItemDef[] {
  const g = ITEM_GATING;
  return [...itemCatalog()]
    .filter((i) => {
      const min = i.rarity ? g.wonderMinDepth[i.rarity] : undefined;
      const open = min !== undefined && (depth >= min || (i.cost <= g.cheapElixirCost && depth >= cheapFrom && i.rarity === 'uncommon'));
      return i.kind === 'consumable' && i.consumable?.effect === 'timed' && i.cost > 0 && open;
    })
    .sort((x, y) => x.id.localeCompare(y.id));
}

/** One elixir of a family: Giant Strength the strongest unlocked, any other the one drawn. */
function pickElixir(members: ItemDef[], f: string, rng: Rng): ItemDef {
  return f === 'giant' ? (members.slice().sort((x, y) => y.cost - x.cost)[0] as ItemDef) : (members[rng.int(0, members.length - 1)] as ItemDef);
}

function pickSome<T>(items: T[], n: number, rng: Rng): T[] {
  return rng.shuffle([...items]).slice(0, n);
}

/** What the apothecary asks for an item: its list price, and for a single-use Arrow of Slaying (which has none) ARROW_RULE.shopPrice. */
export function shopCost(item: ItemDef): number {
  return item.slayingArrow ? ARROW_RULE.shopPrice : item.cost;
}

/** Plain +N gear is what the smith makes (rules/smith.ts); it is not stock, curio or a favoured find. */
const curioCandidate = (i: ItemDef, depth: number): boolean => {
  if (i.companionOnly || i.tome || i.slayingArrow || shopCost(i) <= 0 || i.kind === 'consumable') return false;
  if (!i.rarity || i.rarity === 'common' || i.rarity === 'legendary') return false;
  const min = ITEM_GATING.wonderMinDepth[i.rarity];
  return min !== undefined && depth >= min && !plainGearOf(i) && !i.attunementBy;
};

/**
 * The apothecary's curio for a visit: one interesting magic item (a wondrous item, a runed or named weapon or armor), never legendary,
 * never plain +N gear, of a rarity unlocked at `depth` and priced within ITEM_GATING.curioCostFactor floor rewards. Seeded by the run and
 * the depth, so a reload shows the same item, and independent of the hero (an item the hero has bought simply stops being on the shelf).
 * Items only a class or species can attune to are left out (they would be no curio for most).
 */
export function curioFor(depth: number, runSeed: number): ItemDef | undefined {
  const cap = floorReward(depth) * ITEM_GATING.curioCostFactor;
  const pool = [...itemCatalog()].filter((i) => curioCandidate(i, depth) && i.cost <= cap).sort((x, y) => x.id.localeCompare(y.id));
  if (pool.length === 0) return undefined;
  const rng = new Rng(hashSeed(runSeed, `curio:${depth}`));
  return rng.weighted(pool, pool.map((i) => (i.kind === 'wondrous' ? 1 : ITEM_GATING.curioGearWeight)));
}

/**
 * The apothecary: items on sale when about to enter `depth`, the hub's main shop. Potions (the strongest healing kinds and a few other
 * potions and oils), for a bow hero from floor 5 two Arrows of Slaying, and ONE rotating curio (`curioFor`). No standard weapons, armor
 * or shields and no +N gear: gear is found, or upgraded at the smith (rules/smith.ts). Deterministic per depth (and run, for the curio).
 */
/**
 * Caster wares (HOUSE RULE): what the smith's +N weapon is to a fighter. The apothecary sells the next Rod of the Pact Keeper to a Warlock (not the
 * Bound Blade, who has the smith) and the next Ring of Protection to a Cleric, at the levels the schedule opens a +1, +2 and +3 weapon (or earlier to
 * a good customer, perks.ts `tradeLevels`), one tier at a time. Without it the classes with the best prices had nothing to spend gold on.
 */
export function casterWare(pc: PlayerCharacter): ItemDef | undefined {
  const cls = pc.build.classId;
  if (cls !== 'cleric' && (cls !== 'warlock' || pc.build.choices['subclass'] === 'bound_blade')) return undefined;
  const idOf = cls === 'cleric' ? ringProtectionId : rodId;
  const tier = ([3, 2, 1] as const).find((t) => pc.inventory.some((s) => s.itemId === idOf(t) && s.quantity > 0)) ?? 0;
  const next = (tier + 1) as 1 | 2 | 3;
  const from = GEAR_SCHEDULE.weaponBonus[tier]?.[0];
  return from !== undefined && pc.level >= from - perksOf(pc).haggle.early ? getItem(idOf(next)) : undefined;
}

/**
 * The wares always on the shelf (src/data/wares.ts), beside the rotating potions: Bottled Rest from floor 2, two Spell Scrolls (from the four
 * strongest kinds sold at this depth, seeded by the run) and, once rare potions are sold, a Potion of Death Ward.
 */
export function staplesAt(depth: number, runSeed = 0): ItemDef[] {
  if (depth < 2) return [];
  const kinds = SCROLLS.filter((s) => depth >= s.from).slice(-4);
  const scrolls = pickSome([...kinds], 2, new Rng(hashSeed(runSeed, `scrolls:${depth}`))).map((s) => scrollId(s.spellId));
  const ward = depth >= (ITEM_GATING.wonderMinDepth.rare ?? 99) ? ['potion_of_death_ward'] : [];
  return [BOTTLED_REST, ...scrolls, ...ward].map((id) => getItem(id)).filter((i): i is ItemDef => i !== undefined);
}

export function shopStock(depth: number, pc?: PlayerCharacter, runSeed = 0): ItemDef[] {
  const g = ITEM_GATING;
  const rng = new Rng(hashSeed(depth, 'shop'));
  const all = [...itemCatalog()].sort((x, y) => x.id.localeCompare(y.id));
  const out: ItemDef[] = [];
  // Consumables: the strongest healing potions sold at this depth.
  out.push(...healingPotionsAt(depth).slice(-g.shopPotionKinds));
  // Other potions and oils: one each of a few families, from the rarities unlocked here (legendary ones are never sold).
  const elixirs = elixirsAt(depth);
  const families = [...new Set(elixirs.map(elixirFamily))];
  for (const f of pickSome(families, g.shopElixirSlots, rng)) out.push(pickElixir(elixirs.filter((i) => elixirFamily(i) === f), f, rng));
  // Special arrows: two types a bow hero may need (the boss's type is not known until the floor), from the floor chests may hold them.
  if (pc && depth >= ARROW_RULE.minDepth && usesBow(pc)) {
    const types = pickSome(all.filter((i) => i.slayingArrow), ARROW_RULE.shopKinds, new Rng(hashSeed(runSeed, `arrows:${depth}`)));
    out.push(...types.sort((x, y) => x.id.localeCompare(y.id)));
  }
  out.push(...staplesAt(depth, runSeed));
  const ware = pc ? casterWare(pc) : undefined;
  if (ware) out.push(ware);
  const curio = curioFor(depth, runSeed);
  if (curio && !pc?.inventory.some((s) => s.itemId === curio.id && s.quantity > 0)) out.push(curio);
  const wonderCap = floorReward(depth) * g.shopWonderCostFactor;
  if (g.shopWonderSlots > 0) out.push(...pickSome(wondersAt(depth).filter((i) => !i.companionOnly && i.cost <= wonderCap), g.shopWonderSlots, rng));
  const unique = [...new Map(out.map((i) => [i.id, i])).values()];
  const kept = pc ? unique.slice(0, g.shopMaxItems) : unique;
  return kept.sort((x, y) => shopCost(x) - shopCost(y) || x.name.localeCompare(y.name));
}

/** The hero's Int and Cha rewards (lock time, haggling, Intimidation DC), from the effective abilities. */
export function perksOf(pc: PlayerCharacter): HeroPerks {
  return heroPerks(pc, effectiveAbilities(pc));
}

/** What this hero pays for an item in the shop: the list price less the Haggling discount (src/rules/perks.ts). */
export function shopPrice(pc: PlayerCharacter, item: ItemDef): number {
  return discountedPrice(shopCost(item), perksOf(pc).haggle.discount);
}

export function buyItem(pc: PlayerCharacter, itemId: string): PlayerCharacter {
  const item = requireItem(itemId);
  if (shopCost(item) <= 0) throw new Error(`${item.name} is not for sale`);
  const price = shopPrice(pc, item);
  if (pc.gold < price) throw new Error(`Not enough gold for ${item.name}`);
  const next = clone(pc);
  next.gold = Math.round((next.gold - price) * 100) / 100;
  addToStack(next.inventory, itemId, 1);
  return next;
}

/**
 * Whether an item can be equipped, with a reason when equipping it will put
 * something away (a Two-Handed weapon and a shield cannot be used together).
 */
interface EquipPlan {
  slot: 'armor' | 'mainHand' | 'offHand' | 'ranged';
  /** Item ids put away from their slots by this change. */
  clears: ('mainHand' | 'offHand')[];
  reason?: string;
}

/** A shield on the arm. An Animated Shield floats (the handsFree passive) and leaves both hands free. */
export function fillsHand(i: ItemDef | undefined): boolean {
  return i?.kind === 'shield' && !(i.passives ?? []).some((p) => p.type === 'handsFree');
}

/** Where an item goes and what it displaces; shared by canEquip and equipItem. */
function planEquip(pc: PlayerCharacter, item: ItemDef): EquipPlan {
  if (item.kind === 'armor') return { slot: 'armor', clears: [] };
  const main = pc.equipped.mainHand ? getItem(pc.equipped.mainHand) : undefined;
  const off = pc.equipped.offHand ? getItem(pc.equipped.offHand) : undefined;
  if (item.kind === 'shield') {
    if (main?.weapon?.properties.includes('twoHanded') && fillsHand(item)) {
      return { slot: 'offHand', clears: ['mainHand'], reason: `${main.name} needs both hands: it is put away to carry the shield.` };
    }
    return { slot: 'offHand', clears: [] };
  }
  const w = item.weapon as NonNullable<ItemDef['weapon']>;
  // Bows and crossbows have their own slot and are switched to freely. HOUSE RULE: a shield stays on while shooting
  // (we do not model stowing it for a two-handed bow), so it keeps its AC bonus at all times.
  if (!w.melee && !w.properties.includes('thrown')) return { slot: 'ranged', clears: [] };
  if (w.properties.includes('twoHanded')) {
    if (!off || (off.kind === 'shield' && !fillsHand(off))) return { slot: 'mainHand', clears: [] };
    const what = off.kind === 'shield' ? 'the shield' : 'the off-hand weapon';
    return { slot: 'mainHand', clears: ['offHand'], reason: `${item.name} needs both hands: ${what} is put away.` };
  }
  // Twin Blades: any one-handed melee weapon pairs, not only a Light one.
  const twin = hasFeat(pc.build, 'twin_blades') && oneHandedMelee(item);
  const light = isLight(item) || twin;
  // A second Light weapon goes to the off hand for two-weapon fighting when the main hand holds a Light weapon and there is no shield.
  if (light && (isLight(main) || (twin && oneHandedMelee(main))) && !off && (main?.id !== item.id || (pc.inventory.find((s) => s.itemId === item.id)?.quantity ?? 0) >= 2)) {
    return { slot: 'offHand', clears: [], reason: `${item.name} goes in your off hand for two-weapon fighting.` };
  }
  // A new main-hand weapon that is not Light cannot pair with an off-hand weapon.
  if (off && off.kind !== 'shield' && !light) {
    return { slot: 'mainHand', clears: ['offHand'], reason: `${item.name} is not Light: the off-hand weapon is put away.` };
  }
  return { slot: 'mainHand', clears: [] };
}

type WornKey = keyof NonNullable<PlayerCharacter['worn']>;

/** Which worn key a wondrous item takes: its slot, and for a ring the first free ring slot (else it replaces the first). */
function wornKeyFor(pc: PlayerCharacter, item: ItemDef): WornKey | undefined {
  if (item.kind !== 'wondrous' || !item.slot) return undefined;
  if (item.slot !== 'ring') return item.slot;
  const w = pc.worn ?? {};
  if (w.ring === item.id) return 'ring';
  if (w.ring2 === item.id) return 'ring2';
  if (!w.ring) return 'ring';
  if (!w.ring2) return 'ring2';
  return 'ring';
}

/** Attunement state: the ids the hero is attuned to and how many more it can take. */
export function attunementStatus(pc: PlayerCharacter): { ids: string[]; used: number; limit: number; free: number } {
  const ids = attunedIds(pc);
  return { ids, used: ids.length, limit: ATTUNEMENT_LIMIT, free: ATTUNEMENT_LIMIT - ids.length };
}

/** Whether the hero can attune to an item now (owned, needs attunement, not yet attuned, a free slot). */
export function canAttune(pc: PlayerCharacter, itemId: string): { ok: boolean; reason?: string } {
  const item = getItem(itemId);
  if (!item) return { ok: false, reason: 'Unknown item' };
  if (!pc.inventory.some((s) => s.itemId === itemId && s.quantity > 0)) return { ok: false, reason: `You do not own ${item.name}` };
  if (!item.attunement) return { ok: false, reason: `${item.name} needs no attunement` };
  if (attunedIds(pc).includes(itemId)) return { ok: false, reason: `You are already attuned to ${item.name}` };
  if (!canAttuneTo(pc, item)) return { ok: false, reason: `${item.name} attunes only to ${item.attunementBy?.text ?? 'certain heroes'}` };
  if (attunedIds(pc).length >= ATTUNEMENT_LIMIT) return { ok: false, reason: `You can attune to only ${ATTUNEMENT_LIMIT} items: end one attunement first` };
  return { ok: true };
}

/** House rule: attunement changes only while resting (a short or long rest, or the hub). */
export interface RestOpts {
  resting?: boolean;
}
export const ATTUNE_REST_HINT = 'Attune during a rest.';

export function attuneItem(pc: PlayerCharacter, itemId: string, opts: RestOpts = {}): PlayerCharacter {
  if (!opts.resting) throw new Error(ATTUNE_REST_HINT);
  const can = canAttune(pc, itemId);
  if (!can.ok) throw new Error(can.reason);
  const next = clone(pc);
  next.attuned = [...attunedIds(pc), itemId];
  return next;
}

export function unattuneItem(pc: PlayerCharacter, itemId: string, opts: RestOpts = {}): PlayerCharacter {
  if (!opts.resting) throw new Error(ATTUNE_REST_HINT);
  if (!attunedIds(pc).includes(itemId)) throw new Error('You are not attuned to that item');
  const next = clone(pc);
  next.attuned = attunedIds(pc).filter((id) => id !== itemId);
  return next;
}

/** Take a worn item off (it stays in the pack and stays attuned: it still counts toward the limit). */
export function removeWorn(pc: PlayerCharacter, itemId: string): PlayerCharacter {
  const next = clone(pc);
  const worn = { ...(next.worn ?? {}) };
  let found = false;
  for (const k of Object.keys(worn) as WornKey[]) {
    if (worn[k] === itemId) {
      delete worn[k];
      found = true;
    }
  }
  if (!found) throw new Error('That item is not worn');
  next.worn = worn;
  return next;
}

export function canEquip(pc: PlayerCharacter, itemId: string, opts: RestOpts = {}): { ok: boolean; reason?: string; unequips?: string } {
  const item = getItem(itemId);
  if (!item) return { ok: false, reason: 'Unknown item' };
  if (!pc.inventory.some((s) => s.itemId === itemId && s.quantity > 0)) return { ok: false, reason: `You do not own ${item.name}` };
  if (item.kind === 'consumable') return { ok: false, reason: `${item.name} cannot be equipped` };
  if (item.companionOnly) return { ok: false, reason: COMPANION_ONLY_HINT };
  if (item.kind === 'wondrous') {
    const key = wornKeyFor(pc, item);
    if (!key) return { ok: false, reason: `${item.name} works from your pack${item.attunement ? ': attune to it' : ''}` };
    const out: { ok: boolean; reason?: string; unequips?: string } = { ok: true };
    const there = pc.worn?.[key];
    if (there && there !== itemId) out.unequips = there;
    if (item.attunement && !attunedIds(pc).includes(itemId)) {
      if (!opts.resting) out.reason = 'Attune it at your next rest.';
      else out.reason = attunedIds(pc).length < ATTUNEMENT_LIMIT ? `${item.name} will attune to you.` : `You are attuned to ${ATTUNEMENT_LIMIT} items already: ${item.name} will not work until you end one attunement.`;
    }
    return out;
  }
  const plan = planEquip(pc, item);
  const out: { ok: boolean; reason?: string; unequips?: string } = { ok: true };
  const gone = plan.clears[0] ? pc.equipped[plan.clears[0]] : undefined;
  if (gone) out.unequips = gone;
  if (plan.reason) out.reason = plan.reason;
  return out;
}

/** Put an item on. A worn item that needs attunement is attuned too only while resting (`opts.resting`). */
export function equipItem(pc: PlayerCharacter, itemId: string, opts: RestOpts = {}): PlayerCharacter {
  const item = requireItem(itemId);
  if (!pc.inventory.some((s) => s.itemId === itemId && s.quantity > 0)) throw new Error(`You do not own ${item.name}`);
  if (item.kind === 'consumable') throw new Error(`${item.name} cannot be equipped`);
  if (item.companionOnly) throw new Error(COMPANION_ONLY_HINT);
  const next = clone(migrateEquipment(pc));
  if (item.kind === 'wondrous') {
    const key = wornKeyFor(next, item);
    if (!key) throw new Error(`${item.name} works from your pack`);
    const worn = { ...(next.worn ?? {}) };
    const replaced = worn[key];
    if (replaced === itemId) return next;
    worn[key] = itemId;
    next.worn = worn;
    // The replaced item stays attuned (only a rest ends that); a new item that needs attunement attunes when resting with a slot free.
    if (opts.resting && item.attunement && canAttune(next, itemId).ok) next.attuned = [...attunedIds(next), itemId];
    return next;
  }
  const plan = planEquip(next, item);
  for (const c of plan.clears) delete next.equipped[c];
  next.equipped[plan.slot] = itemId;
  return next;
}

/**
 * Use a consumable outside combat (currently healing potions). Returns a new
 * character and the hit points actually restored. Throws if the character
 * does not own the item, it is not a consumable, or there is nothing to heal.
 */
/** Bottled Rest was drunk since the last long rest (max 0: a long rest clears it). */
const BOTTLED_KEY = '_bottledRest';

export function useConsumable(pc: PlayerCharacter, itemId: string, rng: Rng): { pc: PlayerCharacter; healed: number } {
  const item = requireItem(itemId);
  if (!item.consumable) throw new Error(`${item.name} cannot be used`);
  const effect = item.consumable;
  const stack = pc.inventory.find((s) => s.itemId === itemId && s.quantity > 0);
  if (!stack) throw new Error(`You do not have ${item.name}`);
  if (effect.effect === 'timed' && effect.passives.some((p) => p.type === 'revealInvisible')) throw new Error('Throw it in a fight, at what you cannot see.');
  if (effect.effect === 'timed') {
    const used = addTimedEffect(pc, { id: item.id, name: item.name, passives: effect.passives, fightsLeft: effect.fights, ...(effect.hover ? { hover: true } : {}) });
    // Temporary hit points come once, with the drink; they do not stack with those already held.
    // (Polymorph: the form's hit points, as temporary hit points.)
    const temp = effect.passives.reduce((n, p) => Math.max(n, p.type === 'tempHp' ? p.amount : p.type === 'polymorph' ? (formDef(p.monsterId)?.hp ?? 0) : 0), 0);
    if (temp > (used.resources['_tempHp']?.current ?? 0)) used.resources['_tempHp'] = { name: 'Temporary HP', current: temp, max: 0, refresh: 'longRest' };
    const s2 = used.inventory.find((x) => x.itemId === itemId) as ItemStack;
    s2.quantity -= 1;
    used.inventory = used.inventory.filter((x) => x.quantity > 0);
    return { pc: used, healed: 0 };
  }
  if (effect.effect === 'scroll') throw new Error('Read it in a fight.');
  if (effect.effect === 'rest') {
    if ((pc.resources[BOTTLED_KEY]?.current ?? 0) > 0) throw new Error('It works once until your next Long Rest.');
    const gain = shortRestGain(pc);
    if (!gain.hp && !gain.resources) throw new Error('You do not need it now.');
    const r = takeShortRest(pc, rng);
    r.pc.resources[BOTTLED_KEY] = { name: 'Bottled Rest', current: 1, max: 0, refresh: 'longRest' };
    const s3 = r.pc.inventory.find((x) => x.itemId === itemId) as ItemStack;
    s3.quantity -= 1;
    r.pc.inventory = r.pc.inventory.filter((x) => x.quantity > 0);
    return { pc: r.pc, healed: r.healed };
  }
  if (pc.hp >= pc.maxHp) throw new Error('Already at full health');
  const next = clone(pc);
  const healed = Math.min(rollDice(rng, effect.dice).total, next.maxHp - next.hp);
  next.hp += healed;
  const s = next.inventory.find((x) => x.itemId === itemId) as ItemStack;
  s.quantity -= 1;
  next.inventory = next.inventory.filter((x) => x.quantity > 0);
  return { pc: next, healed };
}

/** Tunable chest loot (mutable for the balance harness). */
export const CHEST_RULE = { goldMin: 50, goldMax: 100, goldPerDepthMin: 34, goldPerDepthMax: 68, extraPotionChance: 0.25, /** Of an ordinary chest's consumable, the share that is a healing potion. */ healingShare: 0.4 };

/** How well a chest's lock was opened: the result of its puzzle ('none': skipped or failed, a forced lock still pays a little). */
export type ChestGrade = 'gold' | 'silver' | 'bronze' | 'none';

/** What each grade pays, relative to silver (silver is what an instantly opened chest pays): gold = full, silver 75% of it, bronze 50%, none 25%. */
export const CHEST_GRADES: Record<ChestGrade, { gold: number; item: number; potionExtra: number; magic: number }> = {
  gold: { gold: 4 / 3, item: 1, potionExtra: 0.5, magic: 1.5 },
  silver: { gold: 1, item: 1, potionExtra: 0.25, magic: 1 },
  bronze: { gold: 2 / 3, item: 0.6, potionExtra: 0, magic: 0.5 },
  none: { gold: 1 / 3, item: 0, potionExtra: 0, magic: 0 },
};

/** The boss chest pays about this many ordinary chests of gold, and holds a Potion of Healing and often a second. */
export const BOSS_CHEST_FACTOR = 2.5;

export interface ChestLootOptions {
  /** The puzzle result (default 'silver': an instantly opened chest). */
  grade?: ChestGrade;
  /** The floor's boss chest: pays BOSS_CHEST_FACTOR chests of gold, one or two potions, and from the gated depth a real chance of magic gear (of the depth's tier, 40%). */
  boss?: boolean;
  /**
   * How many ordinary chests the floor has. Each chest's gold is divided so a floor's treasure at silver stays what the economy
   * expects whatever the count: ordinary chests pay R / (n + 2.5) each and the boss chest 2.5 times that (R = the rolled gold of
   * one chest). Items are not divided: every chest rolls its own magic find and consumable. Omitted: one chest's gold.
   */
  chestsOnFloor?: number;
  /**
   * How well each item suits the hero opening the chest (see lootFit in lootFit.ts). Given, a magic find is drawn with these
   * weights instead of evenly, so chests lean toward gear the build can use. Whether a chest holds a find, its gold and its
   * potions do not change. Omitted: an even draw, as before.
   */
  fit?: (item: ItemDef) => number;
  /**
   * Stat tomes (boss chest only): boss chests opened since the last tome (the run's pity counter) and the ability the hero's
   * tome would raise (see neededTomeAbility). Omitted: no tome, as before.
   */
  tome?: { pity: number; ability: Ability };
  /**
   * Searchable caches and bodies hold this share of the floor's chest gold (src/rules/search.ts): each chest pays that much less gold,
   * so the floor's treasure stays what the economy expects. Omitted: all of it.
   */
  cacheShare?: number;
  /** This ordinary chest holds no consumable (the floor's caches hold one in its place). */
  noConsumable?: boolean;
}

/**
 * One consumable of `depth`: the strongest healing potion on sale there (with chance `healingShare`, always when no other potion is
 * open), else a potion, oil or bottled spell of one family drawn evenly. Chests and searchable caches share it.
 */
export function drawConsumable(depth: number, rng: Rng, healingShare: number): ItemStack | null {
  const heal = healingPotionsAt(depth).at(-1);
  const elixirs = elixirsAt(depth, 1);
  const families = [...new Set(elixirs.map(elixirFamily))];
  if (heal && (families.length === 0 || rng.chance(healingShare))) return { itemId: heal.id, quantity: 1 };
  if (families.length > 0) {
    const f = families[rng.int(0, families.length - 1)] as string;
    return { itemId: pickElixir(elixirs.filter((i) => elixirFamily(i) === f), f, rng).id, quantity: 1 };
  }
  return null;
}

/**
 * What a treasure chest holds on `depth`: gold, and an item: from the gated depths now and then +N gear or a magic item,
 * otherwise a consumable (a healing potion, a bottled spell or another potion). The boss chest: more gold, healing
 * potions, and from floor 3 a real chance of magic gear. The shared
 * rule for the game and the balance simulation. With no options it is the instant-open chest of before (silver, one chest).
 */
export function chestLoot(depth: number, rng: Rng, opts: ChestLootOptions = {}): { gold: number; items: ItemStack[] } {
  const c = CHEST_RULE;
  const g = CHEST_GRADES[opts.grade ?? 'silver'];
  const boss = opts.boss === true;
  const n = opts.chestsOnFloor;
  const roll = rng.int(c.goldMin + c.goldPerDepthMin * depth, c.goldMax + c.goldPerDepthMax * depth);
  const share = n === undefined ? 1 : 1 / (Math.max(1, n) + BOSS_CHEST_FACTOR);
  const gold = Math.round(roll * g.gold * share * (boss ? BOSS_CHEST_FACTOR : 1) * (1 - (opts.cacheShare ?? 0)));
  const items: ItemStack[] = [];
  // The boss chest: a Potion of Healing and a second one half the time (a gold grade always).
  if (boss) items.push({ itemId: 'potion_healing', quantity: opts.grade === 'gold' || rng.chance(0.5) ? 2 : 1 });
  // Magic find from the gated depth on: floor 4 for ordinary chests, floor 3 for the boss chest (the first magic item of a
  // run). Each chest rolls its own (more chests, more finds). A boss chest has a real chance and pays out of the depth's tier.
  // A stat tome: its own roll on a stream of its own (the rest of the chest is the same with or without it), on top of the magic find.
  if (boss && opts.tome && rng.fork('tome').chance(tomeChance(depth, opts.tome.pity, g.magic))) items.push({ itemId: tomeItemId(opts.tome.ability), quantity: 1 });
  const minDepth = boss ? ITEM_GATING.bossChestMagicMinDepth : ITEM_GATING.chestMagicMinDepth;
  const chance = boss ? ITEM_GATING.bossChestMagicChance : ITEM_GATING.chestMagicChance;
  if (depth >= minDepth && g.magic > 0 && rng.chance(chance * g.magic)) {
    const tier = boss ? (depth >= ITEM_GATING.shopMagicMinDepth[3]! ? 3 : depth >= ITEM_GATING.shopMagicMinDepth[2]! ? 2 : 1) : 1;
    const wantArmor = boss;
    // Named gear with a bonus (Dragon Scale Mail, Shield of the Cavalier) also waits for its rarity to unlock.
    const rarityOpen = (i: ItemDef): boolean => {
      const min = i.rarity && i.rarity !== 'common' ? ITEM_GATING.wonderMinDepth[i.rarity] : 0;
      return min !== undefined && depth >= min;
    };
    const finds = [...itemCatalog()]
      .filter((i) => i.magicBonus === tier && rarityOpen(i) && (i.kind === 'weapon' || i.kind === 'shield' || (wantArmor && i.kind === 'armor')))
      .sort((x, y) => x.id.localeCompare(y.id));
    // Half of the finds are one of the magic items of their own: a boss chest pays out of the top unlocked rarity, an ordinary chest of any unlocked one.
    const fit = opts.fit;
    const draw = (from: ItemDef[]): ItemDef => {
      const weights = fit ? from.map((i) => Math.max(fit(i), 0)) : [];
      return fit && weights.some((w) => w > 0) ? rng.weighted(from, weights) : rng.pick(from);
    };
    // The collars count once per tier in the draw (their resistance type is drawn after, with the same rng), so ten
    // resistances do not crowd the other magic items out of the pool.
    const wonders = wondersAt(depth).filter((i) => !i.companionOnly || parseCollarId(i.id)?.resistance === undefined || i.id.endsWith(`_${COLLAR_DAMAGE_TYPES[0]}`));
    const topRank = wonders.reduce((m, i) => Math.max(m, RARITY_ORDER.indexOf(i.rarity as ItemRarity)), 0);
    // The top unlocked rarity is the boss chest's; an ordinary chest holds the lesser ones (all of them while only one is unlocked).
    const lesser = wonders.filter((i) => RARITY_ORDER.indexOf(i.rarity as ItemRarity) < topRank);
    const wonderPool = boss ? wonders.filter((i) => RARITY_ORDER.indexOf(i.rarity as ItemRarity) === topRank) : lesser.length > 0 ? lesser : wonders;
    const pool = finds.length > 0 ? finds : [...itemCatalog()].filter((i) => i.magicBonus === 1 && (i.kind === 'weapon' || i.kind === 'shield')).sort((x, y) => x.id.localeCompare(y.id));
    // The coin between a wonder and plain +N gear is tossed as before. For a known hero, a side with nothing of use gives
    // way to the other when that one has something (deep down, an ordinary chest's +1 gear is behind what the hero carries).
    let wonder = wonderPool.length > 0 && rng.chance(ITEM_GATING.chestWonderShare);
    if (fit) {
      const useful = (from: ItemDef[]): boolean => from.some((i) => fit(i) >= 1);
      if (wonder && !useful(wonderPool) && useful(pool)) wonder = false;
      else if (!wonder && wonderPool.length > 0 && !useful(pool) && useful(wonderPool)) wonder = true;
    }
    if (wonder) {
      // A boss chest deep enough may hold a legendary weapon instead (a hero who cannot attune to one gives it no weight).
      const legends = boss ? legendariesAt(depth) : [];
      const found = legends.length > 0 && rng.chance(legendaryShare(depth)) ? draw(legends) : draw(wonderPool);
      const collar = parseCollarId(found.id);
      // A +2 or +3 collar comes with one resistance, drawn at random.
      const id = collar?.resistance ? collarId(collar.tier, rng.pick([...COLLAR_DAMAGE_TYPES])) : found.id;
      items.push({ itemId: id, quantity: 1 });
      return { gold, items };
    }
    if (pool.length > 0) {
      items.push({ itemId: draw(pool).id, quantity: 1 });
      return { gold, items };
    }
  }
  if (boss) return { gold, items };
  // An ordinary chest without a magic find holds a consumable (always at silver or gold, 60% at bronze, none when forced):
  // a healing potion of the depth's strongest kind (CHEST_RULE.healingShare) or another potion or oil, one family drawn
  // evenly. The cheap bottled spells are in chests from floor 1. A gold grade sometimes adds a second healing potion.
  if (g.item > 0 && opts.noConsumable !== true && rng.chance(g.item)) {
    const heal = healingPotionsAt(depth).at(-1);
    const found = drawConsumable(depth, rng, c.healingShare);
    if (found) items.push(found);
    if (heal && rng.chance(c.extraPotionChance * (g.potionExtra / 0.25))) {
      const have = items.find((x) => x.itemId === heal.id);
      if (have) have.quantity += 1;
      else items.push({ itemId: heal.id, quantity: 1 });
    }
  }
  return { gold, items };
}

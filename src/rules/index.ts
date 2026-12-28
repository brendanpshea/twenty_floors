export * from './dice';
export {
  getCreationOptions,
  validateBuild,
  createCharacter,
  finalAbilities,
  computeAc,
  toCreature,
  syncFromCreature,
  previewLevelUp,
  applyLevelUp,
  suggestedLevelChoices,
  takeShortRest,
  shortRestGain,
  longRestGain,
  longRest,
  applyRally,
  applyFightRegen,
  magicalCunning,
  staplesAt,
  rallyTempHp,
  companionFeats,
  enterFloor,
  shopStock,
  buyItem,
  shopPrice,
  shopCost,
  curioFor,
  perksOf,
  casterWare,
  equipItem,
  canEquip,
  attuneItem,
  unattuneItem,
  canAttune,
  attunementStatus,
  removeWorn,
  effectiveAbilities,
  isWonder,
  COMPANION_ONLY_HINT,
  quickSlotIds,
  setQuickSlot,
  itemChargeKey,
  itemSpellActionId,
  bestPotion,
  wondersAt,
  masteredKinds,
  floorReward,
  useConsumable,
  chestLoot,
  drawConsumable,
  CHEST_GRADES,
  BOSS_CHEST_FACTOR,
  type ChestGrade,
  type ChestLootOptions,
  ITEM_GATING,
  CHEST_RULE,
  ECONOMY,
  STARTING_GOLD,
  migrateEquipment,
  assignIncreases,
  buildFromPreset,
} from './character';
export { TOME_RULE, tomeChance, tomeItemId, tomeAbilityOf, abilityLabel, expectedTomesAt, expectedTomesThrough } from './tomes';
export { neededTomeAbility, readTome, tomesRead, withReadTomes } from './tomeUse';
export { recallBetweenFights, healOptions, castHeal, topUpParty, slotReserve, healId, parseHealId, HEAL_PREFIX, type HealOption, type HealResult, type PartyCompanion } from './partyHeal';
export { castOutOfCombat, tempHpOf, hasMageArmor, outOfCombatSpells, OUT_OF_COMBAT_SPELLS } from './casting';
export {
  concentratingOn,
  casterFor,
  spellToAction,
  knownSpells,
  knownSpellIds,
  getSpell,
  offeredSpells,
  chromaticOrbType,
  IMPLEMENTED_SPELL_IDS,
  HIDDEN_FROM_CREATION,
  spellPoolKey,
  spellActionId,
  isSpellAction,
  type Caster,
} from './spells';
export * from './slots';
export { expertSkills, skillProficiency, trainedSkillSet } from './expertise';
export { riderPolicyOf, withRiderPolicy, heroRiders, riderHint, smiteDice, smiteCast, markCast, trivialFight, type SmiteContext, type MarkContext, type RiderCast } from './riders';
export { getClass, stylePreset, styleKitCandidates, subclassOf, castingAbilityFor, defaultAbilityPlan, classResources, ridersAt, expertiseAt, recallAt, preparedAt, slotRowAt, type PreparedSpell, type ClassDef, type ClassFeature } from './classes';
export { ORIGIN_FEATS, ORIGIN_FEAT_KEY, buildOriginFeat, getOriginFeat } from './backgrounds';
export { FEATS, OFFERED_FEATS, FEAT_PREFIX, SUGGESTED_FEATS, buildKind, featPicks, featSummaries, getFeat, hasFeat } from './feats';
export { HALF_CASTER_SLOTS, THIRD_CASTER_SLOTS } from '../data/spellSlots';
export { createCombat, GROUP_INITIATIVE_MIN, attacksLeft, combatDepth, pushPreview, ELEVATION_ATTACK_BONUS, BREAK_FREE_ID, BREAK_FREE_DC, type CombatOptions, type PushPreview } from './combat';
export { SHOVE_PUSH_ID, SHOVE_TRIP_ID } from './actions';
export { resolveStealth, stalks, heroVanishStealth, heroStealthProfile, heroTrapSense, foeStealthProfile, heroSkills, NO_STEALTH, SCOUT, scoutExtra, scoutLine, type StealthHero, type StealthFoe, type StealthResult } from './stealth';
export { tacticOf, inferTactic, creatureTactic, isFlexible, flexibleAlternative } from './tactics';
export { hazardNav, trimMove, evacuate } from './hazardView';
export { TERRAIN_TUNING, flightPath, fallDice, planPush, pushValue, slamDice, obstacleOf, climbOutCell, coverFor, flankHelps, isFlanking, canShoveSize, exposedToPush, nextToHazard, type PushPlan } from './terrain';
export { instantiateMonster } from './monster';
export {
  COMPANION_LEVEL_PACE,
  companionLevel,
  bondHeroLevel,
  bondLevelAt,
  companionProgression,
  companionAbilities,
  companionMaxHp,
  companionCaster,
  companionRole,
  companionNeedsRest,
  companionPrayer,
  companionInfo,
  companionOptions,
  companionResources,
  companionShortRest,
  companionLongRest,
  canRecall,
  recallBlock,
  recallCompanion,
  recallCostText,
  recallFeature,
  isDispersed,
  companionDisplayName,
  collarBonus,
  equipCollar,
  removeCollar,
  sanitizeCompanionName,
  createCompanion,
  getCompanion,
  kitAt,
  newCompanionState,
  requireCompanion,
  syncCompanion,
  usesAt,
  type CompanionRow,
} from './companion';
export { createPartyDriver, type PartyDriver } from './party';
export { chooseCompanionCommand, runCompanionTurn, heroLastTarget, isChokepoint, isChasmEdge } from './companionAi';
export { chooseCommand, runAiTurn, runTurnWith, MAX_AI_STEPS } from './ai';
export { assignSlots, buildEncounters, ENCOUNTER_TUNING, bossMinionLimit, bossMinionChanceAt, minMonstersAt, maxMonstersAt, levelBudgetAt, roomBudget, type EncounterTuning, type PlacedMonster } from './encounters';
export { expertPolicy, makeExpertPolicy, expertStance, type ExpertOptions } from './expertPolicy';
export { simulateFight, simulateOne, playerPolicy, type PolicyFn, type SimOptions, type SimResult, type SingleFight } from './sim';
export { createOpenRoomNav } from './testing/openRoomNav';
export { setItemCatalog, resetItemCatalog, getItem } from './items';
export { abilityMod, proficiencyForLevel, isHiddenResource } from './util';
export { compareItem, typicalAc, describePassive } from './compare';
export { hubItemNotes, hubAttunement, hubQuickSlots, timedView, itemEffectLines } from './hubNotes';
export { activePassives, itemWorks, addTimedEffect, tickTimedEffects, timedEffects, hovers } from './passives';
export { GEAR_SCHEDULE, scheduledGear, scheduledArmorBase, scheduledWorn, type GearBuild } from './gearSchedule';
export { gearBuildOf, scheduledChargedFor, scheduledGearFor, scheduledWornFor } from './gearBuild';
export { previewRest } from './restPreview';
export { advise, adviseExplore, type Advice, type AdviseOptions, type ExploreContext } from './advise';
export { LOOT_FIT, lootFit, lootFitFor } from './lootFit';
export { equipOffer, type EquipOffer } from './equipOffer';
export { scheduledCollar, withScheduledCollar } from './gearSchedule';
export { COLLAR_DAMAGE_TYPES, COLLAR_RARITY, collarId, parseCollarId } from '../data/magicItems';
export {
  createTrap,
  detectTrap,
  rollDisarm,
  disarmBonus,
  disarmSkill,
  springTrap,
  liveTrapAt,
  avoidingNav,
  avoidsTrap,
  trapSummary,
  trapEffectText,
  trapAverageDamage,
  trapFailChance,
  trapTier,
  plainSave,
  plainSaveBonus,
  rollTrapDice,
  DETECT_RANGE,
  trapDefOf,
  type TrapInstance,
  type TrapIO,
  type TrapOutcome,
  type DetectResult,
  type DisarmResult,
} from './traps';
export { computeAreaCells } from './combat';

export * from './perks';
export { PREP_PREFIX, prepId, parsePrepId, canPrepare, prepOptions, prepareSpell, preparedNames, preparedPlanner, smartPrep, autoPrepare, type PrepEntry, type PrepOption, type PrepareResult } from './prepare';
export { ARROW_RULE, usesBow, floorArrow, arrowFor, type ArrowDrop } from './arrows';

export { SWARM_TUNING, swarmMultiplier, hitChanceAgainst, expectedHeroAc, swarmCandidates, pickSwarm, extraSwarmCells, type SwarmTuning } from './swarm';
export { plainGearOf, isPlainBonus, plainGearId, type PlainGear } from './plainGear';
export { SMITH, smithModel, smithUpgrade, smithAutoBuy, sellItem, sellEntries, sellPrice } from './smith';
export { CASTER_SCREEN, pickCasterScreen, placeScreen, screenCasters, screenKinds, type CasterScreenTuning } from './casterScreen';
export * from './search';
export * from './vault';
export { BOSS_KITS, BOSS_KIT_IDS, KIT_CONTROL, KIT_TUNING, applyBossKit, bossKitFor, creatureKit, CREATURE_BANES, baneForFloor, banesFor, getKit, heldBane, kitForFloor, kitOf, type BossKit } from './bossKits';
export { BOSS_FAMILIES, bossIdentity, familyOf, nameBoss, shortName, theName, type BossFamily, type BossIdentity } from './bossNames';
export { carryOver, SUMMON_FIGHTS, LASTS_FLAG } from './summon';

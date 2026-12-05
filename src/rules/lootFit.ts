import { ATTUNEMENT_LIMIT, type Ability, type CompanionState, type ItemDef, type PassiveEffect, type PlayerCharacter, type SpellList } from '../core/types';
import { parseCollarId } from '../data/magicItems';
import { BOW_RUNE_SPELLS } from '../data/runedWeapons';
import { armorLootWeight } from '../data/runedArmor';
import { isArcher } from './archer';
import { masteredKinds, toCreature } from './character';
import { compareItem } from './compare';
import { getItem } from './items';
import { attunedIds, canAttuneTo, isSpellcaster } from './passives';
import { isPlainBonus } from './plainGear';
import { abilityMod } from './util';

/**
 * How well a magic find suits the hero who opens the chest. chestLoot draws its find with these weights, so a
 * chest leans toward gear the build can use without ever promising it: a weight is a share of the draw, not a filter.
 *
 * The judgement starts from the shop's own comparison (compareItem: the hero is built with and without the item), then
 * adds what the comparison does not see: whether a weapon is of a kind the hero fights with or has mastered, and
 * whether a worn item's effect does anything for this hero (a belt that sets Strength to 19 is nothing to a hero at 20).
 */
export const LOOT_FIT = {
  verdict: { upgrade: 10, tradeoff: 3, sidegrade: 1.5, downgrade: 0.3, unsuitable: 0.1, owned: 0.05 } as Record<string, number>,
  /** A wand or other item that works from the pack and is not owned yet. */
  packItem: 3,
  /** A weapon of a kind in the hero's hands; of a kind whose mastery the hero has; of neither. */
  weaponInHand: 3,
  weaponMastered: 2,
  weaponOther: 0.4,
  /** A weapon whose own effect always applies (Flame Tongue, Vicious) counts at least as this verdict when its kind fits. */
  enchantedFloor: 6,
  /** A worn item whose effects do nothing for this hero; one that needs attunement when no slot is free. */
  uselessEffect: 0.05,
  noAttunementSlot: 0.3,
  /** A collar that is a step up for the companion (none worn, or a lower one); one that is no better than what is worn or carried; any collar when there is no companion. */
  collarUpgrade: 8,
  collarNoBetter: 0.02,
  collarNoCompanion: 0.3,
  /** Runed weapons (176 of them) would crowd the chest draw: each counts for this share; a rune of another class's spell list for this much of it. */
  runedShare: 0.035,
  runedOtherList: 0.1,
  /** A runed melee weapon for an archer (and a runed bow for a hero who does not shoot) on top of the usual weapon fit. */
  runedWrongStyle: 0.3,
  /** Runed armor (174 pieces): each counts for this share, times its base's weight (armorLootWeight: light armor common, heavy rare). */
  runedArmorShare: 0.06,
  /**
   * Plain +N gear (a +1 longsword, a +2 shield) counts for this share: the smith makes it for gold, so chests favour what only chests
   * give (runed gear, wondrous items, rings, collars, tomes). A found +1 shield is still possible.
   */
  plainShare: 0.25,
};

/** The spell list a hero's class draws runes from: druid for the Ranger, cleric for the Paladin, wizard for the Fighter (either subclass) and anything else. */
export function runeListOf(pc: PlayerCharacter): SpellList {
  return pc.build.classId === 'ranger' ? 'druid' : pc.build.classId === 'paladin' ? 'cleric' : 'wizard';
}

const baseKind = (i: ItemDef): string => i.baseId ?? i.id;

/** The ability the hero attacks with: Dexterity when the main weapon is ranged or finesse and Dexterity is the higher score. */
export function attackAbility(pc: PlayerCharacter): Ability {
  // HOUSE RULE (True Strike built in): a Cleric attacks, with weapons and spells, with Wisdom.
  if (pc.build.classId === 'cleric') return 'wis';
  // HOUSE RULE (Bound Blade patron, Blade-Bound): the Bound Blade Warlock attacks with weapons with Charisma.
  if (pc.build.classId === 'warlock' && pc.build.choices['subclass'] === 'bound_blade') return 'cha';
  const creature = toCreature(pc, { x: 0, y: 0 });
  if (isArcher(creature)) return 'dex';
  const { str, dex } = creature.abilities;
  const main = pc.equipped.mainHand ? getItem(pc.equipped.mainHand) : undefined;
  const ranged = pc.equipped.ranged ? getItem(pc.equipped.ranged) : undefined;
  const finesse = main?.weapon?.properties.includes('finesse') === true;
  if (!main && ranged) return 'dex';
  return finesse && dex > str ? 'dex' : main ? 'str' : dex > str ? 'dex' : 'str';
}

/** What effectWorth gives an effect that is for the other build (a giant belt for an archer, gloves for a Strength fighter, bracers for a hero who does not shoot). */
const WRONG_BUILD = -1;

/** 0 (does nothing for this hero) to about 1.5 (exactly what the build wants) for one effect of a worn item; WRONG_BUILD for the other build's. */
function effectWorth(pc: PlayerCharacter, p: PassiveEffect): number {
  const scores = toCreature(pc, { x: 0, y: 0 }).abilities;
  const wanted = (a: Ability): boolean => a === attackAbility(pc) || a === 'con';
  switch (p.type) {
    case 'setAbility': {
      const gain = abilityMod(Math.max(scores[p.ability], p.score)) - abilityMod(scores[p.ability]);
      // Strength and Dexterity are each worth nothing to a hero built on the other (a giant belt for an archer, gloves for a Strength fighter).
      return gain <= 0 ? 0 : wanted(p.ability) ? Math.min(1.5, 0.75 * gain) : p.ability === 'str' || p.ability === 'dex' ? WRONG_BUILD : 0.15;
    }
    case 'abilityBonus': {
      const after = Math.min(p.max ?? 20, scores[p.ability] + p.amount);
      const gain = abilityMod(Math.max(after, scores[p.ability])) - abilityMod(scores[p.ability]);
      return gain <= 0 ? 0 : wanted(p.ability) ? Math.min(1.5, 0.75 * gain) : 0.15;
    }
    // Bracers of Archery: only for a hero who shoots a longbow or shortbow.
    case 'bowDamage':
      return isArcher(toCreature(pc, { x: 0, y: 0 })) ? 1.2 : WRONG_BUILD;
    case 'unarmoredAcBonus':
      return !pc.equipped.armor && getItem(pc.equipped.offHand ?? '')?.kind !== 'shield' ? 1.2 : 0;
    // Spell bonuses (Rod of the Pact Keeper, Staff of Power, Wand of the War Mage, Robe of the Archmagi): the Rod is the Warlock's alone
    // (attunementBy); the rest weigh most for the heroes who cast, the Warlock and the Cleric first.
    case 'spellBonus':
    case 'spellAttackBonus':
      return pc.build.classId === 'warlock' || pc.build.classId === 'cleric' ? 1.5 : isSpellcaster(pc) ? 1.2 : 0;
    // Advantage on saves against spells: a spellcaster who stands in front weighs it as a plain defence.
    case 'magicResistance':
      return pc.build.classId === 'cleric' || pc.build.classId === 'warlock' ? 1.2 : 0.8;
    case 'unarmoredBaseAc':
      return pc.build.classId === 'warlock' ? 1.4 : 0.3;
    // Casters (Cleric, Warlock) have no +N armor or weapon to chase: Rings of Protection (HOUSE RULE +2/+3) and the Cloak weigh more for them.
    case 'acBonus':
      return pc.build.classId === 'cleric' || pc.build.classId === 'warlock' ? 1 + 0.5 * p.amount : 1;
    case 'saveBonus':
    case 'displacement':
    case 'maxHpBonus':
    case 'regeneration':
      return 1;
    // Summon items (17 of them, one family of four each): rare finds, so each weighs a fraction of the usual wonder (they must not crowd out gear for the build).
    case 'summonItem':
      // The Warlock, the weakest class (it runs out of Pact slots and hit points in room fights), is the one a spirit helps most.
      return pc.build.classId === 'warlock' ? 0.6 : 0.1;
    // Wands and staffs (charges that return on a long rest): the Warlock and the Cleric spend them where the other heroes have no spells at all.
    case 'castSpell':
      return pc.build.classId === 'warlock' ? 1.2 : pc.build.classId === 'cleric' ? 0.9 : isSpellcaster(pc) ? 0.7 : 0.3;
    default:
      return 0.6;
  }
}

/** The collar tier (0: none) the companion wears, or the hero carries for it. */
function collarTierHeld(pc: PlayerCharacter, companion: CompanionState): number {
  const ids = [companion.collar, ...pc.inventory.filter((s) => s.quantity > 0).map((s) => s.itemId)];
  return Math.max(0, ...ids.map((id) => (id ? (parseCollarId(id)?.tier ?? 0) : 0)));
}

/** The weight of one item for this hero (see LOOT_FIT). Always above zero, so every find stays possible. `companion`: the hero's travelling companion, for collars. */
export function lootFit(pc: PlayerCharacter, item: ItemDef, companion?: CompanionState): number {
  const f = LOOT_FIT;
  if (item.companionOnly) {
    const tier = parseCollarId(item.id)?.tier ?? 0;
    if (!companion) return f.collarNoCompanion;
    return tier > collarTierHeld(pc, companion) ? f.collarUpgrade : f.collarNoBetter;
  }
  // An item the hero cannot attune to (Holy Avenger for a non-Paladin, Dwarven Thrower for a non-Dwarf) is never worth finding.
  if (item.attunementBy && !canAttuneTo(pc, item)) return 0;
  const owned = pc.inventory.some((s) => s.itemId === item.id && s.quantity > 0);
  const cmp = compareItem(pc, item.id);
  let w = cmp ? (f.verdict[cmp.verdict] ?? 1) : owned ? f.verdict['owned']! : f.packItem;

  if (item.kind === 'weapon' && cmp?.verdict !== 'owned') {
    const kind = baseKind(item);
    const hands = [pc.equipped.mainHand, pc.equipped.offHand, pc.equipped.ranged].map((id) => (id ? getItem(id) : undefined)).filter((i): i is ItemDef => !!i?.weapon).map(baseKind);
    let fits = hands.includes(kind) ? f.weaponInHand : masteredKinds(pc).includes(kind) ? f.weaponMastered : f.weaponOther;
    const has = (t: PassiveEffect['type']): boolean => (item.passives ?? []).some((p) => p.type === t);
    // The Oathbow is for a hero who shoots; the Scimitar of Speed for one with a scimitar or light finesse blade in hand or a second weapon.
    const archer = isArcher(toCreature(pc, { x: 0, y: 0 }));
    const main = pc.equipped.mainHand ? getItem(pc.equipped.mainHand) : undefined;
    const blades = main?.weapon?.properties.includes('finesse') === true || (pc.equipped.offHand !== undefined && getItem(pc.equipped.offHand)?.kind === 'weapon');
    if (has('swornEnemy')) fits = archer ? f.weaponInHand : f.weaponOther * 0.05;
    if (has('bonusAttack')) fits = hands.includes(kind) ? f.weaponInHand : blades ? f.weaponMastered : f.weaponOther * 0.1;
    // The form of the weapon against the forms the hero fights with: a light blade for a two-weapon hero (for either hand, and for the second
    // when one is already carried), a two-handed weapon for a great-weapon hero, a finesse blade for a finesse user, a bow for an archer.
    const melee = !!item.weapon?.melee;
    const props = (i: ItemDef | undefined): string[] => i?.weapon?.properties ?? [];
    const lightItem = melee && props(item).includes('light');
    const offItem = pc.equipped.offHand ? getItem(pc.equipped.offHand) : undefined;
    const mainLight = props(main).includes('light') && !!main?.weapon?.melee;
    const dual = (mainLight && (offItem === undefined || offItem.kind === 'weapon')) || (offItem?.kind === 'weapon' && !!main?.weapon?.melee);
    if (lightItem && dual) fits = Math.max(fits, f.weaponInHand);
    if (melee && props(item).includes('twoHanded') && props(main).includes('twoHanded')) fits = Math.max(fits, f.weaponMastered);
    if (melee && props(item).includes('finesse') && (props(main).includes('finesse') || attackAbility(pc) === 'dex')) fits = Math.max(fits, f.weaponMastered);
    if (melee && !props(item).includes('twoHanded') && !lightItem && main?.weapon?.melee && !props(main).includes('twoHanded') && offItem?.kind === 'shield') fits = Math.max(fits, f.weaponMastered);
    if (!melee && archer && item.weapon && (item.baseId === 'longbow' || item.baseId === 'shortbow')) fits = Math.max(fits, f.weaponInHand);
    // An always-on enchantment is an upgrade the comparison's plain numbers may not show.
    const enchanted = (item.passives ?? []).some((p) => (p.type === 'weaponDamage' && !p.versus) || p.type === 'weaponCritDamage' || p.type === 'weaponBonus' || p.type === 'bonusAttack' || p.type === 'critExtra' || p.type === 'behead' || p.type === 'lifeStealing' || p.type === 'defender' || p.type === 'venom' || p.type === 'bladeLuck' || p.type === 'holyAura' || p.type === 'thrownDamage');
    if (enchanted && fits >= f.weaponMastered && cmp?.verdict !== 'unsuitable' && cmp?.verdict !== 'downgrade') w = Math.max(w, f.enchantedFloor);
    // The Oathbow has no +N, so next to a +3 bow it reads as a downgrade; for an archer it is still treasure.
    if (has('swornEnemy') && archer) w = Math.max(w, f.enchantedFloor);
    // A runed weapon: the base must suit the build (a bow for an archer, a blade otherwise, light blades for two weapons), and the
    // spell should be on the hero's own class list.
    const rune = (item.passives ?? []).find((p): p is Extract<PassiveEffect, { type: 'runedSpell' }> => p.type === 'runedSpell');
    if (rune) {
      const bow = item.weapon?.melee === false;
      if (bow && !archer && BOW_RUNE_SPELLS.has(rune.spellId)) fits *= 0.02;
      else if (bow !== archer) fits *= f.runedWrongStyle;
      else if (!bow && item.weapon?.properties.includes('light') && pc.equipped.offHand !== undefined && getItem(pc.equipped.offHand)?.kind === 'weapon') fits = Math.max(fits, f.weaponInHand);
      w *= f.runedShare * (rune.lists.includes(runeListOf(pc)) ? 1 : f.runedOtherList);
    }
    w *= fits;
  }

  // Runed armor: a share of the draw, lighter bases more often.
  if (item.kind === 'armor' && (item.passives ?? []).some((p) => p.type === 'runedArmor')) w *= f.runedArmorShare * armorLootWeight(item.baseId ?? item.id);

  // A shield with an effect of its own reads as a sidegrade next to a plain shield (same Armor Class). A ward against
  // arrows or spells is still worth having; a curse is not pushed.
  if (item.kind === 'shield' && cmp?.verdict === 'sidegrade' && (item.passives ?? []).some((p) => p.type === 'spellWard' || p.type === 'rangedAcBonus')) {
    w = Math.max(w, LOOT_FIT.enchantedFloor);
  }

  // Plain +N gear: upgrades are for the smith to sell, not for chests to push.
  if (isPlainBonus(item)) w *= f.plainShare;

  if (item.kind === 'wondrous' && !owned) {
    const effects = item.passives ?? [];
    if (effects.length > 0) {
      const best = Math.max(...effects.map((p) => effectWorth(pc, p)));
      // An effect for the other build counts for next to nothing, whatever the comparison says.
      w = best < 0 ? Math.min(w, 1) * f.uselessEffect : w * (best === 0 ? f.uselessEffect : best);
    }
    if (item.attunement && !attunedIds(pc).includes(item.id) && attunedIds(pc).length >= ATTUNEMENT_LIMIT) w *= f.noAttunementSlot;
  }
  return Math.max(w, 0.001);
}

/** lootFit for one hero as the function chestLoot takes; each item is judged once. */
export function lootFitFor(pc: PlayerCharacter, companion?: CompanionState): (item: ItemDef) => number {
  const seen = new Map<string, number>();
  return (item) => {
    let w = seen.get(item.id);
    if (w === undefined) {
      w = lootFit(pc, item, companion);
      seen.set(item.id, w);
    }
    return w;
  };
}

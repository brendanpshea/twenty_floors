import type { ItemRarity, PassiveEffect } from '../core/types';

/**
 * Buff and defense spells as data: what the spell does to the creature it is on, written once.
 *
 * Two things use an entry:
 *  - a potion (src/data/magicItems.ts builds "Potion of <name>" from it: the effects last `fights` fights, no concentration);
 *  - a spell cast in combat: an action with the effect token `buff:<id>` puts the same effects on its target, and ends
 *    them when the caster's concentration ends if `concentration` is true (see applyBuff in src/rules/combat.ts).
 * So a caster needs only a spell action carrying `buff:<id>`; nothing here is specific to potions.
 *
 * Effects follow the SRD 5.2.1 spell. `fights` turns the spell's duration into fights: up to 10 minutes is 1, an hour or
 * more is 3. What a spell does that the engine cannot express is noted on the entry.
 */
export interface BuffDef {
  id: string;
  /** The spell's name. */
  name: string;
  /** Spell level in the SRD. */
  level: number;
  /** True if the SRD spell needs concentration (a cast spell then ends with the caster's concentration). */
  concentration: boolean;
  /** How long a potion of it lasts, in fights. */
  fights: number;
  passives: PassiveEffect[];
  /** One sentence for the player; the potion adds how long it lasts. */
  summary: string;
  /** Rarity and whether a potion of it exists. Omitted: the spell is for casters only. */
  /** `name`: the bottle's own name (default "Potion of <spell>"). `shares`: the potion also works on the drinker's companion (ItemDef.sharesWithCompanion). */
  potion?: { rarity: ItemRarity; srdName?: string; name?: string; shares?: boolean };
}

const b = (d: BuffDef): BuffDef => d;

export const BUFFS: Record<string, BuffDef> = Object.fromEntries(
  [
    b({ id: 'bless', name: 'Bless', level: 1, concentration: true, fights: 1, passives: [{ type: 'bless' }], summary: 'Adds 1d4 to your attack rolls and saving throws.', potion: { rarity: 'uncommon', shares: true } }),
    b({ id: 'shield_of_faith', name: 'Shield of Faith', level: 1, concentration: true, fights: 1, passives: [{ type: 'acBonus', amount: 2 }], summary: '+2 Armor Class.', potion: { rarity: 'uncommon' } }),
    // 2d4 + 4 Temporary Hit Points; the average is given.
    b({ id: 'false_life', name: 'False Life', level: 1, concentration: false, fights: 1, passives: [{ type: 'tempHp', amount: 9 }], summary: '9 temporary hit points.', potion: { rarity: 'uncommon' } }),
    b({ id: 'longstrider', name: 'Longstrider', level: 1, concentration: false, fights: 3, passives: [{ type: 'speedBonus', cells: 2 }], summary: '+10 ft speed.', potion: { rarity: 'uncommon' } }),
    // Attack disadvantage by the attacker's type is the `ward_<type>` flags; combat.ts also makes the holder immune to being Charmed or Frightened by those types (and gives advantage on saves against such effects already on it). Not kept: possession.
    b({ id: 'protection', name: 'Protection from Evil and Good', level: 1, concentration: true, fights: 1, passives: [{ type: 'wardVersus', versus: ['aberration', 'celestial', 'elemental', 'fey', 'fiend', 'undead'] }], summary: 'Aberrations, celestials, elementals, fey, fiends and undead attack with disadvantage and cannot charm or frighten you.', potion: { rarity: 'uncommon', shares: true } }),
    b({ id: 'aid', name: 'Aid', level: 2, concentration: false, fights: 3, passives: [{ type: 'maxHpBonus', flat: 5 }], summary: 'Raises your hit points and their maximum by 5.', potion: { rarity: 'uncommon' } }),
    b({ id: 'blur', name: 'Blur', level: 2, concentration: true, fights: 1, passives: [{ type: 'attackersDisadvantage' }], summary: 'Attacks against you have disadvantage.', potion: { rarity: 'uncommon' } }),
    // Armor Class cannot be less than 17.
    b({ id: 'barkskin', name: 'Barkskin', level: 2, concentration: false, fights: 3, passives: [{ type: 'minimumAc', ac: 17 }], summary: 'Armor Class is at least 17.', potion: { rarity: 'uncommon' } }),
    // Size grows one category, advantage on Strength saves (and checks, which the engine does not roll), +1d4 weapon
    // damage. Not kept: the larger space and reach; the creature is drawn half again as big. This is the SRD Potion of Growth.
    b({ id: 'enlarge', name: 'Enlarge', level: 2, concentration: true, fights: 1, passives: [{ type: 'sizeUp' }, { type: 'bonusWeaponDice', dice: '1d4' }, { type: 'saveAdvantage', ability: 'str' }], summary: '+1d4 weapon damage and advantage on Strength saves.', potion: { rarity: 'uncommon', srdName: 'Potion of Growth' } }),
    // Speed doubled, +2 AC, advantage on Dexterity saves, one extra weapon attack each turn (the SRD's extra action,
    // which may also be Dash, Disengage, Hide or Utilize). Not kept: the lethargy when it ends. This is the SRD Potion of Speed.
    b({ id: 'haste', name: 'Haste', level: 3, concentration: true, fights: 1, passives: [{ type: 'speedMultiplier', factor: 2 }, { type: 'acBonus', amount: 2 }, { type: 'saveAdvantage', ability: 'dex' }, { type: 'extraAttack' }], summary: 'Double speed, +2 Armor Class, advantage on Dexterity saves, one extra weapon attack each turn.', potion: { rarity: 'veryRare', srdName: 'Potion of Speed' } }),
    // Runed armor only (no potion): the cantrip and two spells the SRD gives no potion here.
    b({ id: 'blade_ward', name: 'Blade Ward', level: 0, concentration: false, fights: 1, passives: [{ type: 'attackRollPenalty', dice: '1d4' }], summary: 'Attack rolls against you subtract 1d4.' }),
    // The 5 temporary hit points and 5 cold damage to a melee attacker (15 and 15 cast at level 3). Simplified: the cold applies whether or not the temporary hit points are left.
    b({ id: 'armor_of_agathys', name: 'Armor of Agathys', level: 1, concentration: false, fights: 1, passives: [{ type: 'tempHp', amount: 5 }, { type: 'retaliate', dice: '5', damageType: 'cold', name: 'Armor of Agathys' }], summary: '5 temporary hit points; a creature that hits you in melee takes 5 cold damage.' }),
    b({ id: 'armor_of_agathys_2', name: 'Armor of Agathys', level: 2, concentration: false, fights: 1, passives: [{ type: 'tempHp', amount: 10 }, { type: 'retaliate', dice: '10', damageType: 'cold', name: 'Armor of Agathys' }], summary: '10 temporary hit points; a creature that hits you in melee takes 10 cold damage.' }),
    b({ id: 'armor_of_agathys_4', name: 'Armor of Agathys', level: 4, concentration: false, fights: 1, passives: [{ type: 'tempHp', amount: 20 }, { type: 'retaliate', dice: '20', damageType: 'cold', name: 'Armor of Agathys' }], summary: '20 temporary hit points; a creature that hits you in melee takes 20 cold damage.' }),
    b({ id: 'armor_of_agathys_5', name: 'Armor of Agathys', level: 5, concentration: false, fights: 1, passives: [{ type: 'tempHp', amount: 25 }, { type: 'retaliate', dice: '25', damageType: 'cold', name: 'Armor of Agathys' }], summary: '25 temporary hit points; a creature that hits you in melee takes 25 cold damage.' }),
    b({ id: 'armor_of_agathys_3', name: 'Armor of Agathys', level: 3, concentration: false, fights: 1, passives: [{ type: 'tempHp', amount: 15 }, { type: 'retaliate', dice: '15', damageType: 'cold', name: 'Armor of Agathys' }], summary: '15 temporary hit points; a creature that hits you in melee takes 15 cold damage.' }),
    // Resistance to one energy type (combat.ts picks the type the enemies deal most, fire as a fallback; fire here is that fallback).
    b({ id: 'protection_from_energy', name: 'Protection from Energy', level: 3, concentration: true, fights: 1, passives: [{ type: 'resistance', damageType: 'fire' }], summary: 'Resistance to one energy type.' }),
    // Nothing paralyzes, restrains, grapples or slows you (every source, not only magic: HOUSE RULE, simpler than tracking what is magical); a grapple already on you falls away, and difficult terrain costs no extra movement.
    b({ id: 'freedom_of_movement', name: 'Freedom of Movement', level: 4, concentration: false, fights: 1, passives: [{ type: 'conditionImmunity', condition: 'paralyzed' }, { type: 'conditionImmunity', condition: 'restrained' }, { type: 'conditionImmunity', condition: 'grappled' }, { type: 'conditionImmunity', condition: 'slowed' }, { type: 'freedom' }], summary: 'Cannot be paralyzed, restrained, grappled or slowed. Grapples fall away and difficult terrain costs no extra movement.', potion: { rarity: 'rare', shares: true } }),
    // Warm shield: resistance to cold; a creature that hits you with a melee attack takes 2d8 fire. (The chill shield is the mirror image and is not offered.)
    b({ id: 'fire_shield', name: 'Fire Shield', level: 4, concentration: false, fights: 1, passives: [{ type: 'resistance', damageType: 'cold' }, { type: 'retaliate', dice: '2d8', damageType: 'fire' }], summary: 'Cold resistance. Creatures that hit you in melee take 2d8 fire damage.', potion: { rarity: 'rare' } }),
    // Three duplicates; a hit is turned onto one of them on a d6 roll of 3 or higher for any duplicate left.
    // Fly: the flight passive (narrow flight, and the hero may be aloft: src/rules/flight.ts). Concentration; the spell's flight is not the Winged Boots' charge.
    b({ id: 'fly', name: 'Fly', level: 3, concentration: true, fights: 1, passives: [{ type: 'flight' }], summary: 'Fly: rise out of the reach of melee foes (free Take Off). Concentration.' }),
    b({ id: 'mirror_image', name: 'Mirror Image', level: 2, concentration: false, fights: 1, passives: [{ type: 'mirrorImage', images: 3 }], summary: 'Three illusory duplicates can take hits meant for you.', potion: { rarity: 'uncommon' } }),
    // The first time you would drop to 0 hit points you drop to 1 instead, and the spell ends.
    b({ id: 'death_ward', name: 'Death Ward', level: 4, concentration: false, fights: 3, passives: [{ type: 'deathWard' }], summary: 'The first time you would drop to 0 hit points, you drop to 1 instead.', potion: { rarity: 'rare' } }),
    // Invisible while still attacking: advantage on your attacks, disadvantage on attacks against you. Not kept: being
    // untargetable by effects that need sight. The creature is drawn see-through.
    b({ id: 'greater_invisibility', name: 'Greater Invisibility', level: 4, concentration: true, fights: 1, passives: [{ type: 'unseen' }, { type: 'attackAdvantage' }, { type: 'attackersDisadvantage' }], summary: 'Invisible: your attacks have advantage, attacks against you have disadvantage.', potion: { rarity: 'rare' } }),
    // The Giant Ape form (the strongest Beast the SRD offers a level 7 caster): its statistics and attacks replace yours,
    // and its hit points sit on top of yours as temporary hit points; the form ends when they are gone. You keep your own
    // hit points. Not kept: the target's saving throw (it is only ever cast on the willing here).
    b({ id: 'polymorph', name: 'Polymorph', level: 4, concentration: true, fights: 3, passives: [{ type: 'polymorph', monsterId: 'giant_ape' }], summary: 'Become a Giant Ape: its attacks and extra hit points, until they are beaten down.', potion: { rarity: 'veryRare' } }),
    // HOUSE RULE (Shapechange, SRD 9th level, concentration up to 1 hour = 3 fights): a transformation with a form of its own per spell (src/data/shapeForms.ts).
    // The hero takes the form's Armor Class, Strength, Dexterity, Constitution, speed, size, attacks and other actions, resistances and immunities, and the form's hit
    // points as temporary hit points; it keeps its own hit points, Intelligence, Wisdom, Charisma, proficiency bonus (the higher) and save proficiencies. It cannot cast
    // spells in the form (simpler than the SRD, which lets a Shapechanger keep casting). The form ends when its temporary hit points are gone, when concentration
    // ends (a failed Constitution save: advantage in the form) or after 3 fights. Not kept: Legendary Actions and Resistance, flight.
    b({ id: 'shapechange_death_knight', name: 'Death Knight Form', level: 9, concentration: true, fights: 3, passives: [{ type: 'polymorph', monsterId: 'death_knight', keepMind: true }], summary: 'Become a Death Knight: its blade, dread and extra hit points. No spells in the form.' }),
    b({ id: 'shapechange_balor', name: 'Balor Form', level: 9, concentration: true, fights: 3, passives: [{ type: 'polymorph', monsterId: 'balor', keepMind: true }], summary: 'Become a Balor: whip, lightning blade, fire aura and extra hit points. No spells in the form.' }),
    b({ id: 'shapechange_pit_fiend', name: 'Pit Fiend Form', level: 9, concentration: true, fights: 3, passives: [{ type: 'polymorph', monsterId: 'pit_fiend', keepMind: true }], summary: 'Become a Pit Fiend: four attacks, hellfire, fear aura and extra hit points. No spells in the form.' }),
    // HOUSE RULE (Dawnfire Domain): the gold dragon form.
    b({ id: 'dawn_wyrm_form', name: 'Dawn Wyrm Form', level: 9, concentration: true, fights: 3, passives: [{ type: 'polymorph', monsterId: 'adult_gold_dragon', keepMind: true }], summary: 'Become an adult gold dragon: claws, fire breath and extra hit points. No spells in the form.' }),
    b({ id: 'stoneskin', name: 'Stoneskin', level: 4, concentration: true, fights: 3, passives: [{ type: 'resistance', damageType: 'bludgeoning' }, { type: 'resistance', damageType: 'piercing' }, { type: 'resistance', damageType: 'slashing' }], summary: 'Half damage from bludgeoning, piercing and slashing.', potion: { rarity: 'rare' } }),
    // The 30-foot aura is applied to the caster and the allies near it when cast (action token `buffAllies`). Not kept: a fallen ally regaining 1 hit point.
    b({ id: 'aura_of_life', name: 'Aura of Life', level: 4, concentration: true, fights: 1, passives: [{ type: 'resistance', damageType: 'necrotic' }], summary: 'Resistance to necrotic damage for you and allies near you.' }),
  ].map((d) => [d.id, d]),
);

export const getBuff = (id: string): BuffDef | undefined => BUFFS[id];

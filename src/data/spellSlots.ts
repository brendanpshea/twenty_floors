/**
 * Spell slot tables as data. Row `level - 1` lists the slots per spell level: [level 1, level 2, ...] (a short row means
 * no slots of the higher levels). A class points `ClassDef.spellSlots` at one of these.
 */

/** SRD 5.2.1 Paladin and Ranger ("half casters"): "Spell Slots per Spell Level" for class levels 1 to 20. */
export const HALF_CASTER_SLOTS: readonly (readonly number[])[] = [
  [2], // 1
  [2], // 2
  [3], // 3
  [3], // 4
  [4, 2], // 5
  [4, 2], // 6
  [4, 3], // 7
  [4, 3], // 8
  [4, 3, 2], // 9
  [4, 3, 2], // 10
  [4, 3, 3], // 11
  [4, 3, 3], // 12
  [4, 3, 3, 1], // 13
  [4, 3, 3, 1], // 14
  [4, 3, 3, 2], // 15
  [4, 3, 3, 2], // 16
  [4, 3, 3, 3, 1], // 17
  [4, 3, 3, 3, 1], // 18
  [4, 3, 3, 3, 2], // 19
  [4, 3, 3, 3, 2], // 20
];

/** One-third casters (the Wizard Knight): "Spell Slots per Spell Level" for fighter levels 1 to 20 (none before level 3). */
export const THIRD_CASTER_SLOTS: readonly (readonly number[])[] = [
  [], // 1
  [], // 2
  [2], // 3
  [3], // 4
  [3], // 5
  [3], // 6
  [4, 2], // 7
  [4, 2], // 8
  [4, 2], // 9
  [4, 3], // 10
  [4, 3], // 11
  [4, 3], // 12
  [4, 3, 2], // 13
  [4, 3, 2], // 14
  [4, 3, 2], // 15
  [4, 3, 3], // 16
  [4, 3, 3], // 17
  [4, 3, 3], // 18
  [4, 3, 3, 1], // 19
  [4, 3, 3, 1], // 20
];

/** SRD 5.2.1 Cleric ("full caster"): "Spell Slots per Spell Level" for class levels 1 to 20. */
export const FULL_CASTER_SLOTS: readonly (readonly number[])[] = [
  [2], // 1
  [3], // 2
  [4, 2], // 3
  [4, 3], // 4
  [4, 3, 2], // 5
  [4, 3, 3], // 6
  [4, 3, 3, 1], // 7
  [4, 3, 3, 2], // 8
  [4, 3, 3, 3, 1], // 9
  [4, 3, 3, 3, 2], // 10
  [4, 3, 3, 3, 2, 1], // 11
  [4, 3, 3, 3, 2, 1], // 12
  [4, 3, 3, 3, 2, 1, 1], // 13
  [4, 3, 3, 3, 2, 1, 1], // 14
  [4, 3, 3, 3, 2, 1, 1, 1], // 15
  [4, 3, 3, 3, 2, 1, 1, 1], // 16
  [4, 3, 3, 3, 2, 1, 1, 1, 1], // 17
  [4, 3, 3, 3, 3, 1, 1, 1, 1], // 18
  [4, 3, 3, 3, 3, 2, 1, 1, 1], // 19
  [4, 3, 3, 3, 3, 2, 2, 1, 1], // 20
];

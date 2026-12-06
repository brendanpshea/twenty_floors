import type { Ability, AbilityScores, BuildPreset, ChoiceOption, ChoiceSlot, ClassInfo, ItemStack, ResourcePool, RiderDef, Skill, SubclassInfo } from '../core/types';
import { FIGHTER_LEVELS, FIGHTER_MAX_LEVEL, fighterFlagsUpTo, fighterLevel, type FighterSubclass } from '../data/fighter';
import { THIRD_CASTER_SLOTS } from '../data/spellSlots';
import { makeRanger } from './rangerClass';
import { buildPaladin } from '../data/paladin';
import { buildCleric } from '../data/cleric';
import { buildWarlock } from '../data/warlock';
import { slotPools } from './slots';
import { castingAbilityFor, defaultAbilityPlan } from '../core/abilityPlan';
import { getItem } from './items';
import { getSpell } from './spells';

export interface ClassFeature {
  level: number;
  name: string;
  summary: string;
  /** From this level the hero has an automatic rider (Divine Smite, Hunter's Mark). A later feature with the same rider `id` replaces it. */
  rider?: RiderDef;
  /** From this level the hero has expertise (double proficiency) in these skills, if trained in them. Counts in Stealth, Perception, trap checks and Haggling. */
  expertise?: Skill[];
  /** From this level the hero can call a dispersed companion back between fights, paying `slotLevel` (lowest slot of at least that level) and/or one use of `usesPool` (a resourcesAt pool). */
  recall?: { slotLevel?: number; usesPool?: string };
  /** HOUSE RULE "Beast Bond": from this level the companion gains a level with each of the hero's (see bondLevelAt in companion.ts). */
  companionBond?: true;
  /** HOUSE RULE "Stalker": the stealth contest also runs in boss encounters for this hero (it can surprise bosses and open with an Ambush turn). Everyone else meets bosses always alert. */
  ambushBosses?: true;
  /** HOUSE RULE "Prepared Hunter" (Ranger), "Vigil" (Paladin): the hero can cast its `prep` spells out of combat (src/rules/prepare.ts); they take effect as the next fight starts, at no action cost. */
  precast?: true;
  /** Only for heroes of this subclass (see `ClassDef.subclasses`); absent: every subclass. */
  subclass?: string;
}

/** Spellcasting a subclass brings (the Wizard Knight): replaces the class-level fields of the same names. */
export interface SubclassCasting {
  castingAbility: Ability;
  spellSlots: readonly (readonly number[])[];
  preparedSpells: PreparedSpell[];
}

/** A spell the class always has prepared from `level` on (no picking). It is implemented in IMPLEMENTED_SPELL_IDS (src/rules/spells.ts). */
export interface PreparedSpell {
  /** Class level at which it becomes prepared. */
  level: number;
  spellId: string;
  /** Show it on the action bar. Otherwise it is listed under the "More" menu. */
  bar?: boolean;
  /**
   * Spells of one group share the bar: only the `keep` highest-level ones the hero has are shown on it, the rest go under "More"
   * (the Ranger's conjurations: the bar stays at three spell buttons).
   */
  barGroup?: { id: string; keep: number };
  /**
   * A "prep" spell: with the class's `precast` feature the hero can cast it out of combat, before a fight, and it takes effect as the
   * fight starts (src/rules/prepare.ts). The explore bar lists these, concentration spells first, then by spell level.
   */
  prep?: true;
  /**
   * Mystic Arcanum (Warlock): the spell takes no slot; it is cast once per long rest from the pool named here (a `resourcesAt` pool, which holds one use).
   */
  arcanum?: string;
}

export interface StartingKit {
  id: string;
  name: string;
  description: string;
  items: ItemStack[];
  equipped: { mainHand?: string; offHand?: string; ranged?: string; armor?: string };
  /** Weapon kinds (base item ids) the hero knows masteries for (SRD 5.2: three at level 1). */
  masteredKinds: string[];
}

/** Data-driven class. Adding a class means adding an entry to CLASSES. */
export interface ClassDef {
  /**
   * Subclasses offered on the class card at creation (features still start at their SRD level, usually 3). The pick is
   * stored in `build.choices['subclass']`; when absent, the first entry is used (old saves: Champion).
   */
  subclasses?: SubclassInfo[];
  /**
   * Which starting kit each level-1 fighting style gets (style id -> kit id). Styles missing here fall back to the kit
   * whose equipment fits the style (see `styleKitCandidates`), so a class needs no mapping if its kits are coherent.
   */
  styleKits?: Record<string, string>;
  id: string;
  name: string;
  description: string;
  hitDie: number;
  primaryAbilities: Ability[];
  saves: Ability[];
  skillChoices: { count: number; from: Skill[] };
  recommendedAbilities: AbilityScores;
  /** Coherent starting builds; the first is the default (Quick start) and matches `recommendedAbilities`. */
  presets: BuildPreset[];
  maxLevel: number;
  /** Choices made at level 1, including the kit choice (options mirror `kits`). */
  choices: ChoiceSlot[];
  kits: StartingKit[];
  /** Choices offered when reaching a level (key: new level). */
  levelChoices: Record<number, ChoiceSlot[]>;
  features: ClassFeature[];
  /** Resource pools at a given level. */
  resourcesAt(level: number): Record<string, ResourcePool>;
  /** Resource key -> uses regained on a short rest, for pools that refresh partially. */
  shortRestRecovery: Record<string, number>;
  /** Hidden combat flags at a level (see util.hasFlag). `subclass` is the resolved subclass id (see `classFor`). */
  flagsAt(level: number, subclass?: string): string[];
  /**
   * Spellcasting that comes with a subclass, by subclass id. When the hero's subclass has an entry, its fields replace
   * `castingAbility`, `spellSlots` and `preparedSpells`. Read it through `classFor(build)` / `classCasting`, not directly.
   */
  subclassCasting?: Record<string, SubclassCasting>;
  /** Resource pools a subclass adds at a level (the Bound Blade's Brand): merged over `resourcesAt` when the class is resolved for it. */
  subclassResources?: Record<string, (level: number) => Record<string, ResourcePool>>;
  /** Attacks made with one Attack action (Extra Attack). */
  attacksAt?(level: number): number;
  /** Weapon kinds whose mastery property can be used at a level. */
  weaponMasteriesAt?(level: number): number;
  /**
   * Spell slots: row `level - 1` is [level 1 slots, level 2 slots, ...] (e.g. HALF_CASTER_SLOTS in src/data/spellSlots.ts).
   * Slots become the resource pools `slot1`, `slot2`... (long rest) and are shown as pips in the hero panel.
   */
  spellSlots?: readonly (readonly number[])[];
  /** Pact Magic (Warlock): the slots come back on a SHORT rest (and a long one) instead of only a long rest. */
  pactMagic?: boolean;
  /** Spellcasting ability: the DC and attack of the prepared spells (casterFor). */
  castingAbility?: Ability;
  /** Fixed prepared spells, cast with slots. No picking. */
  preparedSpells?: PreparedSpell[];
}

/** The subclass id a hero of this class has: the pick in `choices['subclass']` when it is one of the class's, else the first (old saves: Champion). Undefined for a class without subclasses. */
export function subclassOf(def: ClassDef, choices: Record<string, string> | undefined): string | undefined {
  const subs = def.subclasses;
  if (!subs || subs.length === 0) return undefined;
  const picked = choices?.['subclass'];
  return subs.find((s) => s.id === picked)?.id ?? (subs[0] as { id: string }).id;
}

const resolved = new Map<ClassDef, Map<string, ClassDef>>();

/**
 * The class as one subclass plays it: features and level choices of other subclasses dropped, flags for the subclass, and the
 * subclass's spellcasting (`subclassCasting`) in place of the class-level one. A class without subclasses is returned as is.
 * Every reader that works from a build should use `classFor(build)`, which calls this.
 */
export function resolveClass(def: ClassDef, subclass: string | undefined): ClassDef {
  if (!def.subclasses || subclass === undefined) return def;
  let byId = resolved.get(def);
  if (!byId) resolved.set(def, (byId = new Map()));
  const cached = byId.get(subclass);
  if (cached) return cached;
  const cast = def.subclassCasting?.[subclass];
  const extraPools = def.subclassResources?.[subclass];
  const levelChoices: Record<number, ChoiceSlot[]> = {};
  for (const [lvl, slots] of Object.entries(def.levelChoices)) levelChoices[Number(lvl)] = slots.filter((s) => s.subclass === undefined || s.subclass === subclass);
  const out: ClassDef = {
    ...def,
    features: def.features.filter((f) => f.subclass === undefined || f.subclass === subclass),
    levelChoices,
    flagsAt: (level) => def.flagsAt(level, subclass),
    ...(extraPools ? { resourcesAt: (level: number) => ({ ...def.resourcesAt(level), ...extraPools(level) }) } : {}),
    ...(cast ? { castingAbility: cast.castingAbility, spellSlots: cast.spellSlots, preparedSpells: cast.preparedSpells } : {}),
  };
  byId.set(subclass, out);
  return out;
}

/** The class of a build (or any `{ classId, choices }`) resolved for its subclass; undefined for an unknown class. */
export function classFor(build: { classId: string; choices?: Record<string, string> }): ClassDef | undefined {
  const def = getClass(build.classId);
  return def ? resolveClass(def, subclassOf(def, build.choices)) : undefined;
}

/** What a hero's class (and subclass) gives for spellcasting: the subclass's own when it has one, else the class's. */
export function classCasting(def: ClassDef, subclass: string | undefined): { castingAbility?: Ability; spellSlots?: readonly (readonly number[])[]; preparedSpells?: PreparedSpell[] } {
  const r = resolveClass(def, subclass);
  return { ...(r.castingAbility ? { castingAbility: r.castingAbility } : {}), ...(r.spellSlots ? { spellSlots: r.spellSlots } : {}), ...(r.preparedSpells ? { preparedSpells: r.preparedSpells } : {}) };
}

/** Slot counts of a class at a level ([] without slots). */
export function slotRowAt(def: ClassDef, level: number): readonly number[] {
  const t = def.spellSlots;
  if (!t || t.length === 0) return [];
  return t[Math.max(0, Math.min(t.length, Math.floor(level)) - 1)] ?? [];
}

/** Everything a class gives as resource pools at a level: its own plus the spell slots. */
export function classResources(def: ClassDef, level: number): Record<string, ResourcePool> {
  const slots = slotPools(slotRowAt(def, level));
  if (def.pactMagic) for (const [key, pool] of Object.entries(slots)) slots[key] = { ...pool, name: `Pact slots (level ${key.slice(4)})`, refresh: 'shortRest' };
  return { ...def.resourcesAt(level), ...slots };
}

/** Riders active at a level, one per id (the highest-level declaration wins). */
export function ridersAt(def: ClassDef, level: number): RiderDef[] {
  const out = new Map<string, RiderDef>();
  for (const f of [...def.features].sort((a, b) => a.level - b.level)) if (f.rider && f.level <= level) out.set(f.rider.id, f.rider);
  return [...out.values()];
}

/** Skills the class gives expertise in at a level (it only counts for trained skills). */
export function expertiseAt(def: ClassDef, level: number): Skill[] {
  return [...new Set(def.features.filter((f) => f.level <= level).flatMap((f) => f.expertise ?? []))];
}

/** The recall a class feature gives at a level (the highest-level declaration wins), or undefined. */
export function recallAt(def: ClassDef, level: number): { slotLevel?: number; usesPool?: string } | undefined {
  return def.features.filter((f) => f.level <= level && f.recall).map((f) => f.recall as { slotLevel?: number; usesPool?: string }).pop();
}

/** Whether a class feature flag (`ambushBosses`, `precast`) is active at a level. */
export function hasClassFeature(def: ClassDef, level: number, flag: 'ambushBosses' | 'precast'): boolean {
  return def.features.some((f) => f.level <= level && f[flag] === true);
}

/** Prepared spells at a level, in declaration order. */
export function preparedAt(def: ClassDef, level: number): PreparedSpell[] {
  return (def.preparedSpells ?? []).filter((p) => p.level <= level);
}

export const FIGHTING_STYLES: ChoiceOption[] = [
  { id: 'defense', name: 'Defense', description: '+1 AC while wearing armor.' },
  { id: 'archery', name: 'Archery', description: '+2 to attack rolls with ranged weapons.' },
  { id: 'dueling', name: 'Dueling', description: '+2 damage with a one-handed melee weapon and no other weapon.' },
  {
    id: 'greatWeaponFighting',
    name: 'Great Weapon Fighting',
    description: 'Treat a 1 or 2 on a damage die as a 3 with a two-handed melee weapon.',
  },
  {
    id: 'twoWeaponFighting',
    name: 'Two-Weapon Fighting',
    // HOUSE RULE: off-hand die one size larger and +1 AC while holding two weapons (see character.ts).
    description: 'Add your ability modifier to off-hand damage. Off-hand die one size larger. +1 AC while holding two weapons.',
  },
];

const SPELL_NAMES = (id: string): string => getSpell(id)?.name ?? id;
const ABILITY_NAMES: Record<Ability, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
const ABILITY_ORDER: Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/** Every Ability Score Improvement option: +2 to one score or +1 to two (ids "str+2" and "str+1,dex+1"). */
export function asiOptions(): ChoiceOption[] {
  const out: ChoiceOption[] = ABILITY_ORDER.map((a) => ({ id: `${a}+2`, name: `+2 ${ABILITY_NAMES[a]}`, description: `${ABILITY_NAMES[a]} +2 (max 20).` }));
  for (let i = 0; i < ABILITY_ORDER.length; i++) {
    for (let j = i + 1; j < ABILITY_ORDER.length; j++) {
      const a = ABILITY_ORDER[i] as Ability;
      const b = ABILITY_ORDER[j] as Ability;
      out.push({ id: `${a}+1,${b}+1`, name: `+1 ${ABILITY_NAMES[a]}, +1 ${ABILITY_NAMES[b]}`, description: `${ABILITY_NAMES[a]} and ${ABILITY_NAMES[b]} +1 each (max 20).` });
    }
  }
  return out;
}

export const ASI_LEVELS: readonly number[] = FIGHTER_LEVELS.filter((r) => r.abilityScoreImprovement).map((r) => r.level);
export const asiKey = (level: number): string => `asi${level}`;
export const MASTERY_LEVELS: readonly number[] = FIGHTER_LEVELS.filter((r, i, a) => r.level > 1 && r.weaponMasteries > (a[i - 1]?.weaponMasteries ?? 0)).map((r) => r.level);
export const masteryKey = (level: number): string => `mastery${level}`;

/** Static slots per level: the ASI, the second fighting style (7) and the Epic Boon (19). Mastery slots are dynamic (character.ts). */
function fighterLevelChoices(): Record<number, ChoiceSlot[]> {
  const out: Record<number, ChoiceSlot[]> = {};
  for (const level of ASI_LEVELS) out[level] = [{ key: asiKey(level), name: 'Ability Score Improvement', options: asiOptions() }];
  out[7] = [
    {
      key: 'fightingStyle2',
      name: 'Additional Fighting Style',
      group: 'fightingStyle',
      subclass: 'champion',
      options: FIGHTING_STYLES.map((o) => ({ ...o })),
    },
  ];
  out[19] = [
    {
      key: 'epicBoon',
      name: 'Epic Boon',
      options: [
        {
          id: 'combatProwess',
          name: 'Boon of Combat Prowess',
          description: 'Peerless Aim: once per turn, a missed attack hits instead. Also +1 to Strength or Dexterity, whichever is higher (max 30).',
        },
        {
          id: 'improvement',
          name: 'Ability Score Improvement',
          description: 'Raise Strength or Dexterity, whichever is higher, by 2 (max 20).',
        },
      ],
    },
  ];
  return out;
}

/** Summaries where this game differs from the SRD wording in src/data/fighter.ts (automation, missing rules). */
const SUMMARY_OVERRIDES: Record<string, string> = {
  'Ability Score Improvement': 'Raise one ability score by 2 or two by 1 (max 20).',
  'Weapon Mastery': 'Use the mastery property of three weapon kinds (more at levels 4, 10 and 16).',
  Indomitable:
    'Reroll a failed save with a bonus equal to your fighter level. Used automatically against effects that cost your turn or deal heavy damage. Returns on a long rest.',
  'Tactical Master': 'Mastered weapons can use Push, Sap or Slow instead of their own property. Chosen automatically; Graze weapons use Sap.',
  'Champion: Remarkable Athlete': 'Advantage on initiative. After a critical hit, move half your speed without provoking attacks.',
  'Champion: Heroic Warrior': 'Gain Heroic Inspiration at the start of any combat turn you lack it.',
  'Champion: Survivor': 'While bloodied and standing, regain 5 + Constitution modifier hit points at the start of each turn.',
  'Epic Boon': 'Boon of Combat Prowess, or an Ability Score Improvement.',
};

/** Features by level straight from the data table, minus Tactical Mind (it needs ability checks, which this game does not have). */
function fighterFeatures(): ClassFeature[] {
  const out: ClassFeature[] = [];
  for (const row of FIGHTER_LEVELS) {
    for (const f of row.features) {
      if (f.name === 'Tactical Mind') continue;
      out.push({ level: row.level, name: f.name, summary: SUMMARY_OVERRIDES[f.name] ?? f.summary, ...(f.subclass ? { subclass: f.subclass } : {}) });
    }
  }
  return out;
}

/** General hero rule shown with every class. */
export const LAST_STAND_SUMMARY = 'Last Stand: once per floor, damage that would drop you to 0 HP leaves you at 1 instead.';

const SECOND_WIND = 'secondWind';
const ACTION_SURGE = 'actionSurge';
const INDOMITABLE = 'indomitable';

const KITS: StartingKit[] = [
  {
    id: 'a',
    name: 'Sword and Shield',
    description: 'Chain mail, longsword, shield and 4 javelins.',
    items: [
      { itemId: 'chain_mail', quantity: 1 },
      { itemId: 'longsword', quantity: 1 },
      { itemId: 'shield', quantity: 1 },
      { itemId: 'javelin', quantity: 4 },
    ],
    equipped: { armor: 'chain_mail', mainHand: 'longsword', offHand: 'shield' },
    masteredKinds: ['longsword', 'javelin', 'shortsword'],
  },
  {
    id: 'b',
    name: 'Greatsword',
    description: 'Chain mail, greatsword and 4 javelins.',
    items: [
      { itemId: 'chain_mail', quantity: 1 },
      { itemId: 'greatsword', quantity: 1 },
      { itemId: 'javelin', quantity: 4 },
    ],
    equipped: { armor: 'chain_mail', mainHand: 'greatsword' },
    masteredKinds: ['greatsword', 'javelin', 'longsword'],
  },
  {
    id: 'c',
    name: 'Archer',
    // HOUSE RULE: archers carry a shield (the off-hand shield counts while shooting); two-weapon kits do not.
    description: 'Scale mail, shield, longbow and shortsword.',
    items: [
      { itemId: 'scale_mail', quantity: 1 },
      { itemId: 'longbow', quantity: 1 },
      { itemId: 'shortsword', quantity: 1 },
      { itemId: 'shield', quantity: 1 },
    ],
    equipped: { armor: 'scale_mail', mainHand: 'shortsword', offHand: 'shield', ranged: 'longbow' },
    masteredKinds: ['longbow', 'shortsword', 'scimitar'],
  },
  {
    id: 'd',
    name: 'Two Blades',
    description: 'Scale mail, scimitar, shortsword and 4 javelins.',
    items: [
      { itemId: 'scale_mail', quantity: 1 },
      { itemId: 'scimitar', quantity: 1 },
      { itemId: 'shortsword', quantity: 1 },
      { itemId: 'javelin', quantity: 4 },
    ],
    equipped: { armor: 'scale_mail', mainHand: 'shortsword', offHand: 'scimitar' },
    masteredKinds: ['scimitar', 'shortsword', 'javelin'],
  },
];

/**
 * The Wizard Knight's spells: Intelligence, third-caster slots, a fixed list (all in IMPLEMENTED_SPELL_IDS, all on the SRD Wizard list). Bar: Fire Bolt,
 * Magic Missile, and Fireball once it arrives; the rest sit under "More". Shield is a reaction, cast automatically.
 */
const WIZARD_KNIGHT_CASTING: SubclassCasting = {
  castingAbility: 'int',
  spellSlots: THIRD_CASTER_SLOTS,
  preparedSpells: [
    // Level 3: the cantrips and level 1 spells.
    { level: 3, spellId: 'fire_bolt', bar: true },
    { level: 3, spellId: 'shocking_grasp' },
    { level: 3, spellId: 'shield' },
    { level: 3, spellId: 'magic_missile', bar: true },
    // Level 2 slots (class level 7).
    { level: 7, spellId: 'scorching_ray' },
    { level: 7, spellId: 'mirror_image' },
    { level: 7, spellId: 'misty_step' },
    // Knock is on the SRD Wizard list; cast between fights at a locked cage (src/rules/cage.ts).
    { level: 7, spellId: 'knock' },
    { level: 8, spellId: 'thunderwave' },
    { level: 10, spellId: 'blur' },
    // Level 3 slots (13). The Wizard list's summon spells (Call ... Spirit) sit under "More".
    { level: 13, spellId: 'call_glimmer_spirit' },
    { level: 13, spellId: 'call_grave_spirit' },
    { level: 13, spellId: 'call_shadow_spirit' },
    { level: 13, spellId: 'fireball', bar: true },
    { level: 13, spellId: 'haste' },
    { level: 16, spellId: 'lightning_bolt' },
    { level: 16, spellId: 'protection_from_energy' },
    // Level 4 slots (19).
    { level: 19, spellId: 'call_elemental_spirit' },
    { level: 19, spellId: 'call_aberrant_spirit' },
    { level: 19, spellId: 'call_clockwork_spirit' },
    { level: 19, spellId: 'greater_invisibility' },
    { level: 19, spellId: 'stoneskin' },
    { level: 19, spellId: 'fire_shield' },
    { level: 19, spellId: 'ice_storm' },
  ],
};

export const FIGHTER: ClassDef = {
  id: 'fighter',
  name: 'Fighter',
  description: 'A master of weapons and armor.',
  subclasses: [
    { id: 'champion', name: 'Champion', summary: 'Critical hits and toughness.' },
    { id: 'wizard_knight', name: 'Wizard Knight', summary: 'Sword and spells.', castingAbility: 'int' },
  ],
  subclassCasting: { wizard_knight: WIZARD_KNIGHT_CASTING },
  hitDie: 10,
  primaryAbilities: ['str', 'dex'],
  saves: ['str', 'con'],
  skillChoices: {
    count: 2,
    from: ['acrobatics', 'animalHandling', 'athletics', 'history', 'insight', 'intimidation', 'persuasion', 'perception', 'survival'],
  },
  recommendedAbilities: { str: 15, con: 14, dex: 13, cha: 12, wis: 10, int: 8 },
  presets: [
    {
      id: 'defender',
      name: 'Defender',
      description: 'Chain mail, longsword and shield. The sturdiest start.',
      abilities: { str: 15, con: 14, dex: 13, cha: 12, wis: 10, int: 8 },
      choices: { fightingStyle: 'defense', startingKit: 'a' },
      abilityPriority: ['str', 'con', 'dex'],
    },
    {
      id: 'great_weapon',
      name: 'Great Weapon',
      description: 'Chain mail and greatsword. Hits hard.',
      abilities: { str: 15, con: 14, dex: 13, cha: 12, wis: 10, int: 8 },
      choices: { fightingStyle: 'greatWeaponFighting', startingKit: 'b' },
      abilityPriority: ['str', 'con', 'dex'],
    },
    {
      id: 'archer',
      name: 'Archer',
      description: 'Dexterity build. Shoot first, then fight close.',
      abilities: { dex: 15, con: 14, str: 13, cha: 12, wis: 10, int: 8 },
      choices: { fightingStyle: 'archery', startingKit: 'c' },
      abilityPriority: ['dex', 'con', 'str'],
    },
  ],
  maxLevel: FIGHTER_MAX_LEVEL,
  choices: [
    {
      key: 'fightingStyle',
      name: 'Fighting Style',
      group: 'fightingStyle',
      options: FIGHTING_STYLES,
    },
    {
      key: 'startingKit',
      name: 'Starting Kit',
      options: KITS.map((k) => ({ id: k.id, name: k.name, description: k.description })),
    },
  ],
  kits: KITS,
  styleKits: { defense: 'a', dueling: 'a', greatWeaponFighting: 'b', archery: 'c', twoWeaponFighting: 'd' },
  levelChoices: fighterLevelChoices(),
  features: fighterFeatures(),
  resourcesAt(level) {
    const row = fighterLevel(level);
    const out: Record<string, ResourcePool> = {
      [SECOND_WIND]: { name: 'Second Wind', current: row.secondWindUses, max: row.secondWindUses, refresh: 'longRest' },
    };
    if (row.actionSurgeUses > 0) out[ACTION_SURGE] = { name: 'Action Surge', current: row.actionSurgeUses, max: row.actionSurgeUses, refresh: 'shortRest' };
    if (row.indomitableUses > 0) out[INDOMITABLE] = { name: 'Indomitable', current: row.indomitableUses, max: row.indomitableUses, refresh: 'longRest' };
    return out;
  },
  shortRestRecovery: { [SECOND_WIND]: 1 },
  flagsAt(level, subclass = 'champion') {
    const sub: FighterSubclass = subclass === 'wizard_knight' ? 'wizard_knight' : 'champion';
    // Remarkable Athlete (3) also lets a critical hit start a free half-speed move (the data lists only its initiative half).
    return [...fighterFlagsUpTo(level, sub), ...(sub === 'champion' && level >= 3 ? ['remarkableAthlete'] : [])];
  },
  attacksAt: (level) => fighterLevel(level).attacks,
  weaponMasteriesAt: (level) => fighterLevel(level).weaponMasteries,
};

export const RANGER: ClassDef = makeRanger({ fightingStyles: FIGHTING_STYLES, asiOptions, epicBoon: FIGHTER.levelChoices[19] ?? [] });

export const PALADIN: ClassDef = buildPaladin({
  fightingStyles: FIGHTING_STYLES,
  asiOptions,
  asiKey,
  epicBoon: (fighterLevelChoices()[19] as ChoiceSlot[])[0] as ChoiceSlot,
});

export const CLERIC: ClassDef = buildCleric({
  asiOptions,
  asiKey,
  epicBoon: (fighterLevelChoices()[19] as ChoiceSlot[])[0] as ChoiceSlot,
});

export const WARLOCK: ClassDef = buildWarlock({ asiOptions, asiKey, epicBoon: (fighterLevelChoices()[19] as ChoiceSlot[])[0] as ChoiceSlot });

export const CLASSES: ClassDef[] = [FIGHTER, PALADIN, RANGER, CLERIC, WARLOCK];

/**
 * Classes still in test: playable in code, tests and the balance harness, but not offered on the creation screen. Show them all with
 * the page address `?classes=all` (or `ALL_CLASSES=1` in the environment) or by removing an id here when the class goes live.
 */
export const HIDDEN_CLASS_IDS: readonly string[] = [];

let showHiddenClasses = false;
/** Show the hidden classes on the creation screen (set by `?classes=all` in src/main.ts). */
export function showAllClasses(on = true): void {
  showHiddenClasses = on;
}

/** Whether the dev flag that shows the hidden classes is on (`?classes=all` in the address, or ALL_CLASSES in the environment). */
export function allClassesShown(): boolean {
  const g = globalThis as { location?: { search?: string }; process?: { env?: Record<string, string | undefined> } };
  return showHiddenClasses || /(?:^|[?&])classes=all(?:&|$)/.test(g.location?.search ?? '') || g.process?.env?.['ALL_CLASSES'] === '1';
}

/** Whether the creation screen offers the class. */
export function classOffered(id: string): boolean {
  return allClassesShown() || !HIDDEN_CLASS_IDS.includes(id);
}

/** The classes the creation screen offers. */
export function creationClasses(): ClassDef[] {
  return CLASSES.filter((c) => classOffered(c.id));
}

/** Whether a kit's equipment suits a fighting style (the generic fallback of `styleKitCandidates`). */
function kitFits(kit: StartingKit, styleId: string): boolean {
  const e = kit.equipped;
  const main = e.mainHand ? getItem(e.mainHand) : undefined;
  const off = e.offHand ? getItem(e.offHand) : undefined;
  const props = (it: ReturnType<typeof getItem>): string[] => it?.weapon?.properties ?? [];
  const shield = off?.kind === 'shield';
  const ranged = e.ranged ? getItem(e.ranged)?.weapon !== undefined : false;
  switch (styleId) {
    case 'archery':
      return ranged;
    case 'twoWeaponFighting':
      return props(main).includes('light') && props(off).includes('light');
    case 'greatWeaponFighting':
      return props(main).includes('twoHanded') && !off;
    case 'defense':
      return !!e.armor && shield && !ranged;
    case 'dueling':
      return !!main?.weapon && !props(main).includes('twoHanded') && (shield || !off) && !(shield && ranged);
    default:
      return false;
  }
}

/**
 * The starting kits that suit a fighting style, best first (the first is the default the style picks): the class's explicit
 * `styleKits` entry, then every other kit whose equipment fits the style (ranged weapon: Archery; two Light weapons:
 * Two-Weapon Fighting, kits without a bow first; a two-handed weapon: Great Weapon Fighting; a shield: Defense and
 * Dueling). If nothing fits, every kit of the class in order. Never empty for a class with kits.
 */
export function styleKitCandidates(def: ClassDef, styleId: string): StartingKit[] {
  const explicit = def.styleKits?.[styleId];
  const first = explicit ? def.kits.find((k) => k.id === explicit) : undefined;
  const fits = def.kits.filter((k) => k !== first && kitFits(k, styleId));
  if (styleId === 'twoWeaponFighting') fits.sort((a, b) => Number(!!a.equipped.ranged) - Number(!!b.equipped.ranged));
  const out = [...(first ? [first] : []), ...fits];
  return out.length > 0 ? out : [...def.kits];
}

export { castingAbilityFor, defaultAbilityPlan } from '../core/abilityPlan';

/**
 * A build preset derived from a fighting style (and subclass): the style's default kit and the default ability plan.
 * Used by quick start, quickBuild and the balance builds; `kitId` overrides the style's default kit.
 */
export function stylePreset(def: ClassDef, subclassId: string | undefined, styleId: string | undefined, kitId?: string): BuildPreset {
  const plan = defaultAbilityPlan(def, subclassId, styleId);
  const kit = (kitId ? def.kits.find((k) => k.id === kitId) : undefined) ?? (styleId ? styleKitCandidates(def, styleId)[0] : def.kits[0]);
  const choices: Record<string, string> = {};
  if (styleId) choices['fightingStyle'] = styleId;
  if (kit) choices['startingKit'] = kit.id;
  return {
    id: `style_${styleId ?? 'none'}`,
    name: def.choices.find((c) => c.key === 'fightingStyle')?.options.find((o) => o.id === styleId)?.name ?? def.name,
    description: kit?.description ?? '',
    abilities: plan.abilities,
    choices,
    abilityPriority: plan.priority,
  };
}

export function getClass(id: string): ClassDef | undefined {
  return CLASSES.find((c) => c.id === id);
}

export function classInfo(classDef: ClassDef, subclass?: string): ClassInfo {
  const def = resolveClass(classDef, subclass ?? subclassOf(classDef, undefined));
  const spells = preparedAt(def, 1);
  const spellLine = spells.length > 0 ? [`Spells${def.castingAbility ? ` (${ABILITY_NAMES[def.castingAbility]})` : ''}: ${spells.map((p) => SPELL_NAMES(p.spellId)).join(', ')}.`] : [];
  return {
    id: def.id,
    name: def.name,
    description: def.description,
    hitDie: def.hitDie,
    primaryAbilities: def.primaryAbilities,
    featureSummaries: [...def.features.filter((f) => f.level === 1).map((f) => `${f.name}: ${f.summary}`), ...spellLine, LAST_STAND_SUMMARY],
    skillChoices: def.skillChoices,
    choices: def.choices,
    recommendedAbilities: def.recommendedAbilities,
    ...(def.subclasses ? { subclasses: def.subclasses.map((x) => ({ ...x })) } : {}),
    ...(def.castingAbility ? { castingAbility: def.castingAbility } : {}),
    styles: (def.choices.find((c) => c.key === 'fightingStyle')?.options ?? []).map((o) => ({ ...o })),
    styleKits: Object.fromEntries((def.choices.find((c) => c.key === 'fightingStyle')?.options ?? []).map((o) => [o.id, styleKitCandidates(def, o.id).map((k) => k.id)])),
    presets: def.presets.map((p) => ({ ...p, abilities: { ...p.abilities }, choices: { ...p.choices }, abilityPriority: [...p.abilityPriority] })),
  };
}

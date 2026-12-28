/**
 * The Warlock (Fiend Patron) from level 1 to 20: SRD 5.2.1 "Warlock Features" and the Fiend Patron subclass, as data, in this game's
 * own words. `buildWarlock` assembles the ClassDef (src/rules/classes.ts calls it with the shared ASI helpers, like `buildPaladin`).
 *
 * Engine hooks: Pact Magic (`ClassDef.pactMagic`: a few slots, all of one level, back on a SHORT rest), the Hex rider (a `mark` rider that
 * also rides on spell attacks), Eldritch Blast (several beams, `beams:N`), the invocations below (read from `build.choices`), and the
 * flag `darkOnesBlessing` (combat.ts: temporary hit points when the Warlock drops a foe).
 *
 * HOUSE RULES / simplifications (all marked where they act):
 *  - Prepared spells are a fixed list (no picking), like every caster here; the Fiend's expanded spells are always on it.
 *  - Eldritch Invocations: only the ones the engine can play (the SRD counts are kept: 1 at level 1 up to 10 at level 18). HOUSE RULE: Binding Blast
 *    (original, replaces Repelling Blast in the default picks). Lessons of the First Ones offers Hardy (HOUSE RULE: our own feat, not in the SRD; +2 hit points per level), Alert and Savage Attacker.
 *  - Fiendish Vigor casts False Life at will: the game gives the maximum (12) temporary hit points at the start of every fight.
 *  - Fiendish Resilience: one damage type chosen at level 10 for good (the SRD changes it after each rest).
 *  - Hex: the Hex spell is a rider (like Hunter's Mark): the first attack of a fight casts it, as a bonus action, with the lowest Pact slot,
 *    unless the fight is easy; it moves to a new target when its target dies (bonus action). No ability-check disadvantage.
 *  - Mystic Arcanum: only the 9th-level spell (Shapechange, with a list of fiendish forms) is played, from level 17; the 6th to 8th-level ones are not.
 *  - Magical Cunning plays itself (character.ts `magicalCunning`). Infernal Mantle (HOUSE RULE): see `hasInfernalMantle`.
 *  - Dark One's Own Luck plays itself on a failed save that matters (combat.ts `darkLuck`). Class pools do not know the Charisma, so its uses follow the score a Warlock usually has.
 *  - Not played: Hurl Through Hell, Eldritch Master, the Pact
 *    boons (Blade, Chain, Tome), and most invocations.
 */
import type { AbilityScores, ChoiceOption, ChoiceSlot, ResourcePool, RiderDef, Skill } from '../core/types';
import type { ClassDef, ClassFeature, PreparedSpell, StartingKit } from '../rules/classes';
import { WARLOCK_FORMS } from './shapeForms';
import { BLADE_TUNING, BLADE_ABILITIES, BLADE_FEATURES, BLADE_KIT, BOUND_BLADE, bladeFlags, bladeOrder, bladePrepared, bladeResources } from './boundBlade';

export const WARLOCK_MAX_LEVEL = 20;
/** The Pact of the Blade invocation (SRD 5.2). */
export const PACT_BLADE = 'pact_of_the_blade';
/** The pool of the 9th-level Mystic Arcanum (one use per long rest). */
export const ARCANUM_9 = 'arcanum9';
/** The pool of the 8th-level Mystic Arcanum (Dominate Monster; one use per long rest, class level 15). */
export const ARCANUM_8 = 'arcanum8';
export const LUCK_POOL = 'darkLuck';
/** The pool of the 6th-level Mystic Arcanum (Mass Suggestion; one use per long rest, class level 11). */
export const ARCANUM_6 = 'arcanum6';
const ASI_LEVELS_WARLOCK: readonly number[] = [4, 8, 12, 16];

/** Pact Magic by level: [slot level, number of slots] (SRD 5.2.1 Warlock Features). */
const PACT: ReadonlyArray<readonly [number, number]> = [
  [1, 1], [1, 2], [2, 2], [2, 2], [3, 2], [3, 2], [4, 2], [4, 2], [5, 2], [5, 2],
  [5, 3], [5, 3], [5, 3], [5, 3], [5, 3], [5, 3], [5, 4], [5, 4], [5, 4], [5, 4],
];

/** The slot table in the engine's shape: row `level - 1` lists the slots per spell level (all of them at the Pact slot level). */
export const PACT_SLOTS: readonly (readonly number[])[] = PACT.map(([slotLevel, n]) => [...Array.from({ length: slotLevel - 1 }, () => 0), n]);

/** The level and count of the Pact slots at a Warlock level. */
export function pactSlots(level: number): { slotLevel: number; count: number } {
  const [slotLevel, count] = PACT[Math.max(0, Math.min(WARLOCK_MAX_LEVEL, Math.floor(level)) - 1)] as readonly [number, number];
  return { slotLevel, count };
}

/** Eldritch Blast beams: 1, 2 at level 5, 3 at 11, 4 at 17. */
export const eldritchBlastBeams = (level: number): number => 1 + (level >= 17 ? 3 : level >= 11 ? 2 : level >= 5 ? 1 : 0);

// ------------------------------------------------------------------ invocations

export interface InvocationDef {
  id: string;
  name: string;
  summary: string;
  /** Warlock level needed (the SRD's prerequisite). */
  minLevel: number;
  /** Another invocation that must be known first (the SRD's "Pact of the Blade" prerequisite). */
  requires?: string;
}

/**
 * Lessons of the First Ones (SRD 5.2): an origin feat, and it can be taken again with a different feat. Here each feat is its own option
 * (`lessons_<feat id>`), so a pick is one id like every other invocation and the usual "not twice" rule gives the "different feat each time".
 * Offered: the origin feats the engine can play for a Warlock (Magic Initiate needs spell picks and is not offered).
 */
export const LESSON_FEATS: readonly { id: string; name: string; summary: string }[] = [
  // HOUSE RULE: Hardy is our own feat (not in the SRD); the id stays 'tough' for saves.
  { id: 'tough', name: 'Hardy', summary: 'Your hit point maximum goes up by 2 for every level you have, and by 2 more at each level gained.' },
  { id: 'alert', name: 'Alert', summary: 'Add your proficiency bonus to initiative.' },
  { id: 'savage_attacker', name: 'Savage Attacker', summary: "Once per turn, roll a weapon's damage dice twice on a hit and use the higher roll." },
];
export const lessonId = (feat: string): string => `lessons_${feat}`;
const LESSON_FLAGS: Record<string, string> = { alert: 'alert', savage_attacker: 'savageAttacker' };

/** In the order a default pick takes them (the autoplay and the balance heroes take the first not yet known). */
export const INVOCATIONS: readonly InvocationDef[] = [
  { id: lessonId('tough'), name: 'Lessons of the First Ones (Hardy)', minLevel: 1, summary: `Gain an origin feat. ${LESSON_FEATS[0]?.summary}` },
  { id: 'agonizing_blast', name: 'Agonizing Blast', minLevel: 1, summary: 'Add your Charisma modifier to the damage of each Eldritch Blast beam.' },
  { id: 'armor_of_shadows', name: 'Armor of Shadows', minLevel: 1, summary: 'Mage Armor on yourself, at will: with no armor your Armor Class is 13 + your Dexterity modifier. (Of no use to the Fiend Patron, whose Mantle is better.)' },
  { id: 'binding_blast', name: 'Binding Blast', minLevel: 2, summary: 'HOUSE RULE: once per turn, when Eldritch Blast hits a creature, its speed drops by 10 feet until the start of your next turn (it does not stack).' },
  { id: 'eldritch_mind', name: 'Eldritch Mind', minLevel: 1, summary: 'Advantage on the Constitution saves that keep your concentration (Hex).' },
  { id: 'fiendish_vigor', name: 'Fiendish Vigor', minLevel: 2, summary: 'False Life at will: you start every fight with 12 temporary hit points.' },
  { id: lessonId('alert'), name: 'Lessons of the First Ones (Alert)', minLevel: 1, summary: `Gain an origin feat. ${LESSON_FEATS[1]?.summary}` },
  { id: 'eldritch_spear', name: 'Eldritch Spear', minLevel: 2, summary: 'Eldritch Blast reaches 300 feet.' },
  { id: 'repelling_blast', name: 'Repelling Blast', minLevel: 2, summary: 'A beam that hits pushes a Large or smaller creature up to 10 feet straight away from you.' },
  { id: lessonId('savage_attacker'), name: 'Lessons of the First Ones (Savage Attacker)', minLevel: 1, summary: `Gain an origin feat. ${LESSON_FEATS[2]?.summary}` },
  // SRD 5.2 Pact of the Blade and the invocations that need it (available to any Warlock; the Bound Blade patron takes them by default).
  // HOUSE RULE (simplified): no action to conjure the weapon: the pact weapon is the melee weapon in your main hand, and it counts as magic (the engine has no resistance to
  // nonmagical weapons). Each hit uses the best of necrotic, psychic and radiant damage against the target (or the weapon's own type), chosen for you.
  { id: PACT_BLADE, name: 'Pact of the Blade', minLevel: 1, summary: 'Your main-hand weapon is your pact weapon: you attack and deal damage with it using Charisma, and it can deal necrotic, psychic or radiant damage (the best against the target is chosen for you) instead of its own type. It counts as magic. HOUSE RULE: no action to conjure it.' },
  { id: 'thirsting_blade', name: 'Thirsting Blade', minLevel: 5, requires: PACT_BLADE, summary: 'You attack twice, instead of once, when you take the Attack action with your pact weapon.' },
  { id: 'eldritch_smite', name: 'Eldritch Smite', minLevel: 5, requires: PACT_BLADE, summary: 'Once per turn, when you hit with your pact weapon, you may spend a Pact slot: +1d8 force damage plus 1d8 per level of the slot, and a Huge or smaller target falls Prone. No action. Choose how freely with the Eldritch Smite chip (Auto, Always, Off).' },
  { id: 'lifedrinker', name: 'Lifedrinker', minLevel: 9, requires: PACT_BLADE, summary: 'Once per turn, when you hit with your pact weapon, add 1d6 necrotic, psychic or radiant damage (the best against it). You may spend a Hit Point Die to roll it and heal that roll plus your Constitution modifier (minimum 1). Auto spends it below half hit points.' },
];

/** The ids of the invocations of the Pact of the Blade family. */
export const BLADE_INVOCATIONS: readonly string[] = [PACT_BLADE, 'thirsting_blade', 'eldritch_smite', 'lifedrinker'];

/** Whether a build can take an invocation now: its level, and the one it needs (Pact of the Blade) known already. */
export function invocationAvailable(choices: Record<string, string> | undefined, id: string, level: number): boolean {
  const def = INVOCATIONS.find((i) => i.id === id);
  return !!def && def.minLevel <= level && (def.requires === undefined || hasInvocation(choices, def.requires));
}

/**
 * Mask of Many Faces (SRD 5.2). HOUSE RULE: it is a FREE extra invocation for every Warlock from level 2: it does not use an invocation pick, so it is not in the
 * pickable list above (a save that stored it as a pick simply keeps the pick slot empty). See src/rules/disguise.ts for the talk it gives.
 */
export const MASK_OF_MANY_FACES: InvocationDef = {
  id: 'mask_of_many_faces',
  name: 'Mask of Many Faces',
  minLevel: 2,
  summary: 'HOUSE RULE: a free extra invocation. Disguise Self at will, no slot. Wearing a face, you can talk to a group that has not noticed you instead of fighting it: ask it to ignore you, leave the level, or attack the other group (Charisma (Deception); harder asks need higher rolls). Fail and it may see through you.',
};
/** The invocations a Warlock of this level has for free, on top of the picks. */
export const freeInvocations = (level: number): InvocationDef[] => (level >= MASK_OF_MANY_FACES.minLevel ? [MASK_OF_MANY_FACES] : []);

/**
 * Infernal Mantle (HOUSE RULE, Fiend Patron, level 1): with no armor or light armor the Warlock's base Armor Class is 13 + Charisma. The Fiend had the lowest
 * Armor Class and hit points of all the heroes, alone on a floor made for a fighter, and nothing in its kit raised either.
 */
export const hasInfernalMantle = (classId: string, choices: Record<string, string> | undefined): boolean => classId === 'warlock' && choices?.['subclass'] !== BOUND_BLADE;

export const invocationKey = (n: number): string => `invocation${n}`;
const INVOCATION_KEY = /^invocation\d+$/;

/** The invocations a build knows (the picks stored under `invocation1`, `invocation2`...). */
export function invocationsKnown(choices: Record<string, string> | undefined): string[] {
  return Object.entries(choices ?? {}).filter(([k, v]) => INVOCATION_KEY.test(k) && INVOCATIONS.some((i) => i.id === v)).map(([, v]) => v);
}
export const hasInvocation = (choices: Record<string, string> | undefined, id: string): boolean => invocationsKnown(choices).includes(id);
/** The feat ids a build took through Lessons of the First Ones. */
export const lessonFeats = (choices: Record<string, string> | undefined): string[] =>
  invocationsKnown(choices).flatMap((i) => (i.startsWith('lessons_') ? [i.slice('lessons_'.length)] : []));
/** Hardy (HOUSE RULE feat, through Lessons of the First Ones): +2 hit points for every level. */
export const hasLessonTough = (choices: Record<string, string> | undefined): boolean => lessonFeats(choices).includes('tough');

/** Level at which each invocation pick (`invocation1`, `invocation2`...) is made; the first is the creation choice. */
// SRD 5.2 counts: 1, 3 at level 2, 5 at 5, 6 at 7, 7 at 9, 8 at 12, 9 at 15, 10 at 18.
const INVOCATION_LEVELS: readonly number[] = [1, 2, 2, 5, 5, 7, 9, 12, 15, 18];

const optionOf = (i: InvocationDef): ChoiceOption => ({ id: i.id, name: i.name, description: i.summary });

/** Combat flags a warlock's choices give (Eldritch Mind: the engine's `steadyFocus`, advantage on concentration saves). */
export function warlockChoiceFlags(choices: Record<string, string> | undefined): string[] {
  return [...(hasInvocation(choices, 'eldritch_mind') ? ['steadyFocus'] : []), ...(hasInvocation(choices, 'lifedrinker') && hasInvocation(choices, PACT_BLADE) ? ['lifedrinker'] : []), ...lessonFeats(choices).flatMap((f) => (LESSON_FLAGS[f] ? [LESSON_FLAGS[f] as string] : []))];
}

/** Temporary hit points Fiendish Vigor gives at the start of a fight (False Life at its maximum, 2d4 + 4). */
export const FIENDISH_VIGOR_TEMP = 12;

/** The damage type of Fiendish Resilience (level 10), if chosen. */
export function fiendResistance(choices: Record<string, string> | undefined, level: number): string[] {
  const t = choices?.['fiendResist'];
  return level >= 10 && t ? [t] : [];
}

// ------------------------------------------------------------------ Hex

/** Hex (SRD 1st level, concentration): +1d6 necrotic on every hit against the hexed creature, spell attacks included. */
export const HEX: RiderDef = {
  id: 'mark',
  name: 'Hex',
  spell: 'Hex',
  trigger: 'onAttackTarget',
  cost: 'bonus',
  slot: 'lowest',
  effect: { kind: 'mark', dice: '1d6', damageType: 'necrotic', spells: true },
};

/**
 * Eldritch Smite (SRD 5.2 invocation, level 5, needs Pact of the Blade): once per turn, on a pact weapon hit, a Pact slot gives +1d8 force plus 1d8 per slot level, and a Huge or
 * smaller target falls Prone. It takes no action ('free'); the policy chip (Auto, Always, Off) decides when. The engine plays it (combat.ts smiteTrigger).
 */
export const ELDRITCH_SMITE: RiderDef = {
  id: 'eldritchSmite',
  name: 'Eldritch Smite',
  spell: 'Eldritch Smite',
  trigger: 'onHit',
  cost: 'free',
  slot: 'lowest',
  effect: { kind: 'smiteDice', dice: '2d8', perSlotLevel: '1d8', damageType: 'force' },
};

/** The riders the Warlock's invocations give (Eldritch Smite from level 5). */
export function invocationRiders(choices: Record<string, string> | undefined, level: number): RiderDef[] {
  return level >= 5 && hasInvocation(choices, 'eldritch_smite') && hasInvocation(choices, PACT_BLADE) ? [{ ...ELDRITCH_SMITE, keep: BLADE_TUNING.smiteKeep }] : [];
}

// ------------------------------------------------------------------ spells

/**
 * Always prepared (all in IMPLEMENTED_SPELL_IDS). Level is the class level at which it is available (the Pact slot level must reach the spell's
 * level: a 1st-level spell cast from a 3rd-level slot is upcast). Fiend Patron spells (Burning Hands, Command, Scorching Ray, Fireball, Fire
 * Shield) come with the subclass at level 3 and 5; Wall of Fire, Suggestion, Stinking Cloud, Geas and Insect Plague are not in the engine.
 */
export const WARLOCK_PREPARED: PreparedSpell[] = [
  { level: 1, spellId: 'eldritch_blast', bar: true },
  { level: 1, spellId: 'chill_touch' },
  { level: 1, spellId: 'armor_of_agathys', prep: true },
  // Pact slots of level 2 (class level 3).
  { level: 3, spellId: 'scorching_ray', bar: true },
  { level: 3, spellId: 'burning_hands' },
  { level: 3, spellId: 'command' },
  { level: 3, spellId: 'hold_person' },
  { level: 3, spellId: 'suggestion' },
  { level: 3, spellId: 'misty_step' },
  { level: 3, spellId: 'mirror_image', prep: true },
  // Level 3 slots (5).
  { level: 5, spellId: 'fireball', bar: true },
  { level: 5, spellId: 'hypnotic_pattern' },
  { level: 5, spellId: 'fear' },
  { level: 5, spellId: 'fly', prep: true },
  { level: 5, spellId: 'call_shadow_spirit', prep: true },
  { level: 5, spellId: 'call_grave_spirit', prep: true },
  // Level 4 slots (7).
  { level: 7, spellId: 'blight' },
  { level: 7, spellId: 'fire_shield' },
  { level: 7, spellId: 'banishment' },
  { level: 7, spellId: 'dominate_beast' },
  { level: 7, spellId: 'call_aberrant_spirit', prep: true },
  // Level 5 slots (9).
  { level: 9, spellId: 'hold_monster' },
  { level: 9, spellId: 'dominate_person' },
  // Mystic Arcanum, 6th level (class level 11): Mass Suggestion, once per long rest, no slot.
  { level: 11, spellId: 'mass_suggestion', arcanum: ARCANUM_6 },
  // Mystic Arcanum, 8th level (class level 15): Dominate Monster, once per long rest, no slot.
  { level: 15, spellId: 'dominate_monster', arcanum: ARCANUM_8 },
  // Mystic Arcanum, 9th level (class level 17): Shapechange, once per long rest, no slot. HOUSE RULE: one spell per form, the fiendish forms,
  // challenge rating at most the Warlock level (src/data/shapeForms.ts). The best form on offer stands on the bar, the others are under "More".
  ...WARLOCK_FORMS.map((f): PreparedSpell => ({ level: f.level, spellId: f.id, bar: true, barGroup: { id: 'shapechange', keep: 1 }, prep: true, arcanum: ARCANUM_9 })),
];

// ------------------------------------------------------------------ features

const ASI_FEATURE = { name: 'Ability Score Improvement', summary: 'Raise one ability score by 2 or two by 1 (max 20).' };

const FEATURES: ClassFeature[] = [
  { level: 1, name: 'Pact Magic', summary: 'Charisma spells from a few Pact slots, all of your highest slot level. They come back on a short rest.' },
  { level: 1, name: 'Eldritch Blast', summary: 'Ranged spell attack, 1d10 force, at will. Two beams from level 5, three from 11, four from 17.' },
  // HOUSE RULE: like the Ranger's Prepared Hunter and the Paladin's Vigil, wards cast before a fight (Armor of Agathys, Mirror Image) take effect as it starts.
  // HOUSE RULE: the SRD gives a ranged spell attack disadvantage when a hostile creature is within 5 feet; the Warlock's spell attacks do not suffer it.
  { level: 1, name: 'Point-Blank Pact', summary: 'HOUSE RULE: your ranged spell attacks (Eldritch Blast...) have no disadvantage from a hostile creature within 5 feet of you.' },
  { level: 1, name: 'Dark Vigil', summary: 'Cast protective spells before a fight.', precast: true },
  { level: 1, name: 'Hex', summary: 'Your first attack in a fight marks a foe with a Pact slot: +1d6 necrotic on every hit against it. It moves to a new foe when the first falls.', rider: HEX },
  { level: 1, name: 'Eldritch Invocations', summary: 'Choose a magical gift now (Agonizing Blast, Lessons of the First Ones...). Two more at level 2, two at level 5, then one at levels 7, 9, 12, 15 and 18.' },
  { level: 1, name: 'Infernal Mantle', summary: 'HOUSE RULE: in no armor or light armor, your Armor Class is 13 + your Charisma modifier (plus the armor\'s magic bonus).', subclass: 'fiend' },
  { level: 2, name: 'Magical Cunning', summary: 'After a fight that leaves you with no Pact slots, half of them come back. Once per long rest.' },
  { level: 2, name: 'Mask of Many Faces', summary: MASK_OF_MANY_FACES.summary },
  { level: 3, name: 'Fiend Patron', summary: 'A bargain with a creature of fire and shadow. Burning Hands, Command and Scorching Ray are always ready, Fireball from level 5.', subclass: 'fiend' },
  // HOUSE RULE: from level 1 (SRD: level 3), like the Mantle: the Fiend had the hardest first floor of all.
  { level: 1, name: "Dark One's Blessing", summary: 'When you reduce a hostile creature to 0 hit points, you gain temporary hit points: your Charisma modifier + your Warlock level.', subclass: 'fiend' },
  { level: 4, ...ASI_FEATURE },
  { level: 5, name: 'Second Beam', summary: 'Eldritch Blast fires two beams.' },
  { level: 6, name: "Dark One's Own Luck", summary: 'When you fail a saving throw that matters, add 1d10 to it. Uses equal to your Charisma modifier per long rest (4, or 5 from level 8).', subclass: 'fiend' },
  { level: 8, ...ASI_FEATURE },
  { level: 10, name: 'Fiendish Resilience', summary: 'Choose a damage type: you resist it for good.', subclass: 'fiend' },
  { level: 11, name: 'Third Beam', summary: 'Eldritch Blast fires three beams.' },
  { level: 12, ...ASI_FEATURE },
  { level: 16, ...ASI_FEATURE },
  { level: 17, name: 'Fourth Beam', summary: 'Eldritch Blast fires four beams.' },
  // HOUSE RULE: of the Mystic Arcanum only the 9th-level spell is played, and it is Shapechange with a short list of fiendish forms (SRD: any creature of CR up to your level).
  { level: 17, name: 'Mystic Arcanum', summary: 'HOUSE RULE: once per long rest, with no slot, Shapechange: take the form of a Death Knight (level 17), a Balor (19) or a Pit Fiend (20). Its body and attacks, its hit points as temporary hit points, your own mind; no spells in the form.' },
  { level: 19, name: 'Epic Boon', summary: 'Boon of Combat Prowess, or an Ability Score Improvement.' },
  // The Bound Blade patron (src/data/boundBlade.ts).
  ...BLADE_FEATURES,
];

// ------------------------------------------------------------------ kits

const KITS: StartingKit[] = [
  {
    id: 'a',
    name: 'Robes and Staff',
    description: 'Robes over leather, a quarterstaff and a dagger.',
    items: [
      { itemId: 'leather', quantity: 1 },
      { itemId: 'quarterstaff', quantity: 1 },
      { itemId: 'dagger', quantity: 1 },
    ],
    equipped: { armor: 'leather', mainHand: 'quarterstaff' },
    masteredKinds: [],
  },
  {
    id: 'b',
    name: 'Leathers and Dagger',
    description: 'Studded leather and a dagger.',
    items: [
      { itemId: 'studded_leather', quantity: 1 },
      { itemId: 'dagger', quantity: 1 },
      { itemId: 'quarterstaff', quantity: 1 },
    ],
    equipped: { armor: 'studded_leather', mainHand: 'dagger' },
    masteredKinds: [],
  },
];

/** SRD Warlock skills, in the order a default pick takes them. */
const SKILLS: Skill[] = ['arcana', 'intimidation', 'deception', 'religion', 'investigation', 'history', 'nature'];

export interface WarlockHelpers {
  asiOptions(): ChoiceOption[];
  asiKey(level: number): string;
  /** The Epic Boon slot of the Fighter (Combat Prowess or an ability increase). */
  epicBoon: ChoiceSlot;
}

const RESIST_TYPES: ChoiceOption[] = (['bludgeoning', 'slashing', 'piercing', 'fire', 'cold', 'lightning', 'poison', 'necrotic', 'acid', 'radiant', 'psychic', 'thunder'] as const).map((t) => ({
  id: t,
  name: t[0]?.toUpperCase() + t.slice(1),
  description: `Resist ${t} damage.`,
}));

export function buildWarlock(h: WarlockHelpers): ClassDef {
  const levelChoices: Record<number, ChoiceSlot[]> = {};
  for (const level of ASI_LEVELS_WARLOCK) levelChoices[level] = [{ key: h.asiKey(level), name: 'Ability Score Improvement', options: h.asiOptions() }];
  INVOCATION_LEVELS.forEach((level, i) => {
    if (level === 1) return;
    // The picks already known are taken out of the options when the slot is offered, and so are those whose prerequisite is not known (character.ts levelSlots).
    // The Fiend takes the list in its order; the Bound Blade has its own slot with the pact invocations first (a default pick takes the first one offered).
    const opts = INVOCATIONS.filter((x) => x.minLevel <= level).map(optionOf);
    const slot: ChoiceSlot = { key: invocationKey(i + 1), name: 'Eldritch Invocation', group: 'invocation', subclass: 'fiend', options: opts.filter((o) => o.id !== 'armor_of_shadows') }; // the Mantle is better
    const blade: ChoiceSlot = { ...slot, subclass: BOUND_BLADE, options: bladeOrder(opts) };
    levelChoices[level] = [...(levelChoices[level] ?? []), slot, blade];
  });
  levelChoices[10] = [{ key: 'fiendResist', name: 'Fiendish Resilience', subclass: 'fiend', options: RESIST_TYPES }];
  levelChoices[19] = [h.epicBoon];
  const abilities = (a: Partial<AbilityScores>): AbilityScores => ({ str: 8, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...a });
  return {
    id: 'warlock',
    name: 'Warlock',
    description: 'A Charisma caster bound to a dark patron: Eldritch Blast, a hex on the toughest foe, and a few strong spells that return on a short rest.',
    subclasses: [
      { id: 'fiend', name: 'Fiend Patron', summary: 'Fire spells, and strength drawn from every foe that falls.', castingAbility: 'cha', kitIds: ['a', 'b'] },
      // HOUSE RULE patron (src/data/boundBlade.ts): a melee Charisma fighter in medium armor with a shield and a bound blade.
      { id: BOUND_BLADE, name: 'The Bound Blade', summary: 'Sword and armor. Brand a foe and strike with Charisma.', castingAbility: 'cha', mainAbility: 'cha', kitIds: ['c'], defaultChoices: { invocation1: PACT_BLADE } },
    ],
    hitDie: 8,
    primaryAbilities: ['cha', 'con'],
    saves: ['wis', 'cha'],
    skillChoices: { count: 2, from: SKILLS },
    recommendedAbilities: abilities({ cha: 15, con: 14, dex: 13, wis: 12, int: 10, str: 8 }),
    presets: [
      {
        id: 'warlock_shadow',
        name: 'Shadow Caster',
        description: 'Robes over leather. A stronger Eldritch Blast from afar, Hex on the toughest foe.',
        abilities: abilities({ cha: 15, con: 14, dex: 13, wis: 12, int: 10, str: 8 }),
        choices: { startingKit: 'a', invocation1: 'agonizing_blast' },
        abilityPriority: ['cha', 'con', 'dex'],
        skills: ['arcana', 'intimidation'],
      },
      {
        id: 'warlock_leathers',
        name: 'Leather Warlock',
        description: 'Studded leather, a stronger Eldritch Blast. More Dexterity, a little less health.',
        abilities: abilities({ cha: 15, dex: 14, con: 13, wis: 12, int: 10, str: 8 }),
        choices: { startingKit: 'b', invocation1: 'agonizing_blast' },
        abilityPriority: ['cha', 'dex', 'con'],
        skills: ['arcana', 'intimidation'],
      },
      {
        id: 'warlock_blade',
        subclass: BOUND_BLADE,
        name: 'Bound Blade',
        description: 'HOUSE RULE patron. Scale mail, shield and a bound longsword. Brand the biggest foe, hex it, strike with Charisma, smite with Pact slots.',
        abilities: BLADE_ABILITIES({ cha: 15, con: 14, dex: 13, wis: 12, int: 10, str: 8 }),
        choices: { startingKit: 'c', invocation1: PACT_BLADE, subclass: BOUND_BLADE },
        abilityPriority: ['cha', 'con', 'dex'],
        skills: ['intimidation', 'arcana'],
      },
    ],
    maxLevel: WARLOCK_MAX_LEVEL,
    choices: [
      { key: 'invocation1', name: 'Eldritch Invocation', group: 'invocation', options: INVOCATIONS.filter((i) => i.minLevel <= 1).map(optionOf) },
      { key: 'startingKit', name: 'Starting Kit', options: [...KITS, BLADE_KIT].map((k) => ({ id: k.id, name: k.name, description: k.description })) },
    ],
    kits: [...KITS, BLADE_KIT],
    levelChoices,
    features: FEATURES,
    resourcesAt: (level): Record<string, ResourcePool> => ({
      ...(level >= 11 ? { [ARCANUM_6]: { name: 'Mystic Arcanum (6th)', current: 1, max: 1, refresh: 'longRest' } } : {}),
      ...(level >= 15 ? { [ARCANUM_8]: { name: 'Mystic Arcanum (8th)', current: 1, max: 1, refresh: 'longRest' } } : {}),
      ...(level >= 17 ? { [ARCANUM_9]: { name: 'Mystic Arcanum (9th)', current: 1, max: 1, refresh: 'longRest' } } : {}),
    }),
    shortRestRecovery: {},
    subclassResources: {
      [BOUND_BLADE]: bladeResources,
      fiend: (level) => (level >= 6 ? { [LUCK_POOL]: { name: "Dark One's Own Luck", current: level >= 8 ? 5 : 4, max: level >= 8 ? 5 : 4, refresh: 'longRest' } } : ({} as Record<string, ResourcePool>)),
    },
    subclassCasting: { [BOUND_BLADE]: { castingAbility: 'cha', spellSlots: PACT_SLOTS, preparedSpells: bladePrepared(WARLOCK_PREPARED) } },
    flagsAt: (level, subclass = 'fiend') => (subclass === BOUND_BLADE ? bladeFlags(level) : ['pointBlank', 'darkOnesBlessing']),
    weaponMasteriesAt: () => 0,
    pactMagic: true,
    spellSlots: PACT_SLOTS,
    castingAbility: 'cha',
    preparedSpells: WARLOCK_PREPARED,
  };
}

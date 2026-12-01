import type { ChoiceSlot, DamageType, ResourcePool, Size, Skill, SpeciesInfo } from '../core/types';
import { clone, flagPool, proficiencyForLevel } from './util';

/** Data-driven species. Only traits that have an effect in this game are listed. */
export interface SpeciesDef {
  info: SpeciesInfo;
  /** Walking speed in cells. */
  speed: number;
  resistances: DamageType[];
  hpPerLevel: number;
  /** Hidden flags set on the combat creature (see util.hasFlag). */
  flags: string[];
  /** Resource pools granted to the character. */
  resources: Record<string, ResourcePool>;
  /** Pools that scale with the level (uses = proficiency bonus); replaces `resources` when present. */
  resourcesAt?(level: number): Record<string, ResourcePool>;
  /** Skills the species is trained in (Quiet Paws: Stealth). */
  skills?: Skill[];
  /** Body size (Small halflings can step through the space of larger creatures). */
  size?: Size;
  /** Choice key -> damage resistance it grants, per option id (Draconic Ancestry, Fiendish Legacy). */
  choiceResistances?: Record<string, Record<string, DamageType>>;
  /** Choice key -> cantrip it grants, per option id. */
  choiceCantrips?: Record<string, Record<string, string>>;
}

/** The creation choice slots of a species (empty for most). */
export const speciesSlots = (def: SpeciesDef): ChoiceSlot[] => def.info.choices ?? [];

/** The option picked for a species choice: the build's pick if valid, else the species default. */
export function speciesChoice(def: SpeciesDef, choices: Record<string, string>, key: string): string | undefined {
  const slot = speciesSlots(def).find((x) => x.key === key);
  if (!slot) return undefined;
  const picked = choices[key];
  return picked !== undefined && slot.options.some((o) => o.id === picked) ? picked : def.info.defaultChoices?.[key];
}

/** Species resistances including those from the species choices. */
export function speciesResistances(def: SpeciesDef, choices: Record<string, string>): DamageType[] {
  const out = [...def.resistances];
  for (const [key, table] of Object.entries(def.choiceResistances ?? {})) {
    const pick = speciesChoice(def, choices, key);
    const t = pick ? table[pick] : undefined;
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

/** The cantrip id a species choice grants (Fiendish Legacy), if any. */
export function speciesCantrip(def: SpeciesDef, choices: Record<string, string>): string | undefined {
  for (const [key, table] of Object.entries(def.choiceCantrips ?? {})) {
    const pick = speciesChoice(def, choices, key);
    if (pick && table[pick]) return table[pick];
  }
  return undefined;
}

/** Body size, honouring a size choice (Hopling: Small or Medium). */
export function speciesSize(def: SpeciesDef, choices: Record<string, string>): Size {
  return speciesChoice(def, choices, 'hoplingSize') === 'medium' ? 'medium' : (def.size ?? 'medium');
}

/** Resource pools of the species at a level. */
export function speciesResources(def: SpeciesDef, level: number): Record<string, ResourcePool> {
  return def.resourcesAt ? def.resourcesAt(level) : clone(def.resources);
}

/** Dragonborn Draconic Ancestry key and the legacy key of the Tiefling. */
export const ANCESTRY_KEY = 'draconicAncestry';
export const LEGACY_KEY = 'fiendishLegacy';
export const BREATH_KEY = 'breathWeapon';
export const ADRENALINE_KEY = 'adrenalineRush';
export const RELENTLESS_KEY = 'relentlessEndurance';
export const POUNCE_KEY = 'pounce';
export const SPRING_AWAY_KEY = 'springAway';
/** Whiskerfolk Pounce: extra movement in cells (+20 ft). */
export const POUNCE_CELLS = 4;
/** Hopling Long Ears: bonus to passive Perception. */
export const LONG_EARS_BONUS = 5;
/** Hopling Spring Away: cells moved (10 ft). */
export const SPRING_AWAY_CELLS = 2;

/** SRD Draconic Ancestors table: dragon -> damage type. */
export const DRACONIC_ANCESTRY: Record<string, DamageType> = {
  black: 'acid',
  blue: 'lightning',
  brass: 'fire',
  bronze: 'lightning',
  copper: 'acid',
  gold: 'fire',
  green: 'poison',
  red: 'fire',
  silver: 'cold',
  white: 'cold',
};

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const ANCESTRY_SLOT: ChoiceSlot = {
  key: ANCESTRY_KEY,
  name: 'Draconic Ancestry',
  options: Object.entries(DRACONIC_ANCESTRY).map(([id, type]) => ({ id, name: `${cap(id)} (${cap(type)})`, description: `${cap(type)} breath and resistance.` })),
};
const LEGACY_SLOT: ChoiceSlot = {
  key: LEGACY_KEY,
  name: 'Fiendish Legacy',
  options: [
    { id: 'infernal', name: 'Infernal', description: 'Fire resistance. Fire Bolt.' },
    { id: 'abyssal', name: 'Abyssal', description: 'Poison resistance. Poison Spray.' },
    { id: 'chthonic', name: 'Chthonic', description: 'Necrotic resistance. Chill Touch.' },
  ],
};

/** Fur colour choice (a swatch row at creation); the ids are read by src/game/heroLook.ts. */
export const FUR_KEY = 'fur';
const furSlot = (options: [string, string][]): ChoiceSlot => ({ key: FUR_KEY, name: 'Fur', options: options.map(([id, name]) => ({ id, name, description: `${name} fur.` })) });
const CAT_FUR = furSlot([['ginger', 'Ginger'], ['tabby', 'Grey tabby'], ['black', 'Black'], ['cream', 'Cream'], ['calico', 'Calico']]);
const RABBIT_FUR = furSlot([['brown', 'Brown'], ['white', 'White'], ['grey', 'Grey'], ['patched', 'Black and white'], ['sandy', 'Sandy']]);

const HERO_VISUAL = { model: 'hero_knight' };

export const SPECIES: SpeciesDef[] = [
  {
    info: {
      id: 'human',
      name: 'Human',
      description: 'Versatile and driven.',
      traitSummaries: ['Resourceful: once per floor, your first missed attack is rerolled.'],
      visual: HERO_VISUAL,
    },
    speed: 6,
    resistances: [],
    hpPerLevel: 0,
    flags: [],
    resources: { inspiration: { name: 'Heroic Inspiration', current: 1, max: 1, refresh: 'floor' } },
  },
  {
    info: {
      id: 'dwarf',
      name: 'Dwarf',
      description: 'Stout and hard to poison.',
      traitSummaries: [
        'Dwarven Resilience: poison resistance and advantage on saves against poison.',
        'Dwarven Toughness: +1 hit point per level.',
      ],
      visual: HERO_VISUAL,
    },
    speed: 6,
    resistances: ['poison'],
    hpPerLevel: 1,
    flags: ['saveAdv_poisoned'],
    resources: {},
  },
  {
    info: {
      id: 'elf',
      name: 'Elf',
      description: 'Graceful, with a mind-warding bloodline.',
      traitSummaries: ['Fey Ancestry: advantage on saves against being charmed.'],
      visual: HERO_VISUAL,
    },
    speed: 6,
    resistances: [],
    hpPerLevel: 0,
    flags: ['saveAdv_charmed'],
    resources: {},
  },
  {
    info: {
      id: 'halfling',
      name: 'Halfling',
      description: 'Small, lucky and hard to rattle.',
      traitSummaries: [
        'Luck: reroll a 1 on a d20 roll.',
        'Brave: advantage on saves against Frightened.',
        'Nimbleness: move through larger creatures.',
      ],
      visual: HERO_VISUAL,
    },
    speed: 6,
    size: 'small',
    resistances: [],
    hpPerLevel: 0,
    flags: ['saveAdv_frightened', 'luck', 'nimbleness'],
    resources: {},
  },
  {
    info: {
      id: 'orc',
      name: 'Orc',
      description: 'Relentless and hard to put down.',
      traitSummaries: [
        'Adrenaline Rush: bonus action Dash and temp HP equal to proficiency bonus. Proficiency bonus uses; short or long rest.',
        'Relentless Endurance: drop to 1 HP instead of 0, once per long rest.',
      ],
      visual: HERO_VISUAL,
    },
    speed: 6,
    resistances: [],
    hpPerLevel: 0,
    flags: [],
    resources: {},
    resourcesAt: (level) => ({
      [ADRENALINE_KEY]: { name: 'Adrenaline Rush', current: proficiencyForLevel(level), max: proficiencyForLevel(level), refresh: 'shortRest' },
      [RELENTLESS_KEY]: { name: 'Relentless Endurance', current: 1, max: 1, refresh: 'longRest' },
    }),
  },
  {
    info: {
      id: 'dragonborn',
      name: 'Dragonborn',
      description: 'Draconic blood and a breath of elemental fury.',
      traitSummaries: [
        'Breath Weapon: 15-ft cone, Dexterity save, 1d10 (more at 5, 11, 17). Replaces one attack. Proficiency bonus uses per long rest.',
        'Damage Resistance to your ancestry type.',
      ],
      visual: HERO_VISUAL,
      choices: [ANCESTRY_SLOT],
      defaultChoices: { [ANCESTRY_KEY]: 'red' },
    },
    speed: 6,
    resistances: [],
    hpPerLevel: 0,
    flags: [],
    resources: {},
    resourcesAt: (level) => ({
      [BREATH_KEY]: { name: 'Breath Weapon', current: proficiencyForLevel(level), max: proficiencyForLevel(level), refresh: 'longRest' },
    }),
    choiceResistances: { [ANCESTRY_KEY]: DRACONIC_ANCESTRY },
  },
  {
    info: {
      id: 'tiefling',
      name: 'Tiefling',
      description: 'Touched by the lower planes.',
      traitSummaries: ['Fiendish Legacy: resistance and a cantrip, by legacy (Charisma).'],
      visual: HERO_VISUAL,
      choices: [LEGACY_SLOT],
      defaultChoices: { [LEGACY_KEY]: 'infernal' },
    },
    speed: 6,
    resistances: [],
    hpPerLevel: 0,
    flags: [],
    resources: {},
    choiceResistances: { [LEGACY_KEY]: { abyssal: 'poison', chthonic: 'necrotic', infernal: 'fire' } },
    choiceCantrips: { [LEGACY_KEY]: { abyssal: 'poison_spray', chthonic: 'chill_touch', infernal: 'fire_bolt' } },
  },
  {
    info: {
      id: 'hopling',
      name: 'Hopling',
      description: 'Quick-eared rabbit folk.',
      traitSummaries: [
        'Long Ears: +5 to passive Perception.',
        'Hard to Surprise: an ambush never catches you flat-footed.',
        'Spring Away: once per short rest, when a melee hit leaves you below half HP, you hop up to 10 ft away without provoking.',
        'Light Feet: rubble and undergrowth never slow you.',
      ],
      visual: HERO_VISUAL,
      choices: [
        RABBIT_FUR,
        {
          key: 'hoplingSize',
          name: 'Size',
          options: [
            { id: 'small', name: 'Small', description: 'Slip through the space of larger creatures.' },
            { id: 'medium', name: 'Medium', description: 'Taller build.' },
          ],
        },
      ],
      defaultChoices: { [FUR_KEY]: 'brown', hoplingSize: 'small' },
    },
    speed: 6,
    size: 'small',
    resistances: [],
    hpPerLevel: 0,
    flags: ['longEars', 'hardToSurprise', 'lightFeet'],
    resources: { [SPRING_AWAY_KEY]: { name: 'Spring Away', current: 1, max: 1, refresh: 'shortRest' } },
  },
  {
    info: {
      id: 'whiskerfolk',
      name: 'Whiskerfolk',
      description: 'Light-footed cat folk.',
      traitSummaries: [
        'Claws: unarmed strikes deal 1d6 slashing.',
        'Soft Landing: half damage from falls.',
        'Quiet Paws: trained in Stealth.',
        'Pounce: bonus action, once per short rest: move 20 ft further this turn.',
      ],
      visual: HERO_VISUAL,
      choices: [CAT_FUR],
      defaultChoices: { [FUR_KEY]: 'ginger' },
    },
    speed: 6,
    skills: ['stealth'],
    resistances: [],
    hpPerLevel: 0,
    flags: ['claws', 'softLanding'],
    resources: { [POUNCE_KEY]: { name: 'Pounce', current: 1, max: 1, refresh: 'shortRest' } },
  },
];

export function getSpecies(id: string): SpeciesDef | undefined {
  return SPECIES.find((s) => s.info.id === id);
}

/** Whether a species has a hidden trait flag (out-of-combat checks: Long Ears). */
export function speciesHasFlag(speciesId: string, flag: string): boolean {
  return getSpecies(speciesId)?.flags.includes(flag) ?? false;
}

/** Skills the species is trained in. */
export function speciesSkills(speciesId: string): Skill[] {
  return getSpecies(speciesId)?.skills ?? [];
}

export function speciesFlagPools(def: SpeciesDef): Record<string, ResourcePool> {
  const out: Record<string, ResourcePool> = {};
  for (const f of def.flags) out['_' + f] = flagPool(f);
  return out;
}

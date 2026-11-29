import type { Ability, BackgroundInfo, ChoiceSlot, FeatInfo, SpellDef } from '../core/types';
import { MI_ABILITIES, MI_KEYS, offeredSpells } from './spells';

const ABILITY_NAMES: Record<Ability, string> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};

const spellOptions = (spells: SpellDef[]): ChoiceSlot['options'] =>
  spells.map((s) => ({ id: s.id, name: s.name, description: s.description }));

function magicInitiate(list: 'cleric' | 'wizard'): FeatInfo {
  const listName = list === 'cleric' ? 'Cleric' : 'Wizard';
  const cantrips = spellOptions(offeredSpells(list, 0));
  return {
    id: `magic_initiate_${list}`,
    name: `Magic Initiate (${listName})`,
    description: `Two cantrips and one level 1 spell from the ${listName} list.`,
    summaries: [
      'Two cantrips cast at will, and one level 1 spell cast once per long rest.',
      'Spell attack bonus: proficiency + ability modifier. Save DC: 8 + proficiency + ability modifier.',
      'Cantrip damage grows at character levels 5, 11 and 17.',
      'Spellcasting ability: Intelligence, Wisdom or Charisma.',
    ],
    choices: [
      { key: MI_KEYS.cantrip1, name: 'Cantrip 1', options: cantrips, group: 'mi_cantrip' },
      { key: MI_KEYS.cantrip2, name: 'Cantrip 2', options: cantrips, group: 'mi_cantrip' },
      { key: MI_KEYS.spell, name: 'Level 1 spell', options: spellOptions(offeredSpells(list, 1)) },
      {
        key: MI_KEYS.ability,
        name: 'Spellcasting ability',
        options: MI_ABILITIES.map((a) => ({ id: a, name: ABILITY_NAMES[a], description: `Spell attacks and save DCs use ${ABILITY_NAMES[a]}.` })),
      },
    ],
  };
}

/** SRD 5.2 backgrounds, each with its origin feat. */
export const BACKGROUNDS: BackgroundInfo[] = [
  {
    id: 'soldier',
    name: 'Soldier',
    description: 'Trained in a war band or militia.',
    skills: ['athletics', 'intimidation'],
    feat: {
      id: 'savage_attacker',
      name: 'Savage Attacker',
      description: 'Trained for damaging strikes.',
      summaries: ["Once per turn, roll a weapon's damage dice twice on a hit and use the higher roll."],
      choices: [],
    },
  },
  {
    id: 'criminal',
    name: 'Criminal',
    description: 'Lived by theft in the shadows.',
    skills: ['sleightOfHand', 'stealth'],
    feat: {
      id: 'alert',
      name: 'Alert',
      description: 'Always watching for danger.',
      summaries: ['Add your proficiency bonus to initiative.'],
      choices: [],
    },
  },
  {
    id: 'sage',
    name: 'Sage',
    description: 'Years of study in libraries.',
    skills: ['arcana', 'history'],
    feat: magicInitiate('wizard'),
  },
  {
    id: 'acolyte',
    name: 'Acolyte',
    description: 'Served in a temple.',
    skills: ['insight', 'religion'],
    feat: magicInitiate('cleric'),
  },
];

export function getBackground(id: string): BackgroundInfo | undefined {
  return BACKGROUNDS.find((b) => b.id === id);
}

/**
 * Every origin feat in the game, in background order (one entry per feat id). House rule: any hero may take any of them,
 * whatever the background; the background's own feat is only the default.
 */
export const ORIGIN_FEATS: FeatInfo[] = BACKGROUNDS.map((b) => b.feat).filter((f, i, a): f is FeatInfo => f !== undefined && a.findIndex((x) => x?.id === f.id) === i);

export function getOriginFeat(id: string): FeatInfo | undefined {
  return ORIGIN_FEATS.find((f) => f.id === id);
}

/** Key in `build.choices` that holds the origin feat pick (feat id). Absent (old builds): the background's own feat. */
export const ORIGIN_FEAT_KEY = 'originFeat';

/** The origin feat of a build: the pick, else its background's traditional feat. An unknown pick counts as none. */
export function buildOriginFeat(build: { backgroundId: string; choices?: Record<string, string> }): FeatInfo | undefined {
  const picked = build.choices?.[ORIGIN_FEAT_KEY];
  if (picked !== undefined) return getOriginFeat(picked);
  return getBackground(build.backgroundId)?.feat;
}

const FEAT_FLAGS: Record<string, string[]> = { savage_attacker: ['savageAttacker'], alert: ['alert'] };

/** Hidden combat flags granted by an origin feat id. */
export function featFlags(featId: string | undefined): string[] {
  return featId ? [...(FEAT_FLAGS[featId] ?? [])] : [];
}

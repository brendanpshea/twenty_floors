/**
 * Shapechange forms: the monster stat blocks a hero can take on with a transformation spell (see the `polymorph` passive with
 * `keepMind`, src/rules/combat.ts `takeForm`, and the form spells in src/data/spells.ts / src/data/buffs.ts).
 *
 * HOUSE RULE (Shapechange, SRD 9th-level spell): the SRD lets you take any creature of CR at most your level. Here each class has a short,
 * fixed list of forms of its own, each a separate spell (the form is chosen by picking the spell):
 *  - the Warlock (Fiend Patron), Mystic Arcanum 9th, once per long rest, no slot: fiendish and dark forms, CR at most the Warlock level
 *    (Death Knight CR 17 at level 17, Balor CR 19 at level 19, Pit Fiend CR 20 at level 20);
 *  - the Dawnfire Cleric, "Dawn Wyrm Form", a 9th-level slot: an adult gold dragon (below).
 *
 * `FORMS` holds the forms that are not roaming monsters. `formDef` finds any form: this table first, then the monster list.
 */
import type { MonsterDef } from '../core/types';
import { MONSTERS } from './monsters';

/**
 * HOUSE RULE: the game has no adult gold dragon. This one is built from the adult silver dragon's stat block (the nearest existing metallic
 * adult, CR 16) with the young gold dragon's fire: gold colours, fire immunity, a Fire Breath of 12d10 (a 60-ft. cone, Dexterity save) and
 * fire in each Rend, as the SRD adult gold dragon has. The silver dragon's paralyzing breath, spells and legendary actions are left out,
 * and so is the gold dragon's Weakening Breath and flight (as in the young gold dragon's entry). Hit points 243, AC 19, as the SRD adult gold dragon.
 */
function adultGold(): MonsterDef | undefined {
  const silver = MONSTERS.find((m) => m.id === 'adult_silver_dragon');
  const youngGold = MONSTERS.find((m) => m.id === 'young_gold_dragon');
  if (!silver || !youngGold) return undefined;
  const clone = JSON.parse(JSON.stringify(silver)) as MonsterDef;
  const rend = clone.actions.find((a) => a.id === 'rend');
  if (rend?.damage) rend.damage = rend.damage.map((d) => (d.type === 'cold' ? { ...d, type: 'fire' as const } : d));
  if (rend) rend.description = 'Gilded claws that reach a long way and leave a trail of embers.';
  const breath = JSON.parse(JSON.stringify(youngGold.actions.find((a) => a.id === 'fire_breath'))) as MonsterDef['actions'][number];
  breath.targeting = { kind: 'point', range: 0, area: { shape: 'cone', size: 12 } };
  breath.save = { ability: 'dex', dc: 21, halfOnSave: true };
  breath.damage = [{ dice: '12d10', type: 'fire' }];
  const keep = clone.actions.filter((a) => a.id === 'multiattack' || a.id === 'rend');
  const def: MonsterDef = {
    ...clone,
    id: 'adult_gold_dragon',
    name: 'Adult Gold Dragon',
    cr: 17,
    xp: 18000,
    ac: 19,
    hp: 243,
    hpDice: '18d12+126',
    abilities: { str: 27, dex: 14, con: 25, int: 16, wis: 15, cha: 24 },
    proficiencyBonus: 6,
    saveProficiencies: ['dex', 'con', 'wis', 'cha'],
    immunities: ['fire'],
    actions: [...keep, breath],
    // A hero stands in one cell, so the Huge dragon is drawn smaller than the monster (2.1): about two cells wide, not the whole view.
    visual: { model: 'dragon_gold', scale: 1.7 },
    themes: [],
    description: 'A gilded dragon of dawn and fire (a form, not a monster).',
  };
  delete def.legendary;
  return def;
}

/**
 * The Balor's own model is the imp scaled up 3.3 times, which reads as a giant imp. As a form it wears the winged vrock model, larger and
 * fire-tinted (no new assets); the monster is unchanged. The statistics are the Balor's.
 */
function balorForm(): MonsterDef | undefined {
  const balor = MONSTERS.find((m) => m.id === 'balor');
  if (!balor) return undefined;
  return { ...balor, visual: { model: 'fiend_vrock', tint: 0xff5020, scale: 1.85 } };
}

const gold = adultGold();
const balor = balorForm();
export const FORMS: Record<string, MonsterDef> = { ...(gold ? { [gold.id]: gold } : {}), ...(balor ? { balor } : {}) };

/** The stat block of a form: a form of its own, or any monster. */
export function formDef(id: string): MonsterDef | undefined {
  return FORMS[id] ?? MONSTERS.find((m) => m.id === id);
}

/** One form a spell gives. */
export interface FormSpec {
  /** The spell id (src/data/spells.ts) and its buff id (src/data/buffs.ts) are the same. */
  id: string;
  /** The monster (or FORMS) id. */
  monsterId: string;
  /** Class level at which the form is on offer (the SRD's "challenge rating up to your level" for the Warlock). */
  level: number;
}

/** HOUSE RULE: the Warlock's Shapechange forms, best first. */
export const WARLOCK_FORMS: readonly FormSpec[] = [
  { id: 'shapechange_pit_fiend', monsterId: 'pit_fiend', level: 20 },
  { id: 'shapechange_balor', monsterId: 'balor', level: 19 },
  { id: 'shapechange_death_knight', monsterId: 'death_knight', level: 17 },
];

/** HOUSE RULE: the Dawnfire Cleric's form (a 9th-level slot). */
export const CLERIC_FORM: FormSpec = { id: 'dawn_wyrm_form', monsterId: 'adult_gold_dragon', level: 17 };

/** Balance measuring: SHAPE_FORM=0 keeps the scripted hero from using a form (the spells stay in the list). */
export const formsOff = (): boolean => (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['SHAPE_FORM'] === '0';

/** The ids of every form spell. */
export const FORM_SPELL_IDS: ReadonlySet<string> = new Set([...WARLOCK_FORMS.map((f) => f.id), CLERIC_FORM.id]);

/** The form spell that gives a form (by the monster id), if any. */
export const formSpecOf = (monsterId: string): FormSpec | undefined => [...WARLOCK_FORMS, CLERIC_FORM].find((f) => f.monsterId === monsterId);

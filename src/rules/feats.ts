import type { Ability, CharacterBuild, ChoiceSlot, FeatOffer, PassiveEffect } from '../core/types';
import { GENERAL_FEATS, type FeatDef } from '../data/feats';
import { ORIGIN_FEATS, buildOriginFeat, featFlags } from './backgrounds';
import { FIGHTING_STYLES, classFor } from './classes';
import { MI_KEYS } from './spells';
import { ABILITIES } from './util';

/**
 * Feats: what a hero may take at an Ability Score Improvement level instead of the ability scores.
 *
 * STORAGE (`build.choices`): the ASI slot key keeps its name (`asi4`, `asi6`...). An ability score pick is the old value
 * ("str+2", "str+1,dex+1"); a feat pick is `feat:<id>` (FEAT_PREFIX). A feat with a +1 (or Unshakable's save) keeps the
 * ability in `<slot key>_ability` (`asi8_ability: 'dex'`). Magic Initiate keeps its picks in the usual `mi_*` keys.
 * Old builds with plain ASI values need nothing and read exactly as before.
 *
 * ADDING A FEAT: flip `implemented` to true in src/data/feats.ts and give it its effect through one of the hooks:
 *  - `flags` (data): hidden combat flags, read in combat.ts with `hasFlag(creature, '<flag>')` (toCreature copies them);
 *  - `passives` (data): item-style passives, picked up by `creaturePassives` (speed, AC, saves, max HP...);
 *  - `prerequisite` / `reason` below, for what the class must be able to do;
 *  - for AC, equipment or numbers computed per hero, read `hasFeat(build, id)` where the rule lives (computeAc, weaponActions,
 *    toCreature in character.ts) and put hero-derived numbers into a `_flag` resource there (see `_ironclad`).
 * Then add the id to the suggested list of the builds that want it (`SUGGESTED_FEATS`).
 */
export const FEAT_PREFIX = 'feat:';

export interface Feat extends FeatDef {
  kind: 'general' | 'style' | 'origin';
  /** What the class must be able to do (a build check, not about the current gear). */
  prerequisite?: (build: CharacterBuild) => boolean;
  /** Short reason shown when the prerequisite fails. */
  reason?: string;
  /** Follow-up choices (Magic Initiate). */
  slots?: ChoiceSlot[];
}

const HEAVY_ARMOR_CLASSES = ['fighter', 'paladin'];

const PREREQS: Record<string, { test: (b: CharacterBuild) => boolean; reason: string }> = {
  ironclad: { test: (b) => HEAVY_ARMOR_CLASSES.includes(b.classId), reason: 'Needs heavy armor training.' },
  steady_focus: { test: (b) => !!classFor(b)?.castingAbility || b.choices['mi_ability'] !== undefined, reason: 'Needs a spellcasting ability.' },
};

/** The hero's spellcasting ability: the class's (or subclass's), else the Magic Initiate ability. */
export function castingAbilityOf(b: { classId: string; choices: Record<string, string> }): Ability | undefined {
  const own = classFor(b as CharacterBuild)?.castingAbility;
  if (own) return own;
  const mi = b.choices['mi_ability'];
  return ABILITIES.includes(mi as Ability) ? (mi as Ability) : undefined;
}

/** The abilities a feat's +1 may go to for this build (Steady Focus: the casting ability only). */
export function featAbilityOptions(build: CharacterBuild, feat: FeatDef): Ability[] {
  if (feat.id === 'steady_focus') {
    const own = castingAbilityOf(build);
    return own ? [own] : [];
  }
  return feat.abilityOptions ?? [];
}

function buildRegistry(): Feat[] {
  const out: Feat[] = GENERAL_FEATS.map((f) => {
    const pre = PREREQS[f.id];
    return { ...f, kind: 'general' as const, ...(pre ? { prerequisite: pre.test, reason: pre.reason } : {}) };
  });
  for (const s of FIGHTING_STYLES) {
    const key = `style_${s.id}`;
    out.push({
      id: key,
      name: `Style: ${s.name}`,
      summary: s.description,
      kind: 'style',
      implemented: true,
      prerequisite: (b) => !ownStyles(b).includes(s.id),
      reason: 'You already have this style.',
    });
  }
  for (const f of ORIGIN_FEATS) {
    const magic = f.id.startsWith('magic_initiate');
    out.push({
      id: f.id,
      name: f.name,
      summary: f.summaries[0] ?? f.description,
      kind: 'origin',
      implemented: true,
      flags: featFlags(f.id),
      ...(f.choices.length > 0 ? { slots: f.choices } : {}),
      prerequisite: (b) => buildOriginFeat(b)?.id !== f.id && !(magic && b.choices[MI_KEYS.ability] !== undefined),
      reason: magic ? 'You already have Magic Initiate.' : 'You already have this feat.',
    });
  }
  return out;
}

/** Every feat, offered or not. */
export const FEATS: Feat[] = buildRegistry();

export function getFeat(id: string): Feat | undefined {
  return FEATS.find((f) => f.id === id);
}

/** The feats shown to the player: the implemented ones. */
export const OFFERED_FEATS: Feat[] = FEATS.filter((f) => f.implemented);

/** The feat id in a stored ASI value (`feat:deadeye`), or undefined for an ability score pick. */
export function featIdOf(value: string | undefined): string | undefined {
  return value !== undefined && value.startsWith(FEAT_PREFIX) ? value.slice(FEAT_PREFIX.length) : undefined;
}

export interface FeatPick {
  /** The ASI slot key (`asi8`). */
  key: string;
  level: number;
  id: string;
  /** The ability stored beside it (the +1, or Unshakable's save), if it names one. */
  ability?: Ability;
}

/** The level-up slot keys that hold feats or ability scores, in level order. */
export function asiKeys(choices: Record<string, string> | undefined): string[] {
  return Object.keys(choices ?? {})
    .filter((k) => /^asi\d+$/.test(k))
    .sort((x, y) => Number(x.slice(3)) - Number(y.slice(3)));
}

/** The feats taken at level-up, in level order (a feat may appear twice: Unshakable). */
export function featPicks(build: { choices?: Record<string, string> }): FeatPick[] {
  const c = build.choices ?? {};
  const out: FeatPick[] = [];
  for (const key of asiKeys(c)) {
    const id = featIdOf(c[key]);
    if (id === undefined) continue;
    const raw = c[`${key}_ability`];
    out.push({ key, level: Number(key.slice(3)), id, ...(ABILITIES.includes(raw as Ability) ? { ability: raw as Ability } : {}) });
  }
  return out;
}

/** The ability a feat pick's +1 goes to: the stored one when it is allowed, else the feat's first option; none for no +1. */
export function featBonusAbility(pick: FeatPick, build?: { classId: string; choices: Record<string, string> }): Ability | undefined {
  const feat = getFeat(pick.id);
  if (!feat) return undefined;
  if (feat.chooseSave) return pick.ability;
  const opts = build ? featAbilityOptions(build as CharacterBuild, feat) : (feat.abilityOptions ?? []);
  return pick.ability && opts.includes(pick.ability) ? pick.ability : opts[0];
}

export function hasFeat(build: { choices?: Record<string, string> }, id: string): boolean {
  return featPicks(build).some((p) => p.id === id);
}

/** Fighting styles the hero has from style feats (ids like 'dueling'). */
export function featStyles(build: { choices?: Record<string, string> }): string[] {
  return featPicks(build).flatMap((p) => (p.id.startsWith('style_') ? [p.id.slice('style_'.length)] : []));
}

function ownStyles(b: CharacterBuild): string[] {
  return [b.choices['fightingStyle'], b.choices['fightingStyle2'], ...featStyles(b)].filter((s): s is string => typeof s === 'string');
}

/** Saving throws gained from Unshakable. */
export function featSaves(build: { choices?: Record<string, string> }): Ability[] {
  return featPicks(build).flatMap((p) => (p.id === 'unshakable' && p.ability ? [p.ability] : []));
}

/** Hidden combat flags from the feats taken (the origin feat of the build is read separately). */
export function featFlagsOf(build: { choices?: Record<string, string> }): string[] {
  return [...new Set(featPicks(build).flatMap((p) => getFeat(p.id)?.flags ?? []))];
}

/** Item-style passives from the feats taken. */
export function featPassivesOf(build: { choices?: Record<string, string> }): PassiveEffect[] {
  return featPicks(build).flatMap((p) => getFeat(p.id)?.passives ?? []);
}

/** Feats taken, for the character sheet: name and one line (Unshakable names its save). */
export function featSummaries(build: { choices?: Record<string, string> }): { name: string; summary: string }[] {
  return featPicks(build).flatMap((p) => {
    const f = getFeat(p.id);
    if (!f) return [];
    return [{ name: f.chooseSave && p.ability ? `${f.name} (${p.ability.toUpperCase()})` : f.name, summary: f.summary }];
  });
}

/** Why a feat cannot be taken now, or undefined when it can. Everything is single-take except Unshakable. */
export function featBlock(build: CharacterBuild, feat: Feat): string | undefined {
  if (feat.id !== 'unshakable' && hasFeat(build, feat.id)) return 'Already taken.';
  if (feat.prerequisite && !feat.prerequisite(build)) return feat.reason ?? 'Not available.';
  if (feat.chooseSave && unshakableChoices(build).length === 0) return 'You have every save already.';
  return undefined;
}

/** The abilities Unshakable could still add: not a class save and not taken before. */
export function unshakableChoices(build: CharacterBuild): Ability[] {
  const have = new Set<Ability>([...(classFor(build)?.saves ?? []), ...featSaves(build)]);
  return ABILITIES.filter((a) => !have.has(a));
}

/** The feats offered in the ASI slot `key` for this build (implemented ones, with prerequisites checked). */
export function featOffers(build: CharacterBuild, key: string): FeatOffer[] {
  return OFFERED_FEATS.map((f) => {
    const disabled = featBlock(build, f);
    const abilityOptions = f.chooseSave ? unshakableChoices(build) : featAbilityOptions(build, f);
    const offer: FeatOffer = { id: f.id, name: f.name, summary: f.summary };
    if (abilityOptions && abilityOptions.length > 0) {
      offer.abilityOptions = [...abilityOptions];
      offer.abilityKey = `${key}_ability`;
      if (f.chooseSave) offer.abilityLabel = 'Save proficiency';
    }
    if (f.slots) offer.slots = f.slots.map((s) => ({ ...s, options: s.options.map((o) => ({ ...o })) }));
    if (disabled) offer.disabled = disabled;
    return offer;
  });
}

// ------------------------------------------------------------------ suggestions

export type BuildKind = 'shield' | 'greatWeapon' | 'archer' | 'blades' | 'wizardKnight' | 'paladin' | 'rangerArcher' | 'rangerBlades' | 'other';

/** Which of the standard builds a hero is, from class, subclass and fighting style. */
export function buildKind(build: { classId: string; choices: Record<string, string> }): BuildKind {
  const style = build.choices['fightingStyle'];
  if (build.classId === 'paladin') return 'paladin';
  if (build.classId === 'ranger') return style === 'twoWeaponFighting' || build.choices['startingKit'] === 'b' ? 'rangerBlades' : 'rangerArcher';
  if (build.classId !== 'fighter') return 'other';
  if (build.choices['subclass'] === 'wizard_knight') return 'wizardKnight';
  if (style === 'archery') return 'archer';
  if (style === 'twoWeaponFighting') return 'blades';
  if (style === 'greatWeaponFighting') return 'greatWeapon';
  return 'shield';
}

/** The build's suggested feats, in order. Unimplemented ones may be named here; they are skipped until they exist. */
export const SUGGESTED_FEATS: Record<BuildKind, string[]> = {
  shield: ['bulwark', 'warden'],
  greatWeapon: ['heavy_hitter', 'enduring'],
  archer: ['deadeye', 'fleetfoot'],
  blades: ['twin_blades', 'enduring'],
  wizardKnight: ['steady_focus', 'bulwark'],
  paladin: ['rally', 'steady_focus'],
  rangerArcher: ['deadeye', 'ghost'],
  rangerBlades: ['twin_blades', 'warden'],
  other: [],
};

/** The suggested feats that can be taken now, in order. */
export function suggestedFeatIds(build: CharacterBuild, offers: FeatOffer[]): string[] {
  const ok = new Set(offers.filter((o) => !o.disabled).map((o) => o.id));
  return SUGGESTED_FEATS[buildKind(build)].filter((id) => ok.has(id));
}

// ------------------------------------------------------------------ validation

const AB = '(?:str|dex|con|int|wis|cha)';
const ASI_VALUE = new RegExp(`^(?:${AB}\\+2|${AB}\\+1,${AB}\\+1)$`);

/** Problems with the level-up picks stored in a build: old ability score values, feat picks, their abilities and sub-choices. */
export function validateLevelPicks(build: CharacterBuild): string[] {
  const errors: string[] = [];
  const c = build.choices ?? {};
  for (const key of asiKeys(c)) {
    const value = c[key] as string;
    const id = featIdOf(value);
    if (id === undefined) {
      if (!ASI_VALUE.test(value)) errors.push(`Invalid ability score improvement: ${value}.`);
      continue;
    }
    const feat = getFeat(id);
    if (!feat || !feat.implemented) {
      errors.push(`Unknown feat: ${id}.`);
      continue;
    }
    // Prerequisites and "already taken" are checked against the build as it was before this pick.
    const level = Number(key.slice(3));
    const before: Record<string, string> = {};
    for (const [k, v] of Object.entries(c)) {
      const m = /^asi(\d+)(?:_ability)?$/.exec(k);
      if (!m || Number(m[1]) < level) before[k] = v;
    }
    for (const slot of feat.slots ?? []) delete before[slot.key];
    const earlier: CharacterBuild = { ...build, choices: before };
    const blocked = featBlock(earlier, feat);
    if (blocked) errors.push(`${feat.name}: ${blocked}`);
    const ability = c[`${key}_ability`];
    const options = feat.chooseSave ? unshakableChoices(earlier) : featAbilityOptions(earlier, feat);
    if (feat.chooseSave && !options.includes(ability as Ability)) errors.push(`${feat.name}: choose an ability that is not yet a saving throw proficiency.`);
    else if (!feat.chooseSave && ability !== undefined && !options.includes(ability as Ability)) errors.push(`${feat.name}: invalid ability ${ability}.`);
    const byGroup = new Map<string, string[]>();
    for (const slot of feat.slots ?? []) {
      const v = c[slot.key];
      if (v === undefined || !slot.options.some((o) => o.id === v)) errors.push(`Invalid ${slot.name} for ${feat.name}.`);
      else if (slot.group) byGroup.set(slot.group, [...(byGroup.get(slot.group) ?? []), v]);
    }
    for (const picks of byGroup.values()) if (new Set(picks).size !== picks.length) errors.push(`${feat.name}: choose different options for each slot.`);
  }
  return errors;
}

/** Choice keys the level-up picks own (stored beside the ability score slots). */
export function isLevelPickKey(key: string, build: CharacterBuild): boolean {
  if (/^asi\d+(?:_ability)?$/.test(key) || /^mastery\d+$/.test(key) || key === 'fightingStyle2' || key === 'epicBoon' || /^invocation\d+$/.test(key) || key === 'fiendResist') return true;
  return featPicks(build).some((p) => getFeat(p.id)?.slots?.some((s) => s.key === key));
}

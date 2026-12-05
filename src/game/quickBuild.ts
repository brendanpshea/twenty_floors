import { isSkinId, SKIN_KEY, skinForFace } from '../core/skin';
import type { CharacterBuild, PlayerCharacter } from '../core/types';
import {
  applyLevelUp,
  buildFromPreset,
  createCharacter,
  getClass,
  getCreationOptions,
  stylePreset,
  migrateEquipment,
  previewLevelUp,
  suggestedLevelChoices,
  validateBuild,
} from '../rules';

/** Dev choices for a quick-built hero (?preset=, ?background=, ?spell=). */
export interface QuickOptions {
  /** A BuildPreset id, or a loose spelling of one ("greatweapon" for "great_weapon"). Default: the first preset. */
  preset?: string;
  /** A class id. Default: Fighter. */
  cls?: string;
  /** A subclass id of that class. Default: its first. */
  subclass?: string;
  /** A fighting style id (or loose spelling, e.g. "greatweaponfighting"); sets the kit and the default abilities. Default: the preset's style. */
  style?: string;
  /** A background id. Default: the first background. */
  background?: string;
  /** The first-level spell a Magic Initiate background picks. */
  spell?: string;
  /** A species id (default: the first), its fur coat and the painted face (hero_<species>_<n>). */
  species?: string;
  fur?: string;
  /** A skin tone id of the species' palette (src/core/skin.ts). */
  skin?: string;
  face?: string;
  name?: string;
}

const loose = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Cantrips and the first-level spell a Magic Initiate hero takes when nothing says otherwise. */
const FEAT_DEFAULTS: Record<string, string> = {
  mi_cantrip1: 'fire_bolt',
  mi_cantrip2: 'true_strike',
  mi_spell: 'magic_missile',
};
const ACOLYTE_DEFAULTS: Record<string, string> = {
  mi_cantrip1: 'sacred_flame',
  mi_cantrip2: 'resistance',
  mi_spell: 'cure_wounds',
};

/** A valid ready-made hero (a Fighter), for ?depth=, ?autoplay= and tests. */
export function quickBuild(name = 'Aldric', opts: QuickOptions = {}): CharacterBuild {
  const options = getCreationOptions();
  const cls = options.classes.find((c) => loose(c.id) === loose(opts.cls ?? 'fighter')) ?? options.classes.find((c) => c.id === 'fighter') ?? options.classes[0];
  const bg = options.backgrounds.find((b) => loose(b.id) === loose(opts.background ?? '')) ?? options.backgrounds[0];
  const species = options.species.find((x) => x.id === opts.species) ?? options.species[0];
  if (!cls || !bg || !species) throw new Error('No creation options available');
  const def = getClass(cls.id);
  if (!def) throw new Error(`Unknown class: ${cls.id}`);
  const presets = cls.presets ?? [];
  const named = presets.find((p) => loose(p.id) === loose(opts.preset ?? '') || loose(p.name) === loose(opts.preset ?? ''));
  // A preset that belongs to a subclass (the Warlock's Bound Blade) brings it along unless one was asked for.
  const subclass = (cls.subclasses ?? []).find((s) => loose(s.id) === loose(opts.subclass ?? '') || (!opts.subclass && s.id === named?.subclass))?.id ?? cls.subclasses?.[0]?.id;
  const styleId = cls.styles.find((s) => loose(s.id) === loose(opts.style ?? '') || loose(s.name) === loose(opts.style ?? ''))?.id;
  // The default preset is the first one of the subclass (a preset with no subclass is the class's first subclass's).
  const own = presets.filter((p) => (p.subclass ?? cls.subclasses?.[0]?.id) === subclass);
  const base = named ?? own[0] ?? presets[0];
  // A non-default subclass (the Wizard Knight) takes the style's preset, so its casting ability gets the third score.
  const otherSubclass = subclass !== undefined && subclass !== cls.subclasses?.[0]?.id;
  const preset =
    styleId ? stylePreset(def, subclass, styleId)
    : own.length > 0 ? (base as NonNullable<typeof base>)
    : otherSubclass ? stylePreset(def, subclass, base?.choices['fightingStyle'] ?? cls.styles[0]?.id)
    : (base ?? stylePreset(def, subclass, cls.styles[0]?.id));
  const defaults = bg.id === 'acolyte' ? ACOLYTE_DEFAULTS : FEAT_DEFAULTS;
  const featChoices: Record<string, string> = {};
  for (const slot of bg.feat?.choices ?? []) {
    const wanted = slot.key === 'mi_spell' && opts.spell ? opts.spell : defaults[slot.key];
    if (wanted && slot.options.some((o) => o.id === wanted)) featChoices[slot.key] = wanted;
  }
  const build = buildFromPreset(preset, bg.id, { name: opts.name ?? name, speciesId: species.id, classId: cls.id, featChoices, ...(subclass ? { subclass } : {}) });
  if (opts.fur && species.choices?.some((c) => c.key === 'fur' && c.options.some((o) => o.id === opts.fur))) build.choices['fur'] = opts.fur;
  if (opts.face) build.portrait = opts.face;
  // No explicit tone: the one nearest to the face, like the creation screen. An unknown id is ignored.
  const tone = isSkinId(species.id, opts.skin) ? opts.skin : build.portrait ? skinForFace(build.portrait) : undefined;
  if (isSkinId(species.id, tone)) build.choices[SKIN_KEY] = tone;
  const errors = validateBuild(build);
  if (errors.length > 0) throw new Error(`quickBuild is invalid: ${errors.join(' ')}`);
  return build;
}

/** The level-up picks a sensible hero takes (every slot filled, including the Ability Score Improvement). */
export function defaultLevelChoices(pc: PlayerCharacter): Record<string, string> {
  return suggestedLevelChoices(pc);
}

/** A quick-built hero levelled up to `level` (as far as the rules allow). */
export function quickCharacter(level = 1, opts: QuickOptions = {}): PlayerCharacter {
  let pc = migrateEquipment(createCharacter(quickBuild(opts.name ?? 'Aldric', opts)));
  while (pc.level < level && previewLevelUp(pc)) pc = applyLevelUp(pc, defaultLevelChoices(pc));
  return pc;
}

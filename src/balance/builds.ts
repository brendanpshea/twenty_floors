import type { Ability, CharacterBuild } from '../core/types';
import { buildFromPreset } from '../rules';
import { CLERIC, FIGHTER, PALADIN, RANGER, WARLOCK } from '../rules/classes';

const PRESET_BY_KIT: Record<string, string> = { a: 'defender', b: 'great_weapon', c: 'archer', d: 'archer' };

/**
 * The standard scripted heroes used for balance work: the same presets the creation screen offers
 * (kit a Defender, kit b Great Weapon, kit c Archer, kit d Two Blades with Two-Weapon Fighting), with the preset's fighting style unless `style`
 * overrides it. `background` picks the origin feat (soldier: Savage Attacker, criminal: Alert, sage and
 * acolyte: Magic Initiate with the default picks of `buildFromPreset`; see `casterBuild` for tuned picks).
 */
export function heroBuild(kit: 'a' | 'b' | 'c' | 'd' | string, species = 'human', style?: string, background = 'soldier'): CharacterBuild {
  const preset = FIGHTER.presets.find((p) => p.id === (PRESET_BY_KIT[kit] ?? 'defender')) ?? (FIGHTER.presets[0] as (typeof FIGHTER.presets)[number]);
  const build = buildFromPreset(preset, background, { name: 'Sim', speciesId: species });
  build.choices['startingKit'] = kit;
  if (style) build.choices['fightingStyle'] = style;
  else if (kit === 'd') build.choices['fightingStyle'] = 'twoWeaponFighting';
  return build;
}

/**
 * A Wizard Knight (the Fighter's spell-casting subclass): Strength 15, Constitution 14, Intelligence 13 with the kit-a Defender style.
 * Level 3 and up has spells. The default Soldier background raises Strength and Constitution; `background` 'sage' raises Intelligence and Constitution instead (and adds Magic Initiate spells on top).
 */
export function wizardKnightBuild(kit: 'a' | 'b' | 'c' | string = 'a', species = 'human', style?: string, background = 'soldier'): CharacterBuild {
  const build = heroBuild(kit, species, style, background);
  build.baseAbilities = { str: 15, con: 14, int: 13, dex: 12, wis: 10, cha: 8 };
  build.abilityIncreases = background === 'sage' ? { int: 2, con: 1 } : { str: 2, con: 1 };
  build.choices['subclass'] = 'wizard_knight';
  if (build.choices['mi_ability'] !== undefined) build.choices['mi_ability'] = 'int';
  return build;
}

export interface CasterPicks {
  cantrip1?: string;
  cantrip2?: string;
  spell?: string;
}

/**
 * A Magic Initiate hero with the ability scores arranged for the casting stat: Sage raises Intelligence
 * (+2) and Constitution (+1), Acolyte raises Charisma (+2) and Wisdom (+1). The rest of the standard array
 * keeps Strength 15 and Constitution 14 with the kit-a Defender style.
 */
export function casterBuild(background: 'sage' | 'acolyte', kit: string = 'a', picks: CasterPicks = {}, style?: string): CharacterBuild {
  const sage = background === 'sage';
  const base = sage
    ? { str: 15, con: 14, int: 13, dex: 12, wis: 10, cha: 8 }
    : { str: 15, con: 14, cha: 13, dex: 12, wis: 10, int: 8 };
  const ability: Ability = sage ? 'int' : 'cha';
  const build = heroBuild(kit, 'human', style, background);
  build.baseAbilities = base;
  build.abilityIncreases = sage ? { int: 2, con: 1 } : { cha: 2, wis: 1 };
  build.choices['mi_ability'] = ability;
  const defaults = sage
    ? { cantrip1: 'fire_bolt', cantrip2: 'ray_of_frost', spell: 'magic_missile' }
    : { cantrip1: 'sacred_flame', cantrip2: 'resistance', spell: 'guiding_bolt' };
  build.choices['mi_cantrip1'] = picks.cantrip1 ?? defaults.cantrip1;
  build.choices['mi_cantrip2'] = picks.cantrip2 ?? defaults.cantrip2;
  build.choices['mi_spell'] = picks.spell ?? defaults.spell;
  return build;
}

/**
 * The standard scripted Ranger (Hunter): kit a is the Ranger Archer (longbow, Archery), kit b the Ranger Blades (two
 * blades, Two-Weapon Fighting). `style` overrides the preset's fighting style.
 */
export function rangerBuild(kit: 'a' | 'b' | string = 'a', species = 'human', style?: string, background = 'soldier'): CharacterBuild {
  const preset = RANGER.presets.find((p) => p.id === (kit === 'b' ? 'ranger_blades' : 'ranger_archer')) as (typeof RANGER.presets)[number];
  const build = buildFromPreset(preset, background, { name: 'Sim', speciesId: species, classId: 'ranger' });
  build.choices['startingKit'] = kit === 'b' ? 'b' : 'a';
  if (style) build.choices['fightingStyle'] = style;
  return build;
}

/**
 * A Paladin (Oath of Devotion) hero: kit 'a' sword and shield (preset paladin_shield) or 'b' greatsword (paladin_great).
 * Background defaults to soldier (Savage Attacker); 'acolyte' gives Magic Initiate with the default picks.
 */
export function paladinBuild(kit: 'a' | 'b' | string = 'a', species = 'human', style?: string, background = 'soldier'): CharacterBuild {
  const preset = PALADIN.presets.find((p) => p.choices['startingKit'] === kit) ?? (PALADIN.presets[0] as (typeof PALADIN.presets)[number]);
  const build = buildFromPreset(preset, background, { name: 'Sim', speciesId: species, classId: 'paladin' });
  build.choices['startingKit'] = kit;
  if (style) build.choices['fightingStyle'] = style;
  return build;
}

/**
 * A Cleric of the Dawnfire Domain: kit 'a' the Protector (chain mail, shield, warhammer) or 'b' the Thaumaturge (chain shirt, shield, mace,
 * Fire Bolt). Background defaults to criminal (Alert); acolyte gives Magic Initiate (redundant for a Cleric).
 */
export function clericBuild(kit: 'a' | 'b' | string = 'a', species = 'human', background = 'criminal'): CharacterBuild {
  const preset = CLERIC.presets.find((p) => p.choices['startingKit'] === kit) ?? (CLERIC.presets[0] as (typeof CLERIC.presets)[number]);
  const build = buildFromPreset(preset, background, { name: 'Sim', speciesId: species, classId: 'cleric', subclass: 'dawnfire' });
  build.choices['startingKit'] = kit;
  return build;
}

/**
 * A Warlock hero: kit 'c' is the Bound Blade patron (preset warlock_blade: scale mail, shield, longsword, Pact of the Blade); otherwise the Fiend Patron, kit 'a' Shadow Caster (no armor, Armor of Shadows; preset warlock_shadow) or 'b' Leather Warlock (studded leather,
 * Eldritch Mind; preset warlock_leathers). Background defaults to criminal (Alert); the level-ups add Agonizing Blast and the other invocations
 * through `suggestedLevelChoices`. The Warlock is hidden from the creation screen, so this is how the harness gets one.
 */
export function warlockBuild(kit: 'a' | 'b' | string = 'a', species = 'human', background = 'criminal'): CharacterBuild {
  const preset = WARLOCK.presets.find((p) => p.choices['startingKit'] === kit) ?? (WARLOCK.presets[0] as (typeof WARLOCK.presets)[number]);
  const build = buildFromPreset(preset, background, { name: 'Sim', speciesId: species, classId: 'warlock' });
  build.choices['startingKit'] = preset.choices['startingKit'] as string;
  build.choices['subclass'] = preset.subclass ?? 'fiend';
  return build;
}

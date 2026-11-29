import { describe, expect, it } from 'vitest';
import type { CharacterBuild } from '../core/types';
import { quickBuild } from '../game/quickBuild';
import { ORIGIN_FEATS, buildOriginFeat, featFlags } from './backgrounds';
import { buildFromPreset, createCharacter, finalAbilities, getCreationOptions, toCreature, validateBuild } from './character';
import { FIGHTER, RANGER, castingAbilityFor, defaultAbilityPlan, styleKitCandidates, stylePreset, subclassOf, type ClassDef } from './classes';

const ids = (def: ClassDef, style: string): string[] => styleKitCandidates(def, style).map((k) => k.id);

describe('fighting style -> starting kit', () => {
  it('the Fighter maps each style to its kit', () => {
    expect(ids(FIGHTER, 'defense')[0]).toBe('a');
    expect(ids(FIGHTER, 'dueling')[0]).toBe('a');
    expect(ids(FIGHTER, 'greatWeaponFighting')[0]).toBe('b');
    expect(ids(FIGHTER, 'archery')[0]).toBe('c');
    expect(ids(FIGHTER, 'twoWeaponFighting')[0]).toBe('d');
  });

  it('the Two Blades kit has two light blades and no shield', () => {
    const kit = FIGHTER.kits.find((k) => k.id === 'd');
    expect(kit?.equipped).toMatchObject({ mainHand: 'scimitar', offHand: 'shortsword' });
    const pc = createCharacter(buildFromPreset(stylePreset(FIGHTER, 'champion', 'twoWeaponFighting'), 'soldier'));
    expect(pc.equipped).toMatchObject({ mainHand: 'scimitar', offHand: 'shortsword' });
    expect(pc.build.choices['fightingStyle']).toBe('twoWeaponFighting');
  });

  it('without an explicit mapping, the kit whose equipment fits the style is chosen', () => {
    const generic: ClassDef = { ...FIGHTER, styleKits: undefined };
    expect(ids(generic, 'defense')).toEqual(['a']);
    expect(ids(generic, 'dueling')).toEqual(['a']);
    expect(ids(generic, 'greatWeaponFighting')).toEqual(['b']);
    expect(ids(generic, 'archery')).toEqual(['c']);
    // Only the two-blades kit carries two light weapons: the bow kit has a shield in its off hand.
    expect(ids(generic, 'twoWeaponFighting')).toEqual(['d']);
  });

  it('Archery maps to the shield-and-bow kit and Two-Weapon Fighting to the two-blade kit, for the Fighter and the Ranger', () => {
    for (const [def, bow, blades] of [[FIGHTER, 'c', 'd'], [RANGER, 'a', 'b']] as const) {
      const archery = styleKitCandidates(def, 'archery');
      expect(archery[0]?.id).toBe(bow);
      expect(archery[0]?.equipped).toMatchObject({ offHand: 'shield', ranged: 'longbow' });
      const twf = styleKitCandidates(def, 'twoWeaponFighting');
      expect(twf[0]?.id).toBe(blades);
      expect(twf.map((k) => k.id)).not.toContain(bow);
      expect(twf[0]?.equipped.offHand).not.toBe('shield');
      // The generic gear-based fallback agrees.
      const generic: ClassDef = { ...def, styleKits: undefined };
      expect(ids(generic, 'archery')[0]).toBe(bow);
      expect(ids(generic, 'twoWeaponFighting')).toEqual([blades]);
    }
  });

  it('an explicit mapping comes first and the other fitting kits follow', () => {
    const mapped: ClassDef = { ...FIGHTER, styleKits: { twoWeaponFighting: 'c' } };
    expect(ids(mapped, 'twoWeaponFighting')).toEqual(['c', 'd']);
  });

  it('a style no kit fits gets every kit of the class, never an empty list', () => {
    expect(ids(FIGHTER, 'unknownStyle')).toEqual(FIGHTER.kits.map((k) => k.id));
    const shieldless: ClassDef = { ...FIGHTER, styleKits: undefined, kits: FIGHTER.kits.filter((k) => k.id === 'b') };
    expect(ids(shieldless, 'defense')).toEqual(['b']);
  });

  it('creation options expose styles and the kits that fit each', () => {
    const fighter = getCreationOptions().classes.find((c) => c.id === 'fighter');
    expect(fighter?.styles.map((s) => s.id)).toEqual(['defense', 'archery', 'dueling', 'greatWeaponFighting', 'twoWeaponFighting']);
    expect(fighter?.styleKits['archery']).toEqual(['c']);
    expect(fighter?.styleKits['twoWeaponFighting']?.[0]).toBe('d');
    expect(fighter?.subclasses?.[0]?.id).toBe('champion');
  });
});

describe('default ability plan', () => {
  const finalOf = (style: string, sub?: string, def: Parameters<typeof defaultAbilityPlan>[0] = FIGHTER) => {
    const plan = defaultAbilityPlan(def, sub, style);
    const out = { ...plan.abilities };
    for (const [a, v] of Object.entries(plan.increases)) out[a as keyof typeof out] += v as number;
    return { plan, out };
  };

  it('sword, shield and greatsword styles: Strength and Constitution 16/16', () => {
    for (const style of ['defense', 'dueling', 'greatWeaponFighting']) {
      const { plan, out } = finalOf(style);
      expect(plan.abilities).toMatchObject({ str: 15, con: 14, dex: 13 });
      expect(plan.increases).toEqual({ str: 1, con: 2 });
      expect(out.str).toBe(16);
      expect(out.con).toBe(16);
    }
  });

  it('archery and two-weapon fighting: Dexterity and Constitution 16/16', () => {
    for (const style of ['archery', 'twoWeaponFighting']) {
      const { plan, out } = finalOf(style);
      expect(plan.abilities).toMatchObject({ dex: 15, con: 14, str: 13 });
      expect(plan.increases).toEqual({ dex: 1, con: 2 });
      expect(out.dex).toBe(16);
      expect(out.con).toBe(16);
    }
  });

  it('the casting ability of the class or subclass gets the third value', () => {
    const paladin = { castingAbility: 'cha' as const };
    expect(defaultAbilityPlan(paladin, undefined, 'defense').abilities).toMatchObject({ str: 15, con: 14, cha: 13, dex: 12 });
    expect(defaultAbilityPlan(paladin, undefined, 'defense').abilities).toEqual({ str: 15, con: 14, cha: 13, dex: 12, wis: 10, int: 8 });
    const ranger = { castingAbility: 'wis' as const };
    expect(defaultAbilityPlan(ranger, undefined, 'archery').abilities).toEqual({ dex: 15, con: 14, wis: 13, str: 12, cha: 10, int: 8 });
    const knight = { subclasses: [{ id: 'champion' }, { id: 'wizard_knight', castingAbility: 'int' as const }] };
    expect(defaultAbilityPlan(knight, 'wizard_knight', 'greatWeaponFighting').abilities).toMatchObject({ str: 15, con: 14, int: 13 });
    expect(defaultAbilityPlan(knight, 'champion', 'greatWeaponFighting').abilities).toMatchObject({ dex: 13 });
    expect(castingAbilityFor(knight, 'wizard_knight')).toBe('int');
    expect(castingAbilityFor(knight, 'champion')).toBeUndefined();
  });

  it('every plan is a permutation of the standard array', () => {
    for (const style of ['defense', 'archery']) for (const cast of [undefined, 'cha', 'int', 'dex', 'con', 'str'] as const) {
      const plan = defaultAbilityPlan({ castingAbility: cast }, undefined, style);
      expect(Object.values(plan.abilities).sort((a, b) => b - a)).toEqual([15, 14, 13, 12, 10, 8]);
    }
  });

  it('stylePreset builds a valid hero with the style kit and plan', () => {
    for (const style of FIGHTER.choices[0]!.options.map((o) => o.id)) {
      const build = buildFromPreset(stylePreset(FIGHTER, 'champion', style), 'soldier', { subclass: 'champion' });
      expect(validateBuild(build)).toEqual([]);
      const fin = finalAbilities(build);
      const main = style === 'archery' || style === 'twoWeaponFighting' ? 'dex' : 'str';
      expect(fin[main]).toBe(16);
      expect(fin.con).toBe(16);
      expect(build.choices['startingKit']).toBe(styleKitCandidates(FIGHTER, style)[0]!.id);
    }
  });

  it('subclassOf falls back to the first subclass (old saves)', () => {
    expect(subclassOf(FIGHTER, {})).toBe('champion');
    expect(subclassOf(FIGHTER, { subclass: 'champion' })).toBe('champion');
    expect(subclassOf(FIGHTER, { subclass: 'nope' })).toBe('champion');
  });
});

const base = (over: Partial<CharacterBuild> = {}): CharacterBuild => ({
  ...buildFromPreset(FIGHTER.presets[0]!, 'soldier', { name: 'Tester' }),
  ...over,
});

describe('free ability increases (house rule)', () => {
  it('accepts +2 and +1 on any two different abilities, whatever the background', () => {
    for (const bg of ['soldier', 'criminal', 'sage', 'acolyte']) {
      const b = buildFromPreset(FIGHTER.presets[0]!, bg);
      for (const [two, one] of [['int', 'cha'], ['wis', 'str'], ['cha', 'dex'], ['con', 'int']] as const) {
        expect(validateBuild({ ...b, abilityIncreases: { [two]: 2, [one]: 1 } }), `${bg} ${two}/${one}`).toEqual([]);
      }
    }
  });

  it('rejects the same ability twice, +3, +1/+1/+1, one or no increase and more than 20', () => {
    expect(validateBuild(base({ abilityIncreases: { str: 3 } })).length).toBeGreaterThan(0);
    expect(validateBuild(base({ abilityIncreases: { str: 2, con: 2 } })).length).toBeGreaterThan(0);
    expect(validateBuild(base({ abilityIncreases: { str: 1, dex: 1, con: 1 } })).length).toBeGreaterThan(0);
    expect(validateBuild(base({ abilityIncreases: { str: 2 } })).length).toBeGreaterThan(0);
    expect(validateBuild(base({ abilityIncreases: { str: 1 } })).length).toBeGreaterThan(0);
    expect(validateBuild(base({ abilityIncreases: {} })).length).toBeGreaterThan(0);
    expect(validateBuild(base({ abilityIncreases: { str: 2, con: 1, dex: 1 } })).length).toBeGreaterThan(0);
  });

  it('default builds end at 16/16 in Strength and Constitution', () => {
    const fin = finalAbilities(buildFromPreset(FIGHTER.presets[0]!, 'sage'));
    expect(fin.str).toBe(16);
    expect(fin.con).toBe(16);
  });
});

describe('origin feat: a free pick', () => {
  it('lists every origin feat of the game once', () => {
    const o = getCreationOptions();
    expect(o.originFeats.map((f) => f.id).sort()).toEqual(['alert', 'magic_initiate_cleric', 'magic_initiate_wizard', 'savage_attacker']);
    expect(ORIGIN_FEATS).toHaveLength(4);
  });

  it('old builds without a pick keep their background feat, unchanged and valid', () => {
    const sage = buildFromPreset(FIGHTER.presets[0]!, 'sage');
    const old: CharacterBuild = { ...sage, choices: Object.fromEntries(Object.entries(sage.choices).filter(([k]) => k !== 'originFeat')) };
    expect(old.choices['originFeat']).toBeUndefined();
    expect(validateBuild(old)).toEqual([]);
    expect(buildOriginFeat(old)?.id).toBe('magic_initiate_wizard');
    expect(createCharacter(old).build.choices).not.toHaveProperty('originFeat');
    const soldier: CharacterBuild = { ...base(), choices: { fightingStyle: 'defense', startingKit: 'a' } };
    expect(validateBuild(soldier)).toEqual([]);
    expect(featFlags(buildOriginFeat(soldier)?.id)).toEqual(['savageAttacker']);
  });

  it('buildFromPreset stores the pick, defaulting to the background feat', () => {
    expect(buildFromPreset(FIGHTER.presets[0]!, 'soldier').choices['originFeat']).toBe('savage_attacker');
    expect(buildFromPreset(FIGHTER.presets[0]!, 'acolyte').choices['originFeat']).toBe('magic_initiate_cleric');
  });

  it('any background can take any origin feat', () => {
    for (const bg of ['soldier', 'criminal', 'sage', 'acolyte']) {
      for (const feat of ORIGIN_FEATS) {
        const b = buildFromPreset(FIGHTER.presets[0]!, bg, { originFeat: feat.id });
        expect(validateBuild(b), `${bg} + ${feat.id}`).toEqual([]);
        expect(buildOriginFeat(b)?.id).toBe(feat.id);
        expect(() => createCharacter(b)).not.toThrow();
      }
    }
  });

  it('the picked feat decides the combat flags, not the background', () => {
    const b = buildFromPreset(FIGHTER.presets[0]!, 'sage', { originFeat: 'alert' });
    expect(featFlags(buildOriginFeat(b)?.id)).toEqual(['alert']);
    const pc = createCharacter(b);
    const res = toCreature(pc, { x: 0, y: 0 }).resources;
    expect(res['_alert']).toBeDefined();
    expect(res['_savageAttacker']).toBeUndefined();
    expect(toCreature(createCharacter(base()), { x: 0, y: 0 }).resources['_savageAttacker']).toBeDefined();
    // Magic Initiate picks follow the feat, so the sage's spells are gone.
    expect(Object.keys(pc.build.choices).some((k) => k.startsWith('mi_'))).toBe(false);
  });

  it('Magic Initiate on any background still needs its picks, and rejects picks of another feat', () => {
    const noPicks = base({ choices: { fightingStyle: 'defense', startingKit: 'a', originFeat: 'magic_initiate_wizard' } });
    expect(validateBuild(noPicks).length).toBeGreaterThan(0);
    const mi = buildFromPreset(FIGHTER.presets[0]!, 'soldier', { originFeat: 'magic_initiate_wizard' });
    expect(mi.choices['mi_spell']).toBeDefined();
    expect(validateBuild(mi)).toEqual([]);
    const stray: CharacterBuild = { ...mi, choices: { ...mi.choices, originFeat: 'alert' } };
    expect(validateBuild(stray).some((e) => /Unknown choice/.test(e))).toBe(true);
    expect(validateBuild({ ...mi, choices: { ...mi.choices, originFeat: 'bogus' } }).length).toBeGreaterThan(0);
  });

  it('subclass picks are validated against the class', () => {
    expect(validateBuild(base({ choices: { ...base().choices, subclass: 'champion' } }))).toEqual([]);
    expect(validateBuild(base({ choices: { ...base().choices, subclass: 'bogus' } })).length).toBeGreaterThan(0);
  });
});

describe('quickBuild options', () => {
  it('defaults to the Fighter Defender as before', () => {
    const b = quickBuild();
    expect(b.classId).toBe('fighter');
    expect(b.choices['fightingStyle']).toBe('defense');
    expect(b.choices['startingKit']).toBe('a');
    expect(b.baseAbilities).toEqual(FIGHTER.presets[0]!.abilities);
    expect(b.choices['subclass']).toBe('champion');
  });

  it('style sets the kit and the default abilities', () => {
    const archer = quickBuild('Q', { style: 'archery' });
    expect(archer.choices).toMatchObject({ fightingStyle: 'archery', startingKit: 'c', subclass: 'champion' });
    expect(archer.abilityIncreases).toEqual({ dex: 1, con: 2 });
    const twf = quickBuild('Q', { style: 'two-weapon fighting' });
    expect(twf.choices).toMatchObject({ fightingStyle: 'twoWeaponFighting', startingKit: 'd' });
    const gwf = quickBuild('Q', { style: 'greatweaponfighting' });
    expect(gwf.choices).toMatchObject({ fightingStyle: 'greatWeaponFighting', startingKit: 'b' });
    expect(gwf.abilityIncreases).toEqual({ str: 1, con: 2 });
  });

  it('cls and subclass pick the class and subclass; unknown values fall back', () => {
    expect(quickBuild('Q', { cls: 'fighter', subclass: 'champion' }).choices['subclass']).toBe('champion');
    expect(quickBuild('Q', { cls: 'nope', subclass: 'nope' }).classId).toBe('fighter');
    expect(quickBuild('Q', { preset: 'archer' }).choices['startingKit']).toBe('c');
  });
});

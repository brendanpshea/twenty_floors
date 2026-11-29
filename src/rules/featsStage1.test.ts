import { describe, expect, it } from 'vitest';
import { heroBuild, paladinBuild, rangerBuild, wizardKnightBuild } from '../balance/builds';
import { Rng } from '../core/rng';
import type { ActionDef, Ability, CharacterBuild, Creature, PlayerCharacter } from '../core/types';
import { GENERAL_FEATS } from '../data/feats';
import {
  applyLevelUp,
  canEquip,
  companionFeats,
  computeAc,
  createCharacter,
  effectiveAbilities,
  equipItem,
  finalAbilities,
  longRest,
  previewLevelUp,
  rallyTempHp,
  suggestedLevelChoices,
  takeShortRest,
  toCreature,
  validateBuild,
} from './character';
import { createCombat } from './combat';
import { COMPANIONS } from '../data/companions';
import { companionLongRest, companionShortRest, createCompanion, newCompanionState, requireCompanion, syncCompanion } from './companion';
import { FEATS, FEAT_PREFIX, OFFERED_FEATS, SUGGESTED_FEATS, buildKind, featPicks, featSummaries, getFeat, hasFeat } from './feats';
import { FIGHTING_STYLES } from './classes';
import { hasFlag } from './util';
import { heroStealthProfile, heroTrapSense } from './stealth';
import { instantiateMonster } from './monster';
import { runAiTurn } from './ai';
import { ORIGIN_FEATS } from './backgrounds';
import { ScriptedRng, mon } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';
import { withItems } from './testing/heroes';

const ABILITY_LIST: Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/** A hero levelled with the suggested picks up to `level`. */
function levelled(build: CharacterBuild, level: number): PlayerCharacter {
  let pc = createCharacter(build);
  while (pc.level < level && previewLevelUp(pc)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
}

/** The hero with extra choices (feat picks) stored, level unchanged. */
function withChoices(pc: PlayerCharacter, choices: Record<string, string>): PlayerCharacter {
  return { ...pc, build: { ...pc.build, choices: { ...pc.build.choices, ...choices } } };
}

const asiKeysOf = (pc: PlayerCharacter): Record<string, string> => Object.fromEntries(Object.entries(pc.build.choices).filter(([k]) => /^asi\d+$/.test(k)));

describe('feat registry', () => {
  it('has unique ids, valid abilities and short summaries', () => {
    const ids = FEATS.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const f of FEATS) {
      expect(f.summary.length, f.id).toBeGreaterThan(5);
      expect(f.summary.length, f.id).toBeLessThanOrEqual(110);
      for (const a of f.abilityOptions ?? []) expect(ABILITY_LIST).toContain(a);
      expect((f.abilityOptions ?? []).length, f.id).toBeLessThanOrEqual(3);
    }
  });

  it('implements the stage 1 and stage 2 feats', () => {
    const stage1 = ['deadeye', 'twin_blades', 'ironclad', 'fleetfoot', 'enduring', 'unshakable', 'sharp_eyes', 'rally', 'battle_bond'];
    const stage2 = ['heavy_hitter', 'long_reach', 'bulwark', 'warden', 'steady_focus', 'guarded_mind', 'ghost'];
    for (const id of [...stage1, ...stage2]) {
      expect(getFeat(id)?.implemented, id).toBe(true);
      expect(OFFERED_FEATS.some((f) => f.id === id), id).toBe(true);
    }
    expect(GENERAL_FEATS.length).toBe(stage1.length + stage2.length);
  });

  it('has a style feat for every fighting style and the origin feats', () => {
    for (const s of FIGHTING_STYLES) expect(getFeat(`style_${s.id}`)?.name).toBe(`Style: ${s.name}`);
    for (const o of ORIGIN_FEATS) expect(getFeat(o.id)?.kind).toBe('origin');
  });

  it('only suggests feats that exist', () => {
    for (const list of Object.values(SUGGESTED_FEATS)) for (const id of list) expect(getFeat(id), id).toBeDefined();
  });
});

describe('choice storage and validation', () => {
  const base = (): CharacterBuild => heroBuild('c');

  it('old ability score picks stay valid and read as before', () => {
    const b = base();
    b.choices['asi4'] = 'str+2';
    b.choices['asi6'] = 'dex+1,con+1';
    expect(validateBuild(b)).toEqual([]);
    const plain = finalAbilities(heroBuild('c'));
    const now = finalAbilities(b);
    expect(now.str).toBe(plain.str + 2);
    expect(now.dex).toBe(plain.dex + 1);
    expect(now.con).toBe(plain.con + 1);
  });

  it('rejects a malformed ability score value', () => {
    const b = base();
    b.choices['asi4'] = 'str+3';
    expect(validateBuild(b).join(' ')).toMatch(/Invalid ability score improvement/);
  });

  it('accepts a feat pick with its ability and adds the +1', () => {
    const b = base();
    b.choices['asi4'] = `${FEAT_PREFIX}twin_blades`;
    b.choices['asi4_ability'] = 'str';
    expect(validateBuild(b)).toEqual([]);
    expect(finalAbilities(b).str).toBe(finalAbilities(base()).str + 1);
    expect(featPicks(b)).toEqual([{ key: 'asi4', level: 4, id: 'twin_blades', ability: 'str' }]);
  });

  it('rejects unknown feats, bad abilities and unimplemented feats', () => {
    const unknown = base();
    unknown.choices['asi4'] = 'feat:nonsense';
    expect(validateBuild(unknown).join(' ')).toMatch(/Unknown feat/);
    const bad = base();
    bad.choices['asi4'] = 'feat:deadeye';
    bad.choices['asi4_ability'] = 'str';
    expect(validateBuild(bad).join(' ')).toMatch(/invalid ability/);
    const later = base();
    later.choices['asi4'] = 'feat:bulwark';
    later.choices['asi4_ability'] = 'str';
    expect(validateBuild(later)).toEqual([]);
    later.choices['asi4'] = 'feat:made_up';
    expect(validateBuild(later).join(' ')).toMatch(/Unknown feat/);
  });

  it('refuses the same feat twice', () => {
    const b = base();
    b.choices['asi4'] = 'feat:deadeye';
    b.choices['asi6'] = 'feat:deadeye';
    expect(validateBuild(b).join(' ')).toMatch(/Deadeye: Already taken/);
  });

  it('allows Unshakable again for another ability, not for the same one or a save you have', () => {
    const b = base(); // a Fighter is proficient in Strength and Constitution saves
    b.choices['asi4'] = 'feat:unshakable';
    b.choices['asi4_ability'] = 'wis';
    b.choices['asi6'] = 'feat:unshakable';
    b.choices['asi6_ability'] = 'dex';
    expect(validateBuild(b)).toEqual([]);
    expect(finalAbilities(b).wis).toBe(finalAbilities(base()).wis + 1);
    const same = { ...b, choices: { ...b.choices, asi6_ability: 'wis' } };
    expect(validateBuild(same).join(' ')).toMatch(/Unshakable/);
    const have = { ...b, choices: { ...b.choices, asi6_ability: 'str' } };
    expect(validateBuild(have).join(' ')).toMatch(/Unshakable/);
  });

  it('checks prerequisites against what the class can do', () => {
    const b = rangerBuild('a');
    b.choices['asi4'] = 'feat:ironclad';
    b.choices['asi4_ability'] = 'str';
    expect(validateBuild(b).join(' ')).toMatch(/Ironclad: Needs heavy armor training/);
    const f = heroBuild('a');
    f.choices['asi4'] = 'feat:ironclad';
    f.choices['asi4_ability'] = 'str';
    expect(validateBuild(f)).toEqual([]);
  });

  it('checks style feats and origin feats against what the hero already has', () => {
    const b = heroBuild('a');
    b.choices['asi4'] = 'feat:style_defense'; // the hero's own style
    expect(validateBuild(b).join(' ')).toMatch(/already have this style/);
    b.choices['asi4'] = 'feat:style_dueling';
    expect(validateBuild(b)).toEqual([]);
    const soldier = heroBuild('a');
    soldier.choices['asi4'] = 'feat:savage_attacker'; // the Soldier's own feat
    expect(validateBuild(soldier).join(' ')).toMatch(/already have this feat/);
  });

  it('caps the +1 at 20 like an ASI', () => {
    const b = base();
    b.baseAbilities = { ...b.baseAbilities, dex: 20 };
    b.abilityIncreases = { str: 2, con: 1 };
    b.choices['asi4'] = 'feat:deadeye';
    b.choices['asi4_ability'] = 'dex';
    expect(finalAbilities(b).dex).toBe(20);
  });
});

describe('levelling with feats', () => {
  it('offers ability scores and feats in one slot, with prerequisites and suggestions', () => {
    const pc = levelled(heroBuild('c'), 3);
    const slot = previewLevelUp(pc)?.choices.find((c) => c.key === 'asi4');
    expect(slot?.name).toBe('Ability scores or a feat');
    expect(slot?.options.length).toBeGreaterThan(0);
    const feats = slot?.feats ?? [];
    expect(feats.map((f) => f.id)).toContain('bulwark');
    expect(feats.find((f) => f.id === 'deadeye')).toMatchObject({ suggested: true, abilityOptions: ['dex'], abilityKey: 'asi4_ability' });
    expect(feats.find((f) => f.id === 'twin_blades')?.abilityOptions).toEqual(['str', 'dex']);
    expect(feats.find((f) => f.id === 'style_archery')?.disabled).toBe('You already have this style.');
    expect(feats.find((f) => f.id === 'style_dueling')?.disabled).toBeUndefined();
    expect(feats.find((f) => f.id === 'unshakable')?.abilityOptions).toEqual(['dex', 'int', 'wis', 'cha']);
    expect(feats.find((f) => f.id === 'magic_initiate_wizard')?.slots?.length).toBe(4);
  });

  it('shows a prerequisite as a reason, and refuses the pick', () => {
    const pc = levelled(rangerBuild('a'), 3);
    const iron = previewLevelUp(pc)?.choices.find((c) => c.key === 'asi4')?.feats?.find((f) => f.id === 'ironclad');
    expect(iron?.disabled).toBe('Needs heavy armor training.');
    expect(() => applyLevelUp(pc, { ...suggestedLevelChoices(pc), asi4: 'feat:ironclad', asi4_ability: 'str' })).toThrow(/heavy armor/);
  });

  it('applies a feat pick, with the +1, and an ASI still works', () => {
    const pc = levelled(heroBuild('a'), 3);
    const picks = { ...suggestedLevelChoices(pc), asi4: 'feat:twin_blades', asi4_ability: 'dex' };
    const next = applyLevelUp(pc, picks);
    expect(next.build.choices['asi4']).toBe('feat:twin_blades');
    expect(finalAbilities(next.build).dex).toBe(finalAbilities(pc.build).dex + 1);
    expect(hasFeat(next.build, 'twin_blades')).toBe(true);
    const plain = applyLevelUp(pc, { ...suggestedLevelChoices(pc), asi4: 'str+2' });
    expect(finalAbilities(plain.build).str).toBe(finalAbilities(pc.build).str + 2);
  });

  it('needs the ability pick when there are two to choose from', () => {
    const pc = levelled(heroBuild('a'), 3);
    const picks = { ...suggestedLevelChoices(pc), asi4: 'feat:twin_blades' };
    delete (picks as Record<string, string>)['asi4_ability'];
    expect(() => applyLevelUp(pc, picks)).toThrow(/ability/);
    // One option: no pick needed.
    const one = { ...suggestedLevelChoices(pc), asi4: 'feat:deadeye' };
    delete (one as Record<string, string>)['asi4_ability'];
    expect(finalAbilities(applyLevelUp(pc, one).build).dex).toBe(finalAbilities(pc.build).dex + 1);
  });

  it('cannot take a feat twice at level-up', () => {
    let pc = levelled(heroBuild('a'), 3);
    pc = applyLevelUp(pc, { ...suggestedLevelChoices(pc), asi4: 'feat:deadeye', asi4_ability: 'dex' });
    pc = applyLevelUp(pc, suggestedLevelChoices(pc)); // 5
    const slot = previewLevelUp(pc)?.choices.find((c) => c.key === 'asi6');
    expect(slot?.feats?.find((f) => f.id === 'deadeye')?.disabled).toBe('Already taken.');
    expect(() => applyLevelUp(pc, { ...suggestedLevelChoices(pc), asi6: 'feat:deadeye' })).toThrow();
  });

  it('Unshakable twice for different abilities at level-up, and a pick the hero has is not offered', () => {
    let pc = levelled(heroBuild('a'), 3);
    pc = applyLevelUp(pc, { ...suggestedLevelChoices(pc), asi4: 'feat:unshakable', asi4_ability: 'wis' });
    pc = applyLevelUp(pc, suggestedLevelChoices(pc));
    const offer = previewLevelUp(pc)?.choices.find((c) => c.key === 'asi6')?.feats?.find((f) => f.id === 'unshakable');
    expect(offer?.disabled).toBeUndefined();
    expect(offer?.abilityOptions).toEqual(['dex', 'int', 'cha']);
    expect(() => applyLevelUp(pc, { ...suggestedLevelChoices(pc), asi6: 'feat:unshakable', asi6_ability: 'wis' })).toThrow();
    pc = applyLevelUp(pc, { ...suggestedLevelChoices(pc), asi6: 'feat:unshakable', asi6_ability: 'dex' });
    expect(toCreature(pc, { x: 0, y: 0 }).saveProficiencies).toEqual(expect.arrayContaining(['str', 'con', 'wis', 'dex']));
    expect(featSummaries(pc.build).map((f) => f.name)).toEqual(['Unshakable (WIS)', 'Unshakable (DEX)']);
  });

  it('the preview text mentions the choice', () => {
    const pc = levelled(heroBuild('a'), 3);
    expect(previewLevelUp(pc)?.featureSummaries.join(' ')).toMatch(/ability scores or take a feat/);
  });
});

describe('suggested picks per build', () => {
  const kinds = (pc: PlayerCharacter): string[] => Object.values(asiKeysOf(pc));

  it('knows the build kinds', () => {
    expect(buildKind(heroBuild('a').choices && heroBuild('a'))).toBe('shield');
    expect(buildKind(heroBuild('b'))).toBe('greatWeapon');
    expect(buildKind(heroBuild('c'))).toBe('archer');
    expect(buildKind(heroBuild('d'))).toBe('blades');
    expect(buildKind(wizardKnightBuild('a'))).toBe('wizardKnight');
    expect(buildKind(paladinBuild('a'))).toBe('paladin');
    expect(buildKind(rangerBuild('a'))).toBe('rangerArcher');
    expect(buildKind(rangerBuild('b'))).toBe('rangerBlades');
  });

  const featsTaken = (pc: PlayerCharacter): string[] => kinds(pc).filter((v) => v.startsWith(FEAT_PREFIX));

  it('shield Fighter takes Bulwark first, ability scores until Strength is 20, then Warden', () => {
    const pc = levelled(heroBuild('a'), 20);
    expect(featsTaken(pc).slice(0, 2)).toEqual(['feat:bulwark', 'feat:warden']);
    expect(kinds(pc)[0]).toBe('feat:bulwark');
    expect(kinds(pc).length).toBe(6);
  });

  it('Wizard Knight takes Steady Focus first (+1 Intelligence), then Bulwark', () => {
    const pc = levelled(wizardKnightBuild('a'), 20);
    expect(featsTaken(pc).slice(0, 2)).toEqual(['feat:steady_focus', 'feat:bulwark']);
    expect(kinds(pc)[0]).toBe('feat:steady_focus');
    expect(pc.build.choices['asi4_ability']).toBe('int');
  });

  it('great weapon Fighter takes Heavy Hitter first, then Enduring', () => {
    const pc = levelled(heroBuild('b'), 20);
    expect(kinds(pc)[0]).toBe('feat:heavy_hitter');
    expect(featsTaken(pc).slice(0, 2)).toEqual(['feat:heavy_hitter', 'feat:enduring']);
  });

  it('archer Fighter takes Deadeye first, ability scores until Dexterity is 20, then Fleetfoot', () => {
    const pc = levelled(heroBuild('c'), 20);
    const entries = Object.entries(asiKeysOf(pc));
    expect(entries[0]).toEqual(['asi4', 'feat:deadeye']);
    expect(pc.build.choices['asi4_ability']).toBe('dex');
    const fleet = entries.findIndex(([, v]) => v === 'feat:fleetfoot');
    expect(fleet).toBeGreaterThan(1);
    // Everything before Fleetfoot (after the first slot) is ability scores.
    expect(entries.slice(1, fleet).every(([, v]) => !v.startsWith(FEAT_PREFIX))).toBe(true);
    // Fleetfoot comes only once the main ability was at 20.
    const before = { ...pc.build, choices: Object.fromEntries(Object.entries(pc.build.choices).filter(([k]) => { const m = /^asi(\d+)/.exec(k); return k !== 'epicBoon' && (!m || Number(m[1]) < Number(entries[fleet]?.[0].slice(3))); })) };
    expect(finalAbilities(before).dex).toBe(20);
  });

  it('Paladin takes Rally first; Ranger archer Deadeye; Ranger blades Twin Blades', () => {
    expect(levelled(paladinBuild('a'), 4).build.choices['asi4']).toBe('feat:rally');
    expect(levelled(rangerBuild('a'), 4).build.choices['asi4']).toBe('feat:deadeye');
    expect(levelled(rangerBuild('b'), 4).build.choices['asi4']).toBe('feat:twin_blades');
    // The +1 goes to the ability the build wants.
    expect(levelled(rangerBuild('b'), 4).build.choices['asi4_ability']).toBe('dex');
  });

  it('suggested heroes stay valid builds at every level', () => {
    for (const b of [heroBuild('a'), heroBuild('b'), heroBuild('c'), heroBuild('d'), wizardKnightBuild('a'), paladinBuild('a'), rangerBuild('a'), rangerBuild('b')]) {
      const pc = levelled(b, 20);
      expect(validateBuild(pc.build), `${buildKind(b)}`).toEqual([]);
    }
  });
});

// ------------------------------------------------------------------------------ effects

const nav = createOpenRoomNav(50, 9, { props: [{ x: 6, y: 4 }] });
const dummy = mon({ id: 'dummy', ac: 12, hp: 500, hpDice: '3d6' });
const foeAt = (id: string, x: number, y = 4): Creature => instantiateMonster(dummy, id, { x, y });

function arena(pc: PlayerCharacter, foes: Creature[]): { hero: Creature; combat: ReturnType<typeof createCombat> } {
  const hero = toCreature(pc, { x: 3, y: 4 });
  hero.maxHp = hero.hp = 500;
  const combat = createCombat([hero, ...foes], nav, new ScriptedRng(1), {});
  combat.begin();
  for (let i = 0; i < 60 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
  return { hero, combat };
}

describe('Deadeye', () => {
  const archer = levelled(heroBuild('c'), 1);
  const plain = archer;
  const dead = withChoices(archer, { asi4: 'feat:deadeye', asi4_ability: 'dex' });
  const chance = (pc: PlayerCharacter, foes: Creature[], target: string): number => {
    const { combat } = arena(pc, foes);
    return combat.hitChance('atk_longbow', target) as number;
  };

  it('sets the flag', () => {
    expect(hasFlag(toCreature(dead, { x: 0, y: 0 }), 'deadeye')).toBe(true);
    expect(hasFlag(toCreature(plain, { x: 0, y: 0 }), 'deadeye')).toBe(false);
  });

  it('ignores half cover', () => {
    const far = (): Creature[] => [foeAt('f0', 9)]; // a prop stands at x = 6
    expect(chance(plain, far(), 'f0')).toBeLessThan(chance(dead, far(), 'f0'));
  });

  it('ignores the long-range penalty', () => {
    const r = toCreature(plain, { x: 0, y: 0 }).actions.find((a) => a.id === 'atk_longbow')?.targeting as { range: number };
    const foes = (): Creature[] => [foeAt('f0', 3 + r.range + 3, 2)];
    const near = (): Creature[] => [foeAt('f0', 3 + 3, 2)];
    expect(chance(plain, foes(), 'f0')).toBeLessThan(chance(plain, near(), 'f0'));
    expect(chance(dead, foes(), 'f0')).toBe(chance(dead, near(), 'f0'));
  });

  it('has no Disadvantage with an enemy within 5 ft', () => {
    const foes = (): Creature[] => [foeAt('f0', 4, 3), foeAt('f1', 3 + 4, 2)];
    const alone = (): Creature[] => [foeAt('f1', 3 + 4, 2)];
    expect(chance(plain, foes(), 'f1')).toBeLessThan(chance(plain, alone(), 'f1'));
    expect(chance(dead, foes(), 'f1')).toBe(chance(dead, alone(), 'f1'));
  });

  it('does not change melee attacks', () => {
    // A shot at an adjacent foe is not melee: only the main-hand attack is unchanged by the feat apart from the +1 Dexterity.
    const melee = (pc: PlayerCharacter): number => arena(pc, [foeAt('f0', 4, 4)]).combat.hitChance('atk_shortsword', 'f0') as number;
    expect(melee(dead)).toBeGreaterThanOrEqual(melee(plain));
  });
});

describe('Twin Blades', () => {
  const kitD = levelled(heroBuild('d'), 1);
  const twin = (pc: PlayerCharacter): PlayerCharacter => withChoices(pc, { asi4: 'feat:twin_blades', asi4_ability: 'dex' });
  const heavyPair = (pc: PlayerCharacter): PlayerCharacter => ({ ...withItems(pc, 'longsword', 'rapier'), equipped: { ...pc.equipped, mainHand: 'longsword', offHand: 'rapier' } });

  it('gives +1 AC while a weapon is wielded in each hand', () => {
    const pc = kitD;
    expect(pc.equipped.mainHand && pc.equipped.offHand).toBeTruthy();
    expect(computeAc(twin(pc))).toBe(computeAc(pc) + 1);
    const noOff = { ...twin(pc), equipped: { ...pc.equipped } };
    delete noOff.equipped.offHand;
    expect(computeAc(noOff)).toBe(computeAc({ ...pc, equipped: noOff.equipped }));
  });

  it('gives no AC bonus with a shield in the off hand', () => {
    const shield = levelled(heroBuild('a'), 1);
    expect(computeAc(twin(shield))).toBe(computeAc(shield));
  });

  it('lets a non-Light one-handed weapon be the off-hand weapon, with an off-hand attack', () => {
    const plainPair = heavyPair(kitD);
    expect(toCreature(plainPair, { x: 0, y: 0 }).actions.some((a) => a.id.startsWith('offhand_'))).toBe(false);
    const pc = twin(plainPair);
    const actions: ActionDef[] = toCreature(pc, { x: 0, y: 0 }).actions;
    expect(actions.some((a) => a.id === 'offhand_rapier')).toBe(true);
    // +1 from Twin Blades and +1 from the Two-Weapon Fighting style house rule (kit d), since both hands now hold a pair.
    expect(computeAc(pc)).toBe(computeAc(plainPair) + 2);
    // And it works in a fight: attack with the main hand, then the off hand.
    const { combat } = arena(pc, [foeAt('f0', 4, 4)]);
    combat.execute({ type: 'action', actionId: 'atk_longsword', targetId: 'f0' });
    const ev = combat.execute({ type: 'action', actionId: 'offhand_rapier', targetId: 'f0' });
    expect(ev.some((e) => e.type === 'attackRoll')).toBe(true);
  });

  it('equips a non-Light weapon into the off hand only with the feat', () => {
    const base = withItems({ ...kitD, equipped: { armor: kitD.equipped.armor, mainHand: 'longsword' } }, 'longsword', 'rapier');
    const without = equipItem(base, 'rapier');
    expect(without.equipped.offHand).toBeUndefined();
    expect(without.equipped.mainHand).toBe('rapier');
    const feat = twin(base);
    expect(canEquip(feat, 'rapier').ok).toBe(true);
    const withFeat = equipItem(feat, 'rapier');
    expect(withFeat.equipped.mainHand).toBe('longsword');
    expect(withFeat.equipped.offHand).toBe('rapier');
  });

  it('does not pair a two-handed weapon', () => {
    const pc = twin({ ...withItems(kitD, 'greatsword'), equipped: { ...kitD.equipped, mainHand: 'greatsword' } });
    expect(toCreature(pc, { x: 0, y: 0 }).actions.some((a) => a.id.startsWith('offhand_'))).toBe(false);
  });
});

describe('Ironclad', () => {
  const fighter = levelled(heroBuild('a'), 5);
  const iron = (pc: PlayerCharacter, armor: string): PlayerCharacter => ({ ...withChoices(pc, { asi4: 'feat:ironclad', asi4_ability: 'con' }), inventory: [...pc.inventory, { itemId: armor, quantity: 1 }], equipped: { ...pc.equipped, armor } });

  it('sets the flag to the proficiency bonus in heavy armor only', () => {
    const heavy = toCreature(iron(fighter, 'plate'), { x: 0, y: 0 });
    expect(heavy.resources['_ironclad']?.current).toBe(heavy.proficiencyBonus);
    expect(heavy.proficiencyBonus).toBe(3);
    expect(toCreature(iron(fighter, 'chain_mail'), { x: 0, y: 0 }).resources['_ironclad']).toBeDefined(); // chain mail is heavy
    expect(toCreature(iron(fighter, 'half_plate'), { x: 0, y: 0 }).resources['_ironclad']).toBeUndefined();
    expect(toCreature(withChoices({ ...fighter, equipped: { ...fighter.equipped, armor: 'plate' } }, {}), { x: 0, y: 0 }).resources['_ironclad']).toBeUndefined();
  });

  function hitFor(pc: PlayerCharacter, type: 'slashing' | 'fire'): number {
    const smash = mon({
      id: 'smasher',
      actions: [{ id: 'smash', name: 'Smash', description: '', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus: 30 }, damage: [{ dice: '8', type }] }],
    });
    const hero = toCreature(pc, { x: 3, y: 4 });
    const foe = instantiateMonster(smash, 'f0', { x: 4, y: 4 });
    const rng = new ScriptedRng(1);
    const combat = createCombat([hero, foe], createOpenRoomNav(12, 8), rng, {});
    combat.begin();
    for (let i = 0; i < 20 && combat.activeId === 'player'; i++) combat.execute({ type: 'endTurn' });
    hero.tempHp = 0;
    const before = hero.hp;
    rng.queue = [10];
    runAiTurn(combat, createOpenRoomNav(12, 8));
    return before - hero.hp;
  }

  it('reduces bludgeoning, piercing and slashing damage by the proficiency bonus, not fire', () => {
    const pc = iron(fighter, 'plate');
    const bare = { ...fighter, equipped: { ...fighter.equipped, armor: 'plate' }, inventory: pc.inventory };
    expect(hitFor(bare, 'slashing')).toBe(8);
    expect(hitFor(pc, 'slashing')).toBe(5);
    expect(hitFor(pc, 'fire')).toBe(8);
  });
});

describe('Fleetfoot', () => {
  const base = levelled(heroBuild('a'), 1);
  const fleet = withChoices(base, { asi4: 'feat:fleetfoot', asi4_ability: 'dex' });

  it('adds 10 ft of speed', () => {
    expect(toCreature(fleet, { x: 0, y: 0 }).speed).toBe(toCreature(base, { x: 0, y: 0 }).speed + 2);
  });

  function leave(pc: PlayerCharacter, attackFirst: boolean): boolean {
    const foe = foeAt('f0', 4, 4);
    foe.actions = [{ id: 'poke', name: 'Poke', description: '', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus: 5 }, damage: [{ dice: '1', type: 'piercing' }] }];
    const { combat } = arena(pc, [foe]);
    if (attackFirst) combat.execute({ type: 'action', actionId: 'atk_longsword', targetId: 'f0' });
    const ev = combat.execute({ type: 'move', path: [{ x: 2, y: 4 }] });
    return ev.some((e) => e.type === 'actionUsed' && e.name.startsWith('Opportunity Attack'));
  }

  it('stops a creature you attacked this turn from making opportunity attacks', () => {
    expect(leave(base, true)).toBe(true);
    expect(leave(fleet, false)).toBe(true); // it did not attack first
    expect(leave(fleet, true)).toBe(false);
  });
});

describe('Enduring', () => {
  it('adds +2 hit points per level, retroactively', () => {
    const pc = levelled(heroBuild('a'), 5);
    const plain = applyLevelUp(pc, suggestedLevelChoices(pc));
    expect(plain.level).toBe(6);
    // Take Enduring at level 6 (an ASI level): 2 for each of the 6 levels.
    const asi6 = { ...suggestedLevelChoices(pc), asi6: 'feat:enduring' };
    const enduring = applyLevelUp(pc, asi6);
    // Compare with a plain Dexterity-neutral pick: the same Constitution, so the difference is the feat alone.
    const control = applyLevelUp(pc, { ...asi6, asi6: 'str+2' });
    expect(enduring.maxHp - control.maxHp).toBe(12);
    expect(enduring.hp - control.hp).toBe(12);
    // It keeps giving +2 on each later level.
    const after = applyLevelUp(enduring, suggestedLevelChoices(enduring));
    const afterControl = applyLevelUp(control, suggestedLevelChoices(control));
    expect(after.maxHp - afterControl.maxHp).toBe(14);
  });
});

describe('Unshakable', () => {
  it('adds a saving throw proficiency and the +1 to that ability', () => {
    const base = levelled(heroBuild('a'), 1);
    const pc = withChoices(base, { asi4: 'feat:unshakable', asi4_ability: 'wis' });
    expect(toCreature(base, { x: 0, y: 0 }).saveProficiencies).toEqual(['str', 'con']);
    expect(toCreature(pc, { x: 0, y: 0 }).saveProficiencies).toEqual(['str', 'con', 'wis']);
    expect(finalAbilities(pc.build).wis).toBe(finalAbilities(base.build).wis + 1);
  });
});

describe('Sharp Eyes', () => {
  it('adds 5 to passive Perception and Investigation', () => {
    const base = levelled(heroBuild('a'), 1);
    const pc = withChoices(base, { asi4: 'feat:sharp_eyes', asi4_ability: 'wis' });
    const wisMod = Math.floor((finalAbilities(pc.build).wis - 10) / 2) - Math.floor((finalAbilities(base.build).wis - 10) / 2);
    expect(heroStealthProfile(pc).passivePerception - heroStealthProfile(base).passivePerception).toBe(5 + wisMod);
    expect(heroTrapSense(pc).passive - heroTrapSense(base).passive).toBe(5 + wisMod);
    const intPick = withChoices(base, { asi4: 'feat:sharp_eyes', asi4_ability: 'int' });
    expect(heroStealthProfile(intPick).passivePerception - heroStealthProfile(base).passivePerception).toBe(5);
  });
});

describe('Rally', () => {
  const companion = COMPANIONS[0]!;
  const base = levelled(heroBuild('a'), 5);
  const rally = withChoices(base, { asi4: 'feat:rally', asi4_ability: 'cha' });

  it('gives temporary hit points after a short rest and a long rest: level + the better of Wis or Cha', () => {
    const ab = effectiveAbilities(rally);
    const want = rally.level + Math.max(Math.floor((ab.wis - 10) / 2), Math.floor((ab.cha - 10) / 2));
    expect(rallyTempHp(rally)).toBe(Math.max(1, want));
    expect(rallyTempHp(base)).toBe(0);
    const hurt = { ...rally, hp: 1 };
    expect(takeShortRest(hurt, new Rng(1)).pc.resources['_tempHp']?.current).toBe(Math.max(1, want));
    expect(longRest(hurt).resources['_tempHp']?.current).toBe(Math.max(1, want));
    expect(toCreature(longRest(hurt), { x: 0, y: 0 }).tempHp).toBe(Math.max(1, want));
    expect(takeShortRest({ ...base, hp: 1 }, new Rng(1)).pc.resources['_tempHp']).toBeUndefined();
  });

  it('gives the present companion the same temporary hit points', () => {
    const def = requireCompanion(companion.id);
    const state = newCompanionState(def.id, 6);
    const feats = companionFeats(rally);
    expect(feats.rallyTemp).toBeGreaterThan(0);
    expect(companionShortRest({ ...state, hp: 1 }, def, 6, feats).state.tempHp).toBe(feats.rallyTemp);
    const long = companionLongRest({ ...state, tempHp: 99 }, def, 6, feats);
    expect(long.tempHp).toBe(feats.rallyTemp);
    expect(createCompanion(def, 6, long).tempHp).toBe(feats.rallyTemp);
    // A long rest without the feat ends old temporary hit points; a fight keeps what is left.
    expect(companionLongRest({ ...state, tempHp: 5 }, def, 6).tempHp).toBeUndefined();
    const creature = createCompanion(def, 6, long);
    creature.tempHp = 2;
    expect(syncCompanion(long, creature).tempHp).toBe(2);
  });
});

describe('Battle Bond', () => {
  const def = requireCompanion(COMPANIONS[0]!.id);
  const bonus = (c: Creature): number[] => c.actions.filter((a) => a.attack).map((a) => a.attack?.bonus ?? 0);

  it('gives the companion +1 AC and +1 to attack rolls', () => {
    const plain = createCompanion(def, 6);
    const bonded = createCompanion(def, 6, undefined, { x: 0, y: 0 }, true);
    expect(bonded.ac).toBe(plain.ac + 1);
    expect(bonus(bonded)).toEqual(bonus(plain).map((b) => b + 1));
    expect(bonus(bonded).length).toBeGreaterThan(0);
  });

  it('the hero with the feat reports it', () => {
    const pc = withChoices(levelled(heroBuild('a'), 5), { asi4: 'feat:battle_bond' });
    expect(companionFeats(pc).battleBond).toBe(true);
    expect(companionFeats(levelled(heroBuild('a'), 5)).battleBond).toBe(false);
  });

  it('brings a dispersed companion back on a short rest at half its hit points', () => {
    const state = { ...newCompanionState(def.id, 6), hp: 0, dispersed: true };
    const without = companionShortRest(state, def, 6);
    expect(without.state.dispersed).toBe(true);
    expect(without.healed).toBe(0);
    const back = companionShortRest(state, def, 6, { battleBond: true });
    expect(back.state.dispersed).toBeUndefined();
    const full = newCompanionState(def.id, 6).hp;
    expect(back.state.hp).toBe(Math.ceil(full / 2));
  });
});

describe('style feats and origin feats', () => {
  it('a style feat gives the style (Dueling adds damage with one weapon)', () => {
    const base = levelled(heroBuild('a'), 1);
    const dmg = (pc: PlayerCharacter): string => toCreature(pc, { x: 0, y: 0 }).actions.find((a) => a.id.startsWith('atk_') && a.targeting.kind === 'creature' && a.targeting.melee)?.damage?.[0]?.dice ?? '';
    const bonus = (s: string): number => Number(/([+-]\d+)$/.exec(s)?.[1] ?? 0);
    const duel = withChoices(base, { asi4: 'feat:style_dueling' });
    expect(bonus(dmg(duel)) - bonus(dmg(base))).toBe(2);
    // Defense taken as a second style adds AC.
    const noDefense = levelled(heroBuild('a', 'human', 'dueling'), 1);
    expect(computeAc(withChoices(noDefense, { asi4: 'feat:style_defense' }))).toBe(computeAc(noDefense) + 1);
  });

  it('Alert and Savage Attacker as feat picks set their flags', () => {
    const soldier = levelled(heroBuild('a'), 1); // Savage Attacker already
    const alert = withChoices(soldier, { asi4: 'feat:alert' });
    expect(hasFlag(toCreature(alert, { x: 0, y: 0 }), 'alert')).toBe(true);
    expect(hasFlag(toCreature(soldier, { x: 0, y: 0 }), 'alert')).toBe(false);
    const criminal = levelled(heroBuild('a', 'human', undefined, 'criminal'), 1);
    expect(hasFlag(toCreature(withChoices(criminal, { asi4: 'feat:savage_attacker' }), { x: 0, y: 0 }), 'savageAttacker')).toBe(true);
  });

  it('Magic Initiate as a feat pick takes its cantrips, spell and ability, and gives the spell a use', () => {
    let pc = levelled(heroBuild('a'), 3);
    const slot = previewLevelUp(pc)?.choices.find((c) => c.key === 'asi4');
    const mi = slot?.feats?.find((f) => f.id === 'magic_initiate_wizard');
    expect(mi?.disabled).toBeUndefined();
    const picks = { ...suggestedLevelChoices(pc), asi4: 'feat:magic_initiate_wizard', mi_cantrip1: 'fire_bolt', mi_cantrip2: 'ray_of_frost', mi_spell: 'magic_missile', mi_ability: 'int' };
    expect(() => applyLevelUp(pc, { ...picks, mi_cantrip2: 'fire_bolt' })).toThrow();
    pc = applyLevelUp(pc, picks);
    expect(validateBuild(pc.build)).toEqual([]);
    const c = toCreature(pc, { x: 0, y: 0 });
    expect(c.actions.some((a) => a.id === 'spell_fire_bolt')).toBe(true);
    expect(pc.resources['spell:magic_missile']?.max ?? pc.resources[Object.keys(pc.resources).find((k) => k.includes('magic_missile')) ?? '']?.max).toBe(1);
    // Taken once: a hero that has Magic Initiate cannot take it again.
    pc = applyLevelUp(pc, suggestedLevelChoices(pc));
    const again = previewLevelUp(pc)?.choices.find((c2) => c2.key === 'asi6')?.feats?.find((f) => f.id === 'magic_initiate_cleric');
    expect(again?.disabled).toBeDefined();
  });

  it('a Sage cannot take Magic Initiate again', () => {
    const sage = levelled(heroBuild('a', 'human', undefined, 'sage'), 3);
    const offers = previewLevelUp(sage)?.choices.find((c) => c.key === 'asi4')?.feats ?? [];
    expect(offers.find((f) => f.id === 'magic_initiate_wizard')?.disabled).toBeDefined();
    expect(offers.find((f) => f.id === 'magic_initiate_cleric')?.disabled).toBeDefined();
    expect(offers.find((f) => f.id === 'alert')?.disabled).toBeUndefined();
  });
});

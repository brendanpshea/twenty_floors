import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Creature, GameEvent, MonsterDef, PlayerCharacter } from '../core/types';
import { Rng } from '../core/rng';
import { BACKGROUNDS } from './backgrounds';
import { applyLevelUp, assignIncreases, buildFromPreset, createCharacter, finalAbilities, getCreationOptions, longRest, suggestedLevelChoices, takeShortRest, toCreature, validateBuild } from './character';
import { FIGHTER } from './classes';
import { resetItemCatalog, setItemCatalog } from './items';
import { instantiateMonster } from './monster';
import { DRACONIC_ANCESTRY, getSpecies, speciesChoice } from './species';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild, mon, startCombat } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

beforeAll(() => setItemCatalog([...FIXTURE_ITEMS]));
afterAll(() => resetItemCatalog());

const nav = createOpenRoomNav(14, 9);

function hero(speciesId: string, choices: Record<string, string> = {}, level = 1, build: Parameters<typeof makeBuild>[0] = {}): PlayerCharacter {
  let pc = createCharacter(makeBuild({ speciesId, choices: { fightingStyle: 'defense', startingKit: 'a', ...choices }, ...build }));
  while (pc.level < level) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
}

function creatureOf(pc: PlayerCharacter, x = 3, y = 4): Creature {
  const c = toCreature(pc, { x, y });
  delete c.resources['_savageAttacker'];
  return c;
}

const dummy = (id: string, x: number, y: number, over: Partial<MonsterDef> = {}): Creature => {
  const c = instantiateMonster(mon({ id, name: id, hp: 200, ac: 5, actions: [], ...over }), id, { x, y });
  c.hp = c.maxHp = 200;
  return c;
};

const ofType = <T extends GameEvent['type']>(ev: GameEvent[], t: T): Extract<GameEvent, { type: T }>[] => ev.filter((e): e is Extract<GameEvent, { type: T }> => e.type === t);

describe('species list and creation choices', () => {
  it('offers the seven species, new ones with the right sub-choices and defaults', () => {
    const species = getCreationOptions().species;
    expect(species.map((s) => s.id)).toEqual(['human', 'dwarf', 'elf', 'halfling', 'orc', 'dragonborn', 'tiefling']);
    const dragon = species.find((s) => s.id === 'dragonborn')!;
    expect(dragon.defaultChoices).toEqual({ draconicAncestry: 'red' });
    expect(dragon.choices?.[0]?.options.map((o) => o.id).sort()).toEqual(Object.keys(DRACONIC_ANCESTRY).sort());
    const tiefling = species.find((s) => s.id === 'tiefling')!;
    expect(tiefling.defaultChoices).toEqual({ fiendishLegacy: 'infernal' });
    expect(tiefling.choices?.[0]?.options.map((o) => o.id).sort()).toEqual(['abyssal', 'chthonic', 'infernal']);
    expect(species.find((s) => s.id === 'halfling')?.choices).toBeUndefined();
  });

  it('buildFromPreset stores the default sub-choice; validation accepts it, a missing one (old save) and rejects junk', () => {
    const preset = FIGHTER.presets[0]!;
    expect(buildFromPreset(preset, 'soldier', { speciesId: 'dragonborn' }).choices['draconicAncestry']).toBe('red');
    expect(buildFromPreset(preset, 'soldier', { speciesId: 'tiefling' }).choices['fiendishLegacy']).toBe('infernal');
    expect(buildFromPreset(preset, 'soldier', { speciesId: 'human' }).choices['draconicAncestry']).toBeUndefined();
    expect(validateBuild(makeBuild({ speciesId: 'dragonborn', choices: { fightingStyle: 'defense', startingKit: 'a', draconicAncestry: 'silver' } }))).toEqual([]);
    expect(validateBuild(makeBuild({ speciesId: 'dragonborn' }))).toEqual([]);
    expect(validateBuild(makeBuild({ speciesId: 'dragonborn', choices: { fightingStyle: 'defense', startingKit: 'a', draconicAncestry: 'purple' } })).join()).toMatch(/Invalid Draconic Ancestry/);
    expect(validateBuild(makeBuild({ speciesId: 'human', choices: { fightingStyle: 'defense', startingKit: 'a', draconicAncestry: 'red' } })).join()).toMatch(/Unknown choice/);
    expect(speciesChoice(getSpecies('tiefling')!, {}, 'fiendishLegacy')).toBe('infernal');
  });
});

describe('Halfling', () => {
  it('is Small with speed 30 and the Luck, Brave and Nimbleness flags', () => {
    const c = creatureOf(hero('halfling'));
    expect(c.size).toBe('small');
    expect(c.speed).toBe(6);
    expect(c.resources['_luck']).toBeDefined();
    expect(c.resources['_saveAdv_frightened']).toBeDefined();
    expect(c.resources['_nimbleness']).toBeDefined();
  });

  it('Luck rerolls a natural 1 on an attack roll and uses the new roll', () => {
    const h = creatureOf(hero('halfling'));
    const rng = new ScriptedRng(5);
    const combat = startCombat([h, dummy('t', 4, 4)], nav, rng, 'player');
    rng.queue = [1, 20, 4, 4];
    const ev = combat.execute({ type: 'action', actionId: 'atk_longsword', targetId: 't' });
    expect(ofType(ev, 'attackRoll')[0]!.d20).toBe(20);
    expect(ev.some((e) => e.type === 'feature' && e.id === 'luck')).toBe(true);
  });

  it('a human keeps the natural 1', () => {
    const h = creatureOf(hero('human'));
    delete h.resources['inspiration']; // Heroic Inspiration would reroll the miss
    const rng = new ScriptedRng(5);
    const combat = startCombat([h, dummy('t', 4, 4)], nav, rng, 'player');
    rng.queue = [1, 20, 4, 4];
    const ev = combat.execute({ type: 'action', actionId: 'atk_longsword', targetId: 't' });
    expect(ofType(ev, 'attackRoll')[0]!.d20).toBe(1);
  });

  it('Luck rerolls a natural 1 on a saving throw', () => {
    const mage = dummy('mage', 6, 4, {
      actions: [{ id: 'zap', name: 'Zap', description: '', cost: 'action', targeting: { kind: 'creature', melee: false, range: 8 }, save: { ability: 'dex', dc: 12, halfOnSave: true }, damage: [{ dice: '1d4', type: 'fire' }] }],
    });
    const h = creatureOf(hero('halfling'));
    const rng = new ScriptedRng(5);
    const combat = startCombat([h, mage], nav, rng, 'mage');
    rng.queue = [1, 19, 2];
    const ev = combat.execute({ type: 'action', actionId: 'zap', targetId: 'player' });
    expect(ofType(ev, 'saveRoll')[0]!.d20).toBe(19);
  });

  it('Brave: advantage on saves against Frightened', () => {
    const h = creatureOf(hero('halfling'));
    const rng = new ScriptedRng(5);
    const fear = dummy('scarer', 6, 4, {
      actions: [{ id: 'scare', name: 'Scare', description: '', cost: 'action', targeting: { kind: 'creature', melee: false, range: 8 }, save: { ability: 'wis', dc: 30, halfOnSave: false }, applies: { condition: 'frightened', rounds: 2 } }],
    });
    const combat = startCombat([h, fear], nav, rng, 'scarer');
    rng.queue = [3, 17];
    const save = ofType(combat.execute({ type: 'action', actionId: 'scare', targetId: 'player' }), 'saveRoll')[0]!;
    expect(save.d20).toBe(17); // advantage: the higher of two dice
  });

  it('Nimbleness: walks through a larger creature but cannot end in its space', () => {
    const h = creatureOf(hero('halfling'), 3, 4);
    const ogre = dummy('ogre', 4, 4, { size: 'large' });
    const combat = startCombat([h, ogre], nav, new ScriptedRng(5), 'player');
    expect(() => combat.execute({ type: 'move', path: [{ x: 4, y: 4 }] })).toThrow(/occupied/);
    expect(combat.reachable().some((r) => r.pos.x === 4 && r.pos.y === 4)).toBe(false);
    expect(combat.reachable().some((r) => r.pos.x === 5 && r.pos.y === 4)).toBe(true);
    combat.execute({ type: 'move', path: [{ x: 4, y: 4 }, { x: 5, y: 4 }] });
    expect(combat.creature('player')!.pos).toEqual({ x: 5, y: 4 });
  });

  it('Nimbleness: not through an equal-size creature, and humans cannot do it', () => {
    const small = startCombat([creatureOf(hero('halfling'), 3, 4), dummy('gob', 4, 4, { size: 'small' })], nav, new ScriptedRng(5), 'player');
    expect(() => small.execute({ type: 'move', path: [{ x: 4, y: 4 }, { x: 5, y: 4 }] })).toThrow(/occupied/);
    const human = startCombat([creatureOf(hero('human'), 3, 4), dummy('ogre', 4, 4, { size: 'large' })], nav, new ScriptedRng(5), 'player');
    expect(() => human.execute({ type: 'move', path: [{ x: 4, y: 4 }, { x: 5, y: 4 }] })).toThrow(/occupied/);
  });
});

describe('Orc', () => {
  it('has Adrenaline Rush uses equal to the proficiency bonus (short rest) and one Relentless Endurance (long rest)', () => {
    const pc = hero('orc');
    expect(pc.resources['adrenalineRush']).toMatchObject({ current: 2, max: 2, refresh: 'shortRest' });
    expect(pc.resources['relentlessEndurance']).toMatchObject({ current: 1, max: 1, refresh: 'longRest' });
    expect(toCreature(pc, { x: 0, y: 0 }).speed).toBe(6);
  });

  it('Adrenaline Rush uses scale with proficiency bonus on level up', () => {
    expect(hero('orc', {}, 5).resources['adrenalineRush']).toMatchObject({ current: 3, max: 3 });
  });

  it('Adrenaline Rush is a bonus-action Dash that grants temp HP equal to the proficiency bonus and spends a use', () => {
    const h = creatureOf(hero('orc'));
    const a = h.actions.find((x) => x.id === 'adrenaline_rush')!;
    expect(a.cost).toBe('bonus');
    expect(a.effects).toContain('dash');
    const combat = startCombat([h, dummy('t', 12, 4)], nav, new ScriptedRng(5), 'player');
    const before = combat.turn.movementLeft;
    combat.execute({ type: 'action', actionId: 'adrenaline_rush' });
    expect(combat.turn.movementLeft).toBe(before + 6);
    expect(combat.creature('player')!.tempHp).toBe(2);
    expect(combat.creature('player')!.resources['adrenalineRush']!.current).toBe(1);
    expect(combat.turn.bonusUsed).toBe(true);
    expect(combat.turn.actionUsed).toBe(false);
  });

  it('Adrenaline Rush returns on a short rest', () => {
    const pc = hero('orc');
    const spent = { ...pc, resources: { ...pc.resources, adrenalineRush: { ...pc.resources['adrenalineRush']!, current: 0 } } };
    expect(takeShortRest(spent, new Rng(1)).pc.resources['adrenalineRush']!.current).toBe(2);
  });

  it('Relentless Endurance drops the orc to 1 HP first, then Last Stand, then death', () => {
    const smash = { id: 'smash', name: 'Smash', description: '', cost: 'action' as const, targeting: { kind: 'creature' as const, melee: true, range: 1 }, attack: { bonus: 99 }, damage: [{ dice: '50', type: 'bludgeoning' as const }] };
    const h = creatureOf(hero('orc'));
    const combat = startCombat([h, dummy('ogre', 4, 4, { actions: [smash] })], nav, new ScriptedRng(5), 'ogre');
    const first = combat.execute({ type: 'action', actionId: 'smash', targetId: 'player' });
    expect(combat.creature('player')!.hp).toBe(1);
    expect(first.some((e) => e.type === 'feature' && e.id === 'relentlessEndurance')).toBe(true);
    expect(first.some((e) => e.type === 'feature' && e.id === 'lastStand')).toBe(false);
    expect(combat.creature('player')!.resources['lastStand']!.current).toBe(1);
    combat.execute({ type: 'endTurn' });
    combat.execute({ type: 'endTurn' });
    const second = combat.execute({ type: 'action', actionId: 'smash', targetId: 'player' });
    expect(second.some((e) => e.type === 'feature' && e.id === 'lastStand')).toBe(true);
    expect(combat.creature('player')!.hp).toBe(1);
    combat.execute({ type: 'endTurn' });
    combat.execute({ type: 'endTurn' });
    combat.execute({ type: 'action', actionId: 'smash', targetId: 'player' });
    expect(combat.creature('player')!.dead).toBe(true);
  });

  it('Relentless Endurance returns on a long rest', () => {
    const pc = hero('orc');
    const spent = { ...pc, resources: { ...pc.resources, relentlessEndurance: { ...pc.resources['relentlessEndurance']!, current: 0 } } };
    expect(longRest(spent).resources['relentlessEndurance']!.current).toBe(1);
  });
});

describe('Dragonborn', () => {
  it('defaults to red (fire resistance) and follows the ancestry table', () => {
    expect(toCreature(hero('dragonborn'), { x: 0, y: 0 }).resistances).toContain('fire');
    for (const [dragon, type] of Object.entries(DRACONIC_ANCESTRY)) {
      const c = toCreature(hero('dragonborn', { draconicAncestry: dragon }), { x: 0, y: 0 });
      expect(c.resistances).toEqual([type]);
      expect(c.actions.find((a) => a.id === 'breath_weapon')!.damage![0]!.type).toBe(type);
    }
    expect(DRACONIC_ANCESTRY).toMatchObject({ black: 'acid', blue: 'lightning', brass: 'fire', bronze: 'lightning', copper: 'acid', gold: 'fire', green: 'poison', red: 'fire', silver: 'cold', white: 'cold' });
  });

  it('Breath Weapon: 15-ft cone, Dex save DC 8 + Con + PB, damage dice scale at 5, 11 and 17', () => {
    const pc = hero('dragonborn');
    const con = Math.floor((finalAbilities(pc.build).con - 10) / 2);
    const a = toCreature(pc, { x: 0, y: 0 }).actions.find((x) => x.id === 'breath_weapon')!;
    expect(a.save).toMatchObject({ ability: 'dex', dc: 8 + con + 2, halfOnSave: true });
    expect(a.targeting).toMatchObject({ kind: 'point', area: { shape: 'cone', size: 3 } });
    expect(a.damage![0]!.dice).toBe('1d10');
    for (const [level, dice] of [[5, '2d10'], [11, '3d10'], [17, '4d10']] as const) {
      expect(toCreature({ ...pc, level }, { x: 0, y: 0 }).actions.find((x) => x.id === 'breath_weapon')!.damage![0]!.dice).toBe(dice);
    }
  });

  it('Breath Weapon uses equal the proficiency bonus and refresh on a long rest only', () => {
    const pc = hero('dragonborn');
    expect(pc.resources['breathWeapon']).toMatchObject({ current: 2, max: 2, refresh: 'longRest' });
    const spent = { ...pc, resources: { ...pc.resources, breathWeapon: { ...pc.resources['breathWeapon']!, current: 0 } } };
    expect(longRest(spent).resources['breathWeapon']!.current).toBe(2);
    expect(takeShortRest(spent, new Rng(1)).pc.resources['breathWeapon']!.current).toBe(0);
  });

  it('Breath Weapon hits every creature in the cone, halves on a save, and spends a use and the action', () => {
    const h = creatureOf(hero('dragonborn'), 3, 4);
    const rng = new ScriptedRng(5);
    const combat = startCombat([h, dummy('a', 4, 4), dummy('b', 5, 4), dummy('far', 3, 8)], nav, rng, 'player');
    // Damage is rolled once (8), then the saves in turn: a succeeds (20), b fails (1).
    rng.queue = [8, 20, 1];
    const ev = combat.execute({ type: 'action', actionId: 'breath_weapon', point: { x: 5, y: 4 } });
    const dmg = ofType(ev, 'damage');
    expect(dmg.map((d) => d.targetId).sort()).toEqual(['a', 'b']);
    expect(dmg.every((d) => d.damageType === 'fire')).toBe(true);
    const amounts = Object.fromEntries(dmg.map((d) => [d.targetId, d.amount]));
    expect(amounts['b']).toBe(8);
    expect(amounts['a']).toBe(4);
    expect(combat.creature('player')!.resources['breathWeapon']!.current).toBe(1);
    expect(combat.turn.actionUsed).toBe(true);
  });

  it('Breath Weapon replaces one attack of Extra Attack', () => {
    const h = creatureOf(hero('dragonborn', {}, 5), 3, 4);
    const combat = startCombat([h, dummy('a', 4, 4)], nav, new ScriptedRng(5), 'player');
    combat.execute({ type: 'action', actionId: 'breath_weapon', point: { x: 4, y: 4 } });
    expect(combat.canUse('atk_longsword').ok).toBe(true);
    combat.execute({ type: 'action', actionId: 'atk_longsword', targetId: 'a' });
    expect(combat.canUse('atk_longsword').ok).toBe(false);
  });
});

describe('Tiefling', () => {
  const cases = [
    ['infernal', 'fire', 'spell_fire_bolt'],
    ['abyssal', 'poison', 'spell_poison_spray'],
    ['chthonic', 'necrotic', 'spell_chill_touch'],
  ] as const;
  for (const [legacy, type, spellAction] of cases) {
    it(`${legacy}: ${type} resistance and its cantrip, cast with Charisma`, () => {
      const pc = hero('tiefling', { fiendishLegacy: legacy });
      const c = toCreature(pc, { x: 0, y: 0 });
      expect(c.resistances).toEqual([type]);
      const act = c.actions.find((x) => x.id === spellAction)!;
      expect(act).toBeDefined();
      const cha = Math.floor((finalAbilities(pc.build).cha - 10) / 2);
      expect(act.attack?.bonus).toBe(2 + cha);
    });
  }

  it('defaults to Infernal without a stored choice (old save) and cantrip damage scales with level', () => {
    const pc = hero('tiefling');
    delete pc.build.choices['fiendishLegacy'];
    const c = toCreature(pc, { x: 0, y: 0 });
    expect(c.resistances).toEqual(['fire']);
    expect(c.actions.find((a) => a.id === 'spell_fire_bolt')!.damage![0]!.dice).toBe('1d10');
    expect(toCreature({ ...pc, level: 5 }, { x: 0, y: 0 }).actions.find((a) => a.id === 'spell_fire_bolt')!.damage![0]!.dice).toBe('2d10');
  });

  it('does not duplicate a cantrip Magic Initiate already gave', () => {
    const pc = createCharacter(
      makeBuild({
        speciesId: 'tiefling',
        backgroundId: 'sage',
        abilityIncreases: { int: 2, con: 1 },
        choices: { fightingStyle: 'defense', startingKit: 'a', mi_cantrip1: 'fire_bolt', mi_cantrip2: 'ray_of_frost', mi_spell: 'magic_missile', mi_ability: 'int' },
      }),
    );
    expect(toCreature(pc, { x: 0, y: 0 }).actions.filter((a) => a.id === 'spell_fire_bolt')).toHaveLength(1);
  });
});

describe('default stats: top two abilities 16/16', () => {
  it('every preset with every background is valid; 16/16 when the background offers both top abilities, else +2/+1 in priority order', () => {
    for (const preset of FIGHTER.presets) {
      for (const bg of BACKGROUNDS) {
        const build = buildFromPreset(preset, bg.id, { speciesId: 'human' });
        expect(validateBuild(build)).toEqual([]);
        const [top, second] = preset.abilityPriority;
        const offers = bg.abilityOptions.includes(top!) && bg.abilityOptions.includes(second!);
        const final = finalAbilities(build);
        if (offers) {
          expect(final[top!], `${preset.id}/${bg.id}`).toBe(16);
          expect(final[second!], `${preset.id}/${bg.id}`).toBe(16);
        } else {
          expect(Object.values(build.abilityIncreases).sort()).toEqual([1, 2]);
        }
      }
    }
  });

  it('Soldier: Constitution +2 and the top stat +1', () => {
    const soldier = BACKGROUNDS.find((b) => b.id === 'soldier')!;
    expect(assignIncreases(soldier, ['str', 'con', 'dex'])).toEqual({ con: 2, str: 1 });
    expect(assignIncreases(soldier, ['dex', 'con', 'str'])).toEqual({ con: 2, dex: 1 });
  });

  it('falls back to +2/+1 in priority order when the background lacks one of the top two', () => {
    const sage = BACKGROUNDS.find((b) => b.id === 'sage')!; // con, int, wis
    expect(assignIncreases(sage, ['str', 'con', 'dex'])).toEqual({ con: 2, int: 1 });
  });
});

describe('Dueling', () => {
  const damageOf = (pc: PlayerCharacter, id: string): string => toCreature(pc, { x: 0, y: 0 }).actions.find((a) => a.id === id)!.damage![0]!.dice;
  const withStyle = (pc: PlayerCharacter, style: string): PlayerCharacter => ({ ...pc, build: { ...pc.build, choices: { ...pc.build.choices, fightingStyle: style } } });
  const kitA = (style: string, over: Partial<PlayerCharacter['equipped']> = {}, drop: (keyof PlayerCharacter['equipped'])[] = []): PlayerCharacter => {
    const pc = hero('human', { fightingStyle: style });
    const equipped = { ...pc.equipped, ...over };
    for (const k of drop) delete equipped[k];
    return { ...pc, equipped };
  };
  const bump = (dice: string, n: number): string => dice.replace(/\+(\d+)$/, (_, m: string) => `+${Number(m) + n}`);

  it('is offered as a fighting style with a short description', () => {
    const slot = FIGHTER.choices.find((c) => c.key === 'fightingStyle')!;
    const o = slot.options.find((x) => x.id === 'dueling')!;
    expect(o.description.length).toBeLessThan(80);
  });

  it('adds +2 damage with a one-handed weapon and a shield', () => {
    expect(damageOf(kitA('dueling'), 'atk_longsword')).toBe(bump(damageOf(kitA('defense'), 'atk_longsword'), 2));
  });

  it('does not apply to a versatile weapon held in two hands', () => {
    const duel = kitA('dueling', {}, ['offHand']);
    expect(damageOf(duel, 'atk_longsword')).toMatch(/^1d10/);
    expect(damageOf(duel, 'atk_longsword')).toBe(damageOf(withStyle(duel, 'defense'), 'atk_longsword'));
  });

  it('does not apply to a two-handed weapon', () => {
    const pc = kitA('dueling', { mainHand: 'greatsword' }, ['offHand']);
    expect(damageOf(pc, 'atk_greatsword')).toBe(damageOf(withStyle(pc, 'defense'), 'atk_greatsword'));
  });

  it('does not apply with a second weapon in the off hand (two-weapon fighting)', () => {
    const pc = kitA('dueling', { mainHand: 'shortsword', offHand: 'scimitar' });
    expect(damageOf(pc, 'atk_shortsword')).toBe(damageOf(withStyle(pc, 'defense'), 'atk_shortsword'));
  });

  it('does not apply to ranged or thrown attacks', () => {
    const pc = hero('human', { fightingStyle: 'dueling', startingKit: 'c' });
    const plain = hero('human', { fightingStyle: 'defense', startingKit: 'c' });
    expect(damageOf(pc, 'atk_longbow')).toBe(damageOf(plain, 'atk_longbow'));
    const a = kitA('dueling');
    if (toCreature(a, { x: 0, y: 0 }).actions.some((x) => x.id === 'throw_javelin')) expect(damageOf(a, 'throw_javelin')).toBe(damageOf(withStyle(a, 'defense'), 'throw_javelin'));
  });

  it('works as the second style chosen at level 7', () => {
    const pc = hero('human', { fightingStyle: 'defense' }, 6);
    const next = applyLevelUp(pc, { ...suggestedLevelChoices(pc), fightingStyle2: 'dueling' });
    expect(damageOf(next, 'atk_longsword')).not.toBe(damageOf(pc, 'atk_longsword'));
  });
});

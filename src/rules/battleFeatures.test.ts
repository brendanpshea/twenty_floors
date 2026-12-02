import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActionDef, CombatApi, Creature, GameEvent, GridPos, MonsterDef, NavGrid } from '../core/types';
import { chooseCommand, runAiTurn } from './ai';
import { createCharacter, toCreature } from './character';
import { createCombat } from './combat';
import { instantiateMonster } from './monster';
import { resetItemCatalog, setItemCatalog } from './items';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild, mon } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

const at = (x: number, y: number): GridPos => ({ x, y });
const nav: NavGrid = createOpenRoomNav(16, 9);

// Every die rolls min(15, sides): a hit on 15 (AC 1), maximum damage, and saves of 15 + modifier (use DC 30 to fail, DC 1 to pass).
const club: ActionDef = { id: 'atk_club', name: 'Club', description: '', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus: 6 }, damage: [{ dice: '1d6+1', type: 'bludgeoning' }] };
const multi: ActionDef = { id: 'multi', name: 'Multiattack', description: '', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, multiattack: ['atk_club', 'atk_club'] };

function hero(x: number, y: number): Creature {
  const h = toCreature(createCharacter(makeBuild()), at(x, y));
  h.maxHp = h.hp = 300;
  h.ac = 1;
  delete h.resources['lastStand'];
  return h;
}

function foe(id: string, x: number, y: number, over: Partial<MonsterDef> = {}): Creature {
  return instantiateMonster(mon({ id, name: id, hp: 60, ac: 1, actions: [club], ...over }), id, at(x, y));
}

function start(creatures: Creature[], active: string): { combat: CombatApi; rng: ScriptedRng; events: GameEvent[] } {
  const rng = new ScriptedRng(7);
  const combat = createCombat(creatures, nav, rng);
  const events = [...combat.begin()];
  for (let i = 0; i < 40 && combat.activeId !== active; i++) events.push(...combat.execute({ type: 'endTurn' }));
  rng.queue = Array(60).fill(15);
  return { combat, rng, events };
}

const heroOf = (combat: CombatApi): Creature => combat.creature('player') as Creature;
const has = (c: Creature, cond: string): boolean => c.conditions.some((x) => x.condition === cond);
const rolls = (ev: GameEvent[], who: string): Extract<GameEvent, { type: 'attackRoll' }>[] => ev.filter((e): e is Extract<GameEvent, { type: 'attackRoll' }> => e.type === 'attackRoll' && e.attackerId === who);

describe('Stunning Strike', () => {
  const monk = (dc: number, uses = 1): Creature => foe('monk', 5, 4, { features: { stunningStrike: { dc, uses } } });

  it('stuns a target that fails the Constitution save and spends a use', () => {
    const { combat } = start([hero(4, 4), monk(30)], 'monk');
    combat.execute({ type: 'action', actionId: 'atk_club', targetId: 'player' });
    expect(has(heroOf(combat), 'stunned')).toBe(true);
    expect(combat.creature('monk')?.resources['_stunningStrike']?.current).toBe(0);
  });

  it('spends the use but does not stun on a passed save', () => {
    const { combat } = start([hero(4, 4), monk(1)], 'monk');
    combat.execute({ type: 'action', actionId: 'atk_club', targetId: 'player' });
    expect(has(heroOf(combat), 'stunned')).toBe(false);
    expect(combat.creature('monk')?.resources['_stunningStrike']?.current).toBe(0);
  });

  it('lasts until the end of the attacker next turn, and is not chained on the same target', () => {
    const { combat } = start([hero(4, 4), monk(30, 3)], 'monk');
    combat.execute({ type: 'action', actionId: 'atk_club', targetId: 'player' });
    combat.execute({ type: 'endTurn' });
    expect(has(heroOf(combat), 'stunned')).toBe(true);
    for (let i = 0; i < 6 && combat.activeId !== 'monk'; i++) combat.execute({ type: 'endTurn' });
    expect(combat.activeId).toBe('monk');
    combat.execute({ type: 'action', actionId: 'atk_club', targetId: 'player' });
    expect(combat.creature('monk')?.resources['_stunningStrike']?.current).toBe(2);
    combat.execute({ type: 'endTurn' });
    expect(has(heroOf(combat), 'stunned')).toBe(false);
  });

  it('is not used against a target immune to stun', () => {
    const imm = foe('imm', 4, 4, { conditionImmunities: ['stunned'] });
    imm.faction = 'player';
    const { combat } = start([imm, monk(30)], 'monk');
    combat.execute({ type: 'action', actionId: 'atk_club', targetId: 'imm' });
    expect(combat.creature('monk')?.resources['_stunningStrike']?.current).toBe(1);
  });

  it('is not used on a ranged attack', () => {
    const bow: ActionDef = { ...club, id: 'bow', targeting: { kind: 'creature', melee: false, range: 8 } };
    const { combat } = start([hero(2, 4), foe('monk', 6, 4, { actions: [bow], features: { stunningStrike: { dc: 30, uses: 1 } } })], 'monk');
    combat.execute({ type: 'action', actionId: 'bow', targetId: 'player' });
    expect(has(heroOf(combat), 'stunned')).toBe(false);
  });
});

describe('Reckless Attack', () => {
  const brute = (): Creature => foe('brute', 5, 4, { features: { recklessAttack: true } });

  it('gives advantage on its melee attacks, and advantage against it until its next turn', () => {
    const { combat } = start([hero(4, 4), brute()], 'brute');
    expect(combat.canUse('reckless_attack').ok).toBe(true);
    combat.execute({ type: 'action', actionId: 'reckless_attack' });
    const ev = combat.execute({ type: 'action', actionId: 'atk_club', targetId: 'player' });
    expect(rolls(ev, 'brute')[0]?.mode).toBe('advantage');
    combat.execute({ type: 'endTurn' });
    expect(combat.activeId).toBe('player');
    const atk = combat.availableActions().find((a) => a.id.startsWith('atk_')) as ActionDef;
    const back = combat.execute({ type: 'action', actionId: atk.id, targetId: 'brute' });
    expect(rolls(back, 'player')[0]?.mode).toBe('advantage');
  });

  it('is only available once a turn', () => {
    const { combat } = start([hero(4, 4), brute()], 'brute');
    combat.execute({ type: 'action', actionId: 'reckless_attack' });
    expect(combat.canUse('reckless_attack').ok).toBe(false);
  });

  it('cannot start after the first attack', () => {
    const { combat } = start([hero(4, 4), brute()], 'brute');
    combat.execute({ type: 'action', actionId: 'atk_club', targetId: 'player' });
    expect(combat.canUse('reckless_attack').ok).toBe(false);
  });

  it('is cleared when its next turn starts', () => {
    const { combat } = start([hero(4, 4), brute()], 'brute');
    combat.execute({ type: 'action', actionId: 'reckless_attack' });
    combat.execute({ type: 'endTurn' });
    for (let i = 0; i < 6 && combat.activeId !== 'brute'; i++) combat.execute({ type: 'endTurn' });
    expect(combat.canUse('reckless_attack').ok).toBe(true);
    const ev = combat.execute({ type: 'action', actionId: 'atk_club', targetId: 'player' });
    expect(rolls(ev, 'brute')[0]?.mode).toBe('normal');
  });

  it('the monster AI goes reckless while healthy, not when hurt', () => {
    const { combat } = start([hero(4, 4), brute()], 'brute');
    expect(chooseCommand(combat, nav)).toEqual({ type: 'action', actionId: 'reckless_attack' });
    const hurt = brute();
    hurt.hp = 20;
    const { combat: c2 } = start([hero(4, 4), hurt], 'brute');
    expect(chooseCommand(c2, nav)).not.toEqual({ type: 'action', actionId: 'reckless_attack' });
  });

  it('a whole AI turn uses it and then attacks with advantage', () => {
    const { combat } = start([hero(4, 4), brute()], 'brute');
    const ev = runAiTurn(combat, nav);
    expect(ev.some((e) => e.type === 'actionUsed' && e.actionId === 'reckless_attack')).toBe(true);
    expect(rolls(ev, 'brute')[0]?.mode).toBe('advantage');
  });
});

describe('Menacing Attack', () => {
  const knight = (dc: number, dice = 2): Creature => foe('knight', 5, 4, { features: { superiority: { dice, die: 'd8', dc, maneuvers: ['menacing'] } } });

  it('adds the superiority die to the damage and frightens on a failed Wisdom save', () => {
    const { combat } = start([hero(4, 4), knight(30)], 'knight');
    combat.execute({ type: 'action', actionId: 'atk_club', targetId: 'player' });
    // d6+1 = 7, d8 = 8.
    expect(heroOf(combat).hp).toBe(300 - 15);
    expect(has(heroOf(combat), 'frightened')).toBe(true);
    expect(combat.creature('knight')?.resources['_superiority']?.current).toBe(1);
  });

  it('a passed save still costs the die and adds its damage', () => {
    const { combat } = start([hero(4, 4), knight(1)], 'knight');
    combat.execute({ type: 'action', actionId: 'atk_club', targetId: 'player' });
    expect(heroOf(combat).hp).toBe(300 - 15);
    expect(has(heroOf(combat), 'frightened')).toBe(false);
  });

  it('frightened ends with the end of the attacker next turn', () => {
    const { combat } = start([hero(4, 4), knight(30)], 'knight');
    combat.execute({ type: 'action', actionId: 'atk_club', targetId: 'player' });
    combat.execute({ type: 'endTurn' });
    expect(has(heroOf(combat), 'frightened')).toBe(true);
    for (let i = 0; i < 6 && combat.activeId !== 'knight'; i++) combat.execute({ type: 'endTurn' });
    combat.execute({ type: 'endTurn' });
    expect(has(heroOf(combat), 'frightened')).toBe(false);
  });

  it('uses no die when none are left, and not on a target that is already frightened', () => {
    const { combat } = start([hero(4, 4), knight(30, 0)], 'knight');
    combat.execute({ type: 'action', actionId: 'atk_club', targetId: 'player' });
    expect(heroOf(combat).hp).toBe(300 - 7);
    const twice = foe('knight', 5, 4, { actions: [club, multi], features: { superiority: { dice: 2, die: 'd8', dc: 30, maneuvers: ['menacing'] } } });
    const { combat: c2 } = start([hero(4, 4), twice], 'knight');
    c2.execute({ type: 'action', actionId: 'multi', targetId: 'player' });
    expect(c2.creature('knight')?.resources['_superiority']?.current).toBe(1);
    expect(heroOf(c2).hp).toBe(300 - 15 - 7);
  });

  it('a warded target is immune to the fear (Protection from Evil and Good)', () => {
    const h = hero(4, 4);
    const k = foe('knight', 5, 4, { id: 'incubus', type: 'fiend', features: { superiority: { dice: 2, die: 'd8', dc: 30, maneuvers: ['menacing'] } } });
    h.resources['_ward_fiend'] = { name: 'ward', current: 0, max: 0, refresh: 'longRest' };
    const { combat } = start([h, k], 'knight');
    combat.execute({ type: 'action', actionId: 'atk_club', targetId: 'player' });
    expect(has(heroOf(combat), 'frightened')).toBe(false);
  });
});

describe("Commander's Strike", () => {
  const commander = (): Creature => foe('boss', 5, 4, { actions: [club, multi], features: { superiority: { dice: 2, die: 'd8', dc: 12, maneuvers: ['commander'] } } });
  const mate = (): Creature => foe('mate', 5, 5);

  it('the ally attacks as a reaction with the die added, and the commander gives up one attack', () => {
    const { combat } = start([hero(4, 4), commander(), mate()], 'boss');
    expect(combat.canUse('commanders_strike').ok).toBe(true);
    expect(combat.validTargets('commanders_strike')).toEqual(['mate']);
    const ev = [...combat.execute({ type: 'action', actionId: 'commanders_strike', targetId: 'mate' })];
    const strike = rolls(ev, 'mate');
    expect(strike).toHaveLength(1);
    expect(strike[0]?.reaction).toBe(true);
    // d6+1 = 7 plus the d8 (8).
    expect(heroOf(combat).hp).toBe(300 - 15);
    expect(combat.creature('boss')?.resources['_superiority']?.current).toBe(1);
    const after = combat.execute({ type: 'action', actionId: 'multi', targetId: 'player' });
    expect(rolls(after, 'boss')).toHaveLength(1);
    expect(heroOf(combat).hp).toBe(300 - 15 - 7);
  });

  it('is a bonus action and once a turn', () => {
    const { combat } = start([hero(4, 4), commander(), mate()], 'boss');
    combat.execute({ type: 'action', actionId: 'commanders_strike', targetId: 'mate' });
    expect(combat.canUse('commanders_strike').ok).toBe(false);
    expect(combat.turn.bonusUsed).toBe(true);
  });

  it('needs an attack to give up and an ally that can strike', () => {
    const solo = start([hero(4, 4), commander()], 'boss');
    expect(solo.combat.canUse('commanders_strike').ok).toBe(false);
    const single = foe('boss', 5, 4, { features: { superiority: { dice: 2, die: 'd8', dc: 12, maneuvers: ['commander'] } } });
    const one = start([hero(4, 4), single, mate()], 'boss');
    expect(one.combat.canUse('commanders_strike').reason).toBe('You need an attack to give up');
  });

  it('an ally out of reach of any enemy is not a valid target', () => {
    const far = foe('far', 12, 8);
    const { combat } = start([hero(4, 4), commander(), far], 'boss');
    expect(combat.validTargets('commanders_strike')).toEqual([]);
  });

  it('the monster AI orders the ally with the best hit chance', () => {
    const weak = foe('weak', 5, 5, { actions: [{ ...club, attack: { bonus: -5 } }] });
    const strong = foe('strong', 4, 5);
    const { combat } = start([hero(4, 4), commander(), weak, strong], 'boss');
    expect(chooseCommand(combat, nav)).toEqual({ type: 'action', actionId: 'commanders_strike', targetId: 'strong' });
  });

  it('a whole AI turn plays the order and then a shortened Multiattack', () => {
    const { combat } = start([hero(4, 4), commander(), mate()], 'boss');
    const ev = runAiTurn(combat, nav);
    expect(ev.some((e) => e.type === 'feature' && e.id === 'commandersStrike')).toBe(true);
    expect(rolls(ev, 'boss')).toHaveLength(1);
    expect(rolls(ev, 'mate')).toHaveLength(1);
  });
});

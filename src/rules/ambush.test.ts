import { afterEach, describe, expect, it } from 'vitest';
import type { ActionDef, Creature, GameEvent, GridPos } from '../core/types';
import { createCharacter, toCreature } from './character';
import { AMBUSH, createCombat } from './combat';
import { instantiateMonster } from './monster';
import { contestBeginOptions, heroStealthProfile, scoutExtra, scoutLine } from './stealth';
import { ScriptedRng, makeBuild, mon } from './testing/fixtures';
import { createPartyDriver } from './party';
import { createOpenRoomNav } from './testing/openRoomNav';

// The Ambush turn is one free attack by default (AMBUSH in combat.ts). Tests of the older, tunable two-volley form switch it on.
const AMBUSH_DEFAULT = { ...AMBUSH };
const twoVolleys = (): void => void Object.assign(AMBUSH, { secondVolley: true, oneAttack: false });
afterEach(() => void Object.assign(AMBUSH, AMBUSH_DEFAULT));


/** HOUSE RULE (Ambush): an unseen hero opens the fight with a free turn of its own. */
const at = (x: number, y: number): GridPos => ({ x, y });
const nav = createOpenRoomNav(20, 9);

const club: ActionDef = {
  id: 'club',
  name: 'Club',
  description: '',
  cost: 'action',
  targeting: { kind: 'creature', melee: true, range: 1 },
  attack: { bonus: 4 },
  damage: [{ dice: '1', type: 'bludgeoning' }],
};
const bow: ActionDef = {
  id: 'atk_bow',
  name: 'Shortbow',
  description: '',
  cost: 'action',
  targeting: { kind: 'creature', melee: false, range: 16 },
  attack: { bonus: 5 },
  damage: [{ dice: '1', type: 'piercing' }],
};

function hero(x: number, ranged = false): Creature {
  const h = toCreature(createCharacter(makeBuild()), at(x, 4));
  h.maxHp = h.hp = 300;
  delete h.resources['lastStand'];
  if (ranged) h.actions = h.actions.filter((a) => !a.id.startsWith('atk_')).concat(bow);
  return h;
}
const foe = (id: string, x: number, over = {}): Creature => instantiateMonster(mon({ id, name: id, hp: 500, ac: 1, actions: [club], ...over }), id, at(x, 4));
const attackRolls = (ev: GameEvent[]): Extract<GameEvent, { type: 'attackRoll' }>[] => ev.filter((e): e is Extract<GameEvent, { type: 'attackRoll' }> => e.type === 'attackRoll');
const feats = (ev: GameEvent[], id: string): GameEvent[] => ev.filter((e) => e.type === 'feature' && e.id === id);
const logs = (ev: GameEvent[]): string[] => ev.filter((e): e is Extract<GameEvent, { type: 'log' }> => e.type === 'log').map((e) => e.text);
const attackId = (c: ReturnType<typeof createCombat>): string => (c.availableActions().find((a) => a.id.startsWith('atk_')) as ActionDef).id;

function start(h: Creature, others: Creature[], opts: { ambush?: boolean } = { ambush: true }) {
  const rng = new ScriptedRng(3);
  rng.queue = [1, 20, 20, 20]; // the hero rolls low on Initiative; the monsters high
  const combat = createCombat([h, ...others], nav, rng);
  const ev = combat.begin({ heroUnseen: true, ...opts });
  return { combat, ev };
}

describe('Ambush turn', () => {
  it('the hero acts alone first, before Initiative order, even with the lowest Initiative', () => {
    const { combat, ev } = start(hero(4), [foe('a', 5)]);
    expect(combat.ambushTurn).toBe(true);
    expect(combat.round).toBe(0);
    expect(combat.activeId).toBe('player');
    expect(logs(ev)).toContain('You strike from hiding.');
    combat.execute({ type: 'endTurn' });
    expect(combat.ambushTurn).toBe(false);
    expect(combat.round).toBe(1);
    expect(combat.activeId).toBe('a'); // initiative order: the monster (20) before the hero (1)
  });

  it('only with the ambush option: an unseen opener alone starts at round 1', () => {
    const { combat } = start(hero(4), [foe('a', 5)], {});
    expect(combat.ambushTurn).toBe(false);
    expect(combat.round).toBe(1);
  });

  it('the companion does not act during the ambush turn', () => {
    const comp = foe('companion', 3, { hp: 50 });
    comp.faction = 'player';
    const { combat, ev } = start(hero(4), [comp, foe('a', 5)]);
    expect(combat.activeId).toBe('player');
    const turns = ev.filter((e) => e.type === 'turnStart').map((e) => (e as { creatureId: string }).creatureId);
    expect(turns).toEqual(['player']);
  });

  it('Advantage on ALL the hero attacks of the turn; melee gets one Attack action', () => {
    const { combat } = start(hero(4), [foe('a', 5)]);
    const id = attackId(combat);
    const first = combat.execute({ type: 'action', actionId: id, targetId: 'a' });
    expect(attackRolls(first)[0]?.mode).toBe('advantage');
    expect(combat.canUse(id).ok).toBe(false);
    expect(feats(first, 'secondVolley')).toHaveLength(0);
  });

  it('by default the ambush turn is ONE attack with Advantage: no Extra Attack, no second volley', () => {
    const { combat } = start(hero(5, true), [foe('a', 12)]);
    const first = combat.execute({ type: 'action', actionId: 'atk_bow', targetId: 'a' });
    expect(attackRolls(first)).toHaveLength(1);
    expect(attackRolls(first)[0]?.mode).toBe('advantage');
    expect(feats(first, 'secondVolley')).toHaveLength(0);
    expect(combat.canUse('atk_bow').ok).toBe(false);
  });

  it('(two-volley setting) a ranged Attack action may be taken twice, both with Advantage; no third', () => {
    twoVolleys();
    const { combat } = start(hero(4, true), [foe('a', 12)]);
    const first = combat.execute({ type: 'action', actionId: 'atk_bow', targetId: 'a' });
    expect(attackRolls(first)[0]?.mode).toBe('advantage');
    expect(feats(first, 'secondVolley')).toHaveLength(1);
    expect(combat.canUse('atk_bow').ok).toBe(true);
    const second = combat.execute({ type: 'action', actionId: 'atk_bow', targetId: 'a' });
    expect(attackRolls(second)[0]?.mode).toBe('advantage');
    expect(feats(second, 'secondVolley')).toHaveLength(0);
    expect(combat.canUse('atk_bow').ok).toBe(false);
  });

  it('no second volley outside the ambush turn', () => {
    const { combat } = start(hero(4, true), [foe('a', 12)], {});
    // initiative: the monster goes first, then the hero
    while (combat.activeId !== 'player') combat.execute({ type: 'endTurn' });
    combat.execute({ type: 'action', actionId: 'atk_bow', targetId: 'a' });
    expect(combat.canUse('atk_bow').ok).toBe(false);
  });

  it('monsters make no opportunity attack against a hero who walks away during the ambush turn', () => {
    const { combat } = start(hero(4), [foe('a', 5)]);
    expect(combat.opportunityThreats([at(3, 4), at(2, 4)])).toEqual([]);
    const ev = combat.execute({ type: 'move', path: [at(3, 4), at(2, 4)] });
    expect(ev.some((e) => e.type === 'actionUsed' && e.creatureId === 'a')).toBe(false);
    // The same walk in an ordinary turn does provoke.
    const plain = start(hero(4), [foe('a', 5)], {});
    while (plain.combat.activeId !== 'player') plain.combat.execute({ type: 'endTurn' });
    expect(plain.combat.opportunityThreats([at(3, 4), at(2, 4)])).toEqual(['a']);
  });

  it("the opener is spent afterwards: the hero's round-1 attacks have no Advantage; initiative goes on normally", () => {
    const { combat } = start(hero(4), [foe('a', 5)]);
    combat.execute({ type: 'action', actionId: attackId(combat), targetId: 'a' });
    combat.execute({ type: 'endTurn' });
    expect(combat.activeId).toBe('a');
    combat.execute({ type: 'endTurn' });
    expect(combat.activeId).toBe('player');
    expect(combat.round).toBe(1);
    const ev = combat.execute({ type: 'action', actionId: attackId(combat), targetId: 'a' });
    expect(attackRolls(ev)[0]?.mode).toBe('normal');
  });

  it('an ambush turn spent without attacking still ends the unseen opener', () => {
    const { combat } = start(hero(4), [foe('a', 5)]);
    combat.execute({ type: 'endTurn' });
    while (combat.activeId !== 'player') combat.execute({ type: 'endTurn' });
    const ev = combat.execute({ type: 'action', actionId: attackId(combat), targetId: 'a' });
    expect(attackRolls(ev)[0]?.mode).not.toBe('advantage');
  });
});

describe('contestBeginOptions carries the ambush like the game does', () => {
  const pc = createCharacter(makeBuild());
  const h = (): Creature => toCreature(pc, at(2, 4));
  const defs = [mon({ id: 'meek', passivePerception: 1 }), mon({ id: 'keen', passivePerception: 40 })];
  const m = (defId: string, id: string): Creature => instantiateMonster(defs.find((d) => d.id === defId)!, id, at(9, 4));
  const rng = (): ScriptedRng => {
    const r = new ScriptedRng(5);
    r.queue = [10, 10, 10];
    return r;
  };

  it('beating every monster: ambush', () => {
    expect(contestBeginOptions(rng(), pc, h(), [m('meek', 'a'), m('meek', 'b')], defs, false)).toMatchObject({ heroUnseen: true, ambush: true });
  });
  it('partial surprise: no ambush', () => {
    const o = contestBeginOptions(rng(), pc, h(), [m('meek', 'a'), m('keen', 'b')], defs, false);
    expect(o.surprised).toEqual(['a']);
    expect(o.heroUnseen).toBe(false);
    expect(o.ambush).toBeUndefined();
  });
  it('a boss: never', () => {
    const boss = m('meek', 'b');
    boss.resources['_boss'] = { name: 'boss', current: 1, max: 1, refresh: 'longRest' };
    expect(contestBeginOptions(rng(), pc, h(), [m('meek', 'a'), boss], defs, true).ambush).toBeUndefined();
  });
});

describe('Scout helpers', () => {
  it('range grows with passive Perception above 12, clamped', () => {
    expect([10, 12, 13, 17, 30].map(scoutExtra)).toEqual([0, 0, 1, 5, 12]);
    expect(heroStealthProfile(createCharacter(makeBuild())).passivePerception).toBeGreaterThanOrEqual(10);
  });
  it('log line: count and plural of the most common name; something big for a boss', () => {
    expect(scoutLine(['Goblin', 'Goblin', 'Goblin'], false)).toBe('You hear 3 goblins ahead.');
    expect(scoutLine(['Goblin', 'Wolf', 'Wolf'], false)).toBe('You hear 3 wolves ahead.');
    expect(scoutLine(['Ogre'], false)).toBe('You hear an ogre ahead.');
    expect(scoutLine(['Goblin', 'Lich'], true)).toBe('You hear something big ahead.');
  });
});

describe('the hero bot plays the ambush turn', () => {
  it('a ranged hero (bow or javelins) attacks twice, then the fight goes on in initiative order', () => {
    twoVolleys();
    const { combat } = start(hero(4, true), [foe('a', 12)]);
    const ev = createPartyDriver('close').playTurn(combat, nav);
    expect(feats(ev, 'secondVolley')).toHaveLength(1);
    expect(attackRolls(ev).map((r) => r.mode)).toEqual(['advantage', 'advantage']);
    expect(combat.ambushTurn).toBe(false);
    expect(combat.round).toBe(1);
  });
});

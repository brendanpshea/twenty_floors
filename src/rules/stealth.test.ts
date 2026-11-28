import { describe, expect, it } from 'vitest';
import type { ActionDef, Creature, GameEvent, GridPos, MonsterDef } from '../core/types';
import { createCharacter, toCreature } from './character';
import { createCombat } from './combat';
import { instantiateMonster } from './monster';
import { foeStealthProfile, heroStealthProfile, resolveStealth, type StealthFoe, type StealthHero } from './stealth';
import { ScriptedRng, makeBuild, mon } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

const at = (x: number, y: number): GridPos => ({ x, y });
const nav = createOpenRoomNav(16, 9);

const club: ActionDef = {
  id: 'club',
  name: 'Club',
  description: '',
  cost: 'action',
  targeting: { kind: 'creature', melee: true, range: 1 },
  attack: { bonus: 4 },
  damage: [{ dice: '1', type: 'bludgeoning' }],
};

const hero = (over: Partial<StealthHero> = {}): StealthHero => ({ id: 'player', name: 'Tester', stealthBonus: 3, stealthMode: 'normal', passivePerception: 12, ...over });
const foe = (id: string, over: Partial<StealthFoe> = {}): StealthFoe => ({ id, name: id, passivePerception: 10, stealthBonus: 2, ambusher: false, boss: false, ...over });

function monster(id: string, x: number, over: Partial<MonsterDef> = {}): Creature {
  return instantiateMonster(mon({ id, name: id, hp: 200, ac: 1, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, actions: [club], ...over }), id, at(x, 4));
}

function pcHero(x: number): Creature {
  const h = toCreature(createCharacter(makeBuild()), at(x, 4));
  h.maxHp = h.hp = 300;
  delete h.resources['lastStand'];
  return h;
}

const logs = (ev: GameEvent[]): string[] => ev.filter((e): e is Extract<GameEvent, { type: 'log' }> => e.type === 'log').map((e) => e.text);
const feats = (ev: GameEvent[], id: string): Extract<GameEvent, { type: 'feature' }>[] => ev.filter((e): e is Extract<GameEvent, { type: 'feature' }> => e.type === 'feature' && e.id === id);
const attackRolls = (ev: GameEvent[]): Extract<GameEvent, { type: 'attackRoll' }>[] => ev.filter((e): e is Extract<GameEvent, { type: 'attackRoll' }> => e.type === 'attackRoll');

describe('resolveStealth', () => {
  it('surprises each monster whose passive Perception the hero equals or beats; all of them: unseen', () => {
    const rng = new ScriptedRng(1);
    rng.queue = [7]; // 7 + 3 = 10
    const r = resolveStealth(rng, hero(), [foe('a', { passivePerception: 10 }), foe('b', { passivePerception: 11 })]);
    expect(r.heroRoll).toBe(10);
    expect(r.surprised).toEqual(['a']);
    expect(r.heroUnseen).toBe(false);
    expect(r.lines[0]).toBe('Stealth 10 vs passive Perception: a 10 (surprised), b 11 (alert).');
    rng.queue = [14];
    const all = resolveStealth(rng, hero(), [foe('a', { passivePerception: 9 }), foe('b', { passivePerception: 9 })]);
    expect(all.surprised).toEqual(['a', 'b']);
    expect(all.heroUnseen).toBe(true);
    expect(all.lines).toEqual(['Stealth 17 vs passive Perception: a 9, b 9 — surprised.', 'You slip in unseen.']);
  });

  it('a boss encounter has no hero contest: no surprise, no unseen, no roll', () => {
    const rng = new ScriptedRng(1);
    rng.queue = [20];
    const r = resolveStealth(rng, hero({ stealthBonus: 20 }), [foe('minion', { passivePerception: 1 }), foe('lich', { boss: true, ambusher: false })]);
    expect(r.bossAlert).toBe(true);
    expect(r.heroRoll).toBeUndefined();
    expect(r.surprised).toEqual([]);
    expect(r.heroUnseen).toBe(false);
    expect(rng.queue).toEqual([20]);
  });

  it('a boss never ambushes, even with a Stealth bonus', () => {
    const def = mon({ id: 'boss', name: 'Boss', stealth: 9 });
    const c = instantiateMonster(def, 'boss', at(1, 1));
    expect(foeStealthProfile(c, def, true).ambusher).toBe(false);
    expect(foeStealthProfile(c, def, false).ambusher).toBe(true);
  });

  it('ambushers that beat the hero\'s passive Perception surprise the hero and the companions; the lowest roll counts', () => {
    const rng = new ScriptedRng(1);
    rng.queue = [2, 10, 10]; // hero 5 (fails); spider 10 + 6 = 16; snake 10 + 2 = 12 (lowest)
    const r = resolveStealth(
      rng,
      hero(),
      [foe('spider', { ambusher: true, stealthBonus: 6, passivePerception: 10 }), foe('snake', { ambusher: true, passivePerception: 10 })],
      ['companion'],
    );
    expect(r.ambush).toEqual({ id: 'snake', name: 'snake', roll: 12, success: true });
    expect(r.surprised).toEqual(['player', 'companion']);
    expect(r.lines.at(-1)).toBe('Ambush! snake Stealth 12 vs your passive Perception 12 — you\'re surprised.');
  });

  it('one clumsy ambusher gives the group away', () => {
    const rng = new ScriptedRng(1);
    rng.queue = [2, 20, 3]; // spider 26; snake 3 + 2 = 5
    const r = resolveStealth(rng, hero(), [foe('spider', { ambusher: true, stealthBonus: 6 }), foe('snake', { ambusher: true })]);
    expect(r.ambush?.success).toBe(false);
    expect(r.surprised).toEqual([]);
  });

  it('no ambush when any fresh monster is not lying in wait, or in a boss encounter', () => {
    const rng = new ScriptedRng(1);
    rng.queue = [2];
    const r = resolveStealth(rng, hero(), [foe('spider', { ambusher: true, stealthBonus: 20 }), foe('ogre')]);
    expect(r.ambush).toBeUndefined();
    rng.queue = [];
    const b = resolveStealth(rng, hero(), [foe('spider', { ambusher: true, stealthBonus: 20 }), foe('boss', { boss: true })]);
    expect(b.ambush).toBeUndefined();
    expect(b.surprised).toEqual([]);
  });

  it('a successful ambush cancels the unseen opener; a failed one only shows', () => {
    const rng = new ScriptedRng(1);
    rng.queue = [20, 20];
    const r = resolveStealth(rng, hero(), [foe('spider', { ambusher: true, stealthBonus: 0 })]);
    expect(r.surprised).toEqual(['spider', 'player']);
    expect(r.heroUnseen).toBe(false);
    rng.queue = [20, 1];
    const miss = resolveStealth(rng, hero(), [foe('spider', { ambusher: true, stealthBonus: 0 })]);
    expect(miss.heroUnseen).toBe(true);
    expect(miss.ambush?.success).toBe(false);
    expect(miss.surprised).toEqual(['spider']);
  });

  it('monsters already alert are never surprised or ambush, and block the unseen opener', () => {
    const rng = new ScriptedRng(1);
    rng.queue = [20, 20];
    const r = resolveStealth(rng, hero(), [foe('a'), foe('b', { alert: true, ambusher: true })]);
    expect(r.surprised).toEqual(['a']);
    expect(r.heroUnseen).toBe(false);
    expect(r.ambush).toBeUndefined();
    rng.queue = [20];
    expect(resolveStealth(rng, hero(), [foe('a', { alert: true })]).heroRoll).toBeUndefined();
  });

  it('heavy armor gives the hero Disadvantage on the Stealth check', () => {
    const pc = createCharacter(makeBuild());
    pc.equipped.armor = 'chain_mail';
    const h = heroStealthProfile(pc);
    expect(h.stealthMode).toBe('disadvantage');
    const rng = new ScriptedRng(1);
    rng.queue = [18, 4];
    const r = resolveStealth(rng, h, [foe('a', { passivePerception: 30 })]);
    expect(r.heroRoll).toBe(4 + h.stealthBonus);
    expect(r.lines[0]).toContain('(Disadvantage: armor)');
    pc.equipped.armor = 'leather';
    expect(heroStealthProfile(pc).stealthMode).toBe('normal');
  });

  it('the hero\'s numbers come from Dex, Wis and trained skills', () => {
    // Soldier fighter trained in Perception (class pick): Dex 12, Wis 10, proficiency +2.
    const pc = createCharacter(makeBuild());
    pc.equipped.armor = undefined;
    expect(heroStealthProfile(pc)).toMatchObject({ stealthBonus: 1, passivePerception: 12 });
    // A criminal is trained in Stealth.
    const rogue = createCharacter(makeBuild({ backgroundId: 'criminal', abilityIncreases: { dex: 2, con: 1 } }));
    rogue.equipped.armor = undefined;
    expect(heroStealthProfile(rogue)).toMatchObject({ stealthBonus: 2 + 2, passivePerception: 12 });
  });

  it('monsters use the printed passive Perception and Stealth, else 10 + Wis and Dex', () => {
    const plain = monster('a', 1, { abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 12, cha: 10 } });
    expect(foeStealthProfile(plain, undefined, false)).toMatchObject({ passivePerception: 11, stealthBonus: 2, ambusher: false });
    const def = mon({ id: 'g', name: 'g', passivePerception: 9, stealth: 6 });
    expect(foeStealthProfile(instantiateMonster(def, 'g', at(1, 1)), def, false)).toMatchObject({ passivePerception: 9, stealthBonus: 6, ambusher: true });
    const lurker = monster('l', 1);
    lurker.resources['_tactic_lurker'] = { name: 'tactic_lurker', current: 0, max: 0, refresh: 'longRest' };
    expect(foeStealthProfile(lurker, undefined, false).ambusher).toBe(true);
  });
});

describe('surprise and the unseen opener in combat', () => {
  it('a Surprised creature rolls Initiative with Disadvantage', () => {
    const a = monster('a', 8);
    const rng = new ScriptedRng(1);
    // Initiative in creature order: the hero, then the goblin's two dice (it keeps the lower).
    rng.queue = [10, 19, 3];
    const ev = createCombat([pcHero(2), a], nav, rng).begin({ surprised: ['a'], notes: ['Stealth 15 vs passive Perception: a 10 — surprised.'] });
    const text = logs(ev);
    expect(text[0]).toBe('Stealth 15 vs passive Perception: a 10 — surprised.');
    expect(text.find((t) => t.startsWith('Initiative'))).toContain('a 3');
    expect(feats(ev, 'surprised').map((e) => e.creatureId)).toEqual(['a']);
    // Without the contest: one die.
    const r2 = new ScriptedRng(1);
    r2.queue = [10, 19, 3];
    expect(logs(createCombat([pcHero(2), monster('a', 8)], nav, r2).begin()).find((t) => t.startsWith('Initiative'))).toContain('a 19');
  });

  it('the unseen hero has Advantage on the first attack only, and is then spotted', () => {
    const h = pcHero(4);
    const a = monster('a', 5);
    const rng = new ScriptedRng(1);
    rng.queue = [20, 1]; // the hero goes first
    const combat = createCombat([h, a], nav, rng);
    const ev = combat.begin({ heroUnseen: true });
    expect(feats(ev, 'unseen')).toHaveLength(1);
    expect(combat.activeId).toBe('player');
    const atk = combat.availableActions().find((x) => x.id.startsWith('atk_')) as ActionDef;
    const first = combat.execute({ type: 'action', actionId: atk.id, targetId: 'a' });
    expect(attackRolls(first)[0]?.mode).toBe('advantage');
    expect(feats(first, 'unseenEnd')).toHaveLength(1);
    combat.execute({ type: 'endTurn' });
    for (let i = 0; i < 5 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    const second = combat.execute({ type: 'action', actionId: atk.id, targetId: 'a' });
    expect(attackRolls(second)[0]?.mode).toBe('normal');
  });

  it('without options nobody is surprised and nobody is unseen', () => {
    const combat = createCombat([pcHero(4), monster('a', 5)], nav, new ScriptedRng(2));
    const ev = combat.begin();
    expect(combat.surprised).toEqual([]);
    expect(feats(ev, 'surprised')).toHaveLength(0);
    expect(feats(ev, 'unseen')).toHaveLength(0);
  });
});

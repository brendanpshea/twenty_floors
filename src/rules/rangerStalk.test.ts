import { describe, expect, it } from 'vitest';
import { rangerBuild } from '../balance/builds';
import type { Creature, GridPos } from '../core/types';
import { createCharacter, toCreature } from './character';
import { instantiateMonster } from './monster';
import { contestBeginOptions, heroStealthProfile, resolveStealth, stalks, type StealthFoe } from './stealth';
import { ScriptedRng, makeBuild, mon } from './testing/fixtures';

/** HOUSE RULE (Stalker): a Ranger can surprise bosses; everyone else meets them always alert. */
const at = (x: number, y: number): GridPos => ({ x, y });
const ranger = createCharacter(rangerBuild('a'));
const fighter = createCharacter(makeBuild());
const foe = (id: string, over: Partial<StealthFoe> = {}): StealthFoe => ({ id, name: id, passivePerception: 5, stealthBonus: 2, ambusher: false, boss: false, ...over });

describe('Stalker', () => {
  it('only the Ranger has it, from level 1', () => {
    expect(stalks(ranger)).toBe(true);
    expect(stalks(fighter)).toBe(false);
    expect(heroStealthProfile(ranger).stalksBosses).toBe(true);
    expect(heroStealthProfile(fighter).stalksBosses).toBeUndefined();
  });

  it('a Ranger rolls Stealth against a boss and its escort: surprised, unseen', () => {
    const rng = new ScriptedRng(1);
    rng.queue = [15];
    const r = resolveStealth(rng, heroStealthProfile(ranger), [foe('minion'), foe('lich', { boss: true })]);
    expect(r.bossAlert).toBe(false);
    expect(r.heroRoll).toBeDefined();
    expect(r.surprised).toEqual(['minion', 'lich']);
    expect(r.heroUnseen).toBe(true);
  });

  it('a Ranger who is noticed by the boss is not unseen, and the boss never ambushes it', () => {
    const rng = new ScriptedRng(1);
    rng.queue = [1];
    const r = resolveStealth(rng, heroStealthProfile(ranger), [foe('lich', { boss: true, passivePerception: 40, ambusher: true })]);
    expect(r.heroUnseen).toBe(false);
    expect(r.surprised).toEqual([]);
    expect(r.ambush).toBeUndefined();
  });

  it('a Fighter still meets the boss always alert, with no roll', () => {
    const rng = new ScriptedRng(1);
    rng.queue = [20];
    const r = resolveStealth(rng, heroStealthProfile(fighter), [foe('minion'), foe('lich', { boss: true })]);
    expect(r.bossAlert).toBe(true);
    expect(r.heroRoll).toBeUndefined();
    expect(r.surprised).toEqual([]);
    expect(r.lines).toEqual(['The lich is alert.']);
  });

  it('the harness agrees: contestBeginOptions gives a Ranger the ambush against a boss, a Fighter none', () => {
    const defs = [mon({ id: 'meek', passivePerception: 1 })];
    const m = (id: string, boss = false): Creature => {
      const c = instantiateMonster(defs[0]!, id, at(9, 4));
      if (boss) c.resources['_boss'] = { name: 'boss', current: 1, max: 1, refresh: 'longRest' };
      return c;
    };
    const q = (): ScriptedRng => {
      const r = new ScriptedRng(5);
      r.queue = [18, 18, 18];
      return r;
    };
    const o = contestBeginOptions(q(), ranger, toCreature(ranger, at(2, 4)), [m('a'), m('b', true)], defs, true);
    expect(o).toMatchObject({ heroUnseen: true, ambush: true });
    expect(o.surprised).toEqual(['a', 'b']);
    const f = contestBeginOptions(q(), fighter, toCreature(fighter, at(2, 4)), [m('a'), m('b', true)], defs, true);
    expect(f.ambush).toBeUndefined();
    expect(f.surprised).toEqual([]);
  });
});

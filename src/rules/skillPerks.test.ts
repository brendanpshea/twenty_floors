import { describe, expect, it } from 'vitest';
import type { Creature, PlayerCharacter } from '../core/types';
import { Rng } from '../core/rng';
import { clericBuild, heroBuild, warlockBuild } from '../balance/builds';
import { MONSTERS } from '../data/monsters';
import { SCROLLS, WARES, scrollId } from '../data/wares';
import {
  applyLevelUp, casterWare, createCharacter, longRest, magicalCunning, quickSlotIds, setQuickSlot, shopStock, staplesAt, suggestedLevelChoices, syncFromCreature, takeShortRest, toCreature, useConsumable,
} from './character';
import { PLAIN_TALK, asksOffered, botTalk, isBeastGroup, recruitOf, rollTalk, talkMode, talkSkill } from './disguise';
import { getItem } from './items';
import { instantiateMonster } from './monster';
import { heroPerks, tradeLevels } from './perks';
import { searchEdge } from './search';
import { getSpell } from './spells';
import { ScriptedRng, mon, startCombat } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';
import { INTERVENTION_POOL } from '../data/cleric';
import { LUCK_POOL } from '../data/warlock';
import { grantBlessing } from './blessings';

const at = { x: 1, y: 1 };
const grown = (pc: PlayerCharacter, level: number): PlayerCharacter => {
  let cur = pc;
  while (cur.level < level) cur = applyLevelUp(cur, suggestedLevelChoices(cur));
  return cur;
};
const fighter = (level = 5): PlayerCharacter => grown(createCharacter(heroBuild('a')), level);
const warlock = (level = 5): PlayerCharacter => grown(createCharacter(warlockBuild('a')), level);
const cleric = (level = 5): PlayerCharacter => grown(createCharacter(clericBuild('a')), level);
const mk = (id: string, n = 0): Creature => instantiateMonster(MONSTERS.find((m) => m.id === id)!, `${id}_${n}`, at);
const stub = (...rolls: number[]): Rng => ({ die: () => rolls.shift() ?? 10, fork: () => stub(...rolls) }) as unknown as Rng;
const give = (pc: PlayerCharacter, id: string, quantity = 1): PlayerCharacter => ({ ...pc, inventory: [...pc.inventory, { itemId: id, quantity }] });

describe('plain talk', () => {
  it('every hero talks: plainly, with a face (Warlock), or as one handles beasts', () => {
    const wolves = [mk('wolf'), mk('wolf', 1)];
    expect(talkMode(fighter(), [mk('bandit')])).toBe('plain');
    expect(talkMode(warlock(), [mk('bandit')])).toBe('disguise');
    expect(isBeastGroup(wolves)).toBe(true);
    expect(talkMode(warlock(), wolves)).toBe('beast');
    expect(talkSkill(fighter(), wolves).name).toBe('Animal Handling');
  });

  it('a bad miss makes them strike first; a near miss is a plain fight; the bot tries once', () => {
    const g = [mk('bandit')];
    const r = rollTalk(stub(1), fighter(), g, 'leave', 0);
    expect(r.success).toBe(false);
    expect(r.angered).toBe(r.total <= r.dc - PLAIN_TALK.angerBy);
    expect(botTalk(stub(1, 1, 1), warlock(), [mk('wolf')], false, true).rolls.length).toBeLessThanOrEqual(1);
  });

  it('joining needs a hero without a recruit, and the strongest is the one who comes', () => {
    expect(asksOffered(true, 'plain', false)).toEqual(['ignore', 'leave']);
    expect(asksOffered(true, 'plain', true)).toEqual(['ignore', 'leave', 'join']);
    const g = [{ creature: mk('bandit') }, { creature: mk('bandit_captain') }];
    expect(recruitOf(g)?.creature.defId).toBe('bandit_captain');
  });
});

describe('prices, early steps and searches', () => {
  it('a silver tongue opens the merchants early', () => {
    expect([5, 6, 8, 9].map(tradeLevels)).toEqual([0, 1, 1, 2]);
    const pc = warlock(5);
    const p = heroPerks(pc, { ...pc.build.baseAbilities, cha: 20 });
    expect(p.haggle.early).toBeGreaterThanOrEqual(1);
  });
  it('searching well pays more', () => {
    expect(searchEdge(0).gold).toBe(1);
    expect(searchEdge(5).gold).toBeGreaterThan(1);
    expect(searchEdge(10).gold).toBeGreaterThan(searchEdge(5).gold);
  });
  it('the apothecary has the next Rod or Ring for a caster, and nothing of the kind for a fighter', () => {
    expect(casterWare(fighter(9))).toBeUndefined();
    expect(casterWare(warlock(9))?.id).toMatch(/rod/);
    expect(casterWare(cleric(9))?.id).toMatch(/ring/);
  });
});

describe('one-use wares', () => {
  it('are always on the shelf from floor 2: Bottled Rest and two scrolls, Death Ward from floor 9', () => {
    expect(staplesAt(1)).toEqual([]);
    for (const seed of [1, 2, 3]) {
      for (const d of [2, 9, 16]) {
        const ids = staplesAt(d, seed).map((i) => i.id);
        expect(ids[0]).toBe('bottled_rest');
        expect(ids.filter((x) => x.startsWith('scroll_'))).toHaveLength(2);
        expect(ids.includes('potion_of_death_ward')).toBe(d >= 9);
        const shelf = shopStock(d, fighter(5), seed).map((i) => i.id);
        for (const id of ids) expect(shelf).toContain(id);
      }
    }
    for (const w of WARES) expect(getItem(w.id)).toBeDefined();
    for (const s of SCROLLS) expect(getSpell(s.spellId)?.level, s.spellId).toBe(s.level);
  });

  it('a scroll is one casting in a fight, used up, with the caster\'s own DC when better', () => {
    const id = scrollId('fireball');
    const pc = setQuickSlot(give(fighter(5), id), 0, id);
    const hero = toCreature(pc, at);
    const a = hero.actions.find((x) => x.uses?.resource === `item:${id}`)!;
    expect(a.save?.dc).toBe(15);
    expect(a.damage?.[0]?.dice).toBe('8d6');
    const war = give(warlock(17), id);
    const b = toCreature(setQuickSlot(war, 0, id), at).actions.find((x) => x.uses?.resource === `item:${id}`)!;
    expect(b.save!.dc).toBeGreaterThan(15);
    hero.resources[`item:${id}`]!.current -= 1;
    expect(syncFromCreature(pc, hero).inventory.some((s) => s.itemId === id)).toBe(false);
    expect(() => useConsumable(pc, id, new Rng(1))).toThrow(/fight/);
  });

  it('Bottled Rest is a short rest, once until the next long rest, and takes no quick slot by itself', () => {
    let pc = give(warlock(5), 'bottled_rest', 2);
    expect(quickSlotIds(pc)).not.toContain('bottled_rest');
    expect(() => useConsumable(pc, 'bottled_rest', new Rng(1))).toThrow(/need/);
    const empty = (p: PlayerCharacter): PlayerCharacter => ({ ...p, resources: Object.fromEntries(Object.entries(p.resources).map(([k, r]) => [k, /^slot/.test(k) ? { ...r, current: 0 } : r])) });
    const slots = (p: PlayerCharacter): number => Object.entries(p.resources).reduce((n, [k, r]) => n + (/^slot/.test(k) ? r.current : 0), 0);
    pc = useConsumable(empty(pc), 'bottled_rest', new Rng(1)).pc;
    expect(slots(pc)).toBe(slots(takeShortRest(empty(pc), new Rng(1)).pc));
    expect(pc.inventory.find((s) => s.itemId === 'bottled_rest')?.quantity).toBe(1);
    expect(() => useConsumable(empty(pc), 'bottled_rest', new Rng(1))).toThrow(/once/);
    expect(slots(useConsumable(empty(longRest(pc)), 'bottled_rest', new Rng(1)).pc)).toBeGreaterThan(0);
  });
});

describe('casters on their own', () => {
  it('Magical Cunning gives back half the Pact slots once per long rest, only when all are spent', () => {
    const pc = warlock(5);
    expect(magicalCunning(pc).slots).toBe(0);
    const key = Object.keys(pc.resources).find((k) => /^slot/.test(k))!;
    const dry = { ...pc, resources: { ...pc.resources, [key]: { ...pc.resources[key]!, current: 0 } } };
    const r = magicalCunning(dry);
    expect(r.slots).toBe(Math.ceil(pc.resources[key]!.max / 2));
    r.pc.resources[key]!.current = 0;
    expect(magicalCunning(r.pc).slots).toBe(0);
    const rested = longRest(r.pc);
    rested.resources[key]!.current = 0;
    expect(magicalCunning(rested).slots).toBeGreaterThan(0);
    expect(magicalCunning(fighter()).slots).toBe(0);
  });

  it("the Fiend's Luck and the Cleric's Intervention are pools of their own; Asclepius lifts any hero up once", () => {
    expect(warlock(5).resources[LUCK_POOL]).toBeUndefined();
    expect(warlock(6).resources[LUCK_POOL]?.max).toBe(4);
    expect(cleric(9).resources[INTERVENTION_POOL]).toBeUndefined();
    expect(toCreature(cleric(10), { x: 3, y: 4 }).actions.filter((a) => a.uses?.resource === INTERVENTION_POOL).map((a) => a.id)).toEqual(['intervene_flame_strike', 'intervene_mass_cure_wounds']);

    const smash = { id: 'smash', name: 'Smash', description: '', cost: 'action' as const, targeting: { kind: 'creature' as const, melee: true, range: 1 }, attack: { bonus: 99 }, damage: [{ dice: '500', type: 'bludgeoning' as const }] };
    const h = toCreature(grantBlessing(fighter(10), 'asclepius'), { x: 3, y: 4 });
    const ogre = instantiateMonster(mon({ id: 'ogre', name: 'ogre', hp: 200, ac: 5, actions: [smash] }), 'ogre', { x: 4, y: 4 });
    const combat = startCombat([h, ogre], createOpenRoomNav(14, 9), new ScriptedRng(5), 'ogre');
    const first = combat.execute({ type: 'action', actionId: 'smash', targetId: 'player' });
    expect(first.some((e) => e.type === 'feature' && e.id === 'rescue')).toBe(true);
    expect(combat.creature('player')!.hp).toBe(Math.floor(h.maxHp / 2));
    combat.execute({ type: 'endTurn' });
    combat.execute({ type: 'endTurn' });
    const second = combat.execute({ type: 'action', actionId: 'smash', targetId: 'player' });
    expect(second.some((e) => e.type === 'feature' && e.id === 'rescue')).toBe(false);
  });
});

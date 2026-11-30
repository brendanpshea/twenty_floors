import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import type { ActionDef, GameEvent, ItemDef, PlayerCharacter } from '../core/types';
import { MAGIC_ITEMS } from '../data/magicItems';
import { applyFightRegen, createCharacter, equipItem as equipRaw, legendariesAt, longRest, shopStock, syncFromCreature, toCreature, wondersAt } from './character';
import { runAiTurn } from './ai';
import { createCombat } from './combat';
import { compareItem } from './compare';
import { describePassive } from './describe';
import { instantiateMonster } from './monster';
import { makeBuild, mon } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

const item = (id: string): ItemDef => MAGIC_ITEMS.find((i) => i.id === id) as ItemDef;
function wearing(id: string, level = 5): PlayerCharacter {
  let pc = createCharacter(makeBuild());
  pc = { ...pc, level, inventory: [...pc.inventory, { itemId: id, quantity: 1 }] };
  return equipRaw(pc, id, { resting: true });
}

const blast: ActionDef = {
  id: 'blast', name: 'Blast', description: '', cost: 'action', effects: ['magic'],
  targeting: { kind: 'creature', melee: false, range: 8, longRange: 8 }, save: { ability: 'dex', dc: 40, halfOnSave: true }, damage: [{ dice: '6d6', type: 'fire' }],
};
const blaster = (): ReturnType<typeof instantiateMonster> => instantiateMonster(mon({ id: 'blaster', name: 'Blaster', hp: 500, ac: 10, actions: [blast] }), 'blaster', { x: 6, y: 3 });

/** The foe blasts the hero (a save the hero cannot make) for `rounds` rounds. */
function blastRounds(pc: PlayerCharacter, rounds: number): { hero: ReturnType<typeof toCreature>; ev: GameEvent[] } {
  const hero = toCreature(pc, { x: 3, y: 3 });
  hero.maxHp = hero.hp = 120;
  const nav = createOpenRoomNav(12, 8);
  const combat = createCombat([hero, blaster()], nav, new Rng(9), {});
  const ev: GameEvent[] = [];
  ev.push(...combat.begin());
  for (let n = 0, i = 0; n < rounds && i < 200 && !combat.isOver; i++) {
    if (combat.activeId === 'player') {
      n++;
      ev.push(...combat.execute({ type: 'endTurn' }));
    } else ev.push(...runAiTurn(combat, nav));
  }
  return { hero, ev };
}
const logs = (ev: GameEvent[]): string[] => ev.filter((e): e is Extract<GameEvent, { type: 'log' }> => e.type === 'log').map((e) => e.text);

describe('SRD rings: data', () => {
  it('has the right rarity and attunement', () => {
    expect(item('ring_of_evasion')).toMatchObject({ rarity: 'rare', attunement: true, slot: 'ring' });
    expect(item('ring_of_regeneration')).toMatchObject({ rarity: 'veryRare', attunement: true, slot: 'ring' });
    expect(item('ring_of_warmth')).toMatchObject({ rarity: 'uncommon', attunement: true, slot: 'ring' });
    expect(item('ring_of_shooting_stars')).toMatchObject({ rarity: 'veryRare', attunement: true, slot: 'ring' });
  });
  it('is found in chests by rarity, and never sold or legendary', () => {
    const ids = (d: number): string[] => wondersAt(d).map((i) => i.id);
    expect(ids(4)).toContain('ring_of_warmth');
    expect(ids(4)).not.toContain('ring_of_evasion');
    expect(ids(9)).toContain('ring_of_evasion');
    expect(ids(9)).not.toContain('ring_of_regeneration');
    expect(ids(15)).toEqual(expect.arrayContaining(['ring_of_regeneration', 'ring_of_shooting_stars']));
    for (const id of ['ring_of_warmth', 'ring_of_evasion', 'ring_of_regeneration', 'ring_of_shooting_stars']) {
      expect(legendariesAt(30).map((i) => i.id)).not.toContain(id);
      for (const d of [4, 9, 15, 25]) expect(shopStock(d).map((i) => i.id), `${id} at ${d}`).not.toContain(id);
    }
  });
  it('describes and compares', () => {
    expect(describePassive({ type: 'evasion', charges: 3 })).toMatch(/Dexterity save/);
    expect(describePassive({ type: 'fightRegen', dice: '1d6' })).toMatch(/1d6 hit points/);
    const pc = createCharacter(makeBuild());
    expect(compareItem(pc, 'ring_of_regeneration')?.verdict).toBe('upgrade');
    // Warmth next to a Ring of Resistance (Cold) is the same effect: no upgrade either way.
    const withResist = equipRaw({ ...pc, inventory: [...pc.inventory, { itemId: 'ring_of_resistance_cold', quantity: 1 }] }, 'ring_of_resistance_cold', { resting: true });
    expect(compareItem(withResist, 'ring_of_warmth')?.verdict).not.toBe('upgrade');
  });
});

describe('Ring of Warmth', () => {
  it('gives resistance to cold only while attuned', () => {
    expect(toCreature(wearing('ring_of_warmth'), { x: 2, y: 2 }).resistances).toContain('cold');
    expect(toCreature({ ...wearing('ring_of_warmth'), attuned: [] }, { x: 2, y: 2 }).resistances).not.toContain('cold');
  });
});

describe('Ring of Evasion', () => {
  it('turns failed Dexterity saves into successes until the charges run out, then stops', () => {
    const { hero, ev } = blastRounds(wearing('ring_of_evasion'), 6);
    expect(hero.resources['charge:evasion']?.current).toBe(0);
    expect(logs(ev).filter((t) => t.includes('Ring of Evasion'))).toHaveLength(3);
    expect(hero.hp).toBeLessThan(120);
  });
  it('does nothing without the ring', () => {
    const { hero, ev } = blastRounds(createCharacter(makeBuild()), 2);
    expect(hero.resources['charge:evasion']).toBeUndefined();
    expect(logs(ev).some((t) => t.includes('Ring of Evasion'))).toBe(false);
  });
  it('keeps its charges between fights and regains 1d3 on a long rest', () => {
    const { hero } = blastRounds(wearing('ring_of_evasion'), 6);
    const after = syncFromCreature(wearing('ring_of_evasion'), hero);
    expect(after.resources['charge:evasion']?.current).toBe(0);
    const seen = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) seen.add(longRest(after, new Rng(seed)).resources['charge:evasion']?.current as number);
    expect([...seen].sort()).toEqual([1, 2, 3]);
  });
});

describe('Ring of Regeneration (1d6 hit points per fight won)', () => {
  it('heals 1d6 after a fight, never past the maximum, never below 1 HP', () => {
    const pc = { ...wearing('ring_of_regeneration'), hp: 5 };
    const seen = new Set<number>();
    for (let seed = 1; seed <= 60; seed++) {
      const r = applyFightRegen(pc, new Rng(seed));
      seen.add(r.healed);
      expect(r.healed).toBeGreaterThanOrEqual(1);
      expect(r.healed).toBeLessThanOrEqual(6);
      expect(r.pc.hp).toBe(5 + r.healed);
    }
    expect(seen.size).toBeGreaterThan(3);
    expect(applyFightRegen({ ...pc, hp: pc.maxHp - 1 }, new Rng(1)).pc.hp).toBe(pc.maxHp);
    expect(applyFightRegen({ ...pc, hp: 0 }, new Rng(1)).healed).toBe(0);
    expect(applyFightRegen({ ...pc, attuned: [] }, new Rng(1)).healed).toBe(0);
  });
});

describe('Ring of Shooting Stars', () => {
  it('grants Faerie Fire, Shooting Stars and Ball Lightning with charges back on a long rest', () => {
    const c = toCreature(wearing('ring_of_shooting_stars'), { x: 2, y: 2 });
    for (const [spell, n] of [['faerie_fire', 2], ['shooting_stars', 3], ['ball_lightning', 1]] as const)
      expect(c.resources[`charge:ring_of_shooting_stars:${spell}`], spell).toMatchObject({ current: n, max: n, refresh: 'longRest' });
    expect(c.actions.filter((a) => a.id.startsWith('itemspell_ring_of_shooting_stars_'))).toHaveLength(3);
  });
  it('Ball Lightning and Shooting Stars hurt the foe', () => {
    for (const spell of ['ball_lightning', 'shooting_stars']) {
      const hero = toCreature(wearing('ring_of_shooting_stars'), { x: 3, y: 3 });
      const foe = instantiateMonster(mon({ id: 'f', name: 'f', hp: 900, ac: 10, abilities: { str: 1, dex: 1, con: 10, int: 10, wis: 10, cha: 10 } }), 'f', { x: 6, y: 3 });
      const combat = createCombat([hero, foe], createOpenRoomNav(12, 8), new Rng(5), {});
      combat.begin();
      for (let i = 0; i < 10 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
      combat.execute({ type: 'action', actionId: `itemspell_ring_of_shooting_stars_${spell}`, point: { x: 6, y: 3 } });
      expect(foe.hp, spell).toBeLessThan(900);
    }
  });
});

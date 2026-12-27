import { describe, expect, it } from 'vitest';
import type { Creature, GameEvent, PlayerCharacter } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { createCharacter, shopPrice, buyItem, toCreature, perksOf } from './character';
import { createCombat } from './combat';
import { instantiateMonster } from './monster';
import { discountedPrice, haggleDiscount, intimidationDc, lockBonus } from './perks';
import { ScriptedRng, makeBuild } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';
import { requireItem } from './items';

describe('lock bonus (Int)', () => {
  it('adds 10% time per point and one attempt per 2 points; nothing for a negative modifier', () => {
    expect(lockBonus(3)).toEqual({ intMod: 3, timeMult: 1.3, extraAttempts: 1 });
    expect(lockBonus(4).extraAttempts).toBe(2);
    expect(lockBonus(1).extraAttempts).toBe(0);
    expect(lockBonus(0).timeMult).toBe(1);
    expect(lockBonus(-2)).toEqual({ intMod: -2, timeMult: 1, extraAttempts: 0 });
  });
});

describe('Haggling (Cha)', () => {
  it('is 3% per point of Cha modifier plus proficiency when trained, capped at 35%, minimum 0', () => {
    expect(haggleDiscount(2, 2, false)).toBeCloseTo(0.06);
    expect(haggleDiscount(2, 2, true)).toBeCloseTo(0.12);
    expect(haggleDiscount(-1, 2, false)).toBe(0);
    expect(haggleDiscount(-2, 2, true)).toBe(0);
    expect(haggleDiscount(5, 6, true)).toBe(0.33);
    expect(haggleDiscount(7, 6, true)).toBe(0.35);
  });

  it('rounds prices to whole gold and leaves undiscounted prices alone', () => {
    expect(discountedPrice(50, 0.12)).toBe(44);
    expect(discountedPrice(50, 0)).toBe(50);
    expect(discountedPrice(1, 0.25)).toBe(1);
  });

  function hero(skills: string[], cha: number): PlayerCharacter {
    // Built validly, then edited: the sage background trains no Charisma skill, so `skills` alone decides.
    const pc = createCharacter(makeBuild());
    pc.build = { ...pc.build, backgroundId: 'sage', skills: skills as never, baseAbilities: { ...pc.build.baseAbilities, cha } };
    return pc;
  }

  it('counts one proficiency, never stacked, and the shop and buyItem agree', () => {
    const one = perksOf(hero(['persuasion'], 14)).haggle;
    const all = perksOf(hero(['persuasion', 'deception', 'intimidation'], 14)).haggle;
    expect(all.percent).toBe(one.percent);
    expect(one.trained).toBe(true);
    const none = perksOf(hero(['perception', 'survival'], 14)).haggle;
    expect(none.percent).toBeLessThan(one.percent);
    const pc = { ...hero(['persuasion'], 14), gold: 1000 };
    const item = requireItem('longsword');
    const price = shopPrice(pc, item);
    expect(price).toBe(discountedPrice(item.cost, one.discount));
    expect(price).toBeLessThan(item.cost);
    expect(buyItem(pc, 'longsword').gold).toBe(1000 - price);
  });
});

describe('Intimidation (Cha)', () => {
  it('is DC 8 + Cha modifier, plus proficiency only when trained in Intimidation', () => {
    expect(intimidationDc(3, 2, false)).toBe(11);
    expect(intimidationDc(3, 2, true)).toBe(13);
    expect(intimidationDc(-1, 3, true)).toBe(10);
  });

  const nav = createOpenRoomNav(16, 9);
  const def = (id: string) => MONSTERS.find((m) => m.id === id)!;
  const logs = (ev: GameEvent[]): string[] => ev.filter((e): e is Extract<GameEvent, { type: 'log' }> => e.type === 'log').map((e) => e.text);
  const added = (ev: GameEvent[]): string[] => ev.filter((e): e is Extract<GameEvent, { type: 'conditionAdded' }> => e.type === 'conditionAdded' && e.condition === 'frightened').map((e) => e.creatureId);

  /** The hero kills `victim` (1 HP) on its first turn; the others stand back. */
  function kill(victimId: string, ids: string[], dc: number | undefined, tweak: (m: Creature) => void = () => undefined): { ev: GameEvent[]; mons: Creature[] } {
    const h = toCreature(createCharacter(makeBuild()), { x: 4, y: 4 });
    h.maxHp = h.hp = 300;
    const mons = ids.map((id, i) => {
      const m = instantiateMonster(def(id.split('#')[0]!), id, id === victimId ? { x: 5, y: 4 } : { x: 9 + (i % 3), y: 2 + i });
      m.ac = 1;
      tweak(m);
      return m;
    });
    const victim = mons.find((m) => m.id === victimId)!;
    victim.hp = 1;
    const rng = new ScriptedRng(1);
    rng.queue = [20, ...mons.map(() => 1), 15];
    const combat = createCombat([h, ...mons], nav, rng, dc === undefined ? {} : { intimidationDc: dc });
    combat.begin();
    const atk = combat.availableActions().find((a) => a.id.startsWith('atk_'))!;
    const ev = combat.execute({ type: 'action', actionId: atk.id, targetId: victimId });
    expect(victim.dead).toBe(true);
    return { ev, mons };
  }

  it('frightens the followers of a fallen leader that fail the save, until the end of their next turn', () => {
    const { ev, mons } = kill('bugbear_warrior', ['bugbear_warrior', 'goblin_warrior#1', 'goblin_minion#2'], 99);
    expect(added(ev).sort()).toEqual(['goblin_minion#2', 'goblin_warrior#1']);
    expect(logs(ev).filter((t) => t.includes('presence shakes'))).toEqual(["Tester's presence shakes the bugbear warriors: 2 frightened."]);
    expect(ev.filter((e) => e.type === 'saveRoll').every((e) => (e as { dc: number }).dc === 99)).toBe(true);
    const f = mons[1]!.conditions.find((c) => c.condition === 'frightened')!;
    expect(f.rounds).toBe(1);
    expect(f.sourceId).toBe(mons[1]!.id);
  });

  it('frightens nobody that makes the save', () => {
    const { ev } = kill('bugbear_warrior', ['bugbear_warrior', 'goblin_warrior#1'], -99);
    expect(added(ev)).toEqual([]);
  });

  it('does nothing without a DC, and only the highest-XP monster is the leader', () => {
    expect(added(kill('bugbear_warrior', ['bugbear_warrior', 'goblin_warrior#1'], undefined).ev)).toEqual([]);
    expect(added(kill('goblin_warrior#1', ['bugbear_warrior', 'goblin_warrior#1', 'goblin_minion#2'], 99).ev)).toEqual([]);
  });

  it('never triggers in a boss fight', () => {
    expect(added(kill('bugbear_warrior', ['goblin_boss', 'bugbear_warrior', 'goblin_warrior#1'], 99).ev)).toEqual([]);
    const marked = kill('bugbear_warrior', ['bugbear_warrior', 'goblin_warrior#1'], 99, (m) => {
      if (m.id === 'goblin_warrior#1') m.resources['_boss'] = { name: 'boss', current: 1, max: 1, refresh: 'longRest' };
    });
    expect(added(marked.ev)).toEqual([]);
  });

  it('spares the mindless and creatures immune to Frightened', () => {
    const { ev } = kill('bugbear_warrior', ['bugbear_warrior', 'wolf#1', 'goblin_warrior#2', 'goblin_minion#3'], 99, (m) => {
      if (m.id === 'goblin_warrior#2') m.conditionImmunities.push('frightened');
    });
    expect(added(ev)).toEqual(['goblin_minion#3']);
  });

  it('happens once per fight', () => {
    const { ev } = kill('bugbear_warrior', ['bugbear_warrior', 'goblin_warrior#1'], 99);
    expect(logs(ev).filter((t) => t.includes('presence shakes'))).toHaveLength(1);
  });
});

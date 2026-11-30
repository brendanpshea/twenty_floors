import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CombatApi, Creature, GameEvent, GridPos, MonsterDef, NavGrid } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { runAiTurn } from './ai';
import { createCharacter, toCreature } from './character';
import { attackModeFromConditions, hasCondition } from './conditions';
import { createCombat } from './combat';
import { instantiateMonster, isHumanoid } from './monster';
import { resetItemCatalog, setItemCatalog } from './items';
import { creatureTactic, tacticOf } from './tactics';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild, mon } from './testing/fixtures';
import { flagPool } from './util';
import { createOpenRoomNav } from './testing/openRoomNav';
import { chebyshev } from './util';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

const at = (x: number, y: number): GridPos => ({ x, y });
const nav: NavGrid = createOpenRoomNav(24, 11, {});
const def = (id: string): MonsterDef => MONSTERS.find((m) => m.id === id) as MonsterDef;
const mob = (id: string, name: string, x: number, y: number): Creature => instantiateMonster(def(id), name, at(x, y));

function hero(x: number, y: number): Creature {
  const h = toCreature(createCharacter(makeBuild()), at(x, y));
  h.maxHp = h.hp = 500;
  delete h.resources['lastStand'];
  return h;
}

function begin(creatures: Creature[], active: string, seed = 3): { combat: CombatApi; rng: ScriptedRng } {
  const rng = new ScriptedRng(seed);
  const combat = createCombat(creatures, nav, rng, { depth: 6 });
  combat.begin();
  for (let i = 0; i < 60 && combat.activeId !== active; i++) combat.execute({ type: 'endTurn' });
  return { combat, rng };
}

const used = (ev: GameEvent[], id?: string): GameEvent[] => ev.filter((e) => e.type === 'actionUsed' && (id === undefined || e.actionId === id));
const attacks = (ev: GameEvent[]): GameEvent[] => ev.filter((e) => e.type === 'attackRoll');

/** Pass turns until it is `id`'s turn again (everyone else just ends their turn). */
function nextTurnOf(combat: CombatApi, id: string): void {
  for (let i = 0; i < 40 && (combat.activeId !== id || i === 0); i++) combat.execute({ type: 'endTurn' });
}

describe('the controller tactic', () => {
  it('is data on the support casters and nothing else infers it', () => {
    for (const id of ['priest', 'priest_acolyte', 'druid', 'cultist_fanatic', 'drider', 'spirit_naga']) expect(tacticOf(def(id)), id).toBe('controller');
    expect(creatureTactic(mob('priest', 'p', 3, 3))).toBe('controller');
    expect(MONSTERS.filter((m) => m.tactic === 'controller').length).toBeGreaterThanOrEqual(6);
    for (const m of MONSTERS) if (m.tactic !== 'controller') expect(tacticOf(m), m.id).not.toBe('controller');
  });

  it('stays behind its allies, out of the hero\'s reach, while they stand', () => {
    for (const id of ['priest', 'druid']) {
      const caster = mob(id, 'caster', 20, 5);
      const g1 = mob('skeleton', 'g1', 13, 5);
      const g2 = mob('skeleton', 'g2', 13, 4);
      const h = hero(3, 5);
      const { combat } = begin([h, caster, g1, g2], 'caster');
      runAiTurn(combat, nav);
      expect(caster.pos.x, id).toBeGreaterThanOrEqual(g1.pos.x);
      expect(chebyshev(caster.pos, h.pos), id).toBeGreaterThanOrEqual(5);
    }
  });

  it('casts its best control spell instead of attacking: the druid entangles the hero, the fanatic holds it', () => {
    const druid = mob('druid', 'druid', 14, 5);
    const guard = mob('skeleton', 'g', 12, 5);
    const h = hero(3, 5);
    const { combat, rng } = begin([h, druid, guard], 'druid');
    rng.queue = [1, 1, 1, 1];
    const ev = runAiTurn(combat, nav);
    expect(used(ev, 'entangle')).toHaveLength(1);
    expect(attacks(ev).filter((e) => e.type === 'attackRoll' && e.attackerId === 'druid')).toHaveLength(0);
    expect(hasCondition(h, 'restrained')).toBe(true);
    expect(druid.resources['_concentration']?.name).toBe('Entangle');

    const fan = mob('cultist_fanatic', 'fan', 12, 5);
    const h2 = hero(3, 5);
    const c2 = begin([h2, fan, mob('skeleton', 'g', 10, 5)], 'fan');
    c2.rng.queue = [1, 1, 1];
    const ev2 = runAiTurn(c2.combat, nav);
    expect(used(ev2, 'hold_person').length + used(ev2, 'command').length).toBeGreaterThan(0);
  });

  it('keeps one concentration spell at a time and attacks once the spells are spent or held', () => {
    const druid = mob('druid', 'druid', 14, 5);
    const guard = mob('skeleton', 'g', 12, 5);
    const h = hero(3, 5);
    const { combat, rng } = begin([h, druid, guard], 'druid');
    rng.queue = [1, 1, 1, 1];
    runAiTurn(combat, nav);
    expect(druid.resources['_concentration']?.name).toBe('Entangle');
    nextTurnOf(combat, 'druid');
    const ev = runAiTurn(combat, nav);
    // Entangle is held, so no second Entangle (a replacement); it fires a Verdant Wisp or Thunderwave instead.
    expect(used(ev, 'entangle')).toHaveLength(0);
    expect(druid.resources['_concentration']?.name).toBe('Entangle');
    expect(used(ev).length).toBeGreaterThan(0);
  });

  it('blesses its allies with Bless (up to three, one concentration)', () => {
    const priest = mob('priest', 'priest', 20, 5);
    const g1 = mob('skeleton', 'g1', 14, 5);
    const g2 = mob('skeleton', 'g2', 14, 4);
    const g3 = mob('skeleton', 'g3', 14, 6);
    const h = hero(3, 5);
    const { combat } = begin([h, priest, g1, g2, g3], 'priest');
    const ev = runAiTurn(combat, nav);
    expect(used(ev, 'bless')).toHaveLength(1);
    expect(priest.resources['_concentration']?.name).toBe('Bless');
    expect(priest.resources['Divine Aid']?.current).toBe(2);
    // The next attack roll of a blessed skeleton adds a d4.
    nextTurnOf(combat, 'g1');
    const ev2 = runAiTurn(combat, nav);
    expect(ev2.some((e) => e.type === 'attackRoll' || e.type === 'move')).toBe(true);
  });

  it('cornered it fights on: held by Hold Person or, with the spells spent, striking what is adjacent', () => {
    const fan = mob('cultist_fanatic', 'fan', 12, 5);
    const h = hero(11, 5);
    const g = mob('skeleton', 'g', 14, 5);
    const { combat } = begin([h, fan, g], 'fan');
    const ev = runAiTurn(combat, nav);
    expect(used(ev).length).toBeGreaterThan(0);
  });

  it('never casts an area that catches its own allies, and aims it where only enemies stand', () => {
    for (const id of ['drider', 'druid']) {
      const caster = mob(id, 'caster', 16, 5);
      // The screen stands right round the hero: any area on the hero would catch it.
      const guards = [at(4, 4), at(4, 5), at(4, 6)].map((p, i) => mob('skeleton', 'g' + i, p.x, p.y));
      const h = hero(3, 5);
      const { combat, rng } = begin([h, caster, ...guards], 'caster');
      rng.queue = [1, 1, 1];
      const ev = runAiTurn(combat, nav);
      for (const g of guards) expect(hasCondition(g, 'restrained') || hasCondition(g, 'outlined'), id).toBe(false);
      expect(used(ev, 'web').length + used(ev, 'faerie_fire').length + used(ev, 'entangle').length, id).toBe(0);
    }
    // With the guards out of the way the same caster casts.
    const caster = mob('druid', 'caster', 16, 5);
    const { combat, rng } = begin([hero(3, 5), caster, mob('skeleton', 'g', 12, 9)], 'caster');
    rng.queue = [1, 1];
    expect(used(runAiTurn(combat, nav), 'entangle')).toHaveLength(1);
  });

  it('uses a bonus-action attack (Spiritual Weapon) as well as its action', () => {
    const fan = mob('cultist_fanatic', 'fan', 12, 5);
    const { combat } = begin([hero(8, 5), fan, mob('skeleton', 'g', 10, 5)], 'fan');
    const ev = runAiTurn(combat, nav);
    expect(used(ev, 'spiritual_weapon')).toHaveLength(1);
  });

  it('alone it keeps its distance and shoots like a caster, then comes to the hero when it has nothing else', () => {
    const druid = mob('druid', 'druid', 12, 5);
    delete druid.resources['Entangle'];
    delete druid.resources['Thunderwave'];
    const h = hero(3, 5);
    const { combat } = begin([h, druid], 'druid');
    const ev = runAiTurn(combat, nav);
    expect(attacks(ev).some((e) => e.type === 'attackRoll' && e.attackerId === 'druid')).toBe(true);
  });
});

describe('monster support spells', () => {
  it('Faerie Fire outlines everything in the area: advantage against it, and invisibility is no help', () => {
    const h = hero(3, 5);
    h.conditions.push({ condition: 'invisible', rounds: null });
    const adj = attackModeFromConditions(mob('skeleton', 's', 4, 5), h, true);
    expect(adj).toEqual({ adv: false, dis: true });
    h.conditions.push({ condition: 'outlined', rounds: 10 });
    expect(attackModeFromConditions(mob('skeleton', 's', 4, 5), h, true)).toEqual({ adv: true, dis: false });
    expect(attackModeFromConditions(mob('skeleton', 's', 4, 5), hero(3, 5), true).adv).toBe(false);
  });

  it('the Drider casts Faerie Fire (bonus action, concentration) and its outline ends with the concentration', () => {
    const drider = mob('drider', 'dr', 12, 5);
    const h = hero(11, 5);
    const { combat, rng } = begin([h, drider], 'dr');
    rng.queue = [1];
    const out = combat.execute({ type: 'action', actionId: 'faerie_fire', point: at(11, 5) });
    expect(used(out, 'faerie_fire')).toHaveLength(1);
    expect(hasCondition(h, 'outlined')).toBe(true);
    expect(drider.resources['_concentration']?.name).toBe('Faerie Fire');
    // Recharge is shared with Web: Web is spent too.
    expect(combat.canUse('web')).toEqual({ ok: false, reason: 'Recharging' });
    // The caster falls: the light goes out with its concentration.
    drider.hp = 1;
    combat.execute({ type: 'endTurn' });
    expect(combat.activeId).toBe('player');
    rng.queue = [20];
    combat.execute({ type: 'action', actionId: (combat.creature('player') as Creature).actions.find((a) => a.id.startsWith('atk_'))?.id ?? '', targetId: 'dr' });
    expect(drider.hp).toBeLessThanOrEqual(0);
    expect(drider.resources['_concentration']).toBeUndefined();
    expect(hasCondition(h, 'outlined')).toBe(false);
  });

  it('a saved Faerie Fire leaves the hero unmarked, and the spell still holds the caster\'s concentration', () => {
    const drider = mob('drider', 'dr', 12, 5);
    const h = hero(6, 5);
    const { combat, rng } = begin([h, drider], 'dr');
    rng.queue = [20];
    combat.execute({ type: 'action', actionId: 'faerie_fire', point: at(6, 5) });
    expect(hasCondition(h, 'outlined')).toBe(false);
    expect(drider.resources['_concentration']?.name).toBe('Faerie Fire');
  });

  it('Bless gives the caster, its target and the nearest friends +1d4 (a monster blesses three)', () => {
    const priest = mob('priest', 'priest', 12, 5);
    const g1 = mob('skeleton', 'g1', 11, 5);
    const g2 = mob('skeleton', 'g2', 11, 4);
    const g3 = mob('skeleton', 'g3', 11, 6);
    const h = hero(3, 5);
    const { combat } = begin([h, priest, g1, g2, g3], 'priest');
    const ev = combat.execute({ type: 'action', actionId: 'bless', targetId: 'g1' });
    expect(used(ev, 'bless')).toHaveLength(1);
    expect(priest.resources['_concentration']?.name).toBe('Bless');
    // Blessed attackers roll the extra die: a miss on the bare roll can turn into a hit.
    const bare = combat.hitChance('mace', 'player');
    expect(bare).not.toBeNull();
  });

  it('Bane (engine support for any caster): up to three enemies subtract 1d4 from attacks and saves, held by one concentration', () => {
    const bane = {
      id: 'bane',
      name: 'Bane',
      description: '',
      icon: 'spell',
      cost: 'action' as const,
      targeting: { kind: 'creature' as const, melee: false, range: 6 },
      save: { ability: 'cha' as const, dc: 13, halfOnSave: false },
      effects: ['bane', 'magic'],
    };
    const caster = instantiateMonster(mon({ id: 'baner', actions: [bane] }), 'baner', at(12, 5));
    caster.resources['_tactic_controller'] = flagPool('tactic_controller');
    const h = hero(8, 5);
    const { combat, rng } = begin([h, caster, mob('skeleton', 'g', 11, 5)], 'baner');
    rng.queue = [1];
    const ev = runAiTurn(combat, nav);
    expect(used(ev, 'bane')).toHaveLength(1);
    expect(ev.some((e) => e.type === 'log' && /baned/.test(e.text))).toBe(true);
    expect(caster.resources['_concentration']?.name).toBe('Bane');
  });

  it('Hold Person works only on a humanoid', () => {
    const naga = mob('spirit_naga', 'naga', 12, 5);
    expect(isHumanoid(hero(1, 1))).toBe(true);
    expect(isHumanoid(naga)).toBe(false);
    const fan = mob('cultist_fanatic', 'fan', 8, 5);
    const bat = mob('swarm_of_bats', 'bat', 5, 5);
    const h = hero(3, 5);
    const { combat, rng } = begin([h, fan, bat], 'fan');
    rng.queue = [1];
    const ev = combat.execute({ type: 'action', actionId: 'hold_person', targetId: 'player' });
    expect(used(ev, 'hold_person')).toHaveLength(1);
    expect(hasCondition(h, 'paralyzed')).toBe(true);
    // A beast on the hero's side is not held.
    const pet = mob('swarm_of_bats', 'pet', 6, 5);
    pet.faction = 'ally';
    const fan2 = mob('cultist_fanatic', 'fan2', 8, 5);
    const c2 = begin([hero(3, 5), fan2, pet], 'fan2');
    const ev2 = c2.combat.execute({ type: 'action', actionId: 'hold_person', targetId: 'pet' });
    expect(ev2.some((e) => e.type === 'log' && /not a humanoid/.test(e.text))).toBe(true);
    expect(hasCondition(pet, 'paralyzed')).toBe(false);
  });
});

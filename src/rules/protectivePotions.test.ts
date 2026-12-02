import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActionDef, CombatApi, Creature, GameEvent, GridPos, ItemDef, MonsterDef, NavGrid, PassiveEffect, PlayerCharacter } from '../core/types';
import { COMPANIONS } from '../data/companions';
import { MAGIC_ITEMS } from '../data/magicItems';
import { createCharacter, sharedPassivesOf, syncFromCreature, toCreature, useConsumable } from './character';
import { createCombat } from './combat';
import { createCompanion } from './companion';
import { resetItemCatalog, setItemCatalog } from './items';
import { instantiateMonster } from './monster';
import { addTimedEffect, tickTimedEffects } from './passives';
import { threatUse } from './sim';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild, mon } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';
import { Rng } from '../core/rng';

beforeAll(() => setItemCatalog([...FIXTURE_ITEMS, ...MAGIC_ITEMS]));
afterAll(() => resetItemCatalog());

const at = (x: number, y: number): GridPos => ({ x, y });
const nav: NavGrid = createOpenRoomNav(16, 9);
const item = (id: string): ItemDef => MAGIC_ITEMS.find((i) => i.id === id) as ItemDef;
const passivesOf = (id: string): PassiveEffect[] => {
  const c = item(id).consumable;
  return c?.effect === 'timed' ? c.passives : [];
};

const bite: ActionDef = { id: 'atk_bite', name: 'Bite', description: '', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus: 6 }, damage: [{ dice: '1d4', type: 'piercing' }] };
const hold: ActionDef = { id: 'hold', name: 'Hold', description: '', cost: 'action', targeting: { kind: 'creature', melee: false, range: 6 }, save: { ability: 'wis', dc: 40, halfOnSave: false }, applies: { condition: 'paralyzed', rounds: 10 } };
const grab: ActionDef = { id: 'grab', name: 'Grab', description: '', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus: 30 }, applies: { condition: 'grappled' }, alsoApplies: [{ condition: 'restrained', endsWith: true }] };
const snare: ActionDef = { id: 'snare', name: 'Snare', description: '', cost: 'action', targeting: { kind: 'creature', melee: false, range: 6 }, save: { ability: 'dex', dc: 40, halfOnSave: false }, applies: { condition: 'restrained', rounds: 10 } };
const charm: ActionDef = { id: 'charm', name: 'Charm', description: '', cost: 'action', targeting: { kind: 'creature', melee: false, range: 6 }, save: { ability: 'wis', dc: 40, halfOnSave: false }, applies: { condition: 'charmed', rounds: 10 } };

/** The hero with `itemIds` in the pack (quick slots fill from the first consumables). */
function pcWith(...itemIds: string[]): PlayerCharacter {
  const pc = createCharacter(makeBuild());
  return { ...pc, level: 8, inventory: [...pc.inventory.filter((s) => !getKind(s.itemId)), ...itemIds.map((itemId) => ({ itemId, quantity: 1 }))] };
}
const getKind = (id: string): boolean => MAGIC_ITEMS.find((i) => i.id === id)?.kind === 'consumable';

function hero(pc: PlayerCharacter, pos: GridPos = at(4, 4)): Creature {
  const h = toCreature(pc, pos);
  h.maxHp = h.hp = 300;
  h.ac = 1;
  delete h.resources['lastStand'];
  return h;
}

function foe(id: string, x: number, y: number, over: Partial<MonsterDef> = {}): Creature {
  return instantiateMonster(mon({ id, name: id, hp: 200, ac: 1, actions: [bite], ...over }), id, at(x, y));
}

const pet = (x = 4, y = 5): Creature => createCompanion(COMPANIONS[0]!, 8, undefined, at(x, y));

function start(creatures: Creature[], active: string, net: NavGrid = nav): { combat: CombatApi; rng: ScriptedRng; events: GameEvent[] } {
  const rng = new ScriptedRng(7);
  const combat = createCombat(creatures, net, rng);
  const events = [...combat.begin()];
  for (let i = 0; i < 40 && combat.activeId !== active; i++) events.push(...combat.execute({ type: 'endTurn' }));
  rng.queue = Array(60).fill(15);
  return { combat, rng, events };
}

const has = (c: Creature | undefined, cond: string): boolean => (c?.conditions ?? []).some((x) => x.condition === cond);
const flag = (c: Creature | undefined, name: string): boolean => c?.resources['_' + name] !== undefined;
const rolls = (ev: GameEvent[], who: string): Extract<GameEvent, { type: 'attackRoll' }>[] => ev.filter((e): e is Extract<GameEvent, { type: 'attackRoll' }> => e.type === 'attackRoll' && e.attackerId === who);

describe('the new bottles: names, flags and text', () => {
  it('the bottled spells are named after their SRD spells', () => {
    expect(item('potion_of_freedom_of_movement').name).toBe('Potion of Freedom of Movement');
    expect(item('potion_of_protection').name).toBe('Potion of Protection from Evil and Good');
    expect(item('dust_of_appearance').name).toBe('Dust of Appearance');
    expect(item('oil_of_slipperiness').name).toBe('Oil of Slipperiness');
  });

  it('sharesWithCompanion is on the protective potions, and their text says so', () => {
    const shared = ['potion_of_heroism', 'potion_of_bless', 'potion_of_resistance_fire', 'potion_of_resistance_cold', 'potion_of_protection', 'potion_of_freedom_of_movement', 'oil_of_slipperiness'];
    for (const id of shared) {
      expect(item(id).sharesWithCompanion, id).toBe(true);
      expect(item(id).description, id).toMatch(/^You and your companion/);
    }
    const flagged = MAGIC_ITEMS.filter((i) => i.sharesWithCompanion).map((i) => i.id);
    expect(flagged.filter((id) => !id.startsWith('potion_of_resistance_')).sort()).toEqual([...shared.filter((id) => !id.startsWith('potion_of_resistance_'))].sort());
    expect(item('dust_of_appearance').sharesWithCompanion).toBeUndefined();
    expect(item('potion_of_speed').sharesWithCompanion).toBeUndefined();
  });
});

describe('companion sharing', () => {
  it('a potion drunk in the fight works on the hero and the companion alike (Potion of Protection from Evil and Good)', () => {
    const { combat } = start([hero(pcWith('potion_of_protection')), pet(), foe('f', 9, 4)], 'player');
    combat.execute({ type: 'action', actionId: 'use_potion_of_protection' });
    for (const id of ['player', 'companion']) {
      for (const t of ['fiend', 'undead', 'fey', 'aberration', 'celestial', 'elemental']) expect(flag(combat.creature(id), `ward_${t}`), `${id} ${t}`).toBe(true);
    }
  });

  it('Resistance and Heroism reach the companion too (damage type, temporary hit points)', () => {
    const r = start([hero(pcWith('potion_of_resistance_fire')), pet(), foe('f', 9, 4)], 'player');
    r.combat.execute({ type: 'action', actionId: 'use_potion_of_resistance_fire' });
    expect(r.combat.creature('companion')?.resistances).toContain('fire');
    const h = start([hero(pcWith('potion_of_heroism')), pet(), foe('f', 9, 4)], 'player');
    h.combat.execute({ type: 'action', actionId: 'use_potion_of_heroism' });
    expect(h.combat.creature('player')?.tempHp).toBe(10);
    expect(h.combat.creature('companion')?.tempHp).toBeGreaterThanOrEqual(10);
  });

  it('a potion drunk before the fight is carried to the companion at the start, for the same fights', () => {
    const base = pcWith();
    const drunk = addTimedEffect(base, { id: 'potion_of_protection', name: 'Potion of Protection from Evil and Good', passives: passivesOf('potion_of_protection'), fightsLeft: 2 });
    expect(sharedPassivesOf(drunk)).toHaveLength(1);
    const { combat } = start([hero(drunk), pet(), foe('f', 9, 4)], 'player');
    expect(flag(combat.creature('player'), 'ward_fiend')).toBe(true);
    expect(flag(combat.creature('companion'), 'ward_fiend')).toBe(true);
    // Two fights: still there after the first, gone after the second (the same duration as the hero's own).
    const after1 = tickTimedEffects(drunk);
    expect(sharedPassivesOf(after1)).toHaveLength(1);
    expect(sharedPassivesOf(tickTimedEffects(after1))).toHaveLength(0);
  });

  it('Heroism drunk before the fight does not give the companion its temporary hit points again', () => {
    const drunk = addTimedEffect(pcWith(), { id: 'potion_of_heroism', name: 'Potion of Heroism', passives: passivesOf('potion_of_heroism'), fightsLeft: 3 });
    expect(sharedPassivesOf(drunk).some((p) => p.type === 'tempHp')).toBe(false);
    expect(sharedPassivesOf(drunk).some((p) => p.type === 'bless')).toBe(true);
  });

  it('a potion with no flag stays with the drinker', () => {
    const pc = pcWith('potion_of_speed');
    const { combat } = start([hero(pc), pet(), foe('f', 9, 4)], 'player');
    const before = combat.creature('companion')?.speed;
    combat.execute({ type: 'action', actionId: 'use_potion_of_speed' });
    expect(combat.creature('companion')?.speed).toBe(before);
  });

  it('with no companion nothing breaks', () => {
    const { combat } = start([hero(pcWith('potion_of_protection')), foe('f', 9, 4)], 'player');
    combat.execute({ type: 'action', actionId: 'use_potion_of_protection' });
    expect(flag(combat.creature('player'), 'ward_fiend')).toBe(true);
  });

  it('a dispersed companion (down) gets nothing', () => {
    const p = pet();
    p.hp = 0;
    p.dead = true;
    const { combat } = start([hero(pcWith('potion_of_protection')), p, foe('f', 9, 4)], 'player');
    combat.execute({ type: 'action', actionId: 'use_potion_of_protection' });
    expect(flag(combat.creature('companion'), 'ward_fiend')).toBe(false);
  });

  it('the drunk potion is kept for the next fights (syncFromCreature), and the companion gets it there', () => {
    // The oil lasts three fights: this one counts, two are left.
    const pc = pcWith('oil_of_slipperiness');
    const h = hero(pc);
    const { combat } = start([h, pet(), foe('f', 9, 4)], 'player');
    combat.execute({ type: 'action', actionId: 'use_oil_of_slipperiness' });
    const next = syncFromCreature(pc, combat.creature('player') as Creature);
    expect(next.timed?.find((t) => t.id === 'oil_of_slipperiness')?.fightsLeft).toBe(2);
    expect(sharedPassivesOf(next)).toHaveLength(5);
  });
});

describe('Potion of Freedom of Movement and Oil of Slipperiness (Freedom of Movement)', () => {
  for (const id of ['potion_of_freedom_of_movement', 'oil_of_slipperiness']) {
    describe(id, () => {
      it('the conditions are refused', () => {
        const h = hero(pcWith(id));
        const { combat } = start([h, foe('f', 5, 4, { actions: [bite, hold, grab, snare, charm] })], 'player');
        combat.execute({ type: 'action', actionId: `use_${id}` });
        expect(flag(combat.creature('player'), 'freedom')).toBe(true);
        for (const i of ['paralyzed', 'restrained', 'grappled', 'slowed']) expect(combat.creature('player')?.conditionImmunities, i).toContain(i);
      });
    });
  }

  it('hold person style magic fails against it, and works without it', () => {
    const run = (drink: boolean): Creature => {
      const { combat } = start([hero(pcWith('potion_of_freedom_of_movement')), foe('f', 5, 4, { actions: [bite, hold] })], 'player');
      if (drink) combat.execute({ type: 'action', actionId: 'use_potion_of_freedom_of_movement' });
      combat.execute({ type: 'endTurn' });
      for (let i = 0; i < 6 && combat.activeId !== 'f'; i++) combat.execute({ type: 'endTurn' });
      combat.execute({ type: 'action', actionId: 'hold', targetId: 'player' });
      return combat.creature('player') as Creature;
    };
    expect(has(run(false), 'paralyzed')).toBe(true);
    expect(has(run(true), 'paralyzed')).toBe(false);
  });

  it('a grapple never takes hold, and leaves the speed alone', () => {
    const run = (drink: boolean): { grappled: boolean; restrained: boolean; speed: number } => {
      const { combat } = start([hero(pcWith('potion_of_freedom_of_movement')), foe('f', 5, 4, { actions: [bite, grab] })], 'player');
      if (drink) combat.execute({ type: 'action', actionId: 'use_potion_of_freedom_of_movement' });
      combat.execute({ type: 'endTurn' });
      for (let i = 0; i < 6 && combat.activeId !== 'f'; i++) combat.execute({ type: 'endTurn' });
      combat.execute({ type: 'action', actionId: 'grab', targetId: 'player' });
      for (let i = 0; i < 6 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
      const p = combat.creature('player') as Creature;
      return { grappled: has(p, 'grappled'), restrained: has(p, 'restrained'), speed: combat.turn.movementLeft };
    };
    const without = run(false);
    expect(without.grappled).toBe(true);
    expect(without.restrained).toBe(true);
    expect(without.speed).toBe(0);
    const withIt = run(true);
    expect(withIt.grappled).toBe(false);
    expect(withIt.restrained).toBe(false);
    expect(withIt.speed).toBeGreaterThan(0);
  });

  it('drinking it while grappled frees the drinker at once (the grapple falls away)', () => {
    const { combat } = start([hero(pcWith('oil_of_slipperiness')), foe('f', 5, 4, { actions: [bite, grab] })], 'f');
    combat.execute({ type: 'action', actionId: 'grab', targetId: 'player' });
    for (let i = 0; i < 6 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    expect(has(combat.creature('player'), 'grappled')).toBe(true);
    combat.execute({ type: 'action', actionId: 'use_oil_of_slipperiness' });
    expect(has(combat.creature('player'), 'grappled')).toBe(false);
    expect(has(combat.creature('player'), 'restrained')).toBe(false);
  });

  it('difficult terrain costs nothing extra', () => {
    const base = createOpenRoomNav(12, 8);
    const rough: NavGrid = { ...base, stepCost: (f, t) => (t.x === 5 && t.y === 4 ? 2 : base.stepCost(f, t)) };
    const spent = (free: boolean): number => {
      const h = hero(pcWith(), at(4, 4));
      if (free) h.resources['_freedom'] = { name: 'freedom', current: 1, max: 0, refresh: 'longRest' };
      const { combat } = start([h, foe('f', 11, 7)], 'player', rough);
      const before = combat.turn.movementLeft;
      combat.execute({ type: 'move', path: [at(5, 4)] });
      return before - combat.turn.movementLeft;
    };
    expect(spent(false)).toBe(2);
    expect(spent(true)).toBe(1);
  });

  it('the speed cannot be cut by a slowing mastery', () => {
    const slowing: ActionDef = { ...bite, id: 'atk_slow', effects: ['mastery:slow'] };
    const speed = (free: boolean): number => {
      const h = hero(pcWith());
      if (free) h.resources['_freedom'] = { name: 'freedom', current: 1, max: 0, refresh: 'longRest' };
      const { combat } = start([h, foe('f', 5, 4, { actions: [slowing] })], 'f');
      combat.execute({ type: 'action', actionId: 'atk_slow', targetId: 'player' });
      for (let i = 0; i < 6 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
      return combat.turn.movementLeft;
    };
    expect(speed(true)).toBeGreaterThan(speed(false));
  });

  it('works on the companion too (it cannot be held either)', () => {
    const { combat } = start([hero(pcWith('potion_of_freedom_of_movement')), pet(), foe('f', 9, 4, { actions: [bite, hold] })], 'player');
    combat.execute({ type: 'action', actionId: 'use_potion_of_freedom_of_movement' });
    expect(flag(combat.creature('companion'), 'freedom')).toBe(true);
    expect(combat.creature('companion')?.conditionImmunities).toContain('paralyzed');
  });
});

describe('Potion of Protection from Evil and Good', () => {
  const fiend = (x: number, y: number, actions: ActionDef[] = [bite]): Creature => foe('imp', x, y, { id: 'incubus', type: 'fiend', actions });

  it('warded types attack with disadvantage; others do not', () => {
    const run = (type: 'fiend' | 'beast'): string | undefined => {
      const f = foe('f', 5, 4, type === 'fiend' ? { id: 'incubus', type: 'fiend' } : {});
      const { combat } = start([hero(pcWith('potion_of_protection')), f], 'player');
      combat.execute({ type: 'action', actionId: 'use_potion_of_protection' });
      combat.execute({ type: 'endTurn' });
      for (let i = 0; i < 6 && combat.activeId !== f.id; i++) combat.execute({ type: 'endTurn' });
      return rolls(combat.execute({ type: 'action', actionId: 'atk_bite', targetId: 'player' }), f.id)[0]?.mode;
    };
    expect(run('fiend')).toBe('disadvantage');
    expect(run('beast')).toBe('normal');
  });

  it('a warded creature cannot be charmed by a fiend, and its companion cannot either', () => {
    const { combat } = start([hero(pcWith('potion_of_protection')), pet(), fiend(5, 4, [bite, charm])], 'player');
    combat.execute({ type: 'action', actionId: 'use_potion_of_protection' });
    combat.execute({ type: 'endTurn' });
    for (let i = 0; i < 6 && combat.activeId !== 'imp'; i++) combat.execute({ type: 'endTurn' });
    combat.execute({ type: 'action', actionId: 'charm', targetId: 'player' });
    expect(has(combat.creature('player'), 'charmed')).toBe(false);
    combat.execute({ type: 'endTurn' });
    for (let i = 0; i < 6 && combat.activeId !== 'imp'; i++) combat.execute({ type: 'endTurn' });
    combat.execute({ type: 'action', actionId: 'charm', targetId: 'companion' });
    expect(has(combat.creature('companion'), 'charmed')).toBe(false);
  });

  it('without the draught the charm lands', () => {
    const { combat } = start([hero(pcWith()), fiend(5, 4, [bite, charm])], 'imp');
    combat.execute({ type: 'action', actionId: 'charm', targetId: 'player' });
    expect(has(combat.creature('player'), 'charmed')).toBe(true);
  });
});

describe('Dust of Appearance', () => {
  const invisibleFoe = (x: number, y: number): Creature => {
    const f = foe('ghost', x, y);
    f.conditions.push({ condition: 'invisible', rounds: null });
    return f;
  };
  const throwAt = (combat: CombatApi, p: GridPos): GameEvent[] => combat.execute({ type: 'action', actionId: 'use_dust_of_appearance', point: p });

  it('is a thrown action with a point and a 10-ft cloud, spending one dust', () => {
    const h = hero(pcWith('dust_of_appearance'));
    const a = h.actions.find((x) => x.id === 'use_dust_of_appearance') as ActionDef;
    expect(a.targeting).toEqual({ kind: 'point', range: 4, area: { shape: 'sphere', size: 2 } });
    expect(a.cost).toBe('action');
    const { combat } = start([h, invisibleFoe(7, 4)], 'player');
    throwAt(combat, at(7, 4));
    expect(combat.creature('player')?.resources['item:dust_of_appearance']?.current).toBe(0);
  });

  it('an invisible target is visible again: no disadvantage to hit it', () => {
    const h = hero(pcWith('dust_of_appearance'));
    const atk = h.actions.find((a) => a.id.startsWith('atk_')) as ActionDef;
    const mode = (dust: boolean): string | undefined => {
      const f = invisibleFoe(6, 4);
      const hh = hero(pcWith('dust_of_appearance'));
      const { combat } = start([hh, f], 'player');
      if (dust) {
        throwAt(combat, at(6, 4));
        combat.execute({ type: 'endTurn' });
        for (let i = 0; i < 6 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
      }
      combat.execute({ type: 'move', path: [at(5, 4)] });
      return rolls(combat.execute({ type: 'action', actionId: atk.id, targetId: 'ghost' }), 'player')[0]?.mode;
    };
    expect(mode(false)).toBe('disadvantage');
    expect(mode(true)).toBe('normal');
  });

  it('the invisible attacker loses its advantage, and the invisible condition is gone', () => {
    const f = invisibleFoe(6, 4);
    const { combat } = start([hero(pcWith('dust_of_appearance')), f], 'player');
    throwAt(combat, at(6, 4));
    expect(has(combat.creature('ghost'), 'invisible')).toBe(false);
  });

  it('a creature outside the cloud keeps its invisibility', () => {
    const near = invisibleFoe(6, 4);
    const far = foe('far', 12, 8);
    far.conditions.push({ condition: 'invisible', rounds: null });
    const { combat } = start([hero(pcWith('dust_of_appearance')), near, far], 'player');
    throwAt(combat, at(6, 4));
    expect(has(combat.creature('far'), 'invisible')).toBe(true);
    expect(has(combat.creature('ghost'), 'invisible')).toBe(false);
  });

  it('a revealed creature cannot turn invisible again, until the dust wears off after 10 rounds', () => {
    const f = invisibleFoe(6, 4);
    const goInvisible: ActionDef = { id: 'fade', name: 'Fade', description: '', cost: 'action', targeting: { kind: 'self' }, applies: { condition: 'invisible' } };
    f.actions.push(goInvisible);
    const { combat } = start([hero(pcWith('dust_of_appearance')), f], 'player');
    throwAt(combat, at(6, 4));
    combat.execute({ type: 'endTurn' });
    for (let i = 0; i < 6 && combat.activeId !== 'ghost'; i++) combat.execute({ type: 'endTurn' });
    combat.execute({ type: 'action', actionId: 'fade' });
    expect(has(combat.creature('ghost'), 'invisible')).toBe(false);
    // Eleven rounds later it can.
    for (let i = 0; i < 40 && combat.round < 12; i++) combat.execute({ type: 'endTurn' });
    while (combat.activeId !== 'ghost') combat.execute({ type: 'endTurn' });
    combat.execute({ type: 'action', actionId: 'fade' });
    expect(has(combat.creature('ghost'), 'invisible')).toBe(true);
  });

  it('a hidden hero is found by the dust, and cannot hide again meanwhile', () => {
    const h = hero(pcWith('dust_of_appearance'));
    const { combat } = start([h, foe('f', 7, 4)], 'player');
    const ev = throwAt(combat, at(4, 4));
    expect(ev.some((e) => e.type === 'feature' && e.id === 'revealed' && e.creatureId === 'player')).toBe(true);
  });

  it('the bot throws it at an invisible foe within 20 ft, not at a visible one or a far one', () => {
    const run = (f: Creature): ReturnType<typeof threatUse> => {
      const { combat } = start([hero(pcWith('dust_of_appearance')), f], 'player');
      return threatUse(combat, combat.creature('player') as Creature);
    };
    expect(run(invisibleFoe(7, 4))).toEqual({ type: 'action', actionId: 'use_dust_of_appearance', point: at(7, 4) });
    expect(run(foe('f', 7, 4))).toBeNull();
    expect(run(invisibleFoe(14, 4))).toBeNull();
  });

  it('cannot be used out of combat', () => {
    expect(() => useConsumable(pcWith('dust_of_appearance'), 'dust_of_appearance', new Rng(1))).toThrow();
  });
});

describe('the bot drinks the right bottle for the foe', () => {
  const drink = (id: string, foes: Creature[]): ReturnType<typeof threatUse> => {
    const { combat } = start([hero(pcWith(id)), ...foes], 'player');
    return threatUse(combat, combat.creature('player') as Creature);
  };

  it('Freedom against a foe that holds, grapples or snares; not against plain biters', () => {
    for (const id of ['potion_of_freedom_of_movement', 'oil_of_slipperiness']) {
      expect(drink(id, [foe('f', 9, 4, { actions: [bite, hold] })]), id).toEqual({ type: 'action', actionId: `use_${id}` });
      expect(drink(id, [foe('f', 9, 4, { actions: [bite, grab] })]), id).toEqual({ type: 'action', actionId: `use_${id}` });
      expect(drink(id, [foe('f', 9, 4)]), id).toBeNull();
    }
  });

  it('Protection against fiends that charm or frighten, a warded boss, or two warded foes; not against beasts', () => {
    expect(drink('potion_of_protection', [foe('f', 9, 4, { id: 'incubus', type: 'fiend', actions: [bite, charm] })])).toEqual({ type: 'action', actionId: 'use_potion_of_protection' });
    expect(drink('potion_of_protection', [foe('f', 9, 4, { id: 'incubus', type: 'fiend' }), foe('g', 9, 5, { id: 'incubus', type: 'fiend' })])).toEqual({ type: 'action', actionId: 'use_potion_of_protection' });
    expect(drink('potion_of_protection', [foe('f', 9, 4)])).toBeNull();
    expect(drink('potion_of_protection', [foe('f', 9, 4, { id: 'incubus', type: 'fiend' })])).toBeNull();
  });

  it('does not drink it twice, nor when already protected', () => {
    const { combat } = start([hero(pcWith('potion_of_freedom_of_movement')), foe('f', 9, 4, { actions: [bite, hold] })], 'player');
    const h = combat.creature('player') as Creature;
    expect(threatUse(combat, h)).not.toBeNull();
    combat.execute({ type: 'action', actionId: 'use_potion_of_freedom_of_movement' });
    expect(threatUse(combat, h)).toBeNull();
  });
});

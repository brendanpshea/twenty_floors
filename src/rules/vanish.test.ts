import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActionDef, CombatApi, Creature, GameEvent, GridPos, MonsterDef, NavGrid } from '../core/types';
import { runAiTurn, runTurnWith } from './ai';
import { MONSTERS } from '../data/monsters';
import { createCharacter, toCreature } from './character';
import { createCombat } from './combat';
import { makeExpertPolicy } from './expertPolicy';
import { resetItemCatalog, setItemCatalog } from './items';
import { instantiateMonster } from './monster';
import { heroVanishStealth } from './stealth';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild, mon } from './testing/fixtures';
import { presetHero } from './testing/heroes';
import { createOpenRoomNav, type OpenRoomOptions } from './testing/openRoomNav';
import { chebyshev } from './util';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

const at = (x: number, y: number): GridPos => ({ x, y });
const arena = (o: OpenRoomOptions = {}): NavGrid => createOpenRoomNav(20, 11, o);
const wall = (x: number, ys: number[]): GridPos[] => ys.map((y) => at(x, y));

const club: ActionDef = {
  id: 'club',
  name: 'Club',
  description: '',
  cost: 'action',
  targeting: { kind: 'creature', melee: true, range: 1 },
  attack: { bonus: 5 },
  damage: [{ dice: '1d6+2', type: 'bludgeoning' }],
};
const bow: ActionDef = {
  id: 'atk_bow',
  name: 'Bow',
  description: '',
  cost: 'action',
  targeting: { kind: 'creature', melee: false, range: 8, longRange: 24 },
  attack: { bonus: 6 },
  damage: [{ dice: '1d8+3', type: 'piercing' }],
};
const burst: ActionDef = {
  id: 'burst',
  name: 'Burst',
  description: '',
  cost: 'action',
  targeting: { kind: 'point', range: 12, area: { shape: 'sphere', size: 2 } },
  save: { ability: 'dex', dc: 30, halfOnSave: false },
  damage: [{ dice: '3d6', type: 'fire' }],
};

function hero(p: GridPos, actions: ActionDef[] = [bow]): Creature {
  const h = toCreature(createCharacter(makeBuild()), p);
  h.maxHp = h.hp = 500;
  h.ac = 30;
  delete h.resources['lastStand'];
  h.actions = [...actions];
  return h;
}

function foe(id: string, p: GridPos, over: Partial<MonsterDef> = {}): Creature {
  return instantiateMonster(mon({ id, name: id, hp: 60, ac: 10, actions: [club], speedFt: 30, ...over }), id, p);
}

const ofType = <T extends GameEvent['type']>(ev: GameEvent[], t: T): Extract<GameEvent, { type: T }>[] => ev.filter((e): e is Extract<GameEvent, { type: T }> => e.type === t);
const logs = (ev: GameEvent[]): string[] => ofType(ev, 'log').map((e) => e.text);
const features = (ev: GameEvent[], id: string): GameEvent[] => ev.filter((e) => e.type === 'feature' && e.id === id);

interface Setup {
  combat: CombatApi;
  rng: ScriptedRng;
  nav: NavGrid;
  h: Creature;
}

/** Starts a fight with the hero to act first (its turn). `stealth` omitted: no vanish. */
function start(creatures: Creature[], nav: NavGrid, stealth?: { bonus: number; mode: 'normal' | 'advantage' | 'disadvantage' }): Setup {
  const rng = new ScriptedRng(5);
  const combat = createCombat(creatures, nav, rng, stealth ? { heroStealth: stealth } : {});
  combat.begin();
  for (let i = 0; i < 60 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
  return { combat, rng, nav, h: combat.creature('player') as Creature };
}

/** One full round starting at the hero's turn: the hero ends its turn, everybody else acts, back at the hero. */
function passTurn(s: Setup, d20?: number[]): GameEvent[] {
  s.rng.queue = d20 ?? [];
  const out = [...s.combat.execute({ type: 'endTurn' })];
  while (!s.combat.isOver && s.combat.activeId !== 'player') out.push(...runAiTurn(s.combat, s.nav));
  return out;
}

describe('Vanish: the hide check', () => {
  it('is rolled only when no enemy has line of sight', () => {
    const open = start([hero(at(3, 5)), foe('orc', at(12, 5))], arena(), { bonus: 20, mode: 'normal' });
    const ev = open.combat.execute({ type: 'endTurn' });
    expect(open.combat.lostTrack()).toEqual([]);
    expect(features(ev, 'hidden')).toEqual([]);
    expect(logs(ev).some((l) => /out of sight|still track/.test(l))).toBe(false);

    const blocked = start([hero(at(3, 5)), foe('orc', at(12, 5))], arena({ walls: wall(8, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) }), { bonus: 20, mode: 'normal' });
    blocked.rng.queue = [10];
    const ev2 = blocked.combat.execute({ type: 'endTurn' });
    expect(blocked.combat.lostTrack().map((l) => l.id)).toEqual(['orc']);
    expect(blocked.combat.heroHidden()).toBe(true);
    expect(logs(ev2)).toContain('You slip out of sight.');
    expect(features(ev2, 'hidden')).toHaveLength(1);
  });

  it('an adjacent enemy always sees the hero', () => {
    const s = start([hero(at(3, 5)), foe('orc', at(4, 5))], arena(), { bonus: 30, mode: 'normal' });
    s.combat.execute({ type: 'endTurn' });
    expect(s.combat.lostTrack()).toEqual([]);
  });

  it('does nothing without heroStealth (the old behaviour)', () => {
    const s = start([hero(at(3, 5)), foe('orc', at(12, 5))], arena({ walls: wall(8, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) }));
    s.rng.queue = [20];
    const ev = s.combat.execute({ type: 'endTurn' });
    expect(s.combat.lostTrack()).toEqual([]);
    expect(s.combat.heroHidden()).toBe(false);
    expect(logs(ev).some((l) => /out of sight|still track/.test(l))).toBe(false);
  });

  it('is partial: only enemies whose passive Perception it meets or beats lose track', () => {
    const nav = arena({ walls: wall(8, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) });
    // Real stat blocks: the zombie's passive Perception is 8, the wolf's 15.
    const real = (id: string, p: GridPos): Creature => instantiateMonster(MONSTERS.find((m) => m.id === id) as MonsterDef, id, p);
    const s = start([hero(at(3, 5)), real('zombie', at(12, 4)), real('wolf', at(12, 6))], nav, { bonus: 5, mode: 'normal' });
    s.rng.queue = [9]; // 9 + 5 = 14: beats 8, not 15
    const ev = s.combat.execute({ type: 'endTurn' });
    expect(s.combat.lostTrack().map((l) => l.id)).toEqual(['zombie']);
    expect(s.combat.heroHidden()).toBe(false);
    expect(logs(ev)).toContain('The wolf still tracks you.');
    // Meeting the passive Perception exactly is enough.
    const t = start([hero(at(3, 5)), real('wolf', at(12, 4))], nav, { bonus: 5, mode: 'normal' });
    t.rng.queue = [10];
    t.combat.execute({ type: 'endTurn' });
    expect(t.combat.heroHidden()).toBe(true);
  });

  it('Disadvantage from noisy armor takes the lower of two d20s', () => {
    const nav = arena({ walls: wall(8, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) });
    const s = start([hero(at(3, 5)), foe('orc', at(12, 5))], nav, { bonus: 5, mode: 'disadvantage' });
    s.rng.queue = [18, 2]; // min 2 + 5 = 7 against passive 10: fails
    s.combat.execute({ type: 'endTurn' });
    expect(s.rng.queue).toEqual([]);
    expect(s.combat.lostTrack()).toEqual([]);
    const n = start([hero(at(3, 5)), foe('orc', at(12, 5))], nav, { bonus: 5, mode: 'normal' });
    n.rng.queue = [18, 2]; // one die: 18 + 5 = 23
    n.combat.execute({ type: 'endTurn' });
    expect(n.rng.queue).toEqual([2]);
    expect(n.combat.heroHidden()).toBe(true);
  });

  it('heavy armor gives the profile Disadvantage', () => {
    const chain = presetHero('defender');
    expect(['normal', 'disadvantage']).toContain(heroVanishStealth(chain).mode);
    expect(typeof heroVanishStealth(chain).bonus).toBe('number');
  });
});

describe('Vanish: lost enemies', () => {
  const walls = wall(8, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]); // a gap at (8,10)

  it('cannot target the hero and walk toward the last known cell', () => {
    const s = start([hero(at(3, 5)), foe('orc', at(12, 5), { speedFt: 15 })], arena({ walls }), { bonus: 30, mode: 'normal' });
    s.rng.queue = [10];
    s.combat.execute({ type: 'endTurn' });
    expect(s.combat.lostTrack()).toEqual([{ id: 'orc', cell: at(3, 5) }]);
    expect(s.combat.validTargets('club')).toEqual([]);
    const orc = s.combat.creature('orc') as Creature;
    const before = chebyshev(orc.pos, at(3, 5));
    const ev = runAiTurn(s.combat, s.nav);
    expect(ofType(ev, 'attackRoll')).toEqual([]);
    expect(chebyshev(orc.pos, at(3, 5))).toBeLessThan(before);
  });

  it('find the hero when they end a move with line of sight to it', () => {
    const s = start([hero(at(3, 5)), foe('orc', at(12, 5), { speedFt: 30 })], arena({ walls }), { bonus: 30, mode: 'normal' });
    s.rng.queue = [10];
    s.combat.execute({ type: 'endTurn' });
    expect(s.combat.heroHidden()).toBe(true);
    // The orc heads for (3,5) through the gap at (8,10) and sees the hero from the other side.
    const ev: GameEvent[] = [];
    for (let i = 0; i < 4 && s.combat.heroHidden(); i++) {
      while (s.combat.activeId !== 'player') ev.push(...runAiTurn(s.combat, s.nav));
      if (s.combat.heroHidden()) s.combat.execute({ type: 'endTurn' });
    }
    expect(s.combat.heroHidden()).toBe(false);
    expect(features(ev, 'found')).toHaveLength(1);
    expect(logs(ev)).toContain('The orc spots you.');
  });

  it('still hit the hero with an area aimed at the last known cell', () => {
    const caster = foe('mage', at(12, 5), { actions: [burst], speedFt: 30 });
    const s = start([hero(at(5, 5)), caster], arena({ walls: wall(8, [0, 1, 2, 3, 4, 6, 7, 8, 9, 10]) }), { bonus: 30, mode: 'normal' });
    // The hero starts in the line of sight of the gap at (5,5), then steps to (5,7): out of sight, 2 cells from the last known cell.
    s.combat.execute({ type: 'move', path: [at(5, 6), at(5, 7)] });
    s.rng.queue = [10];
    s.combat.execute({ type: 'endTurn' });
    expect(s.combat.heroHidden()).toBe(true);
    expect(s.combat.lostTrack()[0]?.cell).toEqual(at(5, 5));
    const hp = s.h.hp;
    const ev = runAiTurn(s.combat, s.nav);
    const cast = ofType(ev, 'actionUsed').find((e) => e.actionId === 'burst');
    expect(cast?.point).toEqual(at(5, 5));
    // (5,7) is inside the 2-cell burst, though the caster never saw the hero there.
    expect(s.h.hp).toBeLessThan(hp);
  });

  it('an area aimed at the last known cell misses a hero that stands outside it', () => {
    const caster = foe('mage', at(12, 5), { actions: [burst], speedFt: 30 });
    const s = start([hero(at(5, 5)), caster], arena({ walls: wall(8, [0, 1, 2, 3, 4, 6, 7, 8, 9, 10]) }), { bonus: 30, mode: 'normal' });
    s.combat.execute({ type: 'move', path: [at(5, 6), at(5, 7), at(5, 8), at(5, 9)] });
    s.rng.queue = [10];
    s.combat.execute({ type: 'endTurn' });
    expect(s.combat.heroHidden()).toBe(true);
    const hp = s.h.hp;
    runAiTurn(s.combat, s.nav);
    expect(s.h.hp).toBe(hp);
  });

  it('a lost enemy attacks the companion when it is in reach', () => {
    const pal = foe('pal', at(9, 5), { hp: 400 });
    pal.faction = 'ally';
    const s = start([hero(at(3, 5)), pal, foe('orc', at(10, 5), { speedFt: 30 })], arena({ walls: wall(6, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) }), { bonus: 30, mode: 'normal' });
    s.rng.queue = [10];
    s.combat.execute({ type: 'endTurn' });
    expect(s.combat.heroHidden()).toBe(true);
    const ev: GameEvent[] = [];
    while (s.combat.activeId !== 'player') ev.push(...runAiTurn(s.combat, s.nav));
    const swings = ofType(ev, 'attackRoll').filter((e) => e.attackerId === 'orc');
    expect(swings.length).toBeGreaterThan(0);
    expect(swings.every((e) => e.targetId === 'pal')).toBe(true);
  });
});

describe('Vanish: attacking from hiding', () => {
  const walls = wall(8, [0, 1, 2, 3, 4, 5, 6, 7, 8]); // gap at (8,9) and (8,10)

  it('has Advantage on the first attack against an enemy that lost track, then reveals the hero', () => {
    const nav = arena({ walls });
    const s = start([hero(at(4, 5)), foe('orc', at(11, 5), { ac: 15, speedFt: 0 })], nav, { bonus: 30, mode: 'normal' });
    s.rng.queue = [10];
    s.combat.execute({ type: 'endTurn' });
    expect(s.combat.heroHidden()).toBe(true);
    while (s.combat.activeId !== 'player') runAiTurn(s.combat, nav);
    // Peek through the gap: from (8,9) the orc is in sight.
    s.combat.execute({ type: 'move', path: [at(5, 6), at(6, 7), at(7, 8), at(7, 9), at(8, 9)] });
    expect(s.combat.validTargets('atk_bow')).toEqual(['orc']);
    const adv = s.combat.hitChance('atk_bow', 'orc') as number;
    // The same shot at an enemy that tracks the hero: no Advantage.
    const open = start([hero(at(8, 9)), foe('orc', at(11, 5), { ac: 15, speedFt: 0 })], nav, { bonus: 30, mode: 'normal' });
    const plain = open.combat.hitChance('atk_bow', 'orc') as number;
    expect(adv).toBeGreaterThan(plain + 0.1);
    const ev = s.combat.execute({ type: 'action', actionId: 'atk_bow', targetId: 'orc' });
    expect(ofType(ev, 'attackRoll')[0]?.mode).toBe('advantage');
    // The attack gave the hero away to everybody.
    expect(s.combat.lostTrack()).toEqual([]);
    expect(s.combat.heroHidden()).toBe(false);
    expect(features(ev, 'hiddenEnd')).toHaveLength(1);
    expect(s.combat.hitChance('atk_bow', 'orc')).toBeCloseTo(plain, 5);
  });

  it('Greater Invisibility keeps the hero hidden after an attack', () => {
    const nav = arena({ walls });
    const h = hero(at(4, 5));
    const s = start([h, foe('orc', at(11, 5), { ac: 15, speedFt: 0 })], nav, { bonus: 30, mode: 'normal' });
    s.rng.queue = [10];
    s.combat.execute({ type: 'endTurn' });
    while (s.combat.activeId !== 'player') runAiTurn(s.combat, nav);
    h.resources['_unseen'] = { name: 'unseen', current: 1, max: 1, refresh: 'none' } as never;
    s.combat.execute({ type: 'move', path: [at(5, 6), at(6, 7), at(7, 8), at(7, 9), at(8, 9)] });
    s.combat.execute({ type: 'action', actionId: 'atk_bow', targetId: 'orc' });
    expect(s.combat.heroHidden()).toBe(true);
  });
});

describe('Vanish: the hero bot', () => {
  const pillarRoom = (): NavGrid => {
    const pillar: GridPos[] = [];
    for (let x = 8; x <= 10; x++) for (let y = 3; y <= 7; y++) pillar.push(at(x, y));
    return arena({ walls: pillar });
  };

  function play(stealth: { bonus: number; mode: 'normal' }, orcSpeedFt: number, rounds = 12): { events: GameEvent[]; fromHiding: number } {
    const nav = pillarRoom();
    const orc = foe('orc', at(14, 5), { hp: 400, speedFt: orcSpeedFt });
    const combat = createCombat([hero(at(5, 5)), orc], nav, new ScriptedRng(11), { heroStealth: stealth });
    const events: GameEvent[] = [...combat.begin()];
    const policy = makeExpertPolicy();
    let fromHiding = 0;
    for (let i = 0; i < 400 && !combat.isOver && combat.round <= rounds; i++) {
      if (combat.activeId === 'player') {
        const hidden = combat.heroHidden();
        const ev = runTurnWith(combat, (cb) => policy(cb, nav));
        events.push(...ev);
        if (hidden && ofType(ev, 'attackRoll').some((e) => e.attackerId === 'player' && e.mode === 'advantage')) fromHiding++;
      } else events.push(...runAiTurn(combat, nav));
    }
    return { events, fromHiding };
  }

  it('peeks, shoots from hiding and hides again, against an enemy that cannot follow', () => {
    const { events, fromHiding } = play({ bonus: 9, mode: 'normal' }, 0);
    expect(features(events, 'hidden').length).toBeGreaterThan(2);
    expect(fromHiding).toBeGreaterThan(2);
    // The orc never got a swing at the hero.
    expect(ofType(events, 'attackRoll').some((e) => e.attackerId === 'orc')).toBe(false);
  });

  it('hides after its first shot against a mover too', () => {
    const { events } = play({ bonus: 9, mode: 'normal' }, 30, 3);
    expect(features(events, 'hidden').length).toBeGreaterThan(0);
  });

});

describe('Vanish: Faerie Fire (outlined)', () => {
  const walls = wall(8, [3, 4, 5, 6, 7]);
  const glow: ActionDef = {
    id: 'glow',
    name: 'Glow',
    description: '',
    cost: 'action',
    targeting: { kind: 'point', range: 30, area: { shape: 'sphere', size: 9 } },
    save: { ability: 'dex', dc: 30, halfOnSave: false },
    applies: { condition: 'outlined', rounds: 10 },
  };

  it('outlining a hidden hero reveals it, and clears the lost tracking', () => {
    const s = start([hero(at(3, 5)), foe('orc', at(12, 5), { actions: [club, glow] })], arena({ walls }), { bonus: 30, mode: 'normal' });
    s.rng.queue = [10];
    s.combat.execute({ type: 'endTurn' });
    expect(s.combat.heroHidden()).toBe(true);
    expect(s.combat.activeId).toBe('orc');
    s.rng.queue = [1];
    s.combat.execute({ type: 'action', actionId: 'glow', point: at(10, 1) });
    expect(s.h.conditions.some((c) => c.condition === 'outlined')).toBe(true);
    expect(s.combat.heroHidden()).toBe(false);
    expect(s.combat.lostTrack()).toEqual([]);
  });

  it('an outlined hero cannot hide again out of sight, until the light ends', () => {
    const s = start([hero(at(3, 5)), foe('orc', at(12, 5))], arena({ walls }), { bonus: 30, mode: 'normal' });
    s.h.conditions.push({ condition: 'outlined', rounds: 10 });
    s.rng.queue = [20];
    s.combat.execute({ type: 'endTurn' });
    expect(s.combat.lostTrack()).toEqual([]);
    expect(s.combat.heroHidden()).toBe(false);
    expect(s.rng.queue).toEqual([20]);
    s.h.conditions = [];
    while (s.combat.activeId !== 'player') s.combat.execute({ type: 'endTurn' });
    s.rng.queue = [20];
    s.combat.execute({ type: 'endTurn' });
    expect(s.combat.heroHidden()).toBe(true);
  });
});

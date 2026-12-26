import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Rng, floorSeed } from '../core/rng';
import type { Creature, GameEvent, GridPos, MonsterDef, NavGrid } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { createNavGrid, generateFloor } from '../gen';
import { buildEncounters } from './encounters';
import { applyLevelUp, createCharacter, suggestedLevelChoices, toCreature } from './character';
import { createCombat } from './combat';
import { resetItemCatalog, setItemCatalog } from './items';
import { OBJECTIVES, RING_ID, TOPPLE_ID, buildObjective, planObjectives, ritualRounds, type ObjectiveSpec } from './objectives';
import { instantiateMonster } from './monster';
import { runAiTurn, runTurnWith } from './ai';
import { expertPolicy } from './expertPolicy';
import { createOpenRoomNav } from './testing/openRoomNav';
import { FIXTURE_ITEMS, makeBuild } from './testing/fixtures';
import { makeCondition } from './conditions';
import type { CombatApi } from '../core/types';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

const def = (id: string): MonsterDef => MONSTERS.find((m) => m.id === id) as MonsterDef;

function hero(at: GridPos, level = 5): Creature {
  let pc = createCharacter(makeBuild());
  while (pc.level < level) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  const h = toCreature(pc, at);
  h.maxHp = h.hp = 400;
  delete h.resources['lastStand'];
  return h;
}

interface Arena {
  combat: CombatApi;
  nav: NavGrid;
  hero: Creature;
  events: GameEvent[];
}

/** Everyone but the hero plays their own turn; the hero ends its turn unless `heroTurn` has something to do. */
function play(a: Arena, until: (events: GameEvent[]) => boolean, heroTurn?: (a: Arena) => void, maxRounds = 14): void {
  for (let i = 0; i < 600 && !a.combat.isOver && a.combat.round <= maxRounds && !until(a.events); i++) {
    if (a.combat.activeId === 'player') {
      heroTurn?.(a);
      if (!a.combat.isOver && a.combat.activeId === 'player') a.events.push(...a.combat.execute({ type: 'endTurn' }));
    } else a.events.push(...runAiTurn(a.combat, a.nav));
  }
}

const has = (events: GameEvent[], fx: string): boolean => events.some((e) => e.type === 'objective' && e.fx === fx);
const roundOf = (events: GameEvent[], pred: (e: GameEvent) => boolean): number => {
  let round = 0;
  for (const e of events) {
    if (e.type === 'roundStart') round = e.round;
    if (pred(e)) return round;
  }
  return -1;
};

const RITUAL_AT = { x: 12, y: 6 };

function ritual(over: Partial<Extract<ObjectiveSpec, { kind: 'ritual' }>> = {}, seed = 3): Arena & { chanter: Creature; foe: Creature } {
  const nav = createOpenRoomNav(16, 12);
  const h = hero({ x: 2, y: 6 });
  const chanter = instantiateMonster(def('cultist'), 'chanter', RITUAL_AT);
  chanter.maxHp = chanter.hp = 300;
  chanter.abilities.con = 1;
  const foe = instantiateMonster(def('goblin_warrior'), 'foe', { x: 13, y: 8 });
  const spec: ObjectiveSpec = { kind: 'ritual', chanterId: 'chanter', focus: { ...RITUAL_AT }, rounds: 3, consequence: 'summon', theme: 'crypt', ...over } as ObjectiveSpec;
  const combat = createCombat([h, chanter, foe], nav, new Rng(seed), { depth: 5, objective: spec });
  const events: GameEvent[] = [...combat.begin()];
  return { combat, nav, hero: h, events, chanter, foe };
}

describe('ritual', () => {
  it('opens under way and completes after N rounds, then the fight carries on', () => {
    const a = ritual();
    expect(has(a.events, 'start')).toBe(true);
    expect(a.combat.objective?.chip).toBe('Ritual 0/3');
    play(a, (ev) => has(ev, 'done'));
    expect(has(a.events, 'done')).toBe(true);
    // Three full rounds of chanting, then the consequence at the top of the fourth.
    expect(roundOf(a.events, (e) => e.type === 'objective' && e.fx === 'done')).toBe(4);
    expect(a.events.some((e) => e.type === 'summon')).toBe(true);
    expect(a.combat.objective).toBeUndefined();
    expect(a.combat.isOver).toBe(false);
  });

  it('shows its progress on the chip and a telegraph before the last round', () => {
    const a = ritual({ rounds: 4 });
    const chips = new Set<string>();
    play(a, (ev) => {
      if (a.combat.objective) chips.add(a.combat.objective.chip);
      return has(ev, 'done');
    });
    expect([...chips]).toEqual(expect.arrayContaining(['Ritual 0/4', 'Ritual 1/4', 'Ritual 2/4', 'Ritual 3/4']));
    expect(has(a.events, 'primed')).toBe(true);
    expect(roundOf(a.events, (e) => e.type === 'objective' && e.fx === 'primed')).toBe(4);
    expect(roundOf(a.events, (e) => e.type === 'objective' && e.fx === 'done')).toBe(5);
  });

  it('a chanter chants on its own turn instead of acting', () => {
    const a = ritual();
    play(a, (ev) => has(ev, 'done'));
    const lines = a.events.filter((e) => e.type === 'log' && e.text.includes('chants.'));
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(a.events.some((e) => e.type === 'actionUsed' && e.creatureId === 'chanter')).toBe(false);
  });

  it('damage forces a Constitution save and a failed one breaks the chant, which starts again from nothing', () => {
    let broke = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const a = ritual({ rounds: 4 }, seed);
      a.hero.pos = { x: 11, y: 6 };
      let hits = 0;
      play(a, () => hits >= 1 && has(a.events, 'broken') && has(a.events, 'restart'), (ar) => {
        const atk = ar.hero.actions.find((x) => x.attack && ar.combat.validTargets(x.id).includes('chanter'));
        if (atk && hits < 1) {
          hits++;
          ar.events.push(...ar.combat.execute({ type: 'action', actionId: atk.id, targetId: 'chanter' }));
        }
      }, 6);
      if (has(a.events, 'broken')) {
        broke++;
        expect(has(a.events, 'restart')).toBe(true);
        expect(a.events.some((e) => e.type === 'log' && e.text.includes('chant is broken'))).toBe(true);
        expect(a.events.some((e) => e.type === 'log' && e.text.includes('starts the chant again'))).toBe(true);
      }
    }
    expect(broke).toBeGreaterThan(2);
  });

  it('incapacity stops the chant; it starts over once the chanter can act again', () => {
    const a = ritual();
    a.chanter.conditions.push(makeCondition('stunned', null));
    play(a, () => a.combat.round >= 2);
    expect(has(a.events, 'broken')).toBe(true);
    expect(a.combat.objective?.chip).toBe('Ritual 0/3');
    a.chanter.conditions = a.chanter.conditions.filter((x) => x.condition !== 'stunned');
    play(a, (ev) => has(ev, 'restart'));
    expect(has(a.events, 'restart')).toBe(true);
    expect(a.combat.objective?.chip).toBe('Ritual 0/3');
  });

  it('a grappled chanter cannot chant', () => {
    const a = ritual();
    a.chanter.conditions.push(makeCondition('grappled', null));
    play(a, () => a.combat.round >= 3);
    expect(has(a.events, 'broken')).toBe(true);
    expect(has(a.events, 'done')).toBe(false);
  });

  it('a chanter moved off its focus ends the ritual for good', () => {
    const a = ritual();
    a.chanter.pos = { x: 11, y: 6 };
    play(a, (ev) => has(ev, 'ended'));
    expect(has(a.events, 'ended')).toBe(true);
    expect(a.combat.objective).toBeUndefined();
    expect(a.events.some((e) => e.type === 'log' && e.text.includes('pulled from the circle'))).toBe(true);
  });

  it('killing the chanter ends it', () => {
    const a = ritual();
    a.chanter.maxHp = a.chanter.hp = 1;
    a.hero.pos = { x: 11, y: 6 };
    play(a, (ev) => has(ev, 'ended'), (ar) => {
      const atk = ar.hero.actions.find((x) => x.attack && ar.combat.validTargets(x.id).includes('chanter'));
      if (atk) ar.events.push(...ar.combat.execute({ type: 'action', actionId: atk.id, targetId: 'chanter' }));
    });
    expect(has(a.events, 'ended')).toBe(true);
    expect(has(a.events, 'done')).toBe(false);
    expect(a.events.some((e) => e.type === 'summon')).toBe(false);
  });

  it('knocking over the focus (a hero action next to it, Strength or Dexterity DC 12) ends it, and only from next to it', () => {
    const far = ritual();
    expect(far.combat.canUse(TOPPLE_ID).ok).toBe(false);
    let ended = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const a = ritual({}, seed);
      a.hero.pos = { x: 11, y: 6 };
      play(a, (ev) => has(ev, 'ended') || has(ev, 'done'), (ar) => {
        if (ar.combat.canUse(TOPPLE_ID).ok) ar.events.push(...ar.combat.execute({ type: 'action', actionId: TOPPLE_ID }));
      }, 8);
      if (has(a.events, 'ended')) {
        ended++;
        expect(a.events.some((e) => e.type === 'log' && e.text.includes('knocks over the focus'))).toBe(true);
        expect(a.chanter.hp).toBe(300);
      }
    }
    expect(ended).toBeGreaterThan(4);
  });

  it('the heal consequence mends the other foes', () => {
    const a = ritual({ consequence: 'heal' });
    a.foe.hp = 1;
    play(a, (ev) => has(ev, 'done'));
    expect(a.foe.hp).toBeGreaterThan(1);
    expect(a.events.some((e) => e.type === 'heal' && e.targetId === 'foe')).toBe(true);
  });

  it('the blast consequence marks cells a round ahead, then strikes the hero side', () => {
    const a = ritual({ consequence: 'blast' });
    a.hero.pos = { x: 3, y: 3 };
    let warned = false;
    play(a, (ev) => {
      if (a.combat.objective?.warning) warned = true;
      return has(ev, 'done');
    });
    expect(warned).toBe(true);
    expect(a.events.some((e) => e.type === 'lairFx' && e.fx === 'strike')).toBe(true);
  });
});

const GONG = { x: 9, y: 4 };

function alarm(seed = 4, runnerAt: GridPos = { x: 12, y: 6 }): Arena & { runner: Creature; joiners: Creature[] } {
  const nav = createOpenRoomNav(20, 12);
  const h = hero({ x: 2, y: 9 });
  const runner = instantiateMonster(def('goblin_warrior'), 'runner', runnerAt);
  const buddy = instantiateMonster(def('goblin_warrior'), 'buddy', { x: 13, y: 9 });
  const joiners = [instantiateMonster(def('kobold_warrior'), 'j1', { x: 19, y: 1 }), instantiateMonster(def('kobold_warrior'), 'j2', { x: 19, y: 2 })];
  const spec: ObjectiveSpec = { kind: 'alarm', runnerId: 'runner', gong: { ...GONG }, joiners, entries: [{ x: 17, y: 5 }, { x: 17, y: 6 }], delay: OBJECTIVES.alarm.delay };
  const combat = createCombat([h, runner, buddy], nav, new Rng(seed), { depth: 5, objective: spec });
  const events: GameEvent[] = [...combat.begin()];
  return { combat, nav, hero: h, events, runner, joiners };
}

describe('alarm', () => {
  it('the runner Dashes for the gong, rings it from a turn that began next to it, and a round later the neighbours join at the doors', () => {
    const a = alarm();
    expect(a.combat.objective?.chip).toBe('Alarm');
    expect(a.combat.objective?.priorityIds).toEqual(['runner']);
    // The runner is not at the gong until it has run.
    expect(a.combat.canUse(RING_ID).ok).toBe(false);
    play(a, (ev) => has(ev, 'done'));
    expect(has(a.events, 'ring')).toBe(true);
    const rung = roundOf(a.events, (e) => e.type === 'objective' && e.fx === 'ring');
    const came = roundOf(a.events, (e) => e.type === 'join');
    expect(came).toBe(rung + OBJECTIVES.alarm.delay);
    expect(a.events.filter((e) => e.type === 'join')).toHaveLength(2);
    expect(a.combat.creatures().map((c) => c.id)).toEqual(expect.arrayContaining(['j1', 'j2']));
    // It took at least two turns of the runner: one to run, one to ring.
    const runnerActs = a.events.filter((e) => e.type === 'actionUsed' && e.creatureId === 'runner').map((e) => (e as { actionId: string }).actionId);
    expect(runnerActs.indexOf(RING_ID)).toBeGreaterThan(0);
    expect(runnerActs.every((id) => id === 'dash' || id === RING_ID)).toBe(true);
    // The joiners stand by the entry cells, in the fight.
    for (const j of a.joiners) expect(Math.abs(j.pos.x - 17)).toBeLessThanOrEqual(2);
    expect(a.combat.objective).toBeUndefined();
  });

  it('killing the runner first stops the alarm: nobody joins', () => {
    const a = alarm(4, { x: 5, y: 8 });
    a.runner.maxHp = a.runner.hp = 1;
    a.hero.pos = { x: 4, y: 8 };
    a.combat.creature('buddy')!.pos = { x: 19, y: 11 };
    a.combat.creature('buddy')!.maxHp = a.combat.creature('buddy')!.hp = 900;
    // The hero's side plays by the bot's rules, which go for the runner first.
    for (let i = 0; i < 80 && !a.combat.isOver && !has(a.events, 'ended') && !has(a.events, 'ring'); i++) {
      if (a.combat.activeId === 'player') a.events.push(...runTurnWith(a.combat, (cb) => expertPolicy(cb, a.nav)));
      else a.events.push(...runAiTurn(a.combat, a.nav));
    }
    expect(a.runner.hp).toBeLessThanOrEqual(0);
    expect(has(a.events, 'ended')).toBe(true);
    expect(has(a.events, 'ring')).toBe(false);
    expect(a.events.some((e) => e.type === 'join')).toBe(false);
  });

  it('a stunned runner does not run or ring', () => {
    const a = alarm();
    a.runner.conditions.push(makeCondition('stunned', null));
    play(a, () => a.combat.round >= 4);
    expect(has(a.events, 'ring')).toBe(false);
    expect(a.events.some((e) => e.type === 'join')).toBe(false);
  });

  it('the fight can end before the gong rings and the neighbours are never touched', () => {
    const a = alarm();
    a.runner.hp = 0;
    a.runner.dead = true;
    a.combat.creature('buddy')!.hp = 0;
    a.combat.creature('buddy')!.dead = true;
    play(a, () => false);
    expect(a.combat.isOver).toBe(true);
    expect(a.joiners.every((j) => j.hp === j.maxHp && !j.dead)).toBe(true);
  });
});

describe('the base', () => {
  it('chant rounds by floor: 3 up to floor 8, 4 after', () => {
    expect(ritualRounds(3)).toBe(3);
    expect(ritualRounds(8)).toBe(3);
    expect(ritualRounds(9)).toBe(4);
    expect(ritualRounds(19)).toBe(4);
  });

  it('with the objectives off the engine ignores a spec', () => {
    OBJECTIVES.mode = 'off';
    try {
      const a = ritual();
      expect(a.combat.objective).toBeUndefined();
      expect(has(a.events, 'start')).toBe(false);
    } finally {
      OBJECTIVES.mode = 'on';
    }
  });
});

describe('planning', () => {
  const floors: { depth: number; theme: Parameters<typeof generateFloor>[0]['theme']; seed: number }[] = [];
  for (let seed = 1; seed <= 6; seed++) {
    for (const depth of [1, 2, 3, 4, 6, 8, 10, 12, 15, 18, 20]) floors.push({ depth, theme: (['crypt', 'warrens', 'hold', 'depths', 'ruin', 'hell'] as const)[(seed + depth) % 6] as never, seed: floorSeed(seed, depth) });
  }

  function planFor(f: (typeof floors)[number]) {
    const plan = generateFloor(f);
    const nav = createNavGrid(plan);
    const placed = buildEncounters(plan, MONSTERS, new Rng(f.seed).fork('encounters'));
    const plans = planObjectives(plan, placed, (c) => def(c.defId), nav, new Rng(f.seed).fork('objectives'));
    return { plan, nav, placed, plans };
  }

  it('is deterministic by seed, and never on the opening floors, the entrance, a boss room, a boss fight or the dragon', () => {
    for (const f of floors) {
      const a = planFor(f);
      const b = planFor(f);
      expect([...b.plans.entries()]).toEqual([...a.plans.entries()]);
      if (f.depth < OBJECTIVES.minFloor || a.plan.lair) expect(a.plans.size, `floor ${f.depth}`).toBe(0);
      for (const [roomId, p] of a.plans) {
        expect(a.plan.rooms.find((r) => r.id === roomId)?.role).toBe('combat');
        const here = a.placed.filter((m) => m.roomId === roomId);
        expect(here.some((m) => m.creature.resources['_boss'] !== undefined || m.creature.resources['_kit'] !== undefined)).toBe(false);
        expect(here.find((m) => m.creature.id === (p.kind === 'ritual' ? p.chanterId : p.runnerId))).toBeDefined();
        if (p.kind === 'alarm') {
          // Only with a neighbouring encounter of its own, in a room next door.
          expect(a.plan.rooms.find((r) => r.id === roomId)?.neighbors).toContain(p.joinRoom);
          expect(a.placed.some((m) => m.roomId === p.joinRoom)).toBe(true);
          expect(a.plan.rooms.find((r) => r.id === p.joinRoom)?.role).toBe('combat');
          if (p.lookouts) continue;
          // The gong is `gongMin` to `gongMax` (12 to 16) walking steps from the runner.
          const runner = here.find((m) => m.creature.id === p.runnerId)!.creature;
          const path = a.nav.findPath(runner.pos, p.gong);
          expect(path && path.length >= OBJECTIVES.alarm.gongMin && path.length <= OBJECTIVES.alarm.gongMax).toBe(true);
        }
      }
    }
  });

  it('turns up in roughly the share of fight rooms the chance says, of both kinds', () => {
    let rooms = 0;
    let withObj = 0;
    const kinds = { ritual: 0, alarm: 0 };
    for (const f of floors.filter((x) => x.depth >= OBJECTIVES.minFloor && x.depth < 20)) {
      const a = planFor(f);
      rooms += new Set(a.placed.filter((m) => a.plan.rooms.find((r) => r.id === m.roomId)?.role === 'combat').map((m) => m.roomId)).size;
      for (const p of a.plans.values()) {
        if (p.kind === 'alarm' && p.lookouts) continue; // src/rules/lookouts.test.ts
        withObj++;
        kinds[p.kind]++;
      }
    }
    expect(withObj / rooms).toBeGreaterThan(0.03);
    expect(withObj / rooms).toBeLessThan(OBJECTIVES.chance + 0.02);
    expect(kinds.ritual).toBeGreaterThan(0);
    expect(kinds.alarm).toBeGreaterThan(0);
  });

  it('builds the spec from the floor plan, and the reinforcements are the neighbour room\'s own creatures, not fought already', () => {
    let seen = 0;
    for (const f of floors.filter((x) => x.depth >= 3 && x.depth < 20)) {
      const { plan, nav, placed, plans } = planFor(f);
      for (const [roomId, p] of plans) {
        if (p.kind !== 'alarm' || p.lookouts) continue;
        const fighting = placed.filter((m) => m.roomId === roomId);
        const spec = buildObjective(plan, nav, plans, fighting, placed, () => false);
        expect(spec?.kind).toBe('alarm');
        if (spec?.kind !== 'alarm') continue;
        seen++;
        expect(spec.joiners.length).toBeGreaterThan(0);
        for (const j of spec.joiners) expect(placed.find((m) => m.creature === j)?.roomId).toBe(p.joinRoom);
        expect(spec.entries).toHaveLength(spec.joiners.length);
        // Fought already: no alarm.
        expect(buildObjective(plan, nav, plans, fighting, placed, (c) => placed.some((m) => m.creature === c && m.roomId === p.joinRoom))).toBeNull();
        // The neighbours already in this fight: no alarm.
        expect(buildObjective(plan, nav, new Map([[roomId, p]]), [...fighting, ...placed.filter((m) => m.roomId === p.joinRoom)], placed, () => false)).toBeNull();
        // The runner fought already: none either.
        expect(buildObjective(plan, nav, plans, fighting, placed, (c) => c.id === p.runnerId)).toBeNull();
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('a boss fight gets none', () => {
    for (const f of floors.filter((x) => x.depth >= 3 && x.depth < 20)) {
      const { plan, nav, placed, plans } = planFor(f);
      const boss = placed.find((m) => m.creature.resources['_boss'] !== undefined);
      if (!boss) continue;
      const room = [...plans.keys()][0];
      if (room === undefined) continue;
      expect(buildObjective(plan, nav, plans, [...placed.filter((m) => m.roomId === room), boss], placed, () => false)).toBeNull();
    }
  });
});

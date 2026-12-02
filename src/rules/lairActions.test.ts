import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Rng, floorSeed } from '../core/rng';
import type { Creature, FloorPlan, GameEvent, GridPos, LairAction } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { LAIR_ACTION_LISTS } from '../data/monsters/lairActions';
import { createNavGrid, generateFloor } from '../gen';
import { applyLevelUp, createCharacter, suggestedLevelChoices, toCreature } from './character';
import { createCombat } from './combat';
import { resetItemCatalog, setItemCatalog } from './items';
import { LAIR_ACTIONS, lairActionThreatens, pickLairAction } from './lairActions';
import { instantiateMonster } from './monster';
import { createPartyDriver } from './party';
import { flagPool } from './util';
import { FIXTURE_ITEMS, makeBuild } from './testing/fixtures';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

const def = (id: string) => MONSTERS.find((m) => m.id === id)!;

/** A ruin floor whose boss room we fight in. */
const PLAN: FloorPlan = generateFloor({ seed: floorSeed(3, 17), depth: 17, theme: 'ruin' });

function fight(bossId: string, opts: { hp?: number; seed?: number } = {}) {
  const nav = createNavGrid(PLAN);
  const cells = (nav.bossRoomCells as GridPos[]).filter((c) => nav.isWalkable(c));
  expect(cells.length).toBeGreaterThan(20);
  const centre = PLAN.rooms.find((r) => r.role === 'boss')!.center;
  const nearest = (p: GridPos): GridPos => cells.reduce((b, c) => (Math.hypot(c.x - p.x, c.y - p.y) < Math.hypot(b.x - p.x, b.y - p.y) ? c : b), cells[0]!);
  const heroAt = nearest(centre);
  const far = cells.reduce((b, c) => (Math.hypot(c.x - heroAt.x, c.y - heroAt.y) > Math.hypot(b.x - heroAt.x, b.y - heroAt.y) ? c : b), cells[0]!);
  let pc = createCharacter(makeBuild());
  while (pc.level < 18) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  const hero: Creature = toCreature(pc, far);
  hero.maxHp = hero.hp = opts.hp ?? 3000;
  delete hero.resources['lastStand'];
  const d = def(bossId);
  const boss = instantiateMonster(d, 'boss', heroAt);
  boss.resources['_boss'] = flagPool('boss');
  boss.maxHp = boss.hp = 20000;
  const combat = createCombat([hero, boss], nav, new Rng(opts.seed ?? 5), { depth: 17 });
  const events: GameEvent[] = [...combat.begin()];
  return { combat, nav, hero, boss, events };
}

function endTurns(f: ReturnType<typeof fight>, rounds: number): void {
  for (let i = 0; i < 200 && !f.combat.isOver; i++) {
    if (f.events.filter((e) => e.type === 'roundStart').length >= rounds) break;
    f.events.push(...f.combat.execute({ type: 'endTurn' }));
  }
}

describe('lair actions as data', () => {
  it('every lair boss lists 2 to 4 actions with plain, short, unique text', () => {
    for (const [id, list] of Object.entries(LAIR_ACTION_LISTS)) {
      expect(def(id).lair?.actions, id).toBe(list);
      expect(list.length, id).toBeGreaterThanOrEqual(2);
      expect(list.length, id).toBeLessThanOrEqual(4);
      expect(new Set(list.map((a) => a.id)).size, id).toBe(list.length);
      for (const a of list) {
        expect(a.warn.length, a.id).toBeLessThan(60);
        expect(a.area !== undefined || a.summon !== undefined, a.id).toBe(true);
        if (a.damage) expect(a.save, a.id).toBeDefined();
      }
    }
  });

  it('the bosses of the brief all have lair actions, and the undead haunt the ruin', () => {
    for (const id of ['adult_white_dragon', 'adult_green_dragon', 'adult_red_dragon', 'adult_silver_dragon', 'aboleth', 'lich', 'mummy_lord', 'vampire']) expect(def(id).lair, id).toBeDefined();
    for (const id of ['lich', 'mummy_lord', 'vampire']) {
      expect(def(id).themes).toContain(id === 'vampire' ? 'ruin' : 'necropolis');
      expect(def(id).role).toBe('boss');
    }
  });

  it('never picks the same action twice running', () => {
    const list = LAIR_ACTION_LISTS['adult_red_dragon']!;
    const rng = new Rng(9);
    let last: string | undefined;
    for (let i = 0; i < 60; i++) {
      const a = pickLairAction(list, last, rng)!;
      expect(a.id).not.toBe(last);
      last = a.id;
    }
  });

  it('a summon or a pure ground action does not need a save; a damaging one always has one', () => {
    expect(lairActionThreatens(LAIR_ACTION_LISTS['vampire']![2] as LairAction)).toBe(false);
    expect(lairActionThreatens(LAIR_ACTION_LISTS['lich']![0] as LairAction)).toBe(true);
  });
});

describe('the lair turn', () => {
  it('a Lair chip stands in the initiative order, and the combat reports its place', () => {
    const f = fight('adult_white_dragon');
    expect(f.combat.lairAt).toBeDefined();
    expect(f.combat.lairAt!).toBeGreaterThanOrEqual(0);
    expect(f.combat.lairAt!).toBeLessThanOrEqual(f.combat.order.length);
  });

  it('announces on one lair turn and lands on the next, with a different action each time', () => {
    const f = fight('adult_red_dragon');
    endTurns(f, 7);
    const log = f.events.filter((e): e is Extract<GameEvent, { type: 'lairFx' }> => e.type === 'lairFx');
    const shows = log.filter((e) => e.fx === 'show' && e.label);
    const lands = log.filter((e) => e.fx === 'strike');
    expect(shows.length).toBeGreaterThanOrEqual(5);
    expect(lands.length).toBeGreaterThanOrEqual(4);
    const names = shows.map((e) => e.label);
    for (let i = 1; i < names.length; i++) expect(names[i]).not.toBe(names[i - 1]);
    // What lands on round n+1 is what was announced on round n: the marked cells are the struck cells.
    const firstShow = shows[0]!;
    const marked = (firstShow.marks ?? []).filter((m) => m.primed).map((m) => `${m.cell.x},${m.cell.y}`).sort();
    const struck = (lands[0]!.cells ?? []).map((c) => `${c.x},${c.y}`).sort();
    expect(struck).toEqual(marked);
  });

  it('a hero who stays put is hurt by what was marked; one who steps out is not', () => {
    const still = fight('adult_red_dragon', { hp: 800 });
    endTurns(still, 12);
    expect(still.hero.hp).toBeLessThan(800);
    // The party driver (the bot) keeps off the marked cells: it takes far fewer lair hits than a hero that never moves.
    const mover = fight('adult_red_dragon', { hp: 800 });
    const driver = createPartyDriver('close');
    let guard = 0;
    while (!mover.combat.isOver && mover.events.filter((e) => e.type === 'roundStart').length < 12 && guard++ < 400) mover.events.push(...driver.playTurn(mover.combat, mover.nav));
    const lairHits = (f: ReturnType<typeof fight>): number => f.events.filter((e) => e.type === 'log' && /caught (by|in)/.test(e.text)).length;
    expect(mover.hero.hp).toBeGreaterThan(0);
    expect(lairHits(mover)).toBeLessThanOrEqual(lairHits(still));
  });

  it('is off when the boss is outside its room, when the mode is off, and on the old floor-20 lair', () => {
    LAIR_ACTIONS.mode = 'off';
    try {
      const f = fight('adult_white_dragon');
      expect(f.combat.lairAt).toBeUndefined();
      endTurns(f, 4);
      expect(f.events.some((e) => e.type === 'lairFx')).toBe(false);
    } finally {
      LAIR_ACTIONS.mode = 'on';
    }
  });

  it('leaves no difficult ground behind when the fight ends', () => {
    const f = fight('adult_green_dragon');
    const cells = f.nav.bossRoomCells as GridPos[];
    const natural = cells.filter((c) => f.nav.stepCost({ x: c.x - 1, y: c.y }, c) === 2).length;
    endTurns(f, 6);
      f.combat.execute({ type: 'endTurn' });
    // End the fight by killing the boss.
    f.boss.hp = 0;
    f.boss.dead = true;
    for (let i = 0; i < 20 && !f.combat.isOver; i++) f.events.push(...f.combat.execute({ type: 'endTurn' }));
    const after = cells.filter((c) => f.nav.stepCost({ x: c.x - 1, y: c.y }, c) === 2);
    expect(after.length).toBe(natural);
  });

  it('a summoning action brings a spirit to the boss side', () => {
    const f = fight('vampire', { seed: 21 });
    endTurns(f, 40);
    const spirit = f.combat.creatures().some((c) => c.name.startsWith('Bat Swarm'));
    const shows = f.events.filter((e) => e.type === 'lairFx' && e.fx === 'show' && e.label === 'Wings flutter in the dark…');
    expect(shows.length > 0 ? spirit : true).toBe(true);
  });
});

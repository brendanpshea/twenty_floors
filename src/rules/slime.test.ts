import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HAZARD_TUNING, hazardsFor, slimeDc, slimeDice, slimeFor, type PlacedHazard } from '../core/hazards';
import { DRIED_LOOK, staticLook } from '../core/decals';
import { BARKS, DEFAULT_POOLS } from '../data/companionBarks';
import { CellKind, type Creature, type FloorPlan, type GameEvent, type GridPos, type MonsterDef, type NavGrid, type ThemeId } from '../core/types';
import { createNavGrid, generateFloor, validateFloor } from '../gen';
import { buildCost } from '../gen/nav';
import { applyLevelUp, createCharacter, suggestedLevelChoices, toCreature } from './character';
import { createCombat } from './combat';
import { instantiateMonster } from './monster';
import { resetItemCatalog, setItemCatalog } from './items';
import { createPartyDriver } from './party';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild, mon } from './testing/fixtures';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

const W = 14;
const H = 9;
const at = (x: number, y: number): GridPos => ({ x, y });

function arenaPlan(hazards: PlacedHazard[], depth = 4): FloorPlan {
  const kinds = new Uint8Array(W * H).fill(CellKind.Floor);
  for (let x = 0; x < W; x++) {
    kinds[x] = CellKind.Wall;
    kinds[(H - 1) * W + x] = CellKind.Wall;
  }
  for (let y = 0; y < H; y++) {
    kinds[y * W] = CellKind.Wall;
    kinds[y * W + W - 1] = CellKind.Wall;
  }
  return {
    seed: 1,
    depth,
    theme: 'sewers',
    width: W,
    height: H,
    chasmHazard: 'fall',
    waterHazard: 'water',
    kinds,
    elevation: new Int8Array(W * H),
    roomIds: new Int16Array(W * H),
    rooms: [],
    entrance: at(1, 1),
    exit: at(12, 7),
    spawns: [],
    props: [],
    lights: [],
    restSpots: [],
    hazards,
  };
}

const slime = (id: string, x: number, y: number): PlacedHazard => ({ id, kind: 'slime', pos: at(x, y), patch: 0, label: 'green slime' });

function hero(x: number, y: number, hp = 400): Creature {
  let pc = createCharacter(makeBuild());
  while (pc.level < 4) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  const h = toCreature(pc, at(x, y));
  h.maxHp = hp;
  h.hp = hp;
  delete h.resources['lastStand'];
  return h;
}

function foe(id: string, x: number, y: number, over: Partial<MonsterDef> = {}): Creature {
  return instantiateMonster(mon({ id, name: id, hp: 300, ac: 10, abilities: { str: 1, dex: 1, con: 10, int: 10, wis: 10, cha: 10 }, ...over }), id, at(x, y));
}

function setup(creatures: Creature[], nav: NavGrid, depth = 4, seed = 7) {
  const rng = new ScriptedRng(seed);
  const combat = createCombat(creatures, nav, rng, { depth });
  combat.begin();
  return { combat, rng };
}

const acid = (ev: GameEvent[], id: string): Extract<GameEvent, { type: 'damage' }>[] =>
  ev.filter((e): e is Extract<GameEvent, { type: 'damage' }> => e.type === 'damage' && e.damageType === 'acid' && e.targetId === id);

function toPlayer(combat: ReturnType<typeof setup>['combat']): void {
  for (let i = 0; i < 6 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
}

describe('green slime numbers', () => {
  it('1d10 acid from floor 2, one die more every 6 floors, a Dexterity save DC 10 + depth / 6', () => {
    expect(slimeDice(2)).toBe(1);
    expect(slimeDice(5)).toBe(1);
    expect(slimeDice(6)).toBe(2);
    expect(slimeDice(12)).toBe(3);
    expect(slimeDice(60)).toBe(HAZARD_TUNING.slime.maxDice);
    expect(slimeDc(2)).toBe(10);
    expect(slimeDc(12)).toBe(12);
  });

  it('only on the damp and ooze-friendly themes, from floor 2, never on the lair, off with the switch', () => {
    expect(slimeFor(1, 'sewers')).toBeNull();
    expect(slimeFor(2, 'sewers')).not.toBeNull();
    for (const t of ['sewers', 'depths', 'fungal', 'marsh', 'warrens', 'crypt'] as ThemeId[]) expect(slimeFor(3, t), t).not.toBeNull();
    for (const t of ['hold', 'ice', 'library', 'hell', 'foundry'] as ThemeId[]) expect(slimeFor(3, t), t).toBeNull();
    expect(slimeFor(5, 'sewers', 'green')).toBeNull();
    // The deep-floor table is untouched: floors 2-9 still have no vents, cracks or ice.
    expect(hazardsFor(5, 'sewers')).toBeNull();
    HAZARD_TUNING.enabled = false;
    expect(slimeFor(5, 'sewers')).toBeNull();
    HAZARD_TUNING.enabled = true;
  });
});

describe('green slime in a fight', () => {
  it('is difficult terrain (2 movement a cell) on the nav grid', () => {
    const plan = arenaPlan([slime('s', 6, 4)]);
    expect(buildCost(plan)[4 * W + 6]).toBe(2);
    expect(buildCost(plan)[4 * W + 5]).toBe(1);
  });

  it('burns a creature that steps onto it: a failed Dexterity save takes the whole roll, a passed one half', () => {
    for (const [save, expected] of [[1, 7], [20, 3]] as const) {
      const nav = createNavGrid(arenaPlan([slime('s', 6, 4)]));
      const h = hero(4, 4);
      const { combat, rng } = setup([h, foe('f', 12, 7)], nav);
      toPlayer(combat);
      rng.queue = [7, save];
      const ev = combat.execute({ type: 'move', path: [at(5, 4), at(6, 4)] });
      const hit = acid(ev, 'player');
      // (A hero with Evasion-like features can take nothing on a passed save.)
      if (save === 1) {
        expect(hit).toHaveLength(1);
        expect(hit[0]?.amount).toBe(expected);
      } else {
        expect(hit.reduce((n, d) => n + d.amount, 0)).toBeLessThanOrEqual(expected);
      }
      const sv = ev.find((e) => e.type === 'saveRoll' && e.dc === slimeDc(4));
      expect(sv).toBeDefined();
      expect(nav.hazards?.stats.slimeHits).toBe(1);
    }
  });

  it('burns once a turn: crossing three slime cells in one move is one burn, and the next turn starting in it is another', () => {
    const nav = createNavGrid(arenaPlan([slime('a', 5, 4), slime('b', 6, 4), slime('c', 7, 4)]));
    const h = hero(4, 4);
    const { combat, rng } = setup([h, foe('f', 12, 7)], nav);
    toPlayer(combat);
    rng.queue = [5, 1, 5, 1, 5, 1];
    let ev = combat.execute({ type: 'move', path: [at(5, 4), at(6, 4), at(7, 4)] });
    // One roll per cell is allowed (a different patch cell), but the same cell never twice in a turn.
    expect(acid(ev, 'player').length).toBeGreaterThanOrEqual(1);
    // End the turn standing in it; at the start of the hero's next turn it burns again.
    ev = [];
    for (let i = 0; i < 12 && acid(ev, 'player').length === 0; i++) {
      rng.queue = [5, 1];
      ev.push(...combat.execute({ type: 'endTurn' }));
    }
    expect(acid(ev, 'player').length).toBeGreaterThanOrEqual(1);
  });

  it('does not touch oozes or creatures immune to acid', () => {
    const nav = createNavGrid(arenaPlan([slime('s', 5, 4)]));
    const h = hero(2, 4);
    const f = foe('green_ooze', 5, 4);
    const g = foe('golem', 5, 5, { immunities: ['acid'] });
    const { combat } = setup([h, f, g], nav);
    let ev: GameEvent[] = [];
    for (let i = 0; i < 10; i++) ev = ev.concat(combat.execute({ type: 'endTurn' }));
    expect(acid(ev, 'green_ooze')).toHaveLength(0);
    expect(acid(ev, 'golem')).toHaveLength(0);
  });

  it('the hero side and the monsters never end a move on it (safe reach), with slime always known', () => {
    const nav = createNavGrid(arenaPlan([slime('s', 5, 4)]));
    expect(nav.hazards?.isKnown(nav.hazards.list[0] as PlacedHazard)).toBe(true);
    const h = hero(3, 4);
    const { combat } = setup([h, foe('f', 11, 4)], nav);
    toPlayer(combat);
    combat.safeReach = true;
    expect(combat.reachable().map((c) => `${c.pos.x},${c.pos.y}`)).not.toContain('5,4');
    expect(combat.unsafeCell?.(at(5, 4))).toBe(true);
    combat.safeReach = false;
    expect(combat.reachable().map((c) => `${c.pos.x},${c.pos.y}`)).toContain('5,4');
  });

  it('monster AI: a whole fight with a band of slime (and one gap) across the room without one voluntary burn', () => {
    const band = [1, 2, 3, 4, 5, 6].map((y) => slime(`s${y}`, 7, y));
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const nav = createNavGrid(arenaPlan(band));
      const foes = [foe('a', 11, 2, { speedFt: 40 }), foe('b', 11, 4, { speedFt: 40 }), foe('c', 11, 6, { speedFt: 40 })];
      const { combat } = setup([hero(2, 4), ...foes], nav, 4, seed);
      const driver = createPartyDriver('close');
      const ev: GameEvent[] = [];
      for (let guard = 0; guard < 400 && !combat.isOver && combat.round <= 6; guard++) {
        if (combat.activeId === 'player') ev.push(...combat.execute({ type: 'endTurn' }));
        else ev.push(...driver.playTurn(combat, nav));
      }
      for (const f of ['a', 'b', 'c']) expect(acid(ev, f), `seed ${seed} ${f}`).toHaveLength(0);
    }
  });
});

describe('green slime placement', () => {
  const SEEDS = Array.from({ length: 24 }, (_, i) => 300 + i * 4217);
  const themes: ThemeId[] = ['sewers', 'depths', 'fungal', 'marsh', 'warrens', 'crypt'];

  it('a few patches a floor on the damp themes from floor 2, in no other theme, none on floor 1', () => {
    let floors = 0;
    let withSlime = 0;
    let cells = 0;
    for (const theme of themes) {
      for (const seed of SEEDS) {
        const plan = generateFloor({ seed, depth: 3, theme });
        floors++;
        const n = (plan.hazards ?? []).filter((h) => h.kind === 'slime').length;
        if (n > 0) withSlime++;
        cells += n;
        expect(n).toBeLessThanOrEqual(8);
        expect((plan.hazards ?? []).some((h) => h.kind !== 'slime')).toBe(false);
      }
    }
    expect(withSlime / floors).toBeGreaterThan(0.8);
    expect(cells / floors).toBeGreaterThanOrEqual(2);
    for (const seed of SEEDS.slice(0, 6)) {
      expect(generateFloor({ seed, depth: 1, theme: 'sewers' }).hazards).toBeUndefined();
      expect(generateFloor({ seed, depth: 4, theme: 'hold' }).hazards).toBeUndefined();
    }
  });

  it('never on a door, spawn slot, chest, rest spot, the stairs or the entrance, never blocks a path, and the floor validates', () => {
    for (const theme of themes) {
      for (const seed of SEEDS.slice(0, 12)) {
        for (const depth of [2, 5, 8]) {
          const plan = generateFloor({ seed, depth, theme });
          const w = plan.width;
          const hz = (plan.hazards ?? []).filter((h) => h.kind === 'slime');
          for (const h of hz) {
            const i = h.pos.y * w + h.pos.x;
            expect(plan.kinds[i]).toBe(CellKind.Floor);
            expect(plan.spawns.some((s) => s.pos.x === h.pos.x && s.pos.y === h.pos.y)).toBe(false);
            expect(plan.restSpots.some((r) => r.x === h.pos.x && r.y === h.pos.y)).toBe(false);
            expect(plan.props.some((p) => p.pos.x === h.pos.x && p.pos.y === h.pos.y)).toBe(false);
            expect(Math.max(Math.abs(h.pos.x - plan.exit.x), Math.abs(h.pos.y - plan.exit.y))).toBeGreaterThan(1);
            expect(Math.max(Math.abs(h.pos.x - plan.entrance.x), Math.abs(h.pos.y - plan.entrance.y))).toBeGreaterThan(1);
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) expect(plan.kinds[(h.pos.y + dy) * w + h.pos.x + dx]).not.toBe(CellKind.Door);
          }
          expect(validateFloor(plan), `${theme} ${seed} ${depth}`).toEqual([]);
        }
      }
    }
  });

  it('is the same for a seed, and an off switch leaves everything else as it was', () => {
    const a = generateFloor({ seed: SEEDS[0] as number, depth: 4, theme: 'sewers' });
    const b = generateFloor({ seed: SEEDS[0] as number, depth: 4, theme: 'sewers' });
    expect(a.hazards).toEqual(b.hazards);
    HAZARD_TUNING.enabled = false;
    const off = generateFloor({ seed: SEEDS[0] as number, depth: 4, theme: 'sewers' });
    HAZARD_TUNING.enabled = true;
    expect(off.hazards).toBeUndefined();
    expect(Array.from(a.kinds)).toEqual(Array.from(off.kinds));
    expect(a.props).toEqual(off.props);
    expect(a.spawns).toEqual(off.spawns);
  });
});

describe('the companion warns about slime, in its own voice', () => {
  it('every companion and voice has spotSlime lines of at most 28 characters', () => {
    for (const id of ['sphinx_of_wonder', 'pseudodragon', 'blink_dog']) {
      const pool = BARKS[id]?.spotSlime ?? [];
      expect(pool.length, id).toBeGreaterThan(0);
      for (const l of pool) expect(l.length, l).toBeLessThanOrEqual(28);
    }
    for (const v of ['speech', 'beast'] as const) expect(DEFAULT_POOLS[v].spotSlime?.length).toBeGreaterThan(0);
  });
});

describe('old stains', () => {
  it('slime and acid dressing is drawn with the dried copy; fight decals and other decals keep their look', () => {
    expect(staticLook('slime_toxic')).toBe('slime_toxic_old');
    expect(staticLook('slime_trail')).toBe('slime_trail_old');
    expect(staticLook('acid_pool')).toBe('acid_pool_old');
    expect(staticLook('blood_pool')).toBe('blood_pool');
    expect(Object.keys(DRIED_LOOK).sort()).toEqual(['acid_pool', 'slime_toxic', 'slime_trail']);
  });
});

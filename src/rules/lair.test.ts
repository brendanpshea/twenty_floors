import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DRAGON_COLOURS, LAIR_TUNING, lairColourFor, lairMiniBossFor, lairSpec, lairTitle, type DragonColour } from '../core/lair';
import { Rng, floorSeed } from '../core/rng';
import type { Creature, FloorPlan, GameEvent, GridPos, MonsterDef } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { LAIR_KOBOLDS, koboldId } from '../data/monsters/lairKobolds';
import { createNavGrid, generateFloor } from '../gen';
import { applyLevelUp, createCharacter, suggestedLevelChoices, toCreature } from './character';
import { createCombat } from './combat';
import { ENCOUNTER_TUNING, borrowedBosses, buildEncounters } from './encounters';
import { LAIR_ENCOUNTERS, meetsStrengthFloor } from './lairEncounters';
import { resetItemCatalog, setItemCatalog } from './items';
import { instantiateMonster } from './monster';
import { expectedHeroAc, swarmHitChance } from './swarm';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild, mon } from './testing/fixtures';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

const def = (id: string): MonsterDef => MONSTERS.find((m) => m.id === id) as MonsterDef;

/** Lair floors by colour: the first floor seed found for each. */
const FLOORS = new Map<DragonColour, FloorPlan>();
for (let s = 1; s <= 400 && FLOORS.size < 5; s++) {
  const plan = generateFloor({ seed: floorSeed(s, 20), depth: 20, theme: 'lair' });
  if (plan.lair && !FLOORS.has(plan.lair.colour)) FLOORS.set(plan.lair.colour, plan);
}
const plans = [...FLOORS.values()];
const place = (plan: FloorPlan) => buildEncounters(plan, MONSTERS, new Rng(plan.seed).fork('encounters'));

describe('the colour roll', () => {
  it('is a pure function of the floor seed and gives all five colours', () => {
    const seen = new Set<DragonColour>();
    for (let s = 1; s <= 200; s++) {
      expect(lairColourFor(s)).toBe(lairColourFor(s));
      seen.add(lairColourFor(s));
    }
    expect([...seen].sort()).toEqual([...DRAGON_COLOURS].sort());
  });

  it('is on the plan of floor 20 only, and the title names the dragon', () => {
    expect(FLOORS.size).toBe(5);
    for (const [colour, plan] of FLOORS) {
      expect(plan.lair?.colour).toBe(colour);
      expect(lairTitle(colour)).toBe(`The ${lairSpec(colour).name} Dragon's Lair`);
      expect(plan.rooms[plan.lair!.bossRoom]?.role).toBe('boss');
      expect(plan.rooms[plan.lair!.bossRoom]?.neighbors).toContain(plan.lair!.antechamber);
    }
    expect(generateFloor({ seed: 5, depth: 19, theme: 'hell' }).lair).toBeUndefined();
  });

  it('every colour has an adult, a young dragon and mini-bosses of CR 9 to 15 in the bestiary', () => {
    for (const c of DRAGON_COLOURS) {
      const spec = lairSpec(c);
      expect(def(spec.adult).type).toBe('dragon');
      expect(def(spec.young).name).toContain('Young');
      for (const id of spec.miniBosses) {
        expect(def(id), id).toBeDefined();
        expect(def(id).cr, id).toBeGreaterThanOrEqual(9);
        expect(def(id).cr, id).toBeLessThanOrEqual(15);
      }
    }
  });
});

describe('the staged final floor', () => {
  it.each(DRAGON_COLOURS)('%s: the adult with its brood in the dragon room, the guardian in the antechamber', (colour) => {
    const plan = FLOORS.get(colour) as FloorPlan;
    const placed = place(plan);
    const spec = lairSpec(colour);
    const inRoom = (id: number) => placed.filter((p) => p.roomId === id).map((p) => p.creature.defId);
    const dragonRoom = inRoom(plan.lair!.bossRoom);
    expect(dragonRoom.filter((d) => d === spec.adult)).toHaveLength(1);
    const brood = dragonRoom.filter((d) => d === spec.young).length;
    expect(brood).toBeGreaterThanOrEqual(LAIR_TUNING.brood[0]);
    expect(brood).toBeLessThanOrEqual(LAIR_TUNING.brood[1]);
    expect(placed.find((p) => p.creature.defId === spec.adult)?.creature.resources['_boss']).toBeDefined();
    // The guardian of the hoard door.
    const ante = inRoom(plan.lair!.antechamber);
    const mini = lairMiniBossFor(colour, plan.seed);
    expect(spec.miniBosses).toContain(mini);
    expect(ante).toContain(mini);
    // Nothing of another colour's dragons or kobolds anywhere.
    for (const p of placed) {
      for (const other of DRAGON_COLOURS) if (other !== colour) expect(p.creature.defId).not.toContain(`_${other}`);
    }
    // Brood: no fleeing, no flying.
    for (const id of [spec.adult, spec.young]) {
      expect(def(id).speedFt).toBeGreaterThan(0);
      expect(def(id).actions.some((a) => a.effects?.includes('fly'))).toBe(false);
    }
  });

  it('is deterministic', () => {
    const plan = plans[0] as FloorPlan;
    expect(place(plan).map((p) => p.creature.defId)).toEqual(place(plan).map((p) => p.creature.defId));
  });
});

describe('the strength floor of floor 20', () => {
  it('no creature below it over many floors: lone CR 8+, group members CR 3+ that can hit the hero', () => {
    for (let s = 1; s <= 120; s++) {
      const plan = generateFloor({ seed: floorSeed(s, 20), depth: 20, theme: 'lair' });
      const placed = buildEncounters(plan, MONSTERS, new Rng(s).fork('encounters'));
      const byRoom = new Map<number, MonsterDef[]>();
      for (const p of placed) byRoom.set(p.roomId, [...(byRoom.get(p.roomId) ?? []), def(p.creature.defId)]);
      for (const [room, group] of byRoom) {
        for (const m of group) {
          expect(meetsStrengthFloor(m, group.length), `seed ${s} room ${room}: ${m.id} (CR ${m.cr}) in a group of ${group.length}`).toBe(true);
          expect(m.cr).toBeGreaterThanOrEqual(3);
          if (group.length > 1 && /kobold/.test(m.id)) expect(swarmHitChance(m, expectedHeroAc(20))).toBeGreaterThanOrEqual(0.2);
        }
        if (group.length === 1) expect((group[0] as MonsterDef).cr).toBeGreaterThanOrEqual(8);
      }
    }
  });

  it('kobolds only come in numbers with support, never alone', () => {
    for (const plan of plans) {
      const placed = place(plan);
      const rooms = new Set(placed.map((p) => p.roomId));
      for (const r of rooms) {
        const group = placed.filter((p) => p.roomId === r).map((p) => p.creature.defId);
        const kobolds = group.filter((d) => /kobold/.test(d));
        if (kobolds.length === 0) continue;
        expect(group.length).toBeGreaterThanOrEqual(4);
        expect(group.some((d) => /wyrmcaller/.test(d)), `room ${r}`).toBe(true);
      }
    }
  });

  it('no weak escort filler on floors 15 and deeper (the escortExtras rule)', () => {
    expect(ENCOUNTER_TUNING.escortExtraStrongFrom).toBeLessThanOrEqual(15);
    expect(ENCOUNTER_TUNING.escortExtras.lair).toBeUndefined();
    const weak = new Set(MONSTERS.filter((m) => m.cr < ENCOUNTER_TUNING.escortExtraMinCr).map((m) => m.id));
    for (const theme of ['ice', 'ruin', 'hell', 'foundry'] as const) {
      for (let s = 1; s <= 40; s++) {
        const plan = generateFloor({ seed: s, depth: 17, theme });
        const room = plan.rooms.find((r) => r.role === 'boss');
        if (!room) continue;
        const placed = buildEncounters(plan, MONSTERS, new Rng(s).fork('e')).filter((p) => p.roomId === room.id && p.creature.resources['_boss'] === undefined);
        const extras = new Set(ENCOUNTER_TUNING.escortExtras[theme] ?? []);
        for (const p of placed) if (extras.has(p.creature.defId)) expect(weak.has(p.creature.defId), `${theme}: ${p.creature.defId}`).toBe(false);
      }
    }
  });
});

describe('the house kobolds', () => {
  it('twenty variants: four kinds in five colours with CR-appropriate numbers', () => {
    expect(LAIR_KOBOLDS).toHaveLength(20);
    const XP: Record<number, number> = { 7: 2900, 8: 3900, 10: 5900 };
    for (const m of LAIR_KOBOLDS) {
      expect(MONSTERS.find((x) => x.id === m.id)).toBeDefined();
      expect(XP[m.cr], m.id).toBe(m.xp);
      expect(m.themes).toEqual(['lair']);
      // Level 20 scaling: each can hit the expected hero (Pack Tactics counted) and the hit points fit the CR band.
      expect(m.hp, m.id).toBeGreaterThanOrEqual(m.cr >= 10 ? 150 : 90);
      expect(m.hp, m.id).toBeLessThanOrEqual(m.cr >= 10 ? 220 : 130);
      for (const a of m.actions) {
        expect(a.name.length).toBeGreaterThan(0);
        for (const sub of a.multiattack ?? []) expect(m.actions.some((x) => x.id === sub), `${m.id}.${sub}`).toBe(true);
      }
    }
    // Original names: none of the SRD's own.
    expect(new Set(LAIR_KOBOLDS.map((m) => m.name))).toEqual(new Set(['Kobold Scalewarden', 'Kobold Wyrmcaller', 'Kobold Trapwright', 'Dragonblessed Kobold']));
  });

  it('the Scalewarden has a Shield Wall and Pack Tactics, the Wyrmcaller is a controller with colour-matched spells, the elite breathes', () => {
    for (const c of DRAGON_COLOURS) {
      const el = lairSpec(c).element;
      const warden = def(koboldId('scalewarden', c));
      expect(warden.traits).toEqual(expect.arrayContaining(['packTactics', 'shieldWall']));
      const caller = def(koboldId('wyrmcaller', c));
      expect(caller.tactic).toBe('controller');
      expect(caller.actions.map((a) => a.id)).toEqual(expect.arrayContaining(['faerie_fire', 'bless', 'wyrm_breath']));
      expect(caller.actions.find((a) => a.id === 'wyrm_breath')?.damage?.[0]?.type).toBe(el);
      const trap = def(koboldId('trapwright', c));
      expect(trap.actions.map((a) => a.id)).toEqual(expect.arrayContaining(['acid_pot', 'fire_pot', 'tar_pot']));
      const blessed = def(koboldId('dragonblessed', c));
      expect(blessed.cr).toBeGreaterThanOrEqual(8);
      expect(blessed.actions.find((a) => a.multiattack)).toBeDefined();
      expect(blessed.actions.find((a) => a.id === 'dragon_breath')?.damage?.[0]?.type).toBe(el);
    }
  });

  it('every variant of a kind has its own look: tint per colour, parts per kind', () => {
    const tints = new Set(LAIR_KOBOLDS.filter((m) => m.name === 'Kobold Scalewarden').map((m) => m.visual.tint));
    expect(tints.size).toBe(5);
    const looks = new Set(['Kobold Scalewarden', 'Kobold Wyrmcaller', 'Kobold Trapwright', 'Dragonblessed Kobold'].map((n) => JSON.stringify(LAIR_KOBOLDS.find((m) => m.name === n)!.visual.parts)));
    expect(looks.size).toBe(4);
  });
});

describe('bosses as elites', () => {
  it('a boss-role monster joins ordinary rooms deeper than its home floor, never as the floor boss', () => {
    expect(borrowedBosses(MONSTERS, 8, 'foundry').map((m) => m.id)).not.toContain('shield_guardian');
    expect(borrowedBosses(MONSTERS, 9, 'foundry').map((m) => m.id)).toContain('shield_guardian');
    expect(borrowedBosses(MONSTERS, 17, 'ruin').map((m) => m.id)).toEqual(expect.arrayContaining(['iron_golem', 'mummy_lord', 'vampire']));
    expect(borrowedBosses(MONSTERS, 17, 'ruin', 'iron_golem').map((m) => m.id)).not.toContain('iron_golem');
    for (const id of Object.keys(ENCOUNTER_TUNING.bossElites)) expect(def(id)?.role, id).toBe('boss');
  });

  it('makes monsters of other themes reachable on the deep floors', () => {
    const seen = new Set<string>();
    for (let s = 1; s <= 60; s++) {
      const plan = generateFloor({ seed: s, depth: 18, theme: 'ruin' });
      for (const p of buildEncounters(plan, MONSTERS, new Rng(s).fork('e'))) seen.add(p.creature.defId);
    }
    expect([...seen].some((id) => ['iron_golem', 'mummy_lord', 'vampire', 'rakshasa', 'storm_giant', 'stone_golem', 'clay_golem'].includes(id))).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------- the effects

function lairFight(colour: DragonColour, heroAt?: GridPos) {
  const plan = FLOORS.get(colour) as FloorPlan;
  const nav = createNavGrid(plan);
  const lair = nav.hazards!.lair!;
  const start = heroAt ?? (lair.cells.find((p) => p.x === plan.rooms[plan.lair!.bossRoom]!.center.x && p.y === plan.rooms[plan.lair!.bossRoom]!.center.y) ?? (lair.cells[0] as GridPos));
  let pc = createCharacter(makeBuild());
  while (pc.level < 20) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  const hero: Creature = toCreature(pc, start);
  hero.maxHp = hero.hp = 4000;
  delete hero.resources['lastStand'];
  const farther = lair.cells.reduce((b, p) => (Math.abs(p.x - start.x) + Math.abs(p.y - start.y) > Math.abs(b.x - start.x) + Math.abs(b.y - start.y) ? p : b), lair.cells[0] as GridPos);
  const foe = instantiateMonster(mon({ id: 'dummy', name: 'Dummy', hp: 9000, ac: 10, abilities: { str: 1, dex: 1, con: 10, int: 10, wis: 10, cha: 10 } }), 'dummy', farther);
  const combat = createCombat([hero, foe], nav, new ScriptedRng(11), { depth: 20 });
  const events: GameEvent[] = [...combat.begin()];
  return { combat, nav, events, hero, lair, plan };
}

function rounds(f: ReturnType<typeof lairFight>, n: number): void {
  for (let i = 0; i < 80 && !f.combat.isOver; i++) {
    f.events.push(...f.combat.execute({ type: 'endTurn' }));
    if (f.events.filter((e) => e.type === 'roundStart').length >= n) break;
  }
}

describe('lair effects', () => {
  it('telegraph first, land the next round, and never in round 1', () => {
    const f = lairFight('blue');
    rounds(f, 5);
    const roundOf: number[] = [];
    let round = 0;
    const marksAt = new Map<number, GridPos[]>();
    for (const e of f.events) {
      if (e.type === 'roundStart') round = e.round;
      if (e.type === 'lairFx' && e.fx === 'show') {
        roundOf.push(round);
        marksAt.set(round, (e.marks ?? []).filter((m) => m.kind === 'strike').map((m) => m.cell));
      }
    }
    expect(marksAt.get(1) ?? []).toHaveLength(0);
    expect((marksAt.get(2) ?? []).length).toBeGreaterThan(0);
    // The strike of round 2's marks resolves at the start of round 3: a 'strike' event right after that roundStart.
    const struck: number[] = [];
    round = 0;
    for (const e of f.events) {
      if (e.type === 'roundStart') round = e.round;
      if (e.type === 'lairFx' && e.fx === 'strike') struck.push(round);
    }
    expect(Math.min(...struck)).toBe(3);
  });

  it.each([
    ['blue', 'lightning'],
    ['green', 'poison'],
    ['black', 'acid'],
    ['white', 'cold'],
  ] as const)('%s: its own effect hurts a hero standing in the open (%s)', (colour, element) => {
    const f = lairFight(colour);
    const hp0 = f.hero.hp;
    // Park the hero: nobody moves, so every mark that lands on it counts.
    rounds(f, 9);
    const spec = lairSpec(colour);
    const types = new Set(f.events.filter((e) => e.type === 'damage' && e.targetId === 'player').map((e) => (e as Extract<GameEvent, { type: 'damage' }>).damageType));
    expect(spec.element).toBe(element);
    expect(f.hero.hp).toBeLessThan(hp0);
    const kinds = new Set(f.events.filter((e) => e.type === 'lairFx').map((e) => (e as Extract<GameEvent, { type: 'lairFx' }>).fx));
    expect(kinds.has('show')).toBe(true);
    expect(types.size).toBeGreaterThan(0);
    if (spec.zone) expect(f.lair.stats.zoneHits + f.lair.stats.strikeHits).toBeGreaterThan(0);
    if (spec.strike) expect(f.events.some((e) => e.type === 'lairFx' && e.fx === 'strike' && e.element === spec.strike!.element)).toBe(true);
  });

  it('red: the lair is vents (placed in the dragon room); white: thin ice; blue: sinking sand', () => {
    const red = FLOORS.get('red') as FloorPlan;
    expect(red.hazards?.every((h) => h.kind === 'vent' && h.element === 'fire')).toBe(true);
    const white = FLOORS.get('white') as FloorPlan;
    expect(white.hazards?.every((h) => h.kind === 'thinIce')).toBe(true);
    const blue = FLOORS.get('blue') as FloorPlan;
    expect(blue.hazards?.every((h) => h.kind === 'crack' && h.label === 'sinking sand')).toBe(true);
    for (const plan of [red, white, blue]) for (const h of plan.hazards ?? []) expect(plan.roomIds[h.pos.y * plan.width + h.pos.x]).toBe(plan.lair!.bossRoom);
    expect(FLOORS.get('green')!.hazards).toBeUndefined();
  });

  it('a tremor is announced a round ahead and leaves the unsteady Prone', () => {
    let seen = 0;
    for (const colour of DRAGON_COLOURS) {
      const f = lairFight(colour);
      rounds(f, 40);
      const primed = f.events.filter((e) => e.type === 'lairFx' && e.fx === 'tremor' && e.primed === true).length;
      const landed = f.events.filter((e) => e.type === 'lairFx' && e.fx === 'tremor' && !e.primed).length;
      expect(landed).toBeLessThanOrEqual(primed);
      expect(f.lair.stats.tremors).toBe(landed);
      seen += landed;
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('nothing runs while no hero-side creature stands in the dragon room', () => {
    const f = lairFight('green', { x: f0(), y: f1() });
    rounds(f, 6);
    expect(f.events.some((e) => e.type === 'lairFx' && e.fx === 'show' && (e.marks ?? []).length > 0)).toBe(false);
  });

  it('is off with the switch', () => {
    LAIR_TUNING.enabled = false;
    try {
      const f = lairFight('green');
      rounds(f, 5);
      expect(f.events.some((e) => e.type === 'lairFx')).toBe(false);
    } finally {
      LAIR_TUNING.enabled = true;
    }
  });
});

/** A cell outside the dragon room of the green floor (the entrance). */
function f0(): number {
  return (FLOORS.get('green') as FloorPlan).entrance.x;
}
function f1(): number {
  return (FLOORS.get('green') as FloorPlan).entrance.y;
}

describe('encounter constants', () => {
  it('the retinue and brood fit the strength floor', () => {
    for (const c of DRAGON_COLOURS) for (const k of LAIR_ENCOUNTERS.retinue[c]) expect(def(koboldId(k, c)).cr).toBeGreaterThanOrEqual(LAIR_ENCOUNTERS.groupCr);
  });
});

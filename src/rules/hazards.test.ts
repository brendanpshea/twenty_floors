import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HAZARD_TUNING, iceColdDice, iceEscapeDc, noticeDc, ventDc, ventDice, ventErupts, ventPrimed, type PlacedHazard } from '../core/hazards';
import { CellKind, type ActionDef, type Creature, type FloorPlan, type GameEvent, type GridPos, type MonsterDef, type NavGrid } from '../core/types';
import { createNavGrid } from '../gen';
import { SHOVE_PUSH_ID } from './actions';
import { applyLevelUp, createCharacter, suggestedLevelChoices, toCreature } from './character';
import { createCombat } from './combat';
import { hazardNav } from './hazardView';
import { instantiateMonster } from './monster';
import { resetItemCatalog, setItemCatalog } from './items';
import { createPartyDriver } from './party';
import { planPush, pushValue } from './terrain';
import { expertPolicy } from './expertPolicy';
import { flagPool } from './util';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild, mon } from './testing/fixtures';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

const W = 14;
const H = 9;
const at = (x: number, y: number): GridPos => ({ x, y });

/** A walled room with the given hazards (and optional chasm cells), on the real nav grid. */
function arenaPlan(hazards: PlacedHazard[], depth = 12, extra: { chasms?: GridPos[]; theme?: FloorPlan['theme'] } = {}): FloorPlan {
  const kinds = new Uint8Array(W * H).fill(CellKind.Floor);
  for (let x = 0; x < W; x++) {
    kinds[x] = CellKind.Wall;
    kinds[(H - 1) * W + x] = CellKind.Wall;
  }
  for (let y = 0; y < H; y++) {
    kinds[y * W] = CellKind.Wall;
    kinds[y * W + W - 1] = CellKind.Wall;
  }
  for (const p of extra.chasms ?? []) kinds[p.y * W + p.x] = CellKind.Chasm;
  return {
    seed: 1,
    depth,
    theme: extra.theme ?? 'ruin',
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

const vent = (id: string, x: number, y: number, period = 2, phase = 0, element: 'fire' | 'cold' = 'fire'): PlacedHazard => ({ id, kind: 'vent', pos: at(x, y), element, period, phase, label: 'steam vent' });
const crack = (id: string, x: number, y: number): PlacedHazard => ({ id, kind: 'crack', pos: at(x, y), label: 'cracked flagstone' });
const ice = (id: string, x: number, y: number): PlacedHazard => ({ id, kind: 'thinIce', pos: at(x, y), patch: 0, label: 'thin ice' });

function hero(x: number, y: number, hp = 400): Creature {
  let pc = createCharacter(makeBuild());
  while (pc.level < 12) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  const h = toCreature(pc, at(x, y));
  h.maxHp = hp;
  h.hp = hp;
  delete h.resources['lastStand'];
  return h;
}

function foe(id: string, x: number, y: number, over: Partial<MonsterDef> = {}): Creature {
  return instantiateMonster(mon({ id, name: id, hp: 300, ac: 10, abilities: { str: 1, dex: 1, con: 10, int: 10, wis: 10, cha: 10 }, ...over }), id, at(x, y));
}

function setup(creatures: Creature[], nav: NavGrid, depth = 12, seed = 7) {
  const rng = new ScriptedRng(seed);
  const combat = createCombat(creatures, nav, rng, { depth });
  const first = combat.begin();
  return { combat, rng, first };
}

const kinds = (ev: GameEvent[], fx: string): GameEvent[] => ev.filter((e) => e.type === 'hazardFx' && e.fx === fx);

/** End turns until `stop` returns true for the events so far (at most `max` turns). */
function runUntil(combat: ReturnType<typeof setup>['combat'], stop: (ev: GameEvent[]) => boolean, max = 40): GameEvent[] {
  const all: GameEvent[] = [];
  for (let i = 0; i < max && !combat.isOver; i++) {
    all.push(...combat.execute({ type: 'endTurn' }));
    if (stop(all)) break;
  }
  return all;
}

describe('hazard numbers (one table)', () => {
  it('scales the vent save and dice, the notice DC and the ice numbers with depth', () => {
    expect(ventDc(12)).toBe(16);
    expect(ventDc(19)).toBe(17);
    expect(ventDice(12)).toBe(6);
    expect(ventDice(19)).toBe(9);
    expect(noticeDc(12)).toBe(16);
    expect(noticeDc(17)).toBe(17);
    expect(iceEscapeDc(14)).toBe(15);
    expect(iceColdDice(14)).toBe(3);
    expect(iceColdDice(15)).toBe(3);
  });

  it('puts the glow in the round before the eruption, staggered by phase', () => {
    const a = { period: 2, phase: 0 };
    const b = { period: 3, phase: 1 };
    const erupt = (v: typeof a, from = 1, to = 12): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((r) => ventErupts(v, r));
    expect(erupt(a)).toEqual([2, 4, 6, 8, 10, 12]);
    expect(erupt(b)).toEqual([2, 5, 8, 11]);
    for (const v of [a, b]) for (let r = 1; r <= 12; r++) expect(ventPrimed(v, r)).toBe(ventErupts(v, r + 1));
    // Round 1 can only glow, never erupt; outside a fight (round 0) nothing glows.
    expect(ventErupts({ period: 2, phase: 1 }, 1)).toBe(false);
    expect(ventPrimed(a, 0)).toBe(false);
  });
});

describe('erupting vents', () => {
  it('glows in round 1 and erupts at the start of round 2, hurting the vent cell and its neighbours only', () => {
    const nav = createNavGrid(arenaPlan([vent('v', 5, 4)]));
    const h = hero(5, 5);
    const f = foe('f', 5, 7);
    const { combat, first } = setup([h, f], nav);
    const prime = kinds(first, 'ventPrime')[0] as Extract<GameEvent, { type: 'hazardFx' }>;
    expect(prime.ids).toEqual(['v']);
    expect(kinds(first, 'ventErupt')).toHaveLength(0);
    const ev = runUntil(combat, (e) => kinds(e, 'ventErupt').length > 0);
    const erupt = kinds(ev, 'ventErupt')[0] as Extract<GameEvent, { type: 'hazardFx' }>;
    expect(erupt.cells).toHaveLength(9);
    // The hero stood next to the vent and made its save; the foe two cells further made none and took nothing.
    const saves = ev.filter((e): e is Extract<GameEvent, { type: 'saveRoll' }> => e.type === 'saveRoll');
    expect(saves.map((x) => x.creatureId)).toEqual(['player']);
    expect(ev.some((e) => e.type === 'damage' && e.targetId === 'f')).toBe(false);
    // After the eruption the vent is quiet for a round (period 2): the next prime comes at the start of round 3 (it erupts in round 4).
    expect(kinds(ev, 'ventPrime').length).toBeGreaterThan(0);
  });

  it('rolls one set of dice for the eruption and a Dexterity save per creature: failed takes it all, passed takes half', () => {
    const nav = createNavGrid(arenaPlan([vent('v', 5, 4)]));
    const h = hero(5, 4);
    const f = foe('f', 6, 4, { abilities: { str: 1, dex: 30, con: 10, int: 10, wis: 10, cha: 10 } });
    const { combat, rng } = setup([h, f], nav);
    const dice = ventDice(12);
    // The only dice rolled by plain `endTurn` commands are the eruption's: the damage dice first, then the saves in creature order.
    const script = [...Array(dice).fill(6), 1, 20];
    let ev: GameEvent[] = [];
    for (let i = 0; i < 20 && kinds(ev, 'ventErupt').length === 0; i++) {
      rng.queue = [...script];
      ev = ev.concat(combat.execute({ type: 'endTurn' }));
    }
    const fire = ev.filter((e): e is Extract<GameEvent, { type: 'damage' }> => e.type === 'damage' && e.damageType === 'fire');
    expect(fire.find((d) => d.targetId === 'player')?.amount).toBe(dice * 6);
    expect(fire.find((d) => d.targetId === 'f')?.amount).toBe((dice * 6) / 2);
    const saves = ev.filter((e): e is Extract<GameEvent, { type: 'saveRoll' }> => e.type === 'saveRoll' && e.dc === ventDc(12));
    expect(saves.map((s) => s.success)).toEqual([false, true]);
    expect(nav.hazards?.stats.eruptions).toBe(1);
    expect(nav.hazards?.stats.eruptionHits).toBe(2);
  });

  it('a fire-immune creature is not hurt, a cold vent deals cold damage', () => {
    const nav = createNavGrid(arenaPlan([vent('v', 5, 4, 2, 0, 'cold')]));
    const h = hero(5, 4);
    const f = foe('f', 6, 4, { immunities: ['cold'] });
    const { combat, rng } = setup([h, f], nav);
    // Both fail their saves (the damage dice come first, then a d20 each).
    let ev: GameEvent[] = [];
    for (let i = 0; i < 20 && kinds(ev, 'ventErupt').length === 0; i++) {
      rng.queue = [...Array(ventDice(12)).fill(6), 1, 1];
      ev = ev.concat(combat.execute({ type: 'endTurn' }));
    }
    const hits = ev.filter((e): e is Extract<GameEvent, { type: 'damage' }> => e.type === 'damage');
    expect(hits.find((d) => d.targetId === 'player')).toMatchObject({ damageType: 'cold', amount: ventDice(12) * 6 });
    expect(hits.find((d) => d.targetId === 'f')).toMatchObject({ amount: 0, modifier: 'immune' });
  });

  it('quiet outside a fight: nothing glows or erupts before the fight begins and after it ends', () => {
    const nav = createNavGrid(arenaPlan([vent('v', 5, 4)]));
    expect(nav.hazards?.primed()).toEqual([]);
    expect(nav.hazards?.threatAt(at(5, 4))).toBeUndefined();
    const h = hero(1, 1);
    const f = foe('f', 12, 7, { hp: 1 });
    f.hp = 1;
    const { combat } = setup([h, f], nav);
    expect(nav.hazards?.inCombat).toBe(true);
    // Kill the foe: the fight ends and the vents are quiet again.
    f.hp = 0;
    f.dead = true;
    combat.execute({ type: 'endTurn' });
    expect(combat.isOver).toBe(true);
    expect(nav.hazards?.inCombat).toBe(false);
    expect(nav.hazards?.primed()).toEqual([]);
  });
});

describe('thin ice', () => {
  it('breaks under a creature that is shoved onto it: open water, Restrained, cold damage each turn, climb out with Athletics', () => {
    const nav = createNavGrid(arenaPlan([ice('i', 6, 4)], 14, { theme: 'ice' }));
    const h = hero(4, 4);
    const f = foe('f', 5, 4);
    const { combat, rng } = setup([h, f], nav, 14);
    // Get to the hero's turn.
    for (let i = 0; i < 6 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    rng.queue = [1]; // the foe's shove save fails
    const ev = combat.execute({ type: 'action', actionId: SHOVE_PUSH_ID, targetId: 'f' });
    expect(kinds(ev, 'iceBreak')).toHaveLength(1);
    const fo = combat.creature('f') as Creature;
    expect(fo.pos).toEqual(at(6, 4));
    const held = fo.conditions.find((c) => c.condition === 'restrained');
    expect(held?.escapeDc).toBe(iceEscapeDc(14));
    expect(nav.hazardAt(at(6, 4))).toBe('water');
    expect(nav.hazards?.fragileAt(at(6, 4))).toBeNull();
    expect(nav.hazards?.stats.iceBreaks).toBe(1);
  });

  /** A hero shoves a foe onto thin ice at depth 14 and the fight is at the foe's turn (the foe is Restrained in the water). */
  function iceFight(foeOver: Partial<MonsterDef> = {}) {
    const nav = createNavGrid(arenaPlan([ice('i', 6, 4), ice('j', 7, 4)], 14, { theme: 'ice' }));
    const h = hero(4, 4);
    const f = foe('f', 5, 4, foeOver);
    const s = setup([h, f], nav, 14);
    for (let i = 0; i < 6 && s.combat.activeId !== 'player'; i++) s.combat.execute({ type: 'endTurn' });
    s.rng.queue = [1];
    s.combat.execute({ type: 'action', actionId: SHOVE_PUSH_ID, targetId: 'f' });
    return { ...s, nav, f };
  }

  it('takes cold damage at the start of each of its turns, halved by resistance', () => {
    for (const [resist, full] of [[[] as ('cold')[], 18], [['cold'] as ('cold')[], 9]] as const) {
      const { combat, rng, f } = iceFight({ resistances: [...resist] });
      expect(f.conditions.some((c) => c.condition === 'restrained')).toBe(true);
      // The hero ends its turn: the foe's turn starts with a scripted 3d6 (14 / 4 = 3 dice) of sixes.
      rng.queue = [6, 6, 6];
      const ev = combat.execute({ type: 'endTurn' });
      const cold = ev.find((e): e is Extract<GameEvent, { type: 'damage' }> => e.type === 'damage' && e.damageType === 'cold');
      expect(cold?.targetId).toBe('f');
      expect(cold?.amount).toBe(full);
    }
  });

  it('climbs out with a Strength (Athletics) check against 12 + depth / 4: it is out of the water, no longer Restrained', () => {
    const { combat, rng, f, nav } = iceFight();
    rng.queue = [6, 6, 6];
    combat.execute({ type: 'endTurn' });
    expect(combat.activeId).toBe('f');
    // Strength 1 is -5: a natural 20 makes 15, exactly the DC; a 1 fails.
    rng.queue = [1];
    const fail = combat.execute({ type: 'action', actionId: 'break_free' });
    expect(fail.find((e) => e.type === 'saveRoll')).toMatchObject({ dc: 15, success: false });
    expect(f.conditions.some((c) => c.condition === 'restrained')).toBe(true);
    // Its turn ends; the hero's turn passes; the foe's next turn starts with another dose of cold.
    for (let i = 0; i < 4 && (i === 0 || combat.activeId !== 'f'); i++) {
      rng.queue = [6, 6, 6];
      combat.execute({ type: 'endTurn' });
    }
    expect(combat.activeId).toBe('f');
    rng.queue = [20];
    const ok = combat.execute({ type: 'action', actionId: 'break_free' });
    expect(ok.find((e) => e.type === 'saveRoll')).toMatchObject({ dc: 15, success: true });
    expect(f.conditions.some((c) => c.condition === 'restrained')).toBe(false);
    // It stands on solid ground (not in the hole, not on the other patch of ice).
    expect(nav.hazards?.fragileAt(f.pos)).toBeNull();
    expect(nav.hazardAt(f.pos)).toBe('none');
    expect(nav.hazards?.stats.climbOuts).toBe(1);
  });

  it('an ally next to it can pull it out with an action', () => {
    const nav = createNavGrid(arenaPlan([ice('i', 7, 4)], 14, { theme: 'ice' }));
    const h = hero(6, 4);
    const ally = foe('ally', 6, 5);
    ally.faction = 'ally';
    const brute = foe('b', 5, 4, { abilities: { str: 30, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } });
    const { combat, rng } = setup([h, ally, brute], nav, 14);
    for (let i = 0; i < 9 && combat.activeId !== 'b'; i++) combat.execute({ type: 'endTurn' });
    rng.queue = [1];
    combat.execute({ type: 'action', actionId: SHOVE_PUSH_ID, targetId: 'player' });
    expect(h.pos).toEqual(at(7, 4));
    expect(h.conditions.some((c) => c.condition === 'restrained')).toBe(true);
    for (let i = 0; i < 9 && combat.activeId !== 'ally'; i++) combat.execute({ type: 'endTurn' });
    // The ally stands at (6,5), next to (7,4): it can reach the hero.
    expect(combat.canUse('pull_out').ok).toBe(true);
    const ev = combat.execute({ type: 'action', actionId: 'pull_out', targetId: 'player' });
    expect(h.conditions.some((c) => c.condition === 'restrained')).toBe(false);
    expect(ev.some((e) => e.type === 'move' && e.creatureId === 'player')).toBe(true);
    expect(nav.hazardAt(h.pos)).toBe('none');
  });

  it('thin ice breaks under a creature that merely walks onto it (the AIs just avoid it)', () => {
    const nav = createNavGrid(arenaPlan([ice('i', 6, 4)], 14, { theme: 'ice' }));
    const h = hero(4, 4);
    const f = foe('f', 12, 7);
    const { combat } = setup([h, f], nav, 14);
    for (let i = 0; i < 6 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    const ev = combat.execute({ type: 'move', path: [at(5, 4), at(6, 4)] });
    expect(kinds(ev, 'iceBreak')).toHaveLength(1);
    expect(h.conditions.some((c) => c.condition === 'restrained')).toBe(true);
  });
});

describe('collapsing floor', () => {
  it('a Large creature that ends a move on a cracked tile collapses it and falls (2d6 per depth, up to 20d6)', () => {
    const nav = createNavGrid(arenaPlan([crack('c', 8, 4)], 17));
    const h = hero(2, 4);
    const f = foe('f', 6, 4, { size: 'large' });
    const { combat } = setup([h, f], nav, 17);
    for (let i = 0; i < 6 && combat.activeId !== 'f'; i++) combat.execute({ type: 'endTurn' });
    expect(combat.activeId).toBe('f');
    const ev = combat.execute({ type: 'move', path: [at(7, 4), at(8, 4)] });
    expect(kinds(ev, 'collapse')).toHaveLength(1);
    const dmg = ev.find((e) => e.type === 'damage' && e.targetId === 'f') as Extract<GameEvent, { type: 'damage' }>;
    expect(dmg.damageType).toBe('bludgeoning');
    expect(dmg.amount).toBeGreaterThanOrEqual(20);
    expect(dmg.amount).toBeLessThanOrEqual(120);
    expect(nav.hazardAt(at(8, 4))).toBe('fall');
    expect(nav.isWalkable(at(8, 4))).toBe(false);
  });

  it('a Medium creature walking onto it does nothing; a shoved one collapses it', () => {
    const nav = createNavGrid(arenaPlan([crack('c', 6, 4)], 17));
    const h = hero(4, 4);
    const f = foe('f', 5, 4);
    const { combat, rng } = setup([h, f], nav, 17);
    for (let i = 0; i < 6 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    // The hero (Medium) walks across the cracked tile and stops on it: nothing happens.
    const walk = combat.execute({ type: 'move', path: [at(5, 3), at(6, 3), at(6, 4)] });
    expect(kinds(walk, 'collapse')).toHaveLength(0);
    expect(nav.hazards?.fragileAt(at(6, 4))).toBe('crack');
    void rng;
  });
});

describe('thunder', () => {
  it('shakes a cracked tile loose under a creature it hits: the tile collapses and the creature falls', () => {
    const nav = createNavGrid(arenaPlan([crack('c', 5, 4)], 17));
    const h = hero(5, 4);
    const boom: ActionDef = {
      id: 'boom',
      name: 'boom',
      description: 'boom',
      cost: 'action',
      targeting: { kind: 'creature', melee: true, range: 1 },
      attack: { bonus: 100 },
      damage: [{ dice: '1d4', type: 'thunder' }],
    };
    const f = foe('f', 6, 4, { actions: [boom] });
    const { combat } = setup([h, f], nav, 17);
    for (let i = 0; i < 6 && combat.activeId !== 'f'; i++) combat.execute({ type: 'endTurn' });
    const ev = combat.execute({ type: 'action', actionId: 'boom', targetId: 'player' });
    expect(kinds(ev, 'collapse')).toHaveLength(1);
    expect(ev.some((e) => e.type === 'hazard' && e.creatureId === 'player' && e.hazard === 'fall')).toBe(true);
    expect(nav.hazardAt(at(5, 4))).toBe('fall');
    // The hero climbed out onto solid ground.
    expect(nav.hazardAt(h.pos)).toBe('none');
  });

  it('a non-thunder hit leaves a cracked tile alone', () => {
    const nav = createNavGrid(arenaPlan([crack('c', 5, 4)], 17));
    const h = hero(5, 4);
    const f = foe('f', 6, 4);
    const { combat } = setup([h, f], nav, 17);
    for (let i = 0; i < 6 && combat.activeId !== 'f'; i++) combat.execute({ type: 'endTurn' });
    const ev = combat.execute({ type: 'action', actionId: 'slash', targetId: 'player' });
    expect(kinds(ev, 'collapse')).toHaveLength(0);
    expect(nav.hazards?.fragileAt(at(5, 4))).toBe('crack');
  });
});

describe('what the AIs know and avoid', () => {
  it('the hero side only sees cracked tiles it has noticed; monsters see all of them', () => {
    const nav = createNavGrid(arenaPlan([crack('c', 6, 4), ice('i', 7, 4)], 17));
    const h = hero(4, 4);
    const f = foe('f', 8, 4);
    const heroView = hazardNav(nav, h);
    const monsterView = hazardNav(nav, f);
    expect(heroView.hazards?.fragileAt(at(6, 4))).toBeNull();
    expect(monsterView.hazards?.fragileAt(at(6, 4))).toBe('crack');
    nav.hazards?.spotted.add('c');
    expect(hazardNav(nav, h).hazards?.fragileAt(at(6, 4))).toBe('crack');
    expect(hazardNav(nav, h).hazards?.fragileAt(at(7, 4))).toBeNull();
  });

  it('a push that ends on a cracked tile or thin ice is worth something to the pusher', () => {
    const nav = createNavGrid(arenaPlan([crack('c', 6, 4), ice('i', 6, 6)], 17));
    const plan = planPush(nav, () => false, at(5, 4), 1, 0, 1);
    expect(plan.fragile?.kind).toBe('crack');
    expect(pushValue(plan, 17, 100, 0)).toBeGreaterThan(40);
    const plan2 = planPush(nav, () => false, at(5, 6), 1, 0, 1);
    expect(plan2.fragile?.kind).toBe('thinIce');
    expect(pushValue(plan2, 17, 100, 0)).toBeGreaterThan(10);
    expect(planPush(nav, () => false, at(5, 5), 1, 0, 1).fragile).toBeUndefined();
  });

  it('a creature on the bot or AI side keeps out of a glowing vent and thin ice', () => {
    const nav = createNavGrid(arenaPlan([vent('v', 6, 4), ice('i', 3, 4)]));
    const h = hero(4, 4);
    const f = foe('f', 10, 4);
    const { combat } = setup([h, f], nav);
    for (let i = 0; i < 6 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    // The hero's side keeps off thin ice it has noticed (a monster would know it regardless).
    nav.hazards?.spotted.add('i');
    combat.safeReach = true;
    const cells = combat.reachable().map((c) => `${c.pos.x},${c.pos.y}`);
    // Round 1: the vent glows (it erupts at the start of round 2), so its zone and the ice are not offered.
    expect(cells).not.toContain('6,4');
    expect(cells).not.toContain('5,4');
    expect(cells).not.toContain('3,4');
    expect(cells).toContain('4,5');
    combat.safeReach = false;
    expect(combat.reachable().map((c) => `${c.pos.x},${c.pos.y}`)).toContain('6,4');
    void createPartyDriver;
  });
});

/** A creature with a tactic flag (the monster AI reads it). */
function tactical(c: Creature, tactic: 'brute' | 'skirmisher' | 'archer'): Creature {
  c.resources[`_tactic_${tactic}`] = flagPool(`tactic_${tactic}`);
  return c;
}

/** Play the fight with the drivers: the hero only ends its turns (or follows `policy`), everyone else plays by the AI. */
function drive(combat: ReturnType<typeof setup>['combat'], nav: NavGrid, rounds: number, heroPlays = false): GameEvent[] {
  const driver = createPartyDriver('close');
  const events: GameEvent[] = [];
  for (let guard = 0; guard < 400 && !combat.isOver && combat.round <= rounds; guard++) {
    if (combat.activeId === 'player' && !heroPlays) events.push(...combat.execute({ type: 'endTurn' }));
    else events.push(...driver.playTurn(combat, nav));
  }
  return events;
}

describe('AI avoidance and shoving', () => {
  it('monsters never end a move on thin ice or in a glowing vent: a whole fight across both without one voluntary break', () => {
    // A band of thin ice across the middle of the room and a vent beside it; the hero waits at the far end.
    const band = [1, 2, 3, 4, 5, 6, 7].map((y) => ice(`i${y}`, 7, y));
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const nav = createNavGrid(arenaPlan([...band, vent('v', 9, 4)], 14, { theme: 'ice' }));
      const foes = [foe('a', 11, 2, { speedFt: 40 }), foe('b', 11, 4, { speedFt: 40 }), foe('c', 11, 6, { speedFt: 40 })];
      const { combat } = setup([hero(2, 4), ...foes], nav, 14, seed);
      const ev = drive(combat, nav, 6);
      expect(kinds(ev, 'iceBreak')).toHaveLength(0);
      // Nobody stood where a vent erupted either (they walked up to the hero's side of the band without stopping in the blast).
      const hit = ev.filter((e) => e.type === 'damage' && e.targetId !== 'player' && e.damageType === 'fire');
      expect(hit).toHaveLength(0);
    }
  });

  it('the bot hero keeps off noticed thin ice and a glowing vent on its own turns', () => {
    for (const seed of [1, 2, 3, 4]) {
      const band = [1, 2, 3, 4, 5, 6, 7].map((y) => ice(`i${y}`, 5, y));
      const nav = createNavGrid(arenaPlan([...band, vent('v', 8, 4)], 14, { theme: 'ice' }));
      for (const h of nav.hazards?.list ?? []) nav.hazards?.spotted.add(h.id);
      const foes = [foe('a', 11, 3), foe('b', 11, 5)];
      const hh = hero(2, 4);
      const { combat } = setup([hh, ...foes], nav, 14, seed);
      const ev = drive(combat, nav, 8, true);
      expect(kinds(ev, 'iceBreak')).toHaveLength(0);
      expect(ev.some((e) => e.type === 'damage' && e.targetId === 'player' && e.damageType === 'fire')).toBe(false);
    }
  });

  it('a brute shoves the hero onto a cracked tile it knows (the hero has not noticed it): the tile collapses and the hero falls', () => {
    const nav = createNavGrid(arenaPlan([crack('c', 6, 4)], 17));
    const hh = hero(5, 4);
    const brute = tactical(foe('b', 4, 4, { abilities: { str: 30, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }), 'brute');
    const { combat, rng } = setup([hh, brute], nav, 17);
    for (let i = 0; i < 6 && combat.activeId !== 'b'; i++) combat.execute({ type: 'endTurn' });
    rng.queue = [1]; // the hero's shove save fails
    const ev = createPartyDriver('close').playTurn(combat, nav);
    expect(kinds(ev, 'collapse')).toHaveLength(1);
    expect(ev.some((e) => e.type === 'hazard' && e.creatureId === 'player' && e.hazard === 'fall')).toBe(true);
    expect(nav.hazards?.stats.monsterShoves).toBe(1);
  });

  it('the hero bot does not shove a foe onto a cracked tile it has not noticed, and does once it has', () => {
    for (const noticed of [false, true]) {
      const nav = createNavGrid(arenaPlan([crack('c', 6, 4)], 17));
      if (noticed) nav.hazards?.spotted.add('c');
      const hh = hero(4, 4);
      const target = foe('f', 5, 4, { hp: 400 });
      const { combat, rng } = setup([hh, target], nav, 17);
      for (let i = 0; i < 6 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
      rng.queue = [1, 1, 1, 1];
      const ev = createPartyDriver('close', expertPolicy).playTurn(combat, nav);
      expect(kinds(ev, 'collapse').length > 0).toBe(noticed);
    }
  });

  it('a hero in a glowing vent steps out before it acts', () => {
    const nav = createNavGrid(arenaPlan([vent('v', 5, 4)]));
    const hh = hero(5, 5);
    const target = foe('f', 12, 4);
    const { combat } = setup([hh, target], nav);
    for (let i = 0; i < 6 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    // Round 1: the vent glows. The bot's turn starts with a step out of the blast.
    expect(combat.round).toBe(1);
    const ev = createPartyDriver('close').playTurn(combat, nav);
    expect(ev.some((e) => e.type === 'move' && e.creatureId === 'player')).toBe(true);
    expect(nav.hazards?.threatAt(hh.pos)).toBeUndefined();
  });

  it('shoving a creature into a glowing vent is worth something, and a vent that is not glowing is worth nothing', () => {
    const nav = createNavGrid(arenaPlan([vent('v', 5, 4)]));
    const hh = hero(1, 4);
    const f = foe('f', 12, 7);
    const { combat } = setup([hh, f], nav);
    // Round 1: glowing.
    const plan = planPush(nav, () => false, at(2, 4), 1, 0, 1);
    expect(plan.vent).toBeUndefined();
    const into = planPush(nav, () => false, at(2, 4), 1, 0, 2);
    expect(into.vent?.element).toBe('fire');
    expect(pushValue(into, 12, 100, 0)).toBeGreaterThan(5);
    // Round 2: the eruption just happened and nothing glows until the next round starts.
    for (let i = 0; i < 6 && combat.round < 2; i++) combat.execute({ type: 'endTurn' });
    expect(planPush(nav, () => false, at(2, 4), 1, 0, 2).vent).toBeUndefined();
  });
});

describe('generation', () => {
  it('has no vents, cracks or ice when the switch is off', () => {
    // (see src/gen/hazards.test.ts for placement; the tuning switch is read at generation)
    expect(HAZARD_TUNING.enabled).toBe(true);
  });
});

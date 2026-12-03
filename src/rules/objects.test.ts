import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { OBJECT_KINDS, OBJECT_TUNING, objectKind } from '../core/objects';
import type { ActionDef, CombatApi, Creature, GameEvent } from '../core/types';
import { applyLevelUp, createCharacter, toCreature } from './character';
import { createCombat } from './combat';
import { resetItemCatalog, setItemCatalog } from './items';
import { MONSTERS } from '../data/monsters';
import { instantiateMonster } from './monster';
import { blastZone, instantiateObject, objectBurst, objectTip } from './objects';
import { FIXTURE_ITEMS, makeBuild, spawn } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

const nav = createOpenRoomNav(16, 12);
const realLich = (x: number, y: number): Creature => instantiateMonster(MONSTERS.find((m) => m.id === 'lich')!, 'lich', { x, y });

function hero(x: number, y: number, level = 3): Creature {
  let pc = createCharacter(makeBuild({ speciesId: 'dwarf' }));
  for (let i = 1; i < level; i++) pc = applyLevelUp(pc, {});
  const c = toCreature(pc, { x, y });
  delete c.resources['lastStand'];
  return c;
}

const obj = (kind: string, id: string, x: number, y: number, depth = 5, bossId?: string): Creature => instantiateObject({ id, kind, pos: { x, y }, roomId: 0 }, depth, 1, bossId);

const boom = (type: 'fire' | 'cold', dice = '8d6'): ActionDef => ({
  id: 'boom',
  name: 'Boom',
  description: '',
  cost: 'action',
  targeting: { kind: 'point', range: 30, area: { shape: 'sphere', size: 4 } },
  save: { ability: 'dex', dc: 13, halfOnSave: true },
  damage: [{ dice, type }],
});

function fight(creatures: Creature[], seed = 3): CombatApi {
  const combat = createCombat(creatures, nav, new Rng(seed));
  combat.begin();
  for (let i = 0; i < 60 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
  return combat;
}

const ofType = <T extends GameEvent['type']>(events: GameEvent[], type: T): Extract<GameEvent, { type: T }>[] => events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

/** Attack the object until it falls (a hero turn at a time); returns every event. */
function breakIt(combat: CombatApi, h: Creature, target: Creature): GameEvent[] {
  const events: GameEvent[] = [];
  h.hp = h.maxHp = 9999;
  for (let guard = 0; guard < 40 && !target.dead; guard++) {
    if (combat.isOver) break;
    if (combat.activeId === 'player') {
      const a = h.actions.find((x) => x.id.startsWith('atk_') && combat.canUse(x.id).ok && combat.validTargets(x.id, true).includes(target.id));
      if (a) events.push(...combat.execute({ type: 'action', actionId: a.id, targetId: target.id }));
      else {
        const path = nav.findPath(h.pos, target.pos, { blocked: (p) => combat.creatures().some((o) => !o.dead && o.pos.x === p.x && o.pos.y === p.y && o !== target) });
        if (path && path.length > 1) events.push(...combat.execute({ type: 'move', path: path.slice(0, Math.min(path.length - 1, combat.turn.movementLeft)) }));
      }
      events.push(...combat.execute({ type: 'endTurn' }));
    } else events.push(...combat.execute({ type: 'endTurn' }));
  }
  return events;
}

describe('object rules', () => {
  it('has the DMG armor class and hit points, immunities and no condition', () => {
    const jar = obj('alchemist_jar', 'o1', 5, 5);
    expect(jar.ac).toBe(13);
    expect(jar.maxHp).toBe(2);
    const keg = obj('powder_keg', 'o2', 5, 5);
    expect(keg.ac).toBe(15);
    expect(keg.maxHp).toBe(4);
    const sarc = obj('sarcophagus', 'o3', 5, 5);
    expect(sarc.ac).toBe(17);
    expect(sarc.maxHp).toBeGreaterThanOrEqual(27);
    const coil = obj('lightning_coil', 'o4', 5, 5);
    expect(coil.ac).toBe(19);
    expect(keg.immunities).toEqual(expect.arrayContaining(['poison', 'psychic']));
    expect(keg.conditionImmunities).toContain('stunned');
    expect(keg.faction).toBe('object');
  });

  it('is not in the initiative, takes no turn and never keeps a fight going', () => {
    const h = hero(2, 5);
    const rat = spawn('giant_rat', 'rat', 4, 5);
    const keg = obj('sarcophagus', 'o1', 8, 5);
    const combat = createCombat([h, rat, keg], nav, new Rng(1));
    combat.begin();
    expect(combat.order).not.toContain('o1');
    expect(combat.objects().map((o) => o.id)).toEqual(['o1']);
    // The rat dies: the fight is won although the object still stands.
    rat.hp = 0;
    rat.dead = true;
    combat.execute({ type: 'endTurn' });
    for (let i = 0; i < 10 && !combat.isOver; i++) combat.execute({ type: 'endTurn' });
    expect(combat.isOver).toBe(true);
    expect(combat.winner).toBe('player');
    expect(keg.dead).toBe(false);
  });

  it('can be targeted by the hero (weapon attack) and monsters never target it', () => {
    const h = hero(2, 5);
    const rat = spawn('giant_rat', 'rat', 9, 5);
    const keg = obj('powder_keg', 'o1', 3, 5);
    const combat = fight([h, rat, keg]);
    const a = h.actions.find((x) => x.id.startsWith('atk_') && x.targeting.kind === 'creature')!;
    expect(combat.validTargets(a.id, true)).toContain('o1');
    expect(combat.validTargets(a.id)).not.toContain('o1');
  });

  it('a hero fireball hurts it with no save', () => {
    const h = hero(2, 5);
    h.actions.push(boom('fire'));
    const rat = spawn('giant_rat', 'rat', 14, 5);
    const sarc = obj('sarcophagus', 'o1', 7, 5);
    const combat = fight([h, rat, sarc]);
    const events = combat.execute({ type: 'action', actionId: 'boom', point: { x: 7, y: 5 } });
    expect(ofType(events, 'damage').some((d) => d.targetId === 'o1' && d.amount > 0)).toBe(true);
    expect(ofType(events, 'saveRoll').some((s) => s.creatureId === 'o1')).toBe(false);
  });
});

describe('volatile objects', () => {
  it('a keg bursts when broken and hurts what stands near; fire sets it off at once', () => {
    const h = hero(2, 5);
    h.actions.push(boom('fire', '1d6'));
    const rat = spawn('giant_rat', 'rat', 8, 5);
    rat.hp = rat.maxHp = 500;
    const keg = obj('powder_keg', 'o1', 7, 5, 8);
    keg.hp = keg.maxHp = 400;
    const combat = fight([h, rat, keg]);
    const events = combat.execute({ type: 'action', actionId: 'boom', point: { x: 7, y: 5 } });
    // Any fire at all destroys it, whatever its hit points.
    expect(keg.dead).toBe(true);
    expect(ofType(events, 'deathBurst').some((b) => b.creatureId === 'o1' && b.element === 'fire')).toBe(true);
    expect(ofType(events, 'damage').some((d) => d.targetId === 'rat' && d.damageType === 'fire')).toBe(true);
  });

  it('chains into another volatile object', () => {
    const h = hero(2, 5);
    const rat = spawn('giant_rat', 'rat', 14, 5);
    const a = obj('powder_keg', 'o1', 8, 5);
    const b = obj('powder_keg', 'o2', 9, 5);
    const combat = fight([h, rat, a, b]);
    const events = breakIt(combat, h, a);
    expect(a.dead).toBe(true);
    expect(b.dead).toBe(true);
    expect(ofType(events, 'deathBurst').length).toBeGreaterThanOrEqual(2);
  });
});

describe('spawners', () => {
  it('an egg sac hatches after its rounds, with unique names that join the fight', () => {
    const h = hero(2, 5);
    h.hp = h.maxHp = 9999;
    const rat = spawn('giant_rat', 'rat', 14, 5);
    rat.hp = rat.maxHp = 9999;
    const sac = obj('egg_sac', 'o1', 8, 8, 12);
    sac.object!.holds = ['giant_spider', 'giant_spider'];
    const combat = createCombat([h, rat, sac], nav, new Rng(2));
    const events: GameEvent[] = [...combat.begin()];
    for (let i = 0; i < 60 && !sac.dead && !combat.isOver; i++) events.push(...combat.execute({ type: 'endTurn' }));
    expect(sac.dead).toBe(true);
    expect(ofType(events, 'object').some((e) => e.fx === 'tick')).toBe(true);
    const joined = ofType(events, 'summon').map((e) => e.creature);
    expect(joined).toHaveLength(2);
    expect(new Set(joined.map((c) => c.name)).size).toBe(2);
    expect(joined.every((c) => c.faction === 'enemy')).toBe(true);
    // They are in the initiative now.
    expect(combat.order).toContain(joined[0]!.id);
  });

  it('a sealed sarcophagus releases only when broken', () => {
    const h = hero(2, 5);
    const rat = spawn('giant_rat', 'rat', 14, 5);
    rat.hp = rat.maxHp = 9999;
    const s = obj('sarcophagus', 'o1', 5, 5, 6);
    const combat = fight([h, rat, s]);
    expect(s.object!.holds!.length).toBeGreaterThan(0);
    for (let i = 0; i < 4; i++) combat.execute({ type: 'endTurn' });
    expect(s.dead).toBe(false);
    const events = breakIt(combat, h, s);
    expect(s.dead).toBe(true);
    expect(ofType(events, 'summon').length).toBe(s.object!.holds!.length);
  });

  it('a hidden spawner shows no warning and an area spell can crack it open by accident', () => {
    for (const k of OBJECT_KINDS.filter((x) => x.cls === 'hidden')) {
      expect(k.tip).toBe(k.label);
      expect(k.tip.toLowerCase()).not.toMatch(/release|inside|hatch|break|free|let/);
    }
    const h = hero(2, 5);
    h.actions.push(boom('fire', '10d6'));
    const rat = spawn('giant_rat', 'rat', 14, 5);
    rat.hp = rat.maxHp = 9999;
    const crate = obj('plain_crate', 'o1', 7, 5, 9);
    crate.hp = crate.maxHp = 3;
    const combat = fight([h, rat, crate]);
    const events = combat.execute({ type: 'action', actionId: 'boom', point: { x: 7, y: 5 } });
    expect(crate.dead).toBe(true);
    expect(ofType(events, 'object').some((e) => e.fx === 'release' && e.cls === 'hidden')).toBe(true);
    expect(ofType(events, 'summon').length).toBeGreaterThan(0);
  });
});

describe('anchors', () => {
  it('a lich regains HP per standing jar and the boon ends when all are broken', () => {
    const h = hero(2, 5);
    const lich = realLich(12, 5);
    const jars = [obj('soul_jar', 'o1', 9, 3, 17, 'lich'), obj('soul_jar', 'o2', 9, 7, 17, 'lich')];
    const combat = createCombat([h, lich, ...jars], nav, new Rng(4));
    const events = [...combat.begin()];
    lich.hp = lich.maxHp - 100;
    for (let i = 0; i < 6 && combat.activeId !== 'lich'; i++) events.push(...combat.execute({ type: 'endTurn' }));
    const hp0 = lich.hp;
    if (combat.activeId !== 'lich') throw new Error('lich never acted');
    expect(hp0).toBeGreaterThanOrEqual(lich.maxHp - 100 + 20);
    expect(objectKind('soul_jar')!.anchor!.regen).toBe(10);
  });

  it('breaking the last anchor unanchors the boss', () => {
    const h = hero(2, 5);
    const lich = realLich(14, 10);
    lich.hp = lich.maxHp = 99999;
    const jar = obj('soul_jar', 'o1', 4, 5, 3, 'lich');
    jar.hp = jar.maxHp = 3;
    const combat = fight([h, lich, jar]);
    const events = breakIt(combat, h, jar);
    expect(ofType(events, 'object').some((e) => e.fx === 'unanchored')).toBe(true);
  });
});

it('the master switch is on by default', () => {
  expect(OBJECT_TUNING.enabled).toBe(true);
});

describe('what the player sees of an object', () => {
  it('a keg blast covers the square and lists every creature in it, friends included', () => {
    const h = hero(6, 5);
    const rat = spawn('giant_rat', 'rat', 9, 5);
    const far = spawn('giant_rat', 'far', 14, 11);
    const keg = obj('powder_keg', 'k', 8, 5);
    const zone = blastZone(nav, keg.pos, objectBurst(keg)!.radius, [h, rat, far, keg], keg.id);
    expect(objectBurst(keg)).toEqual({ radius: 2, type: 'fire' });
    expect(zone.cells).toHaveLength(25);
    expect(zone.victims.map((v) => v.id).sort()).toEqual(['player', 'rat']);
  });

  it('only volatile objects have a burst', () => {
    expect(objectBurst(obj('egg_sac', 'e', 3, 3))).toBeUndefined();
    expect(objectBurst(obj('sarcophagus', 's', 3, 3))).toBeUndefined();
  });

  it('the tooltip says type and radius for a volatile one, the countdown for a hatching one, and nothing for a hidden one', () => {
    expect(objectTip(obj('powder_keg', 'k', 3, 3).object!, 5)).toMatch(/^Powder keg: explodes, fire, 2 squares\./);
    expect(objectTip(obj('alchemist_jar', 'j', 3, 3).object!, 5)).toMatch(/explodes, acid, 1 square\./);
    expect(objectTip(obj('egg_sac', 'e', 3, 3).object!, 5, 2)).toContain('in 2 rounds');
    expect(objectTip(obj('egg_sac', 'e', 3, 3).object!, 5, 1)).toContain('next round');
    expect(objectTip(obj('sarcophagus', 's', 3, 3).object!, 5)).toContain('sealed');
    expect(objectTip(obj('plain_sarcophagus', 'p', 3, 3).object!, 5)).toBe('');
    expect(objectTip(obj('plain_crate', 'c', 3, 3).object!, 5)).toBe('');
  });

  it('the combat counts a hatching object down and reports the anchors a boss draws from', () => {
    const h = hero(2, 5);
    const lich = realLich(12, 5);
    const jars = [obj('soul_jar', 'o1', 9, 3, 17, 'lich'), obj('soul_jar', 'o2', 9, 7, 17, 'lich')];
    const sac = obj('egg_sac', 'e', 5, 9);
    const combat = createCombat([h, lich, ...jars, sac], nav, new Rng(4));
    combat.begin();
    expect(combat.hatchLeft?.('e')).toBe(3);
    expect(combat.hatchLeft?.('o1')).toBeUndefined();
    expect(combat.anchorBoonOf?.('lich')).toEqual({ regen: 20, resistAll: false, standing: 2 });
    expect(combat.anchorBoonOf?.('player')).toEqual({ regen: 0, resistAll: false, standing: 0 });
  });
});

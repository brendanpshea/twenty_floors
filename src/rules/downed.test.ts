import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActionDef, CombatApi, Creature, GameEvent } from '../core/types';
import { applyLevelUp, createCharacter, toCreature } from './character';
import { createCombat } from './combat';
import { createCompanion, requireCompanion } from './companion';
import { runCompanionTurn } from './companionAi';
import { runAiTurn } from './ai';
import { resetItemCatalog, setItemCatalog } from './items';
import { instantiateMonster } from './monster';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild, mon } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

const nav = createOpenRoomNav(16, 8);

const strike = (id: string, dice: string, over: Partial<ActionDef> = {}): ActionDef => ({
  id,
  name: id,
  description: '',
  cost: 'action',
  targeting: { kind: 'creature', melee: true, range: 1 },
  attack: { bonus: 40 },
  damage: [{ dice, type: 'fire' }],
  ...over,
});

function foeWith(actions: ActionDef[], x = 4, y = 3, hp = 60): Creature {
  const c = instantiateMonster(mon({ id: 'foe', name: 'foe', hp, ac: 5, actions }), 'foe', { x, y });
  c.hp = c.maxHp = hp;
  return c;
}

/** A mortal hero (no Last Stand) with room to fall to 0 without dying outright. */
function hero(x = 3, y = 3, level = 2): Creature {
  let pc = createCharacter(makeBuild({ speciesId: 'dwarf' }));
  for (let i = 1; i < level; i++) pc = applyLevelUp(pc, {});
  const c = toCreature(pc, { x, y });
  delete c.resources['lastStand'];
  c.maxHp = 40;
  c.hp = 5;
  return c;
}

interface Scene {
  combat: CombatApi;
  rng: ScriptedRng;
  h: Creature;
  foe: Creature;
  comp?: Creature;
}

/** Order of play: the foe, then the companion, then the hero (initiative 20 / 12 / 1). */
function scene(opts: { companion?: string; foeActions?: ActionDef[]; compPos?: { x: number; y: number }; foeHp?: number; heroFirst?: boolean } = {}): Scene {
  const rng = new ScriptedRng(5);
  const h = hero();
  const foe = foeWith(opts.foeActions ?? [strike('smash', '9')], 4, 3, opts.foeHp);
  const comp = opts.companion ? createCompanion(requireCompanion(opts.companion), 2, undefined, opts.compPos ?? { x: 2, y: 3 }) : undefined;
  const list = [h, ...(comp ? [comp] : []), foe];
  const combat = createCombat(list, nav, rng);
  rng.queue = comp ? [1, 12, 20] : [1, 20];
  combat.begin();
  return { combat, rng, h, foe, ...(comp ? { comp } : {}) };
}

const hitHero = (s: Scene, action = 'smash'): GameEvent[] => {
  s.rng.queue = [15];
  return s.combat.execute({ type: 'action', actionId: action, targetId: 'player' });
};
const logs = (ev: GameEvent[]): string[] => ev.flatMap((e) => (e.type === 'log' ? [e.text] : []));

/** End turns until the creature `id` is active again (death saves roll on the way; `saves` are the d20s they take). */
function passTo(s: Scene, id: string, saves: number[] = []): GameEvent[] {
  const out: GameEvent[] = [];
  s.rng.queue = [...saves];
  // (Always ends the active turn first, so passTo(s, 'foe') means "the foe's next turn".)
  for (let i = 0; i < 10 && !s.combat.isOver; i++) {
    out.push(...s.combat.execute({ type: 'endTurn' }));
    if (s.combat.activeId === id) break;
  }
  return out;
}

describe('downed instead of dead', () => {
  it('with a companion in the fight the hero falls unconscious at 0 HP and the fight goes on', () => {
    const s = scene({ companion: 'blink_dog' });
    const ev = hitHero(s);
    expect(s.h.hp).toBe(0);
    expect(s.h.dead).toBe(false);
    expect(s.h.downed).toEqual({ successes: 0, failures: 0, stable: false });
    expect(s.h.conditions.map((c) => c.condition).sort()).toEqual(['prone', 'unconscious']);
    expect(ev.some((e) => e.type === 'death')).toBe(false);
    expect(ev.some((e) => e.type === 'feature' && e.id === 'downed')).toBe(true);
    expect(logs(ev)).toContain(`${s.h.name} falls!`);
    expect(s.combat.isOver).toBe(false);
  });

  it('without a companion the hero dies as before', () => {
    const s = scene();
    const ev = hitHero(s);
    expect(s.h.dead).toBe(true);
    expect(s.h.downed).toBeUndefined();
    expect(ev.some((e) => e.type === 'death')).toBe(true);
    expect(s.combat.isOver).toBe(true);
    expect(s.combat.winner).toBe('enemy');
  });

  it('a dispersed companion (not in the fight) means no fall either', () => {
    const rng = new ScriptedRng(5);
    const h = hero();
    const comp = createCompanion(requireCompanion('blink_dog'), 2, undefined, { x: 2, y: 3 });
    comp.dead = true;
    comp.hp = 0;
    const foe = foeWith([strike('smash', '9')]);
    const combat = createCombat([h, comp, foe], nav, rng);
    rng.queue = [1, 20];
    combat.begin();
    rng.queue = [15];
    combat.execute({ type: 'action', actionId: 'smash', targetId: 'player' });
    expect(h.dead).toBe(true);
    expect(combat.isOver).toBe(true);
  });

  it('damage of its whole maximum HP or more kills outright (SRD instant death)', () => {
    const s = scene({ companion: 'blink_dog', foeActions: [strike('smash', '99')] });
    hitHero(s);
    expect(s.h.dead).toBe(true);
    expect(s.combat.isOver).toBe(true);
  });

  it('Death Ward, Relentless Endurance and Last Stand still come first', () => {
    const ward = scene({ companion: 'blink_dog' });
    ward.h.resources['_deathWard'] = { name: 'Death Ward', current: 1, max: 0, refresh: 'longRest' };
    const wardRng = new ScriptedRng(5);
    const wardFoe = foeWith([strike('smash', '9')]);
    const wardCombat = createCombat([ward.h, ward.comp as Creature, wardFoe], nav, wardRng);
    wardRng.queue = [1, 12, 20];
    wardCombat.begin();
    wardRng.queue = [15];
    wardCombat.execute({ type: 'action', actionId: 'smash', targetId: 'player' });
    expect(ward.h.hp).toBe(1);
    expect(ward.h.downed).toBeUndefined();

    const rel = scene({ companion: 'blink_dog' });
    const relRng = new ScriptedRng(5);
    rel.h.resources['relentlessEndurance'] = { name: 'Relentless Endurance', current: 1, max: 1, refresh: 'longRest' };
    const relFoe = foeWith([strike('smash', '9')]);
    const relCombat = createCombat([rel.h, rel.comp as Creature, relFoe], nav, relRng);
    relRng.queue = [1, 12, 20];
    relCombat.begin();
    relRng.queue = [15];
    relCombat.execute({ type: 'action', actionId: 'smash', targetId: 'player' });
    expect(rel.h.hp).toBe(1);
    expect(rel.h.downed).toBeUndefined();

    const last = scene({ companion: 'blink_dog' });
    const lastRng = new ScriptedRng(5);
    last.h.resources['lastStand'] = { name: 'Last Stand', current: 1, max: 1, refresh: 'floor' };
    const lastFoe = foeWith([strike('smash', '9')]);
    const lastCombat = createCombat([last.h, last.comp as Creature, lastFoe], nav, lastRng);
    lastRng.queue = [1, 12, 20];
    lastCombat.begin();
    lastRng.queue = [15];
    lastCombat.execute({ type: 'action', actionId: 'smash', targetId: 'player' });
    expect(last.h.hp).toBe(1);
    expect(last.h.downed).toBeUndefined();
  });
});

describe('death saving throws', () => {
  it('10 or more is a success, below a failure', () => {
    const s = scene({ companion: 'blink_dog' });
    hitHero(s);
    passTo(s, 'foe', [12]);
    passTo(s, 'foe', [9]);
    passTo(s, 'foe', [10]);
    expect(s.h.downed).toEqual({ successes: 2, failures: 1, stable: false });
  });

  it('three successes: stable, no more rolls, still unconscious at 0', () => {
    const s = scene({ companion: 'blink_dog' });
    hitHero(s);
    const logAll: string[] = [];
    for (let round = 0; round < 3; round++) logAll.push(...logs(passTo(s, 'foe', [14])));
    expect(s.h.downed).toEqual({ successes: 3, failures: 0, stable: true });
    expect(logAll).toContain('Death save: 14, success.');
    expect(logAll.some((l) => l.includes('is stable'))).toBe(true);
    // No more rolls: a queued 1 stays unused.
    s.rng.queue = [1];
    s.combat.execute({ type: 'endTurn' });
    passTo(s, 'foe', []);
    expect(s.h.downed?.failures).toBe(0);
    expect(s.h.hp).toBe(0);
    expect(s.h.dead).toBe(false);
  });

  it('three failures kill the hero and lose the fight', () => {
    const s = scene({ companion: 'blink_dog' });
    hitHero(s);
    for (let round = 0; round < 2; round++) passTo(s, 'foe', [5]);
    expect(s.h.downed?.failures).toBe(2);
    expect(s.combat.isOver).toBe(false);
    passTo(s, 'foe', [5]);
    expect(s.h.dead).toBe(true);
    expect(s.combat.isOver).toBe(true);
    expect(s.combat.winner).toBe('enemy');
  });

  it('a natural 1 is two failures', () => {
    const s = scene({ companion: 'blink_dog' });
    hitHero(s);
    const ev = passTo(s, 'foe', [1]);
    expect(s.h.downed?.failures).toBe(2);
    expect(logs(ev)).toContain('Death save: 1, two failures.');
    passTo(s, 'foe', [9]);
    expect(s.h.dead).toBe(true);
  });

  it('a natural 20 puts the hero back on its feet at 1 HP, still prone, and it acts', () => {
    const s = scene({ companion: 'blink_dog' });
    hitHero(s);
    s.combat.execute({ type: 'endTurn' });
    s.rng.queue = [20];
    s.combat.execute({ type: 'endTurn' }); // companion ends; the hero's save comes up
    expect(s.h.hp).toBe(1);
    expect(s.h.downed).toBeUndefined();
    expect(s.h.conditions.map((c) => c.condition)).toEqual(['prone']);
    expect(s.combat.activeId).toBe('player');
  });

  it('damage while down is a failed save (area effects still reach a downed hero)', () => {
    const blast = strike('blast', '3', {
      targeting: { kind: 'point', range: 8, area: { shape: 'sphere', size: 2 } },
      attack: undefined,
      save: { ability: 'dex', dc: 99, halfOnSave: false },
    });
    const s = scene({ companion: 'blink_dog', foeActions: [strike('smash', '9'), blast] });
    hitHero(s);
    passTo(s, 'foe', [12]);
    expect(s.h.downed?.failures).toBe(0);
    s.rng.queue = [];
    const ev = s.combat.execute({ type: 'action', actionId: 'blast', point: s.h.pos });
    expect(s.h.downed?.failures).toBe(1);
    expect(ev.some((e) => e.type === 'feature' && e.id === 'deathSaveFail')).toBe(true);
    expect(s.h.dead).toBe(false);
  });

  it('a critical hit on a downed hero is two failed saves (a melee hit within 5 ft always crits)', () => {
    // With nobody left to turn the monsters on the hero, it is a target again: the blow crits and the hero is lost at once anyway.
    const s = scene({ companion: 'blink_dog' });
    hitHero(s);
    passTo(s, 'foe', [12]);
    (s.comp as Creature).conditions.push({ condition: 'petrified', rounds: null });
    s.rng.queue = [15];
    const ev = s.combat.execute({ type: 'action', actionId: 'smash', targetId: 'player' });
    expect(logs(ev).some((l) => l.includes('two failed saves'))).toBe(true);
    expect(ev.some((e) => e.type === 'attackRoll' && e.outcome === 'crit')).toBe(true);
  });
});

describe('healing a downed hero', () => {
  it('any healing wakes the hero at that many HP and resets the saves', () => {
    const s = scene({ companion: 'sphinx_of_wonder' });
    hitHero(s);
    passTo(s, 'foe', [5]);
    expect(s.h.downed?.failures).toBe(1);
    // The companion heals on its turn.
    passTo(s, 'companion');
    s.rng.queue = [4, 4];
    const ev = s.combat.execute({ type: 'action', actionId: 'spell_healing_word', targetId: 'player' });
    expect(s.h.downed).toBeUndefined();
    expect(s.h.hp).toBeGreaterThan(0);
    expect(s.h.conditions.map((c) => c.condition)).toEqual(['prone']);
    expect(ev.some((e) => e.type === 'feature' && e.id === 'getUp')).toBe(true);
    // Falling again starts with clean counters.
    passTo(s, 'foe');
    s.h.hp = 2;
    hitHero(s);
    expect(s.h.downed).toEqual({ successes: 0, failures: 0, stable: false });
  });
});

describe('monsters and the downed hero', () => {
  it('turn on the companion instead of the downed hero', () => {
    const s = scene({ companion: 'blink_dog', compPos: { x: 4, y: 4 } });
    hitHero(s);
    // The foe may not pick the downed hero as a target.
    expect(s.combat.validTargets('smash')).not.toContain('player');
    expect(s.combat.validTargets('smash')).toContain('companion');
    passTo(s, 'foe');
    const ev = runAiTurn(s.combat, nav);
    const hits = ev.flatMap((e) => (e.type === 'attackRoll' ? [e.targetId] : []));
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((t) => t === 'companion')).toBe(true);
  });
});

describe('the companion rescues the hero', () => {
  it('a healer heals at once, from where it stands', () => {
    const s = scene({ companion: 'sphinx_of_wonder', compPos: { x: 8, y: 3 } });
    hitHero(s);
    passTo(s, 'companion', [12]);
    s.rng.queue = [4, 4, 4];
    const ev = runCompanionTurn(s.combat, nav, 'guard');
    expect(s.h.downed).toBeUndefined();
    expect(s.h.hp).toBeGreaterThan(0);
    const used = ev.flatMap((e) => (e.type === 'actionUsed' ? [e.actionId] : []));
    expect(used[0]).toBe('spell_healing_word');
  });

  it('a non-healer walks over and feeds the hero a potion first', () => {
    const s = scene({ companion: 'blink_dog', compPos: { x: 9, y: 3 } });
    const potions = s.h.resources['item:potion_healing'];
    expect(potions?.current ?? 0).toBeGreaterThan(0);
    const before = potions?.current ?? 0;
    hitHero(s);
    passTo(s, 'companion', [12]);
    s.rng.queue = [3, 3, 3, 3];
    const ev = runCompanionTurn(s.combat, nav, 'guard');
    const used = ev.flatMap((e) => (e.type === 'actionUsed' ? [e.actionId] : []));
    expect(used).toContain('rouse');
    expect(Math.max(Math.abs((s.comp as Creature).pos.x - s.h.pos.x), Math.abs((s.comp as Creature).pos.y - s.h.pos.y))).toBeLessThanOrEqual(1);
    expect(s.h.downed).toBeUndefined();
    expect(s.h.hp).toBeGreaterThan(1);
    expect(s.h.resources['item:potion_healing']?.current).toBe(before - 1);
    expect(logs(ev).some((l) => l.includes('feeds you a potion'))).toBe(true);
  });

  it('without a potion the hero is roused to 1 HP, once per fight', () => {
    const s = scene({ companion: 'blink_dog', compPos: { x: 2, y: 3 } });
    (s.h.resources['item:potion_healing'] as { current: number }).current = 0;
    hitHero(s);
    passTo(s, 'companion', [12]);
    const ev = runCompanionTurn(s.combat, nav, 'close');
    expect(s.h.hp).toBe(1);
    expect(s.h.downed).toBeUndefined();
    expect(logs(ev).some((l) => l.includes('rouses you'))).toBe(true);
    // Down again: the second rouse without a potion is not possible.
    passTo(s, 'foe');
    hitHero(s);
    expect(s.h.downed).toBeDefined();
    passTo(s, 'companion', [12]);
    expect(s.combat.canUse('rouse').ok).toBe(false);
    const ev2 = runCompanionTurn(s.combat, nav, 'close');
    expect(ev2.some((e) => e.type === 'actionUsed' && e.actionId === 'rouse')).toBe(false);
    expect(s.h.downed).toBeDefined();
  });

  it('rescue outranks the Guard stance', () => {
    const s = scene({ companion: 'blink_dog', compPos: { x: 7, y: 3 } });
    (s.h.resources['item:potion_healing'] as { current: number }).current = 0;
    hitHero(s);
    passTo(s, 'companion', [12]);
    runCompanionTurn(s.combat, nav, 'guard');
    expect(s.h.downed).toBeUndefined();
  });
});

describe('the end of the fight with the hero down', () => {
  it('the companion dispersing while the hero is down loses the fight (nobody is left)', () => {
    const s = scene({ companion: 'blink_dog', compPos: { x: 4, y: 4 }, foeActions: [strike('smash', '9'), strike('slam', '99')] });
    hitHero(s);
    expect(s.combat.isOver).toBe(false);
    passTo(s, 'foe', [12]);
    s.rng.queue = [15];
    const ev = s.combat.execute({ type: 'action', actionId: 'slam', targetId: 'companion' });
    expect(s.comp?.dead).toBe(true);
    expect(ev.some((e) => e.type === 'death' && e.creatureId === 'player')).toBe(true);
    expect(s.h.dead).toBe(true);
    expect(s.combat.isOver).toBe(true);
    expect(s.combat.winner).toBe('enemy');
  });

  it('the companion killing the last enemy leaves the hero up at 1 HP', () => {
    const s = scene({ companion: 'blink_dog', compPos: { x: 4, y: 4 }, foeHp: 3 });
    hitHero(s);
    passTo(s, 'companion', [12]);
    s.rng.queue = [20, 20, 20, 20, 20, 20];
    const bite = (s.comp as Creature).actions.find((a) => a.id === 'bite');
    expect(bite).toBeDefined();
    s.combat.execute({ type: 'action', actionId: 'bite', targetId: 'foe' });
    expect(s.combat.isOver).toBe(true);
    expect(s.combat.winner).toBe('player');
    expect(s.h.hp).toBe(1);
    expect(s.h.downed).toBeUndefined();
    expect(s.h.dead).toBe(false);
  });
});

describe('a whole fight with the hero down', () => {
  it('the party driver (the harness loop) plays it through: the hero falls, the companion rouses it, the fight ends', async () => {
    const { createPartyDriver } = await import('./party');
    const rng = new ScriptedRng(11);
    const h = hero(3, 3, 2);
    (h.resources['item:potion_healing'] as { current: number }).current = 0;
    const comp = createCompanion(requireCompanion('blink_dog'), 2, undefined, { x: 2, y: 3 });
    const foe = foeWith([strike('smash', '9', { attack: { bonus: 40 } })], 5, 3, 90);
    const combat = createCombat([h, comp, foe], nav, rng);
    const driver = createPartyDriver('close');
    const events: GameEvent[] = [...combat.begin()];
    for (let i = 0; i < 400 && !combat.isOver; i++) events.push(...driver.playTurn(combat, nav));
    expect(events.some((e) => e.type === 'feature' && e.id === 'downed')).toBe(true);
    expect(combat.isOver).toBe(true);
    // Whatever the dice did, a hero only ends dead after three failed saves, a dispersed companion, or a huge blow.
    if (h.dead) expect(events.some((e) => e.type === 'death' && e.creatureId === 'player')).toBe(true);
    else expect(h.hp).toBeGreaterThan(0);
  });
});

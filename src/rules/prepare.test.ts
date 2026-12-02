import { describe, expect, it } from 'vitest';
import { rangerBuild } from '../balance/builds';
import type { CombatApi, Creature, GameEvent, GridPos, MonsterDef, PlayerCharacter } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { applyLevelUp, createCharacter, previewLevelUp, suggestedLevelChoices, toCreature } from './character';
import { createCombat } from './combat';
import { makeExpertPolicy } from './expertPolicy';
import { runTurnWith } from './ai';
import { instantiateMonster } from './monster';
import { autoPrepare, canPrepare, prepOptions, prepareSpell, preparedPlanner, smartPrep, type PrepEntry } from './prepare';
import { longRest } from './character';
import { slotCounts } from './slots';
import { concentratingOn } from './spells';
import { ScriptedRng, makeBuild } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

/** HOUSE RULE (Prepared Hunter): conjure spells and buffs cast before the fight, taking effect as it starts at no action cost. */
function ranger(level: number): PlayerCharacter {
  let p = createCharacter(rangerBuild('a'));
  while (p.level < level && previewLevelUp(p)) p = applyLevelUp(p, suggestedLevelChoices(p));
  return p;
}
const nav = createOpenRoomNav(24, 9);
const wolf = MONSTERS.find((m) => m.id === 'wolf') as MonsterDef;
const at = (x: number, y: number): GridPos => ({ x, y });
const slot = (pc: PlayerCharacter, level: number): number => pc.resources[`slot${level}`]?.current ?? 0;

function foes(n: number, boss = false): Creature[] {
  return Array.from({ length: n }, (_, i) => {
    const c = instantiateMonster(wolf, `f${i}`, at(14 + (i % 2), 3 + i));
    c.ac = 1;
    c.maxHp = c.hp = 400;
    c.actions = [];
    c.speed = 0;
    if (boss && i === 0) c.resources['_boss'] = { name: 'boss', current: 1, max: 1, refresh: 'longRest' };
    return c;
  });
}
const used = (ev: GameEvent[]): string[] => ev.flatMap((e) => (e.type === 'actionUsed' && e.creatureId === 'player' ? [e.actionId] : []));
const logs = (ev: GameEvent[]): string[] => ev.filter((e): e is Extract<GameEvent, { type: 'log' }> => e.type === 'log').map((e) => e.text);

function prepared(pc: PlayerCharacter, ...ids: string[]): { pc: PlayerCharacter; list: PrepEntry[] } {
  let cur = pc;
  let list: PrepEntry[] = [];
  for (const id of ids) {
    const r = prepareSpell(cur, list, id);
    if ('error' in r || 'confirm' in r) throw new Error(JSON.stringify(r));
    cur = r.pc;
    list = r.prepared;
  }
  return { pc: cur, list };
}

function start(pc: PlayerCharacter, list: PrepEntry[], monsters: Creature[], opts: { surprised?: string[]; ambush?: boolean } = {}) {
  const hero = toCreature(pc, at(3, 4));
  hero.maxHp = hero.hp = 400;
  const rng = new ScriptedRng(3);
  rng.queue = [1, 20, 20, 20];
  const combat = createCombat([hero, ...monsters], nav, rng);
  const ev = combat.begin({
    ...(opts.surprised ? { surprised: opts.surprised } : {}),
    ...(opts.ambush ? { heroUnseen: true, ambush: true } : {}),
    ...(list.length > 0 ? { precast: preparedPlanner(list) } : {}),
  });
  return { combat, hero, ev };
}

describe('preparing out of combat', () => {
  it('only the Ranger has the feature; its buttons are the spells it has slots for', () => {
    expect(canPrepare(ranger(5))).toBe(true);
    expect(canPrepare(createCharacter(makeBuild()))).toBe(false);
    expect(prepOptions(createCharacter(makeBuild()), [])).toEqual([]);
    expect(prepOptions(ranger(5), []).map((o) => o.spellId)).toEqual(['call_wild_spirit', 'barkskin', 'aid', 'longstrider']);
    expect(prepOptions(ranger(13), []).map((o) => o.spellId)).toEqual(['call_elemental_spirit', 'conjure_woodland_beings', 'call_glimmer_spirit', 'call_thicket_spirit', 'conjure_animals', 'call_wild_spirit', 'barkskin', 'aid', 'longstrider']);
  });

  it('spends the slot at once (the lowest that fits) and lists the spell as prepared', () => {
    const pc = ranger(9);
    const before = slot(pc, 3);
    const r = prepareSpell(pc, [], 'conjure_animals');
    if (!('pc' in r)) throw new Error('expected a cast');
    expect(slot(r.pc, 3)).toBe(before - 1);
    expect(slot(pc, 3)).toBe(before); // pure
    expect(r.prepared).toEqual([{ spellId: 'conjure_animals', slotLevel: 3 }]);
    expect(prepOptions(r.pc, r.prepared).find((o) => o.spellId === 'conjure_animals')).toMatchObject({ prepared: true, enabled: false });
  });

  it('refuses a second cast of the same spell, and a spell with no slot', () => {
    const { pc, list } = prepared(ranger(9), 'conjure_animals');
    expect(prepareSpell(pc, list, 'conjure_animals')).toEqual({ error: 'Already prepared' });
    let spent = pc;
    spent = { ...spent, resources: { ...spent.resources, slot3: { ...spent.resources['slot3']!, current: 0 } } };
    expect(prepareSpell(spent, [], 'conjure_animals')).toEqual({ error: 'No spell slots left' });
  });

  it('a second concentration spell asks first (its slot is lost), and replaces the first when confirmed', () => {
    const { pc, list } = prepared(ranger(13), 'conjure_animals');
    expect(prepareSpell(pc, list, 'conjure_woodland_beings')).toEqual({ confirm: 'Conjure Animals' });
    const r = prepareSpell(pc, list, 'conjure_woodland_beings', { replace: true });
    if (!('pc' in r)) throw new Error('expected a cast');
    expect(r.prepared.map((p) => p.spellId)).toEqual(['conjure_woodland_beings']);
    expect(r.replaced).toBe('Conjure Animals');
    expect(slot(r.pc, 3)).toBe(slot(pc, 3)); // no refund
    // A buff is not a concentration spell: no question.
    const buff = prepareSpell(pc, list, 'barkskin');
    expect('pc' in buff && buff.prepared.map((p) => p.spellId)).toEqual(['conjure_animals', 'barkskin']);
  });

  it('a long rest restores the slots (the floor state drops the list; see the game test)', () => {
    const { pc } = prepared(ranger(9), 'conjure_animals');
    expect(slot(longRest(pc), 3)).toBe(pc.resources['slot3']!.max);
  });
});

describe('taking effect as the fight starts', () => {
  it('casts before Initiative at no action cost and no further slot, then logs one line', () => {
    const { pc, list } = prepared(ranger(9), 'conjure_animals', 'barkskin');
    const slots = slotCounts(pc.resources).map((s) => s.current);
    const { combat, hero, ev } = start(pc, list, foes(2));
    expect(used(ev)).toEqual(['spell_conjure_animals', 'spell_barkskin']);
    expect(logs(ev)).toContain('Prepared: Conjure Animals, Barkskin.');
    const iAct = ev.findIndex((e) => e.type === 'actionUsed');
    expect(iAct).toBeGreaterThanOrEqual(0);
    expect(iAct).toBeLessThan(ev.findIndex((e) => e.type === 'combatStart'));
    expect(concentratingOn(hero)).toBe('Conjure Animals');
    expect(hero.ac).toBeGreaterThanOrEqual(17);
    expect(slotCounts(hero.resources).map((s) => s.current)).toEqual(slots);
    // The hero has its full turn when it comes.
    while (combat.activeId !== 'player') combat.execute({ type: 'endTurn' });
    expect(combat.turn.actionUsed).toBe(false);
    expect(combat.turn.bonusUsed).toBe(false);
  });

  it('places the pack by the enemy cluster in range and line of sight, else as far forward as it reaches', () => {
    const { pc, list } = prepared(ranger(9), 'conjure_animals');
    const near = start(pc, list, foes(2));
    const pack = near.ev.find((e) => e.type === 'actionUsed' && e.actionId === 'spell_conjure_animals') as Extract<GameEvent, { type: 'actionUsed' }>;
    expect(pack.point).toBeDefined();
    expect(Math.max(Math.abs((pack.point as GridPos).x - 14), Math.abs((pack.point as GridPos).y - 3))).toBeLessThanOrEqual(2);
    // An enemy out of range (24 wide room, enemy at x 22): the farthest legal cell toward it.
    const far = foes(1);
    far[0]!.pos = at(22, 4);
    const f = start(pc, list, far);
    const p2 = (f.ev.find((e) => e.type === 'actionUsed' && e.actionId === 'spell_conjure_animals') as Extract<GameEvent, { type: 'actionUsed' }>).point as GridPos;
    expect(p2.x).toBeGreaterThanOrEqual(13);
  });

  it('the bot does not recast the conjuration in turn 1', () => {
    const { pc, list } = prepared(ranger(9), 'conjure_animals');
    const { combat } = start(pc, list, foes(3));
    while (combat.activeId !== 'player') combat.execute({ type: 'endTurn' });
    const policy = makeExpertPolicy();
    const ev = runTurnWith(combat as CombatApi, (cb) => policy(cb, nav));
    expect(used(ev)).not.toContain('spell_conjure_animals');
  });

  it('still applies when the hero is Surprised (it was already cast)', () => {
    const { pc, list } = prepared(ranger(9), 'conjure_animals');
    const { hero, ev, combat } = start(pc, list, foes(2), { surprised: ['player'] });
    expect(used(ev)).toContain('spell_conjure_animals');
    expect(concentratingOn(hero)).toBe('Conjure Animals');
    expect(combat.surprised).toContain('player');
  });

  it('comes before the Ambush turn, which still opens with the hero acting alone', () => {
    const { pc, list } = prepared(ranger(9), 'conjure_animals');
    const { combat, ev } = start(pc, list, foes(2), { ambush: true });
    const iCast = ev.findIndex((e) => e.type === 'actionUsed' && e.actionId === 'spell_conjure_animals');
    const iStrike = logs(ev).indexOf('You strike from hiding.');
    expect(iCast).toBeGreaterThanOrEqual(0);
    expect(iStrike).toBeGreaterThanOrEqual(0);
    expect(ev.findIndex((e) => e.type === 'log' && e.text === 'You strike from hiding.')).toBeGreaterThan(iCast);
    expect(combat.ambushTurn).toBe(true);
    expect(combat.activeId).toBe('player');
    expect(combat.turn.actionUsed).toBe(false);
  });

  it('a fight with nothing prepared is unchanged', () => {
    const { ev, hero } = start(ranger(9), [], foes(2));
    expect(used(ev)).toEqual([]);
    expect(concentratingOn(hero)).toBeNull();
  });
});

describe('what the bot and the harness prepare (Smart)', () => {
  it('nothing for an easy fight', () => {
    expect(smartPrep(ranger(13), foes(1))).toEqual([]);
    expect(smartPrep(ranger(13), foes(2))).toEqual([]);
  });

  it('a hard fight (three enemies): one concentration spell and the buffs worth a slot, keeping a top slot back', () => {
    const pc = ranger(13);
    const plan = smartPrep(pc, foes(3));
    expect(plan.filter((id) => id.startsWith('conjure'))).toEqual(['conjure_animals']); // a bow hero: no Woodland Beings
    const top = Math.max(...slotCounts(pc.resources).map((s) => s.level));
    const r = autoPrepare(pc, [], foes(3));
    expect(slot(r.pc, top)).toBeGreaterThanOrEqual(1);
    expect(r.prepared.filter((p) => ['conjure_animals', 'conjure_woodland_beings'].includes(p.spellId))).toHaveLength(1);
  });

  it('the boss fight spends the reserve too', () => {
    const pc = ranger(13);
    const top = Math.max(...slotCounts(pc.resources).map((s) => s.level));
    const boss = autoPrepare(pc, [], foes(1, true));
    const plain = autoPrepare(pc, [], foes(3));
    expect(boss.prepared.length).toBeGreaterThanOrEqual(1);
    expect(slot(boss.pc, top)).toBeLessThanOrEqual(slot(plain.pc, top));
  });

  it('prefers Conjure Elemental against a boss once the Ranger has the slot', () => {
    expect(smartPrep(ranger(17), foes(1, true))[0]).toBe('conjure_elemental');
  });

  it('only a hero with the feature prepares', () => {
    expect(smartPrep(createCharacter(makeBuild()), foes(3))).toEqual([]);
  });
});

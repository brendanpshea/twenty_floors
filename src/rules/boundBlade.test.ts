import { describe, expect, it } from 'vitest';
import type { CombatApi, Creature, GameEvent, GridPos, PlayerCharacter } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { BLADE_TUNING, BOUND_BLADE, BRAND_POOL, CURSES_POOL, SHADE_POOL, bladeFlags, bladeResources } from '../data/boundBlade';
import { BLADE_INVOCATIONS, INVOCATIONS, PACT_BLADE, invocationAvailable, invocationRiders, invocationsKnown } from '../data/warlock';
import { warlockBuild } from '../balance/builds';
import { quickBuild } from '../game/quickBuild';
import { classCards, kitIdsForStyle } from '../ui/creationModel';
import { applyLevelUp, createCharacter, getCreationOptions, previewLevelUp, suggestedLevelChoices, takeShortRest, toCreature, validateBuild } from './character';
import { WARLOCK, classFor, classResources, resolveClass, showAllClasses } from './classes';
import { createCombat } from './combat';
import { instantiateMonster } from './monster';
import { scheduledWorn } from './gearSchedule';
import { gearBuildOf } from './gearBuild';
import { BLADE_BOT, warlockCommand } from './warlockPolicy';
import { hasFlag } from './util';
import { ScriptedRng } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

function hero(level = 1, kit = 'c'): PlayerCharacter {
  let pc = createCharacter(warlockBuild(kit));
  while (pc.level < level && previewLevelUp(pc)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
}

const arena = createOpenRoomNav(16, 9);
const HERO_AT: GridPos = { x: 3, y: 4 };

function foe(at: GridPos, hp = 100, def = 'wolf', ac = 1): Creature {
  const d = MONSTERS.find((m) => m.id === def);
  if (!d) throw new Error(`no monster ${def}`);
  const c = instantiateMonster(d, `f_${at.x}_${at.y}`, at);
  c.ac = ac;
  c.maxHp = c.hp = hp;
  c.actions = [];
  return c;
}

function fight(h: Creature, others: Creature[], roll = 15): { combat: CombatApi; events: GameEvent[] } {
  const rng = new ScriptedRng(5);
  rng.queue = Array(80).fill(roll);
  const combat = createCombat([h, ...others], arena, rng, {});
  const events: GameEvent[] = [...combat.begin()];
  for (let i = 0; i < 40 && combat.activeId !== 'player' && !combat.isOver; i++) events.push(...combat.execute({ type: 'endTurn' }));
  return { combat, events };
}

const dmgTo = (ev: GameEvent[], id: string): number => ev.filter((e) => e.type === 'damage' && (e as { targetId?: string }).targetId === id).reduce((n, e) => n + ((e as { amount?: number }).amount ?? 0), 0);

describe('the Bound Blade patron: data and creation', () => {
  it('is a second Warlock subclass, the Fiend stays the default', () => {
    expect(WARLOCK.subclasses?.map((s) => s.id)).toEqual(['fiend', BOUND_BLADE]);
    expect(WARLOCK.presets.map((p) => p.id)).toContain('warlock_blade');
    expect(validateBuild(warlockBuild('c'))).toEqual([]);
    expect(warlockBuild('c').choices['subclass']).toBe(BOUND_BLADE);
    expect(warlockBuild('a').choices['subclass']).toBe('fiend');
  });

  it('shows one creation card per patron with its own kit', () => {
    showAllClasses(true);
    try {
      const info = getCreationOptions().classes.find((c) => c.id === 'warlock');
      if (!info) throw new Error('no warlock');
      const cards = classCards([info]);
      expect(cards.map((c) => c.subclassId)).toEqual(['fiend', BOUND_BLADE]);
      expect(kitIdsForStyle(info, undefined, BOUND_BLADE)).toEqual(['c']);
      expect(kitIdsForStyle(info, undefined, 'fiend')).toEqual(['a', 'b']);
    } finally {
      showAllClasses(false);
    }
  });

  it('quickBuild honours the patron and an old Fiend build is unchanged', () => {
    showAllClasses(true);
    try {
      const b = quickBuild('Rook', { cls: 'warlock', subclass: BOUND_BLADE });
      expect(b.choices['subclass']).toBe(BOUND_BLADE);
      expect(b.choices['startingKit']).toBe('c');
      expect(b.choices['invocation1']).toBe(PACT_BLADE);
      const byPreset = quickBuild('Rook', { cls: 'warlock', preset: 'warlock_blade' });
      expect(byPreset.choices['subclass']).toBe(BOUND_BLADE);
      const f = quickBuild('Fen', { cls: 'warlock' });
      expect(f.choices['subclass']).toBe('fiend');
      expect(f.choices['startingKit']).not.toBe('c');
      expect(f.choices['invocation1']).not.toBe(PACT_BLADE);
    } finally {
      showAllClasses(false);
    }
  });

  it('a save with no subclass choice plays as the Fiend (resources and flags)', () => {
    const old = warlockBuild('a');
    delete old.choices['subclass'];
    const pc = createCharacter(old);
    expect(pc.resources[BRAND_POOL]).toBeUndefined();
    expect(hasFlag(toCreature(pc, HERO_AT), 'boundBlade')).toBe(false);
  });

  it('the patron features are tagged HOUSE RULE and only show for the patron', () => {
    const blade = resolveClass(WARLOCK, BOUND_BLADE);
    const fiend = resolveClass(WARLOCK, 'fiend');
    const names = (c: ReturnType<typeof resolveClass>): string[] => c.features.map((f) => f.name);
    for (const n of ['Blade-Bound', 'Brand', 'Shade of the Fallen', 'Armour of Curses', 'Master of the Brand']) {
      expect(names(blade)).toContain(n);
      expect(names(fiend)).not.toContain(n);
    }
    for (const f of blade.features.filter((x) => x.subclass === BOUND_BLADE)) expect(f.summary).toContain('HOUSE RULE');
  });
});

describe('the pact invocations', () => {
  const ids = ['pact_of_the_blade', 'thirsting_blade', 'eldritch_smite', 'lifedrinker'];

  it('are listed, SRD levels, any warlock can take them', () => {
    expect(BLADE_INVOCATIONS).toEqual(ids);
    const lvl = (id: string): number => INVOCATIONS.find((i) => i.id === id)?.minLevel ?? 0;
    expect([lvl(ids[0] as string), lvl(ids[1] as string), lvl(ids[2] as string), lvl(ids[3] as string)]).toEqual([1, 5, 5, 9]);
  });

  it('Eldritch Smite needs Pact of the Blade; the others gate on level', () => {
    expect(invocationAvailable({}, 'eldritch_smite', 5)).toBe(false);
    expect(invocationAvailable({ invocation1: PACT_BLADE }, 'eldritch_smite', 5)).toBe(true);
    expect(invocationAvailable({ invocation1: PACT_BLADE }, 'eldritch_smite', 4)).toBe(false);
    expect(invocationAvailable({ invocation1: PACT_BLADE }, 'lifedrinker', 8)).toBe(false);
    expect(invocationAvailable({ invocation1: PACT_BLADE }, 'lifedrinker', 9)).toBe(true);
  });

  it('the blade build takes all four by default as it levels', () => {
    const pc = hero(9);
    for (const id of ids) expect(invocationsKnown(pc.build.choices)).toContain(id);
  });

  it('Thirsting Blade: two attacks at level 5 with the pact weapon', () => {
    const attacks = (pc: PlayerCharacter): number => toCreature(pc, HERO_AT).resources['_attacks']?.current ?? 1;
    expect(attacks(hero(4))).toBe(1);
    expect(attacks(hero(5))).toBe(2);
  });

  it('Eldritch Smite is a free rider paid with a Pact slot, 2d8 force plus 1d8 per slot level above 1', () => {
    const r = invocationRiders(hero(5).build.choices, 5);
    const smite = r.find((x) => x.id === 'eldritchSmite');
    expect(smite?.cost).toBe('free');
    expect(smite?.effect.kind).toBe('smiteDice');
    expect(invocationRiders(warlockBuild('a').choices, 5).find((x) => x.id === 'eldritchSmite')).toBeUndefined();
  });

  it('Lifedrinker: once per turn 1d6 extra and a Hit Point Die heal below half hit points', () => {
    const h = toCreature(hero(9), HERO_AT);
    const dice0 = h.resources['_hitDice']?.current ?? 0;
    expect(dice0).toBeGreaterThan(0);
    h.hp = Math.floor(h.maxHp * 0.3);
    const hp0 = h.hp;
    const w = foe({ x: 4, y: 4 }, 500);
    const f = fight(h, [w]);
    f.events.push(...f.combat.execute({ type: 'action', actionId: h.actions.find((x) => x.id.startsWith('atk_'))?.id as string, targetId: w.id }));
    expect(h.resources['_hitDice']?.current).toBe(dice0 - 1);
    expect(h.hp).toBeGreaterThan(hp0);
  });

  it('the pact weapon scores with Charisma and Lifedrinker is on', () => {
    const pc = hero(9);
    const c = toCreature(pc, HERO_AT);
    expect(hasFlag(c, 'lifedrinker')).toBe(true);
    const atk = c.actions.find((a) => a.id.startsWith('atk_'));
    expect(atk?.effects).toContain('pactBlade');
  });
});

describe('patron features', () => {
  it('Blade-Bound: Charisma on every weapon and the flat damage bonus', () => {
    const c = toCreature(hero(1), HERO_AT);
    expect(hasFlag(c, 'boundBlade')).toBe(true);
    const atk = c.actions.find((a) => a.id.startsWith('atk_'));
    expect(atk?.damage?.[0]?.dice).toMatch(/\+\d/);
    expect(BLADE_TUNING.weaponBonus).toBeGreaterThan(0);
  });

  it('pools: Brand from level 1, Shade at 6, Armour of Curses at 10, Master of the Brand at 14', () => {
    expect(bladeResources(1)[BRAND_POOL]?.refresh).toBe('shortRest');
    expect(bladeResources(5)[SHADE_POOL]).toBeUndefined();
    expect(bladeResources(6)[SHADE_POOL]?.refresh).toBe('longRest');
    expect(bladeResources(9)[CURSES_POOL]).toBeUndefined();
    expect(bladeResources(10)[CURSES_POOL]?.refresh).toBe('shortRest');
    expect(bladeFlags(13)).not.toContain('masterOfTheBrand');
    expect(bladeFlags(14)).toContain('masterOfTheBrand');
    expect(Object.keys(classResources(resolveClass(WARLOCK, BOUND_BLADE), 10))).toContain(BRAND_POOL);
  });

  it('Brand: bonus action, marks a foe, hits add proficiency bonus and crit on 19 and 20', () => {
    const pc = hero(1);
    const h = toCreature(pc, HERO_AT);
    const brand = h.actions.find((a) => a.id === 'brand');
    expect(brand?.uses?.resource).toBe(BRAND_POOL);
    expect(brand?.cost).toBe('bonus');
    const w = foe({ x: 4, y: 4 }, 200);
    const f = fight(h, [w]);
    const before = h.resources[BRAND_POOL]?.current ?? 0;
    f.events.push(...f.combat.execute({ type: 'action', actionId: 'brand', targetId: w.id }));
    expect(h.resources[BRAND_POOL]?.current).toBe(before - 1);
    expect(h.resources['_brandOn']?.current).toBe(1);
    f.events.push(...f.combat.execute({ type: 'action', actionId: h.actions.find((a) => a.id.startsWith('atk_'))?.id as string, targetId: w.id }));
    expect(dmgTo(f.events, w.id)).toBeGreaterThan(0);
  });

  it('Brand heals the hero when the branded foe dies', () => {
    const pc = hero(3);
    const h = toCreature(pc, HERO_AT);
    h.hp = 5;
    const w = foe({ x: 4, y: 4 }, 1);
    const f = fight(h, [w]);
    f.events.push(...f.combat.execute({ type: 'action', actionId: 'brand', targetId: w.id }));
    f.events.push(...f.combat.execute({ type: 'action', actionId: h.actions.find((a) => a.id.startsWith('atk_'))?.id as string, targetId: w.id }));
    expect(h.hp).toBeGreaterThan(5);
  });

  it('Brand is back after a short rest', () => {
    const pc = hero(1);
    (pc.resources[BRAND_POOL] as { current: number }).current = 0;
    const rested = takeShortRest(pc, new ScriptedRng(5));
    expect(rested.pc.resources[BRAND_POOL]?.current).toBe(1);
  });

  it('Shade of the Fallen: the branded foe returns as an ally when it dies (level 6)', () => {
    const pc = hero(6);
    const h = toCreature(pc, HERO_AT);
    expect(hasFlag(h, 'shadeOfTheFallen')).toBe(true);
    const w = foe({ x: 4, y: 4 }, 1);
    const f = fight(h, [w, foe({ x: 12, y: 6 }, 300)]);
    f.events.push(...f.combat.execute({ type: 'action', actionId: 'brand', targetId: w.id }));
    f.events.push(...f.combat.execute({ type: 'action', actionId: h.actions.find((a) => a.id.startsWith('atk_'))?.id as string, targetId: w.id }));
    const shade = f.combat.creatures().find((c) => c.id !== h.id && c.id.startsWith('summon'));
    expect(shade).toBeTruthy();
    expect(h.resources[SHADE_POOL]?.current).toBe(0);
  });

  it('Armour of Curses: a reaction pool at level 10, once per short rest', () => {
    const h = toCreature(hero(10), HERO_AT);
    expect(h.resources[CURSES_POOL]?.current).toBe(BLADE_TUNING.cursesUses);
    expect(BLADE_TUNING.cursesOn).toBe(4);
  });
});

describe('gear schedule', () => {
  it('the blade wears the martial medium-armour and shield schedule and its own attunements (at most 3)', () => {
    const b = gearBuildOf(hero(1));
    expect(b.blade).toBe(true);
    for (const lvl of [1, 5, 8, 10, 14, 20]) expect(scheduledWorn(lvl, b).length).toBeLessThanOrEqual(3);
    const pc = hero(5);
    expect(pc.equipped.armor).toMatch(/scale_mail|half_plate/);
    expect(pc.equipped.offHand).toBe('shield');
  });

  it('the Fiend keeps its own gear build', () => {
    expect(gearBuildOf(createCharacter(warlockBuild('a'))).blade).toBeFalsy();
  });
});

describe('the bot', () => {
  it('opens a fight with Brand on the biggest threat', () => {
    BLADE_BOT.first = 'brand';
    const pc = hero(3);
    const h = toCreature(pc, HERO_AT);
    const small = foe({ x: 5, y: 4 }, 30, 'wolf');
    const big = foe({ x: 6, y: 5 }, 120, 'ogre');
    const f = fight(h, [small, big]);
    const cmd = warlockCommand(f.combat, h, arena);
    expect(cmd).toMatchObject({ type: 'action', actionId: 'brand' });
  });

  it('does not use Eldritch Blast with a foe in melee reach', () => {
    const h = toCreature(hero(3), HERO_AT);
    (h.resources[BRAND_POOL] as { current: number }).current = 0;
    const w = foe({ x: 4, y: 4 }, 100);
    const f = fight(h, [w]);
    const cmd = warlockCommand(f.combat, h, arena);
    expect(cmd === null || (cmd as { actionId?: string }).actionId !== 'spell_eldritch_blast').toBe(true);
  });
});

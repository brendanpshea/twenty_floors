import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import type { ActionDef, Command, Creature, GridPos, NavGrid, PlayerCharacter } from '../core/types';
import { createCharacter, toCreature } from './character';
import { createCombat } from './combat';
import { hasCondition } from './conditions';
import { instantiateMonster } from './monster';
import { addTimedEffect } from './passives';
import { runAiTurn } from './ai';
import { FLIGHT } from './flight';
import { makeBuild, melee, mon } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

const nav = createOpenRoomNav(14, 10);
const flyerPc = (): PlayerCharacter => addTimedEffect(createCharacter(makeBuild()), { id: 'fly', name: 'Flight', passives: [], fightsLeft: 1, hover: true });
const bow: ActionDef = { id: 'bow', name: 'bow', description: 'bow', cost: 'action', targeting: { kind: 'creature', melee: false, range: 8 }, attack: { bonus: 4 }, damage: [{ dice: '1d6', type: 'piercing' }] };

function arena(opts: { foe?: Partial<Parameters<typeof mon>[0]>; foeAt?: GridPos; navGrid?: NavGrid; extra?: Creature[]; hero?: PlayerCharacter; seed?: number } = {}) {
  const hero = toCreature(opts.hero ?? flyerPc(), { x: 4, y: 4 });
  hero.speed = 6;
  const foe = instantiateMonster(mon({ id: 'ogre', name: 'ogre', hp: 200, ac: 5, ...opts.foe }), 'ogre', opts.foeAt ?? { x: 5, y: 4 });
  const combat = createCombat([hero, ...(opts.extra ?? []), foe], opts.navGrid ?? nav, new Rng(opts.seed ?? 7), {});
  combat.begin();
  for (let i = 0; i < 12 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
  return { hero, foe, combat };
}
type Arena = ReturnType<typeof arena>;
const up = (combat: Arena['combat']): void => void combat.execute({ type: 'action', actionId: 'take_off' });
const meleeId = (hero: Creature): string => (hero.actions.find((a) => a.targeting.kind === 'creature' && a.targeting.melee && !a.targeting.friendly && a.attack) as ActionDef).id;

describe('aloft: melee reach', () => {
  it('a grounded melee foe cannot be struck by an aloft hero, nor strike it', () => {
    const { hero, foe, combat } = arena();
    const strike = meleeId(hero);
    expect(combat.validTargets(strike)).toContain(foe.id);
    up(combat);
    expect(hero.resources['_aloft']).toBeDefined();
    expect(combat.validTargets(strike)).not.toContain(foe.id);
    const hp = hero.hp;
    combat.execute({ type: 'endTurn' });
    expect(combat.activeId).toBe(foe.id);
    expect(combat.validTargets('slash')).not.toContain('player');
    runAiTurn(combat, nav);
    expect(hero.hp).toBe(hp);
  });

  it('attackers with reach 10 ft, or flying ones, can reach an aloft hero', () => {
    const reach = arena({ foe: { actions: [melee('pike', 5, '1d8', { targeting: { kind: 'creature', melee: true, range: 2 } })] }, foeAt: { x: 6, y: 4 } });
    up(reach.combat);
    reach.combat.execute({ type: 'endTurn' });
    expect(reach.combat.validTargets('pike')).toContain('player');
    const flier = arena();
    flier.foe.resources['_flying'] = { name: 'f', current: 1, max: 0, refresh: 'longRest' };
    up(flier.combat);
    flier.combat.execute({ type: 'endTurn' });
    expect(flier.combat.validTargets('slash')).toContain('player');
  });

  it('ranged attacks work against an aloft hero', () => {
    const { foe, combat } = arena({ foe: { actions: [bow] }, foeAt: { x: 8, y: 4 } });
    up(combat);
    combat.execute({ type: 'endTurn' });
    expect(combat.activeId).toBe(foe.id);
    expect(combat.validTargets('bow')).toContain('player');
  });

  it('the hero aloft can still shoot a grounded foe', () => {
    const { hero, foe, combat } = arena();
    up(combat);
    const ranged = hero.actions.find((a) => a.targeting.kind === 'creature' && !a.targeting.melee && !a.targeting.friendly && a.attack);
    if (ranged) expect(combat.validTargets(ranged.id)).toContain(foe.id);
  });
});

describe('aloft: opportunity attacks', () => {
  it('a mover aloft draws no opportunity attack from a grounded melee foe; a grounded one does', () => {
    let grounded = false;
    for (let seed = 1; seed < 40 && !grounded; seed++) {
      const a = arena({ seed });
      const before = a.hero.hp;
      a.combat.execute({ type: 'move', path: [{ x: 3, y: 4 }] });
      grounded = a.hero.hp < before;
    }
    expect(grounded).toBe(true);
    for (let seed = 1; seed < 40; seed++) {
      const a = arena({ seed });
      up(a.combat);
      const before = a.hero.hp;
      a.combat.execute({ type: 'move', path: [{ x: 3, y: 4 }] });
      expect(a.hero.hp).toBe(before);
    }
  });
});

describe('aloft: falling', () => {
  it('losing flight drops the hero: 1d6 and Prone', () => {
    const { hero, combat } = arena();
    up(combat);
    const hp = hero.hp;
    delete hero.resources['_hover'];
    combat.execute({ type: 'action', actionId: 'dodge' });
    expect(hero.resources['_aloft']).toBeUndefined();
    expect(hasCondition(hero, 'prone')).toBe(true);
    expect(hp - hero.hp).toBeGreaterThanOrEqual(1);
    expect(hp - hero.hp).toBeLessThanOrEqual(6);
  });

  it('a creature that cannot fly cannot take off', () => {
    const wl = arena({ hero: createCharacter(makeBuild()) });
    expect(wl.combat.canUse('take_off').ok).toBe(false);
  });
});

describe('aloft: low ceilings', () => {
  const low = createOpenRoomNav(14, 10, { lowCeiling: (p) => p.x >= 8 });
  it('Take Off is refused under a low ceiling, and moving under one lands the flier', () => {
    const a = arena({ navGrid: low, foeAt: { x: 1, y: 1 } });
    a.hero.pos = { x: 9, y: 4 };
    expect(a.combat.canUse('take_off').ok).toBe(false);
    a.hero.pos = { x: 7, y: 4 };
    expect(a.combat.canUse('take_off').ok).toBe(true);
    up(a.combat);
    a.combat.execute({ type: 'move', path: [{ x: 8, y: 4 }] });
    expect(a.hero.resources['_aloft']).toBeUndefined();
  });

  it('real floors: caves and corridors are low, big rooms elsewhere are not', async () => {
    const { generateFloor } = await import('../gen/generate');
    const { createNavGrid } = await import('../gen/nav');
    const warrens = createNavGrid(generateFloor({ seed: 5, depth: 1, theme: 'warrens' }));
    expect(warrens.lowCeilingAt?.({ x: 10, y: 10 })).toBe(true);
    const plan = generateFloor({ seed: 5, depth: 8, theme: 'hold' });
    const grid = createNavGrid(plan);
    let lowCells = 0;
    let highCells = 0;
    for (let y = 0; y < plan.height; y++) for (let x = 0; x < plan.width; x++) if (grid.isWalkable({ x, y })) (grid.lowCeilingAt?.({ x, y }) ? lowCells++ : highCells++);
    expect(lowCells).toBeGreaterThan(0);
    expect(highCells).toBeGreaterThan(0);
  });
});

describe('aloft: monster AI', () => {
  it('melee foes turn on a grounded ally of the hero instead of standing by', () => {
    const pet = toCreature(createCharacter(makeBuild()), { x: 5, y: 6 });
    pet.id = 'companion';
    pet.name = 'Pet';
    pet.faction = 'player';
    const { hero, foe, combat } = arena({ extra: [pet], foeAt: { x: 6, y: 6 }, foe: { actions: [melee('slash', 15, '1d6+1')] } });
    up(combat);
    const petHp = pet.hp;
    for (let i = 0; i < 8 && pet.hp === petHp; i++) {
      while (combat.activeId !== foe.id) combat.execute({ type: 'endTurn' });
      runAiTurn(combat, nav);
    }
    expect(pet.hp).toBeLessThan(petHp);
    expect(hero.hp).toBe(hero.maxHp);
  });

  it('says it cannot reach the hero, and a fight against unreachable foes still ends (no stalemate)', () => {
    const { hero, foe, combat } = arena({ foe: { hp: 30, ac: 5 } });
    up(combat);
    const log: string[] = [];
    let guard = 0;
    while (!combat.isOver && guard++ < 400) {
      const evs = combat.activeId === 'player' ? combat.execute(shoot(combat, hero, foe)) : runAiTurn(combat, nav);
      for (const e of evs) if (e.type === 'log') log.push(e.text);
    }
    expect(combat.isOver).toBe(true);
    expect(combat.winner).toBe('player');
    expect(log.some((l) => /can't reach/.test(l))).toBe(true);
    expect(hero.hp).toBe(hero.maxHp);
  });
});

/** Any attack on the foe that the hero can make from where it is (an aloft hero has only ranged ones), else end the turn. */
function shoot(combat: Arena['combat'], hero: Creature, foe: Creature): Command {
  for (const a of hero.actions) {
    if (a.cost !== 'action' || a.targeting.kind !== 'creature' || a.targeting.friendly || !(a.attack || a.damage) || !combat.canUse(a.id).ok) continue;
    if (combat.validTargets(a.id).includes(foe.id)) return { type: 'action', actionId: a.id, targetId: foe.id };
  }
  return { type: 'endTurn' };
}

describe('switch', () => {
  it('FLIGHT.enabled off refuses Take Off', () => {
    FLIGHT.enabled = false;
    try {
      const { combat } = arena();
      expect(combat.canUse('take_off').ok).toBe(false);
    } finally {
      FLIGHT.enabled = true;
    }
  });
});

describe('Fly spell and Winged Boots (warlock level 5)', () => {
  const wl = async () => {
    const { warlockBuild } = await import('../balance/builds');
    const { applyLevelUp, suggestedLevelChoices } = await import('./index');
    let pc = createCharacter(warlockBuild('a'));
    while (pc.level < 5) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
    return pc;
  };

  it('Fly is a warlock spell: cast it, take off, and when the flight ends the caster falls Prone', async () => {
    const pc = await wl();
    const { hero, combat } = arena({ hero: pc, foe: { actions: [melee('slash', 30, '1d4')] } });
    expect(combat.canUse('take_off').ok).toBe(false);
    expect(combat.canUse('spell_fly').ok).toBe(true);
    combat.execute({ type: 'action', actionId: 'spell_fly' });
    expect(hero.resources['_concentration']?.name).toBe('Fly');
    expect(combat.canUse('take_off').ok).toBe(true);
    up(combat);
    expect(hero.resources['_aloft']).toBeDefined();
    delete hero.resources['_hover'];
    expect(hero.tempHp).toBeGreaterThan(0); // Fiendish Vigor, which takes the fall first
    const hp = hero.hp + hero.tempHp;
    combat.execute({ type: 'endTurn' });
    expect(hero.resources['_aloft']).toBeUndefined();
    expect(hasCondition(hero, 'prone')).toBe(true);
    expect(hero.hp + hero.tempHp).toBeLessThan(hp);
  });

  it('the warlock bot goes aloft against melee-only foes', async () => {
    const pc = await wl();
    const { warlockCommand } = await import('./warlockPolicy');
    const { hero, combat } = arena({ hero: pc, foe: { hp: 60, actions: [melee('slash', 30, '1d4')] }, foeAt: { x: 9, y: 4 } });
    let guard = 0;
    let aloft = false;
    FLIGHT.bot = true;
    try {
      while (!combat.isOver && guard++ < 200) {
        if (combat.activeId === 'player') {
          const cmd = warlockCommand(combat, hero, nav) ?? { type: 'endTurn' as const };
          combat.execute(cmd);
          aloft = aloft || hero.resources['_aloft'] !== undefined;
        } else runAiTurn(combat, nav);
      }
    } finally {
      FLIGHT.bot = false;
    }
    expect(aloft).toBe(true);
  });

  it('Winged Boots give flight for three fights a long rest', async () => {
    const { getItem } = await import('./items');
    expect(getItem('winged_boots')?.attunement).toBe(true);
    const base = createCharacter(makeBuild());
    const pc: PlayerCharacter = { ...base, worn: { ...base.worn, feet: 'winged_boots' }, attuned: ['winged_boots'] };
    const hero = toCreature(pc, { x: 4, y: 4 });
    expect(hero.resources['_hover']).toBeDefined();
    expect(hero.resources['_wings']?.current).toBe(3);
  });
});

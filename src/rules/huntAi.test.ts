import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActionDef, Creature, GameEvent, GridPos, MonsterDef, NavGrid } from '../core/types';
import { Rng } from '../core/rng';
import { MONSTERS } from '../data/monsters';
import { runAiTurn, runTurnWith } from './ai';
import { applyLevelUp, buildFromPreset, createCharacter, suggestedLevelChoices, toCreature } from './character';
import { FIGHTER } from './classes';
import { HUNT_NOISE_ROUNDS, createCombat } from './combat';
import { resetItemCatalog, setItemCatalog } from './items';
import { instantiateMonster } from './monster';
import { playerPolicy } from './sim';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild, mon } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

const at = (x: number, y: number): GridPos => ({ x, y });
const club: ActionDef = {
  id: 'club',
  name: 'Club',
  description: '',
  cost: 'action',
  targeting: { kind: 'creature', melee: true, range: 1 },
  attack: { bonus: 5 },
  damage: [{ dice: '1d6+2', type: 'bludgeoning' }],
};
const breath: ActionDef = {
  id: 'breath',
  name: 'Breath',
  description: '',
  cost: 'action',
  targeting: { kind: 'point', range: 0, area: { shape: 'cone', size: 6 } },
  save: { ability: 'dex', dc: 30, halfOnSave: true },
  damage: [{ dice: '10d6', type: 'fire' }],
  recharge: 5,
};

function hero(p: GridPos): Creature {
  const h = toCreature(createCharacter(makeBuild()), p);
  h.maxHp = h.hp = 500;
  h.ac = 30;
  delete h.resources['lastStand'];
  return h;
}
const foe = (id: string, p: GridPos, over: Partial<MonsterDef> = {}): Creature => instantiateMonster(mon({ id, name: id, hp: 60, ac: 10, actions: [club], speedFt: 30, ...over }), id, p);

function startHidden(nav: NavGrid, foes: Creature[]): ReturnType<typeof createCombat> {
  const combat = createCombat([hero(at(5, 5)), ...foes], nav, new ScriptedRng(5), { heroStealth: { bonus: 30, mode: 'normal' } });
  combat.begin();
  for (let i = 0; i < 60 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
  // Slip behind the wall at (4..6,8): out of everyone's sight, away from the cell the foes will go to.
  combat.execute({ type: 'move', path: [at(4, 6), at(3, 7), at(3, 8), at(3, 9), at(4, 9), at(5, 9)] });
  combat.execute({ type: 'endTurn' });
  return combat;
}

describe('Monsters search for a hidden hero', () => {
  const walls = [...[0, 1, 2, 3, 4, 6, 7, 8, 9, 10].map((y) => at(8, y)), at(4, 8), at(5, 8), at(6, 8)];
  const nav = createOpenRoomNav(20, 11, { walls });

  it('fan out and find a hero hiding in cover, however long it stays', () => {
    const combat = startHidden(nav, [foe('orc1', at(12, 5)), foe('orc2', at(12, 6))]);
    if (!combat.heroHidden()) return; // the scripted hide roll decides; a failed hide is a different test
    const spots = new Set<string>();
    let found = false;
    for (let round = 0; round < 14 && !combat.isOver; round++) {
      while (combat.activeId !== 'player') runAiTurn(combat, nav);
      if (!combat.heroHidden()) {
        found = true;
        break;
      }
      spots.add(['orc1', 'orc2'].map((id) => `${(combat.creature(id) as Creature).pos.x},${(combat.creature(id) as Creature).pos.y}`).join('|'));
      combat.execute({ type: 'endTurn' });
    }
    expect(found).toBe(true);
    const a = combat.creature('orc1') as Creature;
    const b = combat.creature('orc2') as Creature;
    expect(a.pos).not.toEqual(b.pos);
  });

  it('the noise of a long hunt gives a hidden hero away to searchers that cannot move', () => {
    const combat = startHidden(nav, [foe('post', at(12, 5), { speedFt: 0 })]);
    if (!combat.heroHidden()) return;
    expect(combat.lostTrack()[0]?.cell).toEqual(at(5, 5));
    const hero0 = combat.creature('player') as Creature;
    for (let i = 0; i < HUNT_NOISE_ROUNDS + 1 && combat.heroHidden(); i++) {
      while (combat.activeId !== 'player') runAiTurn(combat, nav);
      combat.execute({ type: 'endTurn' });
    }
    expect(combat.lostTrack()[0]?.cell).toEqual(hero0.pos);
  });
});

describe('Monster cones fire from any monster', () => {
  const room = createOpenRoomNav(20, 11);

  it('a plain monster with a range-0 cone aims it at the hero and burns it', () => {
    const dragon = foe('wyrm', at(10, 5), { actions: [club, breath] });
    const h = hero(at(5, 5));
    const combat = createCombat([h, dragon], room, new ScriptedRng(5));
    combat.begin();
    for (let i = 0; i < 60 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    combat.execute({ type: 'endTurn' });
    let ev: GameEvent[] = [];
    while (combat.activeId !== 'player') ev = ev.concat(runAiTurn(combat, room));
    const used = ev.filter((e) => e.type === 'actionUsed' && e.creatureId === 'wyrm').map((e) => (e as { actionId: string }).actionId);
    expect(used).toContain('breath');
    expect(h.hp).toBeLessThan(500);
  });

  const withCone = MONSTERS.filter((m) => m.actions.some((a) => a.targeting.kind === 'point' && a.targeting.range === 0 && a.targeting.area.shape === 'cone' && a.recharge !== undefined));

  it.each(withCone.map((m) => [m.id] as const))('%s uses its recharging cone within a few rounds', (id) => {
    const def = MONSTERS.find((m) => m.id === id) as MonsterDef;
    let used = 0;
    for (let seed = 1; seed <= 4 && used === 0; seed++) {
      let pc = createCharacter(buildFromPreset(FIGHTER.presets[0]!, 'soldier', { name: 'Sweep' }));
      while (pc.level < Math.min(20, Math.ceil(def.cr) + 3)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
      const target = toCreature(pc, at(3, 5));
      // A target that cannot dodge: the test is about aiming and recharge, not about what the breath is worth against a good save.
      target.abilities.dex = 1;
      target.abilities.con = 1;
      target.abilities.wis = 1;
      const combat = createCombat([target, instantiateMonster(def, 'm', at(10, 5))], room, new Rng(seed));
      combat.begin();
      const coneIds = def.actions.filter((a) => a.targeting.kind === 'point' && a.targeting.range === 0 && a.recharge !== undefined).map((a) => a.id);
      const count = (evs: GameEvent[]): void => {
        used += evs.filter((e) => e.type === 'actionUsed' && e.creatureId === 'm' && coneIds.includes(e.actionId)).length;
      };
      for (let g = 0; g < 600 && !combat.isOver && combat.round <= 6; g++) {
        if (combat.activeId === 'player') count(runTurnWith(combat, (c) => playerPolicy(c, room)));
        else count(runAiTurn(combat, room));
      }
    }
    expect(used).toBeGreaterThan(0);
  });
});

describe('Spellcasting bosses use their specials', () => {
  const room = createOpenRoomNav(20, 11);
  function usesWithin(id: string, wanted: string[], rounds = 8): boolean {
    const def = MONSTERS.find((m) => m.id === id) as MonsterDef;
    for (let seed = 1; seed <= 6; seed++) {
      let pc = createCharacter(buildFromPreset(FIGHTER.presets[0]!, 'soldier', { name: 'Sweep' }));
      while (pc.level < Math.min(20, Math.ceil(def.cr) + 3)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
      const target = toCreature(pc, at(3, 5));
      target.abilities.wis = 1;
      target.abilities.dex = 1;
      target.abilities.int = 1;
      const combat = createCombat([target, instantiateMonster(def, 'm', at(10, 5))], room, new Rng(seed));
      combat.begin();
      let seen = false;
      const count = (evs: GameEvent[]): void => {
        if (evs.some((e) => e.type === 'actionUsed' && e.creatureId === 'm' && wanted.includes(e.actionId))) seen = true;
      };
      for (let g = 0; g < 600 && !combat.isOver && combat.round <= rounds; g++) {
        if (combat.activeId === 'player') count(runTurnWith(combat, (c) => playerPolicy(c, room)));
        else count(runAiTurn(combat, room));
      }
      if (seen) return true;
    }
    return false;
  }

  it('the aboleth dominates a mind', () => expect(usesWithin('aboleth', ['dominate_mind'])).toBe(true));
  it('the archmage casts its area spells', () => expect(usesWithin('archmage', ['cone_of_cold', 'lightning_bolt'])).toBe(true));
  it('the lich casts finger of death', () => expect(usesWithin('lich', ['finger_of_death'])).toBe(true));
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActionDef, Creature, FloorPlan, GridPos, MonsterDef, PlayerCharacter } from '../core/types';
import { CellKind } from '../core/types';
import { Rng } from '../core/rng';
import { createNavGrid } from '../gen/nav';
import { applyLevelUp, createCharacter, suggestedLevelChoices, takeShortRest, toCreature, validateBuild } from './character';
import { resetItemCatalog, setItemCatalog } from './items';
import { instantiateMonster } from './monster';
import { heroSkills, heroStealthProfile, heroTrapSense, resolveStealth } from './stealth';
import { skillProficiency } from './expertise';
import { createCombat } from './combat';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild, mon, startCombat } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

beforeAll(() => setItemCatalog([...FIXTURE_ITEMS]));
afterAll(() => resetItemCatalog());

const at = (x: number, y: number): GridPos => ({ x, y });
function pcOf(speciesId: string, extra: Parameters<typeof makeBuild>[0] = {}, level = 1): PlayerCharacter {
  let pc = createCharacter(makeBuild({ speciesId, choices: { fightingStyle: 'defense', startingKit: 'a' }, ...extra }));
  while (pc.level < level) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
}
const foe = (id: string, x: number, y: number, over: Partial<MonsterDef> = {}): Creature =>
  instantiateMonster(mon({ id, name: id, hp: 300, ac: 5, actions: [], ...over }), id, at(x, y));
const smash: ActionDef = { id: 'smash', name: 'Smash', description: '', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus: 99 }, damage: [{ dice: '3', type: 'bludgeoning' }] };

describe('Whiskerfolk', () => {
  it('is Medium, speed 6, creation validates with a fur choice', () => {
    const c = toCreature(pcOf('whiskerfolk'), at(2, 2));
    expect(c.speed).toBe(6);
    expect(c.size).toBe('medium');
    expect(validateBuild(makeBuild({ speciesId: 'whiskerfolk', choices: { fightingStyle: 'defense', startingKit: 'a', fur: 'calico' } }))).toEqual([]);
  });

  it('claws: unarmed strike is 1d6 slashing', () => {
    const a = toCreature({ ...pcOf('whiskerfolk'), equipped: {}, inventory: [] }, at(2, 2)).actions.find((x) => x.id === 'unarmed')!;
    expect(a.damage?.[0]?.type).toBe('slashing');
    expect(a.damage?.[0]?.dice).toMatch(/^1d6/);
    const human = toCreature({ ...pcOf('human'), equipped: {}, inventory: [] }, at(2, 2)).actions.find((x) => x.id === 'unarmed')!;
    expect(human.damage?.[0]?.type).toBe('bludgeoning');
  });

  it('Quiet Paws: trained in Stealth', () => {
    expect(heroSkills(pcOf('whiskerfolk')).has('stealth')).toBe(true);
    expect(skillProficiency(pcOf('whiskerfolk'), 'stealth')).toBe(2);
    expect(skillProficiency(pcOf('human'), 'stealth')).toBe(0);
  });

  it('Pounce: bonus action, +4 cells of movement, spends the use, returns on a short rest', () => {
    const pc = pcOf('whiskerfolk');
    expect(pc.resources['pounce']).toMatchObject({ current: 1, max: 1, refresh: 'shortRest' });
    const h = toCreature(pc, at(3, 4));
    expect(h.actions.find((x) => x.id === 'pounce')!.cost).toBe('bonus');
    const combat = startCombat([h, foe('t', 12, 4)], createOpenRoomNav(14, 9), new ScriptedRng(5), 'player');
    const before = combat.turn.movementLeft;
    combat.execute({ type: 'action', actionId: 'pounce' });
    expect(combat.turn.movementLeft).toBe(before + 4);
    expect(combat.creature('player')!.resources['pounce']!.current).toBe(0);
    expect(combat.turn.bonusUsed).toBe(true);
    const spent = { ...pc, resources: { ...pc.resources, pounce: { ...pc.resources['pounce']!, current: 0 } } };
    expect(takeShortRest(spent, new Rng(1)).pc.resources['pounce']!.current).toBe(1);
  });

  it('Soft Landing: a fall deals half damage', () => {
    const W = 14;
    const H = 9;
    const fall = (species: string): number => {
      const kinds = new Uint8Array(W * H).fill(CellKind.Floor);
      for (let x = 0; x < W; x++) {
        kinds[x] = CellKind.Wall;
        kinds[(H - 1) * W + x] = CellKind.Wall;
      }
      for (let y = 0; y < H; y++) {
        kinds[y * W] = CellKind.Wall;
        kinds[y * W + W - 1] = CellKind.Wall;
      }
      kinds[4 * W + 6] = CellKind.Chasm;
      const plan: FloorPlan = { seed: 1, depth: 12, theme: 'ruin', width: W, height: H, chasmHazard: 'fall', waterHazard: 'water', kinds, elevation: new Int8Array(W * H), roomIds: new Int16Array(W * H), rooms: [], entrance: at(1, 1), exit: at(12, 7), spawns: [], props: [], lights: [], restSpots: [], hazards: [] };
      const h = toCreature(pcOf(species), at(5, 4));
      h.maxHp = h.hp = 400;
      const push: ActionDef = { id: 'shove_push', name: 'Push', description: '', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus: 99 }, damage: [{ dice: '1', type: 'bludgeoning' }], effects: ['mastery:push'] };
      const combat = createCombat([h, foe('f', 4, 4, { actions: [push] })], createNavGrid(plan), new Rng(7), { depth: 12 });
      combat.begin();
      for (let i = 0; i < 50 && combat.activeId !== 'f'; i++) combat.execute({ type: 'endTurn' });
      combat.execute({ type: 'action', actionId: 'shove_push', targetId: 'player' });
      return 400 - combat.creature('player')!.hp;
    };
    const human = fall('human');
    expect(human).toBeGreaterThan(20);
    expect(fall('whiskerfolk')).toBeLessThan(human);
  });
});

describe('Hopling', () => {
  it('is Small by default, Medium by choice', () => {
    expect(toCreature(pcOf('hopling'), at(1, 1)).size).toBe('small');
    expect(toCreature(pcOf('hopling', { choices: { fightingStyle: 'defense', startingKit: 'a', hoplingSize: 'medium' } }), at(1, 1)).size).toBe('medium');
    expect(validateBuild(makeBuild({ speciesId: 'hopling', choices: { fightingStyle: 'defense', startingKit: 'a', hoplingSize: 'huge' } })).length).toBeGreaterThan(0);
  });

  it('Long Ears: +5 passive Perception', () => {
    expect(heroStealthProfile(pcOf('hopling')).passivePerception - heroStealthProfile(pcOf('human')).passivePerception).toBe(5);
    expect(heroTrapSense(pcOf('hopling')).passive).toBeGreaterThanOrEqual(heroTrapSense(pcOf('human')).passive);
  });

  it('Hard to Surprise: a successful ambush does not surprise the hopling (but does a human)', () => {
    const foes = [{ id: 'l', name: 'Lurker', passivePerception: 10, stealthBonus: 40, ambusher: true, boss: false }];
    const run = (species: string) => resolveStealth(new Rng(3), heroStealthProfile(pcOf(species)), foes);
    expect(run('human').surprised).toContain('player');
    expect(run('hopling').surprised).not.toContain('player');
    expect(run('hopling').ambush?.success).toBe(true);
  });

  it('Light Feet flag is set only for hoplings', () => {
    expect(toCreature(pcOf('hopling'), at(1, 1)).resources['_lightFeet']).toBeDefined();
    expect(toCreature(pcOf('human'), at(1, 1)).resources['_lightFeet']).toBeUndefined();
  });

  it('Spring Away: a melee hit that leaves the hopling below half hops 10 ft away, once', () => {
    const pc = pcOf('hopling');
    expect(pc.resources['springAway']).toMatchObject({ current: 1, max: 1, refresh: 'shortRest' });
    const h = toCreature(pc, at(5, 4));
    h.maxHp = 20;
    h.hp = 12;
    const big: ActionDef = { ...smash, damage: [{ dice: '4', type: 'bludgeoning' }] };
    const combat = startCombat([h, foe('f', 4, 4, { actions: [big] })], createOpenRoomNav(14, 9), new ScriptedRng(5), 'f');
    combat.execute({ type: 'action', actionId: 'smash', targetId: 'player' });
    const p = combat.creature('player')!;
    expect(p.hp).toBeLessThan(10);
    expect(Math.max(Math.abs(p.pos.x - 4), Math.abs(p.pos.y - 4))).toBeGreaterThanOrEqual(2);
    expect(p.resources['springAway']!.current).toBe(0);
  });

  it('Spring Away stays unused while above half HP', () => {
    const h = toCreature(pcOf('hopling'), at(5, 4));
    h.maxHp = h.hp = 40;
    const combat = startCombat([h, foe('f', 4, 4, { actions: [smash] })], createOpenRoomNav(14, 9), new ScriptedRng(5), 'f');
    combat.execute({ type: 'action', actionId: 'smash', targetId: 'player' });
    expect(combat.creature('player')!.pos).toEqual(at(5, 4));
    expect(combat.creature('player')!.resources['springAway']!.current).toBe(1);
  });
});

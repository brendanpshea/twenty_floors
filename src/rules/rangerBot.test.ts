import { afterEach, describe, expect, it } from 'vitest';
import { arriveAt } from '../balance/floorFit.shared';
import { heroBuild, rangerBuild } from '../balance/builds';
import type { CombatApi, Command, Creature, GameEvent, GridPos, MonsterDef, PlayerCharacter } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { isArcher } from './archer';
import { applyLevelUp, createCharacter, previewLevelUp, suggestedLevelChoices, toCreature } from './character';
import { AMBUSH, createCombat } from './combat';
import { createCompanion, requireCompanion } from './companion';
import { runCompanionTurn } from './companionAi';
import { expertStance, makeExpertPolicy } from './expertPolicy';
import { instantiateMonster } from './monster';
import { runTurnWith } from './ai';
import { concentratingOn } from './spells';
import { ScriptedRng } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

// The Ambush turn is one free attack by default (AMBUSH in combat.ts). Tests of the older, tunable two-volley form switch it on.
const AMBUSH_DEFAULT = { ...AMBUSH };
const twoVolleys = (): void => void Object.assign(AMBUSH, { secondVolley: true, oneAttack: false });
afterEach(() => void Object.assign(AMBUSH, AMBUSH_DEFAULT));

/** The bot's Ranger: a bow hero plays from range, shoots in the ambush turn, conjures on the first normal turn, guards with the companion. */

function ranger(level: number): PlayerCharacter {
  let p = createCharacter(rangerBuild('a'));
  while (p.level < level && previewLevelUp(p)) p = applyLevelUp(p, suggestedLevelChoices(p));
  return p;
}

const nav = createOpenRoomNav(20, 9);
const wolf = MONSTERS.find((m) => m.id === 'wolf') as MonsterDef;
const policy = makeExpertPolicy();

function foes(at: GridPos[], speed = 0): Creature[] {
  return at.map((p, i) => {
    const c = instantiateMonster(wolf, `f${i}`, p);
    c.ac = 1;
    c.maxHp = c.hp = 400;
    c.actions = [];
    c.speed = speed;
    return c;
  });
}

function hero(level: number, x = 3): Creature {
  const h = toCreature(ranger(level), { x, y: 4 });
  h.maxHp = h.hp = 400;
  return h;
}

const used = (ev: GameEvent[]): string[] => ev.flatMap((e) => (e.type === 'actionUsed' && e.creatureId === 'player' ? [e.actionId] : []));

function untilHero(combat: CombatApi): void {
  for (let i = 0; i < 40 && combat.activeId !== 'player' && !combat.isOver; i++) combat.execute({ type: 'endTurn' });
}

/** Plays the hero's whole turn with the expert policy; returns the actions it used. */
function playTurn(combat: CombatApi): string[] {
  return used(runTurnWith(combat, (cb) => policy(cb, nav)));
}

describe('a bow Ranger is an archer (the harness Ranger has Strength 21 and Dexterity 20)', () => {
  it('isArcher and the Guard stance for the harness Ranger', () => {
    const before = process.env['FIT_CLASS'];
    process.env['FIT_CLASS'] = 'ranger';
    try {
      const { pc } = arriveAt(14, 'a', 'blink_dog');
      const c = toCreature(pc, { x: 0, y: 0 });
      expect(isArcher(c)).toBe(true);
      expect(expertStance('blink_dog', pc)).toBe('guard');
    } finally {
      if (before === undefined) delete process.env['FIT_CLASS'];
      else process.env['FIT_CLASS'] = before;
    }
  });

  it('a melee hero with no bow is not one; the Twin Blades Ranger (bow in the pack) neither', () => {
    const twin = createCharacter(rangerBuild('b'));
    expect(isArcher(toCreature(twin, { x: 0, y: 0 }))).toBe(false);
  });
});

describe('the Ambush turn is for shooting', () => {
  it('both volleys with the bow, no spell; the conjuration comes on the first normal turn', () => {
    twoVolleys();
    const h = hero(9);
    const rng = new ScriptedRng(5);
    rng.queue = [1, 20];
    const combat = createCombat([h, ...foes([{ x: 10, y: 4 }, { x: 10, y: 5 }, { x: 11, y: 4 }])], nav, rng);
    combat.begin({ heroUnseen: true, ambush: true });
    expect(combat.ambushTurn).toBe(true);
    const first = playTurn(combat);
    expect(first.length).toBeGreaterThanOrEqual(2);
    expect(first.every((id) => id.startsWith('atk_') && !id.includes('sword') && !id.includes('scimitar'))).toBe(true);
    expect(first.some((id) => id.startsWith('spell_'))).toBe(false);
    expect(concentratingOn(h)?.includes('Conjure')).not.toBe(true);
    untilHero(combat);
    const second = playTurn(combat);
    expect(second).toContain('spell_conjure_animals');
  });
});

describe('a bow hero keeps the bow', () => {
  it('uses the bonus-action Disengage (Conjure Woodland Beings) to step away from an enemy on it, then shoots', () => {
    const h = hero(13);
    const combat = createCombat([h, ...foes([{ x: 4, y: 4 }])], nav, new ScriptedRng(7));
    combat.begin();
    untilHero(combat);
    // Beings is up (cast by hand: a bow Ranger does not choose it, but a hero that has the Disengage must use it).
    combat.execute({ type: 'action', actionId: 'spell_conjure_woodland_beings' });
    combat.execute({ type: 'endTurn' });
    untilHero(combat);
    const cmds: Command[] = [];
    const ev = runTurnWith(combat, (cb) => {
      const c = policy(cb, nav);
      cmds.push(c);
      return c;
    });
    expect(cmds[0]).toEqual({ type: 'action', actionId: 'conjure_disengage' });
    expect(cmds[1]?.type).toBe('move');
    const acts = used(ev);
    expect(acts).toContain('atk_longbow');
    expect(acts.some((id) => id.includes('sword') || id.includes('scimitar'))).toBe(false);
    expect(h.pos.x).toBeGreaterThan(4);
  });

  it('a bow Ranger never casts Conjure Woodland Beings itself: Conjure Animals instead', () => {
    const h = hero(13);
    const combat = createCombat([h, ...foes([{ x: 9, y: 4 }, { x: 9, y: 5 }, { x: 10, y: 4 }])], nav, new ScriptedRng(9));
    combat.begin();
    untilHero(combat);
    expect(playTurn(combat)).toContain('spell_conjure_animals');
  });
});

describe('concentration care', () => {
  const afterShots = (cast: boolean): Command => {
    const h = hero(9, 3);
    const combat = createCombat([h, ...foes([{ x: 9, y: 4 }], 6)], nav, new ScriptedRng(13));
    combat.begin();
    untilHero(combat);
    if (cast) combat.execute({ type: 'action', actionId: 'spell_conjure_animals', point: { x: 8, y: 4 } });
    else combat.execute({ type: 'action', actionId: 'dodge' });
    return policy(combat, nav);
  };

  it('with a conjuration up the hero backs out of the enemy reach once its action is spent; without one it stays', () => {
    expect(afterShots(false).type).toBe('endTurn');
    expect(afterShots(true).type).toBe('move');
  });
});

describe('the companion on Guard does not blink (stance wired from the hero)', () => {
  it('a Blink Dog with the bow Ranger holds its cell: no blink across the room', () => {
    const before = process.env['FIT_CLASS'];
    process.env['FIT_CLASS'] = 'ranger';
    try {
      const { pc } = arriveAt(14, 'a', 'blink_dog');
      const stance = expertStance('blink_dog', pc);
      expect(stance).toBe('guard');
      const h = toCreature(pc, { x: 3, y: 4 });
      const dog = createCompanion(requireCompanion('blink_dog'), 14, undefined, { x: 5, y: 4 });
      const enemies = foes([{ x: 15, y: 4 }, { x: 15, y: 6 }], 6);
      const combat = createCombat([h, dog, ...enemies], nav, new ScriptedRng(3));
      combat.begin();
      for (let i = 0; i < 20 && combat.activeId !== dog.id; i++) combat.execute({ type: 'endTurn' });
      const ev = runCompanionTurn(combat, nav, stance);
      expect(ev.flatMap((e) => (e.type === 'actionUsed' ? [e.actionId] : []))).not.toContain('blink');
    } finally {
      if (before === undefined) delete process.env['FIT_CLASS'];
      else process.env['FIT_CLASS'] = before;
    }
  });
});

describe('archers carry a shield and are still archers', () => {
  it('the Ranger archer kit and the Fighter archer kit shoot and guard with the shield on', () => {
    for (const pc of [createCharacter(rangerBuild('a')), createCharacter(heroBuild('c', 'human'))]) {
      expect(pc.equipped.offHand).toBe('shield');
      expect(pc.equipped.ranged).toBe('longbow');
      const c = toCreature(pc, { x: 0, y: 0 });
      expect(isArcher(c)).toBe(true);
      expect(expertStance('pseudodragon', pc)).toBe('guard');
      // The shield counts toward AC while shooting.
      expect(c.ac).toBe(toCreature({ ...pc, equipped: { ...pc.equipped, offHand: undefined } as PlayerCharacter['equipped'] }, { x: 0, y: 0 }).ac + 2);
    }
  });

  it('the two-blade kits are not archers', () => {
    for (const pc of [createCharacter(rangerBuild('b')), createCharacter(heroBuild('d', 'human'))]) {
      expect(isArcher(toCreature(pc, { x: 0, y: 0 }))).toBe(false);
      expect(pc.equipped.offHand).not.toBe('shield');
    }
  });
});

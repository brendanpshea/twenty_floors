import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Creature, NavGrid } from '../core/types';
import { createCharacter, toCreature } from './character';
import { createCombat } from './combat';
import { instantiateMonster } from './monster';
import { resetItemCatalog, setItemCatalog } from './items';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild, mon } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';
import { flagPool } from './util';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

/** An open room whose cell (4,3) is difficult ground (cost 2) that is not water, as plan.difficult makes it. */
function roughNav(): NavGrid {
  const base = createOpenRoomNav(12, 8);
  return { ...base, stepCost: (f, t) => (t.x === 4 && t.y === 3 ? 2 : base.stepCost(f, t)) };
}

/** Movement spent by stepping onto the rough cell. */
function spent(hero: Creature): number {
  const foe = instantiateMonster(mon({ id: 'dummy', name: 'dummy', hp: 100, ac: 10 }), 'dummy', { x: 10, y: 6 });
  const combat = createCombat([hero, foe], roughNav(), new ScriptedRng(1), {});
  combat.begin();
  for (let i = 0; i < 20 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
  const before = combat.turn.movementLeft;
  combat.execute({ type: 'move', path: [{ x: 4, y: 3 }] });
  return before - combat.turn.movementLeft;
}

const heroWith = (flag?: string): Creature => {
  const h = toCreature(createCharacter(makeBuild()), { x: 3, y: 3 });
  if (flag) h.resources['_' + flag] = flagPool(flag);
  return h;
};

describe('difficult terrain in the rules', () => {
  it('costs a walker double movement', () => {
    expect(spent(heroWith())).toBe(2);
  });
  it('costs nothing extra for Light Feet, flyers and hoverers', () => {
    expect(spent(heroWith('lightFeet'))).toBe(1);
    expect(spent(heroWith('flying'))).toBe(1);
    expect(spent(heroWith('hover'))).toBe(1);
  });
});

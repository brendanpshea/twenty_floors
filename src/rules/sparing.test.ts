import { describe, expect, it } from 'vitest';
import type { Creature, NavGrid } from '../core/types';
import { instantiateMonster } from './monster';
import { sparesDowned } from './sparing';
import { mon } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

const melee = { id: 'bite', name: 'bite', description: '', cost: 'action' as const, targeting: { kind: 'creature' as const, melee: true, range: 1 }, attack: { bonus: 5 }, damage: [{ dice: '1d6', type: 'piercing' as const }] };

function foe(id: string, x: number, y: number, faction: 'enemy' | 'ally' | 'player'): Creature {
  const c = instantiateMonster(mon({ id, name: id, hp: 20, ac: 10, actions: [melee] }), id, { x, y });
  c.faction = faction;
  return c;
}

describe('sparing the downed hero', () => {
  const nav = createOpenRoomNav(16, 8);

  it('monsters spare a downed hero while they can reach the companion', () => {
    const hero = foe('player', 3, 3, 'player');
    hero.downed = { successes: 0, failures: 0, stable: false };
    const pal = foe('pal', 6, 3, 'ally');
    const m = foe('m', 4, 3, 'enemy');
    expect(sparesDowned(m, [hero, pal, m], nav)).toBe(true);
  });

  it('but not when the downed hero blocks the only way to the companion (the fight would never end)', () => {
    const hero = foe('player', 3, 3, 'player');
    hero.downed = { successes: 3, failures: 0, stable: true };
    const pal = foe('pal', 3, 1, 'ally');
    const m = foe('m', 4, 3, 'enemy');
    // A nav where nothing can path anywhere: the companion is behind a wall, no line of sight.
    const walled: NavGrid = { ...nav, findPath: () => null, hasLineOfSight: () => false };
    expect(sparesDowned(m, [hero, pal, m], walled)).toBe(false);
    // With no companion at all there is nobody to spare it for either.
    expect(sparesDowned(m, [hero, m], nav)).toBe(false);
  });

  it('only monsters spare', () => {
    const hero = foe('player', 3, 3, 'player');
    const pal = foe('pal', 4, 3, 'ally');
    expect(sparesDowned(pal, [hero, pal], nav)).toBe(false);
  });
});

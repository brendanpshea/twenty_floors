import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../core/types';
import { testHero } from '../rules/testing/halfCasterClass';
import { FloorSession } from './floorSession';
import { makeHarness } from './testing/fakes';

async function enter() {
  const h = makeHarness({ reveal: true });
  const s = new FloorSession(h.deps, { slot: 1, runSeed: 5, depth: 1, pc: testHero(1, 'fighter'), shortRestsLeft: 2 }, 1);
  await s.enter();
  const foe = s.state.monsters[0]!.creature.id;
  return { h, s, foe };
}

describe('spell effects in playback', () => {
  it('a rune cast plays its own spell effect (with its area), not the generic smite', async () => {
    const { h, s, foe } = await enter();
    const events: GameEvent[] = [
      { type: 'smite', creatureId: 'player', targetId: foe, amount: 0, slotLevel: 3, crit: false, label: 'Fireball!', element: 'fire', spellId: 'fireball', cells: [{ x: 1, y: 1 }] },
      { type: 'smite', creatureId: 'player', targetId: foe, amount: 0, slotLevel: 0, crit: false, label: 'Fire Bolt!', element: 'fire', spellId: 'fire_bolt' },
    ];
    await s.playback.play(events);
    const spells = h.renderer.effects.filter((e) => e.kind === 'spell');
    expect(spells.map((e) => (e as { id: string }).id)).toEqual(['fireball', 'fire_bolt']);
    expect(h.renderer.effects.some((e) => e.kind === 'smite')).toBe(false);
    expect((spells[0] as { cells?: unknown[] }).cells).toHaveLength(1);
    expect(h.renderer.errors).toEqual([]);
  });

  it('armor takes hold with a flash and a lasting marker, and the marker goes when the fight ends', async () => {
    const { h, s } = await enter();
    await s.playback.play([{ type: 'feature', creatureId: 'player', id: 'buff:armor_of_agathys', label: 'Armor of Agathys', targetId: 'player' }]);
    expect(h.renderer.effects.some((e) => e.kind === 'spell' && e.id === 'armor_of_agathys')).toBe(true);
    expect(h.renderer.statuses.get('player')).toEqual(['agathys']);
    await s.playback.play([{ type: 'feature', creatureId: 'player', id: 'buff:blur', label: 'Blur', targetId: 'player' }]);
    expect(h.renderer.statuses.get('player')).toEqual(['agathys', 'blur']);
    await s.playback.play([{ type: 'combatEnd', winner: 'player' }]);
    expect(h.renderer.statuses.get('player')).toEqual([]);
  });

  it('Protection from Energy takes the colour of its damage type; Agathys and Death Ward answer with their own bursts', async () => {
    const { h, s, foe } = await enter();
    await s.playback.play([
      { type: 'feature', creatureId: 'player', id: 'buff:protection_from_energy', label: 'Protection from Energy', targetId: 'player', detail: 'cold' },
      { type: 'feature', creatureId: 'player', id: 'retaliate', label: 'Armor of Agathys', targetId: foe },
      { type: 'feature', creatureId: 'player', id: 'deathWard', label: 'Death Ward' },
    ]);
    const spells = h.renderer.effects.filter((e) => e.kind === 'spell') as { id: string; element?: string }[];
    expect(spells.map((e) => e.id)).toEqual(['protection_from_energy', 'armor_of_agathys_hit', 'death_ward_save']);
    expect(spells[0]!.element).toBe('cold');
  });

  it('conditions leave a marker on the creature while they last', async () => {
    const { h, s, foe } = await enter();
    await s.playback.play([{ type: 'conditionAdded', creatureId: foe, condition: 'paralyzed' }]);
    expect(h.renderer.statuses.get(foe)).toEqual(['held']);
    await s.playback.play([{ type: 'conditionRemoved', creatureId: foe, condition: 'paralyzed' }]);
    expect(h.renderer.statuses.get(foe)).toEqual([]);
  });
});

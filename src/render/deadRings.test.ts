import { Group } from 'three';
import { describe, expect, it } from 'vitest';
import { EntityManager } from './entities';

function make(): EntityManager {
  const models = { create: () => Promise.resolve(null) } as never;
  return new EntityManager({ group: new Group(), groundAt: () => 0, models, shadowsOn: () => false, theme: () => 'crypt' });
}

function rings(m: EntityManager, id: string): { foot: boolean; target: boolean; sel: boolean } {
  const e = m.entities.get(id)!;
  return { foot: !!e.footRing?.visible, target: !!e.targetRing?.visible, sel: !!e.ring?.visible };
}

describe('dead creatures keep no ring', () => {
  const spawn = (m: EntityManager): void => m.spawn('ooze', { model: 'gray_ooze' }, { x: 2, y: 2 }, { faction: 'enemy', size: 'medium' as never });

  it('a living enemy shows its foot ring, a targeted one the target ring', () => {
    const m = make();
    spawn(m);
    expect(rings(m, 'ooze')).toEqual({ foot: true, target: false, sel: false });
    m.setState('ooze', { targetable: true, selected: true });
    expect(rings(m, 'ooze')).toEqual({ foot: false, target: true, sel: true });
  });

  it('drops every ring on the death state, whatever follows', () => {
    const m = make();
    spawn(m);
    m.setState('ooze', { targetable: true, selected: true });
    m.setState('ooze', { dead: true });
    expect(rings(m, 'ooze')).toEqual({ foot: false, target: false, sel: false });
    // Late updates (combat ending, a re-target, initiative selection) do not bring them back.
    m.setState('ooze', { targetable: false });
    m.setState('ooze', { targetable: true });
    m.setState('ooze', { selected: true });
    m.setState('ooze', { selected: false, targetable: false });
    expect(rings(m, 'ooze')).toEqual({ foot: false, target: false, sel: false });
  });

  it('drops them when the death animation runs before the state update', async () => {
    const m = make();
    spawn(m);
    m.setState('ooze', { targetable: true });
    void m.playAnim('ooze', 'death');
    m.setState('ooze', { targetable: false });
    expect(rings(m, 'ooze')).toEqual({ foot: false, target: false, sel: false });
    m.setState('ooze', { targetable: true });
    expect(rings(m, 'ooze').target).toBe(false);
  });
});

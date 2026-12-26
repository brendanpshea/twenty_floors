import { describe, expect, it } from 'vitest';
import { BindCovers } from './bindCovers';

const at = { x: 5, y: 5 };
const cells = [at, { x: 6, y: 5 }, { x: 5, y: 6 }];

function setup() {
  const covers = new Map<string, string>();
  const marks = new Set<string>();
  const b = new BindCovers({
    show: (id, v) => void covers.set(id, v.kind),
    hide: (id) => void covers.delete(id),
    mark: (id, s, on) => void (on ? marks.add(`${id}:${s}`) : marks.delete(`${id}:${s}`)),
  });
  return { b, covers, marks };
}

describe('the vines and webs on the floor', () => {
  it('Entangle holds who it catches, and withers when the last one is free', () => {
    const { b, covers, marks } = setup();
    expect(b.cast('entangle', at, cells)).toBe(true);
    expect(b.restrained('player')).toBe(true);
    expect(b.restrained('ally')).toBe(true);
    expect([...marks]).toEqual(['player:vines', 'ally:vines']);
    for (let i = 0; i < 5; i++) b.turnStart();
    b.free('player');
    expect([...covers.values()]).toEqual(['vines']);
    b.free('ally');
    expect(covers.size).toBe(0);
    expect(marks.size).toBe(0);
  });

  it('a cast that catches nobody does not stay', () => {
    const { b, covers } = setup();
    b.cast('entangle', at, cells);
    b.turnStart();
    expect(covers.size).toBe(1);
    b.turnStart();
    expect(covers.size).toBe(0);
  });

  it('a grapple after the cast is not the vines', () => {
    const { b, marks } = setup();
    b.cast('web', at, [at]);
    b.close();
    expect(b.restrained('player')).toBe(false);
    expect(marks.size).toBe(0);
  });

  it('a second cast on the same creature takes it over', () => {
    const { b, covers, marks } = setup();
    b.cast('entangle', at, cells);
    b.restrained('player');
    b.cast('web', at, [at]);
    b.restrained('player');
    expect([...covers.values()]).toEqual(['web']);
    expect([...marks]).toEqual(['player:webbed']);
  });

  it('knows a hero or item cast, ignores other actions, and clears with the fight', () => {
    const { b, covers, marks } = setup();
    expect(b.cast('longsword', at, cells)).toBe(false);
    expect(b.cast('fireball', at, cells)).toBe(false);
    expect(b.cast('entangle', at, [])).toBe(false);
    expect(b.cast('itemspell_staff_web', at, cells)).toBe(true);
    b.restrained('m1');
    b.clear();
    expect(covers.size + marks.size).toBe(0);
  });
});
